import { lazy, type ReactNode, Suspense, useRef, useState } from "react";
import { FieldError } from "~/components/ui/FieldError";
import { useGohan } from "~/features/gohan/context";
import type { GooglePlaceSelection } from "~/features/google/google";
import { useTripText } from "~/features/trip/language";
import { addDateDays } from "~/features/trip/temporal";
import { GooglePlacePicker } from "./GooglePlacePicker";
import styles from "./Search.module.css";

const Picker = lazy(() => import("~/components/gohan/Picker"));

type PlaceSchedule =
  | {
      type: "reservation";
      date: string;
      startTime: string;
      onStartTimeChange: (startTime: string) => void;
    }
  | {
      type: "lodging";
      checkInDate: string;
      checkOutDate: string;
      onCheckInDateChange: (date: string) => void;
      onCheckOutDateChange: (date: string) => void;
    };

export function PlaceSearch({
  bias,
  title,
  scope,
  schedule,
  onAdd,
}: {
  bias?: { latitude: number; longitude: number } | undefined;
  title: string;
  scope?: ReactNode;
  schedule?: PlaceSchedule;
  onAdd: (place: GooglePlaceSelection, gohanUrl?: string) => Promise<void>;
}) {
  const text = useTripText();
  const gohan = useGohan();
  const browse = gohan && schedule?.type !== "lodging";
  const pending = useRef(false);
  const [selectedPlace, setSelectedPlace] = useState<{
    place: GooglePlaceSelection;
    link: string | undefined;
    generation: number | undefined;
  } | null>(null);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (selectedPlace?.link && selectedPlace.generation !== gohan?.generation) setSelectedPlace(null);

  const add = async (place: GooglePlaceSelection, link?: string) => {
    if (pending.current) return;
    setError(null);
    pending.current = true;
    setPlacing(true);
    try {
      await onAdd(place, link);
    } catch {
      setError(text("couldNotAddPlace"));
    } finally {
      pending.current = false;
      setPlacing(false);
    }
  };

  const save = async () => {
    if (!selectedPlace) {
      setError(text("choosePlace"));
      return;
    }
    if (schedule?.type === "reservation" && !schedule.startTime) {
      setError(text("chooseDateTime"));
      return;
    }
    if (
      schedule?.type === "lodging" &&
      (!schedule.checkInDate ||
        !schedule.checkOutDate ||
        schedule.checkOutDate <= schedule.checkInDate)
    ) {
      setError(text("checkoutAfterCheckin"));
      return;
    }
    await add(selectedPlace.place, selectedPlace.link);
  };

  const select = (place: GooglePlaceSelection, link?: string) => {
    setError(null);
    if (schedule) setSelectedPlace({ place, link, generation: gohan?.generation });
    else void add(place, link);
  };
  const google = (
    <GooglePlacePicker autoFocus label={text("searchGooglePlaces")} bias={bias} onSelect={select} />
  );

  return (
    <section
      className={`place-search ${styles.search}`}
      role={browse ? "dialog" : undefined}
      aria-labelledby="place-search-title"
      aria-busy={placing}
      data-gohan-picking={gohan?.pick ? "" : undefined}
    >
      <div className="section-heading">
        <h2 id="place-search-title">{title}</h2>
        {!browse && <span>{text("googlePlaces")}</span>}
      </div>
      {scope}
      {schedule?.type === "reservation" ? (
        <div className={styles.schedule}>
          <label className="field">
            <span>{text("date")}</span>
            <input type="date" required readOnly value={schedule.date} />
          </label>
          <label className="field">
            <span>{text("startTime")}</span>
            <input
              type="time"
              required
              value={schedule.startTime}
              onChange={(event) => schedule.onStartTimeChange(event.target.value)}
            />
          </label>
        </div>
      ) : schedule?.type === "lodging" ? (
        <div className={styles.schedule}>
          <label className="field">
            <span>{text("checkInDate")}</span>
            <input
              type="date"
              required
              value={schedule.checkInDate}
              onChange={(event) => schedule.onCheckInDateChange(event.target.value)}
            />
          </label>
          <label className="field">
            <span>{text("checkOutDate")}</span>
            <input
              type="date"
              required
              min={nextDate(schedule.checkInDate)}
              value={schedule.checkOutDate}
              onChange={(event) => schedule.onCheckOutDateChange(event.target.value)}
            />
          </label>
        </div>
      ) : null}
      <div inert={placing}>
        {browse ? (
          <Suspense fallback={<span className="spinner" />}>
            <Picker
              gohan={gohan}
              selected={selectedPlace}
              onPick={select}
              onReset={() => {
                setError(null);
                setSelectedPlace(null);
              }}
            >
              {google}
            </Picker>
          </Suspense>
        ) : (
          google
        )}
      </div>
      {schedule ? (
        <div className={styles.actions}>
          <button type="button" className="primary-button" disabled={placing} onClick={save}>
            {schedule.type === "reservation" ? text("addReservation") : text("addLodging")}
          </button>
        </div>
      ) : null}
      {placing ? <p role="status">{text("checkingPlacement")}</p> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </section>
  );
}

function nextDate(date: string): string | undefined {
  if (!date) return undefined;
  try {
    return addDateDays(date, 1);
  } catch {
    return undefined;
  }
}
