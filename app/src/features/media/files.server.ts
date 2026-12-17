import { randomUUID } from "node:crypto";
import { z } from "zod";
import { sql } from "../../db/client";
import { fileId, fileName, itemKey, maxFileBytes } from "./model";
import { putObject, removeObject } from "./storage.server";

const file = z.object({
  id: fileId,
  item_id: itemKey,
  name: fileName.nullable(),
  bytes: z.int().min(0).max(maxFileBytes),
});

export async function lookupFile(tripId: string, id: string) {
  const [row] = await sql`
    SELECT f.id, f.item_id, f.name, f.bytes FROM entry_files f JOIN trips t ON t.id = f.trip_id
    WHERE f.trip_id = ${tripId} AND f.id = ${id} AND t.state = 'active'`;
  return row && file.parse(row);
}

// Reserve quota before writing the object. Interrupted uploads expire like detached entries.
export async function storeFile(
  tripId: string,
  itemId: string,
  name: string | null,
  data: Uint8Array,
) {
  const id = randomUUID();
  const reserved = await sql.begin(async (tx) => {
    const trip = await tx`SELECT 1 FROM trips WHERE id = ${tripId} AND state = 'active' FOR UPDATE`;
    if (!trip.count) throw new Error("Trip not found");
    const created = await tx`
      INSERT INTO entry_files (id, trip_id, item_id, name, bytes)
      SELECT ${id}, ${tripId}, ${itemId}, ${name}, ${data.byteLength}
      FROM entry_files WHERE trip_id = ${tripId}
      HAVING count(*) < 2000 AND coalesce(sum(bytes), 0) + ${data.byteLength} <= 524288000`;
    return created.count === 1;
  });
  if (!reserved) return null;
  try {
    // A concurrent hard deletion must not reap the object before the write finishes.
    await sql.begin(async (tx) => {
      const pending =
        await tx`SELECT 1 FROM entry_files WHERE id = ${id} AND trip_id = ${tripId} FOR UPDATE`;
      if (!pending.count) throw new Error("Trip not found");
      await putObject(id, data);
    });
  } catch (error) {
    await retireFile(tripId, itemId, id);
    throw error;
  }
  return id;
}

// Revoke access and reserve the next attempt together. Return the exact timestamp as
// a token so a stalled worker cannot clear a newer claim when it finally finishes.
const claim = sql`SET trip_id = NULL, purge_ready_at = clock_timestamp() + interval '2 minutes'`;
const claimedFile = z.object({ id: fileId, lease: z.string() });
let nextWarning = 0;

async function purge(row: unknown) {
  const { id, lease } = claimedFile.parse(row);
  try {
    await removeObject(id);
  } catch {
    // Keep the tombstone for retry, without logging every object during an outage.
    const now = performance.now();
    if (now >= nextWarning) {
      nextWarning = now + 60_000;
      console.error("Entry file cleanup failed");
    }
    return;
  }
  await sql`DELETE FROM entry_files
    WHERE id = ${id} AND trip_id IS NULL AND purge_ready_at = ${lease}`;
}

export async function retireFile(tripId: string, itemId: string, id: string) {
  const [retired] = await sql`
    UPDATE entry_files ${claim} WHERE trip_id = ${tripId} AND item_id = ${itemId}
      AND id = ${id} AND delete_after IS NOT NULL
    RETURNING id, purge_ready_at::text AS lease`;
  if (retired) await purge(retired);
}

export async function cleanEntryFiles() {
  // Start only one parallel batch at a time. Leave room for a 30s provider timeout
  // before the next minute's cleanup, and put failed attempts behind waiting files.
  const deadline = performance.now() + 30_000;
  let remaining = 100;
  while (remaining > 0 && performance.now() < deadline) {
    const limit = Math.min(remaining, 5);
    const rows = await sql`
      WITH due AS (
        SELECT id FROM entry_files
        WHERE (trip_id IS NULL OR delete_after <= now()) AND purge_ready_at <= now()
        ORDER BY purge_ready_at, id LIMIT ${limit} FOR UPDATE SKIP LOCKED
      )
      UPDATE entry_files f ${claim} FROM due WHERE f.id = due.id
      RETURNING f.id, f.purge_ready_at::text AS lease`;
    if (!rows.length) return;
    await Promise.all(rows.map(purge));
    if (rows.length < limit) return;
    remaining -= rows.length;
  }
}
