import { updateEntryMedia } from "./media.functions";
import { type MediaAction, maxFileBytes } from "./model";
import { prepareImage } from "./prepare-image";

export function mediaUrl(tripId: string, id: string) {
  return `/media/${encodeURIComponent(tripId)}/${encodeURIComponent(id)}`;
}

export async function choosePhoto(
  tripId: string,
  itemId: string,
  choice: Extract<MediaAction, { kind: "select" | "reset" }>,
) {
  const result = await updateEntryMedia({ data: { tripId, itemId, edit: choice } });
  if (!result.saved) throw new Error("mediaFailed");
}

export async function uploadMedia(
  tripId: string,
  itemId: string,
  kind: "image" | "attach",
  file: File,
) {
  if (file.size > maxFileBytes) throw new Error("mediaTooLarge");
  const data = kind === "image" ? await prepareImage(file) : file;
  const response = await fetch(`/media/${encodeURIComponent(tripId)}`, {
    method: "POST",
    headers: {
      "Content-Type": kind === "image" ? "image/jpeg" : "application/octet-stream",
      "X-PaceNotes-Item": encodeURIComponent(itemId),
      ...(kind === "attach" && { "X-PaceNotes-File": encodeURIComponent(file.name) }),
    },
    body: data,
  });
  if (response.status === 413) throw new Error("mediaTooLarge");
  if (response.status === 415) throw new Error("mediaInvalidImage");
  if (response.status === 409) throw new Error("mediaLimit");
  if (response.status === 507) throw new Error("mediaStorageFull");
  if (response.status !== 204) throw new Error("mediaFailed");
}
