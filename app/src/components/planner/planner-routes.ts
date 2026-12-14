import { useMemo, useRef } from "react";
import type { GooglePlaceView } from "~/features/google/google";
import { itemTitle } from "~/features/google/item-title";
import {
  type MapStop,
  type MapTransport,
  type RouteLegPlan,
  useRouteLegs,
} from "~/features/routing/route-legs";
import { dayColor } from "~/features/trip/day-colors";
import type { DayPlan } from "~/features/trip/day-plan";
import { createTripText } from "~/features/trip/language";
import {
  type ItineraryItem,
  LocalTimeError,
  lodgingLeaveTime,
  resolveLocalTime,
  type TripDay,
  type TripLanguage,
  type TripSnapshot,
} from "~/features/trip/model";

export function usePlannerRoutes(
  dayPlans: DayPlan[],
  inboxItems: ItineraryItem[],
  orderedItems: ItineraryItem[],
  placeViews: ReadonlyMap<string, GooglePlaceView>,
  snapshot: Pick<TripSnapshot, "days" | "timeZone">,
  tripLanguage: TripLanguage,
  allowMotis = true,
) {
  const markerItems = useMemo(() => {
    const entries: Array<{ item: ItineraryItem; key: string }> = [];
    const itemIds = new Set<string>();
    const append = (items: readonly ItineraryItem[]) => {
      for (const item of items) {
        if (itemIds.has(item.id)) continue;
        itemIds.add(item.id);
        entries.push({ item, key: item.id });
      }
    };
    for (const plan of dayPlans) {
      append(plan.start);
      append(plan.items);
      append(plan.end);
    }
    append(inboxItems);
    return entries;
  }, [dayPlans, inboxItems]);
  const nextStops = useMemo(
    () =>
      buildMapStops(
        markerItems,
        placeViews,
        snapshot.days.map((day) => day.id),
        tripLanguage,
      ),
    [markerItems, placeViews, snapshot.days, tripLanguage],
  );
  const stops = useStableArray(nextStops, sameMapStop);
  const routeData = useMemo(
    () => buildRoutePlans(dayPlans, placeViews, snapshot.days, snapshot.timeZone, tripLanguage),
    [dayPlans, placeViews, snapshot.days, snapshot.timeZone, tripLanguage],
  );
  const routeLegs = useRouteLegs(routeData.plans, tripLanguage, allowMotis, placeViews);
  const nextTransports = useMemo(
    () => buildMapTransports(orderedItems, placeViews, snapshot.days),
    [orderedItems, placeViews, snapshot.days],
  );
  const transports = useStableArray(nextTransports, sameMapTransport);
  return { stops, routeData, routeLegs, transports };
}

export function routePredecessor(
  previous: DayPlan | undefined,
  current: DayPlan,
): ItineraryItem | undefined {
  if (!previous || current.start.length || previous.end.length) return;
  if (!current.items.length && !current.end.length) return;
  for (let index = previous.items.length - 1; index >= 0; index--) {
    const item = previous.items[index];
    if (!item || item.type === "transport") return;
    if (item.place) return item;
  }
}

export function buildRoutePlans(
  dayPlans: DayPlan[],
  places: ReadonlyMap<string, GooglePlaceView>,
  days: TripDay[],
  timeZone: string,
  language: TripLanguage,
  includedDays?: ReadonlySet<string>,
  departures = new Map<string, string | null>(),
) {
  const plans: RouteLegPlan[] = [];
  const exportStops = new Map<string, MapStop[]>();
  const predecessorDayIds = new Set<string>();
  const missing = new Set<string>();
  const context = { departures, missing, dates: new Map(days.map((day) => [day.id, day.date])) };
  for (const [dayIndex, plan] of dayPlans.entries()) {
    const id = plan.day.id;
    if (includedDays && !includedDays.has(id)) continue;
    const entries = [
      ...plan.start.map((item) => ({ item, key: `${item.id}:start` })),
      ...plan.items.map((item) => ({ item, key: item.id })),
      ...plan.end.map((item) => ({ item, key: `${item.id}:end` })),
    ];
    // An overnight connection belongs to the receiving day, but not its Google export.
    const predecessor = routePredecessor(dayPlans[dayIndex - 1], plan);
    if (predecessor) entries.unshift({ item: predecessor, key: predecessor.id });
    const stops = buildRouteStops(entries, places, days, id, language, timeZone, context);
    const borrowed = predecessor && stops[0]?.id === predecessor.id;
    const owned = borrowed ? stops.slice(1) : stops;
    if (borrowed && owned.length) predecessorDayIds.add(id);
    exportStops.set(id, owned);
    plans.push({ id, stops: owned.length ? stops : owned });
  }
  return { plans, exportStops, predecessorDayIds, missing };
}

export function buildMapTransports(
  items: ItineraryItem[],
  places: ReadonlyMap<string, GooglePlaceView>,
  days: TripDay[],
): MapTransport[] {
  return items
    .filter((item) => item.type === "transport")
    .map((item) => ({
      id: item.id,
      label: item.title,
      color: dayColor(
        Math.max(
          0,
          days.findIndex((day) => day.id === item.dayId),
        ),
      ).background,
      from: item.transport?.from ? (places.get(item.transport.from.placeId) ?? null) : null,
      to: item.transport?.to ? (places.get(item.transport.to.placeId) ?? null) : null,
    }));
}

function useStableArray<T>(next: T[], equal: (left: T, right: T) => boolean): T[] {
  const current = useRef(next);
  if (
    current.current.length !== next.length ||
    current.current.some((value, index) => {
      const candidate = next[index];
      return candidate === undefined || !equal(value, candidate);
    })
  ) {
    current.current = next;
  }
  return current.current;
}

function sameMapStop(left: MapStop, right: MapStop): boolean {
  return (
    left.id === right.id &&
    left.placeId === right.placeId &&
    left.label === right.label &&
    left.index === right.index &&
    left.latitude === right.latitude &&
    left.longitude === right.longitude &&
    left.countryCode === right.countryCode &&
    left.color === right.color &&
    left.textColor === right.textColor &&
    left.travelMode === right.travelMode &&
    left.departureTime === right.departureTime &&
    left.breakBefore === right.breakBefore
  );
}

function sameMapTransport(left: MapTransport, right: MapTransport): boolean {
  return (
    left.id === right.id &&
    left.label === right.label &&
    left.color === right.color &&
    sameTransportPlace(left.from, right.from) &&
    sameTransportPlace(left.to, right.to)
  );
}

function sameTransportPlace(left: GooglePlaceView | null, right: GooglePlaceView | null): boolean {
  if (left === null || right === null) return left === right;
  return (
    left.placeId === right.placeId &&
    left.displayName === right.displayName &&
    left.latitude === right.latitude &&
    left.longitude === right.longitude &&
    left.countryCode === right.countryCode
  );
}

function buildMapStops(
  entries: Array<{ item: ItineraryItem; key: string }>,
  places: ReadonlyMap<string, GooglePlaceView>,
  dayIds: string[],
  language: TripLanguage,
): MapStop[] {
  let stopDayId: string | null | undefined;
  let stopIndex = 0;
  const text = createTripText(language);
  const stops: MapStop[] = [];
  const placeIds = new Set<string>();
  const add = (item: ItineraryItem, id: string, place: GooglePlaceView, label: string) => {
    if (placeIds.has(place.placeId)) return;
    placeIds.add(place.placeId);
    if (item.dayId !== stopDayId) {
      stopDayId = item.dayId;
      stopIndex = 0;
    }
    stopIndex += 1;
    const palette = dayColor(Math.max(0, dayIds.indexOf(item.dayId ?? "")));
    stops.push({
      id,
      placeId: place.placeId,
      label,
      index: stopIndex,
      latitude: place.latitude,
      longitude: place.longitude,
      countryCode: place.countryCode,
      color: palette.background,
      textColor: palette.text,
      travelMode: item.travelMode,
    });
  };
  for (const { item, key } of entries) {
    if (item.type === "transport") {
      const from = item.transport?.from ? places.get(item.transport.from.placeId) : undefined;
      const to = item.transport?.to ? places.get(item.transport.to.placeId) : undefined;
      if (from) {
        add(item, `${key}:from`, from, from.displayName || item.title || text("transportOrigin"));
      }
      if (to) {
        add(item, `${key}:to`, to, to.displayName || item.title || text("transportDestination"));
      }
      continue;
    }
    if (!item.place) continue;
    const place = places.get(item.place.placeId);
    if (place) add(item, key, place, itemTitle(item, places));
  }
  return stops;
}

export function buildRouteStops(
  entries: Array<{ item: ItineraryItem; key: string }>,
  places: ReadonlyMap<string, GooglePlaceView>,
  days: TripDay[],
  routeDayId: string,
  language: TripLanguage,
  timeZone: string,
  context?: {
    dates: ReadonlyMap<string, string>;
    departures: Map<string, string | null>;
    missing: Set<string>;
  },
): MapStop[] {
  if (!entries.length) return [];
  const palette = dayColor(
    Math.max(
      0,
      days.findIndex((day) => day.id === routeDayId),
    ),
  );
  const text = createTripText(language);
  const dates = context?.dates ?? new Map(days.map((day) => [day.id, day.date]));
  const routeDate = dates.get(routeDayId);
  const departureTime = (item: ItineraryItem, key: string) => {
    const startTime =
      item.type === "lodging" && item.lodging && key.endsWith(":start")
        ? lodgingLeaveTime(item.lodging, routeDate ?? routeDayId)
        : item.startTime;
    if (!startTime) return null;
    const date = item.type === "lodging" ? routeDate : (dates.get(item.dayId ?? "") ?? routeDate);
    if (!date) return null;
    const choice = item.timeChoice ?? "reject";
    const cacheKey = `${date}:${startTime}:${choice}`;
    const cached = context?.departures.get(cacheKey);
    if (cached !== undefined) return cached;
    let instant: string | null;
    try {
      instant = resolveLocalTime(date, startTime, timeZone, choice);
    } catch (error) {
      if (!(error instanceof LocalTimeError)) throw error;
      instant = null;
    }
    context?.departures.set(cacheKey, instant);
    return instant;
  };

  const stops: MapStop[] = [];
  let previousPlace: string | undefined;
  let breakBefore = false;
  function append(
    item: ItineraryItem,
    key: string,
    placeId: string,
    endpoint?: "transportOrigin" | "transportDestination",
  ) {
    const place = places.get(placeId);
    if (previousPlace && previousPlace !== placeId && (breakBefore || !place)) {
      context?.missing.add(routeDayId);
    }
    previousPlace = placeId;
    // Never turn A -> unresolved B -> C into a fabricated A -> C leg.
    if (!place) {
      breakBefore = true;
      return;
    }
    const instant = departureTime(item, key);
    const label = endpoint
      ? place.displayName || item.title || text(endpoint)
      : itemTitle(item, places);
    stops.push({
      id: key,
      placeId,
      label,
      index: stops.length + 1,
      latitude: place.latitude,
      longitude: place.longitude,
      countryCode: place.countryCode,
      color: palette.background,
      textColor: palette.text,
      travelMode: item.travelMode,
      breakBefore,
      ...(instant ? { departureTime: instant } : {}),
    });
    breakBefore = false;
  }

  for (const { item, key } of entries) {
    if (item.type === "transport") {
      if (item.transport?.from) append(item, key, item.transport.from.placeId, "transportOrigin");
      previousPlace = undefined;
      breakBefore = true;
      if (item.transport?.to)
        append(item, `${key}:to`, item.transport.to.placeId, "transportDestination");
    } else if (item.place) {
      append(item, key, item.place.placeId);
    }
  }
  return stops;
}

export function placeReferences(item: ItineraryItem): string[] {
  const ids: string[] = [];
  if (item.place) ids.push(item.place.placeId);
  if (item.transport?.from) ids.push(item.transport.from.placeId);
  if (item.transport?.to) ids.push(item.transport.to.placeId);
  return ids;
}
