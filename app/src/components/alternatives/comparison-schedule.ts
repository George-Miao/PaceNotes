import { buildScheduleWarnings } from "~/components/planner/planner-schedule";
import type { GooglePlaceView } from "~/features/google/google";
import { dayWeatherLocation, type WeatherLocation } from "~/features/google/weather-location";
import type { RouteLeg } from "~/features/routing/route-legs";
import type { CalendarDayLayout } from "~/features/trip/calendar-layout";
import type { DayPlan } from "~/features/trip/day-plan";
import { createTripText } from "~/features/trip/language";
import {
  type CalendarStartHour,
  type ItineraryItem,
  LocalTimeError,
  lodgingLeaveTime,
  resolveLocalTime,
  type TripDay,
  type TripLanguage,
} from "~/features/trip/model";

type ComparisonEntry = {
  item: ItineraryItem;
  arrival: string | null;
  warnings: string[] | undefined;
};

export type ComparisonDay = {
  day: TripDay;
  weatherPlace: WeatherLocation | null;
  entries: ComparisonEntry[];
  departure: string | null;
  travelMinutes: number | null;
};

type Route = {
  legs: ReadonlyMap<string, RouteLeg[]>;
  missing: ReadonlySet<string>;
};

type Schedule = {
  places: ReadonlyMap<string, GooglePlaceView>;
  language: TripLanguage;
  timeZone: string;
  calendarStartHour: CalendarStartHour;
};

function startMinute(item: ItineraryItem, date: string, timeZone: string) {
  if (!item.startTime) return null;
  try {
    return (
      Date.parse(resolveLocalTime(date, item.startTime, timeZone, item.timeChoice ?? "reject")) /
      60_000
    );
  } catch (error) {
    if (!(error instanceof LocalTimeError)) throw error;
    return null;
  }
}

type Clock = (minute: number | null, date: string) => string | null;

function displayClock(timeZone: string, language: TripLanguage): Clock {
  const text = createTripText(language);
  const clock = new Intl.DateTimeFormat("en", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (minute: number | null, date: string) => {
    if (minute === null) return null;
    const parts = Object.fromEntries(
      clock.formatToParts(minute * 60_000).map(({ type, value }) => [type, value]),
    );
    const time = `${parts.hour}:${parts.minute}`;
    const localDate = `${parts.year}-${parts.month}-${parts.day}`;
    if (localDate === date) return time;
    if (localDate < date) return `${localDate} ${time}`;
    const days = (Date.parse(localDate) - Date.parse(date)) / 86_400_000;
    return text("comparisonLaterDay", { time, days });
  };
}

function scheduleItems(plan: DayPlan, { language, places }: Schedule) {
  const text = createTripText(language);
  const named = (item: ItineraryItem) => {
    if (item.title) return item;
    const title = (item.place && places.get(item.place.placeId)?.displayName) || text(item.type);
    return { ...item, title };
  };
  return [
    ...plan.start.map((item) => ({
      ...named(item),
      id: `${item.id}:start`,
      startTime: item.lodging ? lodgingLeaveTime(item.lodging, plan.day.date) : null,
      durationMinutes: 0,
    })),
    ...plan.items.map(named),
    ...plan.end.map((item) => ({ ...named(item), id: `${item.id}:end`, durationMinutes: 0 })),
  ];
}

function compareDay(
  plan: DayPlan,
  previous: DayPlan | undefined,
  route: Route,
  schedule: Schedule,
  clock: Clock,
): ComparisonDay {
  const { timeZone, language, calendarStartHour } = schedule;
  const { day } = plan;
  const items = scheduleItems(plan, schedule);
  const legs = route.legs.get(day.id) ?? [];
  const incoming = new Map(legs.map((leg) => [leg.toId, leg]));
  const transportIds = new Map<string, string>();
  const entries: ComparisonEntry[] = [];
  let travelMinutes = 0;
  let unknown = route.missing.has(day.id);
  let departure: string | null | undefined;
  let last: { id: string; placeId: string; end: number | null } | undefined;

  for (const item of items) {
    const leg = incoming.get(item.id);
    const transport = item.type === "transport";
    const origin = transport ? item.transport?.from : item.place;
    const start = startMinute(item, day.date, timeZone);
    let leave: number | null = null;
    let arrival = start;
    if (leg) {
      if (last?.id === leg.fromId) leave = last.end;
      else if (!last && previous) {
        const source = previous.items.find((entry) => entry.id === leg.fromId);
        if (source) {
          const from = startMinute(source, previous.day.date, timeZone);
          if (from !== null) leave = from + source.durationMinutes;
        }
      }
      const duration = leg.state === "ready" ? leg.durationMinutes : null;
      if (duration === null) unknown = true;
      else travelMinutes += duration;
      if (departure === undefined) departure = clock(leave, day.date);
      arrival = leave !== null && duration !== null ? leave + duration : null;
    } else if (last && origin) {
      // Identical endpoints intentionally have no computed leg. Never treat a missing leg as zero.
      if (last.placeId === origin.placeId) arrival = last.end;
      else {
        if (departure === undefined) departure = clock(last.end, day.date);
        arrival = null;
        unknown = true;
      }
    }

    if (transport) {
      if (departure === undefined) departure = clock(start, day.date);
      // Transport with no scheduled departure has no explicit arrival either.
      arrival = start === null ? null : start + item.durationMinutes;
      if (arrival === null) unknown = true;
      else travelMinutes += item.durationMinutes;
      const id = `${item.id}:to`;
      transportIds.set(id, item.id);
      // A manual leg breaks routing unless its destination is supplied.
      last = item.transport?.to
        ? { id, placeId: item.transport.to.placeId, end: arrival }
        : undefined;
    } else if (item.place) {
      // An untimed visit can carry an ETA forward, but never move a scheduled departure.
      const anchor = item.startTime ? start : arrival;
      last = {
        id: item.id,
        placeId: item.place.placeId,
        end: anchor === null ? null : anchor + item.durationMinutes,
      };
    }
    entries.push({
      item,
      arrival: clock(arrival, day.date),
      warnings: undefined,
    });
  }

  const readyLegs = legs
    .filter((leg) => leg.state === "ready")
    .map((leg) => {
      const source = transportIds.get(leg.fromId);
      return source ? { ...leg, fromId: source } : leg;
    });
  const warnings = buildScheduleWarnings(
    items,
    readyLegs,
    day.date,
    timeZone,
    language,
    calendarStartHour,
  );
  for (const entry of entries) entry.warnings = warnings.get(entry.item.id);
  return {
    day,
    weatherPlace: dayWeatherLocation(plan, schedule.places),
    entries,
    departure: departure ?? null,
    travelMinutes: unknown ? null : travelMinutes,
  };
}

export function comparisonSchedule(
  plans: DayPlan[],
  dayIds: string[],
  route: Route,
  schedule: Schedule,
) {
  const clock = displayClock(schedule.timeZone, schedule.language);
  const days: ComparisonDay[] = [];
  let total: number | null = 0;
  for (const [index, plan] of plans.entries()) {
    if (!dayIds.includes(plan.day.id)) continue;
    const day = compareDay(plan, plans[index - 1], route, schedule, clock);
    days.push(day);
    total = total === null || day.travelMinutes === null ? null : total + day.travelMinutes;
  }
  return { days, total };
}

export function sharedStops(days: ComparisonDay[], optional?: ReadonlySet<string>) {
  const shared = new Set<string>();
  const first = days[0];
  if (!first || days.length < 2) return shared;
  for (const { item } of first.entries) {
    const id = item.type === "lodging" ? item.id.replace(/:(start|end)$/, "") : item.id;
    if (item.type !== "note" && !optional?.has(id)) shared.add(item.id);
  }
  for (let i = 1; i < days.length && shared.size; i += 1) {
    const ids = new Set(days[i]?.entries.map(({ item }) => item.id));
    for (const id of shared) if (!ids.has(id)) shared.delete(id);
  }
  return shared;
}

type Track = CalendarDayLayout<ItineraryItem>;

function commonEntries<T extends { key: string }>(
  tracks: Track[],
  entries: (track: Track) => T[],
  same: (first: T, other: T) => boolean,
) {
  const common = new Map<string, T>();
  for (const [index, track] of tracks.entries()) {
    if (!index) {
      for (const entry of entries(track)) common.set(entry.key, entry);
      continue;
    }
    if (!common.size) break;
    const others = new Map(entries(track).map((entry) => [entry.key, entry]));
    for (const [key, first] of common) {
      const other = others.get(key);
      if (!other || !same(first, other)) common.delete(key);
    }
  }
  return common;
}

export function splitTracks(
  tracks: Track[],
  stops?: { optional: ReadonlySet<string>; varying: ReadonlySet<string> },
) {
  const first = tracks[0];
  if (!first || tracks.length < 2) return { individual: tracks, common: null };
  const uniform = (id: string) => !stops?.optional.has(id) && !stops?.varying.has(id);
  // A full-width block must not cover another event in a neighboring lane.
  const segments = commonEntries(
    tracks,
    (track) => track.segments,
    (a, b) =>
      uniform(a.item.id) &&
      a.laneCount === 1 &&
      b.laneCount === 1 &&
      a.startMinute === b.startMinute &&
      a.endMinute === b.endMinute &&
      a.item.durationMinutes === b.item.durationMinutes &&
      (a.item.timeChoice ?? null) === (b.item.timeChoice ?? null) &&
      a.provisional === b.provisional &&
      a.continuesAfter === b.continuesAfter,
  );
  const stays = commonEntries(
    tracks,
    (track) => track.stays,
    (a, b) => uniform(a.item.id) && a.endMinute === b.endMinute && a.conflict === b.conflict,
  );
  for (const [key, stay] of stays) {
    if (tracks.some((track) => track.segments.some((s) => s.startMinute < stay.endMinute))) {
      stays.delete(key);
    }
  }
  if (!segments.size && !stays.size) return { individual: tracks, common: null };
  const sharedIds = new Set<string>();
  for (const segment of segments.values()) sharedIds.add(segment.item.id);
  for (const stay of stays.values()) sharedIds.add(stay.item.id);
  const gaps = commonEntries(
    tracks,
    (track) => track.routeGaps,
    (a, b) =>
      sharedIds.has(a.fromId) &&
      sharedIds.has(a.toId) &&
      a.startMinute === b.startMinute &&
      a.durationMinutes === b.durationMinutes &&
      a.totalDurationMinutes === b.totalDurationMinutes &&
      a.mode === b.mode &&
      a.state === b.state &&
      a.conflict === b.conflict,
  );
  return {
    individual: tracks.map((track) => ({
      ...track,
      segments: track.segments.filter((segment) => !segments.has(segment.key)),
      stays: track.stays.filter((stay) => !stays.has(stay.key)),
      routeGaps: gaps.size ? track.routeGaps.filter((gap) => !gaps.has(gap.key)) : track.routeGaps,
    })),
    common: {
      day: first.day,
      segments: [...segments.values()],
      stays: [...stays.values()],
      routeGaps: [...gaps.values()],
      overflow: [],
      noteGroups: [],
    },
  };
}
