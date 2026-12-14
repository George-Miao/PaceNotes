import { MarkerClusterer, type Renderer } from "@googlemaps/markerclusterer";
import { type RefObject, useEffect, useEffectEvent, useRef } from "react";
import type { MapStop } from "~/features/routing/route-legs";
import { useTripText } from "~/features/trip/language";
import { watchMapHover } from "./map-hover";
import type { MapRuntime } from "./TripMap";
import styles from "./TripMap.module.css";

type MapPin = {
  button: HTMLButtonElement;
  marker: google.maps.marker.AdvancedMarkerElement;
};

export function useMapMarkers({
  runtime,
  hostRef,
  stops,
  comparing,
  selectedId,
  selectedPlaceId,
  onSelectPlace,
  setError,
}: {
  runtime: MapRuntime | null;
  hostRef: RefObject<HTMLDivElement | null>;
  stops: MapStop[];
  comparing: boolean;
  selectedId: string | null;
  selectedPlaceId: string | null;
  onSelectPlace: (placeId: string) => void;
  setError: (error: string) => void;
}) {
  const text = useTripText();
  const markerPins = useRef(new Map<string, MapPin>());
  const selectPlace = useEffectEvent(onSelectPlace);
  const isStopSelected = useEffectEvent(
    (stop: MapStop) => stop.id === selectedId || stop.placeId === selectedPlaceId,
  );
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
      for (const stop of stops) {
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
  }, [runtime, stops, text, comparing, hostRef, setError]);

  useEffect(() => {
    for (const stop of stops) {
      markerPins.current
        .get(stop.placeId)
        ?.button.classList.toggle(
          "is-selected",
          stop.id === selectedId || stop.placeId === selectedPlaceId,
        );
    }
  }, [stops, selectedId, selectedPlaceId]);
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
