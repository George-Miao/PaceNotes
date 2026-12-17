import { externalAccess } from "../external/access.server";
import { browserAccess } from "./browser.server";
import { grantedGohan } from "./connection.server";
import { photoPath } from "./records.server";
import { GohanError, upstream } from "./upstream.server";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};
function status(code: number) {
  return new Response(null, { status: code, headers });
}
function failure(error: unknown) {
  if (!(error instanceof GohanError)) return status(503);
  switch (error.code) {
    case "disabled":
    case "missing":
      return status(404);
    case "forbidden":
      return status(403);
    case "connect":
      return status(401);
    case "invalid":
      return status(400);
    case "quota":
      return status(429);
    default:
      return status(503);
  }
}

export async function servePhoto(request: Request) {
  if (request.method !== "GET") return status(405);
  const path = photoPath.safeParse(new URL(request.url).pathname.slice("/gohan".length));
  if (!path.success) return status(404);
  try {
    const credential = request.headers.has("authorization")
      ? await externalAccess(request.headers)
      : null;
    if (credential instanceof Response) return status(401);
    const access = credential ? await grantedGohan(credential.id) : await browserAccess(request);
    const response = await upstream(access?.token ?? null, path.data);
    const type = response.headers.get("content-type")?.split(";")[0]?.trim();
    if (!type || !/^image\/(jpeg|png|webp|gif|avif|heic)$/.test(type)) {
      await response.body?.cancel();
      return status(415);
    }
    return new Response(response.body, { headers: { ...headers, "Content-Type": type } });
  } catch (error) {
    return failure(error);
  }
}
