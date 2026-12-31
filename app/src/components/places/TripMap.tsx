import { type ReactNode, useEffect, useEffectEvent, useMemo, useState } from "react";
import type { MapAlternatives } from "~/components/alternatives/alternative-routes";
import { GohanLayer, useGohanLayer } from "~/components/gohan/Layer";
import type { GooglePlaceView } from "~/features/google/google";
import type { MapStop, MapTransport, RouteLeg } from "~/features/routing/route-legs";
import { useTripText } from "~/features/trip/language";
import { type DrawerEditor, type MapEditActions, MapPlaceDetails } from "./MapPlaceDetails";
import type { createMapCamera } from "./map-camera";
import {
  AlternativeLines,
  type MapComparison,
  useComparisonLines,
  useMapLines,
  useTransportLines,
} from "./useMapLines";
import { useMapMarkers } from "./useMapMarkers";
import { useMapRuntime } from "./useMapRuntime";

export type MapRuntime = {
  map: google.maps.Map;
  camera: ReturnType<typeof createMapCamera>;
  AdvancedMarkerElement: typeof google.maps.marker.AdvancedMarkerElement;
  Polyline: typeof google.maps.Polyline;
};

function* routePoints(legs: RouteLeg[]) {
  for (const leg of legs) {
    if (leg.path.length) yield* leg.path;
    else {
      yield leg.from;
      yield leg.to;
    }
  }
}

export function TripMap({
  tripId,
  destination,
  stops,
  transports,
  routes,
  alternatives,
  comparison,
  dayRouteStops,
  dayFocus,
  selectedId,
  editingPlace,
  selectedPlaceId,
  stacked,
  editor = null,
  editActions,
  tools,
  search,
  onSelectPlace,
}: {
  tripId: string | null;
  destination: GooglePlaceView | undefined;
  stops: MapStop[];
  transports: MapTransport[];
  routes: ReadonlyMap<string, RouteLeg[]>;
  alternatives?: MapAlternatives;
  comparison?: MapComparison;
  dayRouteStops: ReadonlyMap<string, MapStop[]>;
  dayFocus: { dayId: string; serial: number } | null;
  selectedId: string | null;
  editingPlace: GooglePlaceView | undefined;
  selectedPlaceId: string | null;
  stacked: boolean;
  editor?: DrawerEditor | null;
  editActions: MapEditActions | null;
  tools?: ReactNode;
  search?: ReactNode;
  onSelectPlace: (placeId: string | null) => void;
}) {
  const text = useTripText();
  const comparing = comparison !== undefined;
  const { hostRef, runtime, camera, error, setError } = useMapRuntime(
    tripId,
    comparing,
    onSelectPlace,
  );
  useComparisonLines(runtime, comparison);
  const fitStops = comparison?.allStops ?? stops;
  const positionsKey = useMemo(
    () =>
      fitStops
        .map((stop) => `${stop.latitude},${stop.longitude}`)
        .sort()
        .join(";"),
    [fitStops],
  );
  const transportPositions = useMemo(
    () =>
      transports
        .flatMap((transport) => [transport.from, transport.to])
        .filter((place): place is GooglePlaceView => place !== null),
    [transports],
  );
  const transportKey = useMemo(
    () =>
      transportPositions
        .map((place) => `${place.latitude},${place.longitude}`)
        .sort()
        .join(";"),
    [transportPositions],
  );
  const focusStops = useEffectEvent(({ camera }: MapRuntime) => {
    if (selectedId && (editingPlace || transports.some((transport) => transport.id === selectedId)))
      return;
    camera.fit([...fitStops, ...transportPositions]);
  });

  const [details, setDetails] = useState<HTMLDivElement | null>(null);
  useEffect(() => runtime?.camera.observe(details), [runtime, details]);
  const layer = useGohanLayer(comparing ? null : runtime, stops, details);
  useMapMarkers({
    runtime,
    layer,
    hostRef,
    stops,
    comparing,
    selectedId,
    selectedPlaceId,
    onSelectPlace,
    setError,
  });

  useEffect(() => {
    if (!runtime || (!positionsKey && !transportKey) || (!comparing && camera.current.fitted))
      return;
    focusStops(runtime);
    camera.current.fitted = true;
    camera.current.focused = true;
  }, [runtime, positionsKey, transportKey, comparing, camera]);

  useEffect(() => {
    if (!runtime || !destination || camera.current.focused) return;
    runtime.camera.fit([destination]);
    camera.current.focused = true;
  }, [runtime, destination, camera]);

  const place =
    editingPlace ?? (selectedPlaceId && stops.find((s) => s.placeId === selectedPlaceId));
  const transport = selectedId && !place ? transports.find((item) => item.id === selectedId) : null;
  const first = place || transport?.from || transport?.to;
  const second = transport?.from ? transport.to : null;
  const lat = first?.latitude;
  const lng = first?.longitude;
  const endLat = second?.latitude;
  const endLng = second?.longitude;
  const waitingForDrawer = stacked && !details;
  useEffect(() => {
    if (!runtime || (!selectedId && !selectedPlaceId) || waitingForDrawer) return;
    if (lat === undefined || lng === undefined) return;
    const points = [{ lat, lng }];
    if (endLat !== undefined && endLng !== undefined) points.push({ lat: endLat, lng: endLng });
    runtime.camera.fit(points);
    camera.current.focused = true;
  }, [runtime, selectedId, selectedPlaceId, waitingForDrawer, lat, lng, endLat, endLng, camera]);

  useMapLines(runtime, routes);

  useEffect(() => {
    if (!runtime || !dayFocus || camera.current.dayFocus === dayFocus) return;
    const legs = routes.get(dayFocus.dayId) ?? [];
    const stops = dayRouteStops.get(dayFocus.dayId);
    if (legs.length) runtime.camera.fit(routePoints(legs));
    else if (stops?.length) runtime.camera.fit(stops);
    else return;
    camera.current.dayFocus = dayFocus;
    camera.current.focused = true;
  }, [runtime, routes, dayRouteStops, dayFocus, camera]);

  useTransportLines(runtime, transports, setError);

  const restaurantUrl = layer?.gohan.selected?.url;
  const focusRestaurant = useEffectEvent(({ camera }: MapRuntime) => {
    const restaurant = layer?.gohan.selected;
    if (!restaurant) return;
    // Merged pins use the itinerary stop, not necessarily Gohan's coordinates.
    if (layer.pins) {
      for (const [stop, badge] of layer.pins.badges) {
        if (badge.url !== restaurant.url) continue;
        camera.fit([stop]);
        return;
      }
    }
    camera.fit([restaurant]);
  });
  useEffect(() => {
    if (!runtime || !restaurantUrl || !details) return;
    focusRestaurant(runtime);
    camera.current.focused = true;
    camera.current.fitted = true;
  }, [runtime, restaurantUrl, camera, details]);

  return (
    <div className="map-shell">
      <section ref={hostRef} style={{ height: "100%" }} aria-label={text("tripMap")} />
      {tools || layer ? (
        <div className="map-search-tools">
          <div className="map-tool-buttons">
            {layer && <GohanLayer {...layer} />}
            {tools}
          </div>
          {search && <div className="map-global-search">{search}</div>}
        </div>
      ) : null}
      {runtime && alternatives?.choices.length ? (
        <AlternativeLines
          runtime={runtime}
          input={alternatives}
          routes={routes}
          transports={transports}
        />
      ) : null}
      {selectedPlaceId || !comparing ? (
        <MapPlaceDetails
          ref={setDetails}
          placeId={selectedPlaceId}
          countryHint={
            (selectedPlaceId ? alternatives?.places.get(selectedPlaceId)?.countryCode : null) ??
            destination?.countryCode ??
            null
          }
          stacked={stacked}
          editor={editor}
          autoFocus={selectedId === null || !!editor}
          editActions={editActions}
          onClose={() => onSelectPlace(null)}
        />
      ) : null}
      {error ? <div className="map-error">{text(error)}</div> : null}
    </div>
  );
}
