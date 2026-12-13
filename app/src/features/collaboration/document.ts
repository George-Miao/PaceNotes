import * as Y from "yjs";
import { z } from "zod";
import {
  type Conversion,
  currencySchema,
  type Expense,
  expenseSchema,
  type Friend,
  financialIdSchema,
  friendSchema,
  type Settlement,
  settlementSchema,
} from "../expense/model";
import {
  calendarDayMinutes,
  calendarMinimumMinutes,
  calendarMinuteForTime,
  timeForCalendarMinute,
} from "../trip/calendar-layout";
import {
  type CalendarStartHour,
  calendarStartHourSchema,
  defaultCalendarStartHour,
  distanceUnitSchema,
  type ItineraryItem,
  lodgingForDates,
  placeReferenceSchema,
  type TripItem,
  type TripSettings,
  type TripSnapshot,
  travelModeSchema,
  tripDates,
  tripItemSchema,
  tripLanguageSchema,
  tripSettingsSchema,
  validateItemTimes,
} from "../trip/model";

export function createTripSnapshotStore(document: Y.Doc) {
  let snapshot: TripSnapshot | undefined;
  const subscribers = new Set<() => void>();
  const invalidate = ({ changed }: Y.Transaction) => {
    if (!changed.size) return;
    snapshot = undefined;
    for (const notify of subscribers) notify();
  };
  document.on("afterTransaction", invalidate);
  return {
    getSnapshot() {
      snapshot ??= readTripDocument(document);
      return snapshot;
    },
    subscribe(notify: () => void) {
      subscribers.add(notify);
      return () => {
        subscribers.delete(notify);
      };
    },
    destroy() {
      document.off("afterTransaction", invalidate);
      subscribers.clear();
    },
  };
}

export function observeTripCurrency(document: Y.Doc, callback: () => void): () => void {
  const metadata = document.getMap(metadataKey);
  let currency = metadata.get("currency");
  const observe = () => {
    const next = metadata.get("currency");
    if (next === currency) return;
    currency = next;
    callback();
  };
  document.on("afterTransaction", observe);
  return () => document.off("afterTransaction", observe);
}

export function createTripUndoManager(document: Y.Doc): Y.UndoManager {
  const metadata = document.getMap(metadataKey);
  const history = new Y.UndoManager(
    [
      metadata,
      document.getMap(itemsKey),
      document.getArray(orderKey),
      document.getMap(friendsKey),
      document.getMap(expensesKey),
      document.getMap(settlementsKey),
    ],
    {
      captureTransaction: ({ local }) => local,
      // Yjs adds this manager to the set. Do not share the set between sessions.
      trackedOrigins: new Set([
        "trip-field",
        "upsert-friend",
        "upsert-expense",
        "remove-expense",
        "upsert-settlement",
        "remove-settlement",
        "add-item",
        "update-item",
        "delete-item",
        "reorder-item",
        "delete-day",
        "calendar-item",
      ]),
    },
  );
  // Run after the manager records the transaction, including any local edits
  // in the same transaction as a currency change. Neither stack can cross it.
  observeTripCurrency(document, () => history.clear());
  return history;
}

const metadataKey = "metadata";
const orderKey = "order";
const itemsKey = "items";
const friendsKey = "friends";
const expensesKey = "expenses";
const settlementsKey = "settlements";

const datesSchema = z.object({ startDate: z.iso.date(), endDate: z.iso.date() });

// One register keeps a date range valid when two editors change opposite edges.
function tripRange(metadata: Y.Map<unknown>) {
  const dates = datesSchema.safeParse(
    metadata.get("dates") ?? {
      startDate: metadata.get("startDate"),
      endDate: metadata.get("endDate"),
    },
  );
  return dates.success ? dates.data : { startDate: "", endDate: "" };
}

function writeRange(metadata: Y.Map<unknown>, startDate: string, endDate: string) {
  metadata.set("dates", { startDate, endDate });
  metadata.delete("startDate");
  metadata.delete("endDate");
}

function daysFor({ startDate, endDate }: ReturnType<typeof tripRange>) {
  return tripDates(startDate, endDate).map((date) => ({ id: date, date }));
}

// Concurrent moves can insert the same ID twice. Never let a duplicate or
// a stale position hide a record, including before the next local reorder.
function orderedIds(document: Y.Doc, keys: Iterable<string>): string[] {
  const remaining = new Set(keys);
  const result: string[] = [];
  for (const id of document.getArray<string>(orderKey).toArray()) {
    if (remaining.delete(id)) result.push(id);
  }
  if (remaining.size) result.push(...Array.from(remaining).sort());
  return result;
}

function writeOrder(document: Y.Doc, ids: readonly string[]) {
  const order = document.getArray<string>(orderKey);
  const previous = order.toArray();
  let start = 0;
  while (start < previous.length && previous[start] === ids[start]) start++;
  let tail = 0;
  while (
    tail < previous.length - start &&
    tail < ids.length - start &&
    previous[previous.length - tail - 1] === ids[ids.length - tail - 1]
  )
    tail++;
  const remove = previous.length - start - tail;
  if (remove > 0) order.delete(start, remove);
  if (ids.length - tail > start) order.insert(start, ids.slice(start, ids.length - tail));
}

export function encodeTripDocument(snapshot: TripSnapshot): Uint8Array {
  const document = new Y.Doc();
  try {
    initializeTripDocument(document, snapshot);
    return Y.encodeStateAsUpdate(document);
  } finally {
    document.destroy();
  }
}

export function decodePublicItinerary(data: Uint8Array): PublicItinerary {
  const document = new Y.Doc();
  try {
    Y.applyUpdate(document, data);
    return readPublicItinerary(document);
  } finally {
    document.destroy();
  }
}

export function initializeTripDocument(document: Y.Doc, snapshot: TripSnapshot): void {
  document.transact(() => {
    const metadata = document.getMap<unknown>(metadataKey);
    metadata.set("id", snapshot.id);
    metadata.set("title", snapshot.title);
    writeRange(metadata, snapshot.startDate, snapshot.endDate);
    metadata.set("timeZone", snapshot.timeZone);
    metadata.set("destination", snapshot.destination);
    metadata.set("defaultTravelMode", snapshot.defaultTravelMode);
    metadata.set("tripLanguage", snapshot.tripLanguage);
    metadata.delete("language");
    metadata.delete("uiLanguage");
    metadata.set("distanceUnit", snapshot.distanceUnit);
    metadata.set("calendarStartHour", snapshot.calendarStartHour);
    metadata.set("currency", snapshot.currency ?? null);
    metadata.delete("calendarHours");

    writeOrder(document, snapshot.order);

    const items = document.getMap<Y.Map<unknown>>(itemsKey);
    for (const [id, item] of Object.entries(snapshot.items)) items.set(id, recordToMap(item));
    const friends = document.getMap<Y.Map<unknown>>(friendsKey);
    for (const [id, friend] of Object.entries(snapshot.friends ?? {}))
      friends.set(id, recordToMap(friend));
    const expenses = document.getMap<Y.Map<unknown>>(expensesKey);
    for (const expense of Object.values(snapshot.expenses))
      saveExpense(expenses, expense, snapshot.currency);
    const settlements = document.getMap<Y.Map<unknown>>(settlementsKey);
    for (const payment of Object.values(snapshot.settlements))
      upsertRecord(settlements, {
        ...payment,
        conversion: storedQuote(payment, snapshot.currency),
      });
  }, "initialize");
}

export function readTripDocument(document: Y.Doc): TripSnapshot {
  const metadata = document.getMap<unknown>(metadataKey);
  const range = tripRange(metadata);
  const items = readItems(document, range);
  const destination = placeReferenceSchema.safeParse(metadata.get("destination"));
  const legacyLanguage = tripLanguageSchema.safeParse(metadata.get("language"));
  const tripLanguage = tripLanguageSchema.nullable().safeParse(metadata.get("tripLanguage"));
  const distanceUnit = distanceUnitSchema.safeParse(metadata.get("distanceUnit"));
  const defaultTravelMode = travelModeSchema.safeParse(metadata.get("defaultTravelMode"));
  const calendarStartHour = calendarStartHourSchema.safeParse(metadata.get("calendarStartHour"));

  const storedCurrency = currencySchema.nullable().safeParse(metadata.get("currency"));
  const currency = storedCurrency.success ? storedCurrency.data : null;
  const references = new Set<string>();
  const expenses: Record<string, Expense> = {};
  document.getMap<Y.Map<unknown>>(expensesKey).forEach((value, key) => {
    if (!(value instanceof Y.Map)) return;
    const parsed = readExpense(value);
    if (!parsed.success || parsed.data.id !== key) return;
    const expense = parsed.data;
    checkQuote(value, expense, currency);
    expenses[key] = expense;
    references.add(expense.payerId);
    for (const id of splitParticipants(expense)) references.add(id);
  });
  // A concurrent attachment race can leave two CRDT records pointing at one item.
  // Project the same lexical winner on every replica, even before normalization syncs.
  const occupied = new Set<string>();
  for (const id of Object.keys(expenses).sort()) {
    const expense = expenses[id];
    if (!expense) continue;
    if (!expense.itemId) {
      if (expense.followsItemDate) expenses[id] = detachedExpense(expense);
      continue;
    }
    const item = items[expense.itemId];
    if (!item || occupied.has(expense.itemId)) {
      expenses[id] = detachedExpense(expense);
      continue;
    }
    occupied.add(expense.itemId);
    if (expense.followsItemDate && validItemDate(item.dayId) && expense.date !== item.dayId) {
      expenses[id] = datedExpense(expense, item.dayId);
    }
  }
  const settlements: Record<string, Settlement> = {};
  document.getMap<Y.Map<unknown>>(settlementsKey).forEach((value, key) => {
    if (!(value instanceof Y.Map)) return;
    const parsed = settlementSchema.safeParse(value.toJSON());
    if (!parsed.success || parsed.data.id !== key) return;
    checkQuote(value, parsed.data, currency);
    settlements[key] = parsed.data;
    references.add(parsed.data.fromId);
    references.add(parsed.data.toId);
  });
  const { friends } = projectFriends(document.getMap<Y.Map<unknown>>(friendsKey), references);
  return {
    id: String(metadata.get("id") ?? ""),
    title: String(metadata.get("title") ?? "Untitled trip"),
    ...range,
    timeZone: String(metadata.get("timeZone") ?? "UTC"),
    destination: destination.success ? destination.data : { placeId: "" },
    tripLanguage: tripLanguage.success
      ? tripLanguage.data
      : legacyLanguage.success
        ? legacyLanguage.data
        : null,
    distanceUnit: distanceUnit.success ? distanceUnit.data : "metric",
    defaultTravelMode: defaultTravelMode.success ? defaultTravelMode.data : "DRIVING",
    calendarStartHour: calendarStartHour.success
      ? calendarStartHour.data
      : defaultCalendarStartHour,
    days: daysFor(range),
    order: orderedIds(document, Object.keys(items)),
    items,
    currency,
    friends,
    expenses,
    settlements,
  };
}

function readItems(document: Y.Doc, range: ReturnType<typeof tripRange>) {
  const items: Record<string, TripItem> = Object.create(null);
  document.getMap<Y.Map<unknown>>(itemsKey).forEach((value, key) => {
    if (!(value instanceof Y.Map)) return;
    const parsed = tripItemSchema.safeParse(value.toJSON());
    if (!parsed.success || parsed.data.id !== key) return;
    const item = parsed.data;
    if (item.dayId && (item.dayId < range.startDate || item.dayId > range.endDate)) {
      item.dayId = null;
    }
    items[key] = item;
  });
  return items;
}

/** Only this allowlist crosses the public web boundary. Never return a Yjs update,
 * the snapshot, unparsed day objects, or private reservation/ledger data here. */
export function readPublicItinerary(document: Y.Doc): PublicItinerary {
  const metadata = document.getMap<unknown>(metadataKey);
  const title = metadata.get("title");
  const timeZone = metadata.get("timeZone");
  const language = tripLanguageSchema.safeParse(
    metadata.get("tripLanguage") ?? metadata.get("language"),
  );
  const destination = placeReferenceSchema.safeParse(metadata.get("destination"));
  const range = tripRange(metadata);
  const records = readItems(document, range);
  const startHour = calendarStartHourSchema.safeParse(metadata.get("calendarStartHour"));
  const items: PublicItinerary["items"] = [];
  for (const key of orderedIds(document, Object.keys(records))) {
    const item = records[key];
    if (!item) continue;
    items.push({
      id: item.id,
      type: item.type,
      dayId: item.dayId,
      title: item.title,
      details: item.details,
      startTime: item.startTime,
      timeChoice: item.timeChoice ?? null,
      durationMinutes: item.durationMinutes,
      travelMode: item.travelMode,
      place: item.place ? { placeId: item.place.placeId } : null,
      lodging: item.lodging && {
        startDate: item.lodging.startDate,
        endDate: item.lodging.endDate,
        leaveTimes: item.lodging.leaveTimes,
      },
      transport: item.transport && {
        mode: item.transport.mode,
        customMode: item.transport.customMode,
        from: item.transport.from && { placeId: item.transport.from.placeId },
        to: item.transport.to && { placeId: item.transport.to.placeId },
      },
    });
  }
  return {
    title: typeof title === "string" ? title : "",
    timeZone: typeof timeZone === "string" ? timeZone : "UTC",
    destinationPlaceId: destination.success ? destination.data.placeId : "",
    tripLanguage: language.success ? language.data : null,
    calendarStartHour: startHour.success ? startHour.data : defaultCalendarStartHour,
    days: daysFor(range),
    items,
  };
}

export type PublicItinerary = {
  title: string;
  timeZone: string;
  destinationPlaceId: string;
  tripLanguage: TripSnapshot["tripLanguage"];
  calendarStartHour: CalendarStartHour;
  days: TripSnapshot["days"];
  items: ItineraryItem[];
};

export function setTripField(
  document: Y.Doc,
  field: "title" | "defaultTravelMode" | "destination" | "timeZone",
  value: unknown,
): void {
  document.transact(() => document.getMap(metadataKey).set(field, value), "trip-field");
}

function writeTripCurrency(document: Y.Doc, currency: string, origin: string): void {
  const parsed = currencySchema.parse(currency);
  const metadata = document.getMap<unknown>(metadataKey);
  const current = metadata.get("currency");
  if (
    current !== null &&
    current !== undefined &&
    current !== parsed &&
    (document.getMap(expensesKey).size > 0 || document.getMap(settlementsKey).size > 0)
  ) {
    throw new Error("Rebase expenses and settlements before changing the trip currency");
  }
  if (current !== parsed) {
    document.transact(() => metadata.set("currency", parsed), origin);
  }
}

export function setTripCurrency(document: Y.Doc, currency: string): void {
  writeTripCurrency(document, currency, "trip-currency");
}

export function initializeTripCurrency(document: Y.Doc, currency: string): void {
  writeTripCurrency(document, currency, "initialize-trip-currency");
}

function writeFriends(document: Y.Doc, updates: readonly Friend[], origin: string): void {
  if (!updates.length) return;
  const parsed = updates.map((friend) => friendSchema.parse(friend));
  const friends = document.getMap<Y.Map<unknown>>(friendsKey);
  const names = new Map(
    Object.values(projectFriends(friends).friends).map((friend) => [
      friend.id,
      friend.name.toLowerCase(),
    ]),
  );
  for (const friend of parsed) names.set(friend.id, friend.name.toLowerCase());
  if (new Set(names.values()).size !== names.size) {
    throw new Error("A tripmate with this name already exists");
  }
  document.transact(() => {
    for (const friend of parsed) {
      upsertRecord(friends, friend);
      friends.get(friend.id)?.delete("removed");
    }
  }, origin);
}

export function upsertFriends(document: Y.Doc, updates: readonly Friend[]): void {
  writeFriends(document, updates, "upsert-friend");
}

export function upsertFriend(document: Y.Doc, friend: Friend): void {
  upsertFriends(document, [friend]);
}

export function createTripmate(document: Y.Doc, friend: Friend): void {
  writeFriends(document, [friend], "create-tripmate");
}

export function removeTripmate(document: Y.Doc, id: string): void {
  const parsed = financialIdSchema.parse(id);
  for (const record of document.getMap<Y.Map<unknown>>(expensesKey).values()) {
    if (!(record instanceof Y.Map)) continue;
    const expense = readExpense(record);
    if (
      expense.success &&
      (expense.data.payerId === parsed || splitParticipants(expense.data).has(parsed))
    ) {
      throw new Error("Tripmate has financial records");
    }
  }
  for (const record of document.getMap<Y.Map<unknown>>(settlementsKey).values()) {
    if (!(record instanceof Y.Map)) continue;
    const payment = settlementSchema.safeParse(record.toJSON());
    if (payment.success && (payment.data.fromId === parsed || payment.data.toId === parsed)) {
      throw new Error("Tripmate has financial records");
    }
  }
  // Keep the identity for concurrent expenses and for local undo. Hide it
  // until it is referenced, then show it as an archived tripmate.
  const friend = document.getMap<Y.Map<unknown>>(friendsKey).get(parsed);
  if (!friend) return;
  document.transact(() => {
    friend.set("archived", true);
    friend.set("removed", true);
  }, "remove-tripmate");
}

function quoteCurrency(document: Y.Doc, expected: string | undefined): string {
  const currency = currencySchema.safeParse(document.getMap(metadataKey).get("currency"));
  if (!currency.success) throw new Error("Choose a trip currency first");
  if (expected !== undefined && currency.data !== expected)
    throw new Error("Trip currency changed while converting");
  return currency.data;
}

function storedQuote(
  record: Expense | Settlement,
  target: string | null,
  quote = record.conversion,
) {
  return {
    ...quote,
    sourceAmount: record.amountMinor,
    sourceCurrency: record.currency,
    targetCurrency: target,
  };
}

// Quotes are independently refreshed. A concurrent change to either side of
// the currency pair invalidates the quote, never the original amount.
function checkQuote(map: Y.Map<unknown>, record: Expense | Settlement, currency: string | null) {
  const quote = map.get("conversion");
  if (!quote || typeof quote !== "object" || !("targetCurrency" in quote)) return;
  if (
    quote.targetCurrency !== currency ||
    !("sourceAmount" in quote) ||
    quote.sourceAmount !== record.amountMinor ||
    !("sourceCurrency" in quote) ||
    quote.sourceCurrency !== record.currency
  ) {
    record.conversion.stale = true;
  }
}

function readExpense(record: Y.Map<unknown>) {
  const raw = record.toJSON();
  // Older documents store the amount and split as independent fields.
  const terms = raw.terms;
  if (terms && typeof terms === "object") {
    raw.amountMinor = terms.amountMinor;
    raw.currency = terms.currency;
    raw.split = terms.split;
  }
  return expenseSchema.safeParse(raw);
}

function saveExpense(root: Y.Map<Y.Map<unknown>>, expense: Expense, target: string | null) {
  const { amountMinor, currency, split, ...fields } = expense;
  const terms = { amountMinor, currency, split };
  const record = root.get(expense.id);
  const previous = record?.get("terms");
  const conversion = storedQuote(expense, target);
  upsertRecord(root, { ...fields, terms, conversion });
  // A split-only edit and an amount edit must compete for the same keys,
  // even if one editor reused the old quote.
  if (record && record.get("terms") !== previous && record.get("conversion") !== conversion) {
    record.set("conversion", conversion);
  }
  if (record?.has("amountMinor")) {
    record.delete("amountMinor");
    record.delete("currency");
    record.delete("split");
  }
}

function writeExpense(
  document: Y.Doc,
  expense: Expense,
  origin: string,
  expectedCurrency?: string,
): void {
  const parsed = expenseSchema.parse(expense);
  const target = quoteCurrency(document, expectedCurrency);
  const expenses = document.getMap<Y.Map<unknown>>(expensesKey);
  const stored = expenses.get(parsed.id);
  const previous = stored instanceof Y.Map ? readExpense(stored) : null;
  const prior = previous?.success ? previous.data : null;
  const friends = document.getMap<Y.Map<unknown>>(friendsKey);
  const oldSplit = prior ? splitParticipants(prior) : new Set<string>();
  const nextSplit = splitParticipants(parsed);
  const participants = new Set([parsed.payerId, ...nextSplit]);
  for (const id of participants) {
    const friend = friends.get(id);
    const valid = friend instanceof Y.Map ? friendSchema.safeParse(friend.toJSON()) : null;
    if (!valid?.success) throw new Error("Choose a tripmate on this trip");
    if (
      valid.data.archived &&
      ((id === parsed.payerId && prior?.payerId !== id) || (nextSplit.has(id) && !oldSplit.has(id)))
    ) {
      throw new Error("Archived tripmates cannot be added as payers or split participants");
    }
  }
  let next = parsed;
  if (parsed.itemId) {
    const item = document.getMap<Y.Map<unknown>>(itemsKey).get(parsed.itemId);
    if (!(item instanceof Y.Map)) throw new Error("Attached item no longer exists");
    for (const [id, record] of expenses) {
      if (id === parsed.id || !(record instanceof Y.Map)) continue;
      if (record.get("itemId") === parsed.itemId) {
        throw new Error("This item already has an expense");
      }
    }
    const dayId = item.get("dayId");
    if (parsed.followsItemDate && validItemDate(dayId)) {
      next = datedExpense(parsed, dayId);
    }
  } else if (
    parsed.followsItemDate ||
    (prior?.itemId && prior.followsItemDate && parsed.date === prior.date)
  ) {
    next = detachedExpense({ ...parsed, followsItemDate: true });
  }
  if (
    prior &&
    prior.date !== next.date &&
    next.conversion.source !== "identity" &&
    next.conversion.requestedDate !== next.date &&
    !next.conversion.stale
  ) {
    next = { ...next, conversion: { ...next.conversion, stale: true } };
  }
  document.transact(() => saveExpense(expenses, next, target), origin);
}

export function upsertExpense(document: Y.Doc, expense: Expense, expectedCurrency?: string): void {
  writeExpense(document, expense, "upsert-expense", expectedCurrency);
}

export function refreshExpenseConversion(
  document: Y.Doc,
  expense: Expense,
  expectedCurrency?: string,
): void {
  writeExpense(document, expense, "refresh-expense-conversion", expectedCurrency);
}

export function removeExpense(document: Y.Doc, id: string): void {
  const parsed = financialIdSchema.parse(id);
  document.transact(() => document.getMap(expensesKey).delete(parsed), "remove-expense");
}

function writeSettlement(
  document: Y.Doc,
  settlement: Settlement,
  origin: string,
  expectedCurrency?: string,
): void {
  const parsed = settlementSchema.parse(settlement);
  const target = quoteCurrency(document, expectedCurrency);
  const friends = document.getMap<Y.Map<unknown>>(friendsKey);
  for (const id of [parsed.fromId, parsed.toId]) {
    const friend = friends.get(id);
    if (!(friend instanceof Y.Map) || !friendSchema.safeParse(friend.toJSON()).success) {
      throw new Error("Choose a tripmate on this trip");
    }
  }
  document.transact(
    () =>
      upsertRecord(document.getMap<Y.Map<unknown>>(settlementsKey), {
        ...parsed,
        conversion: storedQuote(parsed, target),
      }),
    origin,
  );
}

export function upsertSettlement(
  document: Y.Doc,
  settlement: Settlement,
  expectedCurrency?: string,
): void {
  writeSettlement(document, settlement, "upsert-settlement", expectedCurrency);
}

export function refreshSettlementConversion(
  document: Y.Doc,
  settlement: Settlement,
  expectedCurrency?: string,
): void {
  writeSettlement(document, settlement, "refresh-settlement-conversion", expectedCurrency);
}

export function removeSettlement(document: Y.Doc, id: string): void {
  const parsed = financialIdSchema.parse(id);
  document.transact(() => document.getMap(settlementsKey).delete(parsed), "remove-settlement");
}

function prepareTripSettings(document: Y.Doc, settings: TripSettings) {
  const parsed = tripSettingsSchema.parse(settings);
  const metadata = document.getMap(metadataKey);
  const range = tripRange(metadata);
  const resize = range.startDate !== parsed.startDate || range.endDate !== parsed.endDate;
  const zone = parsed.timeZone;
  const newZone = zone !== undefined && metadata.get("timeZone") !== zone;
  const nextItems: TripItem[] = [];
  if (resize || newZone) {
    for (const item of document.getMap<Y.Map<unknown>>(itemsKey).values()) {
      const current = tripItemSchema.parse(item.toJSON());
      const next = resize
        ? itemForTripRange(current, parsed, parsed.endDate < range.endDate)
        : current;
      if (newZone) validateItemTimes(next, zone);
      if (next !== current) nextItems.push(next);
    }
  }
  return { metadata, parsed, resize, nextItems };
}

export function validateTripSettings(document: Y.Doc, settings: TripSettings): void {
  prepareTripSettings(document, settings);
}

type Revaluation = { id: string; conversion: Conversion };

export function applyTripCurrencyChange(
  document: Y.Doc,
  snapshot: TripSnapshot,
  currency: string,
  expenses: Revaluation[],
  payments: Revaluation[],
  settings?: TripSettings,
): void {
  const change = settings && prepareTripSettings(document, settings);
  const costs = document.getMap<Y.Map<unknown>>(expensesKey);
  const settlements = document.getMap<Y.Map<unknown>>(settlementsKey);
  document.transact(() => {
    for (const { id, conversion } of expenses) {
      const record = costs.get(id);
      const expense = snapshot.expenses[id];
      if (!record || !expense) continue;
      writeAttachment(record, expense);
      record.set("conversion", storedQuote(expense, currency, conversion));
    }
    for (const { id, conversion } of payments) {
      const payment = snapshot.settlements[id];
      if (payment)
        settlements.get(id)?.set("conversion", storedQuote(payment, currency, conversion));
    }
    if (currency !== snapshot.currency) document.getMap(metadataKey).set("currency", currency);
    if (change) saveSettings(document, change);
  }, "rebase-trip-currency");
}

export function setTripSettings(document: Y.Doc, settings: TripSettings): void {
  saveSettings(document, prepareTripSettings(document, settings));
}

function saveSettings(document: Y.Doc, change: ReturnType<typeof prepareTripSettings>) {
  const { metadata, parsed, resize, nextItems } = change;
  document.transact(() => {
    const { startDate, endDate, ...fields } = parsed;
    if (resize) writeRange(metadata, startDate, endDate);
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined && metadata.get(key) !== value) metadata.set(key, value);
    }
    metadata.delete("language");
    metadata.delete("uiLanguage");
    metadata.delete("calendarHours");
    for (const next of nextItems) saveItem(document, next);
  }, "trip-settings");
}

export function addTripDay(document: Y.Doc, edge: "before" | "after"): string | null {
  const metadata = document.getMap<unknown>(metadataKey);
  const { startDate, endDate } = tripRange(metadata);
  if (tripDates(startDate, endDate).length >= 30) return null;
  const date = edge === "before" ? shiftDate(startDate, -1) : shiftDate(endDate, 1);
  document.transact(() => {
    writeRange(metadata, edge === "before" ? date : startDate, edge === "after" ? date : endDate);
  }, "add-day");
  return date;
}

function saveItem(document: Y.Doc, next: TripItem) {
  const items = document.getMap<Y.Map<unknown>>(itemsKey);
  if (items.get(next.id)?.get("dayId") !== next.dayId) {
    syncExpenseDateForItem(document, next.id, next.dayId);
  }
  upsertRecord(items, next);
}

function checkedChange(document: Y.Doc, item: Y.Map<unknown>, patch: Partial<TripItem>) {
  const current = tripItemSchema.parse(item.toJSON());
  const changedTime =
    (patch.dayId !== undefined && patch.dayId !== current.dayId) ||
    (patch.startTime !== undefined && patch.startTime !== current.startTime) ||
    (patch.lodging !== undefined &&
      JSON.stringify(patch.lodging) !== JSON.stringify(current.lodging));
  const next = tripItemSchema.parse({
    ...current,
    ...patch,
    id: current.id,
    timeChoice:
      patch.timeChoice !== undefined ? patch.timeChoice : changedTime ? null : current.timeChoice,
  });
  if (current.type !== "reservation" || current.dayId || next.dayId || !next.startTime) {
    requireReservationSchedule(next);
  }
  if (changedTime || patch.timeChoice !== undefined) {
    validateItemTimes(next, String(document.getMap(metadataKey).get("timeZone")));
  }
  return next;
}

function requireReservationSchedule(item: TripItem): TripItem {
  if (item.type === "reservation" && (!item.dayId || !item.startTime)) {
    throw new Error("Choose a date and time for this reservation");
  }
  return item;
}

export function addTripItem(document: Y.Doc, item: TripItem, destinationIndex?: number): void {
  addTripItemWithNextTravelMode(document, item, null, destinationIndex);
}

export function addTripItemWithNextTravelMode(
  document: Y.Doc,
  item: TripItem,
  next: { id: string; travelMode: TripItem["travelMode"] } | null,
  destinationIndex?: number,
): void {
  const parsed = requireReservationSchedule(tripItemSchema.parse(item));
  const metadata = document.getMap(metadataKey);
  validateItemTimes(parsed, String(metadata.get("timeZone")));
  if (parsed.type === "lodging" && parsed.lodging && parsed.dayId) {
    const { startDate, endDate } = tripRange(metadata);
    const stay = parsed.lodging;
    parsed.dayId =
      stay.startDate > endDate || stay.endDate < startDate
        ? null
        : stay.startDate < startDate
          ? startDate
          : stay.startDate;
  }
  const items = document.getMap<Y.Map<unknown>>(itemsKey);
  const nextMap = next ? items.get(next.id) : undefined;
  const parsedNext =
    next && nextMap
      ? requireReservationSchedule(
          tripItemSchema.parse({ ...nextMap.toJSON(), travelMode: next.travelMode, id: next.id }),
        )
      : null;
  document.transact(() => {
    items.set(parsed.id, recordToMap(parsed));
    const order = document.getArray<string>(orderKey);
    const index =
      destinationIndex === undefined
        ? order.length
        : Math.max(0, Math.min(destinationIndex, order.length));
    order.insert(index, [parsed.id]);
    if (nextMap && parsedNext) nextMap.set("travelMode", parsedNext.travelMode);
  }, "add-item");
}

export function updateTripItem(document: Y.Doc, id: string, patch: Partial<TripItem>): void {
  const items = document.getMap<Y.Map<unknown>>(itemsKey);
  const item = items.get(id);
  if (!item) return;
  const next = checkedChange(document, item, patch);
  document.transact(() => saveItem(document, next), "update-item");
}

export function removeTripItem(document: Y.Doc, id: string): void {
  document.transact(() => {
    detachExpensesForItem(document, id);
    document.getMap<Y.Map<unknown>>(itemsKey).delete(id);
    const order = document.getArray<string>(orderKey);
    const positions = order.toArray();
    for (let i = positions.length - 1; i >= 0; i--) {
      if (positions[i] === id) order.delete(i, 1);
    }
  }, "delete-item");
}

export function setTripOrder(document: Y.Doc, ids: string[]): void {
  document.transact(() => writeOrder(document, ids), "reorder-item");
}

export function moveTripItem(
  document: Y.Doc,
  id: string,
  dayId: string | null,
  startTime: string | null,
  ids: string[],
  travelMode: TripItem["travelMode"] | undefined = undefined,
  timeChoice: TripItem["timeChoice"] = undefined,
): void {
  const item = document.getMap<Y.Map<unknown>>(itemsKey).get(id);
  if (!item) return;
  const next = checkedChange(document, item, {
    dayId,
    startTime,
    ...(timeChoice !== undefined ? { timeChoice } : {}),
    ...(travelMode ? { travelMode } : {}),
  });
  document.transact(() => {
    saveItem(document, next);
    writeOrder(document, ids);
  }, "reorder-item");
}

export function scheduleTripItem(
  document: Y.Doc,
  id: string,
  startTime: string,
  ids: string[],
  timeChoice?: TripItem["timeChoice"],
): void {
  const item = document.getMap<Y.Map<unknown>>(itemsKey).get(id);
  if (!item) return;
  const next = checkedChange(document, item, {
    startTime,
    ...(timeChoice !== undefined ? { timeChoice } : {}),
  });
  document.transact(() => {
    saveItem(document, next);
    writeOrder(document, ids);
  }, "reorder-item");
}

export type CalendarItemChange = {
  id: string;
  patch: Partial<
    Pick<TripItem, "dayId" | "startTime" | "durationMinutes" | "lodging" | "timeChoice">
  >;
  order?: string[];
  extendThrough?: string;
};

export function applyCalendarItemChange(
  document: Y.Doc,
  change: CalendarItemChange,
): { endDate: string; clamped: boolean } {
  return applyCalendarItemChanges(document, [change], change.order);
}

export function applyCalendarItemChanges(
  document: Y.Doc,
  changes: readonly CalendarItemChange[],
  order?: readonly string[],
): { endDate: string; clamped: boolean } {
  const metadata = document.getMap<unknown>(metadataKey);
  const { startDate, endDate: currentEnd } = tripRange(metadata);
  const hour = calendarStartHourSchema.safeParse(metadata.get("calendarStartHour"));
  const startHour = hour.success ? hour.data : defaultCalendarStartHour;
  const requestedEnd = changes.reduce(
    (end, change) =>
      change.extendThrough && change.extendThrough > end ? change.extendThrough : end,
    currentEnd,
  );
  const requestedDays = tripDates(startDate, requestedEnd);
  const endDate = requestedDays[29] ?? requestedDays.at(-1) ?? currentEnd;
  const items = document.getMap<Y.Map<unknown>>(itemsKey);
  const prepared = changes.flatMap((change) => {
    const item = items.get(change.id);
    if (!item) return [];
    const parsed = checkedChange(document, item, change.patch);
    const next = clampCalendarItem(parsed, endDate, startHour);
    if (next !== parsed) validateItemTimes(next, String(metadata.get("timeZone")));
    return [{ parsed, next }];
  });
  const clamped =
    requestedEnd > endDate ||
    prepared.some(
      ({ parsed, next }) =>
        next.dayId !== parsed.dayId ||
        next.startTime !== parsed.startTime ||
        next.durationMinutes !== parsed.durationMinutes ||
        next.lodging?.startDate !== parsed.lodging?.startDate ||
        next.lodging?.endDate !== parsed.lodging?.endDate,
    );

  document.transact(() => {
    for (const { next } of prepared) saveItem(document, next);
    if (endDate !== currentEnd) writeRange(metadata, startDate, endDate);
    if (order) writeOrder(document, order);
  }, "calendar-item");
  return { endDate, clamped };
}

export function normalizeTripDocument(document: Y.Doc): void {
  const metadata = document.getMap<unknown>(metadataKey);
  const storedCalendarStartHour = calendarStartHourSchema.safeParse(
    metadata.get("calendarStartHour"),
  );
  const legacyCalendarHours = metadata.get("calendarHours");
  const calendarStartHour = storedCalendarStartHour.success
    ? storedCalendarStartHour.data
    : legacyCalendarHours === 24
      ? 0
      : legacyCalendarHours === 30
        ? 6
        : defaultCalendarStartHour;
  const migrateCalendarStartHour =
    !storedCalendarStartHour.success || metadata.has("calendarHours");
  const legacyLanguage = tripLanguageSchema.safeParse(metadata.get("language"));
  const storedTripLanguage = tripLanguageSchema.nullable().safeParse(metadata.get("tripLanguage"));
  const migrateLanguage =
    !storedTripLanguage.success || metadata.has("language") || metadata.has("uiLanguage");
  const tripLanguage = storedTripLanguage.success
    ? storedTripLanguage.data
    : legacyLanguage.success
      ? legacyLanguage.data
      : null;
  const items = Array.from(document.getMap<Y.Map<unknown>>(itemsKey).values());
  const notes = items.filter(
    (item) =>
      item.get("type") === "note" &&
      (item.get("startTime") !== null || item.get("durationMinutes") !== 0),
  );
  const lodgings = items.flatMap((item) => {
    if (item.get("type") !== "lodging") return [];
    const raw = item.get("lodging");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const value = raw as Record<string, unknown>;
    if (typeof value.startDate !== "string" || typeof value.endDate !== "string") return [];
    const previous =
      value.leaveTimes && typeof value.leaveTimes === "object" && !Array.isArray(value.leaveTimes)
        ? Object.fromEntries(
            Object.entries(value.leaveTimes).flatMap(([date, time]) =>
              typeof time === "string" ? [[date, time]] : [],
            ),
          )
        : {};
    const lodging = lodgingForDates(value.startDate, value.endDate, previous);
    return JSON.stringify(raw) === JSON.stringify(lodging) ? [] : [{ item, lodging }];
  });
  const corrections = expenseCorrections(document);
  const friendCorrections = projectFriends(document.getMap<Y.Map<unknown>>(friendsKey)).corrections;
  if (
    !migrateCalendarStartHour &&
    !migrateLanguage &&
    notes.length === 0 &&
    lodgings.length === 0 &&
    corrections.length === 0 &&
    friendCorrections.length === 0
  )
    return;
  document.transact(() => {
    if (migrateCalendarStartHour) {
      metadata.set("calendarStartHour", calendarStartHour);
      metadata.delete("calendarHours");
    }
    if (migrateLanguage) {
      metadata.set("tripLanguage", tripLanguage);
      metadata.delete("language");
      metadata.delete("uiLanguage");
    }
    for (const note of notes) {
      note.set("startTime", null);
      note.set("durationMinutes", 0);
    }
    for (const { item, lodging } of lodgings) item.set("lodging", lodging);
    for (const { record, name } of friendCorrections) record.set("name", name);
    for (const { record, next } of corrections) writeAttachment(record, next);
  }, "normalize-document");
}

function itemForTripRange(item: TripItem, settings: TripSettings, shorten: boolean): TripItem {
  if (!item.dayId) return item;
  const { startDate, endDate } = settings;
  if (item.dayId < startDate || item.dayId > endDate) return { ...item, dayId: null };
  if (item.type === "lodging" && item.lodging) {
    const lodgingStart = item.lodging.startDate < startDate ? startDate : item.lodging.startDate;
    const lodgingEnd = item.lodging.endDate > endDate ? endDate : item.lodging.endDate;
    if (lodgingStart >= lodgingEnd) return { ...item, dayId: null };
    if (lodgingStart === item.lodging.startDate && lodgingEnd === item.lodging.endDate) return item;
    return {
      ...item,
      dayId: lodgingStart,
      lodging: lodgingForDates(lodgingStart, lodgingEnd, item.lodging.leaveTimes),
    };
  }
  return shorten ? clampCalendarItem(item, endDate, settings.calendarStartHour) : item;
}

function clampCalendarItem(
  item: TripItem,
  endDate: string,
  startHour: CalendarStartHour,
): TripItem {
  if (item.type === "lodging" && item.lodging) {
    const lodgingEnd = item.lodging.endDate > endDate ? endDate : item.lodging.endDate;
    const lodgingStart =
      item.lodging.startDate >= lodgingEnd ? shiftDate(lodgingEnd, -1) : item.lodging.startDate;
    return {
      ...item,
      dayId: lodgingStart,
      lodging: lodgingForDates(lodgingStart, lodgingEnd, item.lodging.leaveTimes),
    };
  }
  if (!item.dayId || !item.startTime) return item;
  if (item.dayId > endDate) {
    return {
      ...item,
      dayId: endDate,
      startTime: timeForCalendarMinute(calendarDayMinutes - calendarMinimumMinutes, startHour),
      durationMinutes: calendarMinimumMinutes,
    };
  }
  const startMinute = calendarMinuteForTime(item.startTime, startHour);
  const available = tripDates(item.dayId, endDate).length * calendarDayMinutes - startMinute;
  if (item.durationMinutes <= available) return item;
  if (available < calendarMinimumMinutes) {
    return {
      ...item,
      startTime: timeForCalendarMinute(calendarDayMinutes - calendarMinimumMinutes, startHour),
      durationMinutes: calendarMinimumMinutes,
    };
  }
  return { ...item, durationMinutes: available };
}

export function deleteTripDay(document: Y.Doc, dayId: string): void {
  const metadata = document.getMap(metadataKey);
  const range = tripRange(metadata);
  const current = daysFor(range);
  const deletedIndex = current.findIndex((day) => day.id === dayId);
  if (deletedIndex < 0 || current.length === 1) return;
  if (deletedIndex !== 0 && deletedIndex !== current.length - 1) {
    throw new Error("Only the first or last trip day can be deleted");
  }
  document.transact(() => {
    document.getMap<Y.Map<unknown>>(itemsKey).forEach((item, id) => {
      if (item.get("dayId") !== dayId) return;
      syncExpenseDateForItem(document, id, null);
      item.set("dayId", null);
    });
    writeRange(
      metadata,
      dayId === range.startDate ? shiftDate(dayId, 1) : range.startDate,
      dayId === range.endDate ? shiftDate(dayId, -1) : range.endDate,
    );
  }, "delete-day");
}

function recordToMap(record: object): Y.Map<unknown> {
  const map = new Y.Map<unknown>();
  for (const [key, value] of Object.entries(record)) map.set(key, value);
  return map;
}

function upsertRecord<T extends { id: string }>(root: Y.Map<Y.Map<unknown>>, record: T): void {
  const map = root.get(record.id);
  if (!(map instanceof Y.Map)) {
    root.set(record.id, recordToMap(record));
    return;
  }
  for (const [key, value] of Object.entries(record)) {
    const previous = map.get(key);
    if (
      Object.is(previous, value) ||
      (previous !== null &&
        value !== null &&
        typeof previous === "object" &&
        typeof value === "object" &&
        JSON.stringify(previous) === JSON.stringify(value))
    ) {
      continue;
    }
    map.set(key, value);
  }
}

function projectFriends(
  root: Y.Map<Y.Map<unknown>>,
  references?: ReadonlySet<string>,
): {
  friends: Record<string, Friend>;
  corrections: Array<{ record: Y.Map<unknown>; name: string }>;
} {
  const entries: Array<{ id: string; record: Y.Map<unknown>; friend: Friend }> = [];
  for (const [id, record] of root) {
    if (!(record instanceof Y.Map)) continue;
    if (record.get("removed") && !references?.has(id)) continue;
    const parsed = friendSchema.safeParse(record.toJSON());
    if (parsed.success && parsed.data.id === id) {
      if (record.get("removed")) parsed.data.archived = true;
      entries.push({ id, record, friend: parsed.data });
    }
  }
  entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const reserved = new Set(entries.map(({ friend }) => friend.name.toLowerCase()));
  const used = new Set<string>();
  const friends: Record<string, Friend> = {};
  const corrections: Array<{ record: Y.Map<unknown>; name: string }> = [];
  for (const { id, record, friend } of entries) {
    let name = friend.name;
    if (used.has(name.toLowerCase())) {
      let suffix = 2;
      do {
        const marker = ` (${suffix++})`;
        name = `${friend.name.slice(0, 100 - marker.length).trimEnd()}${marker}`;
      } while (reserved.has(name.toLowerCase()) || used.has(name.toLowerCase()));
    }
    used.add(name.toLowerCase());
    friends[id] = name === friend.name ? friend : { ...friend, name };
    if (name !== friend.name) corrections.push({ record, name });
  }
  return { friends, corrections };
}

function splitParticipants(expense: Expense): Set<string> {
  switch (expense.split.kind) {
    case "payer":
      return new Set();
    case "equal":
    case "mixed":
      return new Set(expense.split.friendIds);
    case "exact":
      return new Set(Object.keys(expense.split.shares));
  }
}

function datedExpense(expense: Expense, date: string | null): Expense {
  if (expense.date === date) return expense;
  const conversion = expense.conversion;
  return {
    ...expense,
    date,
    conversion:
      conversion.source === "identity" || conversion.stale
        ? conversion
        : { ...conversion, stale: true },
  };
}

function detachedExpense(expense: Expense): Expense {
  const dated = expense.followsItemDate ? datedExpense(expense, null) : expense;
  return { ...dated, itemId: null, followsItemDate: false };
}

function validItemDate(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && tripDates(value, value).length === 1);
}

function writeAttachment(record: Y.Map<unknown>, next: Expense) {
  for (const key of ["itemId", "followsItemDate", "date"] as const) {
    if (record.get(key) !== next[key]) record.set(key, next[key]);
  }
  const quote = record.get("conversion");
  if (
    next.conversion.stale &&
    quote &&
    typeof quote === "object" &&
    "stale" in quote &&
    !quote.stale
  ) {
    record.set("conversion", { ...quote, stale: true });
  }
}

function syncExpenseDateForItem(document: Y.Doc, itemId: string, dayId: string | null): void {
  if (!validItemDate(dayId)) return;
  const expenses = document.getMap<Y.Map<unknown>>(expensesKey);
  for (const record of expenses.values()) {
    if (!(record instanceof Y.Map)) continue;
    if (record.get("itemId") !== itemId || record.get("followsItemDate") !== true) continue;
    const parsed = readExpense(record);
    if (parsed.success) writeAttachment(record, datedExpense(parsed.data, dayId));
  }
}

function detachExpensesForItem(document: Y.Doc, itemId: string): void {
  const expenses = document.getMap<Y.Map<unknown>>(expensesKey);
  for (const record of expenses.values()) {
    if (!(record instanceof Y.Map) || record.get("itemId") !== itemId) continue;
    const parsed = readExpense(record);
    if (parsed.success) {
      writeAttachment(record, detachedExpense(parsed.data));
    } else {
      record.set("itemId", null);
      record.set("followsItemDate", false);
    }
  }
}

function expenseCorrections(document: Y.Doc): Array<{ record: Y.Map<unknown>; next: Expense }> {
  const expenses = document.getMap<Y.Map<unknown>>(expensesKey);
  const items = document.getMap<Y.Map<unknown>>(itemsKey);
  const occupied = new Set<string>();
  const corrections: Array<{ record: Y.Map<unknown>; next: Expense }> = [];
  for (const [id, record] of Array.from(expenses.entries()).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    if (!(record instanceof Y.Map)) continue;
    const parsed = readExpense(record);
    if (!parsed.success || parsed.data.id !== id) continue;
    const itemId = parsed.data.itemId;
    if (!itemId) {
      if (parsed.data.followsItemDate) {
        corrections.push({ record, next: detachedExpense(parsed.data) });
      }
      continue;
    }
    const expense = parsed.data;
    const item = items.get(itemId);
    const validItem = item instanceof Y.Map ? tripItemSchema.safeParse(item.toJSON()) : null;
    if (!validItem?.success || occupied.has(itemId)) {
      corrections.push({ record, next: detachedExpense(expense) });
      continue;
    }
    occupied.add(itemId);
    const dayId = validItem.data.dayId;
    if (expense.followsItemDate && validItemDate(dayId) && dayId !== expense.date) {
      corrections.push({ record, next: datedExpense(expense, dayId) });
    }
  }
  return corrections;
}

function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

const creationReceipt = z.object({
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  recordId: z.string().min(1).max(128),
  response: z.unknown(),
  expires: z.number().int(),
});

export type CreationReceipt = z.output<typeof creationReceipt>;

export function readCreationReceipt(document: Y.Doc, marker: string): CreationReceipt | null {
  const parsed = creationReceipt.safeParse(document.getMap("externalIdempotency").get(marker));
  return parsed.success && parsed.data.expires > Date.now() ? parsed.data : null;
}

/** The caller writes the record and its receipt in the same transaction. */
export function saveCreationReceipt(
  document: Y.Doc,
  marker: string,
  receipt: CreationReceipt,
): void {
  const receipts = document.getMap("externalIdempotency");
  receipts.set(marker, receipt);
  const now = Date.now();
  for (const [key, value] of receipts) {
    const parsed = creationReceipt.safeParse(value);
    if (!parsed.success || parsed.data.expires <= now) receipts.delete(key);
  }
}
