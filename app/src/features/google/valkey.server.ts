import { createClient, RESP_TYPES, type RedisClientType } from "@redis/client";

type SharedCache = {
  get(id: string): Promise<Buffer | null>;
  set(id: string, value: Buffer, ttlMs: number): Promise<void>;
};

type CacheSession = { url: string; cache: SharedCache; close(): void };

const timeoutMs = 150;
const typeMapping = { [RESP_TYPES.BLOB_STRING]: Buffer };

type Empty = Record<never, never>;
type Connection = {
  client: RedisClientType<Empty, Empty, Empty, 2, typeof typeMapping>;
  ready: Promise<unknown>;
  pending: number;
};

function connect(url: string): Connection {
  const client = createClient({
    url,
    RESP: 2,
    disableClientInfo: true,
    disableOfflineQueue: true,
    socket: { connectTimeout: timeoutMs, reconnectStrategy: false, socketTimeout: 30_000 },
    commandOptions: {
      typeMapping,
      timeout: timeoutMs,
      rejectInFlight: true,
    },
  });
  // Socket errors can include credentials. Discard the connection without logging them.
  client.on("error", () => client.destroy());
  // The TCP connect timeout does not cover authentication or database selection.
  const deadline = setTimeout(() => client.destroy(), timeoutMs);
  const ready = client.connect().finally(() => clearTimeout(deadline));
  return { client, ready, pending: 0 };
}

function createCache(url: string): CacheSession {
  let connection: Connection | undefined;
  let retryAt = 0;

  function close() {
    connection?.client.destroy();
    connection = undefined;
  }

  async function run<T>(command: (client: Connection["client"]) => Promise<T>): Promise<T | null> {
    if (Date.now() < retryAt) return null;
    let current: Connection | undefined;
    try {
      if (!connection?.client.isOpen) connection = connect(url);
      current = connection;
      if (++current.pending === 1) current.client.ref();
      if (!current.client.isReady) await current.ready;
      return await command(current.client);
    } catch {
      // Fail open for the whole burst, then let a later request reconnect.
      if (!current || current === connection) {
        retryAt = Date.now() + 1_000;
        close();
      }
      return null;
    } finally {
      if (current && --current.pending === 0) current.client.unref();
    }
  }

  const cache: SharedCache = {
    get: (id) => run((client) => client.get(id)),
    async set(id, value, ttlMs) {
      await run((client) => client.set(id, value, { expiration: { type: "PX", value: ttlMs } }));
    },
  };
  return { url, cache, close };
}

let shared: CacheSession | undefined;

export function sharedCache(): SharedCache | null {
  const url = process.env.PACENOTES_GOOGLE_CACHE_URL;
  if (shared?.url !== url) {
    shared?.close();
    shared = url ? createCache(url) : undefined;
  }
  return shared?.cache ?? null;
}
