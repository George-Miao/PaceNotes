import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { connect, createTrip, legacy, mcpServer, modern, note } from "../../../tests/support/mcp";
import { type ExternalParams, externalResults } from "./contract";

const invalid = -32602;
const notFound = -32004;
const conflict = -32009;
const dayId = "2027-11-07";
const tomorrow = "2027-11-08";
const late = { train: "late" };
const firstChoice = {
  kind: "create",
  id: "train",
  name: "Morning train",
  dayId,
  optionId: "early",
  optionName: "Early",
} as const;
const addLate = { kind: "addOption", choiceId: "train", optionId: "late", name: "Late" } as const;

describe.skipIf(!process.env.PACENOTES_MCP_TEST_DATABASE_URL)(
  "Alternatives across RPC and MCP",
  () => {
    const origin = mcpServer();

    it("scopes equal linked schedules and their order versions to the chosen option", async () => {
      const trip = await createTrip(origin());
      const editor = await connect(origin(), modern, trip);
      const peer = await connect(origin(), legacy, trip);
      const item = note({ type: "place", place: { placeId: "station" }, startTime: "08:00" });
      const id = item.id;
      await peer.call("item.create", { item, idempotencyKey: randomUUID() });
      const initial = await editor.read({ kind: "alternatives" });
      const first = await editor.call("alternatives.update", {
        expected: initial.version,
        change: { ...firstChoice, itemIds: [id] },
      });
      const copied = await editor.call("alternatives.update", {
        expected: first.version,
        change: { ...addLate, copyFromId: "early", note: "After breakfast" },
      });
      expect(copied.items[id]?.dayId).toBeNull();
      expect(copied.choices[0]?.options[1]).toMatchObject({
        note: "After breakfast",
        placements: [{ itemId: id, dayId, startTime: "08:00" }],
      });
      const early = await peer.read({ kind: "item", id });
      const alternate = await editor.read({ kind: "item", id }, late);
      expect(alternate.record).toEqual(early.record);
      const patch = { startTime: "10:00", title: "Platform 3" };
      const update = { id, patch, expected: alternate.version };
      expect(await peer.error("item.update", update, conflict)).toEqual({
        current: early.record,
        version: early.version,
      });
      const selected = await peer.read({ kind: "snapshot" });
      const displayed = await editor.read({ kind: "snapshot" }, late);
      const edit = await editor.call("item.update", { ...update, displayed: late });
      expect(edit.record).toMatchObject(patch);
      const move = {
        id,
        expected: edit.version,
        orderExpected: displayed.versions.order,
        displayed: late,
        startTime: "11:00",
        dayId: tomorrow,
        beforeId: null,
      };
      await peer.error("item.move", { ...move, orderExpected: selected.versions.order }, conflict);
      await peer.error("item.move", { ...move, dayId: null, startTime: null }, invalid);
      const moved = await editor.call("item.move", move);
      const list = await editor.read({ kind: "items", dayId: tomorrow }, late);
      expect(list.records).toEqual([{ record: moved.record, version: moved.version }]);
      expect((await peer.read({ kind: "item", id })).record).toMatchObject({
        title: patch.title,
        dayId,
        startTime: "08:00",
      });
      const change = { kind: "select", optionId: "late" } as const;
      const latest = await peer.read({ kind: "alternatives" });
      expect(
        await peer.error("alternatives.update", { expected: copied.version, change }, conflict),
      ).toMatchObject({
        version: latest.version,
        current: { choices: latest.choices },
      });
      await peer.call("alternatives.update", { expected: latest.version, change });
      expect((await peer.read({ kind: "item", id })).record).toEqual(moved.record);
      await editor.call("item.remove", { id, expected: moved.version });
      const removed = await editor.read({ kind: "alternatives" });
      expect(removed.items).toEqual({});
      expect(removed.choices[0]?.options.map((option) => option.placements)).toEqual([[], []]);
    });

    it("keeps nested entries out of legacy reads and writes, including reorders and retries", async () => {
      const trip = await createTrip(origin());
      const editor = await connect(origin(), modern, trip);
      const peer = await connect(origin(), legacy, trip);
      async function rpc(method: "trip.read" | "alternatives.update", params: object) {
        const response = await fetch(`${origin()}/api/v1/rpc`, {
          method: "POST",
          headers: { Authorization: `Bearer ${trip}`, "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        });
        expect(response.status).toBe(200);
        return z
          .strictObject({ jsonrpc: z.literal("2.0"), id: z.literal(1), result: z.unknown() })
          .parse(await response.json()).result;
      }
      const a = note();
      const b = note();
      for (const item of [a, b])
        await peer.call("item.create", { item, idempotencyKey: randomUUID() });
      const initial = await peer.read({ kind: "alternatives" });
      const first = externalResults["alternatives.update"].parse(
        await rpc("alternatives.update", {
          expected: initial.version,
          change: { ...firstChoice, itemIds: [] },
        }),
      );
      const branch = await editor.call("alternatives.update", {
        expected: first.version,
        change: addLate,
      });
      const nested = await editor.call("alternatives.update", {
        expected: branch.version,
        change: {
          kind: "create",
          dayId,
          id: "visit",
          name: "Visit",
          parentOptionId: "late",
          optionId: "short",
          optionName: "Short",
          itemIds: [],
        },
      });
      await editor.call("alternatives.update", {
        expected: nested.version,
        change: { kind: "addOption", choiceId: "visit", optionId: "long", name: "Long" },
      });
      const input = {
        optionId: "long",
        item: note({ dayId: tomorrow }),
        idempotencyKey: randomUUID(),
      };
      const id = input.item.id;
      const displayed = { ...late, visit: "long" };
      await editor.error("item.create", { ...input, displayed: { train: "early" } }, invalid);
      const added = await editor.call("item.create", input);
      expect(added.record.dayId).toBe(tomorrow);
      await peer.error("item.create", { ...input, optionId: "short" }, conflict);
      await peer.error("item.create", { item: input.item, idempotencyKey: randomUUID() }, conflict);
      await peer.error("trip.read", { select: { kind: "item", id } }, notFound);
      await peer.error("trip.read", { select: { kind: "item", id }, displayed: late }, notFound);
      await peer.error(
        "trip.read",
        { select: { kind: "snapshot" }, displayed: { train: "short" } },
        invalid,
      );
      expect((await peer.read({ kind: "items", dayId: null })).records).toEqual([]);
      const raw = await rpc("trip.read", { select: { kind: "snapshot" } });
      expect(raw).not.toHaveProperty("snapshot.choices");
      const active = externalResults["trip.read"].parse(raw);
      assert.equal(active.kind, "snapshot");
      expect(active.snapshot.order).toEqual([a.id, b.id]);
      expect(active.snapshot.items).not.toHaveProperty(id);
      expect(active.versions.items).not.toHaveProperty(id);
      const firstPage = await peer.read({ kind: "items", limit: 1 });
      assert(firstPage.nextCursor);
      await editor.error(
        "trip.read",
        { select: { kind: "items", cursor: firstPage.nextCursor }, displayed },
        invalid,
      );
      const reordered = await peer.call("item.reorder", {
        expected: active.versions.order,
        order: [b.id, a.id],
      });
      expect(reordered.order).toEqual([b.id, a.id]);
      const other = await editor.read({ kind: "snapshot" }, displayed);
      expect(other.snapshot.items[id]).toEqual(added.record);
      expect(other.versions.items[id]).toBe(added.version);
      const routed = await editor.call("item.reorder", {
        expected: other.versions.order,
        order: [id, b.id, a.id],
        displayed,
      });
      expect(routed.order).toEqual([id, b.id, a.id]);
      const all = await editor.read({ kind: "alternatives" });
      const changed = await editor.call("alternatives.update", {
        expected: all.version,
        change: { kind: "select", optionId: "long" },
      });
      expect((await peer.read({ kind: "snapshot" })).snapshot.order).toEqual(routed.order);
      await editor.call("alternatives.update", {
        expected: changed.version,
        change: { kind: "removeOption", optionId: "late" },
      });
      expect(await peer.call("item.create", input)).toEqual(added);
      expect((await peer.read({ kind: "item", id })).record.dayId).toBeNull();
      expect((await peer.read({ kind: "alternatives" })).choices).toEqual([]);
    });

    it("preserves independent edits when collapsing a route and rejects replay of a stale copy", async () => {
      const client = await connect(origin(), modern, await createTrip(origin()));
      const original = note({ title: "Meet at the station" });
      await client.call("item.create", { idempotencyKey: randomUUID(), item: original });
      const initial = await client.read({ kind: "alternatives" });
      const first = await client.call("alternatives.update", {
        expected: initial.version,
        change: { ...firstChoice, itemIds: [original.id] },
      });
      const branch = await client.call("alternatives.update", {
        expected: first.version,
        change: addLate,
      });
      const newId = randomUUID();
      const copy = {
        expected: branch.version,
        change: {
          kind: "assign",
          optionId: "late",
          fromOptionId: "early",
          itemId: original.id,
          newId,
        },
      } as const;
      const copied = await client.call("alternatives.update", copy);
      await client.error("alternatives.update", copy, conflict);
      const rename = {
        kind: "editOption",
        optionId: "late",
        name: "Late train",
        note: "After lunch",
      } as const;
      await client.error(
        "alternatives.update",
        {
          expected: copied.version,
          change: { ...rename, note: "x".repeat(4001) },
        },
        invalid,
      );
      const edited = await client.call("alternatives.update", {
        expected: copied.version,
        change: rename,
      });
      expect(edited.choices[0]?.options[1]).toMatchObject({
        note: rename.note,
        placements: [{ itemId: newId }],
      });
      const duplicate = await client.read({ kind: "item", id: newId }, late);
      await client.call("item.update", {
        id: newId,
        expected: duplicate.version,
        displayed: late,
        patch: { title: "Meet on the platform" },
      });
      const latest = await client.read({ kind: "alternatives" });
      const collapsed = await client.call("alternatives.update", {
        expected: latest.version,
        change: { kind: "collapse", choiceId: "train" },
      });
      expect(collapsed.choices).toEqual([]);
      expect(collapsed.items[original.id]).toMatchObject({ title: original.title, dayId });
      const inbox = await client.read({ kind: "items", dayId: null });
      expect(inbox.records).toMatchObject([
        { record: { id: newId, title: "Meet on the platform" } },
      ]);
    });

    it("validates inactive local times and freezes an attached expense at its displayed date", async () => {
      const trip = await createTrip(origin(), { timeZone: "UTC" });
      const client = await connect(origin(), modern, trip);
      const { versions } = await client.read({ kind: "snapshot" });
      const priced = await client.call("trip.changeCurrency", {
        expected: versions.trip,
        currency: "USD",
      });
      const item = note({ type: "place", dayId: tomorrow, place: { placeId: "park" } });
      const id = item.id;
      await client.call("item.create", { item, idempotencyKey: randomUUID() });
      const initial = await client.read({ kind: "alternatives" });
      const choice = await client.call("alternatives.update", {
        expected: initial.version,
        change: { ...firstChoice, itemIds: [id] },
      });
      const branch = await client.call("alternatives.update", {
        expected: choice.version,
        change: addLate,
      });
      await client.call("alternatives.update", {
        expected: branch.version,
        change: { kind: "assign", optionId: "late", itemId: id, fromOptionId: "early" },
      });
      const route = await client.read({ kind: "snapshot" }, late);
      const expected = route.versions.items[id];
      assert(expected);
      const moved = await client.call("item.move", {
        id,
        expected,
        orderExpected: route.versions.order,
        displayed: late,
        dayId,
        startTime: "01:30",
        beforeId: null,
      });
      const changeZone = { expected: priced.version, patch: { timeZone: "America/New_York" } };
      expect(await client.error("trip.update", changeZone, invalid)).toEqual({
        offsets: ["-04:00", "-05:00"],
      });
      await client.call("item.update", {
        id,
        expected: moved.version,
        displayed: late,
        timeChoice: "later",
        patch: {},
      });
      await client.call("trip.update", changeZone);
      const payerId = randomUUID();
      await client.call("tripmate.create", {
        id: payerId,
        name: "Rae",
        color: "#124567",
        idempotencyKey: randomUUID(),
      });
      const expense: ExternalParams<"expense.create">["expense"] = {
        id: randomUUID(),
        description: "Breakfast",
        category: "food",
        amountMinor: 500,
        currency: "USD",
        payerId,
        split: { kind: "payer" },
        itemId: id,
        date: null,
        followsItemDate: true,
      };
      const saved = await client.call("expense.create", {
        expense,
        displayed: late,
        idempotencyKey: randomUUID(),
      });
      expect(saved.record).toMatchObject({
        itemId: id,
        followsItemDate: false,
        date: dayId,
        conversion: { requestedDate: dayId },
      });
      const all = await client.read({ kind: "alternatives" });
      await client.call("alternatives.update", {
        expected: all.version,
        change: { kind: "remove", optionId: "late", itemId: id },
      });
      const remaining = await client.read({ kind: "snapshot" }, late);
      expect(remaining.snapshot.items).not.toHaveProperty(id);
      expect(remaining.snapshot.expenses).toEqual({ [expense.id]: saved.record });
      expect((await client.read({ kind: "item", id })).record.dayId).toBe(tomorrow);
    });
  },
);
