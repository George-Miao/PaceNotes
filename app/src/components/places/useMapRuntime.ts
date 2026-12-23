import { useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { z } from "zod";
import { readPublicConfig } from "~/features/config/public-config";
import { loadMapsLibrary, loadMarkerLibrary } from "~/features/google/google";
import { RouteCacheContext } from "~/features/routing/context";
import type { RouteCache } from "~/features/routing/route-legs";
import { useTripLanguage } from "~/features/trip/language";
import type { TripLanguage } from "~/features/trip/model";
import { createMapCamera } from "./map-camera";
import type { MapRuntime } from "./TripMap";

type Camera = {
  focused: boolean;
  fitted: boolean;
  dayFocus: { dayId: string; serial: number } | null;
};

type MapView = {
  canvas: HTMLDivElement;
  runtime: MapRuntime;
  camera: Camera;
  language: TripLanguage;
};

type MapSlots = { main?: MapView; comparison?: MapView };

// The route provider is keyed by both trip and access mode, including for anonymous maps.
const detached = new WeakMap<RouteCache, MapSlots>();

export function useMapRuntime(
  tripId: string | null,
  comparing: boolean,
  onSelectPlace: (placeId: string | null) => void,
) {
  const scope = useContext(RouteCacheContext);
  const language = useTripLanguage();
  const hostRef = useRef<HTMLDivElement>(null);
  const camera = useRef<Camera>({ focused: false, fitted: false, dayFocus: null });
  const [active, setActive] = useState<MapView | null>(null);
  const [error, setError] = useState<"mapUnavailable" | "transportLocationsUnavailable" | null>(
    null,
  );
  const selectPlace = useEffectEvent(onSelectPlace);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!scope) throw new Error("Maps need a trip");
    const slot = comparing ? "comparison" : "main";
    const maps: MapSlots = detached.get(scope) ?? {};
    detached.set(scope, maps);
    let disposed = false;
    let view: MapView | undefined;
    let click: google.maps.MapsEventListener | undefined;
    let idle: google.maps.MapsEventListener | undefined;
    const initialize = async () => {
      try {
        const cached = maps[slot];
        delete maps[slot];
        if (cached?.language === language) {
          view = cached;
          host.append(view.canvas);
          google.maps.event.trigger(view.runtime.map, "resize");
        } else {
          const [{ Map: GoogleMap, Polyline }, { AdvancedMarkerElement }] = await Promise.all([
            loadMapsLibrary(language),
            loadMarkerLibrary(language),
          ]);
          if (disposed) return;
          if (!host.clientWidth || !host.clientHeight) {
            observer.observe(host);
            return;
          }
          const mapId = readPublicConfig().googleMapId;
          if (!mapId) throw new Error("GOOGLE_MAP_ID is required");
          const saved = tripId ? readMapViewport(tripId) : null;
          const canvas = document.createElement("div");
          canvas.className = "map-canvas";
          host.append(canvas);
          const map = new GoogleMap(canvas, {
            zoom: saved?.zoom ?? 12,
            isFractionalZoomEnabled: true,
            ...(saved ? { center: { lat: saved.latitude, lng: saved.longitude } } : {}),
            mapId,
            mapTypeId: "terrain",
            gestureHandling: "greedy",
            clickableIcons: true,
            streetViewControl: false,
            mapTypeControl: false,
            fullscreenControl: false,
          });
          view = {
            canvas,
            runtime: { map, camera: createMapCamera(map), AdvancedMarkerElement, Polyline },
            camera: { focused: saved !== null, fitted: saved !== null, dayFocus: null },
            language,
          };
        }
        const { map, camera: motion } = view.runtime;
        click = map.addListener(
          "click",
          (event: google.maps.MapMouseEvent | google.maps.IconMouseEvent) => {
            if ("placeId" in event && event.placeId) {
              event.stop();
              if (event.latLng) motion.fit([event.latLng.toJSON()]);
              selectPlace(event.placeId);
            } else {
              selectPlace(null);
            }
          },
        );
        if (tripId) {
          idle = map.addListener("idle", () => {
            if (motion.moving) return;
            const center = map.getCenter();
            const zoom = map.getZoom();
            if (!center || zoom === undefined) return;
            saveMapViewport(tripId, { latitude: center.lat(), longitude: center.lng(), zoom });
          });
        }
        camera.current = view.camera;
        setError(null);
        setActive(view);
      } catch {
        if (!disposed) setError("mapUnavailable");
      }
    };
    // List mode hides the panel. Wait for a usable size so the first fit is not lost.
    const observer = new ResizeObserver(([entry]) => {
      if (disposed || !entry?.contentRect.width || !entry.contentRect.height) return;
      observer.disconnect();
      void initialize();
    });
    observer.observe(host);
    return () => {
      disposed = true;
      observer.disconnect();
      click?.remove();
      idle?.remove();
      view?.runtime.camera.stop();
      host.replaceChildren();
      if (view) maps[slot] = view;
    };
  }, [language, scope, tripId, comparing]);

  const runtime = active?.language === language ? active.runtime : null;
  return { hostRef, runtime, camera, error, setError };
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
