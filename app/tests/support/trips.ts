import * as Y from "yjs";
import { db } from "../../src/db/client";
import { documents, trips } from "../../src/db/schema";
import {
  addTripItem,
  applyAlternativeChange,
  initializeTripDocument,
} from "../../src/features/collaboration/document";
import type { AlternativeChange } from "../../src/features/trip/alternatives";
import {
  createInitialSnapshot,
  itemForCreate,
  type TripItem,
  type TripSnapshot,
} from "../../src/features/trip/model";

export const destination = {
  placeId: "tokyo-e2e",
};

async function storeTrip(snapshot: TripSnapshot, document: Y.Doc) {
  const { id, title, startDate, endDate, destination, timeZone } = snapshot;
  try {
    await db.insert(trips).values({
      id,
      title,
      startDate,
      endDate,
      destinationPlaceId: destination.placeId,
      timeZone,
    });
    await db
      .insert(documents)
      .values({ name: id, data: Buffer.from(Y.encodeStateAsUpdate(document)) });
  } finally {
    document.destroy();
  }
}

export async function createEmptyTrip(
  items: TripItem[] = [],
  endDate = "2027-04-12",
  currency: string | null = null,
  startDate = "2027-04-10",
  alternatives: AlternativeChange[] = [],
): Promise<string> {
  const id = crypto.randomUUID().replaceAll("-", "");
  const snapshot = createInitialSnapshot(id, {
    startDate,
    endDate,
    destination,
    timeZone: "Asia/Tokyo",
  });
  snapshot.currency = currency;
  const document = new Y.Doc();
  initializeTripDocument(document, snapshot);
  for (const item of items) addTripItem(document, item);
  for (const change of alternatives) applyAlternativeChange(document, change);
  await storeTrip(snapshot, document);
  return id;
}

export async function seedLargeTrip(tripId: string) {
  const snapshot = createInitialSnapshot(tripId, {
    title: "Shared Tokyo plan",
    startDate: "2027-04-10",
    endDate: "2027-05-09",
    destination,
    timeZone: "Asia/Tokyo",
  });
  const document = new Y.Doc();
  initializeTripDocument(document, snapshot);
  for (let index = 0; index < 500; index += 1) {
    const day = snapshot.days[index % snapshot.days.length];
    addTripItem(
      document,
      itemForCreate("place", day?.id ?? null, {
        id: `place-${String(index).padStart(3, "0")}`,
        title: `Place ${String(index + 1).padStart(3, "0")}`,
        place: {
          placeId: `tokyo-place-${index}`,
        },
      }),
    );
  }
  await storeTrip(snapshot, document);
}
