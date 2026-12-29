import { createHash, randomBytes } from "node:crypto";
import { sql } from "../../db/client";
import { offlineCookieName } from "../offline/key";
import { requestLanguage } from "../trip/browser-language";
import { createTripText } from "../trip/language";
import { type AuthConfig, authConfig } from "./config.server";
import { beginOidcLogin, finishOidcLogin, type OidcIdentity } from "./oidc.server";

const loginSeconds = 10 * 60;
const sessionSeconds = 30 * 24 * 60 * 60;
type Cookie = "login" | "session";

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function cookieName(config: AuthConfig, kind: Cookie): string {
  return `${config.origin.startsWith("https:") ? "__Host-" : ""}pacenotes-${kind}`;
}

function cookieHash(headers: Headers, config: AuthConfig, kind: Cookie): string | null {
  const cookie = headers.get("cookie");
  if (!cookie) return null;
  const prefix = `${cookieName(config, kind)}=`;
  let value: string | undefined;
  for (const field of cookie.split(";")) {
    const part = field.trim();
    if (!part.startsWith(prefix)) continue;
    if (value !== undefined) return null;
    value = part.slice(prefix.length);
  }
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? digest(value) : null;
}

function setCookie(headers: Headers, config: AuthConfig, kind: Cookie, value: string, age: number) {
  const secure = config.origin.startsWith("https:") ? "; Secure" : "";
  headers.append(
    "Set-Cookie",
    `${cookieName(config, kind)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`,
  );
  if (kind === "session") {
    // Both logout and account changes must invalidate the previous offline reader.
    headers.append(
      "Set-Cookie",
      `${offlineCookieName(Boolean(secure))}=; Path=/; SameSite=Lax; Max-Age=0${secure}`,
    );
  }
}

/** Non-sliding, revocation-aware lookup. Never treat a missing session as anonymous edit access. */
export async function getSession(headers: Headers) {
  const config = authConfig();
  if (!config) return null;
  const hash = cookieHash(headers, config, "session");
  if (!hash) return null;
  const [account] = await sql<{ id: string; expiresAt: number }[]>`
    SELECT a.id, floor(extract(epoch FROM s.expires_at) * 1000)::double precision AS "expiresAt"
    FROM auth_sessions s JOIN auth_accounts a ON a.id = s.account_id
    WHERE s.token_hash = ${hash} AND s.expires_at > now()
      AND a.admission_policy = ${config.admissionPolicy}
      AND a.admitted_at > now() - interval '30 days'
  `;
  return account ?? null;
}

function response(status: number, headers = new Headers(), body: string | null = null): Response {
  headers.set("Cache-Control", "no-store");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(body, { status, headers });
}

function failure(request: Request, status: number, headers?: Headers): Response {
  return response(status, headers, createTripText(requestLanguage(request))("authSignInFailed"));
}

async function authRoute(
  request: Request,
  method: "GET" | "POST",
  handle: (config: AuthConfig) => Promise<Response>,
): Promise<Response> {
  const config = authConfig();
  if (!config) return response(404);
  if (request.method !== method) return response(405, new Headers({ Allow: method }));
  try {
    return await handle(config);
  } catch {
    // Provider and database errors can carry tokens, claim values or private return paths.
    return failure(request, 503);
  }
}

function localReturnPath(origin: string, raw: string | null): string | null {
  if (raw === null) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || /[\\\r\n\t]/.test(raw) || raw.length > 8192) {
    return null;
  }
  const url = new URL(raw, origin);
  if (url.origin !== origin || url.pathname.startsWith("//")) return null;
  const path = url.pathname + url.search + url.hash;
  return path.length <= 8192 ? path : null;
}

export function login(request: Request): Promise<Response> {
  return authRoute(request, "GET", async (config) => {
    const entry = new URL(request.url);
    const returnTo = localReturnPath(config.origin, entry.searchParams.get("returnTo"));
    if (returnTo === null) return failure(request, 400);
    // Local aliases reach the same server but do not share its host-only login cookie.
    if (config.origin.startsWith("http:") && entry.origin !== config.origin) {
      const canonical = new URL("/auth/login", config.origin);
      canonical.searchParams.set("returnTo", returnTo);
      return response(302, new Headers({ Location: canonical.href }));
    }
    const { url, verifier, state, nonce } = await beginOidcLogin(config);
    const binding = randomBytes(32).toString("base64url");
    const previous = cookieHash(request.headers, config, "login");
    await sql.begin(async (tx) => {
      await tx`DELETE FROM auth_login_attempts WHERE expires_at <= now() OR binding_hash = ${previous}`;
      await tx`
        INSERT INTO auth_login_attempts (binding_hash, state, nonce, verifier, return_to, admission_policy, expires_at)
        VALUES (${digest(binding)}, ${state}, ${nonce}, ${verifier}, ${returnTo}, ${config.admissionPolicy},
                now() + ${loginSeconds} * interval '1 second')
      `;
    });
    const headers = new Headers({ Location: url });
    setCookie(headers, config, "login", binding, loginSeconds);
    return response(302, headers);
  });
}

type LoginAttempt = { state: string; nonce: string; verifier: string; return_to: string };

export function callback(request: Request): Promise<Response> {
  return authRoute(request, "GET", async (config) => {
    const binding = cookieHash(request.headers, config, "login");
    const url = new URL(request.url);
    const states = url.searchParams.getAll("state");
    if (!binding || states.length !== 1 || !states[0]) return failure(request, 400);
    // A state is one-use even across workers, and possession of the public state is insufficient.
    const [attempt] = await sql<LoginAttempt[]>`
      DELETE FROM auth_login_attempts
      WHERE binding_hash = ${binding} AND state = ${states[0]} AND expires_at > now()
        AND admission_policy = ${config.admissionPolicy}
      RETURNING state, nonce, verifier, return_to
    `;
    if (!attempt) return failure(request, 400);
    const headers = new Headers();
    setCookie(headers, config, "login", "", 0);
    let identity: OidcIdentity;
    try {
      identity = await finishOidcLogin(config, url.search, attempt);
    } catch {
      // Unverified tokens can neither sign in nor revoke another subject's credentials.
      return failure(request, 400, headers);
    }
    const previous = cookieHash(request.headers, config, "session");
    const token = identity.admitted ? randomBytes(32).toString("base64url") : null;
    await sql.begin(async (tx) => {
      await tx`DELETE FROM auth_sessions WHERE expires_at <= now() OR token_hash = ${previous}`;
      if (!token) {
        // Clearing admission revokes external credentials, and deleting sessions notifies live workers.
        await tx`
          WITH denied AS (
            UPDATE auth_accounts SET admitted_at = NULL
            WHERE issuer = ${config.issuer} AND subject = ${identity.subject} RETURNING id
          ) DELETE FROM auth_sessions WHERE account_id IN (SELECT id FROM denied)
        `;
        return;
      }
      await tx`
        WITH admitted AS (
          INSERT INTO auth_accounts (issuer, subject, admission_policy, admitted_at)
          VALUES (${config.issuer}, ${identity.subject}, ${config.admissionPolicy}, now())
          ON CONFLICT (issuer, subject) DO UPDATE
          SET admitted_at = excluded.admitted_at, admission_policy = excluded.admission_policy
          RETURNING id
        ) INSERT INTO auth_sessions (token_hash, account_id, expires_at)
          SELECT ${digest(token)}, id, now() + ${sessionSeconds} * interval '1 second' FROM admitted
      `;
    });
    if (!token) {
      setCookie(headers, config, "session", "", 0);
      return failure(request, 403, headers);
    }
    setCookie(headers, config, "session", token, sessionSeconds);
    headers.set("Location", config.origin + attempt.return_to);
    return response(303, headers);
  });
}

export function logout(request: Request): Promise<Response> {
  return authRoute(request, "POST", async (config) => {
    if (request.headers.get("origin") !== config.origin) return response(403);
    const session = cookieHash(request.headers, config, "session");
    const login = cookieHash(request.headers, config, "login");
    if (session || login) {
      await sql.begin(async (tx) => {
        if (session) await tx`DELETE FROM auth_sessions WHERE token_hash = ${session}`;
        if (login) await tx`DELETE FROM auth_login_attempts WHERE binding_hash = ${login}`;
      });
    }
    const headers = new Headers({ Location: `${config.origin}/` });
    setCookie(headers, config, "session", "", 0);
    setCookie(headers, config, "login", "", 0);
    return response(303, headers);
  });
}
