import { useEffect, useRef } from "react";
import {
  type MapAlternatives,
  useAlternativeLines,
} from "~/components/alternatives/alternative-routes";
import type { MapStop, MapTransport, RouteLeg } from "~/features/routing/route-legs";
import { useTripText } from "~/features/trip/language";
import { type ComparisonLine, legPath, type MapLine } from "./route-lines";
import type { MapRuntime } from "./TripMap";

export type MapComparison = {
  lines: ComparisonLine[];
  hidden: ReadonlySet<number>;
  highlighted: number | null;
  allStops: MapStop[];
};

export function useMapLines(runtime: MapRuntime | null, routes: ReadonlyMap<string, RouteLeg[]>) {
  const routePolylines = useRef(
    new Map<string, { legs: RouteLeg[]; polylines: google.maps.Polyline[] }>(),
  );
  const routeRuntime = useRef<MapRuntime | null>(null);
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
}

export function useTransportLines(
  runtime: MapRuntime | null,
  transports: MapTransport[],
  setError: (error: string) => void,
) {
  const text = useTripText();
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
  }, [runtime, transports, text, setError]);
}

export function AlternativeLines({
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

export function useComparisonLines(
  runtime: MapRuntime | null,
  comparison: MapComparison | undefined,
) {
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

function samePosition(
  left: google.maps.LatLngAltitudeLiteral,
  right: google.maps.LatLngAltitudeLiteral,
): boolean {
  return left.lat === right.lat && left.lng === right.lng && left.altitude === right.altitude;
}
