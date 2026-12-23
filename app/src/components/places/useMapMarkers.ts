import { MarkerClusterer, type Renderer } from "@googlemaps/markerclusterer";
import { type RefObject, useEffect, useEffectEvent, useRef } from "react";
import type { LayerState } from "~/components/gohan/Layer";
import { restaurantIcon, restaurantLabel } from "~/components/gohan/marker";
import type { Restaurant } from "~/features/gohan/model";
import type { MapStop } from "~/features/routing/route-legs";
import { useTripText } from "~/features/trip/language";
import { watchMapHover } from "./map-hover";
import type { MapRuntime } from "./TripMap";
import styles from "./TripMap.module.css";

type MapPin = {
  button: HTMLButtonElement;
  marker: google.maps.marker.AdvancedMarkerElement;
  restaurant: Restaurant | undefined;
  refreshStack?: () => void;
};

export function useMapMarkers({
  runtime,
  layer,
  hostRef,
  stops,
  comparing,
  selectedId,
  selectedPlaceId,
  onSelectPlace,
  setError,
}: {
  runtime: MapRuntime | null;
  layer: LayerState | null;
  hostRef: RefObject<HTMLDivElement | null>;
  stops: MapStop[];
  comparing: boolean;
  selectedId: string | null;
  selectedPlaceId: string | null;
  onSelectPlace: (placeId: string) => void;
  setError: (error: "mapUnavailable") => void;
}) {
  const text = useTripText();
  const markerPins = useRef(new Map<string, MapPin>());
  const badges = layer?.pins?.badges;
  const selectedRestaurantId = layer?.gohan.selected?.id;
  const selectPlace = useEffectEvent((stop: MapStop) => {
    const restaurant = badges?.get(stop);
    if (restaurant && layer) layer.gohan.open(restaurant);
    else onSelectPlace(stop.placeId);
  });
  useEffect(() => {
    const host = hostRef.current;
    if (!runtime || !host) return;
    const { map, AdvancedMarkerElement } = runtime;
    const pins = markerPins.current;
    const listeners: google.maps.MapsEventListener[] = [];
    const markers: google.maps.marker.AdvancedMarkerElement[] = [];
    const stopsByMarker = new WeakMap<object, MapStop>();
    let hovered: string[] = [];
    let clusterer: MarkerClusterer | undefined;
    try {
      for (const stop of stops) {
        const markerContent = document.createElement("button");
        markerContent.type = "button";
        markerContent.className = comparing ? `${styles.comparisonStop}` : "map-number-marker";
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
          selectPlace(stop);
        });
        const marker = new AdvancedMarkerElement({
          map,
          position: { lat: stop.latitude, lng: stop.longitude },
          title: stop.label,
          content: markerContent,
          zIndex: itineraryZIndex,
        });
        markers.push(marker);
        pins.set(stop.placeId, { button: markerContent, marker, restaurant: undefined });
        stopsByMarker.set(marker, stop);
        listeners.push(marker.addListener("click", () => selectPlace(stop)));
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
              const active = renderStack(stack, clusterStops, count, hovered, pins);
              marker.zIndex = active ? hoverZIndex : 1000 + count;
            };
            for (const stop of clusterStops) {
              const pin = pins.get(stop.placeId);
              if (pin) pin.refreshStack = refresh;
            }
            refresh();
            return marker;
          },
        };
        clusterer = new MarkerClusterer({
          map,
          markers,
          renderer,
          onClusterClick: (_, cluster) => runtime.camera.expand(cluster),
        });
      }
    } catch {
      setError("mapUnavailable");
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
        pin.marker.zIndex = active ? hoverZIndex : itineraryZIndex;
        pin.button.classList.toggle("is-hovered", active);
        if (!pin.marker.map && pin.refreshStack) refresh.add(pin.refreshStack);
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
    if (!runtime) return;
    const refresh = new Set<() => void>();
    for (const stop of stops) {
      const pin = markerPins.current.get(stop.placeId);
      if (!pin) continue;
      const restaurant = badges?.get(stop);
      pin.button.classList.toggle(
        "is-selected",
        stop.id === selectedId ||
          stop.placeId === selectedPlaceId ||
          (restaurant !== undefined && restaurant.id === selectedRestaurantId),
      );
      // Filtering must not reconstruct itinerary markers or reset an active hover stack.
      if (restaurant === pin.restaurant) continue;
      if (pin.restaurant) pin.button.querySelector("svg")?.remove();
      pin.restaurant = restaurant;
      const label = text("stopLabel", { index: stop.index, label: stop.label });
      if (restaurant) {
        const name = restaurantLabel(restaurant, text);
        pin.button.append(restaurantIcon(restaurant.verdict));
        pin.button.setAttribute("aria-label", `${label} · ${name}`);
        pin.marker.title = `${stop.label} · ${name}`;
      } else {
        pin.button.setAttribute("aria-label", label);
        pin.marker.title = stop.label;
      }
      if (!pin.marker.map && pin.refreshStack) refresh.add(pin.refreshStack);
    }
    for (const update of refresh) update();
  }, [runtime, stops, text, badges, selectedId, selectedPlaceId, selectedRestaurantId]);
}

const itineraryZIndex = 100;
const hoverZIndex = 2000;

function renderStack(
  stack: HTMLElement,
  stops: readonly MapStop[],
  count: number,
  hovered: readonly string[],
  pins: ReadonlyMap<string, MapPin>,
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
  const overflow = count - visible.length;
  let stackRestaurant: Restaurant | undefined;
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
    stackRestaurant = pins.get(stop.placeId)?.restaurant ?? stackRestaurant;
    stack.append(pin);
  }
  if (overflow > 0) {
    const more = document.createElement("span");
    more.className = "map-marker-stack-more";
    more.textContent = `+${overflow}`;
    // Prefer the frontmost visible restaurant, then look behind the displayed pins.
    if (!stackRestaurant) {
      for (const stop of stops) {
        stackRestaurant = pins.get(stop.placeId)?.restaurant;
        if (stackRestaurant) break;
      }
    }
    if (stackRestaurant) more.append(restaurantIcon(stackRestaurant.verdict));
    stack.append(more);
  } else if (stackRestaurant) {
    stack.append(restaurantIcon(stackRestaurant.verdict));
  }
  return promoted > 0;
}
