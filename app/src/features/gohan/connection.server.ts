import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import type postgres from "postgres";
import { z } from "zod";
import { sql } from "../../db/client";
import { type AuthConfig, authConfig } from "../auth/config.server";
import {
  externalGrantsEnabled,
  type GrantEntry,
  listGrants,
  lockAdmittedAccount,
} from "../auth/grants.server";
import { gohanEncryptionKey, gohanOrigin } from "./config.server";
import type { GohanFailure } from "./model";
import { type GohanAccess, GohanError, verifyGohanToken } from "./service.server";

const tokenSchema = z.string().regex(/^gohan_[A-Za-z0-9_-]{32}$/);
const uuid = z.uuid();
const identity = z.object({
  id: uuid,
  user_id: z.coerce.number().int(),
  name: z.string().min(1),
});
const previousIdentity = identity.pick({ id: true, name: true });
const connection = identity.extend({ account_id: uuid, encrypted_token: z.instanceof(Buffer) });
const pending = connection.extend({ snapshot: z.string() });
type Identity = z.infer<typeof identity>;
type Connection = z.infer<typeof connection>;
type Site = { origin: string; key: Buffer; authority: AuthConfig };
export type GohanAccount = { id: string; user: GohanAccess["user"]; error: GohanFailure | null };
export type GohanPreview = {
  id: string;
  user: GohanAccess["user"];
  previous: string | null;
  grants: GrantEntry[];
};

function site(): Site | null {
  const origin = gohanOrigin();
  const authority = authConfig();
  if (!origin || !authority) return null;
  const key = gohanEncryptionKey();
  return key ? { origin, authority, key } : null;
}

function requireSite(origin: string): Site {
  const current = site();
  if (!current || current.origin !== origin) throw new GohanError("disabled");
  return current;
}

// Bind both the destination and the author shown before confirmation to this account.
function binding(origin: string, row: Identity & { account_id: string }) {
  return Buffer.from(JSON.stringify([origin, row.account_id, row.id, row.user_id, row.name]));
}

function encrypt({ origin, key }: Site, row: Identity & { account_id: string }, token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(binding(origin, row));
  return Buffer.concat([iv, cipher.update(token), cipher.final(), cipher.getAuthTag()]);
}

function decrypt({ origin, key }: Site, row: Connection): GohanAccess | null {
  const data = row.encrypted_token;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
    decipher.setAAD(binding(origin, row));
    decipher.setAuthTag(data.subarray(-16));
    const token =
      decipher.update(data.subarray(12, -16), undefined, "utf8") + decipher.final("utf8");
    if (!tokenSchema.safeParse(token).success) return null;
    return {
      connectionId: row.id,
      user: { id: row.user_id, name: row.name },
      token,
    };
  } catch {
    // A rotated key or invalid tag must never turn into an anonymous provider request.
    return null;
  }
}

async function stored(accountId: string, origin: string): Promise<Connection | null> {
  const [row] =
    await sql`SELECT id, account_id, user_id, name, encrypted_token FROM gohan_connections
    WHERE account_id = ${accountId} AND origin = ${origin}`;
  return row ? connection.parse(row) : null;
}

export async function connectedGohan(accountId: string): Promise<GohanAccess | null> {
  const current = site();
  if (!current) return null;
  const row = await stored(accountId, current.origin);
  if (!row) return null;
  const access = decrypt(current, row);
  if (!access) throw new GohanError("connect");
  return access;
}

async function grantAccess(grantId: string): Promise<GohanAccess | null> {
  if (!externalGrantsEnabled() || !uuid.safeParse(grantId).success) return null;
  const current = site();
  if (!current) return null;
  const { origin, authority } = current;
  const [row] = await sql`SELECT c.id, c.account_id, c.user_id, c.name, c.encrypted_token
    FROM auth_external_grants g JOIN auth_accounts a ON a.id = g.account_id
    JOIN gohan_connections c ON c.account_id = g.account_id AND c.origin = ${origin}
    WHERE g.id = ${grantId} AND g.resource = ${authority.origin} AND g.expires_at > now()
      AND a.admission_policy = ${authority.admissionPolicy} AND a.admitted_at > now() - interval '720 hours'`;
  return row ? decrypt(current, connection.parse(row)) : null;
}

export async function grantedGohan(grantId: string): Promise<GohanAccess> {
  const access = await grantAccess(grantId);
  if (!access) throw new GohanError("forbidden");
  return access;
}

export async function hasGohanAccess(grantId: string): Promise<boolean> {
  return (await grantAccess(grantId)) !== null;
}

export async function gohanAccountStatus(
  accountId: string,
  origin: string,
): Promise<GohanAccount | null> {
  const current = requireSite(origin);
  const row = await stored(accountId, origin);
  if (!row) return null;
  const access = decrypt(current, row);
  try {
    if (!access) throw new GohanError("connect");
    const user = await verifyGohanToken(access.token);
    if (user.id !== row.user_id) throw new GohanError("connect");
    return { id: row.id, user, error: null };
  } catch (error) {
    if (!(error instanceof GohanError)) throw error;
    return { id: row.id, user: { id: row.user_id, name: row.name }, error: error.code };
  }
}

// The account lock serializes confirmation with new grants and connection replacements.
async function snapshot(tx: postgres.TransactionSql, accountId: string, current: Site) {
  const [row] = await tx`SELECT id, name FROM gohan_connections
    WHERE account_id = ${accountId} AND origin = ${current.origin}`;
  const previous = row ? previousIdentity.parse(row) : null;
  const grants = (await listGrants(accountId, current.authority, tx)).filter(
    (entry) => entry.active,
  );
  const digest = createHash("sha256")
    .update(JSON.stringify([previous?.id, grants.map(({ id }) => id)]))
    .digest("hex");
  return { previous: previous?.name ?? null, grants, digest };
}

export async function previewGohan(
  accountId: string,
  origin: string,
  input: string,
): Promise<GohanPreview> {
  const current = requireSite(origin);
  const token = tokenSchema.safeParse(input.trim());
  if (!token.success) throw new GohanError("connect");
  const user = await verifyGohanToken(token.data);
  const id = randomUUID();
  const encrypted = encrypt(
    current,
    { id, account_id: accountId, user_id: user.id, name: user.name },
    token.data,
  );
  return sql.begin(async (tx) => {
    if (!(await lockAdmittedAccount(tx, accountId, current.authority)))
      throw new GohanError("forbidden");
    const { previous, grants, digest } = await snapshot(tx, accountId, current);
    await tx`INSERT INTO gohan_pending (account_id, origin, id, encrypted_token, user_id, name, snapshot, expires_at)
      VALUES (${accountId}, ${origin}, ${id}, ${encrypted}, ${user.id}, ${user.name}, ${digest}, now() + interval '5 minutes')
      ON CONFLICT (account_id) DO UPDATE SET origin = excluded.origin, id = excluded.id,
        encrypted_token = excluded.encrypted_token, user_id = excluded.user_id, name = excluded.name,
        snapshot = excluded.snapshot, expires_at = excluded.expires_at`;
    return { id, user, previous, grants };
  });
}

export async function confirmGohan(
  accountId: string,
  origin: string,
  id: string,
): Promise<GohanAccount> {
  const current = requireSite(origin);
  const result = await sql.begin(async (tx) => {
    if (!(await lockAdmittedAccount(tx, accountId, current.authority))) return null;
    const [row] = await tx`DELETE FROM gohan_pending
      WHERE account_id = ${accountId} AND origin = ${origin} AND id = ${id} AND expires_at > now()
      RETURNING account_id, id, user_id, name, encrypted_token, snapshot`;
    if (!row) return null;
    const candidate = pending.parse(row);
    if (candidate.snapshot !== (await snapshot(tx, accountId, current)).digest) return null;
    const access = decrypt(current, candidate);
    if (!access) return null;
    await tx`DELETE FROM gohan_connections WHERE account_id = ${accountId}`;
    await tx`INSERT INTO gohan_connections (account_id, origin, id, encrypted_token, user_id, name)
      VALUES (${accountId}, ${origin}, ${id}, ${candidate.encrypted_token}, ${candidate.user_id}, ${candidate.name})`;
    return { id, user: access.user, error: null };
  });
  if (!result) throw new GohanError("conflict");
  return result;
}

export async function cancelGohan(accountId: string, origin: string, id: string) {
  await sql`DELETE FROM gohan_pending WHERE account_id = ${accountId} AND origin = ${origin} AND id = ${id}`;
}

export async function disconnectGohan(accountId: string, origin: string, id: string) {
  const current = requireSite(origin);
  await sql.begin(async (tx) => {
    if (!(await lockAdmittedAccount(tx, accountId, current.authority)))
      throw new GohanError("forbidden");
    const deleted = await tx`DELETE FROM gohan_connections
      WHERE account_id = ${accountId} AND origin = ${origin} AND id = ${id} RETURNING id`;
    if (!deleted.length) throw new GohanError("conflict");
    await tx`DELETE FROM gohan_pending WHERE account_id = ${accountId}`;
  });
}
