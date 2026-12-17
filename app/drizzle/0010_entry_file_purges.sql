ALTER TABLE "entry_files" ADD COLUMN "purge_ready_at" timestamp with time zone DEFAULT now() NOT NULL;
--> statement-breakpoint
CREATE INDEX "entry_files_purge_idx" ON "entry_files" ("purge_ready_at", "id")
  WHERE "trip_id" IS NULL OR "delete_after" IS NOT NULL;
