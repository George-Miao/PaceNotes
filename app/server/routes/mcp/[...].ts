import { defineHandler } from "nitro";

// Keep retired trip URLs out of the HTML renderer and its error responses.
export default defineHandler(
  () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } }),
);
