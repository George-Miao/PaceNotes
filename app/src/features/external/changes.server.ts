import { isDeepStrictEqual } from "node:util";
import type * as Y from "yjs";
import { createTripSnapshotStore } from "../collaboration/document";
import { type TripChange, tripChangeSchema } from "./contract";
import { type Itinerary, itinerary, tripRecord } from "./state.server";

function changedIds<T>(
  before: Record<string, T>,
  after: Record<string, T>,
  oldOwners?: ReadonlyMap<string, string>,
  newOwners?: ReadonlyMap<string, string>,
): string[] {
  const ids: string[] = [];
  for (const id of Object.keys(before)) {
    if (oldOwners?.get(id) !== newOwners?.get(id) || !isDeepStrictEqual(before[id], after[id]))
      ids.push(id);
  }
  for (const id of Object.keys(after)) {
    if (!Object.hasOwn(before, id)) ids.push(id);
  }
  return ids.sort();
}

// Compare what readers see. Deleting an item can detach a concurrently added
// expense, for example, even when no field of the expense was written.
function changes(previous: Itinerary, current: Itinerary): TripChange {
  const before = previous.snapshot;
  const after = current.snapshot;
  return tripChangeSchema.parse({
    trip: !isDeepStrictEqual(tripRecord(before), tripRecord(after)),
    // An inactive placement or its shared details can change without a visible item edit.
    alternatives:
      !isDeepStrictEqual(before.choices, after.choices) ||
      (!!after.choices?.length &&
        (!isDeepStrictEqual(previous.saved.items, current.saved.items) ||
          !isDeepStrictEqual(previous.saved.order, current.saved.order))),
    order:
      !isDeepStrictEqual(before.order, after.order) ||
      !isDeepStrictEqual(previous.owners, current.owners),
    items: changedIds(before.items, after.items, previous.owners, current.owners),
    tripmates: changedIds(before.friends, after.friends),
    expenses: changedIds(before.expenses, after.expenses),
    payments: changedIds(before.settlements, after.settlements),
  });
}

type Listener = (change: TripChange) => void;
const feeds = new WeakMap<Y.Doc, { listeners: Set<Listener>; destroy: () => void }>();

/** Share a single projection for all open streams on a live trip. */
export function observeTripChanges(document: Y.Doc, notify: Listener): () => void {
  let feed = feeds.get(document);
  if (!feed) {
    const store = createTripSnapshotStore(document);
    let previous = itinerary(store.getSnapshot());
    const listeners = new Set<Listener>();
    store.subscribe(() => {
      const current = itinerary(store.getSnapshot());
      const change = changes(previous, current);
      previous = current;
      if (
        change.trip ||
        change.order ||
        change.alternatives ||
        change.items.length ||
        change.tripmates.length ||
        change.expenses.length ||
        change.payments.length
      ) {
        for (const send of listeners) send(change);
      }
    });
    feed = { listeners, destroy: store.destroy };
    feeds.set(document, feed);
  }
  const subscription = feed;
  subscription.listeners.add(notify);
  return () => {
    if (subscription.listeners.delete(notify) && subscription.listeners.size === 0) {
      subscription.destroy();
      feeds.delete(document);
    }
  };
}
