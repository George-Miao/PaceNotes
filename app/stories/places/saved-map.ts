import { worldPoint } from "~/features/google/mercator";
import type { MapTile, OfflineMap } from "~/features/offline/map";
import { kyoto, places } from "./fixtures";
import streets from "./kyoto.svg?raw";

const center = worldPoint(kyoto);
const tiles: MapTile[] = [];
for (const z of [14, 15, 16]) {
  const size = 256 * 2 ** (15 - z);
  const cx = center.x * 2 ** z;
  const cy = center.y * 2 ** z;
  const radius = z === 14 ? 2 : 3;
  for (let x = Math.floor(cx) - radius; x <= Math.floor(cx) + radius; x++) {
    for (let y = Math.floor(cy) - radius; y <= Math.floor(cy) + radius; y++) {
      const left = 1200 + (x - cx) * size;
      const top = 1200 + (y - cy) * size;
      const image = new Blob(
        [
          `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="${left} ${top} ${size} ${size}">`,
          streets,
          "</svg>",
        ],
        { type: "image/svg+xml" },
      );
      tiles.push({ x, y, z, image });
    }
  }
}
export const savedMap: OfflineMap = {
  places: Array.from(places.values(), (place) => ({ ...place, photos: [] })),
  tiles,
  attribution: "Illustrated map © PaceNotes",
};
