import { createContext, useContext } from "react";
import type { EntryMedia } from "./model";

const empty: EntryMedia = { image: null, attachments: [] };

export const MediaContext = createContext<{
  tripId: string;
  uploadsEnabled: boolean;
  entries: Record<string, EntryMedia> | undefined;
} | null>(null);

export function useEntryMedia(itemId: string) {
  const context = useContext(MediaContext);
  if (!context) throw new Error("Entry media needs a trip");
  const { tripId, uploadsEnabled, entries } = context;
  const media = entries && Object.hasOwn(entries, itemId) ? entries[itemId] : undefined;
  return { tripId, uploadsEnabled, media: media ?? empty };
}
