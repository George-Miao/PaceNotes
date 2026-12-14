import type { MapTransport, RouteLeg, RoutePathPoint, RoutePoint } from "~/features/routing/model";
import { alternativeDayColor } from "~/features/trip/day-colors";

export type RouteLayer = {
  legs: ReadonlyMap<string, RouteLeg[]>;
  transports: MapTransport[];
};

export type MapLine = {
  path: RoutePathPoint[];
  color: string;
  dashed: boolean;
  geodesic: boolean;
  emphasis: "current" | "other" | "muted" | "highlighted";
};

export type ComparisonLine = {
  visible(hidden: ReadonlySet<number>, highlighted: number | null): MapLine | null;
};

type LineKind = RouteLeg["geometryQuality"] | "manual";

function directPath(from: RoutePoint, to: RoutePoint): RoutePathPoint[] {
  return [
    { lat: from.latitude, lng: from.longitude, altitude: 0 },
    { lat: to.latitude, lng: to.longitude, altitude: 0 },
  ];
}

export function legPath(leg: RouteLeg): RoutePathPoint[] {
  return leg.path.length ? leg.path : directPath(leg.from, leg.to);
}

function visitPaths(
  layer: RouteLayer,
  visit: (path: RoutePathPoint[], color: string, kind: LineKind) => void,
) {
  for (const legs of layer.legs.values()) {
    for (const leg of legs) visit(legPath(leg), leg.color, leg.geometryQuality);
  }
  for (const { from, to, color } of layer.transports) {
    if (from && to) visit(directPath(from, to), color, "manual");
  }
}

// A route can split a leg at a stop or travel in the opposite direction.
function visitSegments(
  path: RoutePathPoint[],
  visit: (key: string, start: number, end: number) => void,
) {
  const first = path[0];
  if (!first) return;
  let previous = `${first.lat},${first.lng}`;
  let start = 0;
  for (let index = 1; index < path.length; index++) {
    const point = path[index];
    if (!point) continue;
    const next = `${point.lat},${point.lng}`;
    if (previous === next) continue;
    visit(previous < next ? `${previous}:${next}` : `${next}:${previous}`, start, index);
    previous = next;
    start = index;
  }
}

export function alternativeLines(displayed: RouteLayer, alternatives: RouteLayer): MapLine[] {
  const lines: MapLine[] = [];
  if (!alternatives.legs.size && !alternatives.transports.length) return lines;
  const segments = new Set<string>();
  visitPaths(displayed, (path) => visitSegments(path, (key) => segments.add(key)));
  visitPaths(alternatives, (path, color, kind) => {
    let start = -1;
    function flush(end: number) {
      if (start < 0) return;
      lines.push({
        path: !start && end === path.length ? path : path.slice(start, end),
        color: alternativeDayColor(color),
        dashed: true,
        geodesic: kind === "manual",
        emphasis: "muted",
      });
    }
    visitSegments(path, (key, _start, index) => {
      if (segments.has(key)) {
        flush(index);
        start = -1;
      } else {
        if (start < 0) start = index - 1;
        segments.add(key);
      }
    });
    flush(path.length);
  });
  return lines;
}

type Owner = { index: number; kind: LineKind; color: string };
type Segment = { path: RoutePathPoint[]; start: number; end: number; owners: Owner[] };

export function comparisonLines(layers: (RouteLayer & { color: string })[], current: number) {
  const segments = new Map<string, Segment>();
  const shapes: Set<Segment>[] = [];
  function add(layer: RouteLayer & { color: string }, index: number) {
    const shape = new Set<Segment>();
    shapes[index] = shape;
    visitPaths(layer, (path, _color, kind) => {
      const owner = { index, kind, color: layer.color };
      visitSegments(path, (key, start, end) => {
        let segment = segments.get(key);
        if (!segment) {
          segment = { path, start, end, owners: [owner] };
          segments.set(key, segment);
        } else if (!shape.has(segment)) {
          segment.owners.push(owner);
        }
        shape.add(segment);
      });
    });
  }
  const selected = layers[current];
  if (selected) add(selected, current);
  for (const [index, layer] of layers.entries()) {
    if (index !== current) add(layer, index);
  }
  const matches = shapes.map((shape, index) => {
    const same: number[] = [];
    if (!shape.size) return same;
    for (const [other, candidate] of shapes.entries()) {
      if (other === index || candidate.size !== shape.size) continue;
      if (sameSegments(shape, candidate)) same.push(other);
    }
    return same;
  });
  const colors = layers.map(({ color }, index) => {
    const same = matches[index];
    const leader =
      index === current || same?.includes(current) ? current : Math.min(index, same?.[0] ?? index);
    return layers[leader]?.color ?? color;
  });

  // Split once where the set of routes or the stroke changes. Each run keeps one
  // polyline, even when another route takes priority on a shared section.
  const lines: ComparisonLine[] = [];
  let run: Segment | undefined;
  for (const segment of segments.values()) {
    if (
      run?.path === segment.path &&
      run.end === segment.start &&
      sameOwners(run.owners, segment.owners)
    ) {
      run.end = segment.end;
    } else {
      if (run) lines.push(comparisonLine(run, colors, current));
      run = segment;
    }
  }
  if (run) lines.push(comparisonLine(run, colors, current));
  return { lines, matches, colors };
}

function sameOwners(left: Owner[], right: Owner[]) {
  return (
    left.length === right.length &&
    left.every(({ index, kind }, i) => right[i]?.index === index && right[i]?.kind === kind)
  );
}

function comparisonLine(run: Segment, colors: string[], current: number): ComparisonLine {
  const { path, start, end } = run;
  const points = !start && end === path.length - 1 ? path : path.slice(start, end + 1);
  const variants = run.owners.map(({ index, kind, color }) => {
    const normal: MapLine = {
      path: points,
      color: colors[index] ?? color,
      dashed: kind !== "detailed",
      geodesic: kind === "manual",
      emphasis: index === current ? "current" : "other",
    };
    const highlight: MapLine = { ...normal, emphasis: "highlighted" };
    return { index, normal, highlight };
  });
  return {
    visible(hidden, highlighted) {
      let first: MapLine | null = null;
      for (const { index, normal, highlight } of variants) {
        if (hidden.has(index)) continue;
        if (index === highlighted) return highlight;
        first ??= normal;
      }
      return first;
    },
  };
}

function sameSegments(shape: Set<Segment>, candidate: Set<Segment>) {
  for (const id of shape) {
    if (!candidate.has(id)) return false;
  }
  return true;
}
