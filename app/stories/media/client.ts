import type { Doc } from "yjs";
import { changeEntryMedia, readEntryMedia } from "~/features/collaboration/document";
import { type MediaAction, maxAttachments, maxFileBytes } from "~/features/media/model";
import { prepareImage } from "~/features/media/prepare-image";
import { landscape } from "../places/fixtures";

const sessions = new Map<string, { document: Doc; urls: Map<string, string>; full: boolean }>();
export const coverId = "00000000-0000-4000-8000-000000000001";

// Use the same document mutations as the server, but keep file bytes in the preview frame.
export function mountMedia(tripId: string, document: Doc, full = false) {
  const urls = new Map<string, string>();
  sessions.set(tripId, { document, urls, full });
  return () => {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    sessions.delete(tripId);
  };
}

export function mediaUrl(tripId: string, id: string) {
  if (id === coverId) return landscape.url;
  return sessions.get(tripId)?.urls.get(id) ?? "data:text/plain,Meet%20at%20the%20north%20door.";
}

function apply(tripId: string, itemId: string, action: MediaAction, file?: Blob) {
  const session = sessions.get(tripId);
  if (!session) throw new Error("mediaFailed");
  const { document, urls, full } = session;
  const media = readEntryMedia(document, itemId);
  if (!media) throw new Error("mediaFailed");
  if (action.kind === "attach" && media.attachments.length >= maxAttachments) {
    throw new Error("mediaLimit");
  }
  if (file && (action.kind === "image" || action.kind === "attach")) {
    if (full) throw new Error("mediaStorageFull");
    urls.set(action.id, URL.createObjectURL(file));
  }
  changeEntryMedia(document, itemId, action);
  const retired =
    action.kind === "delete"
      ? action.id
      : action.kind !== "attach" && media.image?.kind === "upload"
        ? media.image.id
        : undefined;
  if (retired) {
    const url = urls.get(retired);
    if (url) URL.revokeObjectURL(url);
    urls.delete(retired);
  }
}

export async function updateEntryMedia({
  data,
}: {
  data: { tripId: string; itemId: string; edit: MediaAction };
}) {
  apply(data.tripId, data.itemId, data.edit);
  return { saved: true };
}

export async function choosePhoto(
  tripId: string,
  itemId: string,
  choice: Extract<MediaAction, { kind: "select" | "reset" }>,
) {
  apply(tripId, itemId, choice);
}

export async function uploadMedia(
  tripId: string,
  itemId: string,
  kind: "image" | "attach",
  file: File,
) {
  if (file.size > maxFileBytes) throw new Error("mediaTooLarge");
  const blob = kind === "image" ? await prepareImage(file) : file;
  const id = crypto.randomUUID();
  apply(tripId, itemId, kind === "image" ? { kind, id } : { kind, id, name: file.name }, blob);
}
