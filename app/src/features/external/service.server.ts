import { z } from "zod";
import { sql } from "../../db/client";
import { clientAddressHash } from "../../db/trip-creation";
import { withLiveTrip } from "../../sync/hocuspocus";
import { searchPlaces } from "../google/places.server";
import { LocalTimeError } from "../trip/model";
import {
  ExternalError,
  type ExternalMethod,
  externalMethods,
  externalResults,
  type GohanMethod,
  isGohanMethod,
  requiresTrip,
  tripIdSchema,
} from "./contract";
import { executeGohan, externalGohanError } from "./gohan-actions.server";
import { itineraryActions } from "./itinerary-actions.server";
import { ledgerActions } from "./ledger-actions.server";
import type { Input, LiveActions, LiveMethod } from "./live-actions.server";
import { invalidLocalTime } from "./state.server";
import { createTrip, tripActions } from "./trip-actions.server";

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
  if (method === "place.search" || method === "gohan.search" || method === "gohan.nearItem") {
    await rateBucket(`search:${clientHash}`, rateLimits.searchClient, 60);
    if (tripId) await rateBucket(`search:trip:${tripId}`, rateLimits.searchTrip, 60);
  }
}

export type ExternalContext = {
  tripId: string | null;
  clientAddress: string;
  baseUrl: string;
  credentialId: string | null;
};

const liveActions: LiveActions = { ...tripActions, ...itineraryActions, ...ledgerActions };

function runLiveMethod<M extends LiveMethod>(method: M, input: Input<M>, tripId: string) {
  return withLiveTrip(tripId, async (connection) => {
    const live = connection.document;
    if (!live) throw new ExternalError("NOT_FOUND", "Trip not found");
    return liveActions[method](input, { connection, live, tripId });
  });
}

type ValidatedRequest = {
  [M in ExternalMethod]: { method: M; input: Input<M> };
}[ExternalMethod];

export type GohanRequest = Extract<ValidatedRequest, { method: GohanMethod }>;

function isGohanRequest(request: ValidatedRequest): request is GohanRequest {
  return isGohanMethod(request.method);
}

async function dispatch(request: ValidatedRequest, context: ExternalContext) {
  const { credentialId, tripId, clientAddress } = context;
  if (isGohanRequest(request)) {
    if (!credentialId) throw new ExternalError("FORBIDDEN", "Gohan requires an API key or OAuth");
    await rateLimit(request.method, requiresTrip(request.method) ? tripId : null, clientAddress);
    return executeGohan(request, credentialId, context);
  }
  const { method, input } = request;
  await rateLimit(method, tripId, clientAddress);
  if (method === "place.search") return searchPlaces(input.query, input.language);
  if (method === "trip.create") return createTrip(input, context);
  if (!context.tripId) throw new ExternalError("FORBIDDEN", "A trip bearer ID is required");
  return runLiveMethod(method, input, context.tripId);
}

export async function executeExternalMethod(
  method: ExternalMethod,
  params: unknown,
  context: ExternalContext,
): Promise<unknown> {
  const schema = externalMethods[method];
  if (!schema) throw new ExternalError("INVALID_PARAMS", "Unknown method");
  const validated = schema.safeParse(params === undefined ? {} : params);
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
  if (!context.tripId && requiresTrip(method)) {
    throw new ExternalError("FORBIDDEN", "A trip bearer ID is required");
  }
  try {
    // The same method selected the schema above. Keep that relationship in the dispatcher.
    const result = await dispatch({ method, input: validated.data } as ValidatedRequest, context);
    return externalResults[method].parse(result);
  } catch (error) {
    if (error instanceof ExternalError) throw error;
    if (error instanceof Error && error.message === "Trip not found")
      throw new ExternalError("NOT_FOUND", "Trip not found");
    if (isGohanMethod(method)) throw externalGohanError(error);
    if (error instanceof LocalTimeError) throw invalidLocalTime(error);
    if (error instanceof z.ZodError || error instanceof RangeError) {
      throw new ExternalError("INVALID_PARAMS", error.message);
    }
    if (error instanceof Error) {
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
