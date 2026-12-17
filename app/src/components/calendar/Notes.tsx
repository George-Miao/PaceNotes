import { Icon } from "@iconify/react";
import stickyNoteIcon from "@iconify-icons/lucide/sticky-note";
import type { DragEvent } from "react";
import { mapEntry } from "~/components/places/map-hover";
import { MarkdownExcerpt } from "~/components/ui/MarkdownExcerpt";
import type { TripItem } from "~/features/trip/model";
import styles from "./Notes.module.css";

export function NoteStack({
  notes,
  onSelect,
  owners,
  draggable,
}: {
  notes: readonly TripItem[];
  owners: ReadonlyMap<string, string>;
  onSelect: (item: TripItem) => void;
  draggable: boolean;
}) {
  if (notes.length === 0) return null;
  return (
    <span className={styles.noteStack}>
      {notes.map((note) => {
        const tooltipId = `calendar-note-${note.id}`;
        return (
          <button
            type="button"
            draggable={draggable || undefined}
            key={note.id}
            {...mapEntry(note)}
            aria-label={note.title}
            data-option={owners.has(note.id) || undefined}
            aria-describedby={tooltipId}
            onClick={(event) => {
              event.stopPropagation();
              onSelect(note);
            }}
            onDragStart={
              draggable
                ? (event) => event.dataTransfer.setData("application/x-pacenotes-note", note.id)
                : undefined
            }
          >
            <Icon icon={stickyNoteIcon} />
            <span className={styles.noteTooltip} id={tooltipId} role="tooltip">
              {note.details.trim() ? <MarkdownExcerpt source={note.details} /> : note.title}
            </span>
          </button>
        );
      })}
    </span>
  );
}

export function noteDropTarget(
  dayId: string,
  afterItemId: string | null,
  onMove?: (noteId: string, dayId: string, afterItemId: string | null) => void,
) {
  if (!onMove) return;
  return {
    onDragOver: (event: DragEvent) => event.preventDefault(),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      const noteId = event.dataTransfer.getData("application/x-pacenotes-note");
      if (noteId) onMove(noteId, dayId, afterItemId);
    },
  };
}
