import type { Document } from "@hocuspocus/server";
import { readTripSummary } from "../features/collaboration/document.js";
import { sql } from "./client.js";

// Older trips only have their creation title in trips. Refresh on open as well
// as on durable edits so the home page never needs to decode whole documents.
export function updateTripSummary(document: Document) {
  const { title, destinationPlaceId } = readTripSummary(document);
  return sql`
    UPDATE trips SET title = ${title}, destination_place_id = ${destinationPlaceId}
    WHERE id = ${document.name} AND state = 'active'
      AND (title, destination_place_id) IS DISTINCT FROM (${title}, ${destinationPlaceId})
  `;
}

export async function rememberTrip(accountId: string, document: Document) {
  await sql`
    WITH summary AS (${updateTripSummary(document)}), trimmed AS (
      DELETE FROM recent_trips WHERE account_id = ${accountId} AND trip_id IN (
        SELECT trip_id FROM recent_trips WHERE account_id = ${accountId} AND trip_id <> ${document.name}
        ORDER BY opened_at DESC, trip_id OFFSET 11
      )
    )
    INSERT INTO recent_trips (account_id, trip_id)
    SELECT ${accountId}, id FROM trips WHERE id = ${document.name} AND state = 'active'
    ON CONFLICT (account_id, trip_id) DO UPDATE SET opened_at = EXCLUDED.opened_at
  `;
}
