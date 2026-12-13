import { createHash, randomBytes, randomUUID } from "node:crypto";
import type postgres from "postgres";
import { encodeTripDocument } from "../features/collaboration/document";
import { createInitialSnapshot, type NewTripInput } from "../features/trip/model";

export function clientAddressHash(address: string): string {
  return createHash("sha256")
    .update(`${process.env.RATE_LIMIT_SALT ?? "pacenotes-local"}:${address}`)
    .digest("hex");
}

/** Check the shared quota before any provider call. Count only committed trips. */
export async function insertTrip(
  tx: postgres.TransactionSql,
  clientAddress: string,
  prepare: () => NewTripInput | Promise<NewTripInput>,
): Promise<string | null> {
  const clientHash = clientAddressHash(clientAddress);
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`create:${clientHash}`}, 0))`;
  const [recent] = await tx`
    SELECT count(*)::integer AS value FROM creation_events
    WHERE client_hash = ${clientHash} AND created_at >= statement_timestamp() - interval '1 hour'
  `;
  if (recent?.value >= 10) return null;

  const id = randomBytes(18).toString("base64url");
  const snapshot = createInitialSnapshot(id, await prepare());
  const data = encodeTripDocument(snapshot);
  await tx`INSERT INTO trips (id, title, start_date, end_date, destination_place_id, time_zone)
    VALUES (${id}, ${snapshot.title}, ${snapshot.startDate}, ${snapshot.endDate}, ${snapshot.destination.placeId}, ${snapshot.timeZone})`;
  await tx`INSERT INTO documents (name, data) VALUES (${id}, ${data})`;
  await tx`INSERT INTO creation_events (id, client_hash, created_at)
    VALUES (${randomUUID()}, ${clientHash}, statement_timestamp())`;
  return id;
}
