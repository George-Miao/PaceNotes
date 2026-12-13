import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestIssuer } from "../../../tests/support/identity-provider";
import { type AuthConfig, parseAuthConfig } from "./config.server";
import { beginOidcLogin, finishOidcLogin } from "./oidc.server";

const issuer = createTestIssuer("https://issuer.test");
const config: AuthConfig = {
  origin: "http://127.0.0.1:3000",
  issuer: issuer.origin,
  clientId: issuer.client,
  clientSecret: issuer.secret,
  claim: { name: "groups", value: "editors" },
  admissionPolicy: "test",
};

function useIssuer(handle: (request: Request) => Promise<Response>) {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    handle(new Request(input, init)),
  );
}

beforeEach(() => useIssuer(issuer.handle));
afterEach(() => vi.unstubAllGlobals());

async function authorize(settings: AuthConfig) {
  const transaction = await beginOidcLogin(settings);
  const response = await fetch(transaction.url, { redirect: "manual" });
  const location = response.headers.get("location");
  if (!location) throw new Error("Test issuer did not return an authorization code");
  return { transaction, search: new URL(location).search };
}

it("uses the stable subject and accepts only an exact string or group member", async () => {
  const login = await authorize(config);
  const identity = await finishOidcLogin(config, login.search, login.transaction);
  expect(identity).toEqual({ subject: expect.any(String), admitted: true });
  for (const [claim, admitted] of [
    [{ name: "sub", value: identity.subject }, true],
    [{ name: "groups", value: "Editors" }, false],
    [{ name: "missing-claim", value: "undefined" }, false],
  ] as const) {
    const settings = { ...config, claim };
    const next = await authorize(settings);
    expect(await finishOidcLogin(settings, next.search, next.transaction)).toEqual({
      subject: identity.subject,
      admitted,
    });
  }
});

it.each(["state", "nonce", "verifier"] as const)("rejects a mismatched %s", async (field) => {
  const { transaction, search } = await authorize(config);
  await expect(
    finishOidcLogin(config, search, { ...transaction, [field]: "a".repeat(43) }),
  ).rejects.toThrow();
});

it.each(["", "client_secret_basic", "client_secret_post"])(
  "uses the registered method when an issuer offers both secret methods (setting: %s)",
  async (method) => {
    const settings = parseAuthConfig({
      PACENOTES_AUTH_ORIGIN: config.origin,
      PACENOTES_OIDC_ISSUER: issuer.origin,
      PACENOTES_OIDC_CLIENT_ID: issuer.client,
      PACENOTES_OIDC_CLIENT_SECRET: issuer.secret,
      PACENOTES_OIDC_TOKEN_AUTH_METHOD: method,
    });
    if (!settings) throw new Error("Expected a confidential client");
    useIssuer(async (request) => {
      if (request.url === `${issuer.origin}/token`) {
        const form = new URLSearchParams(await request.clone().text());
        const post = method === "client_secret_post";
        if (request.headers.has("authorization") === post || form.has("client_secret") !== post) {
          return Response.json({ error: "invalid_client" }, { status: 401 });
        }
      }
      return issuer.handle(request);
    });
    const { transaction, search } = await authorize(settings);
    expect((await finishOidcLogin(settings, search, transaction)).admitted).toBe(true);
  },
);

it("never sends Basic credentials to an issuer that advertises only client_secret_post", async () => {
  const settings = { ...config };
  let sentBasic = false;
  useIssuer(async (request) => {
    if (request.url === `${issuer.origin}/token` && request.headers.has("authorization")) {
      sentBasic = true;
      return Response.json({ error: "invalid_client" }, { status: 401 });
    }
    const response = await issuer.handle(request);
    if (!request.url.endsWith("/.well-known/openid-configuration")) return response;
    return Response.json({
      ...(await response.json()),
      token_endpoint_auth_methods_supported: ["client_secret_post"],
    });
  });
  const { transaction, search } = await authorize(settings);
  expect((await finishOidcLogin(settings, search, transaction)).admitted).toBe(true);

  const incompatible: AuthConfig = { ...config, tokenAuthMethod: "client_secret_basic" };
  const next = await authorize(incompatible);
  await expect(finishOidcLogin(incompatible, next.search, next.transaction)).rejects.toThrow();
  expect(sentBasic).toBe(false);
});

it.each([{ iss: "https://other-issuer.test" }, { aud: "different-client" }, { exp: 1 }])(
  "rejects a signed ID token with invalid issuer, audience, or expiry: %o",
  async (claims) => {
    const invalid = createTestIssuer(issuer.origin, claims);
    useIssuer(invalid.handle);
    const settings = { ...config, clientSecret: invalid.secret };
    const { transaction, search } = await authorize(settings);
    await expect(finishOidcLogin(settings, search, transaction)).rejects.toThrow();
  },
);

it("rejects an ID token with valid claims but a signature that does not verify", async () => {
  const { transaction, search } = await authorize(config);
  const upstream = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const response = await upstream(request);
    if (request.url !== `${config.issuer}/token`) return response;
    const tokens = await response.json();
    const lastDot = tokens.id_token.lastIndexOf(".");
    return Response.json({ ...tokens, id_token: `${tokens.id_token.slice(0, lastDot)}.AA` });
  });
  await expect(finishOidcLogin(config, search, transaction)).rejects.toMatchObject({
    code: "OAUTH_INVALID_RESPONSE",
  });
});
