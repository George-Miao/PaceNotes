import { useEffect, useState, useSyncExternalStore } from "react";
import * as Y from "yjs";
import { createTripSnapshotStore, initializeTripDocument } from "~/features/collaboration/document";
import type { Expense, Settlement } from "~/features/expense/model";
import { suggestSettlements } from "~/features/expense/money";
import type { GooglePlaceView } from "~/features/google/google";
import { createInitialSnapshot, itemForCreate, type TripSnapshot } from "~/features/trip/model";
import { activeFriends, ana, friends, jules, luca, mei } from "../tripmates/fixtures";
import { quote, registerPaymentDocument } from "./payment";

export const places: ReadonlyMap<string, GooglePlaceView> = new Map();
export const train = itemForCreate("transport", "2026-09-17", {
  id: "basel-train",
  title: "Strasbourg to Basel",
  startTime: "09:20",
  durationMinutes: 80,
  details: "Meet by the main departures board before boarding.",
});
export const lunch = itemForCreate("note", "2026-09-18", {
  id: "picnic",
  title: "Picnic by the Rhine",
  details: "Pick up bread and fruit at the market.",
});
const group = activeFriends.map(({ id }) => id);
export const lodging: Expense = {
  id: "ea8a8ea4-7a8b-4b9f-ba9f-104daff65301",
  description: "Old town apartment · two nights",
  category: "lodging",
  amountMinor: 43200,
  currency: "EUR",
  payerId: ana.id,
  split: { kind: "equal", friendIds: group },
  itemId: null,
  date: "2026-09-16",
  followsItemDate: false,
  conversion: quote(43200, "EUR", "EUR", "2026-09-16"),
};
export const tickets: Expense = {
  id: "ea8a8ea4-7a8b-4b9f-ba9f-104daff65302",
  description: "Regional train tickets",
  category: "transport",
  amountMinor: 9500,
  currency: "CHF",
  payerId: mei.id,
  split: { kind: "mixed", friendIds: group, shares: { [luca.id]: 1700 } },
  itemId: train.id,
  date: train.dayId,
  followsItemDate: true,
  conversion: quote(9500, "CHF", "EUR", train.dayId),
};
export const dinner: Expense = {
  id: "ea8a8ea4-7a8b-4b9f-ba9f-104daff65303",
  description: "Dinner at the market hall",
  category: "food",
  amountMinor: 4800,
  currency: "EUR",
  payerId: luca.id,
  split: { kind: "exact", shares: { [ana.id]: 1800, [luca.id]: 3000 } },
  itemId: null,
  date: "2026-09-16",
  followsItemDate: false,
  conversion: quote(4800, "EUR", "EUR", "2026-09-16"),
};
export const souvenirs: Expense = {
  id: "ea8a8ea4-7a8b-4b9f-ba9f-104daff65304",
  description: "Postcards",
  category: "shopping",
  amountMinor: 650,
  currency: "EUR",
  payerId: jules.id,
  split: { kind: "payer" },
  itemId: null,
  date: null,
  followsItemDate: false,
  conversion: quote(650, "EUR", "EUR", null),
};
export const transfer: Settlement = {
  id: "409fabfc-d9af-44d5-a88c-56fb6c7020d1",
  fromId: luca.id,
  toId: ana.id,
  amountMinor: 4750,
  currency: "CHF",
  note: "Bank transfer for the apartment",
  paidAt: "2026-09-17T10:00:00Z",
  conversion: quote(4750, "CHF", "EUR", "2026-09-17"),
};

function sampleTrip(scenario: string): TripSnapshot {
  const trip = createInitialSnapshot(crypto.randomUUID().replaceAll("-", ""), {
    title: "A weekend on the Rhine",
    startDate: "2026-09-16",
    endDate: "2026-09-18",
    timeZone: "Europe/Paris",
    destination: { placeId: "strasbourg" },
  });
  trip.items = { [train.id]: train, [lunch.id]: lunch };
  trip.order = [train.id, lunch.id];
  if (scenario !== "No currency") trip.currency = "EUR";
  if (scenario === "No tripmates") return trip;
  if (scenario === "Archived only") {
    trip.friends[jules.id] = jules;
    return trip;
  }
  for (const friend of friends) trip.friends[friend.id] = friend;
  if (scenario === "Empty" || !trip.currency) return trip;
  for (const expense of [lodging, tickets, dinner, souvenirs]) trip.expenses[expense.id] = expense;
  trip.settlements[transfer.id] = transfer;
  if (scenario === "Rates refreshing") {
    trip.expenses[tickets.id] = { ...tickets, conversion: { ...tickets.conversion, stale: true } };
  }
  if (scenario === "Settled") {
    for (const payment of suggestSettlements(trip)) {
      const id = crypto.randomUUID();
      trip.settlements[id] = {
        ...payment,
        id,
        currency: trip.currency,
        conversion: quote(payment.amountMinor, trip.currency, trip.currency, trip.endDate),
        paidAt: "2026-09-18T16:00:00Z",
        note: "Final transfer",
      };
    }
  }
  return trip;
}

export type LedgerFixture = {
  document: Y.Doc;
  snapshot: TripSnapshot;
  places: ReadonlyMap<string, GooglePlaceView>;
  selectedFriendId: string | null;
};

export function useLedger(scenario: string): LedgerFixture {
  const [{ document, store }] = useState(() => {
    const document = new Y.Doc();
    initializeTripDocument(document, sampleTrip(scenario));
    return { document, store: createTripSnapshotStore(document) };
  });
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => registerPaymentDocument(snapshot.id, document), [snapshot.id, document]);
  const selectedFriendId = scenario === "Guest" || !snapshot.friends[ana.id] ? null : ana.id;
  return { document, snapshot, selectedFriendId, places };
}
