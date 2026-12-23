import * as Y from "yjs";
import { cleanChoices, tripChoiceSchema } from "../trip/alternatives";
import { placeReferenceSchema, type TripSnapshot, tripItemSchema } from "../trip/model";
import { firstPlacementDates, writeChoices } from "./choice-records";
import { readTripDocument } from "./document-projection";
import {
  choicesKey,
  expensesKey,
  friendsKey,
  itemsKey,
  metadataKey,
  orderKey,
  recordToMap,
  settlementsKey,
  upsertRecord,
  writeOrder,
} from "./document-records";
import { freezeExpense } from "./expense-attachments";
import { saveExpense, storedQuote } from "./ledger-records";
import { itemRecord } from "./media-records";
import { validatePlacements } from "./route-changes";
import { writeRange } from "./trip-range";

export { normalizeTripDocument } from "./document-normalization";
export {
  decodePublicItinerary,
  type PublicItinerary,
  readPublicItinerary,
  readTripDocument,
} from "./document-projection";
export { type CreationReceipt, readCreationReceipt, saveCreationReceipt } from "./document-records";
export { normalizeExpenseAttachment } from "./expense-attachments";
export {
  addTripItem,
  addTripItemWithNextTravelMode,
  applyCalendarItemChange,
  applyCalendarItemChanges,
  type CalendarItemChange,
  moveTripItem,
  removeTripItem,
  scheduleTripItem,
  setTripOrder,
  updateTripItem,
} from "./item-changes";
export {
  createTripmate,
  refreshExpenseConversion,
  refreshSettlementConversion,
  removeExpense,
  removeSettlement,
  removeTripmate,
  upsertExpense,
  upsertFriend,
  upsertFriends,
  upsertSettlement,
} from "./ledger-changes";
export { changeEntryMedia, entryFileIds, readEntryMedia } from "./media-records";
export { applyAlternativeChange, selectTripRoute } from "./route-changes";
export {
  addTripDay,
  applyTripCurrencyChange,
  deleteTripDay,
  initializeTripCurrency,
  setTripCurrency,
  setTripField,
  setTripSettings,
  validateTripSettings,
} from "./trip-settings";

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

/** Project just the fields needed for recent trips, without reading the itinerary or ledger. */
export function readTripSummary(document: Y.Doc) {
  const metadata = document.getMap<unknown>(metadataKey);
  const title = metadata.get("title");
  const destination = placeReferenceSchema.safeParse(metadata.get("destination"));
  return {
    title: typeof title === "string" ? title.replaceAll("\0", "").slice(0, 200) : "",
    destinationPlaceId: destination.success ? destination.data.placeId.replaceAll("\0", "") : "",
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

export function encodeTripDocument(snapshot: TripSnapshot): Uint8Array {
  const document = new Y.Doc();
  try {
    initializeTripDocument(document, snapshot);
    return Y.encodeStateAsUpdate(document);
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
  const entries = Object.entries(snapshot.items);
  for (const entry of entries) {
    entry[1] = tripItemSchema.parse(entry[1]);
    if (managed?.has(entry[0])) entry[1].dayId = null;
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
    for (const [id, item] of entries) {
      items.set(id, itemRecord(item, snapshot.media?.[id]));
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
