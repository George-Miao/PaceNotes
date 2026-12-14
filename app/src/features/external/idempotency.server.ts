import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { sql } from "../../db/client";
import { type LiveConnection, persistLiveTrip } from "../../sync/hocuspocus";
import {
  type CreationReceipt,
  readCreationReceipt,
  readTripDocument,
  saveCreationReceipt,
} from "../collaboration/document";
import type { TripSnapshot } from "../trip/model";
import { ExternalError, type ExternalParams, externalResults } from "./contract";
import { assertNew, currentItem, itinerary, version } from "./state.server";

type CreateMethod = "item.create" | "tripmate.create" | "expense.create" | "payment.create";
type LiveDocument = NonNullable<LiveConnection["document"]>;
const pending = z.object({
  state: z.literal("pending"),
  owner: z.uuid(),
  recordId: z.string(),
  leaseUntil: z.number().int(),
});

function record(snapshot: TripSnapshot, method: CreateMethod, id: string): unknown {
  if (method === "item.create") return snapshot.items[id];
  if (method === "tripmate.create") return snapshot.friends[id];
  if (method === "expense.create") return snapshot.expenses[id];
  return snapshot.settlements[id];
}

function conflict(): never {
  throw new ExternalError("CONFLICT", "The idempotency key was used with different input", {
    current: null,
    version: null,
  });
}

/** Commit a claim before changing the record. Complete it only after a durable store. */
export async function idempotentRecord<T>(
  method: CreateMethod,
  tripId: string,
  key: string,
  input: ExternalParams<CreateMethod>,
  id: string,
  connection: LiveConnection,
  prepare: () => Promise<(doc: LiveDocument, snapshot: TripSnapshot) => T>,
): Promise<T> {
  const scope = `trip:${tripId}`;
  const requestHash = version(input);
  const identity = `${scope}:${method}:${key}`;
  const marker = createHash("sha256").update(identity).digest("hex");
  const doc = connection.document;
  if (!doc) throw new ExternalError("NOT_FOUND", "Trip not found");
  const receipt = () => readCreationReceipt(doc, marker);
  let owner: string;
  for (;;) {
    const outcome = await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${identity}, 0))`;
      const [row] = await tx`
        SELECT request_hash, response FROM external_idempotency
        WHERE scope = ${scope} AND method = ${method} AND key = ${key} AND expires_at > now()
      `;
      if (row) {
        if (row.request_hash !== requestHash) conflict();
        const claim = pending.safeParse(row.response);
        if (!claim.success) {
          return {
            state: "done" as const,
            value: externalResults[method].parse(row.response) as T,
          };
        }
        if (claim.data.recordId !== id) conflict();
        // A live receipt also covers a failed store. Never promote it before flushing it.
        if (receipt()) return { state: "claimed" as const, owner: claim.data.owner };
        if (claim.data.leaseUntil > Date.now()) return { state: "busy" as const };
      }
      const next = {
        state: "pending",
        owner: randomUUID(),
        recordId: id,
        leaseUntil: Date.now() + 30_000,
      };
      const inserted = await tx`
        INSERT INTO external_idempotency (scope, method, key, trip_id, request_hash, response, expires_at)
        SELECT ${scope}, ${method}, ${key}, id, ${requestHash}, ${JSON.stringify(next)}::text::jsonb,
               now() + interval '24 hours'
        FROM trips WHERE id = ${tripId} AND state = 'active' FOR SHARE
        ON CONFLICT (scope, method, key) DO UPDATE SET
          request_hash = excluded.request_hash, response = excluded.response, expires_at = excluded.expires_at
      `;
      if (!inserted.count) throw new ExternalError("NOT_FOUND", "Trip not found");
      return { state: "claimed" as const, owner: next.owner };
    });
    if (outcome.state === "done") return outcome.value;
    if (outcome.state === "claimed") {
      owner = outcome.owner;
      break;
    }
    await delay(100);
  }

  function replay(saved: CreationReceipt): T {
    if (saved.hash !== requestHash || saved.recordId !== id) conflict();
    return externalResults[method].parse(saved.response) as T;
  }

  let attemptedMutation = false;
  try {
    const prior = receipt();
    let response: T;
    if (prior) {
      response = replay(prior);
    } else {
      const action = await prepare();
      let created!: T;
      await connection.transact((live) => {
        const saved = receipt();
        if (saved) {
          created = replay(saved);
          return;
        }
        const snapshot = readTripDocument(live);
        // Check all IDs, including other routes, but report the caller's own view on conflict.
        const existing = record(snapshot, method, id);
        if (existing !== undefined && "item" in input) {
          const route = itinerary(snapshot, input.displayed, input.optionId);
          throw new ExternalError("CONFLICT", "The item already exists", currentItem(route, id));
        }
        assertNew(existing);
        attemptedMutation = true;
        const result = action(live, snapshot);
        created = externalResults[method].parse(result) as T;
        saveCreationReceipt(live, marker, {
          hash: requestHash,
          recordId: id,
          response: created,
          expires: Date.now() + 86_400_000,
        });
      });
      response = created;
    }

    await persistLiveTrip(doc);
    // If this step fails, a retry can recover the response from the stored document.
    const json = JSON.stringify(response);
    const completed = await sql`
      UPDATE external_idempotency SET response = ${json}::text::jsonb
      WHERE scope = ${scope} AND method = ${method} AND key = ${key}
        AND request_hash = ${requestHash} AND (response->>'owner' = ${owner} OR response = ${json}::text::jsonb)
        AND EXISTS (SELECT 1 FROM trips WHERE id = ${tripId} AND state = 'active' FOR SHARE)
    `;
    if (!completed.count) throw new ExternalError("NOT_FOUND", "Trip not found");
    return response;
  } catch (error) {
    // A failed preflight can release its claim. Never erase a claim for an applied record.
    if (
      !receipt() &&
      (!attemptedMutation || record(readTripDocument(doc), method, id) === undefined)
    ) {
      await sql`
        DELETE FROM external_idempotency WHERE scope = ${scope} AND method = ${method} AND key = ${key}
          AND request_hash = ${requestHash} AND response->>'owner' = ${owner}
      `;
    }
    throw error;
  }
}
