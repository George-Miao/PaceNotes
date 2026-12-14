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
  type AlternativeChange,
  changeAlternatives,
  cleanChoices,
  type OptionSelection,
  optionForItem,
  optionOwners,
  type Placement,
  placedItem,
  placement,
  placementSchema,
  projectTrip,
  reorderSchedule,
  resizeAlternatives,
  saveSchedule,
  selectOption,
  selectRoute,
  type TripChoice,
  type TripOption,
  tripChoiceSchema,
  tripOptionSchema,
} from "../trip/alternatives";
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
  const choices = document.getMap(choicesKey);
  let previousChoiceEdit = false;
  const history: Y.UndoManager = new Y.UndoManager(
    [
      metadata,
      document.getMap(itemsKey),
      document.getArray(orderKey),
      choices,
      document.getMap(friendsKey),
      document.getMap(expensesKey),
      document.getMap(settlementsKey),
    ],
    {
      captureTransaction: ({ local, origin, changedParentTypes }) => {
        if (!local) return false;
        // Selecting a route must not also undo the edit that preceded it.
        const changed: ReadonlyMap<object, unknown> = changedParentTypes;
        const choiceEdit = changed.has(choices);
        if (choiceEdit || previousChoiceEdit) history.stopCapturing();
        previousChoiceEdit = choiceEdit;
        return origin !== "trip-settings" || choiceEdit;
      },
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
        "alternative",
        "trip-settings",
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
const choicesKey = "choices";
const friendsKey = "friends";
const expensesKey = "expenses";
const settlementsKey = "settlements";

const datesSchema = z.object({ startDate: z.iso.date(), endDate: z.iso.date() });
type TripRange = z.infer<typeof datesSchema>;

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

function daysFor({ startDate, endDate }: TripRange) {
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

// Every level has stable keys. In particular, create the placements map even for an
// empty option so two editors adding its first entries merge instead of competing.
type Rows = Y.Map<Y.Map<unknown>>;

function childRows(record: Y.Map<unknown>, field: string): Rows {
  const current = record.get(field);
  if (current instanceof Y.Map) return current;
  const rows = new Y.Map<Y.Map<unknown>>();
  record.set(field, rows);
  return rows;
}

function syncRows<T extends { id: string } | Placement>(
  rows: Rows,
  values: readonly T[],
  previous: readonly T[] | undefined,
  write: (record: Y.Map<unknown>, value: T, prior: T | undefined) => void,
) {
  if (values === previous) return;
  const retained = new Set<string>();
  for (const [rank, value] of values.entries()) {
    const id = "id" in value ? value.id : value.itemId;
    retained.add(id);
    let record = rows.get(id);
    if (!(record instanceof Y.Map)) {
      record = new Y.Map<unknown>();
      rows.set(id, record);
    }
    // A permanent item deletion can leave gaps even on an unchanged sibling.
    if (record.get("rank") !== rank) record.set("rank", rank);
    const prior = previous?.[rank];
    if (value === prior) continue;
    write(
      record,
      value,
      prior && ("id" in prior ? prior.id : prior.itemId) === id ? prior : undefined,
    );
  }
  for (const id of rows.keys()) if (!retained.has(id)) rows.delete(id);
}

function writeChoices(document: Y.Doc, choices: TripChoice[], previous?: TripChoice[]) {
  syncRows(
    document.getMap<Y.Map<unknown>>(choicesKey),
    choices,
    previous,
    (choice, value, prior) => {
      const { name, dayId, parentOptionId, selectedId, options } = value;
      writeFields(choice, { name, dayId, parentOptionId, selectedId });
      syncRows(childRows(choice, "options"), options, prior?.options, (option, value, prior) => {
        writeFields(option, { name: value.name, note: value.note });
        syncRows(
          childRows(option, "placements"),
          value.placements,
          prior?.placements,
          (record, p) => {
            // A disambiguation belongs to these local times, not to a concurrent move.
            const { dayId, startTime, timeChoice, lodging, durationMinutes, travelMode, position } =
              p;
            writeFields(record, {
              when: { dayId, startTime, timeChoice, lodging },
              durationMinutes,
              travelMode,
              position,
            });
          },
        );
      });
    },
  );
}

function rankedRows(rows: unknown) {
  const entries: { id: string; record: Y.Map<unknown>; rank: number }[] = [];
  if (rows instanceof Y.Map) {
    for (const [id, record] of rows) {
      if (!(record instanceof Y.Map)) continue;
      const rank = record.get("rank");
      entries.push({
        id,
        record,
        rank: typeof rank === "number" && Number.isSafeInteger(rank) ? rank : 0,
      });
    }
  }
  // Concurrent appends have the same rank. Never depend on local map insertion order.
  return entries.sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const choiceFields = tripChoiceSchema.omit({ options: true, selectedId: true });
const optionFields = tripOptionSchema.omit({ placements: true });

function readChoices(document: Y.Doc, items: TripSnapshot["items"], days: TripSnapshot["days"]) {
  const choices: TripChoice[] = [];
  for (const { id, record } of rankedRows(document.getMap(choicesKey))) {
    const header = choiceFields.safeParse({
      id,
      name: record.get("name"),
      dayId: record.get("dayId"),
      parentOptionId: record.get("parentOptionId"),
    });
    if (!header.success) continue;
    const options: TripOption[] = [];
    for (const { id, record: option } of rankedRows(record.get("options"))) {
      const fields = optionFields.safeParse({
        id,
        name: option.get("name"),
        note: option.get("note"),
      });
      if (!fields.success) continue;
      const placements: Placement[] = [];
      for (const { id: itemId, record: row } of rankedRows(option.get("placements"))) {
        const item = items[itemId];
        const when = row.get("when");
        if (!item || !when || typeof when !== "object") continue;
        const parsed = placementSchema.safeParse({
          ...when,
          itemId,
          durationMinutes: row.get("durationMinutes"),
          travelMode: row.get("travelMode"),
          position: row.get("position"),
        });
        if (!parsed.success || (item.type === "reservation" && !parsed.data.startTime)) continue;
        if (item.type === "note") {
          parsed.data.startTime = null;
          parsed.data.durationMinutes = 0;
        }
        placements.push(parsed.data);
      }
      options.push({ ...fields.data, placements });
    }
    const selectedId = record.get("selectedId");
    choices.push({
      ...header.data,
      options,
      selectedId: typeof selectedId === "string" ? selectedId : "",
    });
  }
  return cleanChoices(choices, items, days);
}

function firstPlacementDates(choices: TripChoice[] | undefined) {
  if (!choices?.length) return;
  const dates = new Map<string, string>();
  for (const choice of choices) {
    for (const option of choice.options) {
      for (const { itemId, dayId } of option.placements) {
        if (!dates.has(itemId)) dates.set(itemId, dayId);
      }
    }
  }
  return dates;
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
  const choices = snapshot.choices
    ? cleanChoices(tripChoiceSchema.array().parse(snapshot.choices), snapshot.items, snapshot.days)
    : [];
  const managed = firstPlacementDates(choices);
  for (const choice of choices) {
    for (const option of choice.options) validatePlacements(snapshot, option);
  }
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
    for (const [id, item] of Object.entries(snapshot.items)) {
      items.set(id, recordToMap(managed?.has(id) ? { ...item, dayId: null } : item));
    }
    writeChoices(document, choices);
    const friends = document.getMap<Y.Map<unknown>>(friendsKey);
    for (const [id, friend] of Object.entries(snapshot.friends ?? {}))
      friends.set(id, recordToMap(friend));
    const expenses = document.getMap<Y.Map<unknown>>(expensesKey);
    for (const expense of Object.values(snapshot.expenses)) {
      const date = expense.itemId && managed?.get(expense.itemId);
      saveExpense(expenses, date ? freezeExpense(expense, date) : expense, snapshot.currency);
    }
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
  const { items, days, choices, managed } = readPlan(document, range);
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
    expenses[id] = linkedExpense(expense, item.dayId, managed?.get(item.id));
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
    days,
    ...(choices.length ? { choices } : {}),
    order: orderedIds(document, Object.keys(items)),
    items,
    currency,
    friends,
    expenses,
    settlements,
  };
}

function readPlan(document: Y.Doc, range: TripRange) {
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
  const days = daysFor(range);
  const choices = readChoices(document, items, days);
  const managed = firstPlacementDates(choices);
  if (managed) {
    for (const id of managed.keys()) {
      const item = items[id];
      if (item) item.dayId = null;
    }
  }
  return { items, days, choices, managed };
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
  const { items: records, days, choices } = readPlan(document, range);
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
    days,
    ...(choices.length ? { choices } : {}),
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
  choices?: TripChoice[];
};

export function setTripField(
  document: Y.Doc,
  field: "title" | "defaultTravelMode" | "destination" | "timeZone",
  value: unknown,
): void {
  if (field === "timeZone") {
    const snapshot = readTripDocument(document);
    prepareTripSettings(document, { ...snapshot, timeZone: z.string().parse(value) }, snapshot);
  }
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

/** Resolve the date before quoting, using the same schedule as the document write. */
export function normalizeExpenseAttachment(
  snapshot: Pick<TripSnapshot, "items" | "choices">,
  expense: Omit<Expense, "conversion">,
  displayed?: OptionSelection,
): Omit<Expense, "conversion"> {
  const { itemId } = expense;
  if (!itemId || !expense.followsItemDate) return expense;
  const choices = snapshot.choices ?? [];
  const option =
    optionForItem(choices, displayed ?? {}, itemId) ?? optionOwners(choices, itemId)[0];
  const placement = option?.placements.find((p) => p.itemId === itemId);
  if (placement) return { ...expense, date: placement.dayId, followsItemDate: false };
  return { ...expense, date: snapshot.items[itemId]?.dayId ?? null };
}

function writeExpense(
  document: Y.Doc,
  expense: Expense,
  origin: string,
  expectedCurrency?: string,
  displayed?: OptionSelection,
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
    if (parsed.followsItemDate && document.getMap(choicesKey).size) {
      const plan = readPlan(document, tripRange(document.getMap(metadataKey)));
      const attachment = normalizeExpenseAttachment(plan, parsed, displayed);
      next = datedExpense(parsed, attachment.date);
      if (!attachment.followsItemDate) next = { ...next, followsItemDate: false };
    } else {
      const dayId = item.get("dayId");
      if (parsed.followsItemDate && validItemDate(dayId)) next = datedExpense(parsed, dayId);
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

export function upsertExpense(
  document: Y.Doc,
  expense: Expense,
  expectedCurrency?: string,
  displayed?: OptionSelection,
): void {
  writeExpense(document, expense, "upsert-expense", expectedCurrency, displayed);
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

type PreparedSettings = {
  metadata: Y.Map<unknown>;
  parsed: TripSettings;
  resize: boolean;
  nextItems: TripItem[];
  nextChoices: TripChoice[] | undefined;
  before: TripSnapshot | undefined;
};

function prepareTripSettings(
  document: Y.Doc,
  settings: TripSettings,
  current?: TripSnapshot,
): PreparedSettings {
  const parsed = tripSettingsSchema.parse(settings);
  const metadata = document.getMap(metadataKey);
  const range = tripRange(metadata);
  const resize = range.startDate !== parsed.startDate || range.endDate !== parsed.endDate;
  const newZone = parsed.timeZone !== undefined && metadata.get("timeZone") !== parsed.timeZone;
  const nextItems: TripItem[] = [];
  let nextChoices: TripChoice[] | undefined;
  const snapshot = resize || newZone ? (current ?? readTripDocument(document)) : undefined;
  if (snapshot) {
    const managed = firstPlacementDates(snapshot.choices);
    const adjust = (item: TripItem) => {
      const next = resize ? itemForTripRange(item, parsed, parsed.endDate < range.endDate) : item;
      if (newZone || next !== item) validateItemTimes(next, parsed.timeZone ?? snapshot.timeZone);
      return next;
    };
    // The retained inbox schedule on a managed item isn't an actual visit.
    for (const item of Object.values(snapshot.items)) {
      if (managed?.has(item.id)) continue;
      const next = adjust(item);
      if (next !== item) nextItems.push(next);
    }
    if (snapshot.choices) {
      if (resize) nextChoices = resizeAlternatives(snapshot, daysFor(parsed));
      for (const choice of nextChoices ?? snapshot.choices) {
        for (const option of choice.options) {
          if (nextChoices) {
            option.placements = option.placements.flatMap((p) => {
              const item = placedItem(snapshot.items[p.itemId], p);
              const next = adjust(item);
              return !next.dayId ? [] : next === item ? [p] : [placement(next, p.position)];
            });
          } else {
            for (const p of option.placements) adjust(placedItem(snapshot.items[p.itemId], p));
          }
        }
      }
    }
  }
  return { metadata, parsed, resize, nextItems, nextChoices, before: snapshot };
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

function saveSettings(document: Y.Doc, change: PreparedSettings, origin = "trip-settings") {
  const { metadata, parsed, resize, nextItems, nextChoices } = change;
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
    if (nextChoices && change.before) {
      freezeAttachments(document, change.before);
      writeChoices(document, nextChoices, change.before.choices);
    }
  }, origin);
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

// The same transaction must fix an attachment made concurrently with first
// placement, even if this change already removes or collapses that placement.
function freezeAttachments(document: Y.Doc, before: TripSnapshot, added?: TripOption) {
  const records = document.getMap<Y.Map<unknown>>(expensesKey);
  for (const [id, record] of records) {
    if (!(record instanceof Y.Map) || record.get("followsItemDate") !== true) continue;
    const expense = before.expenses[id];
    if (!expense?.itemId) continue;
    if (!expense.followsItemDate) {
      writeAttachment(record, expense);
      continue;
    }
    const p = added?.placements.find((p) => p.itemId === expense.itemId);
    if (p) writeAttachment(record, freezeExpense(expense, p.dayId));
  }
}

function writePlan(document: Y.Doc, before: TripSnapshot, after: TripSnapshot, added?: TripOption) {
  if (after.choices !== before.choices) {
    freezeAttachments(document, before, added);
    writeChoices(document, after.choices ?? [], before.choices);
  }
  if (after.items !== before.items) {
    for (const [id, item] of Object.entries(after.items)) {
      if (item !== before.items[id]) saveItem(document, item);
    }
  }
  if (after.order !== before.order) writeOrder(document, after.order);
}

function validatePlacements(snapshot: TripSnapshot, option: TripOption, itemId?: string) {
  for (const p of option.placements) {
    if (itemId !== undefined && p.itemId !== itemId) continue;
    const item = requireReservationSchedule(placedItem(snapshot.items[p.itemId], p));
    validateItemTimes(item, snapshot.timeZone);
  }
}

export function selectTripRoute(document: Y.Doc, optionIds: readonly string[]): OptionSelection {
  const before = readTripDocument(document);
  const { choices, selection } = selectRoute(before.choices ?? [], optionIds);
  document.transact(() => writePlan(document, before, { ...before, choices }), "alternative");
  return selection;
}

export function applyAlternativeChange(document: Y.Doc, change: AlternativeChange): void {
  const before = readTripDocument(document);
  const after = changeAlternatives(before, change);
  let added: TripOption | undefined;
  if (change.kind === "create" || change.kind === "assign" || change.kind === "addOption") {
    for (const choice of after.choices ?? []) {
      added = choice.options.find((option) => option.id === change.optionId);
      if (added) break;
    }
    if (added)
      validatePlacements(
        after,
        added,
        change.kind === "assign" ? (change.newId ?? change.itemId) : undefined,
      );
  }
  document.transact(() => writePlan(document, before, after, added), "alternative");
}

function editableRoute(document: Y.Doc, displayed?: OptionSelection, optionId?: string) {
  const before = document.getMap(choicesKey).size ? readTripDocument(document) : null;
  const target =
    optionId === undefined
      ? displayed
      : selectOption(before?.choices ?? [], displayed ?? {}, optionId);
  let visible: TripSnapshot | undefined;
  const items = document.getMap<Y.Map<unknown>>(itemsKey);
  const change = (id: string, patch: Partial<TripItem>) => {
    const record = items.get(id);
    if (!record) return;
    if (before) visible ??= projectTrip(before, target);
    const current = visible ? visible.items[id] : tripItemSchema.parse(record.toJSON());
    if (!current) throw new RangeError("This entry is not on the displayed route");
    const managed = current.dayId !== null && before?.items[id]?.dayId === null;
    const next = checkedChange(document, current, patch, managed);
    if (
      before?.choices &&
      managed &&
      current.type !== "reservation" &&
      next.type === "reservation"
    ) {
      const active = optionForItem(before.choices, target ?? {}, id);
      for (const owner of optionOwners(before.choices, id)) {
        if (owner !== active && owner.placements.some((p) => p.itemId === id && !p.startTime)) {
          throw new RangeError("Choose a time for this reservation in every option");
        }
      }
    }
    return next;
  };
  return { before, change, target };
}

function checkedChange(
  document: Y.Doc,
  current: TripItem,
  patch: Partial<TripItem>,
  managed: boolean,
) {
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
  if (managed && next.dayId === null && next.type === current.type) return next;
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
    throw new RangeError("Choose a date and time for this reservation");
  }
  return item;
}

export function addTripItem(
  document: Y.Doc,
  item: TripItem,
  destinationIndex?: number,
  displayed?: OptionSelection,
  optionId?: string,
): void {
  addTripItemWithNextTravelMode(document, item, null, destinationIndex, displayed, optionId);
}

export function addTripItemWithNextTravelMode(
  document: Y.Doc,
  item: TripItem,
  next: { id: string; travelMode: TripItem["travelMode"] } | null,
  destinationIndex?: number,
  displayed?: OptionSelection,
  optionId?: string,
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
  if (items.has(parsed.id)) throw new RangeError("Duplicate item ID");
  const { before, change, target } = editableRoute(document, displayed, optionId);
  const parsedNext = next && change(next.id, { travelMode: next.travelMode });
  if (before) {
    let after = saveSchedule(before, parsed, target);
    if (parsedNext) after = saveSchedule(after, parsedNext, target);
    if (optionId !== undefined) {
      after = changeAlternatives(after, { kind: "assign", optionId, itemId: parsed.id });
    }
    if (destinationIndex !== undefined) {
      const order = projectTrip(after, target).order.filter((id) => id !== parsed.id);
      order.splice(Math.max(0, destinationIndex), 0, parsed.id);
      after = reorderSchedule(after, order, target);
    }
    document.transact(() => writePlan(document, before, after), "add-item");
    return;
  }
  if (optionId !== undefined) throw new RangeError("Unknown option");
  document.transact(() => {
    items.set(parsed.id, recordToMap(parsed));
    const order = document.getArray<string>(orderKey);
    const index =
      destinationIndex === undefined
        ? order.length
        : Math.max(0, Math.min(destinationIndex, order.length));
    order.insert(index, [parsed.id]);
    if (parsedNext) saveItem(document, parsedNext);
  }, "add-item");
}

// A move to the inbox can remove this route's last link to an entry that is
// still scheduled elsewhere. A concurrent add can also be missing from ids.
function reorderVisible(
  snapshot: TripSnapshot,
  ids: readonly string[],
  displayed?: OptionSelection,
) {
  const remaining = new Set(projectTrip(snapshot, displayed).order);
  const order = ids.filter((id) => remaining.delete(id));
  for (const id of remaining) order.push(id);
  return reorderSchedule(snapshot, order, displayed);
}

function editItem(
  document: Y.Doc,
  id: string,
  patch: Partial<TripItem>,
  displayed?: OptionSelection,
  ids?: string[],
) {
  const { before, change } = editableRoute(document, displayed);
  const next = change(id, patch);
  if (!next) return;
  const origin = ids ? "reorder-item" : "update-item";
  if (before) {
    if (next.dayId !== null && !before.days.some((day) => day.id === next.dayId)) {
      throw new RangeError("Choose a day in this trip");
    }
    let after = saveSchedule(before, next, displayed);
    if (ids) after = reorderVisible(after, ids, displayed);
    document.transact(() => writePlan(document, before, after), origin);
  } else {
    document.transact(() => {
      saveItem(document, next);
      if (ids) writeOrder(document, ids);
    }, origin);
  }
}

export function updateTripItem(
  document: Y.Doc,
  id: string,
  patch: Partial<TripItem>,
  displayed?: OptionSelection,
): void {
  editItem(document, id, patch, displayed);
}

function removePlacements(document: Y.Doc, id: string, index: number) {
  for (const choice of document.getMap(choicesKey).values()) {
    const options = choice instanceof Y.Map && choice.get("options");
    if (!(options instanceof Y.Map)) continue;
    for (const option of options.values()) {
      const placements = option instanceof Y.Map && option.get("placements");
      if (!(placements instanceof Y.Map)) continue;
      placements.delete(id);
      if (index < 0) continue;
      for (const row of placements.values()) {
        if (!(row instanceof Y.Map)) continue;
        const rank = row.get("position");
        if (typeof rank !== "number" || rank <= index - 1) continue;
        // Join the two gaps around the deleted slot without crossing any of
        // the fractional positions on either side, including hidden routes.
        row.set("position", rank >= index + 1 ? rank - 1 : (rank + index - 1) / 2);
      }
    }
  }
}

export function removeTripItem(document: Y.Doc, id: string): void {
  const before = document.getMap(choicesKey).size ? readTripDocument(document) : null;
  document.transact(() => {
    if (before) {
      freezeAttachments(document, before);
      removePlacements(document, id, before.order.indexOf(id));
    }
    detachExpensesForItem(document, id);
    document.getMap<Y.Map<unknown>>(itemsKey).delete(id);
    const order = document.getArray<string>(orderKey);
    const positions = order.toArray();
    for (let i = positions.length - 1; i >= 0; i--) {
      if (positions[i] === id) order.delete(i, 1);
    }
  }, "delete-item");
}

export function setTripOrder(document: Y.Doc, ids: string[], displayed?: OptionSelection): void {
  if (!document.getMap(choicesKey).size) {
    document.transact(() => writeOrder(document, ids), "reorder-item");
    return;
  }
  const before = readTripDocument(document);
  const after = reorderVisible(before, ids, displayed);
  document.transact(() => writePlan(document, before, after), "reorder-item");
}

export function moveTripItem(
  document: Y.Doc,
  id: string,
  dayId: string | null,
  startTime: string | null,
  ids: string[],
  travelMode: TripItem["travelMode"] | undefined = undefined,
  timeChoice: TripItem["timeChoice"] = undefined,
  displayed?: OptionSelection,
): void {
  editItem(
    document,
    id,
    {
      dayId,
      startTime,
      ...(timeChoice !== undefined ? { timeChoice } : {}),
      ...(travelMode ? { travelMode } : {}),
    },
    displayed,
    ids,
  );
}

export function scheduleTripItem(
  document: Y.Doc,
  id: string,
  startTime: string,
  ids: string[],
  timeChoice?: TripItem["timeChoice"],
  displayed?: OptionSelection,
): void {
  editItem(
    document,
    id,
    {
      startTime,
      ...(timeChoice !== undefined ? { timeChoice } : {}),
    },
    displayed,
    ids,
  );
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
  displayed?: OptionSelection,
): { endDate: string; clamped: boolean } {
  return applyCalendarItemChanges(document, [change], change.order, displayed);
}

export function applyCalendarItemChanges(
  document: Y.Doc,
  changes: readonly CalendarItemChange[],
  order?: readonly string[],
  displayed?: OptionSelection,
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
  const { before, change: edit } = editableRoute(document, displayed);
  const prepared = changes.flatMap((change) => {
    const parsed = edit(change.id, change.patch);
    if (!parsed) return [];
    const next = parsed.dayId ? clampCalendarItem(parsed, endDate, startHour) : parsed;
    if (next.dayId !== null && (!requestedDays.includes(next.dayId) || next.dayId > endDate)) {
      throw new RangeError("Choose a day in this trip");
    }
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

  let after = before;
  if (before) {
    after =
      endDate === currentEnd
        ? before
        : { ...before, endDate, days: daysFor({ startDate, endDate }) };
    for (const { next } of prepared) after = saveSchedule(after, next, displayed);
    if (order) after = reorderVisible(after, order, displayed);
  }
  document.transact(() => {
    if (before && after) writePlan(document, before, after);
    else {
      for (const { next } of prepared) saveItem(document, next);
      if (order) writeOrder(document, order);
    }
    if (endDate !== currentEnd) writeRange(metadata, startDate, endDate);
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
  const items = Array.from(document.getMap<Y.Map<unknown>>(itemsKey).values()).filter(
    (item) => item instanceof Y.Map,
  );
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
  const plan = document.getMap(choicesKey).size ? readPlan(document, tripRange(metadata)) : null;
  const corrections = expenseCorrections(document, plan?.managed);
  const friendCorrections = projectFriends(document.getMap<Y.Map<unknown>>(friendsKey)).corrections;
  if (
    !migrateCalendarStartHour &&
    !migrateLanguage &&
    !plan &&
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
    if (plan) {
      writeChoices(document, plan.choices);
      const records = document.getMap<Y.Map<unknown>>(itemsKey);
      if (plan.managed) {
        for (const id of plan.managed.keys()) {
          const record = records.get(id);
          if (record && record.get("dayId") !== null) record.set("dayId", null);
        }
      }
    }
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
  const snapshot = readTripDocument(document);
  const settings = {
    ...snapshot,
    startDate: dayId === range.startDate ? shiftDate(dayId, 1) : range.startDate,
    endDate: dayId === range.endDate ? shiftDate(dayId, -1) : range.endDate,
  };
  saveSettings(document, prepareTripSettings(document, settings, snapshot), "delete-day");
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
  writeFields(map, record);
}

function writeFields(map: Y.Map<unknown>, record: object) {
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

function freezeExpense(expense: Expense, firstDay: string): Expense {
  if (!expense.followsItemDate) return expense;
  return { ...datedExpense(expense, expense.date ?? firstDay), followsItemDate: false };
}

function linkedExpense(expense: Expense, day: string | null, firstDay?: string): Expense {
  if (firstDay) return freezeExpense(expense, firstDay);
  return expense.followsItemDate && validItemDate(day) ? datedExpense(expense, day) : expense;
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

function expenseCorrections(
  document: Y.Doc,
  managed?: ReadonlyMap<string, string>,
): Array<{ record: Y.Map<unknown>; next: Expense }> {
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
    const next = linkedExpense(expense, validItem.data.dayId, managed?.get(itemId));
    if (next !== expense) corrections.push({ record, next });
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
