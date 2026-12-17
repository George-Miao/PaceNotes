import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { gohanAccount } from "./gohan.server";
import {
  account,
  authorizationMetadata,
  authorize,
  register,
  resourceMetadata,
  token,
} from "./oauth.server";

const origin = "https://planner.example";
const config = vi.hoisted(() => vi.fn());
vi.mock("./config.server", () => ({ authConfig: config }));
vi.mock("./session.server", () => ({ getSession: () => Promise.resolve(null) }));
// None of these public discovery and rejection paths requires a database connection.
vi.mock("../../db/client", () => ({
  sql: () => {
    throw new Error("Unexpected database access");
  },
}));

beforeEach(() => {
  config.mockReturnValue({ origin, admissionPolicy: "test" });
  vi.stubEnv("PACENOTES_EXTERNAL_ENABLED", "true");
  vi.stubEnv("PACENOTES_GOHAN_URL", "https://gohan.example");
  vi.stubEnv("PACENOTES_GOHAN_ENCRYPTION_KEY", "ab".repeat(32));
});
afterEach(() => vi.unstubAllEnvs());

it("publishes the configured origin, never a request host or trip URL, to public clients", async () => {
  const request = new Request("https://untrusted.example/.well-known/oauth-protected-resource");
  expect(await resourceMetadata(request).json()).toMatchObject({
    resource: origin,
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
  });
  expect(await authorizationMetadata(request).json()).toMatchObject({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
  });
});

it("never exposes OAuth without a configured issuer, or registers/issues tokens with external access disabled", async () => {
  vi.stubEnv("PACENOTES_EXTERNAL_ENABLED", "false");
  const post = new Request(`${origin}/oauth/register`, { method: "POST" });
  expect((await register(post, "127.0.0.1")).status).toBe(404);
  expect((await token(post)).status).toBe(404);
  expect((await authorize(new Request(`${origin}/oauth/authorize`))).status).toBe(404);
  config.mockReturnValue(null);
  expect(resourceMetadata(new Request(origin)).status).toBe(404);
  expect((await account(new Request(`${origin}/auth/account`))).status).toBe(404);
});

it.each([
  "http://app.example/callback",
  "https://user@app.example/callback",
  "https://app.example/callback#",
  "https://*.example/callback",
  "javascript:alert(1)",
])("rejects an unsafe redirect at registration: %s", async (uri) => {
  const request = new Request(`${origin}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ redirect_uris: [uri], token_endpoint_auth_method: "none" }),
  });
  const response = await register(request, "127.0.0.1");
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: "invalid_redirect_uri" });
});

it.each([null, "null", "https://other.example"])(
  "rejects browser writes with an untrusted Origin (%s)",
  async (sender) => {
    for (const [path, handler] of [
      ["/auth/account", account],
      ["/auth/gohan", gohanAccount],
      ["/oauth/authorize", authorize],
    ] as const) {
      const response = await handler(
        new Request(origin + path, {
          method: "POST",
          headers: sender ? { Origin: sender } : {},
          body: new URLSearchParams({ action: "create", name: "remote", decision: "allow" }),
        }),
      );
      expect(response.status).toBe(403);
    }
  },
);

it("requires a browser login for Gohan even when external access is disabled", async () => {
  vi.stubEnv("PACENOTES_EXTERNAL_ENABLED", "false");
  const url = `${origin}/auth/gohan`;
  const response = await gohanAccount(new Request(url));
  expect(response.headers.get("location")).toBe("/auth/login?returnTo=%2Fauth%2Fgohan");
  const denied = await gohanAccount(
    new Request(url, {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: "Bearer pn_key_value",
        "X-PaceNotes-Action": "gohan",
      },
      body: new URLSearchParams({ action: "disconnect" }),
    }),
  );
  expect(denied.status).toBe(401);
  vi.stubEnv("PACENOTES_GOHAN_ENCRYPTION_KEY", "");
  expect((await gohanAccount(new Request(url))).status).toBe(404);
});

it("does not accept an external bearer as a browser identity", async () => {
  const response = await account(
    new Request(`${origin}/auth/account`, {
      method: "POST",
      headers: { Origin: origin, Authorization: "Bearer pn_key_value" },
      body: new URLSearchParams({ action: "create", name: "remote" }),
    }),
  );
  expect(response.status).toBe(401);
});
