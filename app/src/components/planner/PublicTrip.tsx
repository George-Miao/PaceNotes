import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Brand } from "~/components/ui/Brand";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";
import { WebAccountLinks } from "~/components/ui/WebAccountLinks";
import type { PublicItinerary } from "~/features/collaboration/document";
import { useGooglePlaceViews } from "~/features/google/use-place-views";
import { usePreferredUiLanguage } from "~/features/trip/browser-language";
import { buildDayPlans } from "~/features/trip/day-plan";
import {
  TripLanguageProvider,
  UiLanguageProvider,
  useTripLanguage,
  useTripText,
} from "~/features/trip/language";
import { effectiveTripLanguage, type ItineraryItem } from "~/features/trip/model";
import { getPublicItinerary } from "~/features/trip/trip.functions";
import { DayLabel } from "./DayLabel";
import styles from "./PublicTrip.module.css";
import { placeReferences, usePlannerRoutes } from "./planner-routes";

const TripMap = lazy(() =>
  import("~/components/places/TripMap").then((m) => ({ default: m.TripMap })),
);
type View = PublicItinerary | "loading" | "private" | "unavailable";

/** Public pages never create a collaboration provider, Y.Doc, awareness or editor. */
export function PublicTrip({ tripId }: { tripId: string }) {
  const [view, setView] = useState<View>("loading");
  const uiLanguage = usePreferredUiLanguage();
  useEffect(() => {
    let controller: AbortController | undefined;
    let timer: number | undefined;
    let revision: string | undefined;
    let suspended = false;
    async function refresh(signal: AbortSignal) {
      try {
        const result = await getPublicItinerary({
          data: { id: tripId, ...(revision ? { revision } : {}) },
          signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
        });
        if (signal.aborted) return;
        // Sharing can resume without an edit. Request the full projection after a denial.
        revision = result?.revision;
        if (!result) setView("private");
        else if (result.itinerary) setView(result.itinerary);
      } catch {
        if (signal.aborted) return;
        // Never keep displaying a cached projection if access cannot be rechecked.
        revision = undefined;
        setView("unavailable");
      }
      timer = window.setTimeout(
        () => void refresh(signal),
        document.hidden || !revision ? 5_000 : 1_500,
      );
    }
    function pause() {
      controller?.abort();
      window.clearTimeout(timer);
      revision = undefined;
      setView("loading");
    }
    function reset() {
      pause();
      if (suspended) return;
      controller = new AbortController();
      void refresh(controller.signal);
    }
    function hide() {
      suspended = true;
      pause();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) {
        suspended = false;
        reset();
      }
    }
    reset();
    document.addEventListener("visibilitychange", reset);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      controller?.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", reset);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, [tripId]);
  const language = effectiveTripLanguage(
    uiLanguage,
    typeof view === "string" ? null : view.tripLanguage,
  );
  return (
    <UiLanguageProvider language={uiLanguage}>
      <TripLanguageProvider language={language}>
        <VisitorPage tripId={tripId} view={view} />
      </TripLanguageProvider>
    </UiLanguageProvider>
  );
}

function VisitorPage({ tripId, view }: { tripId: string; view: View }) {
  const text = useTripText();
  return (
    <main className={styles.page}>
      <header className="site-header">
        <Brand />
        <WebAccountLinks access="anonymous" returnTo={`/trips/${tripId}`} />
      </header>
      {typeof view === "string" ? (
        <section className="not-found" role="status">
          {view === "private"
            ? text("webSignInTrip")
            : view === "loading"
              ? text("loadingTrip")
              : text("syncUnavailable")}
        </section>
      ) : (
        <Itinerary view={view} />
      )}
    </main>
  );
}

function Itinerary({ view }: { view: PublicItinerary }) {
  const text = useTripText();
  const language = useTripLanguage();
  const [placeId, selectPlace] = useState<string | null>(null);
  const placeIds = useMemo(
    () => [view.destinationPlaceId, ...view.items.flatMap(placeReferences)],
    [view],
  );
  const { places, error } = useGooglePlaceViews(placeIds, language);
  const days = useMemo(
    () => buildDayPlans(view.items, view.days, view.calendarStartHour),
    [view.items, view.days, view.calendarStartHour],
  );
  const inbox = useMemo(() => view.items.filter((item) => item.dayId === null), [view]);
  // Only browser Google routes for public viewers: no anonymous MOTIS proxy access.
  const { stops, transports, routeData, routeLegs } = usePlannerRoutes(
    days,
    inbox,
    view.items,
    places,
    view,
    language,
    false,
  );
  const destination = places.get(view.destinationPlaceId);
  const title =
    view.title ||
    (destination?.displayName
      ? text("tripTo", { place: destination.displayName })
      : text("itinerary"));

  function entry(item: ItineraryItem, key: string, time: string | null) {
    const primaryPlace =
      item.place?.placeId ?? item.transport?.from?.placeId ?? item.transport?.to?.placeId;
    const label =
      item.title || (primaryPlace && places.get(primaryPlace)?.displayName) || text(item.type);
    const endpoints = [item.transport?.from, item.transport?.to]
      .map((place) => place && places.get(place.placeId)?.displayName)
      .filter(Boolean);
    return (
      <li key={key}>
        {time ? <time>{time} </time> : null}
        {primaryPlace ? (
          <button type="button" className="text-link" onClick={() => selectPlace(primaryPlace)}>
            {label}
          </button>
        ) : (
          <strong>{label}</strong>
        )}
        {endpoints.length ? <div>{endpoints.join(" → ")}</div> : null}
        {item.details ? <MarkdownPreview source={item.details} /> : null}
      </li>
    );
  }

  return (
    <div className={styles.split}>
      <section className={styles.itinerary} aria-label={text("itinerary")}>
        <h1>{title}</h1>
        <p>
          {text("webReadOnly")} · {view.timeZone}
        </p>
        {days.map(({ day, start, items, end }, dayIndex) => (
          <section key={day.id}>
            <h2>
              <DayLabel date={day.date} index={dayIndex} />
            </h2>
            {!start.length && !items.length && !end.length ? (
              <p>{text("noItems")}</p>
            ) : (
              <ol>
                {start.map((item) =>
                  entry(item, `${item.id}:start`, item.lodging?.leaveTimes[day.date] ?? null),
                )}
                {items.map((item) => entry(item, item.id, item.startTime))}
                {end.map((item) => entry(item, `${item.id}:end`, item.startTime))}
              </ol>
            )}
          </section>
        ))}
        {inbox.length ? (
          <section>
            <h2>{text("placesToVisit")}</h2>
            <ol>{inbox.map((item) => entry(item, item.id, item.startTime))}</ol>
          </section>
        ) : null}
      </section>
      <section className={styles.map} aria-label={text("map")}>
        {error ? <p role="status">{error}</p> : null}
        <Suspense fallback={<span className="spinner" />}>
          <TripMap
            tripId={null}
            destination={destination}
            stops={stops}
            transports={transports}
            routes={routeLegs}
            dayRouteStops={routeData.exportStops}
            dayFocus={null}
            selectedId={null}
            selectedPlaceId={placeId}
            editingPlace={undefined}
            onSelectPlace={selectPlace}
            editActions={null}
          />
        </Suspense>
      </section>
    </div>
  );
}
