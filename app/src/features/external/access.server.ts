import { authConfig } from "../auth/config.server";
import { authenticateCredential, watchCredential } from "../auth/grants.server";
import { ExternalError, tripIdSchema } from "./contract";

export type ExternalAccess = {
  id: string;
  origin: string;
  watch: (close: () => void) => Promise<() => void>;
};

/** Null means the operator did not configure sign-in. Never fall back after a bad credential. */
export async function externalAccess(
  headers: Headers,
  responseHeaders?: HeadersInit,
): Promise<ExternalAccess | Response | null> {
  const config = authConfig();
  if (!config) return null;
  const raw = /^Bearer ([A-Za-z0-9._~-]{1,512})$/i.exec(headers.get("authorization") ?? "")?.[1];
  const credential = raw && (await authenticateCredential(raw));
  if (raw && credential)
    return {
      id: credential.id,
      origin: config.origin,
      watch: (close) => watchCredential(raw, close),
    };
  const rejection = new Headers(responseHeaders);
  rejection.set(
    "WWW-Authenticate",
    `Bearer resource_metadata="${config.origin}/.well-known/oauth-protected-resource"`,
  );
  rejection.set("Access-Control-Expose-Headers", "WWW-Authenticate");
  rejection.set("Cache-Control", "no-store");
  return new Response(null, { status: 401, headers: rejection });
}

export function selectedTrip(headers: Headers, access: ExternalAccess | null): string | null {
  const value = access ? headers.get("x-pacenotes-trip-id") : headers.get("authorization");
  if (value === null) return null;
  const id = access ? value : /^Bearer ([A-Za-z0-9_-]{20,32})$/i.exec(value)?.[1];
  if (!id || !tripIdSchema.safeParse(id).success)
    throw new ExternalError("FORBIDDEN", "A valid trip ID is required");
  return id;
}
