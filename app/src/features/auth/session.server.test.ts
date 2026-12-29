import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { preferredUiLanguage } from "../trip/browser-language";
import { createTripText } from "../trip/language";
import { callback, getSession, login, logout } from "./session.server";

const origin = "https://trips.example";

// These rejection paths must work without starting a database or contacting the issuer.
vi.mock("../../db/client", () => ({
  sql: () => {
    throw new Error("Unexpected database access");
  },
}));
beforeAll(() => {
  vi.stubEnv("PACENOTES_AUTH_ORIGIN", origin);
  vi.stubEnv("PACENOTES_OIDC_ISSUER", "https://issuer.invalid");
  vi.stubEnv("PACENOTES_OIDC_CLIENT_ID", "test");
  vi.stubEnv("PACENOTES_OIDC_CLIENT_SECRET", "test-secret");
  vi.stubEnv("PACENOTES_OIDC_CLAIM", undefined);
  vi.stubEnv("PACENOTES_OIDC_CLAIM_VALUE", undefined);
});
afterAll(() => vi.unstubAllEnvs());

it.each([
  "https://other.example/private-trip",
  "//other.example/private-trip",
  "/\\other.example/private-trip",
  "/.//other.example/private-trip",
])("rejects a non-local return target rather than forwarding it: %s", async (returnTo) => {
  const url = new URL("/auth/login", origin);
  url.searchParams.set("returnTo", returnTo);
  const response = await login(new Request(url));
  expect(response.status).toBe(400);
  expect(response.headers.has("location")).toBe(false);
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(await response.text()).not.toContain("private-trip");
});

it.each([
  ["zh-Hant", "zh-TW"],
  ["zh-Hant-HK", "zh-TW"],
  ["zh-MO", "zh-TW"],
  ["zh-Hans", "zh-CN"],
  ["fr-CA", "fr"],
] as const)(
  "uses the same language for the browser and sign-in errors: %s",
  async (tag, locale) => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal("navigator", { languages: ["nl", tag, "en"] });
    try {
      expect(preferredUiLanguage()).toBe(locale);
      const response = await callback(
        new Request(`${origin}/auth/callback`, {
          headers: { "Accept-Language": `nl, en;q=0.3, ja;q=0, ${tag};q=0.9` },
        }),
      );
      expect(await response.text()).toBe(createTripText(locale)("authSignInFailed"));
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

it("ignores an unsupported UI language cookie on sign-in errors", async () => {
  const response = await callback(
    new Request(`${origin}/auth/callback`, {
      headers: { Cookie: "pacenotes-ui-language=invalid", "Accept-Language": "ja" },
    }),
  );
  expect(await response.text()).toBe(createTripText("ja")("authSignInFailed"));
});

it("does not finish a provider callback using state and code from a different browser", async () => {
  const response = await callback(
    new Request(`${origin}/auth/callback?code=secret-code&state=public`),
  );
  expect(response.status).toBe(400);
  expect(response.headers.has("set-cookie")).toBe(false);
  expect(await response.text()).not.toContain("secret-code");
});

it("does not accept a bearer token or a plaintext cookie name as an HTTPS browser session", async () => {
  const value = "x".repeat(43);
  expect(await getSession(new Headers({ authorization: `Bearer ${value}` }))).toBeNull();
  expect(await getSession(new Headers({ cookie: `pacenotes-session=${value}` }))).toBeNull();
});

it("only signs out on a same-origin POST and never sends a session beyond the host", async () => {
  const target = new URL("/auth/logout", origin);
  expect((await logout(new Request(target))).status).toBe(405);
  for (const sender of ["https://evil.example", "null", ""]) {
    const response = await logout(
      new Request(target, { method: "POST", headers: { Origin: sender } }),
    );
    expect(response.status).toBe(403);
    expect(response.headers.has("set-cookie")).toBe(false);
  }
  const response = await logout(
    new Request(target, { method: "POST", headers: { Origin: origin } }),
  );
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe(`${origin}/`);
  const session = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith("__Host-pacenotes-session="));
  expect(session).toContain("Secure");
  expect(session).toContain("HttpOnly");
  expect(session).toContain("Max-Age=0");
  expect(session).not.toContain("Domain=");
  const offline = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith("__Host-pacenotes-offline="));
  expect(offline).toContain("Secure");
  expect(offline).toContain("Max-Age=0");
});
