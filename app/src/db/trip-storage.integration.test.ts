import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  decodePublicItinerary,
  readTripDocument,
  setTripField,
} from "../features/collaboration/document";
import { externalResults } from "../features/external/contract";
import type * as External from "../features/external/service.server";
import { version } from "../features/external/state.server";
import type * as Files from "../features/media/files.server";
import { readObject } from "../features/media/storage.server";
import type * as Sync from "../sync/hocuspocus";
import type * as Cleanup from "./trip-cleanup";
import { clientAddressHash, insertTrip } from "./trip-creation";

// Use a separate schema so the failed-store trigger cannot affect other trips.
const database = process.env.PACENOTES_STORAGE_TEST_DATABASE_URL;
describe.skipIf(!database)("PostgreSQL trip storage", () => {
  const schema = `storage_test_${randomUUID().replaceAll("-", "")}`;
  const input = {
    title: "Visit",
    startDate: "2027-04-01",
    endDate: "2027-04-02",
    destination: { placeId: "destination" },
    timeZone: "UTC",
  };
  const context = {
    tripId: null,
    clientAddress: "192.0.2.1",
    baseUrl: "https://trips.example",
    credentialId: null,
  };
  let admin: postgres.Sql;
  let sql: postgres.Sql;
  let mediaRoot: string;
  let files: typeof Files;
  let sync: typeof Sync;
  let execute: typeof External.executeExternalMethod;
  let cleanup: typeof Cleanup.cleanTripStorage;
  const legacy = { ...input, idempotencyKey: "old-client-key-001" };
  let legacyId: string;

  beforeAll(async () => {
    if (!database) throw new Error("A storage test database is required");
    mediaRoot = await mkdtemp(join(tmpdir(), "pacenotes-storage-"));
    vi.stubEnv("PACENOTES_MEDIA_DIR", mediaRoot);
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("PACENOTES_S3_")) vi.stubEnv(key, undefined);
    }
    admin = postgres(database, { max: 1, onnotice: () => {} });
    await admin`CREATE SCHEMA ${admin(schema)}`;
    const url = new URL(database);
    url.searchParams.set("search_path", schema);
    vi.stubEnv("DATABASE_URL", url.href);
    vi.stubEnv("PACENOTES_EXTERNAL_CLIENT_RPM", "120");
    vi.stubEnv("PACENOTES_EXTERNAL_TRIP_RPM", "240");
    // The client and media store must only load after DATABASE_URL points at the private schema.
    ({ sql } = await import("./client"));
    files = await import("../features/media/files.server");
    for (const file of [
      "0000_initial.sql",
      "0001_google_place_ids.sql",
      "0002_external_access.sql",
      "0005_trip_public_view.sql",
      "0009_entry_files.sql",
      "0010_entry_file_purges.sql",
    ]) {
      await sql
        .unsafe(await readFile(new URL(`../../drizzle/${file}`, import.meta.url), "utf8"))
        .simple();
    }
    const id = await sql.begin((tx) => insertTrip(tx, context.clientAddress, () => input));
    if (!id) throw new Error("Missing test trip");
    legacyId = id;
    const response = JSON.stringify({ id, url: `${context.baseUrl}/trips/${id}` });
    await sql`INSERT INTO external_idempotency (scope, method, key, request_hash, response, expires_at)
      VALUES (${`ip:${clientAddressHash(context.clientAddress)}`}, 'trip.create', ${legacy.idempotencyKey},
              ${version(legacy)}, ${response}::text::jsonb, now() + interval '1 hour'),
             ('credential:legacy', 'trip.create', ${legacy.idempotencyKey}, ${version(legacy)},
              to_jsonb(${response}::text), now() + interval '1 hour'),
             (${`trip:${id}`}, 'item.create', 'record-key', 'hash', '{}', now() + interval '1 hour')`;
    await sql
      .unsafe(
        await readFile(new URL("../../drizzle/0006_trip_receipts.sql", import.meta.url), "utf8"),
      )
      .simple();

    ({ cleanTripStorage: cleanup } = await import("./trip-cleanup"));
    sync = await import("../sync/hocuspocus");
    ({ executeExternalMethod: execute } = await import("../features/external/service.server"));
  });

  afterAll(async () => {
    try {
      if (sync) await sync.shutdownSync();
      if (sql) await sql.end();
      if (admin) await admin`DROP SCHEMA IF EXISTS ${admin(schema)} CASCADE`;
    } finally {
      if (admin) await admin.end();
      vi.unstubAllEnvs();
      if (mediaRoot) await rm(mediaRoot, { recursive: true, force: true });
    }
  });

  async function create(credentialId: string | null = null) {
    const params = { ...input, idempotencyKey: randomUUID() };
    const result = await execute("trip.create", params, { ...context, credentialId });
    return { ...externalResults["trip.create"].parse(result), params };
  }

  it("preserves old receipts in their original scope and deletes them with the trip", async () => {
    await expect(execute("trip.create", legacy, context)).resolves.toMatchObject({ id: legacyId });
    await expect(
      execute("trip.create", legacy, { ...context, credentialId: "legacy" }),
    ).resolves.toMatchObject({ id: legacyId });
    await expect(
      execute("trip.create", legacy, { ...context, clientAddress: "192.0.2.2" }),
    ).rejects.toMatchObject({ code: "INVALID_PARAMS" });
    expect(await sql`SELECT 1 FROM external_idempotency WHERE trip_id = ${legacyId}`).toHaveLength(
      3,
    );
    await sync.deleteLiveTrip(legacyId);
    expect(await sql`SELECT 1 FROM external_idempotency WHERE trip_id = ${legacyId}`).toHaveLength(
      0,
    );
  });

  async function mediaTrip() {
    const tripId = await sql.begin((tx) => insertTrip(tx, "192.0.2.8", () => input));
    if (!tripId) throw new Error("Missing test trip");
    return tripId;
  }

  const bytes = Uint8Array.of(42);
  async function upload(tripId: string) {
    const id = await files.storeFile(tripId, "ticket", "ticket.txt", bytes);
    if (!id) throw new Error("Missing test file");
    return id;
  }

  it("revokes access on trip deletion and purges both linked and pending files", async () => {
    const tripId = await mediaTrip();
    const linked = await upload(tripId);
    const pending = await upload(tripId);
    await sql`UPDATE entry_files SET delete_after = NULL WHERE id = ${linked}`;
    await sync.deleteLiveTrip(tripId);
    expect(await files.lookupFile(tripId, linked)).toBeUndefined();
    expect(await sql`SELECT trip_id FROM entry_files WHERE id IN (${linked}, ${pending})`).toEqual([
      { trip_id: null },
      { trip_id: null },
    ]);
    expect(await readObject(linked)).toEqual(bytes);
    await files.cleanEntryFiles();
    await expect(readObject(linked)).rejects.toThrow("Could not read the file");
    await expect(readObject(pending)).rejects.toThrow("Could not read the file");
  });

  it("honors undo and a restored link but retires an explicitly removed file immediately", async () => {
    const tripId = await mediaTrip();
    const id = await upload(tripId);
    await files.cleanEntryFiles();
    expect(await readObject(id)).toEqual(bytes);
    await sql`UPDATE entry_files SET delete_after = NULL WHERE id = ${id}`;
    await files.retireFile(tripId, "ticket", id);
    await files.cleanEntryFiles();
    expect(await files.lookupFile(tripId, id)).toMatchObject({ id });
    await sql`UPDATE entry_files SET delete_after = now() + interval '1 day' WHERE id = ${id}`;
    await files.retireFile(tripId, "ticket", id);
    expect(await files.lookupFile(tripId, id)).toBeUndefined();
    await expect(readObject(id)).rejects.toThrow("Could not read the file");
  });

  it("keeps a failed retirement inaccessible while awaiting retry", async () => {
    const tripId = await mediaTrip();
    const id = await upload(tripId);
    const path = join(mediaRoot, "media", id);
    await rename(path, `${path}.saved`);
    await mkdir(path);
    await files.retireFile(tripId, "ticket", id);
    await rmdir(path);
    await rename(`${path}.saved`, path);

    await files.cleanEntryFiles();
    expect(await files.lookupFile(tripId, id)).toBeUndefined();
    expect(await readObject(id)).toEqual(bytes);
    await sql`UPDATE entry_files SET purge_ready_at = now() - interval '1 minute' WHERE id = ${id}`;
    await files.cleanEntryFiles();
    await expect(readObject(id)).rejects.toThrow("Could not read the file");
  });

  it("works past a full page of failed removals and recovers expired claims", async () => {
    const tripId = await mediaTrip();
    const expired = await upload(tripId);
    // Local storage cannot unlink a directory as a file.
    const blocked = await sql<{ id: string }[]>`
      INSERT INTO entry_files (id, item_id, bytes, delete_after)
      SELECT gen_random_uuid(), 'blocked', 0, NULL FROM generate_series(1, 100) RETURNING id`;
    await Promise.all(blocked.map(({ id }) => mkdir(join(mediaRoot, "media", id))));
    await files.cleanEntryFiles();
    await sql`UPDATE entry_files SET delete_after = now() - interval '1 minute' WHERE id = ${expired}`;
    await files.cleanEntryFiles();
    expect(await files.lookupFile(tripId, expired)).toBeUndefined();
    await expect(readObject(expired)).rejects.toThrow("Could not read the file");

    await Promise.all(blocked.map(({ id }) => rmdir(join(mediaRoot, "media", id))));
    await files.cleanEntryFiles();
    expect(await sql`SELECT 1 FROM entry_files WHERE item_id = 'blocked'`).toHaveLength(100);
    await sql`UPDATE entry_files SET purge_ready_at = now() - interval '1 minute'
      WHERE item_id = 'blocked'`;
    await files.cleanEntryFiles();
    expect(await sql`SELECT 1 FROM entry_files WHERE item_id = 'blocked'`).toHaveLength(0);
  });

  it("finishes interrupted deletes at startup and expires receipts without deleting active trips", async () => {
    const interrupted = await create();
    const old = await create();
    await sql`UPDATE trips SET state = 'deleting' WHERE id = ${interrupted.id}`;
    await sql`UPDATE external_idempotency SET expires_at = now() - interval '1 minute' WHERE trip_id = ${old.id}`;
    await cleanup();
    expect(await sql`SELECT id FROM trips WHERE id IN (${interrupted.id}, ${old.id})`).toEqual([
      { id: old.id },
    ]);
    expect(await sql`SELECT 1 FROM documents WHERE name = ${interrupted.id}`).toHaveLength(0);
    expect(
      await sql`SELECT 1 FROM external_idempotency WHERE trip_id IN (${interrupted.id}, ${old.id})`,
    ).toHaveLength(0);
  });

  it("lets an anonymous caller retry from another network with a secret key", async () => {
    const { id, params } = await create();
    const moved = { ...context, clientAddress: "192.0.2.2" };
    await expect(execute("trip.create", params, moved)).resolves.toMatchObject({ id });
    await expect(
      execute("trip.create", { ...params, title: "Another" }, moved),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      execute("trip.create", { ...params, idempotencyKey: "a".repeat(40) }, moved),
    ).rejects.toMatchObject({ code: "INVALID_PARAMS" });
  });

  it("uses one locked quota for concurrent web and external trip creation", async () => {
    const clientAddress = "192.0.2.3";
    const attempts = await Promise.allSettled(
      Array.from({ length: 18 }, (_, i) =>
        i % 2 === 0
          ? sql.begin((tx) => insertTrip(tx, clientAddress, () => input))
          : execute(
              "trip.create",
              { ...input, idempotencyKey: randomUUID() },
              { ...context, clientAddress },
            ),
      ),
    );
    expect(
      attempts.filter((attempt) => attempt.status === "fulfilled" && attempt.value),
    ).toHaveLength(10);
    for (const attempt of attempts) {
      if (attempt.status === "rejected")
        expect(attempt.reason).toMatchObject({ code: "RATE_LIMIT" });
    }
  });

  it("does not acknowledge a skipped store or lose the only copy on disconnect", async () => {
    const { id } = await create(randomUUID());
    const params = {
      idempotencyKey: randomUUID(),
      id: randomUUID(),
      name: "Lee",
      color: "#345678",
    };
    const retry = () => execute("tripmate.create", params, { ...context, tripId: id });
    await sql`CREATE FUNCTION skip_store() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$`;
    await sql`CREATE TRIGGER skip_store BEFORE UPDATE ON documents FOR EACH ROW EXECUTE FUNCTION skip_store()`;
    try {
      await expect(retry()).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
      const live = sync.hocuspocus.documents.get(id);
      if (!live) throw new Error("Unsaved trip was unloaded");
      expect(readTripDocument(live).friends[params.id]?.name).toBe("Lee");
      const [claim] =
        await sql`SELECT response->>'state' AS state FROM external_idempotency WHERE trip_id = ${id} AND method = 'tripmate.create'`;
      expect(claim?.state).toBe("pending");
      await expect(retry()).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    } finally {
      await sql`DROP TRIGGER skip_store ON documents`;
    }
    const result = await retry();
    await expect(retry()).resolves.toEqual(result);
    expect(sync.hocuspocus.documents.has(id)).toBe(false);
    const snapshot = await sync.withLiveTrip(id, async ({ document }) => {
      if (!document) throw new Error("Trip not found");
      return readTripDocument(document);
    });
    expect(Object.keys(snapshot.friends)).toEqual([params.id]);
    await sync.deleteLiveTrip(id);
    expect(await sql`SELECT 1 FROM external_idempotency WHERE trip_id = ${id}`).toHaveLength(0);
  });

  it("reports a failed direct write and retries storage without another client", {
    timeout: 10_000,
  }, async () => {
    const { id } = await create();
    await sql`CREATE FUNCTION fail_store() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Store failed'; END $$`;
    await sql`CREATE TRIGGER fail_store BEFORE UPDATE ON documents FOR EACH ROW EXECUTE FUNCTION fail_store()`;
    try {
      await expect(
        sync.withLiveTrip(id, (connection) =>
          connection.transact((doc) => setTripField(doc, "title", "Changed")),
        ),
      ).rejects.toThrow("Trip storage is unavailable");
    } finally {
      await sql`DROP TRIGGER fail_store ON documents`;
    }
    await expect
      .poll(
        async () => {
          const [row] = await sql<
            { data: Buffer }[]
          >`SELECT data FROM documents WHERE name = ${id}`;
          return row && decodePublicItinerary(row.data).title;
        },
        { interval: 200, timeout: 8_000 },
      )
      .toBe("Changed");
  });

  it("fences an edit that was waiting for other work when the trip was deleted", async () => {
    const { id } = await create();
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let applied = false;
    const edit = sync.withLiveTrip(id, async (connection) => {
      started.resolve();
      await release.promise;
      await connection.transact((document) => {
        applied = true;
        setTripField(document, "title", "Late change");
      });
    });
    await started.promise;
    try {
      await sync.deleteLiveTrip(id);
    } finally {
      release.resolve();
    }
    await expect(edit).rejects.toThrow("Trip not found");
    expect(applied).toBe(false);
    expect(await sql`SELECT 1 FROM documents WHERE name = ${id}`).toHaveLength(0);
    expect(await sql`SELECT 1 FROM external_idempotency WHERE trip_id = ${id}`).toHaveLength(0);
  });
});
