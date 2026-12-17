import { sql } from "./client.js";

/** At startup there are no live documents. In the web process, close each one first. */
export async function cleanTripStorage(close?: (id: string) => Promise<void>): Promise<void> {
  const pending = await sql<{ id: string }[]>`
    SELECT id FROM trips WHERE state IN ('deleting', 'deleted')
  `;
  for (const { id } of pending) {
    await close?.(id);
    await sql`DELETE FROM trips WHERE id = ${id} AND state IN ('deleting', 'deleted')`;
  }
  await sql`DELETE FROM external_idempotency WHERE expires_at <= now()`;
  await sql`DELETE FROM creation_events WHERE created_at < now() - interval '1 hour'`;
  await sql`DELETE FROM gohan_pending WHERE expires_at <= now()`;
}
