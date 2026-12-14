import { createHash } from "node:crypto";
import type * as Y from "yjs";
import { z } from "zod";
import { sql } from "../../db/client";
import { clientAddressHash, insertTrip } from "../../db/trip-creation";
import { type LiveConnection, withLiveTrip } from "../../sync/hocuspocus";
import {
  addTripItem,
  applyAlternativeChange,
  createTripmate,
  moveTripItem,
  normalizeExpenseAttachment,
  readTripDocument,
  removeExpense,
  removeSettlement,
  removeTripItem,
  removeTripmate,
  setTripField,
  setTripOrder,
  setTripSettings,
  updateTripItem,
  upsertExpense,
  upsertFriend,
  upsertSettlement,
} from "../collaboration/document";
import { conversionFor, paymentWithConversion } from "../expense/exchange.server";
import { type Expense, expenseSchema } from "../expense/model";
import {
  balances,
  dateOfPayment,
  hasStaleConversions,
  suggestSettlements,
  validatePayment,
} from "../expense/money";
import { prepareCurrencyChange } from "../expense/rebase.server";
import { destinationTimeZone, searchPlaces, validTimeZone } from "../google/places.server";
import { type OptionSelection, optionOwners } from "../trip/alternatives";
import {
  calendarStartHourSchema,
  LocalTimeError,
  type TripItem,
  type TripSnapshot,
  tripItemSchema,
} from "../trip/model";
import {
  ExternalError,
  type ExternalMethod,
  externalMethods,
  externalResults,
  tripIdSchema,
} from "./contract";
import { idempotentRecord } from "./idempotency.server";
import {
  assertItem,
  assertItemSchedule,
  assertItemTimes,
  assertNew,
  assertOrder,
  assertVersion,
  canonical,
  currentItem,
  displayedOptions,
  type Itinerary,
  invalidLocalTime,
  itemVersion,
  itinerary,
  orderVersion,
  paginate,
  tripRecord,
  version,
  versions,
} from "./state.server";

type Input<M extends ExternalMethod> = z.output<(typeof externalMethods)[M]>;

function requestsPerMinute(name: string, fallback: number): number {
  const configured = process.env[name];
  if (configured === undefined) return fallback;
  const value = Number(configured);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

const rateLimits = {
  client: requestsPerMinute("PACENOTES_EXTERNAL_CLIENT_RPM", 120),
  trip: requestsPerMinute("PACENOTES_EXTERNAL_TRIP_RPM", 240),
  searchClient: requestsPerMinute("PACENOTES_EXTERNAL_SEARCH_CLIENT_RPM", 30),
  searchTrip: requestsPerMinute("PACENOTES_EXTERNAL_SEARCH_TRIP_RPM", 60),
};

async function rateBucket(scope: string, max: number, intervalSeconds: number): Promise<void> {
  const bucket = new Date(
    Math.floor(Date.now() / (intervalSeconds * 1_000)) * intervalSeconds * 1_000,
  ).toISOString();
  const rows = await sql`
    INSERT INTO external_rate_buckets (scope, bucket, count) VALUES (${scope}, ${bucket}, 1)
    ON CONFLICT (scope, bucket) DO UPDATE SET count = external_rate_buckets.count + 1
      WHERE external_rate_buckets.count < ${max}
    RETURNING count
  `;
  if (!rows.length) throw new ExternalError("RATE_LIMIT", "Request limit reached. Try again later");
  if (Math.random() < 0.002) {
    void sql`DELETE FROM external_rate_buckets WHERE bucket < now() - interval '2 hours'`.catch(
      () => {},
    );
  }
}

async function rateLimit(
  method: ExternalMethod,
  tripId: string | null,
  clientAddress: string,
): Promise<void> {
  const clientHash = clientAddressHash(clientAddress);
  await rateBucket(`ip:${clientHash}`, rateLimits.client, 60);
  if (tripId) await rateBucket(`trip:${tripId}`, rateLimits.trip, 60);
  if (method === "place.search") {
    await rateBucket(`search:${clientHash}`, rateLimits.searchClient, 60);
    if (tripId) await rateBucket(`search:trip:${tripId}`, rateLimits.searchTrip, 60);
  }
}

async function createTrip(input: Input<"trip.create">, context: ExternalContext) {
  const { credentialId, clientAddress } = context;
  const rawKey = input.idempotencyKey;
  const scope = credentialId ? `credential:${credentialId}` : "anonymous";
  const key = credentialId ? rawKey : createHash("sha256").update(rawKey).digest("hex");
  // Do not give an old IP-bound key a wider scope on upgrade.
  const legacyScope = credentialId ? null : `ip:${clientAddressHash(clientAddress)}`;
  const requestHash = version(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`${scope}:trip.create:${key}`}, 0))`;
    const [existing] = await tx`
      SELECT r.request_hash, r.response, t.state
      FROM external_idempotency r JOIN trips t ON t.id = r.trip_id
      WHERE r.method = 'trip.create' AND r.expires_at > statement_timestamp()
        AND ((r.scope = ${scope} AND r.key = ${key}) OR
             (r.scope = ${legacyScope} AND r.key = ${rawKey}))
      ORDER BY r.scope = ${scope} DESC LIMIT 1 FOR SHARE OF t
    `;
    if (existing) {
      if (existing.state !== "active") throw new ExternalError("NOT_FOUND", "Trip not found");
      if (existing.request_hash !== requestHash) {
        throw new ExternalError("CONFLICT", "The idempotency key was used with different input", {
          current: null,
          version: null,
        });
      }
      return externalResults["trip.create"].parse(existing.response);
    }
    // A new anonymous key is a recovery secret. Reject short and repetitive values.
    if (
      !credentialId &&
      (rawKey.length < 32 || new Set(rawKey).size < 8 || /^(.{1,16})\1+$/.test(rawKey))
    ) {
      throw new ExternalError(
        "INVALID_PARAMS",
        "Use a random UUID v4 or at least 32 random characters for idempotencyKey",
      );
    }
    const id = await insertTrip(tx, clientAddress, async () => {
      if (input.timeZone) validTripZone(input.timeZone);
      const timeZone = input.timeZone ?? (await destinationTimeZone(input.destination.placeId));
      return { ...input, title: input.title ?? "", timeZone };
    });
    if (!id) throw new ExternalError("RATE_LIMIT", "Trip creation limit reached. Try again later");
    const response = { id, url: new URL(`/trips/${id}`, context.baseUrl).toString() };
    await tx`
      INSERT INTO external_idempotency (scope, method, key, trip_id, request_hash, response, expires_at)
      VALUES (${scope}, 'trip.create', ${key}, ${id}, ${requestHash}, ${JSON.stringify(response)}::text::jsonb,
              statement_timestamp() + interval '24 hours')
      ON CONFLICT (scope, method, key) DO UPDATE SET
        trip_id = excluded.trip_id, request_hash = excluded.request_hash,
        response = excluded.response, expires_at = excluded.expires_at
    `;
    return response;
  });
}

async function apply<T>(
  connection: LiveConnection,
  action: (doc: Y.Doc, snapshot: TripSnapshot) => T,
): Promise<T> {
  let result!: T;
  await connection.transact((doc) => {
    result = action(doc, readTripDocument(doc));
  });
  return result;
}

function recordResult(snapshot: TripSnapshot) {
  const record = tripRecord(snapshot);
  return { record, version: version(record) };
}

function alternativesRecord({ choices = [], items, order }: TripSnapshot) {
  return { choices, items, order };
}

function alternativesResult(snapshot: TripSnapshot) {
  const record = alternativesRecord(snapshot);
  return { kind: "alternatives", ...record, version: version(record) };
}

function itemResult(route: Itinerary, id: string, includeOrder = false) {
  const { current, version } = currentItem(route, id);
  if (!current) throw new ExternalError("NOT_FOUND", "Item not found");
  return {
    record: current,
    version,
    ...(includeOrder ? { orderVersion: orderVersion(route.snapshot.order, route.owners) } : {}),
  };
}

function financeRecord<T>(record: T | undefined): { record: T; version: string } {
  if (!record) throw new ExternalError("NOT_FOUND", "Record not found");
  return { record, version: version(record) };
}

function requireCurrency(snapshot: TripSnapshot): string {
  if (!snapshot.currency) throw new ExternalError("INVALID_PARAMS", "Choose a trip currency first");
  return snapshot.currency;
}

function validTripZone(zone: string): void {
  if (!validTimeZone(zone))
    throw new ExternalError("INVALID_PARAMS", "Time zone must be an IANA time zone");
}

function ledgerConflict(snapshot: TripSnapshot): never {
  const current = tripRecord(snapshot);
  throw new ExternalError("CONFLICT", "Financial records changed while converting currency", {
    current,
    version: version(current),
  });
}

// An API-only trip has no browser present to refresh an expense after an item move.
async function currentLedger(connection: LiveConnection, live: Y.Doc): Promise<TripSnapshot> {
  const snapshot = readTripDocument(live);
  if (!hasStaleConversions(snapshot)) return snapshot;
  const refresh = await prepareCurrencyChange(snapshot, requireCurrency(snapshot));
  return apply(connection, (doc, saved) => {
    if (!refresh(doc, saved)) ledgerConflict(saved);
    return readTripDocument(doc);
  });
}

function normalizedExpense(
  snapshot: TripSnapshot,
  input: Input<"expense.create">["expense"],
  displayed?: OptionSelection,
): Omit<Expense, "conversion"> {
  if (input.itemId && !Object.hasOwn(snapshot.items, input.itemId))
    throw new ExternalError("INVALID_PARAMS", "Attached item no longer exists");
  if (input.followsItemDate && !input.itemId)
    throw new ExternalError("INVALID_PARAMS", "A dated attachment needs an item");
  return normalizeExpenseAttachment(snapshot, input, displayedOptions(snapshot, displayed));
}

async function expenseWithConversion(
  snapshot: TripSnapshot,
  input: Input<"expense.create">["expense"],
  displayed?: OptionSelection,
): Promise<Expense> {
  const base = normalizedExpense(snapshot, input, displayed);
  const currency = requireCurrency(snapshot);
  const previous = snapshot.expenses[base.id];
  const conversion =
    previous &&
    !previous.conversion.stale &&
    previous.amountMinor === base.amountMinor &&
    previous.currency === base.currency &&
    previous.date === base.date
      ? previous.conversion
      : await conversionFor(base.amountMinor, base.currency, currency, base.date);
  return expenseSchema.parse({ ...base, conversion });
}

function verifyExpenseQuote(
  snapshot: TripSnapshot,
  input: Input<"expense.create">["expense"],
  quoted: Expense,
  base: TripSnapshot,
  displayed?: OptionSelection,
): void {
  const attachment = normalizedExpense(snapshot, input, displayed);
  if (
    snapshot.currency !== base.currency ||
    attachment.date !== quoted.date ||
    attachment.followsItemDate !== quoted.followsItemDate
  ) {
    throw new ExternalError("CONFLICT", "Trip currency or attached item date changed", {
      current: snapshot.expenses[input.id] ?? null,
      version: snapshot.expenses[input.id] ? version(snapshot.expenses[input.id]) : null,
    });
  }
}

function verifyPaymentQuote(
  snapshot: TripSnapshot,
  base: TripSnapshot,
  input: Input<"payment.create">["payment"],
): void {
  if (
    snapshot.currency !== base.currency ||
    dateOfPayment(input.paidAt, snapshot.timeZone) !== dateOfPayment(input.paidAt, base.timeZone)
  ) {
    throw new ExternalError("CONFLICT", "Trip currency or time zone changed", {
      current: snapshot.settlements[input.id] ?? null,
      version: snapshot.settlements[input.id] ? version(snapshot.settlements[input.id]) : null,
    });
  }
}

function readSelection(snapshot: TripSnapshot, { select, displayed }: Input<"trip.read">): unknown {
  switch (select.kind) {
    case "alternatives":
      return alternativesResult(snapshot);
    case "snapshot": {
      const route = itinerary(snapshot, displayed);
      return {
        kind: "snapshot",
        snapshot: route.snapshot,
        versions: versions(route.snapshot, route.owners),
      };
    }
    case "items": {
      const route = itinerary(snapshot, displayed);
      const items = route.snapshot.order
        .map((id) => route.snapshot.items[id])
        .filter((item): item is TripItem => !!item)
        .filter((item) => select.dayId === undefined || item.dayId === select.dayId)
        .filter((item) => select.type === undefined || item.type === select.type);
      const scope =
        route.owners.size && (select.cursor || items.length > (select.limit ?? 100))
          ? `:${orderVersion(route.snapshot.order, route.owners)}`
          : "";
      return {
        kind: "items",
        ...paginate(
          items,
          `items:${select.dayId ?? (select.dayId === null ? "null" : "all")}:${select.type ?? "all"}${scope}`,
          select.limit,
          select.cursor,
          (item) => itemVersion(item, route.owners),
        ),
      };
    }
    case "item":
      return { kind: "item", ...itemResult(itinerary(snapshot, displayed), select.id) };
    case "tripmates":
      return {
        kind: "tripmates",
        ...paginate(
          Object.values(snapshot.friends).sort((a, b) => a.id.localeCompare(b.id)),
          "tripmates",
          select.limit,
          select.cursor,
        ),
      };
    case "tripmate":
      return { kind: "tripmate", ...financeRecord(snapshot.friends[select.id]) };
    case "expenses":
      return {
        kind: "expenses",
        ...paginate(
          Object.values(snapshot.expenses)
            .filter((expense) => select.date === undefined || expense.date === select.date)
            .sort((a, b) => a.id.localeCompare(b.id)),
          `expenses:${select.date ?? (select.date === null ? "null" : "all")}`,
          select.limit,
          select.cursor,
        ),
      };
    case "expense":
      return { kind: "expense", ...financeRecord(snapshot.expenses[select.id]) };
    case "payments":
      return {
        kind: "payments",
        ...paginate(
          Object.values(snapshot.settlements).sort((a, b) => a.id.localeCompare(b.id)),
          "payments",
          select.limit,
          select.cursor,
        ),
      };
    case "payment":
      return { kind: "payment", ...financeRecord(snapshot.settlements[select.id]) };
    case "finance":
      return {
        kind: "finance",
        currency: requireCurrency(snapshot),
        balances: balances(snapshot),
        suggestions: suggestSettlements(snapshot),
      };
  }
}

export type ExternalContext = {
  tripId: string | null;
  clientAddress: string;
  baseUrl: string;
  credentialId: string | null;
};

async function dispatch(
  method: ExternalMethod,
  input: unknown,
  context: ExternalContext,
): Promise<unknown> {
  if (method === "place.search") {
    const p = input as Input<"place.search">;
    return searchPlaces(p.query, p.language);
  }
  if (method === "trip.create") return createTrip(input as Input<"trip.create">, context);
  const tripId = context.tripId;
  if (!tripId) throw new ExternalError("FORBIDDEN", "A trip bearer ID is required");
  return withLiveTrip(tripId, async (connection) => {
    const live = connection.document;
    if (!live) throw new ExternalError("NOT_FOUND", "Trip not found");
    if (method === "trip.read") {
      const p = input as Input<"trip.read">;
      const snapshot =
        p.select.kind === "finance"
          ? await currentLedger(connection, live)
          : readTripDocument(live);
      return readSelection(snapshot, p);
    }

    if (method === "alternatives.update") {
      const p = input as Input<"alternatives.update">;
      return apply(connection, (doc, saved) => {
        assertVersion(alternativesRecord(saved), p.expected);
        applyAlternativeChange(doc, p.change);
        return alternativesResult(readTripDocument(doc));
      });
    }

    if (method === "trip.update") {
      const p = input as Input<"trip.update">;
      const before = readTripDocument(live);
      assertVersion(tripRecord(before), p.expected);
      const zone =
        p.patch.timeZone ??
        (p.patch.destination && p.patch.destination.placeId !== before.destination.placeId
          ? await destinationTimeZone(p.patch.destination.placeId)
          : before.timeZone);
      validTripZone(zone);
      return apply(connection, (doc, saved) => {
        assertVersion(tripRecord(saved), p.expected);
        setTripSettings(doc, {
          startDate: saved.startDate,
          endDate: saved.endDate,
          timeZone: zone,
          tripLanguage:
            p.patch.tripLanguage === undefined ? saved.tripLanguage : p.patch.tripLanguage,
          distanceUnit: p.patch.distanceUnit ?? saved.distanceUnit,
          defaultTravelMode: p.patch.defaultTravelMode ?? saved.defaultTravelMode,
          calendarStartHour: calendarStartHourSchema.parse(
            p.patch.calendarStartHour ?? saved.calendarStartHour,
          ),
        });
        if (p.patch.title !== undefined && p.patch.title !== saved.title) {
          setTripField(doc, "title", p.patch.title);
        }
        if (p.patch.destination && p.patch.destination.placeId !== saved.destination.placeId) {
          setTripField(doc, "destination", p.patch.destination);
        }
        return recordResult(readTripDocument(doc));
      });
    }

    if (method === "trip.setDates") {
      const p = input as Input<"trip.setDates">;
      return apply(connection, (doc, saved) => {
        assertVersion(tripRecord(saved), p.expected);
        setTripSettings(doc, {
          startDate: p.startDate,
          endDate: p.endDate,
          tripLanguage: saved.tripLanguage,
          distanceUnit: saved.distanceUnit,
          defaultTravelMode: saved.defaultTravelMode,
          calendarStartHour: saved.calendarStartHour,
        });
        return recordResult(readTripDocument(doc));
      });
    }

    if (method === "trip.changeCurrency") {
      const p = input as Input<"trip.changeCurrency">;
      const before = readTripDocument(live);
      assertVersion(tripRecord(before), p.expected);
      if (before.currency === p.currency) return recordResult(before);
      const change = await prepareCurrencyChange(before, p.currency);
      return apply(connection, (doc, saved) => {
        assertVersion(tripRecord(saved), p.expected);
        if (!change(doc, saved)) ledgerConflict(saved);
        return recordResult(readTripDocument(doc));
      });
    }

    if (method === "item.create") {
      const p = input as Input<"item.create">;
      return idempotentRecord(
        method,
        tripId,
        p.idempotencyKey,
        p,
        p.item.id,
        connection,
        async () => (doc, saved) => {
          if (saved.order.length >= 500)
            throw new ExternalError("INVALID_PARAMS", "The trip already has 500 items");
          const selection = displayedOptions(saved, p.displayed, p.optionId);
          const record = tripItemSchema.parse({ ...p.item, timeChoice: p.timeChoice ?? null });
          if (p.optionId && !record.dayId)
            throw new ExternalError("INVALID_PARAMS", "An option item needs a day");
          assertItemSchedule(record, saved);
          addTripItem(doc, record, undefined, selection, p.optionId);
          return itemResult(itinerary(readTripDocument(doc), selection), record.id, true);
        },
      );
    }
    if (method === "item.update") {
      const p = input as Input<"item.update">;
      return apply(connection, (doc, saved) => {
        const route = itinerary(saved, p.displayed);
        const current = assertItem(route, p.id, p.expected);
        const changedTime =
          (p.patch.startTime !== undefined && p.patch.startTime !== current.startTime) ||
          (p.patch.lodging !== undefined &&
            canonical(p.patch.lodging) !== canonical(current.lodging));
        const choice = p.timeChoice ?? (changedTime ? null : (current.timeChoice ?? null));
        const next = tripItemSchema.parse({ ...current, ...p.patch, timeChoice: choice });
        if (changedTime || p.timeChoice) assertItemTimes(next, saved.timeZone);
        updateTripItem(
          doc,
          p.id,
          { ...(p.patch as Partial<TripItem>), timeChoice: choice },
          route.selection,
        );
        return itemResult(itinerary(readTripDocument(doc), route.selection), p.id);
      });
    }
    if (method === "item.move") {
      const p = input as Input<"item.move">;
      return apply(connection, (doc, saved) => {
        const route = itinerary(saved, p.displayed);
        const current = assertItem(route, p.id, p.expected);
        assertOrder(route, p.orderExpected);
        const remaining = route.snapshot.order.filter((id) => id !== p.id);
        if (p.beforeId && !remaining.includes(p.beforeId)) {
          throw new ExternalError("INVALID_PARAMS", "Item position is not in the displayed order");
        }
        if (p.dayId === null && optionOwners(saved.choices ?? [], p.id).length > 1) {
          throw new ExternalError(
            "INVALID_PARAMS",
            "This item is linked to more than one option. Use alternatives.update with remove to unlink a placement",
          );
        }
        const changedTime = p.dayId !== current.dayId || p.startTime !== current.startTime;
        const choice = p.timeChoice ?? (changedTime ? null : (current.timeChoice ?? null));
        const next = tripItemSchema.parse({
          ...current,
          dayId: p.dayId,
          startTime: p.startTime,
          timeChoice: choice,
        });
        if (changedTime || p.timeChoice) assertItemSchedule(next, saved);
        remaining.splice(p.beforeId ? remaining.indexOf(p.beforeId) : remaining.length, 0, p.id);
        moveTripItem(
          doc,
          p.id,
          p.dayId,
          p.startTime,
          remaining,
          undefined,
          choice,
          route.selection,
        );
        return itemResult(itinerary(readTripDocument(doc), route.selection), p.id, true);
      });
    }
    if (method === "item.reorder") {
      const p = input as Input<"item.reorder">;
      return apply(connection, (doc, saved) => {
        const route = itinerary(saved, p.displayed);
        assertOrder(route, p.expected);
        const savedIds = new Set(route.snapshot.order);
        if (
          p.order.length !== savedIds.size ||
          new Set(p.order).size !== p.order.length ||
          p.order.some((id) => !savedIds.has(id))
        ) {
          throw new ExternalError(
            "INVALID_PARAMS",
            "Order must contain every displayed item exactly once",
          );
        }
        setTripOrder(doc, p.order, route.selection);
        const { snapshot, owners } = itinerary(readTripDocument(doc), route.selection);
        return { order: snapshot.order, version: orderVersion(snapshot.order, owners) };
      });
    }
    if (method === "item.remove") {
      const p = input as Input<"item.remove">;
      return apply(connection, (doc, saved) => {
        const route = itinerary(saved, p.displayed);
        assertItem(route, p.id, p.expected);
        removeTripItem(doc, p.id);
        const { snapshot, owners } = itinerary(readTripDocument(doc), route.selection);
        return { removed: true as const, orderVersion: orderVersion(snapshot.order, owners) };
      });
    }

    if (method === "tripmate.create") {
      const p = input as Input<"tripmate.create">;
      return idempotentRecord(
        method,
        tripId,
        p.idempotencyKey,
        p,
        p.id,
        connection,
        async () => (doc) => {
          createTripmate(doc, { id: p.id, name: p.name, color: p.color, archived: false });
          return financeRecord(readTripDocument(doc).friends[p.id]);
        },
      );
    }
    if (method === "tripmate.update") {
      const p = input as Input<"tripmate.update">;
      return apply(connection, (doc, saved) => {
        const current = saved.friends[p.id] ?? null;
        assertVersion(current, p.expected);
        upsertFriend(doc, {
          id: p.id,
          name: p.patch.name ?? current.name,
          color: p.patch.color ?? current.color,
          archived: p.patch.archived ?? current.archived,
        });
        return financeRecord(readTripDocument(doc).friends[p.id]);
      });
    }
    if (method === "tripmate.remove") {
      const p = input as Input<"tripmate.remove">;
      return apply(connection, (doc, saved) => {
        const current = saved.friends[p.id] ?? null;
        assertVersion(current, p.expected);
        const used =
          Object.values(saved.expenses).some(
            (expense) =>
              expense.payerId === p.id ||
              (expense.split.kind !== "payer" &&
                (expense.split.kind === "exact"
                  ? Object.hasOwn(expense.split.shares, p.id)
                  : expense.split.friendIds.includes(p.id))),
          ) ||
          Object.values(saved.settlements).some(
            (payment) => payment.fromId === p.id || payment.toId === p.id,
          );
        if (used)
          throw new ExternalError("CONFLICT", "Tripmate has financial records", {
            current,
            version: version(current),
          });
        removeTripmate(doc, p.id);
        return { removed: true as const };
      });
    }

    if (method === "expense.create") {
      const p = input as Input<"expense.create">;
      return idempotentRecord(
        method,
        tripId,
        p.idempotencyKey,
        p,
        p.expense.id,
        connection,
        async () => {
          const base = readTripDocument(live);
          assertNew(base.expenses[p.expense.id]);
          const quoted = await expenseWithConversion(base, p.expense, p.displayed);
          return (doc, saved) => {
            verifyExpenseQuote(saved, p.expense, quoted, base, p.displayed);
            upsertExpense(doc, quoted, undefined, p.displayed);
            return financeRecord(readTripDocument(doc).expenses[p.expense.id]);
          };
        },
      );
    }
    if (method === "expense.update") {
      const p = input as Input<"expense.update">;
      const base = readTripDocument(live);
      assertVersion(base.expenses[p.expense.id] ?? null, p.expected);
      const quoted = await expenseWithConversion(base, p.expense, p.displayed);
      return apply(connection, (doc, saved) => {
        assertVersion(saved.expenses[p.expense.id] ?? null, p.expected);
        verifyExpenseQuote(saved, p.expense, quoted, base, p.displayed);
        upsertExpense(doc, quoted, undefined, p.displayed);
        return financeRecord(readTripDocument(doc).expenses[p.expense.id]);
      });
    }
    if (method === "expense.remove") {
      const p = input as Input<"expense.remove">;
      return apply(connection, (doc, saved) => {
        assertVersion(saved.expenses[p.id] ?? null, p.expected);
        removeExpense(doc, p.id);
        return { removed: true as const };
      });
    }

    if (method === "payment.create") {
      const p = input as Input<"payment.create">;
      return idempotentRecord(
        method,
        tripId,
        p.idempotencyKey,
        p,
        p.payment.id,
        connection,
        async () => {
          const base = await currentLedger(connection, live);
          assertNew(base.settlements[p.payment.id]);
          const quoted = await paymentWithConversion(base, p.payment);
          return (doc, saved) => {
            verifyPaymentQuote(saved, base, p.payment);
            validatePayment(saved, quoted, p.acknowledgeOverpayment === true);
            upsertSettlement(doc, quoted);
            return financeRecord(readTripDocument(doc).settlements[p.payment.id]);
          };
        },
      );
    }
    if (method === "payment.update") {
      const p = input as Input<"payment.update">;
      const base = await currentLedger(connection, live);
      assertVersion(base.settlements[p.payment.id] ?? null, p.expected);
      const quoted = await paymentWithConversion(base, p.payment);
      return apply(connection, (doc, saved) => {
        assertVersion(saved.settlements[p.payment.id] ?? null, p.expected);
        verifyPaymentQuote(saved, base, p.payment);
        validatePayment(saved, quoted, p.acknowledgeOverpayment === true, p.payment.id);
        upsertSettlement(doc, quoted);
        return financeRecord(readTripDocument(doc).settlements[p.payment.id]);
      });
    }
    if (method === "payment.remove") {
      const p = input as Input<"payment.remove">;
      return apply(connection, (doc, saved) => {
        assertVersion(saved.settlements[p.id] ?? null, p.expected);
        removeSettlement(doc, p.id);
        return { removed: true as const };
      });
    }
    throw new ExternalError("INVALID_PARAMS", "Unknown method");
  });
}

export async function executeExternalMethod(
  method: ExternalMethod,
  params: unknown,
  context: ExternalContext,
): Promise<unknown> {
  const schema = externalMethods[method];
  if (!schema) throw new ExternalError("INVALID_PARAMS", "Unknown method");
  const validated = schema.safeParse(params);
  if (!validated.success) {
    throw new ExternalError("INVALID_PARAMS", "Invalid method parameters", {
      issues: validated.error.issues.slice(0, 8).map((issue) => ({
        path: issue.path.join(".").slice(0, 120),
        message: issue.message.slice(0, 160),
      })),
    });
  }
  if (context.tripId !== null && !tripIdSchema.safeParse(context.tripId).success) {
    throw new ExternalError("FORBIDDEN", "Invalid trip bearer ID");
  }
  if (!context.tripId && method !== "trip.create" && method !== "place.search") {
    throw new ExternalError("FORBIDDEN", "A trip bearer ID is required");
  }
  try {
    await rateLimit(method, context.tripId, context.clientAddress);
    const result = await dispatch(method, validated.data, context);
    return externalResults[method].parse(result);
  } catch (error) {
    if (error instanceof ExternalError) throw error;
    if (error instanceof LocalTimeError) throw invalidLocalTime(error);
    if (error instanceof z.ZodError || error instanceof RangeError) {
      throw new ExternalError("INVALID_PARAMS", error.message);
    }
    if (error instanceof Error) {
      if (error.message === "Trip not found")
        throw new ExternalError("NOT_FOUND", "Trip not found");
      if (/exchange rate|Frankfurter/i.test(error.message)) {
        throw new ExternalError("PROVIDER_UNAVAILABLE", "Exchange rates are unavailable");
      }
      if (
        /tripmate|reservation|attached item|currency|expense|payment|settlement|trip day|trip date|item/i.test(
          error.message,
        )
      ) {
        throw new ExternalError("INVALID_PARAMS", error.message);
      }
    }
    throw new ExternalError("PROVIDER_UNAVAILABLE", "External service is unavailable");
  }
}
