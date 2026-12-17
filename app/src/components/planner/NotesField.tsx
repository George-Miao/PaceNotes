import { Icon } from "@iconify/react";
import { useId, useRef, useState } from "react";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";
import { useTripText } from "~/features/trip/language";
import styles from "./NotesField.module.css";

const markdownIcon = {
  width: 24,
  height: 24,
  body: '<path fill="currentColor" d="M22.27 19.385H1.73A1.73 1.73 0 0 1 0 17.655V6.345a1.73 1.73 0 0 1 1.73-1.73h20.54A1.73 1.73 0 0 1 24 6.345v11.308a1.73 1.73 0 0 1-1.73 1.731zM5.769 15.923v-4.5l2.308 2.885l2.307-2.885v4.5h2.308V8.078h-2.308l-2.307 2.885l-2.308-2.885H3.46v7.847zM21.232 12h-2.309V8.077h-2.307V12h-2.308l3.461 4.039z"/>',
} as const;

export function NotesField({
  value,
  rows,
  onChange,
}: {
  value: string;
  rows: number;
  onChange: (value: string) => void;
}) {
  const text = useTripText();
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [editing, setEditing] = useState(false);
  const hasNotes = value.trim().length > 0;
  const preview = hasNotes && !editing;

  return (
    <div className="field field-wide">
      <div className="field-line">
        <span className={styles.label}>
          {preview ? text("notes") : <label htmlFor={id}>{text("notes")}</label>}
          <span
            className={styles.markdownCue}
            role="img"
            aria-label={text("markdownSupported")}
            title={text("markdownSupported")}
          >
            <Icon icon={markdownIcon} aria-hidden="true" />
          </span>
        </span>
        {hasNotes && (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setEditing(preview);
              if (preview)
                requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
            }}
          >
            {preview ? text("edit") : text("preview")}
          </button>
        )}
      </div>
      {preview ? (
        <MarkdownPreview source={value} />
      ) : (
        <textarea
          ref={input}
          id={id}
          className={styles.notes}
          rows={rows}
          maxLength={10_000}
          value={value}
          onFocus={() => setEditing(true)}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}
