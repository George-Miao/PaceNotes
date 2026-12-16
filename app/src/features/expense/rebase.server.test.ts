import { setImmediate } from "node:timers/promises";
import { afterEach, expect, it, vi } from "vitest";
import {
  readTripDocument,
  removeSettlement,
  upsertExpense,
  upsertSettlement,
} from "../collaboration/document";
import { expenseFor, financeIds, financialDocument } from "../collaboration/document-fixtures";
import type { Settlement } from "./model";
import { prepareCurrencyChange } from "./rebase.server";

const day = (n: number) => `2027-01-${String(n).padStart(2, "0")}`;
const id = (n: number) => `00000000-0000-4000-8001-${String(n).padStart(12, "0")}`;
const meal = expenseFor(financeIds.meal);

function payment(n: number): Settlement {
  const amountMinor = 100 + n;
  const date = day(n + 1);
  return {
    id: id(n),
    fromId: financeIds.bob,
    toId: financeIds.alice,
    currency: "EUR",
    amountMinor,
    note: "",
    paidAt: `${date}T00:15:00Z`,
    conversion: { ...meal.conversion, amountMinor, requestedDate: date, observedDate: date },
  };
}

function ledger() {
  const document = financialDocument();
  for (let n = 1; n <= 5; n++) upsertExpense(document, { ...expenseFor(id(n)), date: day(n) });
  for (let n = 6; n <= 10; n++) upsertSettlement(document, payment(n));
  return document;
}

function provider(scope: string, wait?: (date: string) => Promise<void>) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-02-01T00:00:00Z"));
  // Separate provider URLs keep the historical quote cache local to each test.
  vi.stubEnv("FRANKFURTER_URL", `https://rates.test/${scope}`);
  const dates: string[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    const date = url.searchParams.get("date");
    if (!date) throw new Error("Expected a historical rate");
    dates.push(date);
    await wait?.(date);
    const [base, quote] = url.pathname.split("/").slice(-2);
    return Response.json({ base, quote, date, rate: Number(date.slice(-2)) });
  });
  return dates;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("shares four lookups across expenses and payments and commits out-of-order results together", async () => {
  const document = ledger();
  const before = readTripDocument(document);
  const updates = vi.fn();
  document.on("update", updates);
  let active = 0;
  let peak = 0;
  let last = "";
  const dates = provider("mixed", async (date) => {
    active++;
    peak = Math.max(peak, active);
    // Keep the first expense in flight while the other slots reach the payments.
    if (date === day(1)) await setImmediate();
    else await Promise.resolve();
    last = date;
    active--;
  });
  const commit = await prepareCurrencyChange(before, "USD", {
    ...before,
    timeZone: "America/New_York",
  });
  expect(peak).toBe(4);
  expect(last).toBe(day(1));
  expect(dates).toHaveLength(10);
  expect(updates).not.toHaveBeenCalled();
  expect(commit(document, readTripDocument(document))).toBe(true);
  expect(updates).toHaveBeenCalledTimes(1);
  const after = readTripDocument(document);
  expect(after).toMatchObject({ currency: "USD", timeZone: "America/New_York" });
  for (let n = 1; n <= 10; n++) {
    const record = n <= 5 ? after.expenses[id(n)] : after.settlements[id(n)];
    expect(record?.conversion).toMatchObject({
      requestedDate: day(n),
      amountMinor: (n <= 5 ? 1000 : 100 + n) * n,
      stale: false,
    });
  }
  document.destroy();
});

it("refreshes only stale rows, sharing pending and cached quotes without sharing amounts", async () => {
  const document = financialDocument();
  const dates = provider("refresh");
  const date = day(7);
  for (let n = 1; n <= 4; n++) {
    upsertExpense(document, {
      ...expenseFor(id(n)),
      currency: "USD",
      amountMinor: n * 100,
      date: n === 1 ? null : date,
      conversion: { ...meal.conversion, stale: true, observedDate: date },
    });
  }
  const paid = payment(6);
  upsertSettlement(document, {
    ...paid,
    currency: "USD",
    conversion: { ...paid.conversion, stale: true },
  });
  upsertExpense(document, { ...meal, conversion: { ...meal.conversion, stale: true } });
  const fresh = payment(8);
  upsertSettlement(document, {
    ...fresh,
    currency: "GBP",
    conversion: { ...fresh.conversion, source: "saved" },
  });
  const before = readTripDocument(document);
  const commit = await prepareCurrencyChange(before, "EUR");
  expect(commit(document, before)).toBe(true);
  const after = readTripDocument(document);
  expect(dates).toEqual([date]);
  expect(after.expenses[id(1)]?.conversion).toMatchObject({
    amountMinor: 700,
    requestedDate: null,
  });
  expect(after.expenses[id(2)]?.conversion).toMatchObject({
    amountMinor: 1400,
    requestedDate: date,
  });
  expect(after.expenses[meal.id]?.conversion).toMatchObject({ source: "identity", stale: false });
  expect(after.settlements[paid.id]?.conversion).toMatchObject({ amountMinor: 742, stale: false });
  expect(after.settlements[fresh.id]).toEqual(before.settlements[fresh.id]);
  document.destroy();
});

it("stops claiming records on the first failed quote, including when other lookups finish late", async () => {
  const document = ledger();
  const before = readTripDocument(document);
  const error = new Error("Rate unavailable");
  const remaining = Promise.withResolvers<void>();
  const dates = provider("failure", async (date) => {
    if (date === day(1)) return;
    if (date === day(2)) {
      await setImmediate();
      throw error;
    }
    await remaining.promise;
    if (date === day(3)) throw new Error("Late failure");
  });
  await expect(prepareCurrencyChange(before, "USD")).rejects.toBe(error);
  const started = dates.length;
  remaining.resolve();
  await setImmediate();
  expect(started).toBeLessThan(10);
  expect(dates).toHaveLength(started);
  expect(readTripDocument(document)).toEqual(before);
  document.destroy();
});

it("refuses the entire rebase if a collaborator removes a payment during lookup", async () => {
  const document = ledger();
  const release = Promise.withResolvers<void>();
  provider("conflict", () => release.promise);
  const pending = prepareCurrencyChange(readTripDocument(document), "USD");
  removeSettlement(document, id(10));
  const edited = readTripDocument(document);
  release.resolve();
  const commit = await pending;
  expect(commit(document, edited)).toBe(false);
  expect(readTripDocument(document)).toEqual(edited);
  document.destroy();
});
