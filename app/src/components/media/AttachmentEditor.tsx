import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import uploadIcon from "@iconify-icons/lucide/upload";
import { useRef, useState } from "react";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import { uploadMedia } from "~/features/media/client";
import { useEntryMedia } from "~/features/media/context";
import { updateEntryMedia } from "~/features/media/media.functions";
import { type EntryMedia, maxAttachments } from "~/features/media/model";
import { useTripText } from "~/features/trip/language";
import { EntryAttachments } from "./EntryAttachments";

type Failure = "mediaFailed" | "mediaTooLarge" | "mediaLimit" | "mediaStorageFull";

export function AttachmentEditor({ itemId }: { itemId: string }) {
  const text = useTripText();
  const { tripId, media, uploadsEnabled } = useEntryMedia(itemId);
  const input = useRef<HTMLInputElement>(null);
  const [operation, setOperation] = useState<"upload" | "delete" | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [pending, setPending] = useState<EntryMedia["attachments"][number] | null>(null);
  if (!uploadsEnabled && !media.attachments.length) return null;
  const full = uploadsEnabled && media.attachments.length >= maxAttachments;

  async function upload(files: File[]) {
    setError(null);
    if (files.length + media.attachments.length > maxAttachments) {
      setError("mediaLimit");
      return;
    }
    setOperation("upload");
    try {
      for (const file of files) await uploadMedia(tripId, itemId, "attach", file);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "";
      setError(
        reason === "mediaTooLarge" || reason === "mediaStorageFull" || reason === "mediaLimit"
          ? reason
          : "mediaFailed",
      );
    } finally {
      setOperation(null);
    }
  }

  async function remove(id: string) {
    setError(null);
    setOperation("delete");
    try {
      const result = await updateEntryMedia({
        data: { tripId, itemId, edit: { kind: "delete", id } },
      });
      if (!result.saved) setError("mediaFailed");
    } catch {
      setError("mediaFailed");
    } finally {
      setOperation(null);
    }
  }

  return (
    <section className="field" aria-label={text("mediaAttachments")}>
      <div className="field-line">
        <span>{text("mediaAttachments")}</span>
        {uploadsEnabled && (
          <>
            <input
              type="file"
              multiple
              hidden
              ref={input}
              aria-label={text("mediaUploadFile")}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                if (files.length) void upload(files);
              }}
            />
            <button
              type="button"
              className="secondary-button"
              onClick={() => input.current?.click()}
              disabled={operation !== null || full}
            >
              <Icon icon={uploadIcon} aria-hidden="true" />
              {text(operation === "upload" ? "mediaBusy" : "mediaUploadFile")}
            </button>
          </>
        )}
      </div>
      <EntryAttachments itemId={itemId} onDelete={setPending} disabled={operation !== null} />
      {error || full ? (
        <p className="field-error" role="alert">
          {text(error ?? "mediaLimit")}
        </p>
      ) : null}
      {pending ? (
        <Modal
          title={text("mediaDeleteConfirm", { name: pending.name })}
          onClose={() => setPending(null)}
        >
          <div className={modalStyles.actions}>
            <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>
            <Dialog.Close
              className="danger-button"
              disabled={
                operation !== null || !media.attachments.some((file) => file.id === pending.id)
              }
              onClick={() => void remove(pending.id)}
            >
              {text("delete")}
            </Dialog.Close>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
