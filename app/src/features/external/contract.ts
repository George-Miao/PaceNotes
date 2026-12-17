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
  detailSchema,
  filterSchema,
  googleId,
  listingSchema,
  restaurantId,
  restaurantSchema,
} from "../gohan/model";
import {
  alternativeChangeSchema,
  optionSelectionSchema,
  tripChoiceSchema,
  tripOptionSchema,
} from "../trip/alternatives";
import {
  distanceUnitSchema,
  gohanUrlSchema,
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
  .regex(/^[A-Za-z0-9_-]+$/)
  .describe(
    "Use a fresh random UUID v4 per creation. Keep it private. Retry with the same key and input for up to 24 hours.",
  );
const date = z.iso.date();
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const calendarHour = z.number().int().min(0).max(23);
const amountMinor = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER)
  .describe(
    "Integer in the original currency's smallest unit, e.g. 1250 for USD 12.50 or JPY 1250.",
  );
const page = {
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().max(512).optional(),
};

export const expenseInputSchema = z.object({
  id: financialIdSchema,
  description: z.string().trim().max(500),
  category: z.enum(expenseCategories),
  amountMinor,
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
  amountMinor,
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

const gohanUrl = gohanUrlSchema
  .nullable()
  .exactOptional()
  .describe(
    "Shared restaurant link (https://host/p/id). Store only the URL, not private Gohan details. Set null to unlink.",
  );

const itemTitle = z
  .string()
  .trim()
  .max(300)
  .describe(
    'With a linked place, "" shows the localized Google name. A custom title overrides it in every language.',
  );
const itemDay = date.nullable().describe("A trip date, or null for the planning inbox.");
const arrivalMode = travelModeSchema.describe(
  "How to get here from the previous stop, not how to leave.",
);
const itemInput = z.object({
  id: z.string().min(1).max(64),
  type: z.enum(["place", "note", "reservation", "lodging", "transport"]),
  title: itemTitle,
  details: z.string().max(10_000),
  dayId: itemDay,
  startTime: clock.nullable(),
  durationMinutes: z.number().int().min(0).max(10_080),
  place: placeReferenceSchema.nullable(),
  gohanUrl,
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
  travelMode: arrivalMode,
});

const itemPatch = z.object({
  title: itemTitle
    .optional()
    .describe('Omit to keep the current title. Set to "" to restore automatic Google place names.'),
  details: z.string().max(10_000).optional(),
  startTime: clock.nullable().optional(),
  durationMinutes: z.number().int().min(0).max(10_080).optional(),
  place: placeReferenceSchema.nullable().optional(),
  gohanUrl,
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
  travelMode: arrivalMode.optional(),
});

const timeChoice = z
  .enum(["earlier", "later"])
  .describe("If a local time occurs twice, ask which offset the user intended before choosing.");
const displayed = optionSelectionSchema
  .optional()
  .describe(
    "Choice ID to option ID, including parent choices for nested options. Defaults to the selected route. This does not change the trip selection.",
  );

const radiusMeters = z.int().min(1).max(100_000).optional().describe("Defaults to 1,000 meters.");
const near = z.strictObject({
  lat: restaurantSchema.shape.lat,
  lng: restaurantSchema.shape.lng,
  radiusMeters,
});
const restaurantFilters = {
  ...filterSchema.shape,
  ...page,
};
const restaurantMatches = z.object({
  places: z.array(restaurantSchema.extend({ distanceMeters: z.int().nonnegative().optional() })),
  nextCursor: z.string().nullable(),
});

export const externalMethods = {
  "trip.create": z
    .object({
      idempotencyKey: createKey,
      title: z.string().trim().max(200).optional(),
      startDate: date,
      endDate: date,
      destination: placeReferenceSchema,
      timeZone: z.string().min(1).max(100).optional(),
    })
    .describe(
      "Create a trip for 1 to 30 days inclusive. Use the destination's Google placeId. Omit timeZone to look it up or supply an IANA zone. Returns the trip ID and private link.",
    ),
  "place.search": z
    .object({
      query: z.string().trim().min(1).max(200),
      language: tripLanguageSchema.optional(),
    })
    .describe(
      "Find Google Place IDs for destinations, stops or transport endpoints. Include the city or region and request the user's language. Check the name and address to distinguish matches. Save only the placeId.",
    ),
  "gohan.search": z
    .strictObject({ ...restaurantFilters, placeId: googleId.optional(), near: near.optional() })
    .describe(
      "Search Gohan restaurants by text, Google placeId, genre or verdict. Use wanted:true for the user's wishlist or near to sort by distance. To link a match to an entry, set gohanUrl to its url and use its placeId if available.",
    ),
  "gohan.nearItem": z
    .strictObject({ itemId: recordId, displayed, ...restaurantFilters, radiusMeters })
    .describe(
      "Find restaurants near a trip entry with a Google place or Gohan link. Use wanted:true to limit results to the user's wishlist. Distances are straight-line meters, not walking distances.",
    ),
  "gohan.get": z
    .strictObject({ id: restaurantId })
    .describe(
      "Read a restaurant, its reviews and the user's wishlist status by Gohan ID, not Google placeId. Keep private reviews and photos out of the trip.",
    ),
  "gohan.add": listingSchema.describe(
    "Publish a restaurant on Gohan as the connected user, not on the itinerary. Supply its Google placeId, name and coordinates. An existing match returns created:false. If publication is uncertain, check gohan.search instead of retrying.",
  ),
  "gohan.setWanted": z
    .strictObject({ id: restaurantId, wanted: z.boolean() })
    .describe(
      "Set wanted to true or false to add or remove a restaurant from the user's personal Gohan wishlist. This does not edit the trip. If the result is uncertain, check gohan.get instead of retrying.",
    ),
  "trip.read": z
    .strictObject({ select: readSelector, displayed })
    .describe(
      "Choose select.kind: snapshot for the current route, trip settings and versions; items or item for specific entries; alternatives for all routes and their shared version; finance for balances and suggested repayments. List selectors return records and nextCursor.",
    ),
  "alternatives.update": z
    .strictObject({ expected, change: alternativeChangeSchema })
    .describe(
      "Change one route choice using the latest alternatives version. Supply fresh IDs for create and addOption. copyFromId copies a schedule with linked entries; assign links details unless given a newId. select commits the option and its parents for everyone. remove unlinks one placement; collapse keeps the selected route. Returns all alternatives and their new version.",
    ),
  "trip.update": z
    .object({ expected, patch: tripPatch })
    .describe(
      "Patch trip settings using versions.trip. Set tripLanguage to null to follow each viewer's language. A new destination infers its time zone unless supplied. Zone changes preserve local times and validate all routes.",
    ),
  "trip.setDates": z
    .object({ expected, startDate: date, endDate: date })
    .describe(
      "Set the inclusive date range for all routes using versions.trip. Entries keep their calendar dates, not their day numbers. Those losing their last scheduled day return to the inbox.",
    ),
  "trip.changeCurrency": z
    .object({ expected, currency: currencySchema })
    .describe(
      "Set the currency for trip balances using versions.trip. Recalculates conversions for expenses and payments without changing the original amounts or currencies.",
    ),
  "item.create": z
    .object({
      idempotencyKey: createKey,
      item: itemInput,
      timeChoice: timeChoice.optional(),
      displayed,
      optionId: tripOptionSchema.shape.id.optional(),
    })
    .describe(
      'Add an entry to all routes, or supply optionId and a day for just that option. For a Google place, send title: "" for automatic localized names unless a custom name is needed, e.g. Google lacks the requested translation. Reservations need a day and time; notes are untimed.',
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
      'Patch an entry on the current route. Keep Google place titles blank for automatic localization unless a custom name is needed, e.g. a missing translation. Omit title to preserve it; "" restores automatic naming. Linked options share title, details, place, gohanUrl, reservation and transport but not schedules or travel modes. Changing placeId clears gohanUrl unless replaced.',
    ),
  "item.move": z
    .object({
      id: recordId,
      expected,
      orderExpected: expected,
      dayId: itemDay,
      startTime: clock.nullable(),
      beforeId: recordId
        .nullable()
        .describe("Insert before this entry, or null to append to the route order."),
      timeChoice: timeChoice.optional(),
      displayed,
    })
    .describe(
      "Move an entry to a date, position or the inbox. Use the same route's versions.items[id] for expected and versions.order for orderExpected. To unlink one option, use alternatives.update with remove.",
    ),
  "item.reorder": z
    .object({ expected, order: z.array(recordId).max(500), displayed })
    .describe(
      "Change route order without changing dates or times. Supply versions.order and every ID from that route's snapshot.order exactly once, including inbox entries.",
    ),
  "item.remove": z
    .object({ id: recordId, expected, displayed })
    .describe(
      "Delete an entry from every route, keeping linked expenses. Use item.move to unschedule it or alternatives.update with remove to unlink just one placement.",
    ),
  "tripmate.create": z
    .object({
      idempotencyKey: createKey,
      id: financialIdSchema,
      name: z.string().trim().min(1).max(100),
      color: z.string().regex(/^#[\da-fA-F]{6}$/),
    })
    .describe(
      "Add a participant for splitting expenses and recording repayments. Use a new UUID and a #RRGGBB color. This does not invite anyone or grant trip access.",
    ),
  "tripmate.update": z
    .object({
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
    })
    .describe(
      "Rename a tripmate, change their color, or set archived to true or false to retire or restore them without losing financial history.",
    ),
  "tripmate.remove": z
    .object({ id: financialIdSchema, expected })
    .describe(
      "Delete an unused tripmate. If an expense or payment references them, archive them with tripmate.update instead.",
    ),
  "expense.create": z
    .object({ idempotencyKey: createKey, expense: expenseInputSchema, displayed })
    .describe(
      "Record one trip-wide purchase with a payer and split. Use tripmate IDs and original-currency minor units for shares. For an entry in an option, followsItemDate copies the displayed date once, then stops following.",
    ),
  "expense.update": z
    .object({ expected, expense: expenseInputSchema, displayed })
    .describe(
      "Replace the full expense using its existing ID and version. Preserve unchanged fields. For an entry in an option, followsItemDate copies the displayed date once, then stops following.",
    ),
  "expense.remove": z
    .object({ id: financialIdSchema, expected })
    .describe(
      "Delete a purchase from the trip's shared expenses. Any linked itinerary entry stays in place.",
    ),
  "payment.create": z
    .object({
      idempotencyKey: createKey,
      payment: paymentInputSchema,
      acknowledgeOverpayment: z.boolean().optional(),
    })
    .describe(
      "Record a repayment already made from one tripmate (fromId) to another (toId). This does not transfer money. Only acknowledge an overpayment if the user confirms it.",
    ),
  "payment.update": z
    .object({
      expected,
      payment: paymentInputSchema,
      acknowledgeOverpayment: z.boolean().optional(),
    })
    .describe(
      "Correct a recorded repayment. Send the full payment with its existing ID and version. Only acknowledge an overpayment if the user confirms it.",
    ),
  "payment.remove": z
    .object({ id: financialIdSchema, expected })
    .describe(
      "Delete a recorded repayment from trip balances. This does not reverse any real transfer.",
    ),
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
  "gohan.search": restaurantMatches,
  "gohan.nearItem": restaurantMatches,
  "gohan.get": detailSchema,
  "gohan.add": z.object({ restaurant: detailSchema, created: z.boolean() }),
  "gohan.setWanted": detailSchema,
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
export type GohanMethod = Extract<ExternalMethod, `gohan.${string}`>;

export function isGohanMethod(method: ExternalMethod): method is GohanMethod {
  return method.startsWith("gohan.");
}

export function requiresTrip(method: ExternalMethod): boolean {
  if (isGohanMethod(method)) return method === "gohan.nearItem";
  return method !== "trip.create" && method !== "place.search";
}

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
