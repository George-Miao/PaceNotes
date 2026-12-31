import { lazy, Suspense, useMemo } from "react";
import type { OfflineMap } from "~/features/offline/map";
import type { MapStop } from "~/features/routing/model";
import { placeReferences } from "./planner-routes";
import type { PlanContent, PlannerPlan } from "./usePlannerData";
import type { PlannerView } from "./usePlannerView";

const TileMap = lazy(() => import("~/components/places/OfflineMap"));

export function SavedMapPanel({
  map,
  planner,
  data,
  trip,
}: {
  map: OfflineMap;
  planner: PlannerView;
  data: Pick<PlanContent, "routeData" | "placeViews"> & { stops: MapStop[] };
  trip: PlannerPlan;
}) {
  const { mapPlaceId, mapDayFocus, setMapPlaceId } = planner.map;
  const { selected, closeEditor } = planner.selection;
  const { routeData, placeViews } = data;
  const available = useMemo(
    () => (trip.offline ? placeViews : new Map(map.places.map((p) => [p.placeId, p]))),
    [map, trip.offline, placeViews],
  );
  const stops = useMemo(
    () => (trip.offline ? data.stops : data.stops.filter((stop) => available.has(stop.placeId))),
    [data.stops, available, trip.offline],
  );
  const focus = useMemo(() => {
    if (mapPlaceId) {
      const place = available.get(mapPlaceId);
      return place ? [place] : null;
    }
    if (mapDayFocus) {
      const day = routeData?.exportStops.get(mapDayFocus.dayId);
      return day?.filter((stop) => available.has(stop.placeId)) ?? null;
    }
    if (selected?.transport)
      return placeReferences(selected).flatMap((id) => available.get(id) ?? []);
    return null;
  }, [mapPlaceId, mapDayFocus, selected, routeData, available]);
  if (planner.display.view === "list") return null;
  return (
    <section className="map-panel" aria-label={trip.text("map")}>
      <Suspense
        fallback={
          <div className="map-shell">
            <span className="spinner" />
          </div>
        }
      >
        <TileMap
          map={map}
          stops={stops}
          destination={available.get(trip.snapshot.destination.placeId) ?? map.places[0]}
          focus={focus}
          selectedPlaceId={mapPlaceId}
          onSelect={({ placeId }) => {
            closeEditor();
            setMapPlaceId(placeId === mapPlaceId ? null : placeId);
          }}
        />
      </Suspense>
    </section>
  );
}
