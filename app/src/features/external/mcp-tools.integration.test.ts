import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { connect, createTrip, legacy, mcpServer, modern, note } from "../../../tests/support/mcp";
import type { ExternalParams } from "./contract";

const invalid = -32602;
const notFound = -32004;
const conflict = -32009;
const firstDay = "2027-11-07";
const secondDay = "2027-11-08";
const lastDay = "2027-11-09";

function tripmate(name: string) {
  return { idempotencyKey: randomUUID(), id: randomUUID(), name, color: "#125a80" };
}

function meal(payerId: string): ExternalParams<"expense.create">["expense"] {
  return {
    id: randomUUID(),
    description: "Lunch",
    category: "food",
    amountMinor: 2400,
    currency: "USD",
    payerId,
    split: { kind: "payer" },
    itemId: null,
    date: null,
    followsItemDate: false,
  };
}

describe.skipIf(!process.env.PACENOTES_MCP_TEST_DATABASE_URL)("MCP trip tools", () => {
  const origin = mcpServer();

  it("keeps local times and moves only items from deleted days to the inbox", async () => {
    const trip = await createTrip(origin());
    const editor = await connect(origin(), modern, trip);
    const peer = await connect(origin(), legacy, trip);
    const { versions } = await peer.read({ kind: "snapshot" });
    const removedDay = note();
    const visit = note({
      type: "place",
      place: { placeId: "museum" },
      dayId: secondDay,
      startTime: "10:30",
    });
    await editor.call("item.create", { idempotencyKey: randomUUID(), item: removedDay });
    await editor.call("item.create", { idempotencyKey: randomUUID(), item: visit });
    const patch = {
      title: "Museum trip",
      destination: { placeId: "paris" },
      timeZone: "Europe/Paris",
      tripLanguage: "fr",
      distanceUnit: "imperial",
      defaultTravelMode: "WALKING",
      calendarStartHour: 8,
    } satisfies ExternalParams<"trip.update">["patch"];
    const changed = await editor.call("trip.update", { expected: versions.trip, patch });
    const dates = { startDate: secondDay, endDate: lastDay };
    const stale = await peer.error(
      "trip.setDates",
      { expected: versions.trip, ...dates },
      conflict,
    );
    expect(stale).toMatchObject({ current: patch, version: changed.version });
    const expected = changed.version;
    await peer.error("trip.setDates", { expected, startDate: lastDay, endDate: firstDay }, invalid);
    await peer.error(
      "trip.setDates",
      { expected, startDate: firstDay, endDate: "2027-12-07" },
      invalid,
    );
    const resized = await peer.call("trip.setDates", { expected, ...dates });
    const priced = await editor.call("trip.changeCurrency", {
      expected: resized.version,
      currency: "USD",
    });
    const saved = await peer.read({ kind: "snapshot" });
    expect(saved.versions.trip).toBe(priced.version);
    expect(saved.snapshot).toMatchObject({ ...patch, ...dates, currency: "USD" });
    expect(saved.snapshot.days.map((day) => day.date)).toEqual([secondDay, lastDay]);
    expect(saved.snapshot.items[removedDay.id]?.dayId).toBeNull();
    expect(saved.snapshot.items[visit.id]).toMatchObject({ dayId: secondDay, startTime: "10:30" });
  });

  it("returns the latest item on conflict and does not restore an item on replay", async () => {
    const trip = await createTrip(origin());
    const editor = await connect(origin(), legacy, trip);
    const peer = await connect(origin(), modern, trip);
    const item = note({ title: "Lunch" });
    const input = { idempotencyKey: randomUUID(), item };
    const created = await editor.call("item.create", input);
    const id = item.id;
    const patch = { title: "Dinner", details: "Meet at the station" };
    const edited = await peer.call("item.update", { id, expected: created.version, patch });
    expect(edited.record).toMatchObject(patch);
    const latest = { current: edited.record, version: edited.version };
    const stale = { id, expected: created.version };
    expect(await editor.error("item.remove", stale, conflict)).toEqual(latest);
    const duplicate = { idempotencyKey: randomUUID(), item };
    expect(await editor.error("item.create", duplicate, conflict)).toEqual(latest);
    await peer.error("item.create", { ...input, item: note() }, conflict);
    await peer.call("item.remove", { id, expected: edited.version });
    expect(await peer.call("item.create", input)).toEqual(created);
    expect(await editor.error("item.update", { ...stale, patch }, conflict)).toEqual({
      current: null,
      version: null,
    });
    await editor.error("trip.read", { select: { kind: "item", id } }, notFound);
  });

  it("keeps automatic place names distinct from custom translations across edits", async () => {
    const client = await connect(origin(), modern, await createTrip(origin()));
    const place = { placeId: "station" };
    const item = note({ type: "place", title: "", place });
    const { id } = item;
    const created = await client.call("item.create", { idempotencyKey: randomUUID(), item });
    expect(created.record).toMatchObject({ title: "", place });
    const custom = await client.call("item.update", {
      id,
      expected: created.version,
      patch: { title: "中央车站" },
    });
    const edited = await client.call("item.update", {
      id,
      expected: custom.version,
      patch: { durationMinutes: 45 },
    });
    expect(edited.record.title).toBe("中央车站");
    await client.call("item.update", { id, expected: edited.version, patch: { title: "" } });
    const saved = await client.read({ kind: "item", id });
    expect(saved.record).toMatchObject({ title: "", place, durationMinutes: 45 });
  });

  it("shares only the validated Gohan link and supports clearing it without a Gohan grant", async () => {
    const client = await connect(origin(), modern, await createTrip(origin()));
    const gohanUrl = "https://dining.example/p/restaurant";
    const item = note({ type: "place", place: { placeId: "restaurant" }, gohanUrl });
    const created = await client.call("item.create", { idempotencyKey: randomUUID(), item });
    expect(created.record.gohanUrl).toBe(gohanUrl);
    const id = item.id;
    const expected = created.version;
    await client.error(
      "item.update",
      { id, expected, patch: { gohanUrl: "https://dining.example/account" } },
      invalid,
    );
    const linked = await client.read({ kind: "item", id });
    expect(linked.record.gohanUrl).toBe(gohanUrl);
    await client.call("item.update", { id, expected, patch: { gohanUrl: null } });
    const read = await client.read({ kind: "snapshot" });
    expect(read.snapshot.items[id]?.gohanUrl ?? null).toBeNull();
  });

  it("checks both move versions and pages the saved order with the original filters", async () => {
    const client = await connect(origin(), modern, await createTrip(origin()));
    const a = await client.call("item.create", { idempotencyKey: randomUUID(), item: note() });
    const inbox = await client.call("item.create", {
      idempotencyKey: randomUUID(),
      item: note({ type: "place", place: { placeId: "park" }, dayId: null }),
    });
    const b = await client.call("item.create", { idempotencyKey: randomUUID(), item: note() });
    assert(b.orderVersion, "Missing order version after item creation");
    const move = {
      id: b.record.id,
      expected: b.version,
      orderExpected: b.orderVersion,
      dayId: secondDay,
      startTime: null,
      beforeId: a.record.id,
    };
    const outdated = { ...move, orderExpected: a.orderVersion };
    expect(await client.error("item.move", outdated, conflict)).toEqual({
      current: [a.record.id, inbox.record.id, b.record.id],
      version: b.orderVersion,
    });
    await client.error("item.move", { ...move, beforeId: b.record.id }, invalid);
    const moved = await client.call("item.move", move);
    expect(moved.record.dayId).toBe(secondDay);
    assert(moved.orderVersion, "Missing order version after item move");
    const staleMove = { ...move, orderExpected: moved.orderVersion, dayId: lastDay };
    expect(await client.error("item.move", staleMove, conflict)).toEqual({
      current: moved.record,
      version: moved.version,
    });
    const order = [inbox.record.id, a.record.id, b.record.id];
    const stale = { expected: b.orderVersion, order };
    expect(await client.error("item.reorder", stale, conflict)).toEqual({
      current: [b.record.id, a.record.id, inbox.record.id],
      version: moved.orderVersion,
    });
    const expected = moved.orderVersion;
    await client.error(
      "item.reorder",
      { expected, order: [a.record.id, a.record.id, b.record.id] },
      invalid,
    );
    await client.call("item.reorder", { expected, order });
    const unscheduled = await client.read({ kind: "items", dayId: null });
    expect(unscheduled.records).toEqual([{ record: inbox.record, version: inbox.version }]);
    const select = { kind: "items", type: "note", limit: 1 } as const;
    const first = await client.read(select);
    expect(first.records).toEqual([{ record: a.record, version: a.version }]);
    const cursor = first.nextCursor;
    assert(cursor, "Missing cursor for the second page");
    await client.error("trip.read", { select: { ...select, cursor, dayId: firstDay } }, invalid);
    const last = await client.read({ ...select, cursor });
    expect(last.records).toEqual([{ record: moved.record, version: moved.version }]);
    expect(last.nextCursor).toBeNull();
    await client.error("trip.read", { select, dayId: firstDay }, invalid);
    await client.error("trip.read", { select: { ...select, date: firstDay } }, invalid);
    await client.error("trip.read", { select: { ...select, limit: 101 } }, invalid);
    await client.call("item.remove", { id: a.record.id, expected: a.version });
    await client.error("trip.read", { select: { ...select, cursor } }, invalid);
  });

  it("requires a new choice when a reservation changes to another repeated time", async () => {
    const client = await connect(origin(), legacy, await createTrip(origin()));
    const item = note({
      type: "reservation",
      place: { placeId: "station" },
      reservation: { provider: "Rail", confirmation: "A1" },
      startTime: "01:15",
    });
    const input = { idempotencyKey: randomUUID(), item };
    await client.error("item.create", { ...input, item: { ...item, startTime: "24:00" } }, invalid);
    await client.error(
      "item.create",
      { ...input, item: { ...item, dayId: "2027-11-10" } },
      invalid,
    );
    await client.error("item.create", { ...input, item: { ...item, startTime: null } }, invalid);
    const overlap = { offsets: ["-04:00", "-05:00"] };
    expect(await client.error("item.create", input, invalid)).toEqual(overlap);
    const saved = await client.call("item.create", { ...input, timeChoice: "later" });
    const id = item.id;
    const renamed = await client.call("item.update", {
      id,
      expected: saved.version,
      patch: { title: "Night train" },
    });
    expect(renamed.record.timeChoice).toBe("later");
    const change = { id, expected: renamed.version, patch: { startTime: "01:45" } };
    expect(await client.error("item.update", change, invalid)).toEqual(overlap);
    await client.call("item.update", { ...change, timeChoice: "earlier" });
    const result = await client.read({ kind: "item", id });
    expect(result.record).toMatchObject({ startTime: "01:45", timeChoice: "earlier" });
  });

  it("rejects a missing local time on item creation and on a time zone change", async () => {
    const dayId = "2027-03-14";
    const trip = await createTrip(origin(), { startDate: dayId, endDate: dayId });
    const client = await connect(origin(), modern, trip);
    const item = note({ type: "place", place: { placeId: "port" }, dayId, startTime: "02:30" });
    const input = { item, idempotencyKey: randomUUID() };
    await client.error("item.create", { ...input, timeChoice: "earlier" }, invalid);
    const { versions } = await client.read({ kind: "snapshot" });
    const expected = versions.trip;
    await client.error("trip.update", { expected, patch: { timeZone: "No/Such_Zone" } }, invalid);
    const utc = await client.call("trip.update", { expected, patch: { timeZone: "UTC" } });
    await client.call("item.create", input);
    await client.error(
      "trip.update",
      { expected: utc.version, patch: { timeZone: "America/New_York" } },
      invalid,
    );
    const { snapshot } = await client.read({ kind: "snapshot" });
    expect(snapshot.timeZone).toBe("UTC");
    expect(snapshot.items[item.id]?.startTime).toBe("02:30");
  });

  it("keeps tripmate names unique and protects edits from retries and stale removals", async () => {
    const client = await connect(origin(), legacy, await createTrip(origin()));
    const input = tripmate("Lina");
    const id = input.id;
    const created = await client.call("tripmate.create", input);
    await client.error("tripmate.create", tripmate("lina"), invalid);
    const patch = { name: "Lin", color: "#ffbb00", archived: true };
    const updated = await client.call("tripmate.update", { id, expected: created.version, patch });
    expect(await client.call("tripmate.create", input)).toEqual(created);
    const saved = await client.read({ kind: "tripmate", id });
    expect(saved.record).toEqual({ id, ...patch });
    const stale = { id, expected: created.version };
    expect(await client.error("tripmate.remove", stale, conflict)).toEqual({
      current: saved.record,
      version: updated.version,
    });
    await client.call("tripmate.remove", { id, expected: saved.version });
    expect((await client.read({ kind: "tripmates" })).records).toEqual([]);
  });

  it("moves a linked expense with its item and keeps the expense after item removal", async () => {
    const client = await connect(origin(), modern, await createTrip(origin()));
    const { versions } = await client.read({ kind: "snapshot" });
    const payer = await client.call("tripmate.create", tripmate("Sam"));
    const item = await client.call("item.create", { idempotencyKey: randomUUID(), item: note() });
    const itemId = item.record.id;
    const expense = { ...meal(payer.record.id), itemId, followsItemDate: true };
    const input = { expense, idempotencyKey: randomUUID() };
    await client.error("expense.create", input, invalid);
    await client.call("trip.changeCurrency", { expected: versions.trip, currency: "USD" });
    await client.error(
      "expense.create",
      { ...input, expense: { ...expense, itemId: randomUUID() } },
      invalid,
    );
    const attached = await client.call("expense.create", input);
    expect(attached.record.date).toBe(firstDay);
    await client.error(
      "expense.create",
      { idempotencyKey: randomUUID(), expense: { ...expense, id: randomUUID() } },
      invalid,
    );
    assert(item.orderVersion, "Missing order version after item creation");
    const moved = await client.call("item.move", {
      id: itemId,
      expected: item.version,
      orderExpected: item.orderVersion,
      dayId: lastDay,
      startTime: null,
      beforeId: null,
    });
    const list = await client.read({ kind: "expenses", date: lastDay });
    expect(list.records).toMatchObject([{ record: { id: expense.id, date: lastDay, itemId } }]);
    await client.call("item.remove", { id: itemId, expected: moved.version });
    expect(await client.call("expense.create", input)).toEqual(attached);
    const id = expense.id;
    const detached = await client.read({ kind: "expense", id });
    expect(detached.record).toMatchObject({ ...expense, itemId: null, followsItemDate: false });
    const stale = { id, expected: attached.version };
    expect(await client.error("expense.remove", stale, conflict)).toEqual({
      current: detached.record,
      version: detached.version,
    });
    await client.call("expense.remove", { id, expected: detached.version });
    await client.error("trip.read", { select: { kind: "expense", id } }, notFound);
  });

  it("requires consent for an overpayment and protects all tripmates in the ledger", async () => {
    const client = await connect(origin(), modern, await createTrip(origin()));
    const { versions } = await client.read({ kind: "snapshot" });
    await client.call("trip.changeCurrency", { expected: versions.trip, currency: "USD" });
    const payer = await client.call("tripmate.create", tripmate("Alex"));
    const guest = await client.call("tripmate.create", tripmate("Jo"));
    const fromId = guest.record.id;
    const toId = payer.record.id;
    const lunch = meal(toId);
    const shared = await client.call("expense.create", {
      idempotencyKey: randomUUID(),
      expense: { ...lunch, split: { kind: "equal", friendIds: [fromId, toId] } },
    });
    const split = { kind: "exact", shares: { [fromId]: 900, [toId]: 1500 } } as const;
    const expense = { ...lunch, split };
    const expected = shared.version;
    await client.error(
      "expense.update",
      { expected, expense: { ...expense, amountMinor: 2500 } },
      invalid,
    );
    const bill = await client.call("expense.update", { expected, expense });
    const removePayer = { id: toId, expected: payer.version };
    const removeGuest = { id: fromId, expected: guest.version };
    await client.error("tripmate.remove", removePayer, conflict);
    await client.error("tripmate.remove", removeGuest, conflict);
    expect(await client.read({ kind: "finance" })).toMatchObject({
      currency: "USD",
      balances: { [toId]: 900, [fromId]: -900 },
      suggestions: [{ fromId, toId, amountMinor: 900 }],
    });
    const payment = {
      id: randomUUID(),
      fromId,
      toId,
      amountMinor: 1000,
      currency: "USD",
      note: "Lunch",
      paidAt: "2027-11-08T01:00:00Z",
    };
    const input = { payment, idempotencyKey: randomUUID(), acknowledgeOverpayment: true };
    await client.error(
      "payment.create",
      { ...input, payment: { ...payment, toId: fromId } },
      invalid,
    );
    await client.error("payment.create", { ...input, acknowledgeOverpayment: false }, invalid);
    const paid = await client.call("payment.create", input);
    expect(await client.read({ kind: "finance" })).toMatchObject({
      balances: { [toId]: -100, [fromId]: 100 },
      suggestions: [{ fromId: toId, toId: fromId, amountMinor: 100 }],
    });
    const corrected = await client.call("payment.update", {
      expected: paid.version,
      payment: { ...payment, amountMinor: 900 },
    });
    const id = payment.id;
    await client.error("payment.remove", { id, expected: paid.version }, conflict);
    expect(await client.call("payment.create", input)).toEqual(paid);
    const saved = await client.read({ kind: "payment", id });
    expect(saved.record).toMatchObject({
      amountMinor: 900,
      conversion: { requestedDate: firstDay },
    });
    expect((await client.read({ kind: "payments" })).records).toEqual([corrected]);
    expect(await client.read({ kind: "finance" })).toMatchObject({
      balances: { [toId]: 0, [fromId]: 0 },
      suggestions: [],
    });
    await client.call("expense.remove", { id: lunch.id, expected: bill.version });
    await client.error("tripmate.remove", removeGuest, conflict);
    await client.call("payment.remove", { id, expected: saved.version });
    const { snapshot } = await client.read({ kind: "snapshot" });
    expect(snapshot.settlements).toEqual({});
    expect(snapshot.expenses).toEqual({});
  });
});
