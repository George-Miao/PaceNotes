import { Icon } from "@iconify/react";
import gitBranchIcon from "@iconify-icons/lucide/git-branch";
import { lazy, type ReactNode, Suspense, useEffect, useMemo, useState } from "react";
import {
  type AlternativeActions,
  type AlternativePanel,
  ChoiceNotice,
  ChoiceSelector,
} from "~/components/alternatives/AlternativeControls";
import {
  noChoices,
  selectorsForDay,
  useAlternatives,
} from "~/components/alternatives/useAlternatives";
import { mapEntry } from "~/components/places/map-hover";
import { Brand } from "~/components/ui/Brand";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";
import { WebAccountLinks } from "~/components/ui/WebAccountLinks";
import type { PublicItinerary } from "~/features/collaboration/document";
import { useGooglePlaceViews } from "~/features/google/use-place-views";
import { projectItems } from "~/features/trip/alternatives";
import { usePreferredUiLanguage } from "~/features/trip/browser-language";
import { buildDayPlans, type DayPlan } from "~/features/trip/day-plan";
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
const AlternativeManager = lazy(() => import("~/components/alternatives/AlternativeManager"));
const AlternativeComparison = lazy(() => import("~/components/alternatives/AlternativeComparison"));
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
  // During a visibility recheck, retain route IDs but unmount all itinerary content.
  const choices = typeof view === "string" ? noChoices : (view.choices ?? noChoices);
  const { displayed, show, changed, showSelected } = useAlternatives(choices, view === "loading");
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
        <Itinerary
          view={view}
          choices={choices}
          displayed={displayed}
          show={show}
          showSelected={choices.length && changed ? showSelected : null}
        />
      )}
    </main>
  );
}

function Itinerary({
  view,
  choices,
  displayed,
  show,
  showSelected,
}: Pick<AlternativeActions, "choices" | "displayed" | "show"> & {
  view: PublicItinerary;
  showSelected: (() => void) | null;
}) {
  const text = useTripText();
  const language = useTripLanguage();
  const [placeId, selectPlace] = useState<string | null>(null);
  const [panel, setPanel] = useState<AlternativePanel | null>(null);
  const actions: AlternativeActions = { choices, displayed, show, open: setPanel };
  const items = useMemo(
    () => (choices.length ? projectItems(view.items, choices, displayed) : view.items),
    [view.items, choices, displayed],
  );
  const placeIds = useMemo(
    () => [view.destinationPlaceId, ...view.items.flatMap(placeReferences)],
    [view],
  );
  const { places, error } = useGooglePlaceViews(placeIds, language);
  const days = useMemo(
    () => buildDayPlans(items, view.days, view.calendarStartHour),
    [items, view.days, view.calendarStartHour],
  );
  const inbox = useMemo(() => items.filter((item) => item.dayId === null), [items]);
  // Only browser Google routes for public viewers: no anonymous MOTIS proxy access.
  const { stops, transports, routeData, routeLegs } = usePlannerRoutes(
    days,
    inbox,
    items,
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

  function entry(item: ItineraryItem, key: string, time: string | null, selectors?: ReactNode) {
    const primaryPlace =
      item.place?.placeId ?? item.transport?.from?.placeId ?? item.transport?.to?.placeId;
    const label =
      item.title || (primaryPlace && places.get(primaryPlace)?.displayName) || text(item.type);
    const endpoints = [item.transport?.from, item.transport?.to]
      .map((place) => place && places.get(place.placeId)?.displayName)
      .filter(Boolean);
    return (
      <li key={key} {...mapEntry(item)}>
        {selectors}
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

  function daySection({ day, start, items, end }: DayPlan, index: number) {
    const slots = choices.length
      ? selectorsForDay(
          start.length || end.length ? [...start, ...items, ...end] : items,
          day.id,
          choices,
          displayed,
          view.items,
        )
      : null;
    function selectors(id: string) {
      const group = slots?.get(id);
      if (!group) return null;
      // A stay can appear both at the start and the end of the same day.
      slots?.delete(id);
      return group.map((choice) => (
        <ChoiceSelector key={choice.id} choice={choice} actions={actions} dayId={day.id} />
      ));
    }
    const empty = !start.length && !items.length && !end.length;
    return (
      <section key={day.id}>
        <h2>
          <DayLabel date={day.date} index={index} />
        </h2>
        {empty ? null : (
          <ol>
            {start.map((item) =>
              entry(
                item,
                `${item.id}:start`,
                item.lodging?.leaveTimes[day.date] ?? null,
                selectors(item.id),
              ),
            )}
            {items.map((item) => entry(item, item.id, item.startTime, selectors(item.id)))}
            {end.map((item) => entry(item, `${item.id}:end`, item.startTime, selectors(item.id)))}
          </ol>
        )}
        {selectors("")}
        {empty ? <p>{text("noItems")}</p> : null}
      </section>
    );
  }

  return (
    <div className={styles.split} data-map-scope>
      <section className={styles.itinerary} aria-label={text("itinerary")}>
        <h1>{title}</h1>
        <div className={styles.summary}>
          <span>
            {text("webReadOnly")} · {view.timeZone}
          </span>
          {choices.length ? (
            <button
              type="button"
              className="secondary-button"
              aria-haspopup="dialog"
              onClick={() => setPanel({ kind: "list" })}
            >
              <Icon icon={gitBranchIcon} aria-hidden="true" />
              {text("alternatives")}
            </button>
          ) : null}
        </div>
        {showSelected ? <ChoiceNotice show={showSelected} /> : null}
        {days.map(daySection)}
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
            alternatives={{
              items: view.items,
              choices,
              displayed,
              days: view.days,
              calendarStartHour: view.calendarStartHour,
              timeZone: view.timeZone,
              places,
              anonymous: true,
            }}
            dayFocus={null}
            selectedId={null}
            selectedPlaceId={placeId}
            editingPlace={undefined}
            onSelectPlace={selectPlace}
            editActions={null}
          />
        </Suspense>
      </section>
      {panel && choices.length ? (
        <Suspense fallback={null}>
          {panel.kind === "compare" ? (
            <AlternativeComparison
              actions={actions}
              choiceId={panel.choiceId}
              items={view.items}
              days={view.days}
              timeZone={view.timeZone}
              calendarStartHour={view.calendarStartHour}
              places={places}
              close={() => setPanel(null)}
              anonymous
            />
          ) : (
            <AlternativeManager
              actions={actions}
              panel={panel}
              items={view.items}
              days={view.days}
              places={places}
              close={() => setPanel(null)}
            />
          )}
        </Suspense>
      ) : null}
    </div>
  );
}
