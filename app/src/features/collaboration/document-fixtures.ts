import * as Y from "yjs";
import type { Expense, Friend } from "../expense/model";
import { createInitialSnapshot } from "../trip/model";
import { initializeTripDocument, setTripCurrency, upsertFriend } from "./document";

export const destination = {
  placeId: "tokyo",
};

export function seedDocument(): Y.Doc {
  const document = new Y.Doc();
  initializeTripDocument(
    document,
    createInitialSnapshot("trip-1", {
      title: "Japan route",
      startDate: "2027-01-01",
      endDate: "2027-01-05",
      destination,
      timeZone: "Asia/Tokyo",
    }),
  );
  return document;
}

export const financeIds = {
  alice: "00000000-0000-4000-8000-000000000001",
  bob: "00000000-0000-4000-8000-000000000002",
  meal: "00000000-0000-4000-8000-000000000003",
  historical: "00000000-0000-4000-8000-000000000004",
  other: "00000000-0000-4000-8000-000000000005",
  newPayer: "00000000-0000-4000-8000-000000000006",
  newShare: "00000000-0000-4000-8000-000000000007",
  shared: "00000000-0000-4000-8000-000000000008",
  first: "00000000-0000-4000-8000-000000000009",
  second: "00000000-0000-4000-8000-00000000000a",
  manualDate: "00000000-0000-4000-8000-00000000000b",
  linked: "00000000-0000-4000-8000-00000000000c",
  manual: "00000000-0000-4000-8000-00000000000d",
  attached: "00000000-0000-4000-8000-00000000000e",
  zExpense: "00000000-0000-4000-8000-000000000010",
  aExpense: "00000000-0000-4000-8000-00000000000f",
  payment: "00000000-0000-4000-8000-000000000011",
} as const;

export function friendFor(id: string, name: string, archived = false): Friend {
  return { id, name, color: "#397257", archived };
}

export function expenseFor(id: string, itemId: string | null = null): Expense {
  return {
    id,
    description: "Lunch",
    category: "food",
    amountMinor: 1000,
    currency: "EUR",
    payerId: financeIds.alice,
    split: { kind: "equal", friendIds: [financeIds.alice, financeIds.bob] },
    itemId,
    date: "2027-01-01",
    followsItemDate: itemId !== null,
    conversion: {
      amountMinor: 1000,
      rate: 1,
      requestedDate: null,
      observedDate: "2027-01-01",
      source: "identity",
      stale: false,
    },
  };
}

export function financialDocument(): Y.Doc {
  const document = seedDocument();
  setTripCurrency(document, "EUR");
  upsertFriend(document, friendFor(financeIds.alice, "Alice"));
  upsertFriend(document, friendFor(financeIds.bob, "Bob"));
  return document;
}

export function copyOf(document: Y.Doc) {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(document));
  return copy;
}
