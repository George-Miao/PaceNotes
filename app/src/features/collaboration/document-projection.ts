import * as Y from "yjs";
import { currencySchema, type Expense, type Settlement, settlementSchema } from "../expense/model";
import type { EntryMedia } from "../media/model";
import type { TripChoice } from "../trip/alternatives";
import {
  type CalendarStartHour,
  calendarStartHourSchema,
  defaultCalendarStartHour,
  distanceUnitSchema,
  type ItineraryItem,
  placeReferenceSchema,
  type TripItem,
  type TripSnapshot,
  travelModeSchema,
  tripItemSchema,
  tripLanguageSchema,
} from "../trip/model";
import { firstPlacementDates, readChoices } from "./choice-records";
import {
  expensesKey,
  friendsKey,
  itemsKey,
  metadataKey,
  orderedIds,
  readItemFields,
  settlementsKey,
} from "./document-records";
import { detachedExpense, linkedExpense } from "./expense-attachments";
import { checkQuote, projectFriends, readExpense, splitParticipants } from "./ledger-records";
import { parseEntryMedia } from "./media-records";
import { daysFor, type TripRange, tripRange } from "./trip-range";

export function decodePublicItinerary(data: Uint8Array): PublicItinerary {
  const document = new Y.Doc();
  try {
    Y.applyUpdate(document, data);
    return readPublicItinerary(document);
  } finally {
    document.destroy();
  }
}

export function readTripDocument(document: Y.Doc): TripSnapshot {
  const metadata = document.getMap<unknown>(metadataKey);
  const range = tripRange(metadata);
  const media: Record<string, EntryMedia> = Object.create(null);
  const { items, days, choices, managed } = readPlan(document, range, media);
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
    ...(Object.keys(media).length ? { media } : {}),
    currency,
    friends,
    expenses,
    settlements,
  };
}

export function readPlan(document: Y.Doc, range: TripRange, media?: Record<string, EntryMedia>) {
  const items: Record<string, TripItem> = Object.create(null);
  document.getMap<Y.Map<unknown>>(itemsKey).forEach((value, key) => {
    if (!(value instanceof Y.Map)) return;
    const raw = readItemFields(value);
    const parsed = tripItemSchema.safeParse(raw);
    if (!parsed.success || parsed.data.id !== key) return;
    const item = parsed.data;
    if (item.dayId && (item.dayId < range.startDate || item.dayId > range.endDate)) {
      item.dayId = null;
    }
    items[key] = item;
    if (media) {
      const entry = parseEntryMedia(item, raw.media);
      if (entry && (entry.image || entry.attachments.length)) media[key] = entry;
    }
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
  const distanceUnit = distanceUnitSchema.safeParse(metadata.get("distanceUnit"));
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
      ...(item.gohanUrl ? { gohanUrl: item.gohanUrl } : {}),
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
    distanceUnit: distanceUnit.success ? distanceUnit.data : "metric",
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
  distanceUnit: TripSnapshot["distanceUnit"];
  days: TripSnapshot["days"];
  items: ItineraryItem[];
  choices?: TripChoice[];
};
