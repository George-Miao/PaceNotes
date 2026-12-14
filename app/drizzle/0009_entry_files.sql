CREATE TABLE "entry_files" (
  "id" uuid PRIMARY KEY NOT NULL,
  "trip_id" varchar(32) REFERENCES "trips"("id") ON DELETE SET NULL,
  "item_id" varchar(64) NOT NULL,
  "name" varchar(255),
  "bytes" integer NOT NULL CHECK ("bytes" BETWEEN 0 AND 10485760),
  "delete_after" timestamp with time zone DEFAULT now() + interval '1 day'
);
--> statement-breakpoint
CREATE INDEX "entry_files_trip_idx" ON "entry_files" ("trip_id");
--> statement-breakpoint
CREATE INDEX "entry_files_expiry_idx" ON "entry_files" ("delete_after");
