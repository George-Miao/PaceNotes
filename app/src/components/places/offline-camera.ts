import type { WorldBounds } from "~/features/google/mercator";
import type { MapTile } from "~/features/offline/map";

type Point = { x: number; y: number };
export type Camera = Point & { zoom: number; width: number; height: number };
export type TileLayer = {
  ordered: (MapTile & { size: number; key: string })[];
  overview: number;
  detail: number;
};

export function near(x: number, center: number) {
  return x + Math.round(center - x);
}

export function pixels(zoom: number) {
  return 256 * 2 ** zoom;
}

export function tileLayer(tiles: MapTile[]): TileLayer {
  const ordered = tiles
    .map(({ x, y, z, image }) => {
      const size = 2 ** -z;
      return { x: x * size, y: y * size, size, z, image, key: `${z}/${x}/${y}` };
    })
    .sort((a, b) => a.z - b.z);
  const overview = ordered[0]?.z ?? 0;
  const detail = ordered.at(-1)?.z ?? overview;
  return { ordered, overview, detail };
}

// Clamp to a downloaded tile, not the bounding box of disconnected neighborhoods.
export function coverage(layer: TileLayer, center: Point, minimum = 0) {
  let distance = Infinity;
  const closest = { x: center.x, y: center.y, z: -1 };
  for (const tile of layer.ordered) {
    if (tile.z < minimum) continue;
    const left = near(tile.x + tile.size / 2, center.x) - tile.size / 2;
    const x = Math.max(left, Math.min(center.x, left + tile.size));
    const y = Math.max(tile.y, Math.min(center.y, tile.y + tile.size));
    const d = (center.x - x) ** 2 + (center.y - y) ** 2;
    if (d > distance) continue;
    distance = d;
    closest.x = x;
    closest.y = y;
    closest.z = tile.z;
  }
  return closest;
}

export function fitCamera(
  layer: TileLayer,
  { left, right, top, bottom }: WorldBounds,
  width: number,
  height: number,
): Camera {
  const x = (left + right) / 2;
  const y = (top + bottom) / 2;
  const scale = Math.min(
    (width - Math.min(132, width * 0.6)) / (right - left),
    (height - Math.min(132, height * 0.6)) / (bottom - top),
  );
  const zoom = Number.isFinite(scale)
    ? Math.min(layer.detail, Math.log2(scale / 256))
    : coverage(layer, { x, y }).z;
  return { x, y, zoom: Math.max(0, zoom), width, height };
}
