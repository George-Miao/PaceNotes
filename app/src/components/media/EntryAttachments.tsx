import { Icon } from "@iconify/react";
import paperclipIcon from "@iconify-icons/lucide/paperclip";
import trashIcon from "@iconify-icons/lucide/trash-2";
import { mediaUrl } from "~/features/media/client";
import { useEntryMedia } from "~/features/media/context";
import type { EntryMedia } from "~/features/media/model";
import { useTripText } from "~/features/trip/language";
import styles from "./EntryAttachments.module.css";

export function EntryAttachments({
  itemId,
  onDelete,
  disabled,
}: {
  itemId: string;
  onDelete?: (file: EntryMedia["attachments"][number]) => void;
  disabled?: boolean;
}) {
  const { tripId, media } = useEntryMedia(itemId);
  const text = useTripText();
  if (!media.attachments.length) return null;
  return (
    <ul className={onDelete ? styles.editList : styles.list} aria-label={text("mediaAttachments")}>
      {media.attachments.map((file) => (
        <li key={file.id}>
          <a
            href={mediaUrl(tripId, file.id)}
            download={file.name}
            title={file.name}
            draggable={false}
          >
            <Icon icon={paperclipIcon} aria-hidden="true" />
            <bdi>{file.name}</bdi>
          </a>
          {onDelete && (
            <button
              type="button"
              className="icon-button danger-icon"
              disabled={disabled}
              aria-label={text("mediaDeleteFile", { name: file.name })}
              onClick={() => onDelete(file)}
            >
              <Icon icon={trashIcon} aria-hidden="true" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
