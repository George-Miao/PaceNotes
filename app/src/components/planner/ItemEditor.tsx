import { Icon } from "@iconify/react";
import calendarCheckIcon from "@iconify-icons/lucide/calendar-check-2";
import externalLinkIcon from "@iconify-icons/lucide/external-link";
import pencilIcon from "@iconify-icons/lucide/pencil";
import unlinkIcon from "@iconify-icons/lucide/unlink";
import xIcon from "@iconify-icons/lucide/x";
import { type ComponentProps, useEffect, useId, useMemo, useRef } from "react";
import { EntryScope } from "~/components/alternatives/EntryScope";
import { ExpenseCostControl } from "~/components/expenses/CostControl";
import { AttachmentEditor } from "~/components/media/AttachmentEditor";
import { EntryPhoto } from "~/components/media/EntryPhoto";
import { Dropdown } from "~/components/ui/Dropdown";
import type { GooglePlaceView } from "~/features/google/google";
import { useGooglePlaceViews } from "~/features/google/use-place-views";
import { useTripLanguage, useTripText } from "~/features/trip/language";
import type { TripDay, TripItem } from "~/features/trip/model";
import { EditorPlaceField } from "./EditorPlaceField";
import styles from "./ItemEditor.module.css";
import { LodgingFields, ReservationFields, TransportFields } from "./ItemFields";
import { NotesField } from "./NotesField";
import { useItemDraft } from "./useItemDraft";

export function ItemEditor({
  item,
  days,
  timeZone,
  paused,
  lodgingDate,
  defaultTitle,
  places,
  costControl,
  drawer,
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
  drawer: boolean;
  scope: ComponentProps<typeof EntryScope> | null;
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
  const timed = draft.type !== "lodging" && draft.type !== "note";
  const titleId = useId();
  const titleInput = useRef<HTMLInputElement>(null);
  const titleBlur = useRef<number | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleButton = useRef<HTMLButtonElement>(null);
  const editingTitle = titleDraft !== null;
  const draftIds = [draft.place, draft.transport?.from, draft.transport?.to].flatMap((place) =>
    place && !places.has(place.placeId) ? [place.placeId] : [],
  );
  const { places: localPlaces, error: placeError } = useGooglePlaceViews(draftIds, language);
  const editorPlaces = useMemo(
    () => (localPlaces.size ? new Map([...places, ...localPlaces]) : places),
    [places, localPlaces],
  );
  const title =
    draft.title ||
    (draft.place && editorPlaces.get(draft.place.placeId)?.displayName) ||
    defaultTitle;

  useEffect(() => {
    const button = closeButton.current;
    if (closing) return;
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: "nearest", inline: "nearest" });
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
    if (restoreFocus) {
      requestAnimationFrame(() => titleButton.current?.focus({ preventScroll: true }));
    }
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
      className="item-editor-content"
      aria-labelledby={titleId}
      onFocusCapture={onActivate}
      onKeyDown={(event) => {
        if (
          drawer ||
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
      <div className={styles.header}>
        <div className="section-heading">
          <div className={styles.title}>
            <div className={styles.label}>
              {titleDraft === null ? (
                <button type="button" className={styles.titleTrigger} onClick={startTitleEdit}>
                  <h2 id={titleId} className={styles.text}>
                    {title}
                  </h2>
                </button>
              ) : (
                <input
                  ref={titleInput}
                  id={titleId}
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
            </div>
            <EntryPhoto
              item={draft}
              places={editorPlaces}
              expanded
              loadingPlace={!!draft.place && !editorPlaces.has(draft.place.placeId) && !placeError}
            />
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
            {!drawer && (
              <button
                type="button"
                className={`${styles.headerAction} icon-button`}
                ref={closeButton}
                aria-label={text("closeEditor")}
                onClick={close}
              >
                <Icon icon={xIcon} />
              </button>
            )}
          </div>
        </div>
        {scope && <EntryScope {...scope} />}
        {item.gohanUrl ? (
          <div className={styles.gohan}>
            <a
              className="text-button"
              href={item.gohanUrl}
              title={item.gohanUrl}
              target="_blank"
              rel="noreferrer"
            >
              <Icon icon={externalLinkIcon} />
              {text("gohanBrowseOpen")}
            </a>
            <button
              type="button"
              className="icon-button"
              aria-label={text("gohanVisitUnlink")}
              title={text("gohanVisitUnlink")}
              disabled={paused}
              onClick={() => onSave({ gohanUrl: null })}
            >
              <Icon icon={unlinkIcon} />
            </button>
          </div>
        ) : null}
      </div>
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
        {timed ? (
          <div className="field-group">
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
            ) : (
              <>
                <label className="field">
                  <span>{text("startTime")}</span>
                  <input
                    type="time"
                    required={draft.type === "reservation"}
                    aria-invalid={missingReservationTime || invalidTime}
                    value={draft.startTime ?? ""}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        startTime: event.target.value || null,
                        timeChoice: null,
                      })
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
            )}
          </div>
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
        <ExpenseCostControl {...costControl} />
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
        {draft.type === "reservation" || draft.type === "lodging" ? (
          <ReservationFields
            value={draft.reservation}
            onChange={(reservation) => setDraft({ ...draft, reservation })}
          />
        ) : null}
        <NotesField
          value={draft.details}
          rows={draft.type === "note" ? 6 : 3}
          onChange={(details) => setDraft({ ...draft, details })}
        />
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
