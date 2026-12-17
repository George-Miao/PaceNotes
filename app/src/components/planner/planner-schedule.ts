import type { RouteLeg } from "~/features/routing/route-legs";
import {
  calendarDayMinutes,
  calendarMinuteForTime,
  timeForCalendarMinute,
} from "~/features/trip/calendar-layout";
import { createTripText } from "~/features/trip/language";
import {
  type CalendarStartHour,
  type ItineraryItem,
  resolveLocalTime,
  type TripItem,
  type TripLanguage,
} from "~/features/trip/model";

type Interval = { id: string; start: number; end: number; title: string };

export function buildScheduleWarnings(
  items: ItineraryItem[],
  legs: RouteLeg[],
  date: string,
  timeZone: string,
  language: TripLanguage,
  calendarStartHour: CalendarStartHour,
): Map<string, string[]> {
  const warnings = new Map<string, string[]>();
  const text = createTripText(language);
  const add = (id: string, message: string) =>
    warnings.set(id, [...(warnings.get(id) ?? []), message]);
  const intervals = legs.length ? new Map<string, Interval>() : null;
  let previous: Interval | null = null;
  const checkOverlap = (interval: Interval) => {
    if (previous && previous.end > interval.start)
      add(interval.id, text("overlapsItem", { title: previous.title }));
    if (!previous || interval.end >= previous.end) previous = interval;
  };
  let repeated: Interval[] | undefined;
  let lastTime = "";
  const flushRepeated = () => {
    if (!repeated?.length) return;
    repeated.sort((a, b) => a.start - b.start);
    for (const interval of repeated) checkOverlap(interval);
    repeated.length = 0;
  };
  for (const item of items) {
    if (!item.startTime) continue;
    let instant: string;
    try {
      instant = resolveLocalTime(date, item.startTime, timeZone, item.timeChoice ?? "reject");
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      add(item.id, text("invalidLocalTime"));
      continue;
    }
    // The calendar rolls at its start hour, but the saved civil date determines the UTC offset.
    const rolled = Number(item.startTime.slice(0, 2)) < calendarStartHour;
    const start = Date.parse(instant) / 60_000 + (rolled ? calendarDayMinutes : 0);
    const interval = { id: item.id, start, end: start + item.durationMinutes, title: item.title };
    intervals?.set(item.id, interval);

    // Only disambiguated wall times can run backwards. Never reorder across midnight or a stay.
    const stay =
      item.type === "lodging" && item.lodging && item.lodging.startDate < item.lodging.endDate;
    if (item.timeChoice && !stay) {
      if (item.startTime < lastTime) flushRepeated();
      repeated ??= [];
      repeated.push(interval);
      lastTime = item.startTime;
    } else {
      flushRepeated();
      checkOverlap(interval);
    }
  }
  flushRepeated();
  for (const leg of legs) {
    if (leg.durationMinutes === null) continue;
    const from = intervals?.get(leg.fromId);
    const to = intervals?.get(leg.toId);
    if (from && to && from.end + leg.durationMinutes > to.start) {
      add(leg.toId, text("travelCannotFinish", { title: from.title }));
    }
  }
  return warnings;
}

export function timeForPosition(
  items: TripItem[],
  position: number,
  calendarStartHour: CalendarStartHour,
): string {
  const moved = items[position];
  if (!moved?.startTime) return "12:00";

  const previous = items.findLast((item, index) => index < position && item.startTime);
  const next = items.find((item, index) => index > position && item.startTime);
  const at = (minute: number) =>
    timeForCalendarMinute(Math.max(0, Math.min(calendarDayMinutes - 1, minute)), calendarStartHour);
  if (previous?.startTime) {
    const start = calendarMinuteForTime(previous.startTime, calendarStartHour);
    const delta = next?.startTime
      ? Math.floor((calendarMinuteForTime(next.startTime, calendarStartHour) - start) / 2)
      : previous.durationMinutes;
    return at(start + Math.max(1, delta));
  }
  if (next?.startTime) {
    return at(
      calendarMinuteForTime(next.startTime, calendarStartHour) - Math.max(1, moved.durationMinutes),
    );
  }
  return moved.startTime;
}
