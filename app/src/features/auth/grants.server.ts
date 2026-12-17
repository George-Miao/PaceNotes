import { createHash, randomBytes, randomUUID } from "node:crypto";
import type postgres from "postgres";
import { z } from "zod";
import { sql } from "../../db/client";
import { type AuthConfig, authConfig } from "./config.server";

type Authority = Pick<AuthConfig, "origin" | "admissionPolicy">;
type Tx = postgres.TransactionSql;
type Kind = "key" | "access" | "refresh" | "code";
type Credential = { id: string; expiresAt: number };
export type PublicClient = {
  id: string;
  name: string;
  redirect_uris: string[];
  allows_refresh: boolean;
};
const grantEntry = z.object({
  id: z.uuid(),
  name: z.string(),
  redirect_uri: z.url().nullable(),
  expiresAt: z.number(),
  active: z.boolean(),
});
export type GrantEntry = z.infer<typeof grantEntry>;

const tokenPattern =
  /^pn_(key|access|refresh|code)_([a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12})\.[A-Za-z\d_-]{43}$/;
function secret(kind: Kind, id: string): string {
  // The public grant ID lets a stream subscribe to revocation *before* validating its secret.
  return `pn_${kind}_${id}.${randomBytes(32).toString("base64url")}`;
}
function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
export function externalGrantsEnabled(): boolean {
  return process.env.PACENOTES_EXTERNAL_ENABLED === "true";
}

export async function registerClient(
  name: string,
  redirects: string[],
  refresh: boolean,
  address: string,
): Promise<PublicClient | null> {
  const bucket = `oauth:dcr:${digest(`${process.env.RATE_LIMIT_SALT ?? "pacenotes-local"}:${address}`)}`;
  // One atomic quota, shared by all workers. Never use untrusted forwarded IP headers.
  const [client] = await sql<PublicClient[]>`
    WITH quota AS (
      INSERT INTO external_rate_buckets (scope, bucket, count) VALUES (${bucket}, date_trunc('hour', now()), 1)
      ON CONFLICT (scope, bucket) DO UPDATE SET count = external_rate_buckets.count + 1
      WHERE external_rate_buckets.count < 20 RETURNING 1
    ) INSERT INTO auth_oauth_clients (name, redirect_uris, allows_refresh)
      SELECT ${name}, ${sql.array(redirects, 25)}, ${refresh} FROM quota
      RETURNING id, name, redirect_uris, allows_refresh`;
  return client ?? null;
}

export async function getClient(id: string): Promise<PublicClient | null> {
  const [client] = await sql<
    PublicClient[]
  >`SELECT id, name, redirect_uris, allows_refresh FROM auth_oauth_clients WHERE id = ${id}`;
  return client ?? null;
}

export async function lockAdmittedAccount(
  tx: Tx,
  account: string,
  authority: Authority,
): Promise<boolean> {
  const rows = await tx`SELECT id FROM auth_accounts WHERE id = ${account}
    AND admission_policy = ${authority.admissionPolicy} AND admitted_at > now() - interval '720 hours' FOR UPDATE`;
  return rows.length > 0;
}

export async function approveClient(
  account: string,
  client: PublicClient,
  redirect: string,
  challenge: string,
  authority: Authority,
): Promise<string | null> {
  return sql.begin(async (tx) => {
    if (!(await lockAdmittedAccount(tx, account, authority))) return null;
    // A new explicit approval replaces the previous family for THIS client, not other clients.
    await tx`DELETE FROM auth_external_grants WHERE account_id = ${account} AND resource = ${authority.origin}
      AND client_id IS NOT NULL AND (client_id = ${client.id} OR expires_at <= now())`;
    const id = randomUUID();
    const code = secret("code", id);
    await tx`INSERT INTO auth_external_grants (id, account_id, client_id, name, resource, expires_at)
      VALUES (${id}, ${account}, ${client.id}, ${client.name}, ${authority.origin}, now() + interval '5 minutes')`;
    await tx`INSERT INTO auth_oauth_codes (grant_id, hash, redirect_uri, challenge, expires_at)
      VALUES (${id}, ${digest(code)}, ${redirect}, ${challenge}, now() + interval '5 minutes')`;
    return code;
  });
}

type Exchange =
  | { kind: "code"; raw: string; redirect: string; verifier: string }
  | { kind: "refresh"; raw: string };
export type TokenPair = {
  token_type: "Bearer";
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope: "pacenotes";
};

export async function exchangeCredential(
  client: string,
  input: Exchange,
  authority: Authority,
): Promise<TokenPair | null> {
  const match = tokenPattern.exec(input.raw);
  const id = match?.[2];
  if (!id || match?.[1] !== input.kind) return null;
  const hash = digest(input.raw);
  return sql.begin(async (tx) => {
    // Lock the family FIRST. A second redemption sees either the first transaction's spent
    // marker or its deletion. Never throw/roll back after detecting a replay.
    const [grant] = await tx<{ allows_refresh: boolean; access_seconds: number }[]>`
      SELECT c.allows_refresh, least(900, floor(extract(epoch FROM (a.admitted_at + interval '720 hours' - now())))::int) AS access_seconds
      FROM auth_external_grants g JOIN auth_accounts a ON a.id = g.account_id
      JOIN auth_oauth_clients c ON c.id = g.client_id
      WHERE g.id = ${id} AND g.client_id = ${client} AND g.resource = ${authority.origin} AND g.expires_at > now()
        AND a.admission_policy = ${authority.admissionPolicy} AND a.admitted_at > now() - interval '720 hours'
      FOR UPDATE OF g`;
    if (!grant || grant.access_seconds < 1) return null;
    let record: { spent: boolean } | undefined;
    if (input.kind === "code") {
      const challenge = createHash("sha256").update(input.verifier).digest("base64url");
      [record] = await tx<
        { spent: boolean }[]
      >`SELECT spent FROM auth_oauth_codes WHERE grant_id = ${id}
        AND hash = ${hash} AND challenge = ${challenge} AND redirect_uri = ${input.redirect} AND expires_at > clock_timestamp()`;
    } else {
      [record] = await tx<
        { spent: boolean }[]
      >`SELECT spent FROM auth_oauth_tokens WHERE grant_id = ${id}
        AND hash = ${hash} AND kind = 'refresh' AND (spent OR expires_at > clock_timestamp())`;
    }
    if (!record) return null;
    if (record.spent) {
      await tx`DELETE FROM auth_external_grants WHERE id = ${id}`;
      return null;
    }
    if (input.kind === "code") {
      await tx`UPDATE auth_oauth_codes SET spent = true WHERE grant_id = ${id}`;
    } else {
      await tx`UPDATE auth_oauth_tokens SET spent = true WHERE hash = ${hash}`;
      // Keep spent refresh hashes while the family is alive, even after a former token's
      // original deadline. A stolen token may have been keeping the family active.
      await tx`DELETE FROM auth_oauth_tokens WHERE grant_id = ${id} AND kind = 'access' AND expires_at <= now()`;
    }
    const access = secret("access", id);
    const result: TokenPair = {
      token_type: "Bearer",
      access_token: access,
      expires_in: grant.access_seconds,
      scope: "pacenotes",
    };
    await tx`INSERT INTO auth_oauth_tokens (grant_id, hash, kind, expires_at)
      VALUES (${id}, ${digest(access)}, 'access', now() + ${grant.access_seconds} * interval '1 second')`;
    if (grant.allows_refresh) {
      const refresh = secret("refresh", id);
      await tx`INSERT INTO auth_oauth_tokens (grant_id, hash, kind, expires_at)
        VALUES (${id}, ${digest(refresh)}, 'refresh', now() + interval '720 hours')`;
      result.refresh_token = refresh;
    }
    await tx`UPDATE auth_external_grants SET expires_at = now() +
      CASE WHEN ${grant.allows_refresh} THEN interval '720 hours' ELSE ${grant.access_seconds} * interval '1 second' END WHERE id = ${id}`;
    return result;
  });
}

export async function createKey(
  account: string,
  name: string,
  days: number,
  authority: Authority,
): Promise<string | null> {
  return sql.begin(async (tx) => {
    if (!(await lockAdmittedAccount(tx, account, authority))) return null;
    const id = randomUUID();
    const key = secret("key", id);
    await tx`INSERT INTO auth_external_grants (id, account_id, name, resource, key_hash, expires_at)
      VALUES (${id}, ${account}, ${name}, ${authority.origin}, ${digest(key)}, now() + ${days} * interval '24 hours')`;
    return key;
  });
}

export async function listGrants(
  account: string,
  authority: Authority,
  db: postgres.ISql = sql,
): Promise<GrantEntry[]> {
  const rows = await db`SELECT g.id, g.name, c.redirect_uri,
      floor(extract(epoch FROM g.expires_at) * 1000)::double precision AS "expiresAt",
      g.expires_at > now() AS active
    FROM auth_external_grants g
    LEFT JOIN auth_oauth_codes c ON c.grant_id = g.id
    WHERE g.account_id = ${account} AND g.resource = ${authority.origin} ORDER BY g.created_at DESC, g.id`;
  return rows.map((row) => grantEntry.parse(row));
}

export async function revokeGrant(
  account: string,
  id: string,
  authority: Authority,
): Promise<void> {
  // An unknown grant and a grant belonging to a different account are indistinguishable.
  await sql`DELETE FROM auth_external_grants WHERE id = ${id} AND account_id = ${account} AND resource = ${authority.origin}`;
}

type CredentialWindow = Credential & { checkedAt: number };

async function credentialWindow(raw: string): Promise<CredentialWindow | null> {
  const authority = authConfig();
  if (!authority || !externalGrantsEnabled()) return null;
  const match = tokenPattern.exec(raw);
  const id = match?.[2];
  const kind = match?.[1];
  if (!id || (kind !== "key" && kind !== "access")) return null;
  const hash = digest(raw);
  const access = kind === "access";
  const [row] = await sql<CredentialWindow[]>`
    SELECT g.id, ceil(extract(epoch FROM statement_timestamp()) * 1000)::double precision AS "checkedAt",
      floor(extract(epoch FROM least(g.expires_at, a.admitted_at + interval '720 hours'
        ${access ? sql`, t.expires_at` : sql``})) * 1000)::double precision AS "expiresAt"
    FROM auth_external_grants g JOIN auth_accounts a ON a.id = g.account_id
    ${access ? sql`JOIN auth_oauth_tokens t ON t.grant_id = g.id AND t.hash = ${hash} AND t.kind = 'access' AND t.expires_at > now()` : sql``}
    WHERE g.id = ${id} AND g.resource = ${authority.origin} AND g.expires_at > now()
      AND a.admission_policy = ${authority.admissionPolicy} AND a.admitted_at > now() - interval '720 hours'
      ${access ? sql`` : sql`AND g.key_hash = ${hash}`}`;
  return row ?? null;
}

/** External authentication only. Neither an access token nor a key represents a web session. */
export async function authenticateCredential(raw: string): Promise<Credential | null> {
  const row = await credentialWindow(raw);
  return row && { id: row.id, expiresAt: row.expiresAt };
}

const watchers = new Map<string, Set<() => void>>();
const revocations = "pacenotes_credential_ended";
let heartbeat: NodeJS.Timeout | undefined;
let pendingProbe: string | undefined;
function endAll() {
  for (const group of watchers.values()) for (const end of group) end();
}
function monitorListener() {
  // LISTEN reconnects on its own, but a partition can last longer than a quiet stream.
  // One round-trip per live worker detects lost subscriptions without polling per credential.
  heartbeat ??= setInterval(() => {
    if (pendingProbe) return endAll();
    const probe = `probe:${randomUUID()}`;
    pendingProbe = probe;
    void sql.notify(revocations, probe).catch(() => {
      if (pendingProbe === probe) endAll();
    });
  }, 5_000).unref();
}
let listener: Promise<unknown> | undefined;
function listen(): Promise<unknown> {
  if (!listener) {
    listener = sql
      .listen(
        revocations,
        (id) => {
          if (id === pendingProbe) {
            pendingProbe = undefined;
            return;
          }
          for (const end of watchers.get(id) ?? []) end();
        },
        () => {
          // LISTEN was (re)established. Notifications could have been missed while disconnected.
          endAll();
        },
      )
      .catch((error: unknown) => {
        listener = undefined;
        throw error;
      });
  }
  return listener;
}

/** Resolve only after LISTEN and a fresh validation. Invalid/already-revoked credentials call onEnd before return. */
export async function watchCredential(raw: string, onEnd: () => void): Promise<() => void> {
  const match = tokenPattern.exec(raw);
  const id = match?.[2];
  if (
    !id ||
    (match?.[1] !== "access" && match?.[1] !== "key") ||
    !authConfig() ||
    !externalGrantsEnabled()
  ) {
    onEnd();
    return () => {};
  }
  await listen();
  const grantId = id;
  let live = true;
  let timer: NodeJS.Timeout | undefined;
  const group = watchers.get(id) ?? new Set<() => void>();
  function stop() {
    if (!live) return;
    live = false;
    clearTimeout(timer);
    group.delete(end);
    if (!group.size) watchers.delete(grantId);
    if (!watchers.size) {
      clearInterval(heartbeat);
      heartbeat = undefined;
      pendingProbe = undefined;
    }
  }
  function end() {
    if (!live) return;
    stop();
    onEnd();
  }
  function expire(deadline: number) {
    const delay = deadline - performance.now();
    if (delay <= 0) end();
    else timer = setTimeout(() => expire(deadline), Math.min(delay, 2_147_483_647)).unref();
  }
  group.add(end);
  watchers.set(id, group);
  monitorListener();
  try {
    // Schedule against the database's remaining lifetime, not the difference between two
    // machines' wall clocks. Count the DB round trip against the lease, never in its favor.
    const start = performance.now();
    const credential = await credentialWindow(raw);
    if (!credential) end();
    else if (live) expire(start + (credential.expiresAt - credential.checkedAt));
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}
