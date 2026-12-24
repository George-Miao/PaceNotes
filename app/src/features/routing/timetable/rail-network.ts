import { appendSimplified, distance, type Point, pathsAreClose } from "./rail-geometry";

const endpointRepairMeters = 300;
const stopSnapMeters = 500;
const maximumPathRatio = 2.5;

export type Stop = { name: string; point: Point };
export type Section = { line: string; name: string; points: Point[] };
type Node = { line: string; point: Point; edges: { node: Node; meters: number }[] };
type Path = { points: Point[]; meters: number };

function connect(a: Node, b: Node, meters = distance(a.point, b.point)) {
  a.edges.push({ node: b, meters });
  b.edges.push({ node: a, meters });
}

// Coordinates identify a node only within one operator's line. Coincident tracks
// on different lines are not a transfer unless the stations also match.
class Line {
  private readonly nodes = new Map<string, Node>();
  private readonly endpoints = new Set<Node>();

  add({ line, points }: Section) {
    if (points.length < 2) return;
    let previous: Node | undefined;
    for (const [index, point] of points.entries()) {
      const key = `${point[0]},${point[1]}`;
      let node = this.nodes.get(key);
      if (!node) {
        node = { line, point, edges: [] };
        this.nodes.set(key, node);
      }
      if (index === 0 || index === points.length - 1) this.endpoints.add(node);
      if (previous && previous !== node) connect(previous, node);
      previous = node;
    }
  }

  finish() {
    if (this.nodes.size < 2) throw new Error("MLIT line has no eligible railway geometry");
    for (const start of this.endpoints) {
      this.endpoints.delete(start);
      for (const end of this.endpoints) {
        const meters = distance(start.point, end.point);
        if (meters <= endpointRepairMeters) connect(start, end, meters);
      }
    }
  }

  nearest(point: Point) {
    let nearest: Node | undefined;
    let minimum = Infinity;
    for (const node of this.nodes.values()) {
      const meters = distance(point, node.point);
      if (meters < minimum) {
        minimum = meters;
        nearest = node;
      }
    }
    return minimum <= stopSnapMeters ? nearest : undefined;
  }
}

type Visit = { node: Node; meters: number; estimate: number; previous?: Visit };

function shortestPath(start: Node, end: Node): Path | null {
  const singleLine = start.line === end.line;
  const distances = new Map([[start, 0]]);
  const queue: Visit[] = [{ node: start, meters: 0, estimate: distance(start.point, end.point) }];
  for (let current = queue.pop(); current; current = queue.pop()) {
    if (current.meters !== distances.get(current.node)) continue;
    if (current.node === end) {
      const points: Point[] = [];
      for (let step: Visit | undefined = current; step; step = step.previous)
        points.push(step.node.point);
      return { points: points.reverse(), meters: current.meters };
    }
    for (const edge of current.node.edges) {
      const { node } = edge;
      if (singleLine && node.line !== start.line) continue;
      const meters = current.meters + edge.meters;
      if (meters >= (distances.get(node) ?? Infinity)) continue;
      distances.set(node, meters);
      // A* on a rail line has few open branches. Keep the cheapest estimate at the tail.
      const estimate = meters + distance(node.point, end.point);
      const index = queue.findLastIndex(
        (item) => item.estimate > estimate || (item.estimate === estimate && item.meters > meters),
      );
      queue.splice(index + 1, 0, { node, meters, estimate, previous: current });
    }
  }
  return null;
}

function stationName(name: string) {
  return name.normalize("NFKC").replace(/\s+/gu, "").replace(/駅$/u, "");
}

export class RailNetwork {
  private readonly lines = new Map<string, Line>();
  private readonly stations: Section[] = [];
  private readonly byName: Map<string, Section[]>;
  private readonly matches = new Map<Stop, Node[]>();
  private readonly paths = new Map<Node, Map<Node, Path | null>>();

  constructor(tracks: Iterable<Section>, stations: Iterable<Section>) {
    for (const section of tracks) {
      let line = this.lines.get(section.line);
      if (!line) {
        line = new Line();
        this.lines.set(section.line, line);
      }
      line.add(section);
    }
    if (!this.lines.size) throw new Error("MLIT archive has no eligible railway geometry");
    for (const line of this.lines.values()) line.finish();
    for (const station of stations) {
      if (station.name && this.lines.has(station.line)) this.stations.push(station);
    }
    if (!this.stations.length) throw new Error("MLIT archive has no eligible railway stations");
    this.byName = Map.groupBy(this.stations, (station) => stationName(station.name));
    for (const group of this.byName.values()) {
      for (const [index, station] of group.entries()) {
        for (let i = index + 1; i < group.length; i++) {
          const other = group[i];
          if (other && station.line !== other.line) this.join(station, other);
        }
      }
    }
  }

  private join(first: Section, second: Section) {
    let closest: [Point, Point] | undefined;
    let minimum = Infinity;
    for (const a of first.points) {
      for (const b of second.points) {
        const meters = distance(a, b);
        if (meters < minimum) {
          minimum = meters;
          closest = [a, b];
        }
      }
    }
    if (!closest || minimum > stopSnapMeters) return;
    const start = this.lines.get(first.line)?.nearest(closest[0]);
    const end = this.lines.get(second.line)?.nearest(closest[1]);
    if (start && end) connect(start, end);
  }

  private nearby(stop: Point, stations: Section[]) {
    const nearest = new Map<string, { point: Point; meters: number }>();
    for (const { line, points } of stations) {
      for (const point of points) {
        const meters = distance(stop, point);
        if (meters <= stopSnapMeters && meters < (nearest.get(line)?.meters ?? Infinity)) {
          nearest.set(line, { point, meters });
        }
      }
    }
    const nodes: Node[] = [];
    for (const [line, { point }] of nearest) {
      const node = this.lines.get(line)?.nearest(point);
      if (node) nodes.push(node);
    }
    return nodes;
  }

  private match(stop: Stop) {
    const cached = this.matches.get(stop);
    if (cached) return cached;
    const named = this.byName.get(stationName(stop.name));
    let matches = named && this.nearby(stop.point, named);
    if (!matches?.length) matches = this.nearby(stop.point, this.stations);
    this.matches.set(stop, matches);
    return matches;
  }

  private path(start: Node, end: Node) {
    const cached = this.paths.get(start)?.get(end);
    if (cached !== undefined) return cached;
    const reverse = this.paths.get(end)?.get(start);
    const path =
      reverse === undefined
        ? shortestPath(start, end)
        : reverse && { meters: reverse.meters, points: reverse.points.toReversed() };
    let paths = this.paths.get(start);
    if (!paths) {
      paths = new Map();
      this.paths.set(start, paths);
    }
    paths.set(end, path);
    return path;
  }

  private segment(from: Stop, to: Stop) {
    const limit = distance(from.point, to.point) * maximumPathRatio;
    if (!limit) return null;
    const starts = this.match(from);
    const ends = this.match(to);
    const valid: Path[] = [];
    // Only search across lines if no single-line journey is plausible.
    for (const transfer of [false, true]) {
      for (const start of starts) {
        for (const end of ends) {
          if (start === end || (start.line !== end.line) !== transfer) continue;
          const path = this.path(start, end);
          if (path && path.meters <= limit) valid.push(path);
        }
      }
      if (valid.length) break;
    }
    valid.sort((a, b) => a.meters - b.meters);
    const best = valid[0];
    if (!best || valid.some((path) => path !== best && !pathsAreClose(path.points, best.points)))
      return null;
    return best.points;
  }

  matchSequence(sequence: string[], stops: Map<string, Stop>) {
    const route: Point[] = [];
    let previous: Stop | undefined;
    for (const id of sequence) {
      const stop = stops.get(id);
      if (!stop) return null;
      if (previous) {
        const path = this.segment(previous, stop);
        if (!path) return null;
        appendSimplified(route, path);
      }
      previous = stop;
    }
    return route.length >= 2 ? route : null;
  }
}
