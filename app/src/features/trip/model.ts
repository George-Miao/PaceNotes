import { getBasic } from "temporal-polyfill/fns/Calendar";
import * as Instant from "temporal-polyfill/fns/Instant";
import * as PlainDate from "temporal-polyfill/fns/PlainDate";
import * as ZonedDateTime from "temporal-polyfill/fns/ZonedDateTime";
import { z } from "zod";
import type { Expense, Friend, Settlement } from "../expense/model";
import type { EntryMedia } from "../media/model";
import type { TripChoice } from "./alternatives";
import { addDateDays } from "./temporal";
import { en } from "./translations/en";

const itemTypes = ["place", "note", "reservation", "lodging", "transport"] as const;
export const travelModes = ["DRIVING", "TRANSIT", "WALKING"] as const;
export const transportModes = ["plane", "train", "bus", "ferry", "custom"] as const;
export const tripLanguages = ["en", "zh-CN", "zh-TW", "ja", "de", "es", "fr", "it"] as const;
export const distanceUnits = ["metric", "imperial"] as const;
export const calendarStartHourOptions = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
] as const;
export type TransportMode = (typeof transportModes)[number];
export type Transport = {
  from: PlaceReference | null;
  to: PlaceReference | null;
  mode: TransportMode;
  customMode: string;
};

export type ItemType = (typeof itemTypes)[number];
export type TravelMode = (typeof travelModes)[number];
export type TripLanguage = (typeof tripLanguages)[number];
export type DistanceUnit = (typeof distanceUnits)[number];
export type CalendarStartHour = (typeof calendarStartHourOptions)[number];
export const defaultCalendarStartHour: CalendarStartHour = 6;
export type TripSettings = {
  startDate: string;
  endDate: string;
  timeZone?: string;
  tripLanguage: TripLanguage | null;
  distanceUnit: DistanceUnit;
  defaultTravelMode: TravelMode;
  calendarStartHour: CalendarStartHour;
};

export type PlaceReference = {
  placeId: string;
};

export type Reservation = {
  provider: string;
  confirmation: string;
};

export type Lodging = {
  startDate: string;
  endDate: string;
  leaveTimes: Record<string, string>;
};

export type TimeChoice = "earlier" | "later";

export type TripItem = {
  id: string;
  type: ItemType;
  title: string;
  details: string;
  dayId: string | null;
  startTime: string | null;
  durationMinutes: number;
  place: PlaceReference | null;
  gohanUrl?: string | null;
  reservation: Reservation | null;
  lodging: Lodging | null;
  transport: Transport | null;
  travelMode: TravelMode;
  timeChoice?: TimeChoice | null;
};

/** The itinerary and map need no private booking record or ledger. */
export type ItineraryItem = Pick<
  TripItem,
  | "id"
  | "type"
  | "title"
  | "details"
  | "dayId"
  | "startTime"
  | "timeChoice"
  | "durationMinutes"
  | "place"
  | "gohanUrl"
  | "lodging"
  | "transport"
  | "travelMode"
>;

export type TripDay = {
  id: string;
  date: string;
};

export type TripSnapshot = {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  timeZone: string;
  destination: PlaceReference;
  tripLanguage: TripLanguage | null;
  distanceUnit: DistanceUnit;
  defaultTravelMode: TravelMode;
  calendarStartHour: CalendarStartHour;
  days: TripDay[];
  order: string[];
  items: Record<string, TripItem>;
  media?: Record<string, EntryMedia>;
  choices?: TripChoice[];
  currency: string | null;
  friends: Record<string, Friend>;
  expenses: Record<string, Expense>;
  settlements: Record<string, Settlement>;
};

export type NewTripInput = {
  title?: string;
  startDate: string;
  endDate: string;
  destination: PlaceReference;
  timeZone: string;
};

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const localClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const localTime = localClockTime.nullable();
const timeZoneSchema = z
  .string()
  .min(1)
  .max(100)
  .refine((timeZone) => {
    // Intl also accepts fixed offsets, which are not named IANA zones.
    if (!/^[A-Za-z]/.test(timeZone)) return false;
    try {
      new Intl.DateTimeFormat("en", { timeZone });
      return true;
    } catch {
      return false;
    }
  }, "Enter an IANA time zone");
export const tripLanguageSchema = z.enum(tripLanguages);
export const distanceUnitSchema = z.enum(distanceUnits);
export const travelModeSchema = z.enum(travelModes);
export const calendarStartHourSchema = z
  .number()
  .int()
  .min(0)
  .max(23)
  .transform((hour) => hour as CalendarStartHour);
function validateTripDateRange(
  value: { startDate: string; endDate: string },
  context: z.RefinementCtx,
): void {
  const days = tripDates(value.startDate, value.endDate);
  if (days.length === 0) {
    context.addIssue({
      code: "custom",
      path: ["endDate"],
      message: "End date must not be before start date",
    });
  }
  if (days.length > 30) {
    context.addIssue({
      code: "custom",
      path: ["endDate"],
      message: "A trip can contain at most 30 days",
    });
  }
}

export const tripSettingsSchema = z
  .object({
    startDate: isoDate,
    endDate: isoDate,
    timeZone: timeZoneSchema.exactOptional(),
    tripLanguage: tripLanguageSchema.nullable(),
    distanceUnit: distanceUnitSchema,
    defaultTravelMode: travelModeSchema,
    calendarStartHour: calendarStartHourSchema,
  })
  .superRefine(validateTripDateRange);

export const placeReferenceSchema = z.object({
  placeId: z.string().min(1).max(255),
});

export const gohanUrlSchema = z
  .string()
  .max(2048)
  .refine((value) => {
    // Check the literal path before URL parsing can normalize slashes or dot segments.
    if (!/^https?:\/\/[A-Za-z0-9.:[\]_-]+\/p\/[A-Za-z0-9_-]{1,128}$/.test(value)) return false;
    const url = URL.parse(value);
    return (
      url !== null &&
      (url.protocol === "https:" || /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname))
    );
  }, "Enter a Gohan restaurant URL");

export const newTripSchema = z
  .object({
    title: z.string().trim().max(200).default(""),
    startDate: isoDate,
    endDate: isoDate,
    destination: placeReferenceSchema,
    timeZone: timeZoneSchema,
  })
  .superRefine(validateTripDateRange);

export const lodgingSchema = z
  .object({
    startDate: isoDate,
    endDate: isoDate,
    leaveTimes: z.record(isoDate, localClockTime),
  })
  .superRefine((lodging, context) => {
    for (const date of tripDates(lodging.startDate, lodging.endDate).slice(1)) {
      if (lodging.leaveTimes[date]) continue;
      context.addIssue({
        code: "custom",
        path: ["leaveTimes", date],
        message: `Missing lodging leave time for ${date}`,
      });
    }
  });

export const tripItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    type: z.enum(itemTypes),
    title: z.string().trim().max(300),
    details: z.string().max(10_000),
    dayId: z.string().max(32).nullable(),
    startTime: localTime,
    durationMinutes: z.number().int().min(0).max(10_080),
    place: placeReferenceSchema.nullable(),
    gohanUrl: gohanUrlSchema.nullable().exactOptional(),
    reservation: z
      .object({
        provider: z.string().max(200),
        confirmation: z.string().max(200),
      })
      .nullable(),
    lodging: lodgingSchema.nullable(),
    transport: z
      .object({
        from: placeReferenceSchema.nullable(),
        to: placeReferenceSchema.nullable(),
        mode: z.enum(transportModes),
        customMode: z.string().trim().max(80),
      })
      .nullable()
      .default(null),
    travelMode: travelModeSchema,
    timeChoice: z.enum(["earlier", "later"]).nullable().default(null),
  })
  .refine((item) => item.type === "place" || Boolean(item.place) || item.title.length > 0, {
    path: ["title"],
    message: "Enter an item title",
  })
  .refine((item) => item.transport?.mode !== "custom" || item.transport.customMode.length > 0, {
    path: ["transport", "customMode"],
    message: "Enter a travel method",
  })
  .transform((item) =>
    item.type === "note" ? { ...item, startTime: null, durationMinutes: 0 } : item,
  );

const defaultLodgingLeaveTime = "08:00";

export function lodgingForDates(
  startDate: string,
  endDate: string,
  previous: Readonly<Record<string, string>> = {},
): Lodging {
  return {
    startDate,
    endDate,
    leaveTimes: Object.fromEntries(
      tripDates(startDate, endDate)
        .slice(1)
        .map((date) => {
          const parsed = localClockTime.safeParse(previous[date]);
          return [date, parsed.success ? parsed.data : defaultLodgingLeaveTime] as const;
        }),
    ),
  };
}

export function lodgingLeaveTime(lodging: Lodging, date: string): string {
  const leaveTime = lodging.leaveTimes[date];
  if (!leaveTime) throw new Error(`Missing lodging leave time for ${date}`);
  return leaveTime;
}
export function tripDates(startDate: string, endDate: string): string[] {
  let current: PlainDate.Record;
  let end: PlainDate.Record;
  try {
    current = PlainDate.fromString(startDate, getBasic);
    end = PlainDate.fromString(endDate, getBasic);
  } catch {
    return [];
  }

  const dates: string[] = [];
  while (PlainDate.compare(current, end) <= 0 && dates.length <= 30) {
    dates.push(PlainDate.toString(current));
    current = PlainDate.addDays(current, 1);
  }
  return dates;
}

export function effectiveTripLanguage(
  uiLanguage: TripLanguage,
  tripLanguage: TripLanguage | null,
): TripLanguage {
  return tripLanguage ?? uiLanguage;
}

export function createInitialSnapshot(id: string, input: NewTripInput): TripSnapshot {
  const parsed = newTripSchema.parse(input);
  const days = tripDates(parsed.startDate, parsed.endDate).map((date) => ({ id: date, date }));
  return {
    id,
    title: parsed.title,
    startDate: parsed.startDate,
    endDate: parsed.endDate,
    timeZone: parsed.timeZone,
    destination: parsed.destination,
    tripLanguage: null,
    distanceUnit: "metric",
    defaultTravelMode: "DRIVING",
    calendarStartHour: defaultCalendarStartHour,
    days,
    order: [],
    items: {},
    currency: null,
    friends: {},
    expenses: {},
    settlements: {},
  };
}

const defaultTitles: Partial<Record<ItemType, string>> = {
  note: en.newNote,
  transport: en.newTransport,
};

export function itemForCreate(
  type: ItemType,
  dayId: string | null,
  partial: Partial<TripItem> = {},
): TripItem {
  if ((type === "reservation" || type === "lodging") && !partial.place) {
    throw new Error("Choose a place for this item");
  }
  if (type === "reservation" && (!dayId || !partial.startTime)) {
    throw new Error("Choose a date and time for this reservation");
  }
  return tripItemSchema.parse({
    id: partial.id ?? crypto.randomUUID(),
    type,
    title: partial.title ?? (partial.place ? "" : (defaultTitles[type] ?? "")),
    details: partial.details ?? "",
    dayId,
    startTime: partial.startTime ?? null,
    timeChoice: partial.timeChoice ?? null,
    durationMinutes: partial.durationMinutes ?? (type === "note" ? 0 : 60),
    place: partial.place ?? null,
    ...(partial.gohanUrl !== undefined ? { gohanUrl: partial.gohanUrl } : {}),
    reservation: partial.reservation ?? null,
    lodging: partial.lodging ?? null,
    transport:
      partial.transport ??
      (type === "transport" ? { from: null, to: null, mode: "train", customMode: "" } : null),
    travelMode: partial.travelMode ?? "DRIVING",
  });
}

export function defaultItemTitle(type: ItemType): string {
  switch (type) {
    case "place":
      return "New place";
    case "note":
      return "New note";
    case "reservation":
      return "New reservation";
    case "lodging":
      return "New lodging";
    case "transport":
      return "New transport";
  }
}

type TransportClock = {
  date: string;
  timeZone: string;
  choice: TimeChoice | null;
};

export function arrivalTimeFor(
  startTime: string | null,
  durationMinutes: number,
  clock?: TransportClock,
): string {
  const departureMinutes = timeInMinutes(startTime);
  if (departureMinutes === null) return "";
  if (clock && startTime) {
    const departure = localTimeAt(clock.date, startTime, clock.timeZone, clock.choice ?? "reject");
    if (!(departure instanceof LocalTimeError)) {
      const arrival = ZonedDateTime.addMinutes(departure, durationMinutes);
      return `${String(arrival.hour).padStart(2, "0")}:${String(arrival.minute).padStart(2, "0")}`;
    }
  }
  const arrivalMinutes = (departureMinutes + durationMinutes) % (24 * 60);
  const hours = String(Math.floor(arrivalMinutes / 60)).padStart(2, "0");
  const minutes = String(arrivalMinutes % 60).padStart(2, "0");
  return `${hours}:${minutes}`;
}

export function durationBetween(
  departureTime: string,
  arrivalTime: string,
  clock?: TransportClock,
): number {
  const departureMinutes = timeInMinutes(departureTime);
  const arrivalMinutes = timeInMinutes(arrivalTime);
  if (departureMinutes === null || arrivalMinutes === null) return 0;
  if (clock) {
    const { date, timeZone, choice } = clock;
    const arrivalDate = arrivalMinutes < departureMinutes ? addDateDays(date, 1) : date;
    const departure = localTimeAt(date, departureTime, timeZone, choice ?? "reject");
    const arrival = localTimeAt(arrivalDate, arrivalTime, timeZone, choice ?? "reject");
    if (departure instanceof LocalTimeError) throw departure;
    if (arrival instanceof LocalTimeError) throw arrival;
    return (arrival.epochMilliseconds - departure.epochMilliseconds) / 60_000;
  }
  return (arrivalMinutes - departureMinutes + 24 * 60) % (24 * 60);
}

function timeInMinutes(value: string | null): number | null {
  if (!value) return null;
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function reorder<T>(items: readonly T[], source: number, destination: number): T[] {
  if (source === destination) return [...items];
  if (source < 0 || source >= items.length || destination < 0 || destination >= items.length) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(source, 1);
  if (moved === undefined) return next;
  next.splice(destination, 0, moved);
  return next;
}

export class LocalTimeError extends RangeError {
  constructor(
    readonly date: string,
    readonly time: string,
    readonly timeZone: string,
    readonly offsets: [string, string] | null,
  ) {
    super(
      offsets
        ? "Choose earlier or later for this ambiguous local time"
        : "Local time is in a daylight-saving gap",
    );
  }
}

function localTimeAt(
  date: string,
  time: string,
  timeZone: string,
  choice: TimeChoice | "reject" = "reject",
): ZonedDateTime.Record | LocalTimeError {
  const value = `${date}T${time}[${timeZone}]`;
  try {
    return ZonedDateTime.fromString(value, getBasic, { disambiguation: "reject" });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  const earlier = ZonedDateTime.fromString(value, getBasic, { disambiguation: "earlier" });
  // Temporal shifts a missing time to the other side of the gap, even with an explicit choice.
  if (
    earlier.hour !== Number(time.slice(0, 2)) ||
    earlier.minute !== Number(time.slice(3)) ||
    PlainDate.toString(ZonedDateTime.toPlainDate(earlier)) !== date
  ) {
    return new LocalTimeError(date, time, timeZone, null);
  }
  if (choice === "earlier") return earlier;
  const later = ZonedDateTime.fromString(value, getBasic, { disambiguation: "later" });
  if (choice === "later") return later;
  return new LocalTimeError(date, time, timeZone, [
    ZonedDateTime.offset(earlier),
    ZonedDateTime.offset(later),
  ]);
}

export function resolveLocalTime(
  date: string,
  time: string,
  timeZone: string,
  disambiguation: "reject" | TimeChoice = "reject",
): string {
  const zoned = localTimeAt(date, time, timeZone, disambiguation);
  if (zoned instanceof LocalTimeError) throw zoned;
  return Instant.toString(ZonedDateTime.toInstant(zoned));
}

/** A choice applies to the whole item. A missing time always takes priority over a repeated one. */
export function itemTimeIssue(
  item: Pick<TripItem, "dayId" | "startTime" | "lodging">,
  zone: string,
): LocalTimeError | null {
  let overlap: LocalTimeError | null = null;
  if (item.dayId && item.startTime) {
    const result = localTimeAt(item.dayId, item.startTime, zone);
    if (result instanceof LocalTimeError) {
      if (!result.offsets) return result;
      overlap = result;
    }
  }
  if (item.lodging) {
    for (const [date, time] of Object.entries(item.lodging.leaveTimes)) {
      const result = localTimeAt(date, time, zone);
      if (result instanceof LocalTimeError) {
        if (!result.offsets) return result;
        overlap ??= result;
      }
    }
  }
  return overlap;
}

export function validateItemTimes(item: TripItem, zone: string): void {
  const issue = itemTimeIssue(item, zone);
  if (issue && (!issue.offsets || !item.timeChoice)) throw issue;
}
