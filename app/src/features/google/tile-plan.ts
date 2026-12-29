import { type MapTile, maxTiles } from "../offline/map";
import { type Location, latitudeAt, type WorldBounds, worldBounds, worldPoint } from "./mercator";

type Tile = Omit<MapTile, "image">;

function wrap(x: number, size: number) {
  return ((x % size) + size) % size;
}

function row(y: number, size: number) {
  return Math.min(size - 1, Math.floor(y * size));
}

// Work in unwrapped columns until issuing XYZ coordinates. The viewport API
// accepts west > east across the date line but excludes the endpoints ±180°.
function coverage(bounds: WorldBounds, zoom: number) {
  const size = 2 ** zoom;
  const left = Math.floor(bounds.left * size) - 1;
  const right = Math.min(left + size - 1, Math.floor(bounds.right * size) + 1);
  const top = Math.max(0, row(bounds.top, size) - 1);
  const bottom = Math.min(size - 1, row(bounds.bottom, size) + 1);
  const full = right - left + 1 === size;
  const limit = 179.9999999;
  const west = (wrap(left, size) * 360) / size - 180;
  const east = ((wrap(right, size) + 1) * 360) / size - 180;
  const viewport = {
    zoom,
    north: latitudeAt(top / size),
    south: latitudeAt((bottom + 1) / size),
    west: full ? -limit : Math.max(-limit, west),
    east: full ? limit : Math.min(limit, east),
  };
  return { left, right, top, bottom, viewport };
}

export function planTiles(places: readonly Location[]) {
  if (!places.length) throw new Error("Missing map locations");
  const bounds = worldBounds(places);
  const span = Math.max(bounds.right - bounds.left, bounds.bottom - bounds.top);
  const overview = Math.max(2, Math.min(12, Math.floor(Math.log2(3 / span))));
  const tiles = new Map<string, Tile>();
  function add(z: number, column: number, y: number) {
    const size = 2 ** z;
    if (y < 0 || y >= size) return;
    const x = wrap(column, size);
    const key = `${z}/${x}/${y}`;
    if (!tiles.has(key)) tiles.set(key, { x, y, z });
  }

  // Reserve two continuous, padded rectangles before any sparse street tiles.
  for (const z of [overview - 1, overview]) {
    const { left, right, top, bottom } = coverage(bounds, z);
    for (let x = left; x <= right; x++) {
      for (let y = top; y <= bottom; y++) add(z, x, y);
    }
  }

  // Cover each stop before its neighbors. When space runs out, prefer
  // adjacent blocks over diagonals and street detail over intermediate scales.
  const points = places.map(worldPoint);
  const offsets = [
    [0, 0],
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const;
  detail: for (const [dx, dy] of offsets) {
    for (let z = 16; z > overview; z -= 2) {
      const size = 2 ** z;
      for (const { x, y } of points) {
        add(z, Math.floor(x * size) + dx, row(y, size) + dy);
        if (tiles.size === maxTiles) break detail;
      }
    }
  }

  return Array.from(
    Map.groupBy(tiles.values(), (tile) => tile.z),
    ([zoom, tiles]) => ({
      viewport: coverage(bounds, zoom).viewport,
      tiles,
    }),
  );
}
