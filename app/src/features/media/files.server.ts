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

async function purge(id: string) {
  // Keep the tombstone on provider failure. The periodic task can finish the deletion.
  try {
    await removeObject(id);
  } catch {
    console.error("Entry file cleanup failed");
    return;
  }
  await sql`DELETE FROM entry_files WHERE id = ${id} AND trip_id IS NULL`;
}

export async function retireFile(tripId: string, itemId: string, id: string) {
  const retired = await sql`
    UPDATE entry_files SET trip_id = NULL WHERE trip_id = ${tripId} AND item_id = ${itemId}
      AND id = ${id} AND delete_after IS NOT NULL`;
  if (retired.count) await purge(id);
}

export async function cleanEntryFiles() {
  const rows = await sql`
    UPDATE entry_files SET trip_id = NULL WHERE id IN (
      SELECT id FROM entry_files WHERE trip_id IS NULL OR delete_after <= now()
      ORDER BY delete_after NULLS FIRST LIMIT 100 FOR UPDATE SKIP LOCKED
    ) RETURNING id`;
  for (const row of rows) await purge(fileId.parse(row.id));
}
