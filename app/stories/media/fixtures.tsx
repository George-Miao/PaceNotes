import { type ReactNode, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { Doc } from "yjs";
import { createTripSnapshotStore, initializeTripDocument } from "~/features/collaboration/document";
import { MediaContext } from "~/features/media/context";
import { type EntryMedia, maxAttachments } from "~/features/media/model";
import { createInitialSnapshot, itemForCreate } from "~/features/trip/model";
import { kyoto, soba } from "../places/fixtures";
import { coverId, mountMedia } from "./client";

export const item = itemForCreate("place", "2026-11-08", {
  id: "lunch",
  title: soba.displayName,
  place: { placeId: soba.placeId },
});

function createSession(scenario: string) {
  const tripId = crypto.randomUUID().replaceAll("-", "");
  const document = new Doc();
  const snapshot = createInitialSnapshot(tripId, {
    destination: { placeId: kyoto.placeId },
    startDate: "2026-11-08",
    endDate: "2026-11-09",
    timeZone: "Asia/Tokyo",
  });
  const attachments = scenario === "Empty" ? 0 : scenario === "At limit" ? maxAttachments : 2;
  const entry: EntryMedia = {
    attachments: Array.from({ length: attachments }, (_, index) => ({
      id: crypto.randomUUID(),
      name: index ? `Table reservation instructions – Kyoto, day ${index + 1}.txt` : "Arrival.txt",
    })),
    image:
      scenario === "Uploaded"
        ? { kind: "upload", id: coverId }
        : scenario === "Selected"
          ? { kind: "place", placeId: soba.placeId, index: 1 }
          : null,
  };
  initializeTripDocument(document, {
    ...snapshot,
    items: { [item.id]: item },
    order: [item.id],
    media: { [item.id]: entry },
  });
  return { tripId, document, store: createTripSnapshotStore(document) };
}

export function MediaStory({ children, scenario }: { children: ReactNode; scenario: string }) {
  const [{ tripId, document, store }] = useState(() => createSession(scenario));
  const { media } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useLayoutEffect(
    () => mountMedia(tripId, document, scenario === "Storage full"),
    [tripId, document, scenario],
  );
  return (
    <MediaContext value={{ tripId, uploadsEnabled: scenario !== "Uploads off", entries: media }}>
      <div style={{ maxWidth: "36rem" }}>{children}</div>
    </MediaContext>
  );
}
