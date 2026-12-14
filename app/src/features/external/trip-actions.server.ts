import { createHash } from "node:crypto";
import { sql } from "../../db/client";
import { clientAddressHash, insertTrip } from "../../db/trip-creation";
import { readTripDocument, setTripField, setTripSettings } from "../collaboration/document";
import { destinationTimeZone, validTimeZone } from "../google/places.server";
import { calendarStartHourSchema } from "../trip/model";
import { ExternalError, externalResults } from "./contract";
import { currentLedger } from "./ledger-actions.server";
import { apply, type Input, type LiveActions } from "./live-actions.server";
import { readSelection, recordResult } from "./results.server";
import type { ExternalContext } from "./service.server";
import { assertVersion, tripRecord, version } from "./state.server";

export async function createTrip(input: Input<"trip.create">, context: ExternalContext) {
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

function validTripZone(zone: string): void {
  if (!validTimeZone(zone))
    throw new ExternalError("INVALID_PARAMS", "Time zone must be an IANA time zone");
}

export const tripActions = {
  async "trip.read"(p, { connection, live }) {
    const snapshot =
      p.select.kind === "finance" ? await currentLedger(connection, live) : readTripDocument(live);
    return readSelection(snapshot, p);
  },

  async "trip.update"(p, { connection, live }) {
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
  },

  "trip.setDates"(p, { connection }) {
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
  },
} satisfies Partial<LiveActions>;
