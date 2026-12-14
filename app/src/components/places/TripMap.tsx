import { MarkerClusterer, type Renderer } from "@googlemaps/markerclusterer";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { z } from "zod";
import {
  type MapAlternatives,
  useAlternativeLines,
} from "~/components/alternatives/alternative-routes";
import { placeReferences } from "~/components/planner/planner-routes";
import { readPublicConfig } from "~/features/config/public-config";
import { type GooglePlaceView, loadMapsLibrary, loadMarkerLibrary } from "~/features/google/google";
import type { MapStop, MapTransport, RouteLeg } from "~/features/routing/route-legs";
import { useTripLanguage, useTripText } from "~/features/trip/language";
import { type MapEditActions, MapPlaceDetails } from "./MapPlaceDetails";
import { watchMapHover } from "./map-hover";
import { type ComparisonLine, legPath, type MapLine } from "./route-lines";
import styles from "./TripMap.module.css";

type MapRuntime = {
  map: google.maps.Map;
  AdvancedMarkerElement: typeof google.maps.marker.AdvancedMarkerElement;
  Polyline: typeof google.maps.Polyline;
};

type MapPin = {
  button: HTMLButtonElement;
  marker: google.maps.marker.AdvancedMarkerElement;
};

type MapComparison = {
  lines: ComparisonLine[];
  hidden: ReadonlySet<number>;
  highlighted: number | null;
  allStops: MapStop[];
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
  const markerPins = useRef(new Map<string, MapPin>());
  const routePolylines = useRef(
    new Map<string, { legs: RouteLeg[]; polylines: google.maps.Polyline[] }>(),
  );
  const routeRuntime = useRef<MapRuntime | null>(null);
  const handledDayFocus = useRef<{ key: string; runtime: MapRuntime } | null>(null);
  const [runtime, setRuntime] = useState<MapRuntime | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selectPlace = useEffectEvent(onSelectPlace);
  const isStopSelected = useEffectEvent(
    (stop: MapStop) => stop.id === selectedId || stop.placeId === selectedPlaceId,
  );
  const markerStops = stops;
  const comparing = comparison !== undefined;
  useComparisonLines(runtime, comparison);
  const allItems = alternatives?.choices.length ? alternatives.items : undefined;
  const allPlaces = alternatives?.places;
  const boundsStops = comparison?.allStops ?? markerStops;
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

  useEffect(() => {
    const host = hostRef.current;
    if (!runtime || !host) return;
    const { map, AdvancedMarkerElement } = runtime;
    const pins = markerPins.current;
    const listeners: google.maps.MapsEventListener[] = [];
    const markers: google.maps.marker.AdvancedMarkerElement[] = [];
    const stopsByMarker = new WeakMap<object, MapStop>();
    const stacks = new Map<string, () => void>();
    let hovered: string[] = [];
    let clusterer: MarkerClusterer | undefined;
    try {
      for (const stop of markerStops) {
        const markerContent = document.createElement("button");
        markerContent.type = "button";
        markerContent.className = comparing ? `${styles.comparisonStop}` : "map-number-marker";
        markerContent.classList.toggle("is-selected", isStopSelected(stop));
        markerContent.style.setProperty("--marker-color", stop.color);
        if (comparing) {
          markerContent.setAttribute("aria-label", stop.label);
        } else {
          markerContent.style.setProperty("--marker-text-color", stop.textColor);
          const label = document.createElement("span");
          label.textContent = String(stop.index);
          markerContent.append(label);
          markerContent.setAttribute(
            "aria-label",
            text("stopLabel", { index: stop.index, label: stop.label }),
          );
        }
        markerContent.addEventListener("click", (event) => {
          event.stopPropagation();
          selectPlace(stop.placeId);
        });
        const marker = new AdvancedMarkerElement({
          map,
          position: { lat: stop.latitude, lng: stop.longitude },
          title: stop.label,
          content: markerContent,
        });
        markers.push(marker);
        pins.set(stop.placeId, { button: markerContent, marker });
        stopsByMarker.set(marker, stop);
        listeners.push(marker.addListener("click", () => selectPlace(stop.placeId)));
      }
      if (!comparing && markers.length > 0) {
        const renderer: Renderer = {
          render: ({ count, markers: clusterMarkers, position }, _stats, clusterMap) => {
            const clusterStops: MapStop[] = [];
            for (const marker of clusterMarkers) {
              const stop = stopsByMarker.get(marker);
              if (stop) clusterStops.push(stop);
            }
            const stack = document.createElement("div");
            stack.className = "map-marker-stack";
            const marker = new AdvancedMarkerElement({
              map: clusterMap,
              position,
              title: clusterStops
                .map((stop) => text("stopLabel", { index: stop.index, label: stop.label }))
                .join(", "),
              content: stack,
            });
            const refresh = () => {
              const active = renderStack(stack, clusterStops, count, hovered);
              marker.zIndex = active ? hoverZIndex : 1000 + count;
            };
            for (const stop of clusterStops) stacks.set(stop.placeId, refresh);
            refresh();
            return marker;
          },
        };
        clusterer = new MarkerClusterer({ map, markers, renderer });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text("mapUnavailable"));
    }
    const unwatch = watchMapHover(host, (places) => {
      const changed = new Set([...hovered, ...places]);
      hovered = places;
      const refresh = new Set<() => void>();
      for (const id of changed) {
        const pin = pins.get(id);
        if (!pin) continue;
        // Keep detached pins ready for the next zoom level.
        const active = hovered.includes(id);
        pin.marker.zIndex = active ? hoverZIndex : null;
        pin.button.classList.toggle("is-hovered", active);
        const stack = stacks.get(id);
        if (!pin.marker.map && stack) refresh.add(stack);
      }
      for (const update of refresh) update();
    });
    return () => {
      unwatch?.();
      clusterer?.clearMarkers();
      clusterer?.setMap(null);
      for (const listener of listeners) listener.remove();
      for (const marker of markers) marker.map = null;
      pins.clear();
    };
  }, [runtime, markerStops, text, comparing]);

  useEffect(() => {
    for (const stop of markerStops) {
      markerPins.current
        .get(stop.placeId)
        ?.button.classList.toggle(
          "is-selected",
          stop.id === selectedId || stop.placeId === selectedPlaceId,
        );
    }
  }, [markerStops, selectedId, selectedPlaceId]);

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

  useEffect(() => {
    const overlays = routePolylines.current;
    if (routeRuntime.current !== runtime) {
      for (const overlay of overlays.values()) {
        for (const polyline of overlay.polylines) polyline.setMap(null);
      }
      overlays.clear();
      routeRuntime.current = runtime;
    }
    if (!runtime) return;
    const { map, Polyline } = runtime;
    const active = new Set<string>();
    for (const [planId, legs] of routes) {
      active.add(planId);
      const existing = overlays.get(planId);
      if (existing?.legs === legs) continue;
      if (existing) {
        for (const polyline of existing.polylines) polyline.setMap(null);
      }
      const polylines = groupRoutePaths(legs).map(
        (route) =>
          new Polyline({
            map,
            path: route.path,
            strokeColor: route.color,
            strokeOpacity: route.dashed ? 0 : 0.82,
            strokeWeight: 4,
            ...(route.dashed ? { icons: dashedLineIcons(route.color) } : {}),
          }),
      );
      overlays.set(planId, { legs, polylines });
    }
    for (const [planId, overlay] of overlays) {
      if (active.has(planId)) continue;
      for (const polyline of overlay.polylines) polyline.setMap(null);
      overlays.delete(planId);
    }
  }, [runtime, routes]);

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

  useEffect(
    () => () => {
      for (const overlay of routePolylines.current.values()) {
        for (const polyline of overlay.polylines) polyline.setMap(null);
      }
      routePolylines.current.clear();
      routeRuntime.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!runtime) return;
    const lines: google.maps.Polyline[] = [];
    try {
      for (const transport of transports) {
        if (transport.from && transport.to)
          lines.push(
            new runtime.Polyline({
              map: runtime.map,
              path: [transport.from, transport.to].map((place) => ({
                lat: place.latitude,
                lng: place.longitude,
              })),
              geodesic: true,
              strokeOpacity: 0,
              strokeColor: transport.color,
              icons: dashedLineIcons(transport.color),
            }),
          );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text("transportLocationsUnavailable"));
    }
    return () => {
      for (const line of lines) line.setMap(null);
    };
  }, [runtime, transports, text]);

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

function AlternativeLines({
  runtime,
  input,
  routes,
  transports,
}: {
  runtime: MapRuntime;
  input: MapAlternatives;
  routes: ReadonlyMap<string, RouteLeg[]>;
  transports: MapTransport[];
}) {
  const lines = useAlternativeLines(input, routes, transports);
  useEffect(() => {
    if (!lines.length) return;
    const polylines = lines.map((line) => drawLine(runtime, line));
    return () => {
      for (const polyline of polylines) polyline.setMap(null);
    };
  }, [runtime, lines]);
  return null;
}

function useComparisonLines(runtime: MapRuntime | null, comparison: MapComparison | undefined) {
  const overlays = useRef(
    new Map<ComparisonLine, { line: MapLine; polyline: google.maps.Polyline }>(),
  );
  const lines = comparison?.lines;
  const hidden = comparison?.hidden;
  const highlighted = comparison?.highlighted ?? null;
  useEffect(() => {
    if (!runtime || !lines) return;
    const active = overlays.current;
    return () => {
      for (const { polyline } of active.values()) polyline.setMap(null);
      active.clear();
    };
  }, [runtime, lines]);

  useEffect(() => {
    if (!runtime || !lines || !hidden) return;
    const active = overlays.current;
    for (const part of lines) {
      const line = part.visible(hidden, highlighted);
      const overlay = active.get(part);
      if (!line) {
        if (overlay) {
          overlay.polyline.setMap(null);
          active.delete(part);
        }
      } else if (!overlay) {
        active.set(part, { line, polyline: drawLine(runtime, line) });
      } else if (overlay.line !== line) {
        overlay.polyline.setOptions(lineOptions(line));
        overlay.line = line;
      }
    }
  }, [runtime, lines, hidden, highlighted]);
}

function drawLine(runtime: MapRuntime, line: MapLine) {
  return new runtime.Polyline({
    map: runtime.map,
    path: line.path,
    clickable: false,
    ...lineOptions(line),
  });
}

function lineOptions({ color, dashed, geodesic, emphasis }: MapLine): google.maps.PolylineOptions {
  const current = emphasis === "current";
  const muted = emphasis === "muted";
  const highlighted = emphasis === "highlighted";
  const opacity = emphasis === "other" ? 0.78 : 1;
  const weight = highlighted ? 5 : current ? 4 : 3;
  return {
    geodesic,
    zIndex: highlighted ? 3 : muted ? -1 : current ? 2 : 1,
    strokeColor: color,
    strokeOpacity: dashed ? 0 : opacity,
    strokeWeight: weight,
    icons: dashed ? dashedLineIcons(color, opacity, weight) : [],
  };
}

type GroupedRoutePath = {
  color: string;
  dashed: boolean;
  path: google.maps.LatLngAltitudeLiteral[];
  toId: string;
};
function groupRoutePaths(legs: RouteLeg[]): GroupedRoutePath[] {
  const groups: GroupedRoutePath[] = [];
  for (const leg of legs) {
    const dashed = leg.geometryQuality === "approximate";
    if (dashed) {
      groups.push({
        color: leg.color,
        dashed: true,
        path: legPath(leg),
        toId: leg.toId,
      });
      continue;
    }
    const previous = groups.at(-1);
    if (
      previous &&
      !previous.dashed &&
      previous.color === leg.color &&
      previous.toId === leg.fromId
    ) {
      const last = previous.path.at(-1);
      const first = leg.path[0];
      const start = last && first && samePosition(last, first) ? 1 : 0;
      for (let index = start; index < leg.path.length; index += 1) {
        const point = leg.path[index];
        if (point) previous.path.push(point);
      }
      previous.toId = leg.toId;
      continue;
    }
    groups.push({
      color: leg.color,
      dashed: false,
      path: [...leg.path],
      toId: leg.toId,
    });
  }
  return groups;
}

function dashedLineIcons(color: string, opacity = 1, weight = 3): google.maps.IconSequence[] {
  return [
    {
      icon: {
        path: "M 0,-1 0,1",
        strokeOpacity: opacity,
        strokeColor: color,
        strokeWeight: weight,
        scale: 3,
      },
      offset: "0",
      repeat: "16px",
    },
  ];
}

const hoverZIndex = 2000;

function renderStack(
  stack: HTMLElement,
  stops: readonly MapStop[],
  count: number,
  hovered: readonly string[],
) {
  const visible = stops.slice(0, 4);
  let promoted = 0;
  for (const id of hovered) {
    const stop = stops.find((candidate) => candidate.placeId === id);
    if (!stop) continue;
    // Keep both transport endpoints visible, even when both were in the overflow.
    const index = visible.indexOf(stop);
    visible.splice(index < 0 ? visible.length - 1 - promoted : index, 1);
    visible.push(stop);
    promoted++;
  }
  stack.replaceChildren();
  stack.style.setProperty("--stack-size", String(visible.length));
  for (const [index, stop] of visible.entries()) {
    const pin = document.createElement("span");
    pin.className = "map-marker-stack-pin";
    pin.classList.toggle("is-hovered", hovered.includes(stop.placeId));
    pin.style.setProperty("--marker-color", stop.color);
    pin.style.setProperty("--marker-text-color", stop.textColor);
    pin.style.setProperty("--stack-index", String(index));
    const label = document.createElement("span");
    label.textContent = String(stop.index);
    pin.append(label);
    stack.append(pin);
  }
  if (count > visible.length) {
    const more = document.createElement("span");
    more.className = "map-marker-stack-more";
    more.textContent = `+${count - visible.length}`;
    stack.append(more);
  }
  return promoted > 0;
}

function samePosition(
  left: google.maps.LatLngAltitudeLiteral,
  right: google.maps.LatLngAltitudeLiteral,
): boolean {
  return left.lat === right.lat && left.lng === right.lng && left.altitude === right.altitude;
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
