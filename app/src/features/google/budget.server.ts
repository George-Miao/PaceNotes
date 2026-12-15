// A cold 500-stop itinerary may need a place, a photo and a leg per stop.
// Limit paid misses, not the number of people reading the same cached trip.
const minute = 60_000;
const perTrip = 1_600;
const perProcess = 4_000;
const shared = globalThis as typeof globalThis & {
  __paceNotesGoogleBudget?: { start: number; count: number; trips: Map<string, number> };
};

export function reserveGoogleRequest(tripId: string): boolean {
  const now = Date.now();
  let budget = shared.__paceNotesGoogleBudget;
  if (!budget || now - budget.start >= minute || now < budget.start) {
    budget = { start: now, count: 0, trips: new Map() };
    shared.__paceNotesGoogleBudget = budget;
  }
  const used = budget.trips.get(tripId) ?? 0;
  if (used >= perTrip || budget.count >= perProcess) return false;
  budget.trips.set(tripId, used + 1);
  budget.count++;
  return true;
}

// Each provider gets its own queue, so downloading photos cannot delay routing.
// Join concurrent requests in the cache before consuming a slot or quota.
export function googleQueue() {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async function run<T>(signal: AbortSignal, load: () => Promise<T>): Promise<T | null> {
    if (active < 8) active++;
    else {
      if (waiting.length >= 1_024) return null;
      const { promise, resolve } = Promise.withResolvers<void>();
      waiting.push(resolve);
      await promise;
    }
    try {
      return signal.aborted ? null : await load();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
