import { lazy, useMemo } from "react";
import { noChoices, useAlternatives } from "~/components/alternatives/useAlternatives";
import type { OfflineMap } from "~/features/offline/map";
import type { RouteLeg } from "~/features/routing/route-legs";
import { projectTrip } from "~/features/trip/alternatives";
import { useTripLanguage, useTripText } from "~/features/trip/language";
import type { TripSnapshot } from "~/features/trip/model";
import { PlannerFrame } from "./PlanLayout";
import { usePlannerStops } from "./planner-routes";
import { SavedMapPanel } from "./SavedMap";
import { usePlanAlternatives } from "./usePlannerAlternatives";
import { type PlannerPlan, usePlanEntries } from "./usePlannerData";
import { usePlannerView } from "./usePlannerView";

const ReadOnlyLedger = lazy(() =>
  import("~/components/expenses/Ledger").then(({ ReadOnlyLedger }) => ({
    default: ReadOnlyLedger,
  })),
);

const routeLegs = new Map<string, RouteLeg[]>();

export function OfflinePlanner({
  snapshot: canonicalSnapshot,
  map,
}: {
  snapshot: TripSnapshot;
  map: OfflineMap | null;
}) {
  const text = useTripText();
  const choices = canonicalSnapshot.choices ?? noChoices;
  const alternatives = useAlternatives(choices);
  const { displayed } = alternatives;
  const { snapshot, owners } = useMemo(() => {
    const owners = new Map<string, string>();
    return { snapshot: projectTrip(canonicalSnapshot, displayed, owners), owners };
  }, [canonicalSnapshot, displayed]);
  const trip: PlannerPlan = {
    offline: true,
    canonicalSnapshot,
    snapshot,
    choices,
    displayed,
    owners,
    tripLanguage: useTripLanguage(),
    text,
  };
  const planner = usePlannerView(snapshot);
  const placeViews = useMemo(() => new Map(map?.places.map((p) => [p.placeId, p])), [map]);
  const entries = usePlanEntries(trip);
  const { stops, stopsByPlace, routeData } = usePlannerStops(
    entries.dayPlans,
    entries.inboxItems,
    placeViews,
    snapshot,
    trip.tripLanguage,
  );
  const data = {
    ...entries,
    placeViews,
    stops,
    stopsByPlace,
    routeLegs,
    ...(map && { routeData }),
  };
  const routes = usePlanAlternatives(trip, alternatives, data, planner.selection, null);
  return (
    <PlannerFrame
      trip={trip}
      title={snapshot.title || text("itinerary")}
      data={data}
      planner={planner}
      editing={null}
      alternatives={routes}
      mapPanel={map && <SavedMapPanel map={map} trip={trip} planner={planner} data={data} />}
    >
      {planner.navigation.plannerContent === "expenses" && (
        <ReadOnlyLedger snapshot={canonicalSnapshot} />
      )}
    </PlannerFrame>
  );
}
