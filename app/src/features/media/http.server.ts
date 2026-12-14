import { authConfig } from "../auth/config.server";
import { getSession } from "../auth/session.server";
import { uploadsEnabled } from "./config.server";
import { editEntryMedia, getEntryFile } from "./entries.server";
import { isCover } from "./jpeg.server";
import { fileId, fileName, itemKey, maxFileBytes, tripKey } from "./model";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'none'; sandbox",
};

function status(code: number) {
  return new Response(null, { status: code, headers });
}

function field(request: Request, name: string) {
  const value = request.headers.get(name);
  if (value === null) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

async function upload(request: Request, tripId: string) {
  const item = itemKey.safeParse(field(request, "X-PaceNotes-Item"));
  const file = fileName.nullable().safeParse(field(request, "X-PaceNotes-File"));
  if (!item.success || !file.success) return status(400);
  const image = file.data === null;
  if (request.headers.get("content-type") !== (image ? "image/jpeg" : "application/octet-stream")) {
    return status(415);
  }
  const length = request.headers.get("content-length");
  if (length === null || !/^\d+$/.test(length)) return status(411);
  const size = Number(length);
  if (size > maxFileBytes) return status(413);
  const bytes = new Uint8Array(size);
  if (request.body) {
    const reader = request.body.getReader();
    let offset = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.byteLength > size) return status(413);
        bytes.set(value, offset);
        offset += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    if (offset !== size) return status(400);
  } else if (size !== 0) return status(400);
  if (image && !isCover(bytes)) return status(415);
  const result = await editEntryMedia(tripId, item.data, {
    kind: "upload",
    data: bytes,
    name: file.data,
  });
  switch (result) {
    case "saved":
      return status(204);
    case "limit":
      return status(409);
    case "full":
      return status(507);
    default:
      return status(404);
  }
}

async function download(tripId: string, id: string, head: boolean) {
  const file = await getEntryFile(tripId, id, head);
  if (!file) return status(404);
  const encoded =
    file.name &&
    encodeURIComponent(file.name).replace(
      /['()*]/g,
      (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
    );
  return new Response(file.bytes, {
    headers: {
      ...headers,
      "Content-Type": encoded ? "application/octet-stream" : "image/jpeg",
      "Content-Disposition": encoded ? `attachment; filename*=UTF-8''${encoded}` : "inline",
      "Content-Length": String(file.length),
    },
  });
}

export async function entryFileRequest(request: Request, trip: unknown, object?: unknown) {
  const tripId = tripKey.safeParse(trip);
  if (!tripId.success) return status(404);
  try {
    const auth = authConfig();
    if (auth && !(await getSession(request.headers))) return status(401);
    if (object !== undefined) {
      if (request.method !== "GET" && request.method !== "HEAD") return status(405);
      const id = fileId.safeParse(object);
      if (!id.success) return status(404);
      return await download(tripId.data, id.data, request.method === "HEAD");
    }
    if (request.method !== "POST") return status(405);
    if (!uploadsEnabled()) return status(403);
    // The custom item header also prevents cross-site forms in link-only mode.
    const origin = request.headers.get("origin");
    if (origin && origin !== "null") {
      if (auth && origin !== auth.origin) return status(403);
    } else if (auth && request.headers.get("sec-fetch-site") !== "same-origin") return status(403);
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin") return status(403);
    return await upload(request, tripId.data);
  } catch (error) {
    if (error instanceof Error && error.message === "Trip not found") return status(404);
    if (error instanceof RangeError) return status(409);
    // Never log request parameters, filenames, object paths or provider errors.
    return status(503);
  }
}
