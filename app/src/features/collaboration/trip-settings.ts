import type * as Y from "yjs";
import { z } from "zod";
import { type Conversion, currencySchema } from "../expense/model";
import { placedItem, placement, resizeAlternatives, type TripChoice } from "../trip/alternatives";
import {
  type TripItem,
  type TripSettings,
  type TripSnapshot,
  tripDates,
  tripSettingsSchema,
  validateItemTimes,
} from "../trip/model";
import { firstPlacementDates, writeChoices } from "./choice-records";
import { readTripDocument } from "./document-projection";
import { expensesKey, metadataKey, settlementsKey } from "./document-records";
import { freezeAttachments, writeAttachment } from "./expense-attachments";
import { storedQuote } from "./ledger-records";
import { saveItem } from "./route-changes";
import { daysFor, itemForTripRange, shiftDate, tripRange, writeRange } from "./trip-range";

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
