import { z } from "zod";
import {
  currencySchema,
  expenseCategories,
  expenseSchema,
  financialIdSchema,
  friendSchema,
  settlementSchema,
  splitSchema,
} from "../expense/model";
import {
  alternativeChangeSchema,
  optionSelectionSchema,
  tripChoiceSchema,
  tripOptionSchema,
} from "../trip/alternatives";
import {
  distanceUnitSchema,
  placeReferenceSchema,
  transportModes,
  travelModeSchema,
  tripLanguageSchema,
} from "../trip/model";

export const externalVersion = 1;
export const tripIdSchema = z.string().regex(/^[A-Za-z0-9_-]{20,32}$/);
const recordId = z.string().min(1).max(128);
const expected = z.string().regex(/^[a-f0-9]{64}$/);
const createKey = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);
const date = z.iso.date();
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const calendarHour = z.number().int().min(0).max(23);
const page = {
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().max(512).optional(),
};

export const expenseInputSchema = z.object({
  id: financialIdSchema,
  description: z.string().trim().max(500),
  category: z.enum(expenseCategories),
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  currency: currencySchema,
  payerId: financialIdSchema,
  split: splitSchema,
  itemId: recordId.nullable(),
  date: date.nullable(),
  followsItemDate: z.boolean(),
});

export const paymentInputSchema = z.object({
  id: financialIdSchema,
  fromId: financialIdSchema,
  toId: financialIdSchema,
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  currency: currencySchema,
  note: z.string().max(1_000),
  paidAt: z.string().datetime({ offset: true }),
});

const readSelector = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("snapshot") }),
  z.strictObject({ kind: z.literal("alternatives") }),
  z.strictObject({
    kind: z.literal("items"),
    dayId: date.nullable().optional(),
    type: z.enum(["place", "note", "reservation", "lodging", "transport"]).optional(),
    ...page,
  }),
  z.strictObject({ kind: z.literal("item"), id: recordId }),
  z.strictObject({ kind: z.literal("tripmates"), ...page }),
  z.strictObject({ kind: z.literal("tripmate"), id: financialIdSchema }),
  z.strictObject({ kind: z.literal("expenses"), date: date.nullable().optional(), ...page }),
  z.strictObject({ kind: z.literal("expense"), id: financialIdSchema }),
  z.strictObject({ kind: z.literal("payments"), ...page }),
  z.strictObject({ kind: z.literal("payment"), id: financialIdSchema }),
  z.strictObject({ kind: z.literal("finance") }),
]);

const tripPatch = z.object({
  title: z.string().trim().max(200).optional(),
  destination: placeReferenceSchema.optional(),
  timeZone: z.string().min(1).max(100).optional(),
  tripLanguage: tripLanguageSchema.nullable().optional(),
  distanceUnit: distanceUnitSchema.optional(),
  defaultTravelMode: travelModeSchema.optional(),
  calendarStartHour: calendarHour.optional(),
});

const itemInput = z.object({
  id: z.string().min(1).max(64),
  type: z.enum(["place", "note", "reservation", "lodging", "transport"]),
  title: z.string().trim().max(300),
  details: z.string().max(10_000),
  dayId: date.nullable(),
  startTime: clock.nullable(),
  durationMinutes: z.number().int().min(0).max(10_080),
  place: placeReferenceSchema.nullable(),
  reservation: z
    .object({ provider: z.string().max(200), confirmation: z.string().max(200) })
    .nullable(),
  lodging: z
    .object({ startDate: date, endDate: date, leaveTimes: z.record(date, clock) })
    .nullable(),
  transport: z
    .object({
      from: placeReferenceSchema.nullable(),
      to: placeReferenceSchema.nullable(),
      mode: z.enum(transportModes),
      customMode: z.string().trim().max(80),
    })
    .nullable(),
  travelMode: travelModeSchema,
});

const itemPatch = z.object({
  title: z.string().trim().max(300).optional(),
  details: z.string().max(10_000).optional(),
  startTime: clock.nullable().optional(),
  durationMinutes: z.number().int().min(0).max(10_080).optional(),
  place: placeReferenceSchema.nullable().optional(),
  reservation: z
    .object({ provider: z.string().max(200), confirmation: z.string().max(200) })
    .nullable()
    .optional(),
  lodging: z
    .object({ startDate: date, endDate: date, leaveTimes: z.record(date, clock) })
    .nullable()
    .optional(),
  transport: z
    .object({
      from: placeReferenceSchema.nullable(),
      to: placeReferenceSchema.nullable(),
      mode: z.enum(transportModes),
      customMode: z.string().trim().max(80),
    })
    .nullable()
    .optional(),
  travelMode: travelModeSchema.optional(),
});

const timeChoice = z.enum(["earlier", "later"]);
const displayed = optionSelectionSchema
  .optional()
  .describe(
    "Choice ID to option ID, including parent choices for nested options. Defaults to the selected route. This does not change the trip selection.",
  );

export const externalMethods = {
  "trip.create": z.object({
    idempotencyKey: createKey,
    title: z.string().trim().max(200).optional(),
    startDate: date,
    endDate: date,
    destination: placeReferenceSchema,
    timeZone: z.string().min(1).max(100).optional(),
  }),
  "place.search": z.object({
    query: z.string().trim().min(1).max(200),
    language: tripLanguageSchema.optional(),
  }),
  "trip.read": z
    .strictObject({ select: readSelector, displayed })
    .describe(
      "Read a PaceNotes trip. snapshot, items and item show the selected or displayed route. Use alternatives for every choice, option, schedule and shared item, plus the version for alternatives.update.",
    ),
  "alternatives.update": z
    .strictObject({ expected, change: alternativeChangeSchema })
    .describe(
      "Change one choice or option using the latest alternatives version from trip.read. Supply new IDs for create and addOption. copyFromId copies linked schedules; assign links item details unless given a newId. select changes the trip route including ancestors. remove unlinks one placement; collapse keeps the selected route. Option notes are visible on public itineraries. Returns all alternatives.",
    ),
  "trip.update": z
    .object({ expected, patch: tripPatch })
    .describe(
      "Update trip settings. A time zone change preserves local clock times and validates every option, including inactive ones.",
    ),
  "trip.setDates": z
    .object({ expected, startDate: date, endDate: date })
    .describe(
      "Change the trip dates for all routes. Entries that lose their last scheduled day return to the inbox.",
    ),
  "trip.changeCurrency": z.object({ expected, currency: currencySchema }),
  "item.create": z
    .object({
      idempotencyKey: createKey,
      item: itemInput,
      timeChoice: timeChoice.optional(),
      displayed,
      optionId: tripOptionSchema.shape.id.optional(),
    })
    .describe(
      "Create an item for every route, or supply optionId and an item day to place it only in that option. Retry with the same idempotencyKey and arguments.",
    ),
  "item.update": z
    .object({
      id: recordId,
      expected,
      patch: itemPatch,
      timeChoice: timeChoice.optional(),
      displayed,
    })
    .describe(
      "Edit an item on the selected or displayed route. Title, details, place, reservation and transport are shared across linked options. Times, lodging dates, duration and travel mode are specific to the placement.",
    ),
  "item.move": z
    .object({
      id: recordId,
      expected,
      orderExpected: expected,
      dayId: date.nullable(),
      startTime: clock.nullable(),
      beforeId: recordId.nullable(),
      timeChoice: timeChoice.optional(),
      displayed,
    })
    .describe(
      "Move an item on the selected or displayed route using that route's item and order versions. Use alternatives.update with remove to unlink an item from just one option.",
    ),
  "item.reorder": z
    .object({ expected, order: z.array(recordId).max(500), displayed })
    .describe(
      "Reorder the selected or displayed route. Supply its order version and every visible item ID exactly once, including the inbox.",
    ),
  "item.remove": z
    .object({ id: recordId, expected, displayed })
    .describe(
      "Permanently delete this item from every route, keeping any linked expenses. To remove only one placement, use alternatives.update with remove instead.",
    ),
  "tripmate.create": z.object({
    idempotencyKey: createKey,
    id: financialIdSchema,
    name: z.string().trim().min(1).max(100),
    color: z.string().regex(/^#[\da-fA-F]{6}$/),
  }),
  "tripmate.update": z.object({
    id: financialIdSchema,
    expected,
    patch: z.object({
      name: z.string().trim().min(1).max(100).optional(),
      color: z
        .string()
        .regex(/^#[\da-fA-F]{6}$/)
        .optional(),
      archived: z.boolean().optional(),
    }),
  }),
  "tripmate.remove": z.object({ id: financialIdSchema, expected }),
  "expense.create": z
    .object({ idempotencyKey: createKey, expense: expenseInputSchema, displayed })
    .describe(
      "Record one expense for the whole trip. For an option item, followsItemDate copies the selected or displayed day once, then stops following.",
    ),
  "expense.update": z
    .object({ expected, expense: expenseInputSchema, displayed })
    .describe(
      "Edit a trip-wide expense. For an option item, followsItemDate copies the selected or displayed day once, then stops following.",
    ),
  "expense.remove": z.object({ id: financialIdSchema, expected }),
  "payment.create": z.object({
    idempotencyKey: createKey,
    payment: paymentInputSchema,
    acknowledgeOverpayment: z.boolean().optional(),
  }),
  "payment.update": z.object({
    expected,
    payment: paymentInputSchema,
    acknowledgeOverpayment: z.boolean().optional(),
  }),
  "payment.remove": z.object({ id: financialIdSchema, expected }),
} as const;

const version = z.string().regex(/^[a-f0-9]{64}$/);
const storedItem = itemInput.extend({ timeChoice: timeChoice.nullable().optional() });
const tripRecord = z.object({
  id: tripIdSchema,
  title: z.string(),
  startDate: date,
  endDate: date,
  timeZone: z.string(),
  destination: placeReferenceSchema,
  tripLanguage: tripLanguageSchema.nullable(),
  distanceUnit: distanceUnitSchema,
  defaultTravelMode: travelModeSchema,
  calendarStartHour: calendarHour,
  currency: currencySchema.nullable(),
});
const snapshot = tripRecord.extend({
  days: z.array(z.object({ id: date, date })),
  order: z.array(recordId),
  items: z.record(recordId, storedItem),
  friends: z.record(financialIdSchema, friendSchema),
  expenses: z.record(financialIdSchema, expenseSchema),
  settlements: z.record(financialIdSchema, settlementSchema),
});
const recordVersions = z.object({
  trip: version,
  order: version,
  items: z.record(recordId, version),
  tripmates: z.record(financialIdSchema, version),
  expenses: z.record(financialIdSchema, version),
  payments: z.record(financialIdSchema, version),
});
const paged = <T extends z.ZodType>(value: T) =>
  z.object({
    records: z.array(z.object({ record: value, version })),
    nextCursor: z.string().nullable(),
  });
const alternatives = z.object({
  kind: z.literal("alternatives"),
  choices: z.array(tripChoiceSchema),
  items: snapshot.shape.items,
  order: snapshot.shape.order,
  version,
});
const readResult = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("snapshot"), snapshot, versions: recordVersions }),
  alternatives,
  z.object({ kind: z.literal("items"), ...paged(storedItem).shape }),
  z.object({ kind: z.literal("item"), record: storedItem, version }),
  z.object({ kind: z.literal("tripmates"), ...paged(friendSchema).shape }),
  z.object({ kind: z.literal("tripmate"), record: friendSchema, version }),
  z.object({ kind: z.literal("expenses"), ...paged(expenseSchema).shape }),
  z.object({ kind: z.literal("expense"), record: expenseSchema, version }),
  z.object({ kind: z.literal("payments"), ...paged(settlementSchema).shape }),
  z.object({ kind: z.literal("payment"), record: settlementSchema, version }),
  z.object({
    kind: z.literal("finance"),
    currency: currencySchema,
    balances: z.record(financialIdSchema, z.number().int()),
    suggestions: z.array(
      z.object({
        fromId: financialIdSchema,
        toId: financialIdSchema,
        amountMinor: z.number().int().positive(),
      }),
    ),
  }),
]);
const itemResult = z.object({ record: storedItem, version, orderVersion: version.optional() });
const tripmateResult = z.object({ record: friendSchema, version });
const expenseResult = z.object({ record: expenseSchema, version });
const paymentResult = z.object({ record: settlementSchema, version });
const removed = z.object({ removed: z.literal(true) });

export const externalResults = {
  "trip.create": z.object({ id: tripIdSchema, url: z.string().url() }),
  "place.search": z.object({
    places: z.array(
      z.object({
        placeId: z.string(),
        displayName: z.string(),
        formattedAddress: z.string().nullable(),
      }),
    ),
  }),
  "trip.read": readResult,
  "alternatives.update": alternatives,
  "trip.update": z.object({ record: tripRecord, version }),
  "trip.setDates": z.object({ record: tripRecord, version }),
  "trip.changeCurrency": z.object({ record: tripRecord, version }),
  "item.create": itemResult,
  "item.update": itemResult,
  "item.move": itemResult,
  "item.reorder": z.object({ order: z.array(recordId), version }),
  "item.remove": removed.extend({ orderVersion: version }),
  "tripmate.create": tripmateResult,
  "tripmate.update": tripmateResult,
  "tripmate.remove": removed,
  "expense.create": expenseResult,
  "expense.update": expenseResult,
  "expense.remove": removed,
  "payment.create": paymentResult,
  "payment.update": paymentResult,
  "payment.remove": removed,
} as const satisfies Record<ExternalMethod, z.ZodType>;

export const tripChangeSchema = z.object({
  trip: z.boolean(),
  order: z.boolean(),
  alternatives: z.boolean().default(false),
  items: z.array(recordId),
  tripmates: z.array(financialIdSchema),
  expenses: z.array(financialIdSchema),
  payments: z.array(financialIdSchema),
});

export type ExternalMethod = keyof typeof externalMethods;
export type ExternalParams<M extends ExternalMethod> = z.input<(typeof externalMethods)[M]>;

export type TripChange = z.output<typeof tripChangeSchema>;

export class ExternalError extends Error {
  constructor(
    readonly code:
      | "INVALID_PARAMS"
      | "NOT_FOUND"
      | "CONFLICT"
      | "RATE_LIMIT"
      | "PROVIDER_UNAVAILABLE"
      | "FORBIDDEN",
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "ExternalError";
  }
}
