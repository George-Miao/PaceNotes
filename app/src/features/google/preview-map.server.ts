import { z } from "zod";
import { blue225 } from "../../styles/palette";
import { dayColor } from "../trip/day-colors";
import { googleCache } from "./cache.server";
import { googleServerKey } from "./key.server";
import { type MapLeg, type MapPlan, previewMapSize } from "./preview-plan.server";

const points = z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]));
const routes = z.strictObject({
  routes: z
    .array(
      z.object({
        polyline: z.object({
          geoJsonLinestring: z.object({
            type: z.literal("LineString"),
            coordinates: points.min(2).max(50_000),
          }),
        }),
      }),
    )
    .max(1)
    .default([]),
});

type Point = [number, number];
type Path = { day: number; points: Point[] };
const dayMs = 86_400_000;
const maximumUrl = 16_384;
type RouteRequest = { day: number; body: string };
type MapImage = { png: Buffer; complete: boolean };
const geometry = googleCache<Point[] | null>(
  "geometry",
  points.max(4096),
  256,
  dayMs,
  (points) => points !== null && points.length <= 4096,
);
const maps = googleCache<MapImage | null>(
  "preview",
  z.object({ png: z.instanceof(Buffer), complete: z.literal(true) }),
  64,
  dayMs,
  (image) => !!image?.complete,
);
let active = 0;
const requests = new Map<string, { start: number; count: number }>();
class MapUnavailable extends Error {}

function routeRequest({ day, places, mode, departure }: MapLeg, now: number): RouteRequest {
  const transit = mode === "BUS" || mode === "TRAIN" || mode === "TRANSIT";
  const delta = departure ? Date.parse(departure) - now : null;
  const timed =
    delta !== null && (transit ? delta >= -7 * dayMs && delta < 100 * dayMs : delta > 60_000);
  return {
    day,
    body: JSON.stringify({
      origin: { placeId: places[0] },
      destination: { placeId: places.at(-1) },
      ...(places.length > 2 && {
        intermediates: places.slice(1, -1).map((placeId) => ({ placeId })),
      }),
      travelMode: transit ? "TRANSIT" : mode,
      ...(timed && { departureTime: departure }),
      ...(timed && mode === "DRIVE" && { routingPreference: "TRAFFIC_AWARE" }),
      ...((mode === "BUS" || mode === "TRAIN") && {
        transitPreferences: { allowedTravelModes: [mode] },
      }),
      polylineQuality: "OVERVIEW",
      polylineEncoding: "GEO_JSON_LINESTRING",
    }),
  };
}

async function route(body: string, key: string, signal: AbortSignal): Promise<Point[] | null> {
  const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "routes.polyline.geoJsonLinestring",
    },
    body,
    signal,
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 400 || response.status === 404) return null;
    throw new MapUnavailable();
  }
  const result = routes.safeParse(await response.json());
  if (!result.success) return null;
  return result.data.routes[0]?.polyline.geoJsonLinestring.coordinates ?? [];
}

// Google encoded polyline format uses signed deltas at five decimal places.
function encodeDelta(delta: number) {
  let value = delta < 0 ? ~(delta << 1) : delta << 1;
  let encoded = "";
  while (value >= 32) {
    encoded += String.fromCharCode((value & 31) + 95);
    value >>>= 5;
  }
  return encoded + String.fromCharCode(value + 63);
}

function polyline(points: Point[], stride: number) {
  let lat = 0;
  let lng = 0;
  let result = "";
  for (let index = 0; ; index = Math.min(index + stride, points.length - 1)) {
    const point = points[index];
    if (!point) break;
    const y = Math.round(point[1] * 1e5);
    const x = Math.round(point[0] * 1e5);
    result += encodeDelta(y - lat) + encodeDelta(x - lng);
    lat = y;
    lng = x;
    if (index === points.length - 1) break;
  }
  return result;
}

function staticMap(paths: Path[], language: string, key: string) {
  const url = new URL("https://maps.googleapis.com/maps/api/staticmap");
  const params = url.searchParams;
  params.set("size", `${previewMapSize.width / 2}x${previewMapSize.height / 2}`);
  params.set("scale", "2");
  params.set("format", "png");
  params.set("language", language);
  params.set("key", key);
  params.append("style", "feature:poi|visibility:off");
  params.append("style", `feature:water|element:geometry|color:0x${blue225.slice(1)}`);
  const markers = new Map<string, Set<string>>();
  let longest = 0;
  let totalPoints = 0;
  for (const { day, points } of paths) {
    longest = Math.max(longest, points.length);
    totalPoints += points.length;
    const color = dayColor(day).background.slice(1);
    const pins = markers.get(color) ?? new Set<string>();
    for (const point of [points[0], points.at(-1)]) {
      if (point) pins.add(`${point[1].toFixed(5)},${point[0].toFixed(5)}`);
    }
    markers.set(color, pins);
  }
  for (const [color, pins] of markers) {
    params.append("markers", `size:tiny|color:0x${color}|${[...pins].join("|")}`);
  }
  // Reduce detail only if necessary. Keep every routed leg separate and both endpoints.
  for (let stride = 1; stride <= longest; stride *= 2) {
    // Each sampled point needs at least one character per coordinate, even before escaping.
    if (2 * totalPoints > maximumUrl * stride) continue;
    params.delete("path");
    for (const { day, points } of paths) {
      const color = dayColor(day).background.slice(1);
      params.append("path", `weight:4|color:0x${color}|enc:${polyline(points, stride)}`);
    }
    if (url.href.length <= maximumUrl) return url;
  }
  return null;
}

const pngHeader = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const pngEnd = Buffer.from("0000000049454e44ae426082", "hex");
async function loadMap(
  legs: RouteRequest[],
  language: string,
  key: string,
): Promise<MapImage | null> {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 6000);
  const { signal } = controller;
  try {
    // Only coalesce route requests that share this preview's cancellation deadline.
    const pending = new Map<string, Promise<Point[] | null>>();
    const paths: Path[] = [];
    let complete = true;
    let cursor = 0;
    async function worker() {
      while (!signal.aborted && cursor < legs.length) {
        const index = cursor++;
        const leg = legs[index];
        if (!leg) continue;
        const points = await geometry(key, leg.body, () => route(leg.body, key, signal), pending);
        if (!points) complete = false;
        else if (points.length) paths[index] = { day: leg.day, points };
      }
    }
    await Promise.all(Array.from({ length: Math.min(legs.length, 5) }, worker));
    if (!paths.length) return null;
    const url = staticMap(paths.filter(Boolean), language, key);
    if (!url) return null;
    const response = await fetch(url, { signal, redirect: "error" });
    if (
      !response.ok ||
      response.headers.has("X-Staticmap-API-Warning") ||
      response.headers.get("content-type")?.split(";")[0] !== "image/png"
    ) {
      await response.body?.cancel();
      return null;
    }
    const png = Buffer.from(await response.arrayBuffer());
    if (
      png.length < 24 ||
      png.length > 2 * 1024 * 1024 ||
      !png.subarray(0, pngHeader.length).equals(pngHeader) ||
      !png.subarray(-pngEnd.length).equals(pngEnd) ||
      png.readUInt32BE(16) !== previewMapSize.width ||
      png.readUInt32BE(20) !== previewMapSize.height
    )
      return null;
    return { png, complete };
  } catch (error) {
    // Provider errors may contain the API key, place IDs, or path coordinates.
    if (
      signal.aborted ||
      error instanceof TypeError ||
      error instanceof SyntaxError ||
      error instanceof MapUnavailable
    )
      return null;
    throw error;
  } finally {
    clearTimeout(deadline);
    controller.abort();
  }
}

// A Places key does not grant permission to serve copies of Google maps.
export function previewMapEnabled() {
  return process.env.PACENOTES_GOOGLE_MAP_PREVIEWS === "true" && googleServerKey() !== null;
}

export async function previewMap(version: string, plan: MapPlan) {
  const key = googleServerKey();
  if (!key || !previewMapEnabled()) return null;
  const now = Date.now();
  const legs = plan.legs.map((leg) => routeRequest(leg, now));
  const image = await maps(key, JSON.stringify([plan.language, legs]), async () => {
    // Only new billable work consumes a crawler's allowance.
    if (active >= 4) return null;
    for (const [id, bucket] of requests) {
      if (now - bucket.start >= 60_000) requests.delete(id);
    }
    const bucket = requests.get(version) ?? { start: now, count: 0 };
    if (bucket.count >= 4) return null;
    bucket.count++;
    requests.set(version, bucket);
    active++;
    try {
      return await loadMap(legs, plan.language, key);
    } finally {
      active--;
    }
  });
  return image?.png ?? null;
}
