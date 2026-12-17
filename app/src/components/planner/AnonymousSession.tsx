import { useEffect, useMemo, useState } from "react";
import { noChoices, useAlternatives } from "~/components/alternatives/useAlternatives";
import { Brand } from "~/components/ui/Brand";
import { WebAccountLinks } from "~/components/ui/WebAccountLinks";
import type { PublicItinerary } from "~/features/collaboration/document";
import { projectTrip } from "~/features/trip/alternatives";
import { usePreferredUiLanguage } from "~/features/trip/browser-language";
import {
  TripLanguageProvider,
  UiLanguageProvider,
  useTripLanguage,
  useTripText,
} from "~/features/trip/language";
import { effectiveTripLanguage, type TripItem } from "~/features/trip/model";
import { getPublicItinerary } from "~/features/trip/trip.functions";
import { PlanLayout } from "./PlanLayout";
import { usePlanAlternatives } from "./usePlannerAlternatives";
import { type PlannerPlan, usePlanData } from "./usePlannerData";
import { usePlannerView } from "./usePlannerView";

type View = PublicItinerary | "loading" | "private" | "unavailable";

/** Public pages never create a collaboration provider, Y.Doc, awareness or editor. */
export function AnonymousSession({ tripId }: { tripId: string }) {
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
  // Retain the visitor's option choices while access is rechecked, but not the content.
  const choices = typeof view === "string" ? noChoices : (view.choices ?? noChoices);
  const alternatives = useAlternatives(choices, view === "loading");
  return (
    <UiLanguageProvider language={uiLanguage}>
      {typeof view === "string" ? (
        <AccessStatus tripId={tripId} status={view} />
      ) : (
        <TripLanguageProvider language={effectiveTripLanguage(uiLanguage, view.tripLanguage)}>
          <ReadOnlyPlan tripId={tripId} view={view} alternatives={alternatives} />
        </TripLanguageProvider>
      )}
    </UiLanguageProvider>
  );
}

function AccessStatus({
  tripId,
  status,
}: {
  tripId: string;
  status: Exclude<View, PublicItinerary>;
}) {
  const text = useTripText();
  return (
    <main>
      <header className="site-header">
        <Brand />
        <WebAccountLinks access="anonymous" returnTo={`/trips/${tripId}`} />
      </header>
      <section className="not-found" role="status">
        {status === "private"
          ? text("webSignInTrip")
          : status === "loading"
            ? text("loadingTrip")
            : text("syncUnavailable")}
      </section>
    </main>
  );
}

function ReadOnlyPlan({
  tripId,
  view,
  alternatives,
}: {
  tripId: string;
  view: PublicItinerary;
  alternatives: ReturnType<typeof useAlternatives>;
}) {
  const text = useTripText();
  const tripLanguage = useTripLanguage();
  const { displayed } = alternatives;
  const canonicalSnapshot = useMemo(() => {
    const items: Record<string, TripItem> = Object.create(null);
    const order: string[] = [];
    for (const item of view.items) {
      items[item.id] = { ...item, reservation: null };
      order.push(item.id);
    }
    return {
      id: tripId,
      days: view.days,
      timeZone: view.timeZone,
      calendarStartHour: view.calendarStartHour,
      distanceUnit: view.distanceUnit,
      destination: { placeId: view.destinationPlaceId },
      choices: view.choices ?? noChoices,
      items,
      order,
    };
  }, [tripId, view]);
  const { snapshot, owners } = useMemo(() => {
    const owners = new Map<string, string>();
    return { snapshot: projectTrip(canonicalSnapshot, displayed, owners), owners };
  }, [canonicalSnapshot, displayed]);
  const trip: PlannerPlan = {
    canonicalSnapshot,
    snapshot,
    choices: canonicalSnapshot.choices,
    displayed,
    owners,
    tripLanguage,
    text,
  };
  const planner = usePlannerView(snapshot);
  const data = usePlanData(trip, planner.selection.selected, false);
  const routes = usePlanAlternatives(trip, alternatives, data, planner.selection.closeEditor, null);
  const destination = data.placeViews.get(view.destinationPlaceId)?.displayName;
  const title =
    view.title || (destination ? text("tripTo", { place: destination }) : text("itinerary"));
  return (
    <PlanLayout
      trip={trip}
      title={title}
      planner={planner}
      data={data}
      alternatives={routes}
      editing={null}
    />
  );
}
