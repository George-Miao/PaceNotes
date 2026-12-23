import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { authAccounts } from "./identity-schema.js";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export const trips = pgTable("trips", {
  id: varchar("id", { length: 32 }).primaryKey(),
  title: varchar("title", { length: 200 }).notNull(),
  startDate: varchar("start_date", { length: 10 }).notNull(),
  endDate: varchar("end_date", { length: 10 }).notNull(),
  destinationPlaceId: varchar("destination_place_id", { length: 255 }).notNull(),
  timeZone: varchar("time_zone", { length: 100 }).notNull(),
  state: varchar("state", { length: 16 }).notNull().default("active"),
  publicItinerary: boolean("public_itinerary").notNull().default(false),
  previewId: uuid("preview_id").notNull().defaultRandom().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const recentTrips = pgTable(
  "recent_trips",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => authAccounts.id, { onDelete: "cascade" }),
    tripId: varchar("trip_id", { length: 32 })
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.tripId] }),
    index("recent_trips_trip_idx").on(table.tripId),
  ],
);

export const documents = pgTable("documents", {
  name: varchar("name", { length: 32 })
    .primaryKey()
    .references(() => trips.id, { onDelete: "cascade" }),
  data: bytea("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const entryFiles = pgTable(
  "entry_files",
  {
    id: uuid("id").primaryKey(),
    tripId: varchar("trip_id", { length: 32 }).references(() => trips.id, { onDelete: "set null" }),
    itemId: varchar("item_id", { length: 64 }).notNull(),
    name: varchar("name", { length: 255 }),
    bytes: integer("bytes").notNull(),
    deleteAfter: timestamp("delete_after", { withTimezone: true }).default(
      sql`now() + interval '1 day'`,
    ),
  },
  (table) => [
    index("entry_files_trip_idx").on(table.tripId),
    index("entry_files_expiry_idx").on(table.deleteAfter),
  ],
);

export const tripImages = pgTable("trip_images", {
  tripId: varchar("trip_id", { length: 32 })
    .primaryKey()
    .references(() => trips.id, { onDelete: "cascade" }),
  version: varchar("version", { length: 24 }).notNull(),
  revision: timestamp("revision", { withTimezone: true }).notNull(),
  generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
  png: bytea("png").notNull(),
  routePlan: jsonb("route_plan"),
});

export const creationEvents = pgTable(
  "creation_events",
  {
    id: text("id").primaryKey(),
    clientHash: varchar("client_hash", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("creation_events_client_time_idx").on(table.clientHash, table.createdAt)],
);

export const externalIdempotency = pgTable(
  "external_idempotency",
  {
    tripId: varchar("trip_id", { length: 32 })
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    scope: varchar("scope", { length: 128 }).notNull(),
    method: varchar("method", { length: 64 }).notNull(),
    key: varchar("key", { length: 128 }).notNull(),
    requestHash: varchar("request_hash", { length: 64 }).notNull(),
    response: jsonb("response").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.scope, table.method, table.key] }),
    index("external_idempotency_trip_idx").on(table.tripId),
    index("external_idempotency_expiry_idx").on(table.expiresAt),
  ],
);

export const externalRateBuckets = pgTable(
  "external_rate_buckets",
  {
    scope: varchar("scope", { length: 128 }).notNull(),
    bucket: timestamp("bucket", { withTimezone: true }).notNull(),
    count: integer("count").notNull(),
  },
  (table) => [primaryKey({ columns: [table.scope, table.bucket] })],
);

export const dataMigrations = pgTable("data_migrations", {
  id: text("id").primaryKey(),
  completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
});

export * from "./gohan-schema.js";
export * from "./grants-schema.js";
export * from "./identity-schema.js";
