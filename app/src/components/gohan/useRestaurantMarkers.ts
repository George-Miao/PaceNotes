import { MarkerClusterer, type Renderer } from "@googlemaps/markerclusterer";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { MapRuntime } from "~/components/places/TripMap";
import type { Restaurant } from "~/features/gohan/model";
import { useTripText } from "~/features/trip/language";
import styles from "./Layer.module.css";
import { restaurantIcon, restaurantLabel } from "./marker";
import type { RestaurantPins } from "./restaurant-pins";
import { watchRestaurantViewport } from "./restaurant-viewport";

type VisiblePin = {
  marker: google.maps.marker.AdvancedMarkerElement;
  click: google.maps.MapsEventListener;
};

export function useRestaurantMarkers(
  runtime: MapRuntime,
  pins: RestaurantPins | null,
  open: (restaurant: Restaurant) => void,
  details: HTMLElement | null,
) {
  const text = useTripText();
  const select = useEffectEvent(open);
  const [count, setCount] = useState(0);
  const overlay = useRef<{
    clusterer: MarkerClusterer;
    visible: Map<Restaurant, VisiblePin>;
  } | null>(null);

  // Keep restaurant clusters separate: they must never swallow a numbered route stop.
  useEffect(() => {
    const { map, camera, AdvancedMarkerElement } = runtime;
    const renderer: Renderer = {
      render: (cluster) => {
        const { count, position } = cluster;
        const title = text("gohanLayerZoom", { count });
        const button = document.createElement("button");
        button.type = "button";
        button.className = `${styles.cluster}`;
        button.setAttribute("aria-label", title);
        button.append(restaurantIcon(null), String(count));
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          camera.expand(cluster);
        });
        return new AdvancedMarkerElement({ position, title, content: button, zIndex: 2 });
      },
    };
    const clusterer = new MarkerClusterer({
      map,
      renderer,
      algorithmOptions: { maxZoom: 15 },
      onClusterClick: (_, cluster) => camera.expand(cluster),
    });
    const visible = new Map<Restaurant, VisiblePin>();
    overlay.current = { clusterer, visible };
    return () => {
      overlay.current = null;
      for (const pin of visible.values()) pin.click.remove();
      clusterer.setMap(null);
    };
  }, [runtime, text]);

  useEffect(() => {
    const layer = overlay.current;
    if (!layer) return;
    const { map, AdvancedMarkerElement } = runtime;
    const { clusterer, visible } = layer;
    const update = () => {
      const bounds = map.getBounds();
      let changed = false;
      for (const [restaurant, pin] of visible) {
        const { lat, lng } = restaurant;
        if (pins?.discoveries.has(restaurant) && bounds?.contains({ lat, lng })) continue;
        pin.click.remove();
        clusterer.removeMarker(pin.marker, true);
        visible.delete(restaurant);
        changed = true;
      }
      if (bounds && pins) {
        for (const restaurant of pins.discoveries) {
          if (visible.has(restaurant)) continue;
          const { lat, lng } = restaurant;
          const position = { lat, lng };
          if (!bounds.contains(position)) continue;
          const title = restaurantLabel(restaurant, text);
          const button = document.createElement("button");
          button.type = "button";
          button.className = `${styles.marker}`;
          button.setAttribute("aria-label", title);
          button.append(restaurantIcon(restaurant.verdict));
          button.addEventListener("click", (event) => {
            event.stopPropagation();
            select(restaurant);
          });
          const marker = new AdvancedMarkerElement({
            map,
            position,
            title,
            content: button,
            zIndex: 1,
          });
          const click = marker.addListener("click", () => select(restaurant));
          visible.set(restaurant, { marker, click });
          clusterer.addMarker(marker, true);
          changed = true;
        }
      }
      if (changed) clusterer.render();
    };
    update();
    if (!pins) {
      setCount(0);
      return;
    }
    const listener = map.addListener("idle", update);
    // Moving a sheet changes the count, not the markers or their clusters.
    const unwatch = watchRestaurantViewport(map, clusterer, details, (inView) => {
      let total = 0;
      for (const { lat, lng } of visible.keys()) {
        if (inView(lat, lng)) total++;
      }
      for (const stop of pins.badges.keys()) {
        if (inView(stop.latitude, stop.longitude)) total++;
      }
      setCount(total);
    });
    return () => {
      listener.remove();
      unwatch();
    };
  }, [runtime, pins, details, text]);

  return count;
}
