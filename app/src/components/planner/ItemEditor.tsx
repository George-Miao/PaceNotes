import { Icon } from "@iconify/react";
import calendarCheckIcon from "@iconify-icons/lucide/calendar-check-2";
import pencilIcon from "@iconify-icons/lucide/pencil";
import xIcon from "@iconify-icons/lucide/x";
import { type ComponentProps, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { ExpenseCostControl } from "~/components/expenses/CostControl";
import { AttachmentEditor } from "~/components/media/AttachmentEditor";
import { EntryPhoto } from "~/components/media/EntryPhoto";
import { Dropdown } from "~/components/ui/Dropdown";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";
import type { GooglePlaceView } from "~/features/google/google";
import { useGooglePlaceViews } from "~/features/google/use-place-views";
import { useTripLanguage, useTripText } from "~/features/trip/language";
import type { TripDay, TripItem } from "~/features/trip/model";
import { EditorPlaceField } from "./EditorPlaceField";
import styles from "./ItemEditor.module.css";
import { LodgingFields, ReservationFields, TransportFields } from "./ItemFields";
import { useItemDraft } from "./useItemDraft";

const markdownIcon = {
  width: 24,
  height: 24,
  body: '<path fill="currentColor" d="M22.27 19.385H1.73A1.73 1.73 0 0 1 0 17.655V6.345a1.73 1.73 0 0 1 1.73-1.73h20.54A1.73 1.73 0 0 1 24 6.345v11.308a1.73 1.73 0 0 1-1.73 1.731zM5.769 15.923v-4.5l2.308 2.885l2.307-2.885v4.5h2.308V8.078h-2.308l-2.307 2.885l-2.308-2.885H3.46v7.847zM21.232 12h-2.309V8.077h-2.307V12h-2.308l3.461 4.039z"/>',
} as const;

export function ItemEditor({
  item,
  days,
  timeZone,
  paused,
  lodgingDate,
  defaultTitle,
  places,
  costControl,
  scope,
  onSave,
  closing,
  onClose,
  onActivate,
}: {
  item: TripItem;
  days: TripDay[];
  timeZone: string;
  paused: boolean;
  lodgingDate: string | null;
  defaultTitle: string;
  costControl: ComponentProps<typeof ExpenseCostControl>;
  scope: ReactNode;
  places: ReadonlyMap<string, GooglePlaceView>;
  onSave: (patch: Partial<TripItem>) => void;
  closing: boolean;
  onClose: () => void;
  onActivate: () => void;
}) {
  const language = useTripLanguage();
  const text = useTripText();
  const { draft, setDraft, setArrivalDraft, transport, timing, errors, label } = useItemDraft({
    item,
    timeZone,
    days,
    paused,
    closing,
    onSave,
  });
  const { titleDraft, setTitleDraft, optionalTitle } = label;
  const { arrivalTime, issue } = timing;
  const {
    invalidTime,
    invalidStay,
    outsideTrip,
    missingPlace,
    missingReservationTime,
    missingTransportArrival,
  } = errors;
  const { timeChoice } = draft;
  const [preview, setPreview] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  const titleBlur = useRef<number | null>(null);
  const editor = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleButton = useRef<HTMLButtonElement>(null);
  const editingTitle = titleDraft !== null;
  const draftIds = [draft.place, draft.transport?.from, draft.transport?.to].flatMap((place) =>
    place && !places.has(place.placeId) ? [place.placeId] : [],
  );
  const { places: localPlaces, error: placeError } = useGooglePlaceViews(draftIds, language);
  const editorPlaces = useMemo(() => new Map([...places, ...localPlaces]), [places, localPlaces]);
  const title =
    draft.title ||
    (draft.place && editorPlaces.get(draft.place.placeId)?.displayName) ||
    defaultTitle;

  useEffect(() => {
    const content = editor.current;
    if (!content || closing) return;
    content.scrollIntoView({ block: "nearest" });
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      if (titleBlur.current !== null) window.clearTimeout(titleBlur.current);
    };
  }, [closing]);
  useEffect(() => {
    if (!editingTitle) return;
    titleInput.current?.focus();
    titleInput.current?.select();
  }, [editingTitle]);

  const startTitleEdit = () => label.startTitleEdit(title);

  const finishTitle = (restoreFocus: boolean) => {
    if (titleBlur.current !== null) {
      window.clearTimeout(titleBlur.current);
      titleBlur.current = null;
    }
    label.commitTitle();
    if (restoreFocus) requestAnimationFrame(() => titleButton.current?.focus());
  };

  const close = () => {
    if (titleBlur.current !== null) {
      window.clearTimeout(titleBlur.current);
      titleBlur.current = null;
    }
    onClose();
  };

  return (
    <aside
      ref={editor}
      className="item-editor-content"
      aria-labelledby="item-editor-title"
      onFocusCapture={onActivate}
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          !(event.target instanceof Node && event.currentTarget.contains(event.target))
        )
          return;
        if (
          event.target instanceof Element &&
          event.target.closest('[role="combobox"][aria-expanded="true"]')
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <EntryPhoto
        item={draft}
        places={editorPlaces}
        expanded
        loadingPlace={!!draft.place && !editorPlaces.has(draft.place.placeId) && !placeError}
      />
      <div className="section-heading">
        <div className={styles.title}>
          {titleDraft === null ? (
            <button type="button" className={styles.titleTrigger} onClick={startTitleEdit}>
              <h2 id="item-editor-title" className={styles.text}>
                {title}
              </h2>
            </button>
          ) : (
            <input
              ref={titleInput}
              id="item-editor-title"
              className={styles.input}
              aria-label={text("itineraryLabel")}
              aria-invalid={!optionalTitle && !titleDraft.trim()}
              maxLength={300}
              value={titleDraft}
              onChange={(event) => {
                setTitleDraft(event.target.value);
              }}
              onBlur={() => {
                titleBlur.current = window.setTimeout(() => {
                  titleBlur.current = null;
                  finishTitle(false);
                }, 0);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (optionalTitle || titleDraft.trim()) finishTitle(true);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  finishTitle(true);
                }
              }}
            />
          )}
          <div className={styles.headerActions}>
            {titleDraft === null ? (
              <button
                ref={titleButton}
                type="button"
                className={`${styles.headerAction} ${styles.titleEditAction} icon-button`}
                aria-label={text("editLabel", { title })}
                onClick={startTitleEdit}
              >
                <Icon icon={pencilIcon} />
              </button>
            ) : null}
            {titleDraft === null ? (
              <span className={styles.actionSpacer} aria-hidden="true" />
            ) : null}
            {draft.place ? (
              <EditorPlaceField
                label={text("place")}
                value={draft.place}
                places={editorPlaces}
                compact
                onChange={(place) => setDraft({ ...draft, place })}
              />
            ) : null}
            {draft.type === "place" && draft.dayId !== null ? (
              <button
                type="button"
                className={`${styles.headerAction} icon-button`}
                aria-label={text("changeToReservation")}
                onClick={() => {
                  if (!confirm(text("changeToReservationConfirm"))) return;
                  setDraft({
                    ...draft,
                    type: "reservation",
                    reservation: { provider: "", confirmation: "" },
                  });
                }}
              >
                <Icon icon={calendarCheckIcon} />
              </button>
            ) : null}
            <button
              type="button"
              className={`${styles.headerAction} icon-button`}
              ref={closeButton}
              aria-label={text("closeEditor")}
              onClick={close}
            >
              <Icon icon={xIcon} />
            </button>
          </div>
        </div>
      </div>
      {scope}
      <ExpenseCostControl {...costControl} />
      <div className="editor-grid">
        {(draft.type === "place" || draft.type === "reservation" || draft.type === "lodging") &&
        !draft.place ? (
          <EditorPlaceField
            label={text("place")}
            value={draft.place}
            places={editorPlaces}
            onChange={(place) => setDraft({ ...draft, place })}
          />
        ) : null}
        {draft.type === "transport" ? (
          <TransportFields
            transport={transport}
            places={editorPlaces}
            onChange={(transport) => setDraft({ ...draft, transport })}
          />
        ) : null}
        {draft.type === "transport" ? (
          <>
            <label className="field">
              <span>{text("departureTime")}</span>
              <input
                type="time"
                value={draft.startTime ?? ""}
                onChange={(event) => {
                  const departureTime = event.target.value || null;
                  setArrivalDraft(departureTime ? arrivalTime || departureTime : "");
                  setDraft({ ...draft, startTime: departureTime, timeChoice: null });
                }}
              />
            </label>
            <label className="field">
              <span>{text("arrivalTime")}</span>
              <input
                type="time"
                required={draft.startTime !== null}
                aria-invalid={missingTransportArrival}
                disabled={draft.startTime === null}
                value={arrivalTime}
                onChange={(event) => {
                  setArrivalDraft(event.target.value);
                  if (timeChoice && issue?.time !== draft.startTime) {
                    setDraft({ ...draft, timeChoice: null });
                  }
                }}
              />
            </label>
          </>
        ) : draft.type !== "lodging" && draft.type !== "note" ? (
          <>
            <label className="field">
              <span>{text("startTime")}</span>
              <input
                type="time"
                required={draft.type === "reservation"}
                aria-invalid={missingReservationTime || invalidTime}
                value={draft.startTime ?? ""}
                onChange={(event) =>
                  setDraft({ ...draft, startTime: event.target.value || null, timeChoice: null })
                }
              />
            </label>
            <label className="field">
              <span>{text("durationMinutes")}</span>
              <input
                type="number"
                min="0"
                max="10080"
                value={draft.durationMinutes}
                onChange={(event) =>
                  setDraft({ ...draft, durationMinutes: Number(event.target.value) })
                }
              />
            </label>
          </>
        ) : null}
        {draft.type === "lodging" ? (
          <LodgingFields
            value={draft.lodging}
            days={days}
            editDate={lodgingDate}
            onChange={(lodging) =>
              setDraft({
                ...draft,
                lodging,
                dayId: draft.dayId === null ? null : lodging.startDate,
                timeChoice: null,
              })
            }
          />
        ) : null}
        {issue?.offsets ? (
          <div className="field field-wide">
            <span>
              {text("repeatedTime", { date: issue.date, time: issue.time, zone: issue.timeZone })}
            </span>
            <Dropdown
              label={text("timeChoice")}
              required
              value={timeChoice ?? ""}
              options={[
                { value: "earlier", label: text("earlierTime", { offset: issue.offsets[0] }) },
                { value: "later", label: text("laterTime", { offset: issue.offsets[1] }) },
              ]}
              onChange={(value) => {
                if (value === "earlier" || value === "later")
                  setDraft({ ...draft, timeChoice: value });
              }}
            />
          </div>
        ) : issue ? (
          <p className="field-error field-wide" role="alert">
            {text("missingTime", { date: issue.date, time: issue.time, zone: issue.timeZone })}
          </p>
        ) : null}
        <div className="field field-wide">
          <div className="field-line">
            <span className={styles.notesLabel}>
              {text("notes")}
              <span
                className={styles.markdownCue}
                role="img"
                aria-label={text("markdownSupported")}
                title={text("markdownSupported")}
              >
                <Icon icon={markdownIcon} aria-hidden="true" />
              </span>
            </span>
            {draft.type === "note" ? (
              <button
                type="button"
                className="text-button"
                onClick={() => setPreview((value) => !value)}
              >
                {preview ? text("edit") : text("preview")}
              </button>
            ) : null}
          </div>
          {preview ? (
            <MarkdownPreview source={draft.details} />
          ) : (
            <textarea
              rows={6}
              maxLength={10_000}
              value={draft.details}
              onChange={(event) => setDraft({ ...draft, details: event.target.value })}
            />
          )}
        </div>
        {draft.type === "reservation" ? (
          <ReservationFields
            value={draft.reservation}
            onChange={(reservation) => setDraft({ ...draft, reservation })}
          />
        ) : null}
        {invalidStay ? <p className="field-error field-wide">{text("stayAfterCheckin")}</p> : null}
        {outsideTrip ? <p className="field-error field-wide">{text("stayOverlap")}</p> : null}
        {missingPlace ? (
          <p className="field-error field-wide">{text("choosePlaceSaving")}</p>
        ) : null}
        {missingReservationTime ? (
          <p className="field-error field-wide">{text("chooseStartSaving")}</p>
        ) : null}
        {missingTransportArrival ? (
          <p className="field-error field-wide">{text("chooseArrival")}</p>
        ) : null}
      </div>
      <AttachmentEditor itemId={item.id} />
    </aside>
  );
}
