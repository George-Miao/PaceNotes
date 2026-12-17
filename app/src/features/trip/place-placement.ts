import type { RouteLeg } from "../routing/model";
import { resolveLocalTime, type TravelMode, type TripItem } from "./model";

type Location = { latitude: number; longitude: number };
type PlacementTravelTime = Pick<RouteLeg, "fromId" | "toId" | "mode" | "durationMinutes">;

export type PlacePlacementInput = {
  items: readonly TripItem[];
  previousBoundary?: TripItem;
  nextBoundary?: TripItem;
  item: TripItem;
  location: Location;
  locations: ReadonlyMap<string, Location>;
  travelTimes: readonly PlacementTravelTime[];
  date: string;
  timeZone: string;
};
const earthRadiusMeters = 6_371_008.8;
const shortWalkingDistanceMeters = 700;
const metersPerMinute: Record<TravelMode, number> = {
  WALKING: 80,
  TRANSIT: 400,
  DRIVING: 800,
};
export type PlaceDayCandidate = {
  dayId: string;
  latitude: number;
  longitude: number;
};

export function nearestPlaceDay(
  target: { latitude: number; longitude: number },
  candidates: readonly PlaceDayCandidate[],
): string | null {
  let nearestDay: string | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const distance = placeDistanceMeters(target, candidate);
    if (distance >= nearestDistance) continue;
    nearestDay = candidate.dayId;
    nearestDistance = distance;
  }
  return nearestDay;
}

export function defaultTravelModeForPlacement(
  from: { latitude: number; longitude: number } | undefined,
  to: { latitude: number; longitude: number },
  configuredDefault: TravelMode,
): TravelMode {
  return from
    ? modeForDistance(placeDistanceMeters(from, to), configuredDefault)
    : configuredDefault;
}

function modeForDistance(meters: number, configuredDefault: TravelMode): TravelMode {
  return meters < shortWalkingDistanceMeters ? "WALKING" : configuredDefault;
}

export function placeDistanceMeters(from: Location, to: Location): number {
  const fromLatitude = radians(from.latitude);
  const toLatitude = radians(to.latitude);
  const latitudeDelta = toLatitude - fromLatitude;
  const longitudeDelta = radians(to.longitude - from.longitude);
  const latitudeSine = Math.sin(latitudeDelta / 2);
  const longitudeSine = Math.sin(longitudeDelta / 2);
  const haversine =
    latitudeSine * latitudeSine +
    Math.cos(fromLatitude) * Math.cos(toLatitude) * longitudeSine * longitudeSine;
  return (
    2 * earthRadiusMeters * Math.atan2(Math.sqrt(haversine), Math.sqrt(Math.max(0, 1 - haversine)))
  );
}

type RouteSlot = {
  inbound: number;
  outbound: number;
  existing: number;
  detourSeconds: number;
};

// One slot per pair of neighboring places, shared across intervening notes.
// Only unchanged legs in the schedule use observed durations. Comparing an
// observed leg to two estimates would favor replacing unusually slow legs.
function routeSlots({
  items,
  previousBoundary,
  nextBoundary,
  item,
  location,
  locations,
  travelTimes,
}: PlacePlacementInput): RouteSlot[] {
  const byDestination = new Map<string, PlacementTravelTime>();
  for (const leg of travelTimes) byDestination.set(leg.toId, leg);
  const candidateMinutes = (stop: Location) => {
    const meters = placeDistanceMeters(location, stop);
    return meters / metersPerMinute[modeForDistance(meters, item.travelMode)];
  };

  const slots: RouteSlot[] = [];
  let previous = previousBoundary;
  let from = previous?.place ? locations.get(previous.place.placeId) : undefined;
  if (previous?.place && !from) return [];
  let inbound = from ? candidateMinutes(from) : 0;
  for (let index = 0; index <= items.length; index++) {
    const next = index === items.length ? nextBoundary : items[index];
    if (index < items.length && !next?.place) continue;
    const to = next?.place ? locations.get(next.place.placeId) : undefined;
    // With incomplete geometry, rank every slot on schedule alone.
    if (next?.place && !to) return [];
    const outbound = to ? candidateMinutes(to) : 0;
    const replaced =
      from && to && next ? placeDistanceMeters(from, to) / metersPerMinute[next.travelMode] : 0;
    const leg = next && byDestination.get(next.id);
    const existing =
      leg && leg.fromId === previous?.id && leg.mode === next?.travelMode
        ? (leg.durationMinutes ?? replaced)
        : replaced;
    const slot = {
      inbound,
      outbound,
      existing,
      detourSeconds: Math.round((inbound + outbound - replaced) * 60),
    };
    while (slots.length <= index) slots.push(slot);
    previous = next;
    from = to;
    inbound = outbound;
  }
  return slots;
}

/** Prefer schedule fit, then the smallest estimated detour, then the latest slot. */
export function findBestPlaceInsertion(input: PlacePlacementInput): number {
  const { items, item, date, timeZone } = input;
  if (!item.place || item.startTime || !items.some((entry) => entry.place || entry.startTime)) {
    return items.length;
  }

  const slots = routeSlots(input);
  let bestIndex = items.length;
  let bestOverflow = Number.POSITIVE_INFINITY;
  let bestDetour = Number.POSITIVE_INFINITY;
  let first = 0;
  let required = item.durationMinutes;
  for (let end = 0; end <= items.length; end++) {
    const next = items[end];
    if (next && !next.startTime) {
      required += next.durationMinutes;
      continue;
    }

    const previous = items[first - 1];
    let available = Number.POSITIVE_INFINITY;
    if (previous || next) {
      const { previousStart, nextStart } = scheduleTimeline(previous, next, date, timeZone);
      available = Math.max(0, nextStart - previousStart - (previous?.durationMinutes ?? 0));
    }

    // A timed entry without a location cuts the schedule window, but does
    // not add a route stop. Exclude legs that cross that time boundary.
    const noInbound = previous && !previous.place ? slots[first] : undefined;
    const noOutbound = next && !next.place ? slots[end] : undefined;
    for (let index = first; index <= end; index++) {
      const slot = slots[index];
      if (
        slot &&
        slot !== noInbound &&
        slot !== noOutbound &&
        (index === end || items[index]?.place)
      ) {
        required += slot.existing;
      }
    }
    for (let index = first; index <= end; index++) {
      if (index !== end && !items[index]?.place) continue;
      const slot = slots[index];
      let minutes = required;
      if (slot) {
        if (slot !== noInbound) minutes += slot.inbound;
        if (slot !== noOutbound) minutes += slot.outbound;
        if (slot !== noInbound && slot !== noOutbound) minutes -= slot.existing;
      }
      const overflow = Math.max(0, minutes - available);
      const detour = slot?.detourSeconds ?? 0;
      if (overflow < bestOverflow || (overflow === bestOverflow && detour <= bestDetour)) {
        bestIndex = index;
        bestOverflow = overflow;
        bestDetour = detour;
      }
    }
    first = end + 1;
    required = item.durationMinutes;
  }
  return bestIndex;
}

function scheduleTimeline(
  previous: TripItem | undefined,
  next: TripItem | undefined,
  date: string,
  timeZone: string,
): { previousStart: number; nextStart: number } {
  try {
    return {
      previousStart: previous?.startTime
        ? epochMinute(
            resolveLocalTime(date, previous.startTime, timeZone, previous.timeChoice ?? "reject"),
          )
        : epochMinute(resolveLocalTime(date, "00:00", timeZone)),
      nextStart: next?.startTime
        ? epochMinute(resolveLocalTime(date, next.startTime, timeZone, next.timeChoice ?? "reject"))
        : epochMinute(resolveLocalTime(nextDate(date), "00:00", timeZone)),
    };
  } catch {
    return {
      previousStart: previous?.startTime ? parseTime(previous.startTime) : 0,
      nextStart: next?.startTime ? parseTime(next.startTime) : 24 * 60,
    };
  }
}

function epochMinute(instant: string): number {
  return Date.parse(instant) / 60_000;
}

function nextDate(date: string): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function parseTime(time: string): number {
  const [hour = "0", minute = "0"] = time.split(":");
  return Number(hour) * 60 + Number(minute);
}
