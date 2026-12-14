import type * as Y from "yjs";
import { z } from "zod";
import {
  calendarDayMinutes,
  calendarMinimumMinutes,
  calendarMinuteForTime,
  timeForCalendarMinute,
} from "../trip/calendar-layout";
import {
  type CalendarStartHour,
  lodgingForDates,
  type TripItem,
  type TripSettings,
  tripDates,
} from "../trip/model";

const datesSchema = z.object({ startDate: z.iso.date(), endDate: z.iso.date() });
export type TripRange = z.infer<typeof datesSchema>;

// One register keeps a date range valid when two editors change opposite edges.
export function tripRange(metadata: Y.Map<unknown>) {
  const dates = datesSchema.safeParse(
    metadata.get("dates") ?? {
      startDate: metadata.get("startDate"),
      endDate: metadata.get("endDate"),
    },
  );
  return dates.success ? dates.data : { startDate: "", endDate: "" };
}

export function writeRange(metadata: Y.Map<unknown>, startDate: string, endDate: string) {
  metadata.set("dates", { startDate, endDate });
  metadata.delete("startDate");
  metadata.delete("endDate");
}

export function daysFor({ startDate, endDate }: TripRange) {
  return tripDates(startDate, endDate).map((date) => ({ id: date, date }));
}

export function itemForTripRange(
  item: TripItem,
  settings: TripSettings,
  shorten: boolean,
): TripItem {
  if (!item.dayId) return item;
  const { startDate, endDate } = settings;
  if (item.dayId < startDate || item.dayId > endDate) return { ...item, dayId: null };
  if (item.type === "lodging" && item.lodging) {
    let { startDate: lodgingStart, endDate: lodgingEnd } = item.lodging;
    if (lodgingStart < startDate) lodgingStart = startDate;
    if (lodgingEnd > endDate) lodgingEnd = endDate;
    if (lodgingStart >= lodgingEnd) return { ...item, dayId: null };
    if (lodgingStart === item.lodging.startDate && lodgingEnd === item.lodging.endDate) return item;
    return {
      ...item,
      dayId: lodgingStart,
      lodging: lodgingForDates(lodgingStart, lodgingEnd, item.lodging.leaveTimes),
    };
  }
  return shorten ? clampCalendarItem(item, endDate, settings.calendarStartHour) : item;
}

export function clampCalendarItem(
  item: TripItem,
  endDate: string,
  startHour: CalendarStartHour,
): TripItem {
  if (item.type === "lodging" && item.lodging) {
    let lodgingEnd = item.lodging.endDate;
    if (lodgingEnd > endDate) lodgingEnd = endDate;
    const lodgingStart =
      item.lodging.startDate >= lodgingEnd ? shiftDate(lodgingEnd, -1) : item.lodging.startDate;
    return {
      ...item,
      dayId: lodgingStart,
      lodging: lodgingForDates(lodgingStart, lodgingEnd, item.lodging.leaveTimes),
    };
  }
  if (!item.dayId || !item.startTime) return item;
  if (item.dayId > endDate) {
    return {
      ...item,
      dayId: endDate,
      startTime: timeForCalendarMinute(calendarDayMinutes - calendarMinimumMinutes, startHour),
      durationMinutes: calendarMinimumMinutes,
    };
  }
  const startMinute = calendarMinuteForTime(item.startTime, startHour);
  const available = tripDates(item.dayId, endDate).length * calendarDayMinutes - startMinute;
  if (item.durationMinutes <= available) return item;
  if (available < calendarMinimumMinutes) {
    return {
      ...item,
      startTime: timeForCalendarMinute(calendarDayMinutes - calendarMinimumMinutes, startHour),
      durationMinutes: calendarMinimumMinutes,
    };
  }
  return { ...item, durationMinutes: available };
}

export function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
