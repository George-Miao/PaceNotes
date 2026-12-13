import { index, pgTable, text, timestamp, unique, uuid, varchar } from "drizzle-orm/pg-core";

export const authAccounts = pgTable(
  "auth_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    issuer: text("issuer").notNull(),
    subject: varchar("subject", { length: 255 }).notNull(),
    admissionPolicy: varchar("admission_policy", { length: 64 }).notNull(),
    admittedAt: timestamp("admitted_at", { withTimezone: true }),
  },
  (table) => [unique("auth_accounts_issuer_subject").on(table.issuer, table.subject)],
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => authAccounts.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("auth_sessions_account_idx").on(table.accountId),
    index("auth_sessions_expiry_idx").on(table.expiresAt),
  ],
);

export const authLoginAttempts = pgTable(
  "auth_login_attempts",
  {
    bindingHash: varchar("binding_hash", { length: 64 }).primaryKey(),
    state: text("state").notNull(),
    nonce: text("nonce").notNull(),
    verifier: text("verifier").notNull(),
    returnTo: text("return_to").notNull(),
    admissionPolicy: varchar("admission_policy", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("auth_login_attempts_expiry_idx").on(table.expiresAt)],
);
