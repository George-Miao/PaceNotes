import { withLiveTrip } from "../../sync/hocuspocus";
import { changeEntryMedia, readEntryMedia } from "../collaboration/document";
import { lookupFile, retireFile, storeFile } from "./files.server";
import { type MediaAction, maxAttachments } from "./model";
import { readObject } from "./storage.server";

export async function getEntryFile(tripId: string, id: string, head: boolean) {
  const file = await lookupFile(tripId, id);
  if (!file) return null;
  const linked = await withLiveTrip(tripId, async ({ document }) => {
    const media = document && readEntryMedia(document, file.item_id);
    return file.name === null
      ? media?.image?.kind === "upload" && media.image.id === id
      : media?.attachments.some((attachment) => attachment.id === id);
  });
  if (!linked) return null;
  const bytes = head ? null : await readObject(id);
  if (bytes && bytes.byteLength !== file.bytes) throw new Error("Incomplete file");
  return { name: file.name, length: file.bytes, bytes };
}

type Edit = Exclude<MediaAction, { kind: "image" | "attach" }>;
type Upload = { kind: "upload"; data: Uint8Array; name: string | null };

export async function editEntryMedia(tripId: string, itemId: string, edit: Edit | Upload) {
  let obsolete: string | undefined;
  const result = await withLiveTrip(tripId, async (connection) => {
    const current = connection.document && readEntryMedia(connection.document, itemId);
    if (!current) return "missing";
    let action: MediaAction;
    if (edit.kind === "upload") {
      if (edit.name !== null && current.attachments.length >= maxAttachments) return "limit";
      const id = await storeFile(tripId, itemId, edit.name, edit.data);
      if (!id) return "full";
      action = edit.name === null ? { kind: "image", id } : { kind: "attach", id, name: edit.name };
    } else {
      action = edit;
    }
    let linked = false;
    try {
      await connection.transact((document) => {
        // The entry can change or disappear while the upload is in progress.
        const media = readEntryMedia(document, itemId);
        if (!media) return;
        if (action.kind === "delete") obsolete = action.id;
        else if (action.kind !== "attach" && media.image?.kind === "upload")
          obsolete = media.image.id;
        changeEntryMedia(document, itemId, action);
        linked = true;
      });
    } finally {
      if (!linked && (action.kind === "image" || action.kind === "attach")) {
        await retireFile(tripId, itemId, action.id);
      }
    }
    return linked ? "saved" : "missing";
  });
  // Do not remove the old object until the replacement is durable.
  if (result === "saved" && obsolete) await retireFile(tripId, itemId, obsolete);
  return result;
}
