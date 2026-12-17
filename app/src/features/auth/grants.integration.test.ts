import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Connections from "../gohan/connection.server";
import { authConfig } from "./config.server";
import type * as GohanServer from "./gohan.server";
import type * as GrantStore from "./grants.server";
import type * as OAuthServer from "./oauth.server";

// Opt in with a test database whose user can create schemas. All data, including DCR rate
// buckets, lives in a private disposable schema. The production session/credential code runs.
const database = process.env.PACENOTES_GRANTS_TEST_DATABASE_URL;
describe.skipIf(!database)("PostgreSQL grant authority", () => {
  const schema = `grants_test_${randomUUID().replaceAll("-", "")}`;
  const origin = "https://grants.example";
  const gohanOrigin = "https://gohan.example";
  const encryptionKey = randomBytes(32).toString("hex");
  const redirectUri = "http://127.0.0.1:41673/callback";
  let admin: postgres.Sql;
  let sql: postgres.Sql;
  let routes: typeof OAuthServer;
  let credentials: typeof GrantStore;
  let connections: typeof Connections;
  let gohanAccount: typeof GohanServer.gohanAccount;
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
      "0010_gohan.sql",
    ]) {
      await sql
        .unsafe(await readFile(new URL(`../../../drizzle/${file}`, import.meta.url), "utf8"))
        .simple();
    }
    routes = await import("./oauth.server");
    credentials = await import("./grants.server");
    connections = await import("../gohan/connection.server");
    ({ gohanAccount } = await import("./gohan.server"));
    const config = authConfig();
    if (!config) throw new Error("Expected fixture authority");
    policy = config.admissionPolicy;
  });
  beforeEach(() => {
    vi.stubEnv("PACENOTES_EXTERNAL_ENABLED", "true");
    vi.stubEnv("PACENOTES_GOHAN_URL", gohanOrigin);
    vi.stubEnv("PACENOTES_GOHAN_ENCRYPTION_KEY", encryptionKey);
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => {
    try {
      if (sql) await sql.end();
      if (admin) await admin`DROP SCHEMA IF EXISTS ${admin(schema)} CASCADE`;
    } finally {
      if (admin) await admin.end();
      vi.unstubAllEnvs();
    }
  });

  type Browser = { account: string; headers: { Cookie: string; Origin: string } };
  async function browser(): Promise<Browser> {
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

  function gohan(owner: Browser, fields: Record<string, string>) {
    return gohanAccount(
      post(
        "/auth/gohan",
        { gohanOrigin, ...fields },
        {
          ...owner.headers,
          "X-PaceNotes-Action": "gohan",
        },
      ),
    );
  }
  function keys(owner: Browser, fields: Record<string, string>) {
    return routes.account(
      post("/auth/account", fields, {
        ...owner.headers,
        "X-PaceNotes-Action": "keys",
      }),
    );
  }
  async function preview(owner: Browser, token: string) {
    const response = await gohan(owner, { action: "verify", token });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).not.toContain(token);
    const id = /name="id" value="([^"]+)"/.exec(html)?.[1];
    if (!id) throw new Error("Expected a confirmation form");
    return { id, html };
  }

  it("shows the verified author and grants before connecting; disconnect suspends rather than revokes keys", async () => {
    const owner = await browser();
    const stranger = await browser();
    const token = `gohan_${randomBytes(24).toString("base64url")}`;
    const replacement = `gohan_${randomBytes(24).toString("base64url")}`;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url !== `${gohanOrigin}/api/me`) throw new Error("Unexpected destination");
      const bearer = new Headers(init.headers).get("Authorization");
      const user =
        bearer === `Bearer ${token}`
          ? { id: 1, name: "Mai" }
          : bearer === `Bearer ${replacement}`
            ? { id: 2, name: "Jun" }
            : null;
      return Response.json({ user, access: { status: "ok", admin: false } });
    });
    const created = await keys(owner, { action: "create", name: "Writer" });
    const key = /<code id="issued-key"[^>]*>([^<]+)</.exec(await created.text())?.[1];
    if (!key) throw new Error("Expected key");
    const grant = await credentials.authenticateCredential(key);
    if (!grant) throw new Error("Expected active credential");
    const first = await preview(owner, token);
    expect(first.html).toContain("Mai");
    expect(first.html).toContain("Writer");
    expect(first.html).toContain("add restaurants on your behalf");
    expect(await connections.connectedGohan(owner.account)).toBeNull();
    expect(await connections.hasGohanAccess(grant.id)).toBe(false);
    expect((await gohan(stranger, { action: "connect", id: first.id })).status).toBe(409);
    const connected = await gohan(owner, { action: "connect", id: first.id });
    expect(await connected.text()).not.toContain(token);
    expect((await gohan(owner, { action: "connect", id: first.id })).status).toBe(409);
    const access = await connections.grantedGohan(grant.id);
    expect(access.user.name).toBe("Mai");
    const config = authConfig();
    if (!config) throw new Error("Expected fixture authority");
    const other = await credentials.createKey(stranger.account, "Other", 90, config);
    const foreign = other && (await credentials.authenticateCredential(other));
    if (!foreign) throw new Error("Expected another account's key");
    expect(await connections.hasGohanAccess(foreign.id)).toBe(false);

    const next = await preview(owner, replacement);
    expect(next.html).toContain("Jun");
    expect(next.html).toContain("Mai");
    expect(next.html).toContain("Writer");
    expect((await connections.grantedGohan(grant.id)).user.name).toBe("Mai");
    const added = await credentials.createKey(owner.account, "Second key", 90, config);
    const second = added && (await credentials.authenticateCredential(added));
    if (!second) throw new Error("Expected another key");
    expect((await connections.grantedGohan(second.id)).user.name).toBe("Mai");
    expect((await gohan(owner, { action: "connect", id: next.id })).status).toBe(409);
    const approved = await preview(owner, replacement);
    expect(approved.html).toContain("Second key");
    expect(approved.html).not.toContain("Other");
    expect((await gohan(owner, { action: "connect", id: approved.id })).status).toBe(200);
    const changed = await connections.grantedGohan(grant.id);
    expect((await connections.grantedGohan(second.id)).connectionId).toBe(changed.connectionId);
    expect(changed.connectionId).not.toBe(access.connectionId);
    expect(changed.user.name).toBe("Jun");
    expect((await gohan(owner, { action: "disconnect", id: access.connectionId })).status).toBe(
      409,
    );
    expect((await gohan(owner, { action: "disconnect", id: changed.connectionId })).status).toBe(
      200,
    );
    expect(await connections.connectedGohan(owner.account)).toBeNull();
    expect(await connections.hasGohanAccess(grant.id)).toBe(false);
    expect(await credentials.authenticateCredential(key)).not.toBeNull();
    const resume = await preview(owner, token);
    expect(resume.html).toContain("Writer");
    await gohan(owner, { action: "connect", id: resume.id });
    expect(await connections.hasGohanAccess(grant.id)).toBe(true);
    await keys(owner, { action: "revoke", id: grant.id });
    await expect(connections.grantedGohan(grant.id)).rejects.toMatchObject({ code: "forbidden" });
    expect((await connections.grantedGohan(second.id)).user.name).toBe("Mai");
  });

  it("binds the token to the account and site, and keeps Gohan usable without the external API", async () => {
    const owner = await browser();
    const stranger = await browser();
    const token = `gohan_${randomBytes(24).toString("base64url")}`;
    vi.stubEnv("PACENOTES_EXTERNAL_ENABLED", "false");
    vi.stubGlobal("fetch", async () =>
      Response.json({
        user: { id: 1, name: "Mai" },
        access: { status: "ok", admin: false },
      }),
    );
    const { id } = await preview(owner, token);
    await gohan(owner, { action: "connect", id });
    expect((await connections.connectedGohan(owner.account))?.token).toBe(token);
    const settings = () =>
      gohanAccount(new Request(`${origin}/auth/gohan`, { headers: owner.headers }));
    const html = await (await settings()).text();
    expect(html).toContain("Mai");
    expect(html).not.toContain(token);
    vi.stubGlobal("fetch", async () => Response.json({ user: null, access: null }));
    expect(await (await settings()).text()).toContain("expired Gohan token");
    vi.stubEnv("PACENOTES_GOHAN_ENCRYPTION_KEY", randomBytes(32).toString("hex"));
    await expect(connections.connectedGohan(owner.account)).rejects.toMatchObject({
      code: "connect",
    });
    vi.stubEnv("PACENOTES_GOHAN_ENCRYPTION_KEY", encryptionKey);
    const other = "https://other.example";
    vi.stubEnv("PACENOTES_GOHAN_URL", other);
    const outbound = vi.fn();
    vi.stubGlobal("fetch", outbound);
    expect(await connections.connectedGohan(owner.account)).toBeNull();
    expect((await gohan(owner, { action: "verify", token })).status).toBe(400);
    expect(outbound).not.toHaveBeenCalled();
    // Even moving valid ciphertext under a new account or origin must fail closed.
    await sql`UPDATE gohan_connections SET origin = ${other} WHERE account_id = ${owner.account}`;
    await expect(connections.connectedGohan(owner.account)).rejects.toMatchObject({
      code: "connect",
    });
    vi.stubEnv("PACENOTES_GOHAN_URL", gohanOrigin);
    await sql`UPDATE gohan_connections SET origin = ${gohanOrigin}, account_id = ${stranger.account}
      WHERE account_id = ${owner.account}`;
    await expect(connections.connectedGohan(stranger.account)).rejects.toMatchObject({
      code: "connect",
    });
  });

  it("discloses account-wide access before OAuth approval and follows the current connection", async () => {
    const owner = await browser();
    const registration = await register(randomUUID());
    const { client_id } = await registration.json();
    const verifier = randomBytes(32).toString("base64url");
    const params = new URLSearchParams({
      client_id,
      redirect_uri: redirectUri,
      resource: origin,
      response_type: "code",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    const path = `/oauth/authorize?${params}`;
    const consent = () => routes.authorize(new Request(origin + path, { headers: owner.headers }));
    const markup = await (await consent()).text();
    expect(markup).not.toContain("<script");
    expect(markup).not.toContain("<select");
    expect(markup).toContain("add restaurants on your behalf");
    // An old form offering read-only access must not silently issue a full-access credential.
    const stale = await routes.authorize(
      post(path, { decision: "allow", gohanOrigin, gohan: "read" }, owner.headers),
    );
    expect(new URL(stale.headers.get("location") ?? "").searchParams.get("error")).toBe(
      "invalid_request",
    );
    const oldKey = await keys(owner, { action: "create", name: "Old form", gohan: "off" });
    expect(oldKey.status).toBe(400);

    const approval = await routes.authorize(post(path, { decision: "allow" }, owner.headers));
    const code = new URL(approval.headers.get("location") ?? "").searchParams.get("code");
    if (!code) throw new Error("Expected an authorization code");
    const response = await routes.token(
      post("/oauth/token", {
        client_id,
        code,
        code_verifier: verifier,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
        resource: origin,
      }),
    );
    const grant = await credentials.authenticateCredential((await response.json()).access_token);
    if (!grant) throw new Error("Expected an active OAuth grant");
    expect(await connections.hasGohanAccess(grant.id)).toBe(false);
    vi.stubGlobal("fetch", async () =>
      Response.json({ user: { id: 1, name: "Mai" }, access: { status: "ok", admin: false } }),
    );
    const pending = await preview(owner, `gohan_${randomBytes(24).toString("base64url")}`);
    expect(pending.html).toContain("Native app");
    expect(pending.html).toContain(new URL(redirectUri).host);
    await gohan(owner, { action: "connect", id: pending.id });
    expect((await connections.grantedGohan(grant.id)).user.name).toBe("Mai");
    vi.stubEnv("PACENOTES_GOHAN_URL", "https://other.example");
    expect(await connections.hasGohanAccess(grant.id)).toBe(false);
    vi.stubEnv("PACENOTES_GOHAN_ENCRYPTION_KEY", "");
    expect(await (await consent()).text()).not.toContain("add restaurants on your behalf");
  });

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
    expect((await redeem({ resource: `${origin}/mcp` })).status).toBe(400);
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
