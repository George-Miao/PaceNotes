export type Point = readonly [longitude: number, latitude: number];

const earthRadius = 6_371_000;
const radians = Math.PI / 180;
const metersPerDegree = earthRadius * radians;
const parallelTolerance = 100;
const simplificationTolerance = 20;

export function distance(a: Point, b: Point) {
  const latA = a[1] * radians;
  const latB = b[1] * radians;
  const h =
    Math.sin((latB - latA) / 2) ** 2 +
    Math.cos(latA) * Math.cos(latB) * Math.sin(((b[0] - a[0]) * radians) / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function segmentDistance(point: Point, start: Point, end: Point) {
  const longitudeScale = metersPerDegree * Math.cos(((start[1] + end[1] + point[1]) * radians) / 3);
  const dx = (end[0] - start[0]) * longitudeScale;
  const dy = (end[1] - start[1]) * metersPerDegree;
  const x = (point[0] - start[0]) * longitudeScale;
  const y = (point[1] - start[1]) * metersPerDegree;
  const squared = dx * dx + dy * dy;
  const ratio = squared === 0 ? 0 : Math.max(0, Math.min(1, (x * dx + y * dy) / squared));
  return Math.hypot(x - ratio * dx, y - ratio * dy);
}

function follows(source: Point[], target: Point[]) {
  const step = Math.max(1, Math.floor(source.length / 64));
  for (const [index, point] of source.entries()) {
    if (index % step !== 0 && index !== source.length - 1) continue;
    const close = target.some((next, i) => {
      const previous = target[i - 1];
      return previous && segmentDistance(point, previous, next) <= parallelTolerance;
    });
    if (!close) return false;
  }
  return true;
}

export function pathsAreClose(a: Point[], b: Point[]) {
  return follows(a, b) && follows(b, a);
}

// Simplify each stop-to-stop path separately so every station survives simplification.
export function appendSimplified(route: Point[], path: Point[]) {
  const last = path.length - 1;
  const keep = new Set([0, last]);
  const pending: [number, number][] = [[0, last]];
  for (let range = pending.pop(); range; range = pending.pop()) {
    const [start, end] = range;
    const a = path[start];
    const b = path[end];
    if (!a || !b) continue;
    let furthest = -1;
    let maximum = simplificationTolerance;
    for (let i = start + 1; i < end; i++) {
      const point = path[i];
      if (!point) continue;
      const offset = segmentDistance(point, a, b);
      if (offset > maximum) {
        maximum = offset;
        furthest = i;
      }
    }
    if (furthest !== -1) {
      keep.add(furthest);
      pending.push([start, furthest], [furthest, end]);
    }
  }
  for (const [index, point] of path.entries()) {
    if (!keep.has(index)) continue;
    const previous = route.at(-1);
    if (!previous || point[0] !== previous[0] || point[1] !== previous[1]) route.push(point);
  }
}
