import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { browserCode, openBrowser } from "./browser";
import type { GrantStore, SavedGrant } from "./credentials";

const identifier = z
  .string()
  .min(1)
  .max(1024)
  .regex(/^[\x21-\x7E]+$/);
const bearer = z
  .string()
  .min(1)
  .max(4096)
  .regex(/^[a-zA-Z0-9._~+/-]+=*$/);
const tokens = z.object({
  access_token: bearer,
  refresh_token: bearer,
  token_type: z.string().refine((value) => value.toLowerCase() === "bearer"),
  expires_in: z
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER / 1000),
});
const protectedResource = z.object({
  resource: z.string(),
  authorization_servers: z.tuple([z.string()]),
});
const authorizationServer = z.object({
  issuer: z.string(),
  registration_endpoint: z.string(),
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
  code_challenge_methods_supported: z.array(z.string()),
  authorization_response_iss_parameter_supported: z.boolean().optional(),
});
const registration = z.object({
  client_id: identifier,
  redirect_uris: z.tuple([z.string()]).optional(),
  token_endpoint_auth_method: z.literal("none").optional(),
});
const invalidGrant = z.object({ error: z.literal("invalid_grant") });
const metadataPath = "/.well-known/oauth-protected-resource";
const scope = "pacenotes";

type Access = { token: string; expiresAt: number };
type Credentials = { access: Access; grant: SavedGrant };
export type McpTransport = (
  init: Omit<RequestInit, "body"> & { body?: string },
) => Promise<Response>;

type TransportOptions = {
  apiKey?: string;
  store: GrantStore;
  signal: AbortSignal;
  fetch?: typeof fetch;
  open?: (url: URL) => Promise<void>;
  notice?: (text: string) => void;
};

/** Only the MCP transport receives the trip path. Discovery and OAuth use the origin alone. */
export function createMcpTransport(endpoint: URL, options: TransportOptions): McpTransport {
  const origin = endpoint.origin;
  const target = endpoint.href;
  const request = options.fetch ?? fetch;
  const metadataUrl = `${origin}${metadataPath}`;
  if (options.apiKey !== undefined && !bearer.safeParse(options.apiKey).success) {
    throw new Error("PACENOTES_API_KEY must contain a bearer credential");
  }
  let protectedMode = false;
  let requireIssuer: boolean | undefined;
  let inFlight: Promise<Access> | undefined;
  let current: Access | undefined;

  // Reject all HTTP redirects, including 307/308 with a credential in a request body.
  // The browser alone follows the authorization server's interactive sign-in redirects.
  function oauthRequest(path: string, signal: AbortSignal, init?: RequestInit) {
    return request(new URL(path, origin), {
      ...init,
      headers: { Accept: "application/json", ...init?.headers },
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
    });
  }

  async function metadata(path: string, signal: AbortSignal) {
    const response = await oauthRequest(path, signal);
    if (!response.ok) throw new Error("Could not discover OAuth metadata");
    return response.json() as Promise<unknown>;
  }

  async function discover(signal: AbortSignal) {
    const resource = protectedResource.parse(await metadata(metadataPath, signal));
    if (resource.resource !== origin || resource.authorization_servers[0] !== origin) {
      throw new Error("PaceNotes resource or authorization server origin did not match");
    }
    const server = authorizationServer.parse(
      await metadata("/.well-known/oauth-authorization-server", signal),
    );
    if (
      server.issuer !== origin ||
      server.registration_endpoint !== `${origin}/oauth/register` ||
      server.authorization_endpoint !== `${origin}/oauth/authorize` ||
      server.token_endpoint !== `${origin}/oauth/token` ||
      !server.code_challenge_methods_supported.includes("S256")
    ) {
      throw new Error("Unexpected PaceNotes OAuth endpoints or PKCE methods");
    }
    return server.authorization_response_iss_parameter_supported === true;
  }

  async function exchange(clientId: string, fields: Record<string, string>, signal: AbortSignal) {
    const response = await oauthRequest("/oauth/token", signal, {
      method: "POST",
      body: new URLSearchParams({ ...fields, client_id: clientId, resource: origin }),
    });
    const json: unknown = await response.json();
    if (!response.ok) {
      if (response.status === 400 && invalidGrant.safeParse(json).success) {
        return null;
      }
      throw new Error("Token exchange was refused");
    }
    const issued = tokens.parse(json);
    return {
      access: { token: issued.access_token, expiresAt: Date.now() + issued.expires_in * 1000 },
      grant: { clientId, refreshToken: issued.refresh_token },
    } satisfies Credentials;
  }

  async function authenticate() {
    const signal = AbortSignal.any([options.signal, AbortSignal.timeout(5 * 60_000)]);
    requireIssuer ??= await discover(signal);
    const refreshed = await options.store.rotate((grant) =>
      exchange(
        grant.clientId,
        { grant_type: "refresh_token", refresh_token: grant.refreshToken },
        signal,
      ),
    );
    if (refreshed) return refreshed.access;

    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const state = randomBytes(32).toString("base64url");
    const { clientId, code, redirectUri } = await browserCode(
      { issuer: origin, requireIssuer, state },
      signal,
      async (redirect) => {
        const response = await oauthRequest("/oauth/register", signal, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            client_name: "PaceNotes stdio proxy",
            redirect_uris: [redirect],
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
          }),
        });
        if (!response.ok) throw new Error("Could not register the PaceNotes stdio proxy");
        const { client_id: clientId, redirect_uris } = registration.parse(await response.json());
        if (redirect_uris && redirect_uris[0] !== redirect) {
          throw new Error("The registered redirect did not match the local callback");
        }
        const authorize = new URL("/oauth/authorize", origin);
        authorize.search = new URLSearchParams({
          response_type: "code",
          client_id: clientId,
          redirect_uri: redirect,
          scope,
          state,
          code_challenge: challenge,
          code_challenge_method: "S256",
          resource: origin,
        }).toString();
        options.notice?.("Complete sign-in and consent in your browser.");
        return { clientId, authorize };
      },
      options.open ?? openBrowser,
    );
    const issued = await exchange(
      clientId,
      {
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      },
      signal,
    );
    if (!issued) throw new Error("Authorization code was refused");
    await options.store.save(issued.grant);
    return issued.access;
  }

  async function access(rejected?: Access) {
    if (current && current !== rejected && current.expiresAt > Date.now() + 15_000) return current;
    inFlight ??= authenticate()
      .then((value) => {
        current = value;
        return value;
      })
      .catch(() => {
        options.notice?.(
          "Could not authorize. Check sign-in, the credential store, or use an API key.",
        );
        throw new Error("PaceNotes authorization failed");
      })
      .finally(() => {
        inFlight = undefined;
      });
    return inFlight;
  }

  // Callers may reuse JSON text, never a consumed ReadableStream, after an auth challenge.
  return async (init) => {
    const forward = (token?: string) => {
      const headers = new Headers(init.headers);
      if (token) headers.set("Authorization", `Bearer ${token}`);
      return request(target, {
        ...init,
        headers,
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
    };
    if (options.apiKey !== undefined) return forward(options.apiKey);
    const sent = protectedMode ? await access() : undefined;
    const response = await forward(sent?.token);
    const challenge = response.headers.get("WWW-Authenticate");
    if (response.status !== 401 || !challenge || !/^Bearer(?:\s|$)/i.test(challenge)) {
      return response;
    }
    // A challenge may omit resource_metadata. Never follow another URL or accept a trip resource.
    if (/\bresource_metadata\s*=/i.test(challenge)) {
      const values = [
        ...challenge.matchAll(
          /(?:^Bearer\s+|,\s*)resource_metadata\s*=\s*"([^"\\]*)"(?=\s*(?:,|$))/gi,
        ),
      ];
      if (values.length !== 1 || values[0]?.[1] !== metadataUrl) {
        await response.body?.cancel();
        throw new Error("Unexpected protected resource metadata location");
      }
    }
    await response.body?.cancel();
    init.signal?.throwIfAborted();
    protectedMode = true;
    const credential = await access(sent);
    init.signal?.throwIfAborted();
    return forward(credential.token);
  };
}
