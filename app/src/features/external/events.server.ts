import { and, eq } from "drizzle-orm";
import { db } from "../../db/client";
import { trips } from "../../db/schema";
import { hocuspocus } from "../../sync/hocuspocus";
import { observeTripChanges } from "./changes.server";
import { ExternalError, type TripChange } from "./contract";

/** Observe the shared Hocuspocus document, including updates from browser clients. */
export async function subscribeTripChanges(
  tripId: string,
  notify: (change: TripChange) => void,
): Promise<() => Promise<void>> {
  const [trip] = await db
    .select({ id: trips.id })
    .from(trips)
    .where(and(eq(trips.id, tripId), eq(trips.state, "active")))
    .limit(1);
  if (!trip) throw new ExternalError("NOT_FOUND", "Trip not found");
  let connection: Awaited<ReturnType<typeof hocuspocus.openDirectConnection>>;
  try {
    connection = await hocuspocus.openDirectConnection(tripId);
  } catch {
    throw new ExternalError("NOT_FOUND", "Trip not found");
  }
  const document = connection.document;
  if (!document) {
    await connection.disconnect();
    throw new ExternalError("NOT_FOUND", "Trip not found");
  }
  const unsubscribe = observeTripChanges(document, notify);
  let open = true;
  return async () => {
    if (!open) return;
    open = false;
    unsubscribe();
    await connection.disconnect();
  };
}
