import * as Y from "yjs";
import { type EntryMedia, entryMediaSchema, type MediaAction } from "../media/model";
import { type TripItem, tripItemSchema } from "../trip/model";
import { itemsKey, readItemFields, recordToMap, storedItem } from "./document-records";

export function parseEntryMedia(item: TripItem, value: unknown): EntryMedia | undefined {
  if (value === undefined) return;
  const parsed = entryMediaSchema.safeParse(value);
  if (!parsed.success) return;
  const media = parsed.data;
  // Do not show the previous place's photo. Undo can restore that place.
  if (media.image?.kind === "place" && media.image.placeId !== item.place?.placeId) {
    media.image = null;
  }
  return media;
}

function mediaRecord(media?: EntryMedia) {
  const attachments = new Y.Array<EntryMedia["attachments"][number]>();
  if (media?.attachments.length) attachments.push(media.attachments);
  return recordToMap({ image: media?.image ?? null, attachments });
}

export function itemRecord(item: TripItem, media?: EntryMedia) {
  const record = recordToMap(storedItem(item));
  // Create the shared array with the item so concurrent first uploads merge.
  record.set("media", mediaRecord(parseEntryMedia(item, media)));
  return record;
}

function findEntry(document: Y.Doc, itemId: string) {
  const record = document.getMap(itemsKey).get(itemId);
  if (!(record instanceof Y.Map)) return;
  const raw = readItemFields(record);
  const parsed = tripItemSchema.safeParse(raw);
  if (!parsed.success || parsed.data.id !== itemId) return;
  return { record, item: parsed.data, media: parseEntryMedia(parsed.data, raw.media) };
}

export function entryFileIds(document: Y.Doc): string[] {
  const ids: string[] = [];
  for (const record of document.getMap(itemsKey).values()) {
    if (!(record instanceof Y.Map)) continue;
    const media = record.get("media");
    if (media === undefined) continue;
    if (media instanceof Y.Map) {
      const files = media.get("attachments");
      if (!media.get("image") && files instanceof Y.Array && !files.length) continue;
    }
    const parsed = entryMediaSchema.safeParse(media instanceof Y.Map ? media.toJSON() : media);
    if (!parsed.success) continue;
    const { image, attachments } = parsed.data;
    if (image?.kind === "upload") ids.push(image.id);
    for (const file of attachments) ids.push(file.id);
  }
  return ids;
}

export function readEntryMedia(document: Y.Doc, itemId: string): EntryMedia | null {
  const entry = findEntry(document, itemId);
  return entry ? (entry.media ?? { image: null, attachments: [] }) : null;
}

export function changeEntryMedia(document: Y.Doc, itemId: string, action: MediaAction): void {
  const entry = findEntry(document, itemId);
  if (!entry) throw new RangeError("Unknown item");
  const media: EntryMedia = entry.media ?? { image: null, attachments: [] };
  const { image, attachments } = media;
  if (action.kind === "attach" || action.kind === "image") {
    if (
      (image?.kind === "upload" && image.id === action.id) ||
      attachments.some((file) => file.id === action.id)
    ) {
      throw new RangeError("Duplicate file ID");
    }
  }
  let position = -1;
  switch (action.kind) {
    case "select":
      if (action.placeId !== entry.item.place?.placeId) throw new RangeError("Place changed");
      media.image = { kind: "place", placeId: action.placeId, index: action.index };
      break;
    case "reset":
      media.image = null;
      break;
    case "image":
      media.image = { kind: "upload", id: action.id };
      break;
    case "attach":
      attachments.push({ id: action.id, name: action.name });
      break;
    case "delete":
      position = attachments.findIndex((file) => file.id === action.id);
      if (position < 0) throw new RangeError("Unknown attachment");
      attachments.splice(position, 1);
      break;
  }

  const next = entryMediaSchema.safeParse(media);
  if (!next.success) throw new RangeError("Invalid item media");
  const stored = entry.record.get("media");
  const files = stored instanceof Y.Map && stored.get("attachments");
  if (!entry.media || !(stored instanceof Y.Map) || !(files instanceof Y.Array)) {
    entry.record.set("media", mediaRecord(next.data));
  } else if (action.kind === "attach") {
    files.push(next.data.attachments.slice(-1));
  } else if (action.kind === "delete") {
    files.delete(position);
  } else {
    stored.set("image", next.data.image);
  }
}
