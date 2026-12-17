import { useEffect, useEffectEvent, useMemo, useRef } from "react";
import type { MapAlternatives } from "~/components/alternatives/alternative-routes";
import { GohanLayer, useGohanLayer } from "~/components/gohan/Layer";
import { placeReferences } from "~/components/planner/planner-routes";
import type { GooglePlaceView } from "~/features/google/google";
import type { MapStop, MapTransport, RouteLeg } from "~/features/routing/route-legs";
import { useTripText } from "~/features/trip/language";
import { type MapEditActions, MapPlaceDetails } from "./MapPlaceDetails";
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
  AdvancedMarkerElement: typeof google.maps.marker.AdvancedMarkerElement;
  Polyline: typeof google.maps.Polyline;
};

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
  editActions,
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
  editActions: MapEditActions | null;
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
  const allItems = alternatives?.choices.length ? alternatives.items : undefined;
  const allPlaces = alternatives?.places;
  const boundsStops = comparison?.allStops ?? stops;
  const fitStops = useMemo(() => {
    if (!allItems || !allPlaces) return boundsStops;
    // Inactive options affect the initial bounds, never the normal map's marker numbering.
    const positions = new Map<string, GooglePlaceView>();
    for (const item of allItems) {
      for (const id of placeReferences(item)) {
        const place = allPlaces.get(id);
        if (place) positions.set(id, place);
      }
    }
    return [...positions.values()];
  }, [allItems, allPlaces, boundsStops]);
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
  const focusStops = useEffectEvent((map: google.maps.Map) => {
    if (selectedId && (editingPlace || transports.some((transport) => transport.id === selectedId)))
      return;
    const positions = [...fitStops, ...transportPositions];
    const first = positions[0];
    if (!first) return;
    if (positions.length === 1) {
      map.panTo({ lat: first.latitude, lng: first.longitude });
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    for (const stop of positions) bounds.extend({ lat: stop.latitude, lng: stop.longitude });
    map.fitBounds(bounds, 56);
  });

  const layer = useGohanLayer(comparing ? null : runtime, stops);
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
    focusStops(runtime.map);
    camera.current.fitted = true;
    camera.current.focused = true;
  }, [runtime, positionsKey, transportKey, comparing, camera]);

  useEffect(() => {
    if (!runtime || !destination || camera.current.focused) return;
    runtime.map.setCenter({ lat: destination.latitude, lng: destination.longitude });
    camera.current.focused = true;
  }, [runtime, destination, camera]);

  useEffect(() => {
    if (!runtime || !selectedId) return;
    const transport = transports.find((item) => item.id === selectedId);
    const points = editingPlace
      ? [editingPlace]
      : [transport?.from, transport?.to].filter((place): place is GooglePlaceView =>
          Boolean(place),
        );
    const first = points[0];
    if (!first) return;
    if (points.length === 1) runtime.map.panTo({ lat: first.latitude, lng: first.longitude });
    else {
      const bounds = new google.maps.LatLngBounds();
      for (const point of points) bounds.extend({ lat: point.latitude, lng: point.longitude });
      runtime.map.fitBounds(bounds, 56);
    }
    camera.current.focused = true;
  }, [runtime, selectedId, editingPlace, transports, camera]);

  useMapLines(runtime, routes);

  useEffect(() => {
    if (!runtime || !dayFocus || camera.current.dayFocus === dayFocus) return;
    const legs = routes.get(dayFocus.dayId) ?? [];
    const positions =
      legs.length > 0
        ? legs.flatMap((leg) =>
            leg.path.length > 0
              ? leg.path.map((point) => ({
                  latitude: point.lat,
                  longitude: point.lng,
                }))
              : [leg.from, leg.to],
          )
        : (dayRouteStops.get(dayFocus.dayId) ?? []);
    const first = positions[0];
    if (!first) return;
    camera.current.dayFocus = dayFocus;
    if (positions.length === 1) {
      runtime.map.panTo({ lat: first.latitude, lng: first.longitude });
    } else {
      const bounds = new google.maps.LatLngBounds();
      for (const point of positions) {
        bounds.extend({ lat: point.latitude, lng: point.longitude });
      }
      runtime.map.fitBounds(bounds, 56);
    }
    camera.current.focused = true;
  }, [runtime, routes, dayRouteStops, dayFocus, camera]);

  useTransportLines(runtime, transports, setError);

  const detailsRef = useRef<HTMLElement>(null);
  const restaurantUrl = layer?.gohan.selected?.url;
  const focusRestaurant = useEffectEvent((map: google.maps.Map) => {
    if (!layer?.gohan.selected) return;
    const restaurant = layer.gohan.selected;
    const host = hostRef.current;
    const panel = detailsRef.current;
    if (layer.pins && host && panel) {
      // A merged pin is at the itinerary stop, not necessarily at Gohan's coordinates.
      for (const [stop, badge] of layer.pins.badges) {
        if (badge.url !== restaurant.url) continue;
        const bounds = new google.maps.LatLngBounds();
        bounds.extend({ lat: stop.latitude, lng: stop.longitude });
        map.panToBounds(bounds, {
          top: 56,
          right: 40,
          bottom: host.clientHeight - panel.offsetTop + 16,
          left: 40,
        });
        return;
      }
    }
    // Standalone pins and search results may have no corresponding trip stop.
    map.panTo({ lat: restaurant.lat, lng: restaurant.lng });
  });
  useEffect(() => {
    if (!runtime || !restaurantUrl) return;
    focusRestaurant(runtime.map);
    camera.current.focused = true;
    camera.current.fitted = true;
  }, [runtime, restaurantUrl, camera]);

  return (
    <div className="map-shell">
      <section ref={hostRef} style={{ height: "100%" }} aria-label={text("tripMap")} />
      {layer ? <GohanLayer {...layer} /> : null}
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
          ref={detailsRef}
          placeId={selectedPlaceId}
          countryHint={
            (selectedPlaceId ? alternatives?.places.get(selectedPlaceId)?.countryCode : null) ??
            destination?.countryCode ??
            null
          }
          autoFocus={selectedId === null}
          editActions={editActions}
          onClose={() => onSelectPlace(null)}
        />
      ) : null}
      {error ? <div className="map-error">{text(error)}</div> : null}
    </div>
  );
}
