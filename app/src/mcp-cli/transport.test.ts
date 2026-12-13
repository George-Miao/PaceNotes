import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { createGrantStore } from "./credentials";
import { createMcpTransport } from "./transport";

const origin = "https://notes.example";
const trip = "a-sensitive-trip-capability";
const endpoint = new URL("/mcp", origin);
const metadataPath = "/.well-known/oauth-protected-resource";
const resource = { resource: origin, authorization_servers: [origin] };
const server = {
  issuer: origin,
  registration_endpoint: `${origin}/oauth/register`,
  authorization_endpoint: `${origin}/oauth/authorize`,
  token_endpoint: `${origin}/oauth/token`,
  code_challenge_methods_supported: ["S256"],
  authorization_response_iss_parameter_supported: true,
};
const signal = new AbortController().signal;
const input = {
  method: "POST",
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "trip.read", arguments: { tripId: trip, select: { kind: "snapshot" } } },
  }),
};

function challenge(metadata = `${origin}${metadataPath}`) {
  return new Response(null, {
    status: 401,
    headers: { "WWW-Authenticate": `Bearer resource_metadata="${metadata}"` },
  });
}

function store() {
  return createGrantStore(origin, { allowPlaintext: false, keyring: null, notice: vi.fn() });
}

describe("stdio remote authorization", () => {
  it("leaves unchallenged legacy MCP alone and never opens a browser on an API-key rejection", async () => {
    const open = vi.fn();
    const legacy = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) =>
      Response.json({ authorization: new Headers(init?.headers).get("Authorization") }),
    );
    const send = createMcpTransport(endpoint, { signal, store: store(), open, fetch: legacy });
    expect(await (await send(input)).json()).toEqual({ authorization: null });
    expect(legacy).toHaveBeenCalledTimes(1);
    const seen: (string | null)[] = [];
    const keyed = createMcpTransport(endpoint, {
      apiKey: "unattended-key",
      store: store(),
      signal,
      open,
      fetch: async (_url, init) => {
        seen.push(new Headers(init?.headers).get("Authorization"));
        return challenge();
      },
    });
    expect((await keyed(input)).status).toBe(401);
    expect(seen).toEqual(["Bearer unattended-key"]);
    expect(open).not.toHaveBeenCalled();
  });

  it("does not forward even a 307 MCP redirect to another origin", async () => {
    let received = false;
    const other = createServer((_req, res) => {
      received = true;
      res.end();
    });
    const local = createServer((_req, res) => {
      const address = other.address();
      if (!address || typeof address === "string") throw new Error("No redirect address");
      res.writeHead(307, { Location: `http://127.0.0.1:${address.port}/redirect` }).end();
    });
    try {
      for (const listener of [other, local]) {
        const ready = once(listener, "listening");
        listener.listen(0, "127.0.0.1");
        await ready;
      }
      const address = local.address();
      if (!address || typeof address === "string") throw new Error("No server address");
      const url = new URL(endpoint.pathname, `http://127.0.0.1:${address.port}`);
      const send = createMcpTransport(url, { apiKey: "keep-local", store: store(), signal });
      await expect(send(input)).rejects.toThrow();
      expect(received).toBe(false);
    } finally {
      for (const listener of [local, other]) {
        listener.close();
        listener.closeAllConnections();
      }
    }
  });

  it.each([
    "challenge",
    "resource",
    "authorization_endpoint",
    "token_endpoint",
    "registration_endpoint",
  ])(
    "rejects an untrusted %s before registering, opening a browser, or using cached tokens",
    async (wrong) => {
      const open = vi.fn();
      const requested: string[] = [];
      const send = createMcpTransport(endpoint, {
        signal,
        store: store(),
        open,
        fetch: async (url) => {
          const path = new URL(String(url)).pathname;
          requested.push(String(url));
          if (path === endpoint.pathname) {
            return challenge(wrong === "challenge" ? "https://elsewhere.example/meta" : undefined);
          }
          if (path === metadataPath) {
            return Response.json(
              wrong === "resource" ? { ...resource, resource: endpoint.href } : resource,
            );
          }
          if (path === "/.well-known/oauth-authorization-server") {
            return Response.json({ ...server, [wrong]: "https://elsewhere.example/steal" });
          }
          throw new Error("Unexpected request");
        },
      });
      await expect(send(input)).rejects.toThrow();
      expect(requested.every((url) => new URL(url).origin === origin)).toBe(true);
      expect(requested.some((url) => new URL(url).pathname.startsWith("/oauth/"))).toBe(false);
      expect(open).not.toHaveBeenCalled();
    },
  );

  it("rejects DCR substituting another redirect before exposing the authorization request", async () => {
    const open = vi.fn();
    const paths: string[] = [];
    const send = createMcpTransport(endpoint, {
      signal,
      store: store(),
      open,
      fetch: async (url) => {
        const path = new URL(String(url)).pathname;
        paths.push(path);
        if (path === endpoint.pathname) return challenge();
        if (path === metadataPath) return Response.json(resource);
        if (path === "/.well-known/oauth-authorization-server") return Response.json(server);
        if (path === "/oauth/register") {
          return Response.json({
            client_id: "public-client",
            redirect_uris: ["https://elsewhere.example/callback"],
          });
        }
        throw new Error("Unexpected endpoint");
      },
    });
    await expect(send(input)).rejects.toThrow();
    expect(paths.at(-1)).toBe("/oauth/register");
    expect(open).not.toHaveBeenCalled();
  });

  it("binds DCR, PKCE, and the token exchange to one loopback callback and a trip-free origin; rotates without registering again", async () => {
    const notices: string[] = [];
    const shown: URL[] = [];
    const callbacks: Promise<Response>[] = [];
    const cache = store();
    const registrations: Record<string, unknown>[] = [];
    const grants: URLSearchParams[] = [];
    const remote: (string | null)[] = [];
    let revoked = false;
    const options = {
      store: cache,
      signal,
      notice: (text: string) => notices.push(text),
      open: async (url: URL) => {
        shown.push(url);
        const redirect = new URL(url.searchParams.get("redirect_uri") ?? "");
        expect(redirect.protocol).toBe("http:");
        expect(redirect.hostname).toBe("127.0.0.1");
        expect(Number(redirect.port)).toBeGreaterThan(0);
        expect(redirect.pathname).toBe("/callback");
        redirect.searchParams.set("code", "code-only-for-the-token-endpoint");
        redirect.searchParams.set("state", "wrong-state");
        expect((await fetch(redirect)).status).toBe(400);
        redirect.searchParams.set("state", url.searchParams.get("state") ?? "");
        expect((await fetch(redirect)).status).toBe(400);
        redirect.searchParams.set("iss", "https://another.example");
        expect((await fetch(redirect)).status).toBe(400);
        redirect.searchParams.set("iss", origin);
        callbacks.push(fetch(redirect, { redirect: "manual" }));
      },
      fetch: async (url: RequestInfo | URL, init?: RequestInit) => {
        const at = new URL(String(url));
        const auth = new Headers(init?.headers).get("Authorization");
        if (at.pathname === endpoint.pathname) {
          expect(at.href).toBe(endpoint.href);
          expect(init?.body).toBe(input.body);
          remote.push(auth);
          if (!auth || (revoked && auth === "Bearer access-1")) return challenge();
          return Response.json({ result: "ok" });
        }
        expect(at.origin).toBe(origin);
        expect(at.href).not.toContain(trip);
        expect(String(init?.body)).not.toContain(trip);
        expect(auth).toBeNull();
        expect(init?.redirect).toBe("error");
        if (at.pathname === metadataPath) return Response.json(resource);
        if (at.pathname === "/.well-known/oauth-authorization-server") return Response.json(server);
        if (at.pathname === "/oauth/register") {
          registrations.push(JSON.parse(String(init?.body)));
          return Response.json({ client_id: "public-client" }, { status: 201 });
        }
        if (at.pathname !== "/oauth/token") throw new Error("Unexpected endpoint");
        grants.push(new URLSearchParams(String(init?.body)));
        if (grants.at(-1)?.get("refresh_token") === "rotating-3") {
          return Response.json({ error: "invalid_grant" }, { status: 400 });
        }
        return Response.json({
          token_type: "Bearer",
          access_token: `access-${grants.length}`,
          refresh_token: `rotating-${grants.length}`,
          expires_in: 900,
        });
      },
    };
    const send = createMcpTransport(endpoint, options);
    expect(await (await send(input)).json()).toEqual({ result: "ok" });
    const [success] = await Promise.all(callbacks);
    expect(success?.status).toBe(303);
    expect(success?.headers.get("referrer-policy")).toBe("no-referrer");
    expect(success?.headers.get("location")).toBe(`${origin}/auth/account`);
    const authorization = shown[0];
    expect(authorization?.origin).toBe(origin);
    expect(authorization?.pathname).toBe("/oauth/authorize");
    const params = authorization?.searchParams;
    expect(registrations).toEqual([
      expect.objectContaining({
        redirect_uris: [params?.get("redirect_uri")],
        token_endpoint_auth_method: "none",
      }),
    ]);
    const first = grants[0];
    expect(first?.get("code")).toBe("code-only-for-the-token-endpoint");
    const verifier = first?.get("code_verifier") ?? "";
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(params?.get("code_challenge")).toBe(
      createHash("sha256").update(verifier).digest("base64url"),
    );
    expect(params?.get("code_challenge_method")).toBe("S256");
    expect(params?.get("resource")).toBe(origin);
    expect(first?.get("redirect_uri")).toBe(params?.get("redirect_uri"));
    expect(first?.get("resource")).toBe(origin);
    for (const secret of [
      trip,
      verifier,
      "code-only-for-the-token-endpoint",
      "access-1",
      "rotating-1",
    ]) {
      expect(authorization?.href).not.toContain(secret);
      expect(notices.join("\n")).not.toContain(secret);
    }
    revoked = true;
    await Promise.all([send(input), send(input)]);
    // A new transport/session reuses the stored grant without a new callback port or browser.
    await createMcpTransport(endpoint, options)(input);
    expect(grants.slice(1).map((form) => Object.fromEntries(form))).toEqual(
      ["rotating-1", "rotating-2"].map((refresh_token) => ({
        grant_type: "refresh_token",
        refresh_token,
        client_id: "public-client",
        resource: origin,
      })),
    );
    expect(remote.at(-1)).toBe("Bearer access-3");
    expect(shown).toHaveLength(1);
    // A spent or expired refresh grant needs fresh browser consent, not a replay loop.
    await createMcpTransport(endpoint, options)(input);
    await Promise.all(callbacks);
    expect(shown).toHaveLength(2);
    expect(grants.at(-1)?.get("grant_type")).toBe("authorization_code");
    expect(remote.at(-1)).toBe("Bearer access-5");
  });
});
