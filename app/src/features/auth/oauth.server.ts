import { z } from "zod";
import { authConfig } from "./config.server";
import { accountPage, consentPage, keyResults, rejectionPage } from "./grant-pages.server";
import {
  approveClient,
  createKey,
  exchangeCredential,
  externalGrantsEnabled,
  getClient,
  listGrants,
  registerClient,
  revokeGrant,
  type TokenPair,
} from "./grants.server";
import { getSession } from "./session.server";

export const responseHeaders = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const publicHeaders = { ...responseHeaders, "Access-Control-Allow-Origin": "*" };
const maxBytes = 16_384;
const scope = "pacenotes";
const id = z.uuid();
const name = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u);

function safeRedirect(value: string): boolean {
  if (!/^https?:\/\//.test(value) || /[\s\\#*\p{Cc}]/u.test(value) || !URL.canParse(value))
    return false;
  const url = new URL(value);
  if (url.username || url.password || !/^(?:[a-z\d.-]+|\[[a-f\d:.]+\])$/i.test(url.hostname))
    return false;
  if (url.protocol !== "https:" && !/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname))
    return false;
  return !["code", "state", "iss", "error", "error_description", "error_uri"].some((key) =>
    url.searchParams.has(key),
  );
}
const registration = z.object({
  client_name: name.optional(),
  redirect_uris: z.array(z.string().max(2048).refine(safeRedirect)).min(1).max(12),
  token_endpoint_auth_method: z.literal("none").optional(),
  grant_types: z
    .array(z.enum(["authorization_code", "refresh_token"]))
    .min(1)
    .max(2)
    .refine((types) => types.includes("authorization_code") && new Set(types).size === types.length)
    .optional(),
  response_types: z.array(z.literal("code")).length(1).optional(),
  scope: z.literal(scope).optional(),
});

function failure(error: string, status = 400): Response {
  return Response.json({ error }, { status, headers: publicHeaders });
}

/** Keep database errors (which can contain SQL parameters) out of logs and public responses. */
export async function grantResponse(
  result: Promise<Response>,
  browser?: Request,
): Promise<Response> {
  try {
    return await result;
  } catch {
    return browser ? rejectionPage(browser, 503) : failure("temporarily_unavailable", 503);
  }
}
function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { ...responseHeaders, Location: location } });
}
export function unavailable(): Response {
  return new Response(null, { status: 404, headers: responseHeaders });
}
function publicMethod(request: Request, allowed: "GET" | "POST"): Response | null {
  if (request.method === allowed) return null;
  const methods = `${allowed}, OPTIONS`;
  return new Response(null, {
    status: request.method === "OPTIONS" ? 204 : 405,
    headers: {
      ...publicHeaders,
      Allow: methods,
      "Access-Control-Allow-Methods": methods,
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

export function resourceMetadata(request: Request): Response {
  const config = authConfig();
  if (!config) return unavailable();
  const response = publicMethod(request, "GET");
  if (response) return response;
  return Response.json(
    {
      resource: config.origin,
      authorization_servers: [config.origin],
      scopes_supported: [scope],
      bearer_methods_supported: ["header"],
    },
    { headers: publicHeaders },
  );
}
export function authorizationMetadata(request: Request): Response {
  const config = authConfig();
  if (!config) return unavailable();
  const response = publicMethod(request, "GET");
  if (response) return response;
  return Response.json(
    {
      issuer: config.origin,
      authorization_endpoint: `${config.origin}/oauth/authorize`,
      token_endpoint: `${config.origin}/oauth/token`,
      registration_endpoint: `${config.origin}/oauth/register`,
      scopes_supported: [scope],
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
    },
    { headers: publicHeaders },
  );
}

async function boundedBody(request: Request, mediaType: string): Promise<string | null> {
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== mediaType ||
    Number(request.headers.get("content-length")) > maxBytes ||
    !request.body
  )
    return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
function uniqueFields(text: string): URLSearchParams | null {
  const params = new URLSearchParams(text);
  const keys = new Set<string>();
  for (const key of params.keys()) {
    if (keys.has(key)) return null;
    keys.add(key);
  }
  return params;
}
export async function form(request: Request): Promise<URLSearchParams | null> {
  const body = await boundedBody(request, "application/x-www-form-urlencoded");
  return body === null ? null : uniqueFields(body);
}

export async function register(request: Request, address: string): Promise<Response> {
  if (!authConfig() || !externalGrantsEnabled()) return unavailable();
  const response = publicMethod(request, "POST");
  if (response) return response;
  const text = await boundedBody(request, "application/json");
  if (text === null) return failure("invalid_client_metadata");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return failure("invalid_client_metadata");
  }
  const parsed = registration.safeParse(body);
  if (!parsed.success)
    return failure(
      parsed.error.issues.some((issue) => issue.path[0] === "redirect_uris")
        ? "invalid_redirect_uri"
        : "invalid_client_metadata",
    );
  const data = parsed.data;
  const first = data.redirect_uris[0];
  if (!first || new Set(data.redirect_uris).size !== data.redirect_uris.length)
    return failure("invalid_redirect_uri");
  const client = await registerClient(
    data.client_name ?? new URL(first).host.slice(0, 100),
    data.redirect_uris,
    data.grant_types?.includes("refresh_token") ?? true,
    address,
  );
  if (!client) {
    const limited = failure("temporarily_unavailable", 429);
    limited.headers.set("Retry-After", String(3600 - (Math.floor(Date.now() / 1000) % 3600)));
    return limited;
  }
  return Response.json(
    {
      client_id: client.id,
      client_name: client.name,
      redirect_uris: client.redirect_uris,
      token_endpoint_auth_method: "none",
      response_types: ["code"],
      scope,
      grant_types: client.allows_refresh
        ? ["authorization_code", "refresh_token"]
        : ["authorization_code"],
    },
    { status: 201, headers: publicHeaders },
  );
}

export function webGuard(request: Request, origin: string): Response | null {
  if (request.method !== "POST" && request.method !== "GET") {
    return new Response(null, { status: 405, headers: { ...responseHeaders, Allow: "GET, POST" } });
  }
  if (request.method === "POST" && request.headers.get("origin") !== origin)
    return rejectionPage(request, 403);
  if (request.headers.has("authorization")) return rejectionPage(request, 401);
  return null;
}
export function login(request: Request, path: string): Response {
  return request.method === "POST"
    ? rejectionPage(request, 401)
    : redirect(`/auth/login?${new URLSearchParams({ returnTo: path })}`);
}
function authorizationResult(
  uri: string,
  state: string | null,
  issuer: string,
  result: { code: string } | { error: string },
): Response {
  const url = new URL(uri);
  for (const [key, value] of Object.entries(result)) url.searchParams.set(key, value);
  if (state !== null) url.searchParams.set("state", state);
  url.searchParams.set("iss", issuer);
  return redirect(url.href);
}

export async function authorize(request: Request): Promise<Response> {
  const config = authConfig();
  if (!config || !externalGrantsEnabled()) return unavailable();
  const guard = webGuard(request, config.origin);
  if (guard) return guard;
  const query = new URL(request.url).search;
  const fields = query.length <= maxBytes ? uniqueFields(query) : null;
  const clientId = id.safeParse(fields?.get("client_id"));
  const uri = fields?.get("redirect_uri");
  if (!fields || !clientId.success || !uri) return failure("invalid_request");
  const client = await getClient(clientId.data);
  // Never redirect to an unverified URI, even on an error. Do not normalize the registered URI.
  if (!client?.redirect_uris.includes(uri)) return failure("invalid_request");
  const state = fields.get("state");
  if (state !== null && (state.length > 2048 || /\p{Cc}/u.test(state)))
    return failure("invalid_request");
  const reject = (error: string) => authorizationResult(uri, state, config.origin, { error });
  if (fields.get("response_type") !== "code") return reject("unsupported_response_type");
  if (fields.has("response_mode") && fields.get("response_mode") !== "query")
    return reject("invalid_request");
  if (fields.get("resource") !== config.origin) return reject("invalid_target");
  if (fields.has("scope") && fields.get("scope") !== scope) return reject("invalid_scope");
  const challenge = fields.get("code_challenge");
  if (
    !challenge ||
    !/^[A-Za-z\d_-]{43}$/.test(challenge) ||
    fields.get("code_challenge_method") !== "S256"
  )
    return reject("invalid_request");
  if (fields.get("prompt") === "none") return reject("consent_required");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId.data,
    redirect_uri: uri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: config.origin,
    scope,
  });
  if (state !== null) params.set("state", state);
  const path = `/oauth/authorize?${params}`;
  const session = await getSession(request.headers);
  if (!session) return login(request, path);
  if (request.method === "GET") return consentPage(request, path, client.name, uri);
  const submitted = await form(request);
  if (submitted?.get("decision") === "deny") return reject("access_denied");
  if (submitted?.get("decision") !== "allow" || submitted.size !== 1)
    return reject("invalid_request");
  const code = await approveClient(session.id, client, uri, challenge, config);
  return code ? authorizationResult(uri, state, config.origin, { code }) : reject("access_denied");
}

export async function token(request: Request): Promise<Response> {
  const config = authConfig();
  if (!config || !externalGrantsEnabled()) return unavailable();
  const response = publicMethod(request, "POST");
  if (response) return response;
  if (new URL(request.url).search) return failure("invalid_request");
  const fields = await form(request);
  if (!fields) return failure("invalid_request");
  const client = id.safeParse(fields.get("client_id"));
  if (!client.success || request.headers.has("authorization") || fields.has("client_secret"))
    return failure("invalid_client");
  if (fields.has("scope") && fields.get("scope") !== scope) return failure("invalid_scope");
  const type = fields.get("grant_type");
  if (type !== "authorization_code" && type !== "refresh_token")
    return failure("unsupported_grant_type");
  // A refresh may omit the resource; its stored family is still checked against this origin.
  if (
    (type !== "refresh_token" || fields.has("resource")) &&
    fields.get("resource") !== config.origin
  )
    return failure("invalid_target");
  let pair: TokenPair | null;
  if (type === "authorization_code") {
    const raw = fields.get("code");
    const verifier = fields.get("code_verifier");
    const redirect = fields.get("redirect_uri");
    if (!raw || !redirect || !verifier || !/^[A-Za-z\d._~-]{43,128}$/.test(verifier))
      return failure("invalid_grant");
    pair = await exchangeCredential(client.data, { kind: "code", raw, redirect, verifier }, config);
  } else {
    const raw = fields.get("refresh_token");
    if (!raw) return failure("invalid_grant");
    pair = await exchangeCredential(client.data, { kind: "refresh", raw }, config);
  }
  return pair ? Response.json(pair, { headers: publicHeaders }) : failure("invalid_grant");
}

const newKey = z.strictObject({
  action: z.literal("create"),
  name,
  days: z
    .string()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .pipe(z.int().min(1).max(365))
    .default(90),
});

export async function account(request: Request): Promise<Response> {
  const config = authConfig();
  if (!config) return unavailable();
  const guard = webGuard(request, config.origin);
  if (guard) return guard;
  const session = await getSession(request.headers);
  if (!session) return login(request, "/auth/account");
  const enabled = externalGrantsEnabled();
  if (request.method === "POST") {
    let issued: string | null = null;
    // A document POST must never issue a key.
    if (request.headers.get("X-PaceNotes-Action") !== "keys") return rejectionPage(request, 400);
    const fields = await form(request);
    if (fields?.get("action") === "create" && enabled) {
      const key = newKey.safeParse(Object.fromEntries(fields));
      if (!key.success) return rejectionPage(request, 400, "grantInvalidKey");
      issued = await createKey(session.id, key.data.name, key.data.days, config);
      if (!issued) return rejectionPage(request, 403);
    } else if (fields?.get("action") === "revoke") {
      const selected = id.safeParse(fields.get("id"));
      if (!selected.success) return rejectionPage(request, 400);
      await revokeGrant(session.id, selected.data, config);
    } else return rejectionPage(request, 400);
    return new Response(keyResults(request, await listGrants(session.id, config), issued), {
      headers: { ...responseHeaders, "Content-Type": "text/html; charset=utf-8" },
    });
  }
  return accountPage(request, await listGrants(session.id, config), enabled);
}
