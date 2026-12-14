import { useEffect, useMemo, useRef, useState } from "react";
import {
  arrivalTimeFor,
  durationBetween,
  itemTimeIssue,
  LocalTimeError,
  type Transport,
  type TripDay,
  type TripItem,
} from "~/features/trip/model";

export function useItemDraft({
  item,
  timeZone,
  days,
  paused,
  closing,
  onSave,
}: {
  item: TripItem;
  timeZone: string;
  days: TripDay[];
  paused: boolean;
  closing: boolean;
  onSave: (patch: Partial<TripItem>) => void;
}) {
  const [draft, setDraft] = useState(item);
  const [arrivalDraft, setArrivalDraft] = useState<string | null>(null);
  const { dayId, startTime, lodging, timeChoice, durationMinutes, type } = draft;
  const timing = useMemo(() => {
    const issue = itemTimeIssue({ dayId, startTime, lodging }, timeZone);
    const clock = dayId ? { date: dayId, timeZone, choice: timeChoice ?? null } : undefined;
    const arrivalTime =
      arrivalDraft ??
      (type === "transport" ? arrivalTimeFor(startTime, durationMinutes, clock) : "");
    if (arrivalDraft && startTime) {
      try {
        return {
          issue,
          arrivalTime,
          durationMinutes: durationBetween(startTime, arrivalDraft, clock),
        };
      } catch (error) {
        if (!(error instanceof LocalTimeError)) throw error;
        return { issue: error, arrivalTime, durationMinutes };
      }
    }
    return { issue, arrivalTime, durationMinutes };
  }, [arrivalDraft, dayId, durationMinutes, lodging, startTime, timeChoice, timeZone, type]);
  const { issue, arrivalTime } = timing;
  const invalidTime = issue !== null && (!issue.offsets || !timeChoice);
  const initialLabel = useRef("");
  const savedDraft = useRef(item);
  const pendingDraft = useRef<TripItem | null>(null);
  const saveTimer = useRef<number | null>(null);
  const onSaveRef = useRef(onSave);
  const flushRef = useRef<() => void>(() => {});
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const editedTitle =
    titleDraft === null || titleDraft.trim() === initialLabel.current
      ? draft.title
      : titleDraft.trim();
  const optionalTitle = draft.type === "place" || Boolean(draft.place);
  const transport: Transport = draft.transport ?? {
    from: null,
    to: null,
    mode: "train",
    customMode: "",
  };
  const invalidStay =
    draft.type === "lodging" &&
    (!draft.lodging || draft.lodging.endDate <= draft.lodging.startDate);
  const outsideTrip =
    draft.type === "lodging" &&
    draft.dayId !== null &&
    draft.lodging !== null &&
    (draft.lodging.endDate < (days[0]?.date ?? "") ||
      draft.lodging.startDate > (days.at(-1)?.date ?? ""));
  const missingPlace = (draft.type === "reservation" || draft.type === "lodging") && !draft.place;
  const invalidTransport =
    draft.type === "transport" && transport.mode === "custom" && !transport.customMode.trim();
  const missingTransportArrival =
    draft.type === "transport" && draft.startTime !== null && arrivalTime === "";
  const missingReservationTime = draft.type === "reservation" && !draft.startTime;
  const invalidDraft =
    (!optionalTitle && !editedTitle) ||
    invalidStay ||
    outsideTrip ||
    missingPlace ||
    invalidTime ||
    missingReservationTime ||
    invalidTransport ||
    missingTransportArrival;

  onSaveRef.current = onSave;
  const flushPending = () => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const next = pendingDraft.current;
    if (!next || invalidDraft || paused) return;
    pendingDraft.current = null;
    const patch = changedItemFields(savedDraft.current, next);
    if (Object.keys(patch).length === 0) return;
    savedDraft.current = next;
    onSaveRef.current(patch);
  };
  flushRef.current = flushPending;

  useEffect(
    () => () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      flushRef.current();
    },
    [],
  );
  useEffect(() => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    const next = { ...draft, title: editedTitle, durationMinutes: timing.durationMinutes };
    const changed = Object.keys(changedItemFields(savedDraft.current, next)).length > 0;
    pendingDraft.current = changed || (arrivalDraft !== null && invalidDraft) ? next : null;
    if (!changed || invalidDraft || paused) return;
    if (closing) return flushRef.current();
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      flushRef.current();
    }, 300);
    return () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    };
  }, [arrivalDraft, closing, draft, editedTitle, invalidDraft, paused, timing.durationMinutes]);

  useEffect(() => {
    if (pendingDraft.current) return;
    savedDraft.current = item;
    setDraft(item);
    setArrivalDraft(null);
  }, [item]);

  function startTitleEdit(title: string) {
    initialLabel.current = title;
    setTitleDraft(title);
  }

  function commitTitle() {
    if (optionalTitle || editedTitle) setDraft((current) => ({ ...current, title: editedTitle }));
    setTitleDraft(null);
  }

  return {
    draft,
    setDraft,
    setArrivalDraft,
    transport,
    timing,
    errors: {
      invalidTime,
      invalidStay,
      outsideTrip,
      missingPlace,
      missingReservationTime,
      missingTransportArrival,
    },
    label: { titleDraft, setTitleDraft, optionalTitle, startTitleEdit, commitTitle },
  };
}

function changedItemFields(before: TripItem, after: TripItem): Partial<TripItem> {
  return {
    ...(before.type !== after.type ? { type: after.type } : {}),
    ...(before.title !== after.title ? { title: after.title } : {}),
    ...(before.details !== after.details ? { details: after.details } : {}),
    ...(before.dayId !== after.dayId ? { dayId: after.dayId } : {}),
    ...(before.startTime !== after.startTime ? { startTime: after.startTime } : {}),
    ...(before.timeChoice !== after.timeChoice ||
    before.dayId !== after.dayId ||
    before.startTime !== after.startTime ||
    before.lodging !== after.lodging
      ? { timeChoice: after.timeChoice ?? null }
      : {}),
    ...(before.durationMinutes !== after.durationMinutes
      ? { durationMinutes: after.durationMinutes }
      : {}),
    ...(before.place !== after.place ? { place: after.place } : {}),
    ...(before.reservation !== after.reservation ? { reservation: after.reservation } : {}),
    ...(before.lodging !== after.lodging ? { lodging: after.lodging } : {}),
    ...(before.transport !== after.transport ? { transport: after.transport } : {}),
    ...(before.travelMode !== after.travelMode ? { travelMode: after.travelMode } : {}),
  };
}
