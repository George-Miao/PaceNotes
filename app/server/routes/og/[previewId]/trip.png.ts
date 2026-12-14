import { defineHandler } from "nitro";
import { getRouterParam } from "nitro/h3";
import { z } from "zod";
import { tripImage } from "../../../../src/features/trip/preview-cache.server";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

export default defineHandler(async (event) => {
  if (event.req.method !== "GET" && event.req.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
  }
  const id = z.uuid().safeParse(getRouterParam(event, "previewId"));
  if (!id.success) return new Response(null, { status: 404, headers });
  const head = event.req.method === "HEAD";
  const png = await tripImage(id.data, head);
  if (!png) return new Response(null, { status: 404, headers });
  return new Response(head ? null : (png as BodyInit), {
    headers: { ...headers, "Content-Type": "image/png" },
  });
});
