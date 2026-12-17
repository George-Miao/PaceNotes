import { useContext, useEffect, useMemo, useState } from "react";
import { alternativeLines, comparisonLines } from "~/components/places/route-lines";
import { buildMapTransports, buildRoutePlans } from "~/components/planner/planner-routes";
import type { GooglePlaceView } from "~/features/google/google";
import { RouteCacheContext } from "~/features/routing/context";
import {
  cachedRouteLeg,
  type MapStop,
  type MapTransport,
  type RouteLeg,
  type RouteLegPlan,
  type RoutePair,
  routeCalculationKey,
  routePairs,
} from "~/features/routing/route-legs";
import { useRouteLegs } from "~/features/routing/use-route-legs";
import {
  choiceBranch,
  choiceDays,
  type OptionSelection,
  projectItems,
  resolveOptions,
  selectOption,
  type TripChoice,
} from "~/features/trip/alternatives";
import { dayColor } from "~/features/trip/day-colors";
import { buildDayPlans, type DayPlan } from "~/features/trip/day-plan";
import { useTripLanguage } from "~/features/trip/language";
import type {
  CalendarStartHour,
  ItineraryItem,
  TripDay,
  TripLanguage,
} from "~/features/trip/model";

type RouteContext = {
  days: TripDay[];
  places: ReadonlyMap<string, GooglePlaceView>;
  timeZone: string;
  anonymous?: boolean;
};

export type MapAlternatives = RouteContext & {
  items: ItineraryItem[];
  choices: TripChoice[];
  displayed: OptionSelection;
  previewed: ReadonlySet<string> | undefined;
  calendarStartHour: CalendarStartHour;
};

type Variant = { pairs: RoutePair[]; transports: MapTransport[] };
const emptyTransports: MapTransport[] = [];

// Reproject visited options against the latest schedule so edits can't leave orphaned lines.
export function* alternativePlans(
  {
    items,
    choices,
    displayed,
    previewed,
    days,
    calendarStartHour,
    places,
    timeZone,
  }: MapAlternatives,
  language: TripLanguage,
): Generator<Variant> {
  if (!places.size || !previewed?.size) return;
  const selection = resolveOptions(choices, displayed);
  if (
    !choices.some((choice) =>
      choice.options.some(({ id }) => id !== selection[choice.id] && previewed.has(id)),
    )
  )
    return;
  const visible = projectItems(items, choices, selection);
  const departures = new Map<string, string | null>();
  const now = Date.now();
  const pairsFor = (entries: ItineraryItem[], dayIds?: ReadonlySet<string>) => {
    const schedule = buildDayPlans(entries, days, calendarStartHour);
    return routePairs(
      buildRoutePlans(schedule, places, days, timeZone, language, dayIds, departures).plans,
    );
  };
  const seen = new Set(pairsFor(visible).map(({ from, to }) => routeCalculationKey(from, to, now)));
  const seenTransports = new Set(
    visible.filter((item) => item.type === "transport").map((item) => item.id),
  );
  for (const root of choices) {
    if (root.parentOptionId !== null) continue;
    const affected = new Set(choiceDays(choices, root.id));
    // The following day can borrow its predecessor from an alternative on the previous day.
    for (let index = days.length - 1; index > 0; index--) {
      const previous = days[index - 1];
      const day = days[index];
      if (previous && day && affected.has(previous.id)) affected.add(day.id);
    }
    for (const choice of choiceBranch(choices, root.id)) {
      for (const option of choice.options) {
        if (option.id === selection[choice.id] || !previewed.has(option.id)) continue;
        const entries = projectItems(items, choices, selectOption(choices, selection, option.id));
        const pairs = pairsFor(entries, affected).filter(({ from, to }) => {
          const id = routeCalculationKey(from, to, now);
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        const transports = buildMapTransports(entries, places, days).filter(({ id }) => {
          if (seenTransports.has(id)) return false;
          seenTransports.add(id);
          return true;
        });
        yield { pairs, transports };
      }
    }
  }
}

export function useAlternativeLines(
  {
    items,
    choices,
    displayed,
    previewed,
    days,
    calendarStartHour,
    places,
    timeZone,
    anonymous,
  }: MapAlternatives,
  displayedLegs: ReadonlyMap<string, RouteLeg[]>,
  displayedTransports: MapTransport[],
) {
  const language = useTripLanguage();
  const cache = useContext(RouteCacheContext);
  const source = useMemo(
    () => ({ items, choices, displayed, previewed, days, calendarStartHour, places, timeZone }),
    [items, choices, displayed, previewed, days, calendarStartHour, places, timeZone],
  );
  const [overlays, setOverlays] = useState({ legs: emptyLegs, transports: emptyTransports });
  useEffect(() => {
    if (!cache) throw new Error("Route calculations need a trip");
    const generator = alternativePlans(source, language);
    const now = Date.now();
    const legs = new Map<string, RouteLeg[]>();
    const transports: MapTransport[] = [];
    let timer: number;
    const nextBatch = () => {
      const deadline = performance.now() + 8;
      do {
        const next = generator.next();
        if (next.done) {
          setOverlays({ legs, transports });
          return;
        }
        for (const pair of next.value.pairs) {
          const leg = cachedRouteLeg(pair, language, !anonymous, cache, now);
          const day = legs.get(pair.planId);
          if (day) day.push(leg);
          else legs.set(pair.planId, [leg]);
        }
        transports.push(...next.value.transports);
      } while (performance.now() < deadline);
      timer = window.setTimeout(nextBatch, 0);
    };
    nextBatch();
    return () => window.clearTimeout(timer);
  }, [source, language, anonymous, cache]);
  return useMemo(
    () => alternativeLines({ legs: displayedLegs, transports: displayedTransports }, overlays),
    [displayedLegs, displayedTransports, overlays],
  );
}

type Comparison = RouteContext & {
  paths: DayPlan[][];
  dayIds: readonly string[];
  current: number;
  hidden: ReadonlySet<number>;
  highlighted: number | null;
};
const emptyLegs = new Map<string, RouteLeg[]>();
const emptyStops = new Map<string, MapStop[]>();

export function comparisonStops(
  routes: { plans: RouteLegPlan[]; color: string }[],
  current: number,
  hidden?: ReadonlySet<number>,
) {
  const markers = new Map<string, MapStop>();
  for (const [index, route] of routes.entries()) {
    if (hidden?.has(index)) continue;
    const textColor = dayColor(index).text;
    for (const plan of route.plans) {
      for (const stop of plan.stops) {
        if (index !== current && markers.has(stop.placeId)) continue;
        markers.set(stop.placeId, { ...stop, id: stop.placeId, color: route.color, textColor });
      }
    }
  }
  return [...markers.values()];
}

export function useComparisonRoutes({
  paths,
  dayIds,
  current,
  hidden,
  highlighted,
  days,
  places,
  timeZone,
  anonymous,
}: Comparison) {
  const language = useTripLanguage();
  const [selectedPlaceId, onSelectPlace] = useState<string | null>(null);
  const data = useMemo(() => {
    const selectedDays = new Set(dayIds);
    const departures = new Map<string, string | null>();
    const allPlans: RouteLegPlan[] = [];
    const routes = paths.map((schedule, index) => {
      const { plans, missing } = buildRoutePlans(
        schedule,
        places,
        days,
        timeZone,
        language,
        selectedDays,
        departures,
      );
      for (const plan of plans) {
        allPlans.push({ id: `${index}:${plan.id}`, stops: plan.stops });
      }
      const entries = schedule.flatMap((plan) => (selectedDays.has(plan.day.id) ? plan.items : []));
      const transports = buildMapTransports(entries, places, days);
      return { plans, transports, missing, color: dayColor(index).background };
    });
    return { allPlans, routes };
  }, [paths, dayIds, days, places, timeZone, language]);
  const byPlan = useRouteLegs(data.allPlans, language, !anonymous);
  const { routes, lines } = useMemo(() => {
    const layers = data.routes.map(({ plans, transports, missing, color }, index) => {
      const legs = new Map<string, RouteLeg[]>();
      for (const plan of plans) legs.set(plan.id, byPlan.get(`${index}:${plan.id}`) ?? []);
      return { plans, legs, transports, missing, color };
    });
    const { lines, matches, colors } = comparisonLines(layers, current);
    const routes = layers.map(({ plans, legs, missing, color }, index) => ({
      plans,
      legs,
      missing,
      color: colors[index] ?? color,
      matches: matches[index] ?? [],
    }));
    return { routes, lines };
  }, [data, byPlan, current]);
  const allStops = useMemo(() => comparisonStops(routes, current), [routes, current]);
  const stops = useMemo(
    () => (hidden.size ? comparisonStops(routes, current, hidden) : allStops),
    [routes, current, hidden, allStops],
  );
  return {
    routes,
    hasMap: allStops.length > 0,
    mapProps: {
      tripId: null,
      destination: undefined,
      stops,
      transports: emptyTransports,
      routes: emptyLegs,
      dayRouteStops: emptyStops,
      dayFocus: null,
      selectedId: null,
      selectedPlaceId,
      editingPlace: undefined,
      onSelectPlace,
      editActions: null,
      comparison: { lines, hidden, highlighted, allStops },
    },
  };
}
