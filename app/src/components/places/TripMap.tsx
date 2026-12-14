import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { z } from "zod";
import type { MapAlternatives } from "~/components/alternatives/alternative-routes";
import { placeReferences } from "~/components/planner/planner-routes";
import { readPublicConfig } from "~/features/config/public-config";
import { type GooglePlaceView, loadMapsLibrary, loadMarkerLibrary } from "~/features/google/google";
import type { MapStop, MapTransport, RouteLeg } from "~/features/routing/route-legs";
import { useTripLanguage, useTripText } from "~/features/trip/language";
import { type MapEditActions, MapPlaceDetails } from "./MapPlaceDetails";
import {
  AlternativeLines,
  type MapComparison,
  useComparisonLines,
  useMapLines,
  useTransportLines,
} from "./useMapLines";
import { useMapMarkers } from "./useMapMarkers";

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
  const language = useTripLanguage();
  const text = useTripText();
  const hostRef = useRef<HTMLDivElement>(null);
  const hasFocused = useRef(false);
  const hasFittedTrip = useRef(false);
  const handledDayFocus = useRef<{ key: string; runtime: MapRuntime } | null>(null);
  const [runtime, setRuntime] = useState<MapRuntime | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selectPlace = useEffectEvent(onSelectPlace);
  const comparing = comparison !== undefined;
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

  useEffect(() => {
    let disposed = false;
    let map: google.maps.Map | undefined;
    const host = hostRef.current;
    const initialize = async () => {
      if (!host) return;
      try {
        const [{ Map: GoogleMap, Polyline }, { AdvancedMarkerElement }] = await Promise.all([
          loadMapsLibrary(language),
          loadMarkerLibrary(language),
        ]);
        if (disposed) return;
        const mapId = readPublicConfig().googleMapId;
        if (!mapId) throw new Error("GOOGLE_MAP_ID is required");
        const savedViewport = tripId ? readMapViewport(tripId) : null;
        map = new GoogleMap(host, {
          zoom: savedViewport?.zoom ?? 12,
          ...(savedViewport
            ? {
                center: {
                  lat: savedViewport.latitude,
                  lng: savedViewport.longitude,
                },
              }
            : {}),
          mapId,
          gestureHandling: "greedy",
          clickableIcons: true,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
        });
        map.addListener(
          "click",
          (event: google.maps.MapMouseEvent | google.maps.IconMouseEvent) => {
            if ("placeId" in event && event.placeId) {
              event.stop();
              selectPlace(event.placeId);
            } else {
              selectPlace(null);
            }
          },
        );
        if (tripId) {
          map.addListener("idle", () => {
            const center = map?.getCenter();
            const zoom = map?.getZoom();
            if (!center || zoom === undefined) return;
            saveMapViewport(tripId, { latitude: center.lat(), longitude: center.lng(), zoom });
          });
        }
        hasFocused.current = savedViewport !== null;
        hasFittedTrip.current = savedViewport !== null;
        setRuntime({ map, AdvancedMarkerElement, Polyline });
      } catch (cause) {
        if (!disposed) setError(cause instanceof Error ? cause.message : text("mapUnavailable"));
      }
    };
    void initialize();
    return () => {
      disposed = true;
      if (map) google.maps.event.clearInstanceListeners(map);
      host?.replaceChildren();
    };
  }, [language, text, tripId]);

  useMapMarkers({
    runtime,
    hostRef,
    stops,
    comparing,
    selectedId,
    selectedPlaceId,
    onSelectPlace,
    setError,
  });

  useEffect(() => {
    if (!runtime || (!positionsKey && !transportKey) || (!comparing && hasFittedTrip.current))
      return;
    focusStops(runtime.map);
    hasFittedTrip.current = true;
    hasFocused.current = true;
  }, [runtime, positionsKey, transportKey, comparing]);

  useEffect(() => {
    if (!runtime || !destination || hasFocused.current) return;
    runtime.map.setCenter({ lat: destination.latitude, lng: destination.longitude });
    hasFocused.current = true;
  }, [runtime, destination]);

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
    hasFocused.current = true;
  }, [runtime, selectedId, editingPlace, transports]);

  useMapLines(runtime, routes);

  useEffect(() => {
    if (!runtime || !dayFocus) return;
    const focusKey = `${dayFocus.dayId}:${dayFocus.serial}`;
    if (handledDayFocus.current?.runtime === runtime && handledDayFocus.current.key === focusKey)
      return;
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
    handledDayFocus.current = { key: focusKey, runtime };
    if (positions.length === 1) {
      runtime.map.panTo({ lat: first.latitude, lng: first.longitude });
    } else {
      const bounds = new google.maps.LatLngBounds();
      for (const point of positions) {
        bounds.extend({ lat: point.latitude, lng: point.longitude });
      }
      runtime.map.fitBounds(bounds, 56);
    }
    hasFocused.current = true;
  }, [runtime, routes, dayRouteStops, dayFocus]);

  useTransportLines(runtime, transports, setError);

  return (
    <div className="map-shell">
      <section ref={hostRef} className="map-canvas" aria-label={text("tripMap")} />
      {runtime && alternatives?.choices.length ? (
        <AlternativeLines
          runtime={runtime}
          input={alternatives}
          routes={routes}
          transports={transports}
        />
      ) : null}
      {selectedPlaceId ? (
        <MapPlaceDetails
          placeId={selectedPlaceId}
          autoFocus={selectedId === null}
          editActions={editActions}
          onClose={() => onSelectPlace(null)}
        />
      ) : null}
      {error ? (
        <div className="map-error">
          <strong>{text("mapUnavailable")}</strong>
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}

const mapViewportSchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    zoom: z.number().finite().min(0).max(30),
  })
  .strict();

type MapViewport = z.infer<typeof mapViewportSchema>;

function mapViewportKey(tripId: string): string {
  return `pacenotes-map-viewport-${tripId}`;
}

function readMapViewport(tripId: string): MapViewport | null {
  try {
    const stored = localStorage.getItem(mapViewportKey(tripId));
    if (!stored) return null;
    const parsed = mapViewportSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function saveMapViewport(tripId: string, viewport: MapViewport): void {
  const parsed = mapViewportSchema.safeParse(viewport);
  if (!parsed.success) return;
  try {
    localStorage.setItem(mapViewportKey(tripId), JSON.stringify(parsed.data));
  } catch {
    return;
  }
}
