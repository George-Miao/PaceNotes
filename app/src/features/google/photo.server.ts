import { createHmac } from "node:crypto";
import { z } from "zod";
import { sql } from "../../db/client";
import { authConfig } from "../auth/config.server";
import { getSession } from "../auth/session.server";
import { isCover } from "../media/jpeg.server";
import { googleQueue, reserveGoogleRequest } from "./budget.server";
import { googleCache } from "./cache.server";
import { googleServerKey } from "./key.server";

const day = 86_400_000;
const maxBytes = 2 * 1024 * 1024;
const queue = googleQueue();
const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
};
type Image = { bytes: Buffer<ArrayBuffer>; type: string };
const images = googleCache<Image | null>(1024, day, undefined, {
  max: 64 * 1024 * 1024,
  size: (image) => image?.bytes.length ?? 0,
});

// Nitro routes and TanStack functions can be built into different modules.
// Only issue handles for photos returned by the authorized Places lookup.
type Grant = { tripId: string; name: string; expires: number };
const shared = globalThis as typeof globalThis & { __paceNotesPlacePhotos?: Map<string, Grant> };
const grants = shared.__paceNotesPlacePhotos ?? new Map<string, Grant>();
shared.__paceNotesPlacePhotos = grants;
function ticket(key: string, tripId: string, name: string) {
  return createHmac("sha256", key).update(`photo:${tripId}:${name}`).digest("base64url");
}
export function grantPhoto(key: string, tripId: string, name: string) {
  const id = ticket(key, tripId, name);
  grants.delete(id);
  grants.set(id, { tripId, name, expires: Date.now() + day });
  if (grants.size > 20_480) {
    const oldest = grants.keys().next().value;
    if (oldest) grants.delete(oldest);
  }
  return `/place-photo/${id}`;
}

const media = z.object({
  photoUri: z
    .url({
      protocol: /^https$/,
      hostname: /^(?:[a-z0-9-]+\.)+(?:googleusercontent\.com|ggpht\.com)$/,
    })
    .refine((value) => {
      const url = new URL(value);
      return !url.username && !url.password && !url.port;
    }),
});
const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const pngEnd = Buffer.from("0000000049454e44ae426082", "hex");
function validImage(bytes: Buffer, type: string) {
  if (type === "image/jpeg") return isCover(bytes);
  if (type === "image/png")
    return (
      bytes.length >= 45 && bytes.subarray(0, 16).equals(png) && bytes.subarray(-12).equals(pngEnd)
    );
  return (
    type === "image/webp" &&
    bytes.length > 20 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP" &&
    bytes.readUInt32LE(4) + 8 === bytes.length
  );
}

async function loadPhoto(key: string, grant: Grant, signal: AbortSignal): Promise<Image | null> {
  if (!reserveGoogleRequest(grant.tripId)) return null;
  const response = await fetch(
    `https://places.googleapis.com/v1/${grant.name}/media?maxWidthPx=960&maxHeightPx=960&skipHttpRedirect=true`,
    {
      headers: { "X-Goog-Api-Key": key },
      signal,
      redirect: "error",
    },
  );
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  const { photoUri } = media.parse(await response.json());
  // Never forward the server credential or follow redirects to the image host.
  const image = await fetch(photoUri, { redirect: "error", signal });
  const type = image.headers.get("content-type")?.split(";")[0];
  if (
    !image.ok ||
    !image.body ||
    !type ||
    !["image/jpeg", "image/webp", "image/png"].includes(type) ||
    Number(image.headers.get("content-length")) > maxBytes
  ) {
    await image.body?.cancel();
    return null;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of image.body) {
    size += chunk.length;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks, size);
  return validImage(bytes, type) ? { type, bytes } : null;
}

async function allowed(request: Request, tripId: string) {
  if (authConfig() && !(await getSession(request.headers))) return false;
  const rows = await sql`SELECT 1 FROM trips WHERE id = ${tripId} AND state = 'active'`;
  return rows.count === 1;
}

export async function placePhotoRequest(request: Request, id: string | undefined) {
  const missing = () => new Response(null, { status: 404, headers });
  const key = googleServerKey();
  const grant = id && grants.get(id);
  const site = request.headers.get("sec-fetch-site");
  if (
    request.method !== "GET" ||
    (site && site !== "same-origin" && site !== "none") ||
    !key ||
    !grant ||
    grant.expires <= Date.now() ||
    id !== ticket(key, grant.tripId, grant.name)
  )
    return missing();
  try {
    if (!(await allowed(request, grant.tripId))) return missing();
    const image = await images(key, grant.name, () => {
      const signal = AbortSignal.timeout(8_000);
      return queue(signal, () => loadPhoto(key, grant, signal));
    });
    if (!image || !(await allowed(request, grant.tripId))) return missing();
    return new Response(image.bytes, {
      headers: {
        ...headers,
        "Content-Type": image.type,
        "Content-Length": String(image.bytes.length),
      },
    });
  } catch {
    // Provider exceptions may contain a photo URL. Do not send or log it.
    return new Response(null, { status: 503, headers });
  }
}
