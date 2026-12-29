import { z } from "zod";
import { type MapTile, maxMapBytes, type OfflineMap } from "../offline/map";
import { languageTag } from "../trip/language";
import type { TripLanguage } from "../trip/model";
import type { GooglePlaceView } from "./google";
import { latitudeAt } from "./mercator";
import { planTiles } from "./tile-plan";

export class TileAccessError extends Error {
  override name = "TileAccessError";
}

const sessionSchema = z.object({
  session: z.string().trim().min(1).max(4096),
  expiry: z.string().regex(/^\d{1,12}$/),
  tileWidth: z.literal(256),
  tileHeight: z.literal(256),
  imageFormat: z.enum(["png", "jpeg"]),
});
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const zoomRect = z
  .object({
    maxZoom: z.int().min(0).max(22),
    north: latitude,
    south: latitude,
    west: longitude,
    east: longitude,
  })
  .refine((rect) => rect.north > rect.south && rect.west !== rect.east);
const viewportSchema = z.object({
  copyright: z.string().trim().min(1).max(16_384),
  maxZoomRects: z.array(zoomRect).optional(),
});
const imageType = z.enum(["image/png", "image/jpeg"]);

async function request(path: string, signal: AbortSignal, body?: string) {
  const response = await fetch(`https://tile.googleapis.com/${path}`, {
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    credentials: "omit",
    referrerPolicy: "origin",
    redirect: "error",
    cache: "no-store",
  });
  if (response.status === 401 || response.status === 403 || (body && response.status === 400)) {
    throw new TileAccessError();
  }
  if (!response.ok) throw new Error("Map request failed");
  return response;
}

async function downloadAll<T, R>(items: T[], signal: AbortSignal, load: (item: T) => Promise<R>) {
  const queue = items.entries();
  const results = new Array<R>(items.length);
  async function worker() {
    for (const [index, item] of queue) {
      signal.throwIfAborted();
      results[index] = await load(item);
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, items.length) }, worker));
  signal.throwIfAborted();
  return results;
}

function available({ x, y, z }: Omit<MapTile, "image">, rects: z.infer<typeof zoomRect>[]) {
  const size = 2 ** z;
  const north = latitudeAt(y / size);
  const south = latitudeAt((y + 1) / size);
  const west = (x * 360) / size - 180;
  const east = ((x + 1) * 360) / size - 180;
  return rects.some(
    (rect) =>
      rect.maxZoom >= z &&
      rect.north > south &&
      rect.south < north &&
      (rect.west > rect.east
        ? rect.west < east || rect.east > west
        : rect.west < east && rect.east > west),
  );
}

export async function downloadMap(
  key: string,
  places: GooglePlaceView[],
  language: TripLanguage,
  signal: AbortSignal,
  progress: (done: number, total: number) => void,
): Promise<OfflineMap> {
  signal.throwIfAborted();
  const levels = planTiles(places);
  const query = new URLSearchParams({ key });
  const tag = languageTag(language);
  // The display language can differ from the user's system region.
  const region = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale).maximize().region;
  const body = JSON.stringify({
    mapType: "roadmap",
    language: tag,
    region: region?.length === 2 ? region : new Intl.Locale(tag).maximize().region,
  });
  const controller = new AbortController();
  const pending = AbortSignal.any([signal, controller.signal]);
  try {
    const session = await request(`v1/createSession?${query}`, pending, body);
    const token = sessionSchema.safeParse(await session.json());
    if (!token.success || Number(token.data.expiry) * 1000 <= Date.now()) {
      throw new TileAccessError();
    }
    query.set("session", token.data.session);

    const views = await downloadAll(levels, pending, async ({ viewport, tiles }) => {
      const params = new URLSearchParams(query);
      for (const [key, value] of Object.entries(viewport)) params.set(key, String(value));
      const response = await request(`tile/v1/viewport?${params}`, pending);
      const { copyright, maxZoomRects } = viewportSchema.parse(await response.json());
      const supported = maxZoomRects?.length
        ? tiles.filter((tile) => available(tile, maxZoomRects))
        : tiles;
      if (viewport.zoom === levels[0]?.viewport.zoom && supported.length !== tiles.length) {
        throw new Error("Map overview unavailable");
      }
      return { copyright, tiles: supported };
    });
    const attribution = Array.from(new Set(views.map((view) => view.copyright))).join(" · ");
    if (attribution.length > 16_384) throw new Error("Map attribution too long");
    const plan = views.flatMap((view) => view.tiles);
    let remaining = maxMapBytes;
    let done = 0;
    progress(0, plan.length);
    const tiles = await downloadAll(plan, pending, async (tile) => {
      const { x, y, z } = tile;
      const response = await request(`v1/2dtiles/${z}/${x}/${y}?${query}`, pending);
      const type = imageType.parse(response.headers.get("content-type")?.split(";")[0]);
      if (!response.body || Number(response.headers.get("content-length")) > remaining) {
        throw new Error("Invalid map tile size");
      }
      // Charge each chunk as it arrives, including responses without Content-Length.
      const reader = response.body.getReader();
      const chunks: BlobPart[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        remaining -= value.byteLength;
        if (remaining < 0) throw new Error("Map too large");
        chunks.push(value);
      }
      const image = new Blob(chunks, { type });
      const bitmap = await createImageBitmap(image);
      const valid = bitmap.width === 256 && bitmap.height === 256;
      bitmap.close();
      if (!valid) throw new Error("Invalid map tile dimensions");
      pending.throwIfAborted();
      progress(++done, plan.length);
      return { ...tile, image };
    });
    return { places, tiles, attribution };
  } finally {
    controller.abort();
  }
}
