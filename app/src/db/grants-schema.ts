import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { authAccounts } from "./identity-schema.js";

export const authOauthClients = pgTable("auth_oauth_clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 100 }).notNull(),
  redirectUris: text("redirect_uris").array().notNull(),
  allowsRefresh: boolean("allows_refresh").notNull(),
});

export const authExternalGrants = pgTable(
  "auth_external_grants",
  {
    id: uuid("id").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => authAccounts.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").references(() => authOauthClients.id, { onDelete: "cascade" }),
    resource: text("resource").notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    keyHash: varchar("key_hash", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    check("auth_grant_kind", sql`(${t.clientId} IS NULL) = (${t.keyHash} IS NOT NULL)`),
    unique("auth_grant_client").on(t.accountId, t.clientId, t.resource),
  ],
);

export const authOauthCodes = pgTable("auth_oauth_codes", {
  grantId: uuid("grant_id")
    .primaryKey()
    .references(() => authExternalGrants.id, { onDelete: "cascade" }),
  hash: varchar("hash", { length: 64 }).notNull(),
  redirectUri: text("redirect_uri").notNull(),
  challenge: varchar("challenge", { length: 43 }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  spent: boolean("spent").notNull().default(false),
});

export const authOauthTokens = pgTable(
  "auth_oauth_tokens",
  {
    hash: varchar("hash", { length: 64 }).primaryKey(),
    grantId: uuid("grant_id")
      .notNull()
      .references(() => authExternalGrants.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    spent: boolean("spent").notNull().default(false),
  },
  (t) => [
    index("auth_oauth_tokens_grant_idx").on(t.grantId),
    check("auth_oauth_tokens_kind_check", sql`${t.kind} IN ('access', 'refresh')`),
  ],
);
