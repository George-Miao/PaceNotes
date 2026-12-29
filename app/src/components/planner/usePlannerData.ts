import { useCallback, useEffect, useMemo, useState } from "react";
import type { GooglePlaceView } from "~/features/google/google";
import { useGooglePlaceViews } from "~/features/google/use-place-views";
import { activeChoices, itemsInOrder, placedItem } from "~/features/trip/alternatives";
import { buildDayPlans } from "~/features/trip/day-plan";
import type { TripItem, TripSnapshot } from "~/features/trip/model";
import { placeReferences, usePlannerRoutes } from "./planner-routes";
import type { PlannerTrip } from "./usePlannerSession";
import { useTripCurrency } from "./useTripCurrency";

export type PlannerPlan = Pick<
  PlannerTrip,
  "choices" | "displayed" | "owners" | "text" | "tripLanguage"
> & {
  snapshot: Pick<
    TripSnapshot,
    | "id"
    | "days"
    | "order"
    | "items"
    | "timeZone"
    | "calendarStartHour"
    | "distanceUnit"
    | "destination"
  >;
  canonicalSnapshot: Pick<TripSnapshot, "items" | "order">;
  offline?: boolean;
};

export function usePlannerData(trip: PlannerTrip, selected: TripItem | null) {
  const { canonicalSnapshot, snapshot, choices, document, paused } = trip;
  const plan = usePlanData(trip, selected, true);
  useTripCurrency(document, snapshot, plan.placeViews, paused);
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
  return { ...plan, ledger, options };
}

export function usePlanEntries({ canonicalSnapshot, snapshot }: PlannerPlan) {
  const orderedItems = useMemo(() => itemsInOrder(snapshot), [snapshot]);
  const allItems = useMemo(
    () => (canonicalSnapshot === snapshot ? orderedItems : itemsInOrder(canonicalSnapshot)),
    [canonicalSnapshot, snapshot, orderedItems],
  );
  const dayPlans = useMemo(
    () => buildDayPlans(orderedItems, snapshot.days, snapshot.calendarStartHour),
    [orderedItems, snapshot.days, snapshot.calendarStartHour],
  );
  const inboxItems = useMemo(() => {
    const days = new Set(snapshot.days.map((day) => day.id));
    return orderedItems.filter((item) => item.dayId === null || !days.has(item.dayId));
  }, [orderedItems, snapshot.days]);
  return { orderedItems, allItems, dayPlans, inboxItems };
}

export function usePlanData(trip: PlannerPlan, selected: TripItem | null, allowMotis: boolean) {
  const { snapshot, tripLanguage, choices, displayed } = trip;
  const entries = usePlanEntries(trip);
  const { orderedItems, allItems, dayPlans, inboxItems } = entries;
  const placeIds = useMemo(
    () => [
      snapshot.destination.placeId,
      ...orderedItems.flatMap(placeReferences),
      ...(selected ? placeReferences(selected) : []),
    ],
    [orderedItems, selected, snapshot.destination.placeId],
  );
  const { places: placeViews, error: placeViewError } = useGooglePlaceViews(placeIds, tripLanguage);
  const [preview, rememberPreview] = useRoutePreviews(
    allItems,
    choices,
    displayed,
    tripLanguage,
    placeViews,
  );
  const routes = usePlannerRoutes(
    dayPlans,
    inboxItems,
    orderedItems,
    placeViews,
    snapshot,
    tripLanguage,
    allowMotis,
  );

  return { ...entries, ...routes, placeViews, placeViewError, preview, rememberPreview };
}

type Preview = {
  language: PlannerPlan["tripLanguage"];
  options: ReadonlySet<string>;
  places: ReadonlyMap<string, GooglePlaceView>;
};

// Only displayed and compared paths contribute to the main map's dashed overlays.
// Retain references to their resolved stops, never a second copy of trip items.
function useRoutePreviews(
  items: TripItem[],
  choices: PlannerPlan["choices"],
  displayed: PlannerPlan["displayed"],
  language: PlannerPlan["tripLanguage"],
  placeViews: Preview["places"],
) {
  const [preview, setPreview] = useState<Preview>();
  const remember = useCallback(
    (ids: string[], views: Preview["places"]) => {
      setPreview((current) => {
        if (current?.language !== language)
          return { language, options: new Set(ids), places: views };
        // Most document edits and revisits don't add any data to the overlays.
        if (ids.every((id) => current.options.has(id))) {
          let changed = false;
          for (const [id, view] of views) {
            if (current.places.get(id) === view) continue;
            changed = true;
            break;
          }
          if (!changed) return current;
        }
        const options = new Set(ids);
        for (const choice of choices)
          for (const option of choice.options)
            if (current.options.has(option.id)) options.add(option.id);
        const places = new Map(views);
        for (const item of items)
          for (const id of placeReferences(item)) {
            const view = current.places.get(id);
            if (view && !places.has(id)) places.set(id, view);
          }
        return { language, options, places };
      });
    },
    [items, choices, language],
  );
  useEffect(() => {
    if (!choices.length) {
      setPreview(undefined);
      return;
    }
    const options = activeChoices(choices, displayed).map(
      (choice) => displayed[choice.id] ?? choice.selectedId,
    );
    remember(options, placeViews);
  }, [choices, displayed, placeViews, remember]);
  return [preview?.language === language ? preview : undefined, remember] as const;
}

export type PlanData = ReturnType<typeof usePlanData>;
export type PlanContent = Pick<
  PlanData,
  | "orderedItems"
  | "allItems"
  | "dayPlans"
  | "inboxItems"
  | "placeViews"
  | "stopsByPlace"
  | "routeLegs"
> &
  Partial<Pick<PlanData, "routeData" | "rememberPreview">>;
export type PlannerData = ReturnType<typeof usePlannerData>;
