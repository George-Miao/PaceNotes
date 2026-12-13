import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { authConfig } from "./config.server";
import type * as GrantStore from "./grants.server";
import type * as OAuthServer from "./oauth.server";

// Opt in with a test database whose user can create schemas. All data, including DCR rate
// buckets, lives in a private disposable schema. The production session/credential code runs.
const database = process.env.PACENOTES_GRANTS_TEST_DATABASE_URL;
describe.skipIf(!database)("PostgreSQL grant authority", () => {
  const schema = `grants_test_${randomUUID().replaceAll("-", "")}`;
  const origin = "https://grants.example";
  const redirectUri = "http://127.0.0.1:41673/callback";
  let admin: postgres.Sql;
  let sql: postgres.Sql;
  let routes: typeof OAuthServer;
  let credentials: typeof GrantStore;
  let policy: string;

  beforeAll(async () => {
    if (!database) throw new Error("A grant test database is required");
    admin = postgres(database, { max: 1, onnotice: () => {} });
    await admin`CREATE SCHEMA ${admin(schema)}`;
    // The DB client captures DATABASE_URL at module load. Import its consumers only once
    // this test schema exists, never against an unrelated process-wide connection.
    const url = new URL(database);
    url.searchParams.set("search_path", schema);
    vi.stubEnv("DATABASE_URL", url.href);
    vi.stubEnv("PACENOTES_EXTERNAL_ENABLED", "true");
    vi.stubEnv("PACENOTES_AUTH_ORIGIN", origin);
    vi.stubEnv("PACENOTES_OIDC_ISSUER", "https://issuer.example");
    vi.stubEnv("PACENOTES_OIDC_CLIENT_ID", "fixture");
    vi.stubEnv("PACENOTES_OIDC_CLIENT_SECRET", "fixture-secret");
    vi.stubEnv("PACENOTES_OIDC_CLAIM", "");
    vi.stubEnv("PACENOTES_OIDC_CLAIM_VALUE", "");
    ({ sql } = await import("../../db/client"));
    for (const file of [
      "0002_external_access.sql",
      "0003_auth_identity.sql",
      "0004_auth_grants.sql",
    ]) {
      await sql
        .unsafe(await readFile(new URL(`../../../drizzle/${file}`, import.meta.url), "utf8"))
        .simple();
    }
    routes = await import("./oauth.server");
    credentials = await import("./grants.server");
    const config = authConfig();
    if (!config) throw new Error("Expected fixture authority");
    policy = config.admissionPolicy;
  });
  afterAll(async () => {
    try {
      if (sql) await sql.end();
      if (admin) await admin`DROP SCHEMA IF EXISTS ${admin(schema)} CASCADE`;
    } finally {
      if (admin) await admin.end();
      vi.unstubAllEnvs();
    }
  });

  async function browser() {
    const account = randomUUID();
    const session = randomBytes(32).toString("base64url");
    await sql`INSERT INTO auth_accounts (id, issuer, subject, admission_policy, admitted_at)
      VALUES (${account}, 'https://issuer.example', ${account}, ${policy}, now())`;
    await sql`INSERT INTO auth_sessions (account_id, token_hash, expires_at) VALUES
      (${account}, ${createHash("sha256").update(session).digest("hex")}, now() + interval '1 day')`;
    return { account, headers: { Cookie: `__Host-pacenotes-session=${session}`, Origin: origin } };
  }
  function post(path: string, fields: Record<string, string>, headers?: HeadersInit) {
    return new Request(origin + path, {
      method: "POST",
      headers: headers ?? {},
      body: new URLSearchParams(fields),
    });
  }
  async function register(address: string, name = "Native app") {
    return routes.register(
      new Request(`${origin}/oauth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: name,
          redirect_uris: [redirectUri],
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
        }),
      }),
      address,
    );
  }

  it("enforces exact redirect/resource/PKCE binding and one redemption across concurrent connections", async () => {
    const { headers } = await browser();
    const registration = await register(randomUUID(), "<Unverified>");
    expect(registration.status).toBe(201);
    const { client_id: client } = await registration.json();
    const verifier = randomBytes(32).toString("base64url");
    const args = {
      client_id: client,
      response_type: "code",
      redirect_uri: redirectUri,
      resource: origin,
      state: "client-state",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    };
    const path = `/oauth/authorize?${new URLSearchParams(args)}`;
    const otherUri = `${redirectUri}/`;
    const mismatched = new Request(
      `${origin}/oauth/authorize?${new URLSearchParams({ ...args, redirect_uri: otherUri })}`,
      { headers },
    );
    const invalid = await routes.authorize(mismatched);
    expect(invalid.status).toBe(400);
    expect(invalid.headers.has("location")).toBe(false);
    const consent = await routes.authorize(new Request(origin + path, { headers }));
    expect(consent.status).toBe(200);
    expect(await consent.text()).toContain("&lt;Unverified&gt;");
    const denied = await routes.authorize(post(path, { decision: "deny" }, headers));
    expect(new URL(denied.headers.get("Location") ?? "").searchParams.get("error")).toBe(
      "access_denied",
    );
    const approval = await routes.authorize(post(path, { decision: "allow" }, headers));
    const callback = new URL(approval.headers.get("Location") ?? "");
    expect(callback.searchParams.get("iss")).toBe(origin);
    expect(callback.searchParams.get("state")).toBe("client-state");
    const code = callback.searchParams.get("code");
    if (!code) throw new Error("Expected an authorization code");
    // An existing approval does not silently mint another code.
    expect((await routes.authorize(new Request(origin + path, { headers }))).status).toBe(200);
    const redeem = (changes: Record<string, string> = {}) =>
      routes.token(
        post("/oauth/token", {
          grant_type: "authorization_code",
          client_id: client,
          redirect_uri: redirectUri,
          code_verifier: verifier,
          resource: origin,
          code,
          ...changes,
        }),
      );
    expect((await redeem({ redirect_uri: otherUri })).status).toBe(400);
    expect((await redeem({ resource: `${origin}/mcp/v1/trips/unknown` })).status).toBe(400);
    expect((await redeem({ code_verifier: "z".repeat(43) })).status).toBe(400);
    const exchanges = await Promise.all([redeem(), redeem()]);
    expect(exchanges.map((response) => response.status).sort()).toEqual([200, 400]);
    const success = exchanges.find((response) => response.ok);
    if (!success) throw new Error("Missing successful exchange");
    const pair = await success.json();
    expect(pair.expires_in).toBe(900);
    // The second presentation revokes the family of the already-redeemed code.
    expect(await credentials.authenticateCredential(pair.access_token)).toBeNull();
  });

  it("bounds key use by admission, isolates owners, and closes watches on a database-side denial", async () => {
    const owner = await browser();
    const stranger = await browser();
    const creation = await routes.account(
      post(
        "/auth/account",
        { action: "create", name: "Owner key" },
        { ...owner.headers, "X-PaceNotes-Action": "keys" },
      ),
    );
    expect(creation.headers.get("cache-control")).toBe("no-store");
    const key = /<code id="issued-key"[^>]*>([^<]+)<\/code>/.exec(await creation.text())?.[1];
    if (!key) throw new Error("Expected a one-time key");
    const accountPage = (headers: HeadersInit) =>
      routes.account(new Request(`${origin}/auth/account`, { headers }));
    const listing = await (await accountPage(owner.headers)).text();
    expect(listing).not.toContain(key);
    const date = /<time dateTime="([^"]+)"/i.exec(listing)?.[1];
    expect(Date.parse(date ?? "") - Date.now()).toBeGreaterThan(89 * 86_400_000);
    expect(await (await accountPage(stranger.headers)).text()).not.toContain("Owner key");
    const identity = await credentials.authenticateCredential(key);
    if (!identity) throw new Error("Expected an active key");
    expect(identity.expiresAt - Date.now()).toBeLessThanOrEqual(30 * 86_400_000);
    await routes.account(
      post(
        "/auth/account",
        { action: "revoke", id: identity.id },
        { ...stranger.headers, "X-PaceNotes-Action": "keys" },
      ),
    );
    expect(await credentials.authenticateCredential(key)).not.toBeNull();
    // Register before a transaction on a separate PostgreSQL connection commits its denial.
    const closed = Promise.withResolvers<void>();
    const watch = credentials.watchCredential(key, closed.resolve);
    await admin`UPDATE ${admin(`${schema}.auth_accounts`)} SET admitted_at = NULL WHERE id = ${owner.account}`;
    const stop = await watch;
    try {
      await closed.promise;
    } finally {
      stop();
    }
    await sql`UPDATE auth_accounts SET admitted_at = now() WHERE id = ${owner.account}`;
    expect(await credentials.authenticateCredential(key)).toBeNull();
    // Re-admission must not resurrect the revoked secret.
    expect(await (await accountPage(owner.headers)).text()).not.toContain("Owner key");
  });

  it("closes a quiet stream at its admission deadline even when the worker wall clock is slow", async () => {
    const owner = await browser();
    const config = authConfig();
    if (!config) throw new Error("Expected fixture authority");
    const key = await credentials.createKey(owner.account, "Quiet stream", 90, config);
    if (!key) throw new Error("Expected key");
    await sql`UPDATE auth_accounts SET admitted_at = now() - interval '720 hours' + interval '1.5 seconds'
      WHERE id = ${owner.account}`;
    let closed = false;
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() - 86_400_000);
    let stop: (() => void) | undefined;
    try {
      stop = await credentials.watchCredential(key, () => {
        closed = true;
      });
    } finally {
      clock.mockRestore();
    }
    try {
      expect(closed).toBe(false);
      await expect.poll(() => closed, { interval: 20, timeout: 3_000 }).toBe(true);
    } finally {
      stop?.();
    }
  });

  it("limits public registrations per network peer without trusting client-supplied names", async () => {
    const address = randomUUID();
    // Include an hour boundary without assuming exactly how many concurrent requests win.
    const registrations = await Promise.all(
      Array.from({ length: 41 }, (_, index) => register(address, `App ${index}`)),
    );
    expect(registrations.some((response) => response.status === 201)).toBe(true);
    expect(registrations.some((response) => response.status === 429)).toBe(true);
    expect((await register(randomUUID())).status).toBe(201);
  });
});
