import { Database } from "@hocuspocus/extension-database";
import {
  type beforeUnloadDocumentPayload,
  type connectedPayload,
  type Document,
  Hocuspocus,
  type onChangePayload,
  type onStoreDocumentPayload,
} from "@hocuspocus/server";
import { sql } from "../db/client.js";
import { cleanTripStorage } from "../db/trip-cleanup.js";
import { updateTripSummary } from "../db/trip-history.js";
import { entryFileIds } from "../features/collaboration/document.js";
import { cleanEntryFiles } from "../features/media/files.server.js";
import { WebSessions } from "./web-sessions.js";

const tripDeleted = { code: 4404, reason: "Trip deleted" };

async function active(id: string): Promise<boolean> {
  const rows = await sql`SELECT 1 FROM trips WHERE id = ${id} AND state = 'active'`;
  return rows.count === 1;
}

async function requireActive(id: string): Promise<void> {
  if (!(await active(id))) throw new Error("Trip not found");
}

function storePayload(document: Document): onStoreDocumentPayload {
  return {
    document,
    documentName: document.name,
    instance: hocuspocus,
    clientsCount: document.getConnectionsCount(),
    lastContext: {},
    lastTransactionOrigin: null,
  };
}

/** Both direct writes and the Hocuspocus debouncer use the document's save mutex. */
class TripStore extends Database {
  private dirty = new WeakSet<Document>();
  private deleted = new WeakSet<Document>();
  private retries = new WeakMap<Document, NodeJS.Timeout>();

  constructor() {
    super({
      fetch: async ({ documentName }) => {
        const [row] = await sql<{ data: Buffer }[]>`
          SELECT d.data FROM documents d JOIN trips t ON d.name = t.id
          WHERE d.name = ${documentName} AND t.state = 'active'
        `;
        if (!row) throw new Error("Trip not found");
        return row.data;
      },
      store: async ({ documentName, document, state }) => {
        // Commit reachability with the document. Allow one day to undo an entry deletion.
        const ids = sql.array(entryFileIds(document), 2950);
        const saved = await sql`
          WITH saved AS (
            UPDATE documents SET data = ${state}, updated_at = now()
            WHERE name = ${documentName} AND EXISTS (
              SELECT 1 FROM trips WHERE id = ${documentName} AND state = 'active' FOR SHARE
            ) RETURNING name
          ), summary AS (
            ${updateTripSummary(document)}
          ), linked AS (
            SELECT f.id, f.id = ANY(${ids}::uuid[]) AS present
            FROM entry_files f JOIN saved ON f.trip_id = saved.name
          ), reconciled AS (
            UPDATE entry_files f SET delete_after = CASE WHEN linked.present THEN NULL
              ELSE now() + interval '1 day' END
            FROM linked WHERE f.id = linked.id AND (f.delete_after IS NULL) <> linked.present
          )
          SELECT name FROM saved
        `;
        if (saved.count === 1) return;
        if (await active(documentName)) throw new Error("Trip was not saved");
        this.discard(document);
      },
    });
  }

  async connected({ connection }: connectedPayload) {
    // A socket can finish attaching after a pending load was discarded.
    if (this.deleted.has(connection.document)) connection.close(tripDeleted);
  }

  async onChange({ document }: onChangePayload) {
    if (!this.deleted.has(document)) this.dirty.add(document);
  }

  private cancelRetry(document: Document) {
    clearTimeout(this.retries.get(document));
    this.retries.delete(document);
  }

  discard(document: Document) {
    this.deleted.add(document);
    this.dirty.delete(document);
    this.cancelRetry(document);
    for (const connection of document.getConnections()) connection.close(tripDeleted);
  }

  requireLive(document: Document) {
    if (this.deleted.has(document) || document.isDestroyed) throw new Error("Trip not found");
  }

  override async onStoreDocument(payload: onStoreDocumentPayload) {
    const { document } = payload;
    // Clear before encoding so a concurrent edit during the UPDATE stays dirty.
    if (!this.dirty.delete(document)) return;
    try {
      await super.onStoreDocument(payload);
      this.cancelRetry(document);
    } catch {
      if (this.deleted.has(document)) return;
      this.dirty.add(document);
      if (!this.retries.has(document)) {
        const retry = setTimeout(() => {
          this.retries.delete(document);
          void hocuspocus.storeDocumentHooks(document, storePayload(document), true);
        }, 5_000).unref();
        this.retries.set(document, retry);
      }
      // Hocuspocus logs hook errors. Never pass it a database error with query values.
      throw new Error("Trip storage is unavailable");
    }
  }

  async beforeUnloadDocument({ document }: beforeUnloadDocumentPayload) {
    // DirectConnection.disconnect can request unload even when its store hook failed.
    if (this.dirty.has(document)) throw new Error("Trip has unsaved changes");
  }
}

// Nitro routes and server functions must share the live documents and their store state.
const shared = globalThis as typeof globalThis & {
  __paceNotesSync?: {
    server: Hocuspocus;
    sessions: WebSessions;
    store: TripStore;
    cleanup: NodeJS.Timeout;
  };
};

export const syncSessions = shared.__paceNotesSync?.sessions ?? new WebSessions();
const store = shared.__paceNotesSync?.store ?? new TripStore();

export const hocuspocus =
  shared.__paceNotesSync?.server ??
  new Hocuspocus({
    debounce: 500,
    maxDebounce: 1_500,
    extensions: [syncSessions, store],
    onAuthenticate: async ({ documentName }) => {
      await requireActive(documentName);
      return { tripId: documentName };
    },
    beforeHandleMessage: async ({ document }) => store.requireLive(document),
    beforeSync: async ({ document }) => store.requireLive(document),
  });

// The public DirectConnection interface omits the document on the actual connection.
export type LiveConnection = Awaited<ReturnType<typeof hocuspocus.openDirectConnection>>;

/** Wait for a real active-row store, not the debouncer, which absorbs hook failures. */
export async function persistLiveTrip(document: Document): Promise<void> {
  await document.saveMutex.runExclusive(() => store.onStoreDocument(storePayload(document)));
  store.requireLive(document);
}

export async function withLiveTrip<T>(
  id: string,
  action: (connection: LiveConnection) => Promise<T>,
): Promise<T> {
  await requireActive(id);
  const connection = await hocuspocus.openDirectConnection(id);
  let result: T;
  try {
    const document = connection.document;
    if (!document) throw new Error("Trip not found");
    store.requireLive(document);
    result = await action({
      ...connection,
      async transact(mutate) {
        // A quote or another async preflight can outlive the trip.
        await requireActive(id);
        return connection.transact((live) => {
          store.requireLive(live);
          mutate(live);
        });
      },
      disconnect: (options) => connection.disconnect(options),
    });
    await persistLiveTrip(document);
  } finally {
    await connection.disconnect();
  }
  await requireActive(id);
  return result;
}

async function closeTrip(id: string) {
  // An authentication that passed before the delete can still have a load in flight.
  const loading = hocuspocus.loadingDocuments.get(id);
  const document = hocuspocus.documents.get(id) ?? (await loading?.catch(() => undefined));
  if (!document) return;
  store.discard(document);
  await hocuspocus.unloadDocument(document);
}

export async function deleteLiveTrip(id: string): Promise<boolean> {
  const marked = await sql`
    UPDATE trips SET state = 'deleting', updated_at = now()
    WHERE id = ${id} AND state IN ('active', 'deleting', 'deleted')
  `;
  if (!marked.count) return false;
  await closeTrip(id);
  // The foreign key revokes file access now. Object storage can be slow or unavailable.
  await sql`DELETE FROM trips WHERE id = ${id} AND state = 'deleting'`;
  return true;
}

let cleaning = false;
const cleanup =
  shared.__paceNotesSync?.cleanup ??
  setInterval(async () => {
    if (cleaning) return;
    cleaning = true;
    try {
      await cleanTripStorage(closeTrip);
      await cleanEntryFiles();
    } catch {
      console.error("Trip storage cleanup failed");
    } finally {
      cleaning = false;
    }
  }, 60_000).unref();
shared.__paceNotesSync ??= { server: hocuspocus, sessions: syncSessions, store, cleanup };

let shutdownPromise: Promise<void> | undefined;

export function shutdownSync(): Promise<void> {
  if (shutdownPromise) return shutdownPromise;
  clearInterval(cleanup);
  const { promise, resolve } = Promise.withResolvers<void>();
  shutdownPromise = promise.then(() => hocuspocus.hooks("onDestroy", { instance: hocuspocus }));
  hocuspocus.configuration.extensions.push({
    async afterUnloadDocument({ instance }) {
      if (instance.getDocumentsCount() === 0) resolve();
    },
  });
  if (hocuspocus.getDocumentsCount() === 0) resolve();
  hocuspocus.closeConnections();
  hocuspocus.flushPendingStores();
  return shutdownPromise;
}
