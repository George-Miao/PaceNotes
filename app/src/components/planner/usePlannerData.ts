import { useMemo } from "react";
import { useGooglePlaceViews } from "~/features/google/use-place-views";
import { itemsInOrder, placedItem } from "~/features/trip/alternatives";
import { buildDayPlans } from "~/features/trip/day-plan";
import type { TripItem } from "~/features/trip/model";
import { placeReferences, usePlannerRoutes } from "./planner-routes";
import type { PlannerTrip } from "./usePlannerSession";
import { useTripCurrency } from "./useTripCurrency";

export function usePlannerData(trip: PlannerTrip, selected: TripItem | null) {
  const { canonicalSnapshot, snapshot, choices, document, paused, tripLanguage } = trip;
  const orderedItems = useMemo(() => itemsInOrder(snapshot), [snapshot]);
  const allItems = useMemo(
    () => (canonicalSnapshot === snapshot ? orderedItems : itemsInOrder(canonicalSnapshot)),
    [canonicalSnapshot, snapshot, orderedItems],
  );
  const ledger = useMemo(() => {
    if (!choices.length) return snapshot;
    const items = { ...canonicalSnapshot.items, ...snapshot.items };
    for (const choice of choices)
      for (const option of choice.options)
        for (const p of option.placements) {
          const item = items[p.itemId];
          if (item && !item.dayId) items[p.itemId] = placedItem(item, p);
        }
    return { ...canonicalSnapshot, items };
  }, [choices, canonicalSnapshot, snapshot]);
  const options = useMemo(
    () =>
      new Map(
        choices.flatMap((choice) => choice.options.map((option) => [option.id, option] as const)),
      ),
    [choices],
  );
  const dayPlans = useMemo(
    () => buildDayPlans(orderedItems, snapshot.days, snapshot.calendarStartHour),
    [orderedItems, snapshot.days, snapshot.calendarStartHour],
  );
  const inboxItems = useMemo(() => {
    const days = new Set(snapshot.days.map((day) => day.id));
    return orderedItems.filter((item) => item.dayId === null || !days.has(item.dayId));
  }, [orderedItems, snapshot.days]);
  const placeIds = useMemo(
    () => [
      snapshot.destination.placeId,
      ...allItems.flatMap(placeReferences),
      ...(selected ? placeReferences(selected) : []),
    ],
    [allItems, selected, snapshot.destination.placeId],
  );
  const { places: placeViews, error: placeViewError } = useGooglePlaceViews(placeIds, tripLanguage);
  useTripCurrency(document, snapshot, placeViews, paused);
  const { stops, routeData, routeLegs, transports } = usePlannerRoutes(
    dayPlans,
    inboxItems,
    orderedItems,
    placeViews,
    snapshot,
    tripLanguage,
  );

  return {
    orderedItems,
    allItems,
    ledger,
    options,
    dayPlans,
    inboxItems,
    placeViews,
    placeViewError,
    stops,
    routeData,
    routeLegs,
    transports,
  };
}

export type PlannerData = ReturnType<typeof usePlannerData>;
