import { bigint, customType, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { authAccounts } from "./identity-schema.js";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
const account = () =>
  uuid("account_id")
    .notNull()
    .references(() => authAccounts.id, { onDelete: "cascade" });
const expires = () => timestamp("expires_at", { withTimezone: true }).notNull();
const identity = () => ({
  accountId: account().primaryKey(),
  origin: text("origin").notNull(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  name: text("name").notNull(),
  encryptedToken: bytea("encrypted_token").notNull(),
});

export const gohanConnections = pgTable("gohan_connections", {
  ...identity(),
  id: uuid("id").notNull().unique().defaultRandom(),
});
export const gohanPending = pgTable(
  "gohan_pending",
  {
    ...identity(),
    id: uuid("id").notNull(),
    snapshot: text("snapshot").notNull(),
    expiresAt: expires(),
  },
  (t) => [index("gohan_pending_expiry_idx").on(t.expiresAt)],
);
