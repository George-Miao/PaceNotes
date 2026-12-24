import { Server } from "node:http";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { downloadOdpt, odptFeeds, startRelay } from "./odpt";
import { HttpError } from "./types";

const seibu = "https://api.odpt.org/api/v4/files/SeibuBus/data/SeibuBus-GTFS.zip";
const token = "test&key";
const signed = "https://dataodpt.blob.core.windows.net/container/feed.zip?sig=private";
const localFetch = globalThis.fetch;

function upstream() {
  const remote = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", remote);
  return remote;
}

// Exercise the real HTTP listener on an ephemeral port, even if a local
// PaceNotes instance is already using the production port.
async function relay(key: string) {
  const listen = Server.prototype.listen;
  let server: Server | undefined;
  const binding = vi.spyOn(Server.prototype, "listen").mockImplementation(function (
    this: Server,
    ...args: unknown[]
  ) {
    server = this;
    args[0] = 0;
    return Reflect.apply(listen, this, args);
  });
  onTestFinished(await startRelay(key));
  binding.mockRestore();
  const address = server?.address();
  if (!address || typeof address === "string") throw new Error("Missing relay address");
  expect(address.address).toBe("127.0.0.1");
  return (path: string, init?: RequestInit) =>
    localFetch(`http://127.0.0.1:${address.port}${path}`, init);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("pairs only the matching schedules with private trip updates", () => {
  const feeds = odptFeeds("2026-12-31");
  expect(new Set(feeds.map((feed) => feed.url)).size).toBe(30);
  const updates = feeds.flatMap((feed) => (feed.updateUrl ? [feed.updateUrl] : []));
  expect(new Set(updates).size).toBe(12);
  for (const url of updates) expect(new URL(url).origin).toBe("http://127.0.0.1:8090");
  expect(feeds.find((feed) => feed.url === seibu)).toMatchObject({
    filename: "jp_odpt-SeibuBus-data-SeibuBus-GTFS.gtfs.zip",
    updateUrl: "http://127.0.0.1:8090/odpt/SeibuBus.pb",
  });
});

it("keeps queued highway downloads valid across the January rollover", async () => {
  function highway(today: string) {
    const feed = odptFeeds(today).find(({ id }) => id.endsWith("/Takusyoku_highway_line"));
    if (!feed) throw new Error("Missing highway timetable");
    return feed;
  }
  const old = highway("2026-12-31");
  const current = highway("2027-01-01");
  expect(old.url).toMatch(/\?date=20261118$/);
  expect(current.url).toMatch(/\?date=current$/);
  expect(old.filename).toBe(current.filename);
  expect(current.updateUrl).toBeUndefined();
  const remote = upstream()
    .mockResolvedValueOnce(new Response("old"))
    .mockResolvedValueOnce(new Response("new"));
  const decoder = new TextDecoder();
  expect(decoder.decode(await downloadOdpt(old.url, token))).toBe("old");
  expect(decoder.decode(await downloadOdpt(current.url, token))).toBe("new");
  expect(remote.mock.calls.map(([url]) => url)).toEqual([
    `${old.url}&acl:consumerKey=test%26key`,
    `${current.url}&acl:consumerKey=test%26key`,
  ]);
});

it("only sends credentials to exact static schedule URLs", async () => {
  const remote = upstream();
  for (const url of [
    `${seibu}?date=current`,
    seibu.replace("api.", "api-public."),
    `${seibu}/other`,
    `${seibu}#extra`,
    "https://api.odpt.org/api/v4/gtfs/realtime/SeibuBus_trip_update",
  ]) {
    await expect(downloadOdpt(url, token)).rejects.toThrow("Unknown ODPT schedule");
  }
  expect(remote).not.toHaveBeenCalled();
});

it("does not forward the key to blob storage or expose a signed URL in errors", async () => {
  const remote = upstream()
    .mockResolvedValueOnce(Response.redirect(signed))
    .mockRejectedValueOnce(new Error(signed));
  await expect(downloadOdpt(seibu, token)).rejects.toEqual(new Error("ODPT request failed"));
  expect(remote.mock.calls.map(([url]) => url)).toEqual([
    `${seibu}?acl:consumerKey=test%26key`,
    signed,
  ]);
  for (const [, init] of remote.mock.calls) expect(init?.redirect).toBe("manual");
});

it.each([
  "http://dataodpt.blob.core.windows.net/feed",
  "https://dataodpt.blob.core.windows.net.example/feed",
  "https://dataodpt.blob.core.windows.net:8443/feed",
  "https://dataodpt.blob.core.windows.net/feed?acl%3AconsumerKey=test%26key",
])("rejects an untrusted redirect to %s", async (location) => {
  const remote = upstream().mockResolvedValueOnce(Response.redirect(location));
  await expect(downloadOdpt(seibu, token)).rejects.toThrow("ODPT request failed");
  expect(remote).toHaveBeenCalledTimes(1);
});

it("does not follow a second redirect", async () => {
  const remote = upstream()
    .mockResolvedValueOnce(Response.redirect(signed))
    .mockResolvedValueOnce(Response.redirect(signed));
  await expect(downloadOdpt(seibu, token)).rejects.toBeInstanceOf(HttpError);
  expect(remote).toHaveBeenCalledTimes(2);
});

it.each([403, 503])(
  "retains HTTP status %i but discards upstream error details",
  async (status) => {
    upstream().mockResolvedValueOnce(new Response(token, { status, statusText: token }));
    const result = downloadOdpt(seibu, token);
    await expect(result).rejects.toBeInstanceOf(HttpError);
    await expect(result).rejects.toMatchObject({ status });
    await expect(result).rejects.not.toThrow(token);
  },
);

it("queues simultaneous ODPT requests rather than exceeding the upstream connection limit", async () => {
  const batch = Promise.withResolvers<void>();
  let active = 0;
  upstream().mockImplementation(async () => {
    if (active >= 4) return new Response(null, { status: 429 });
    active++;
    await batch.promise;
    active--;
    return new Response("schedule");
  });
  const requests = odptFeeds("2026-12-25").map((feed) => downloadOdpt(feed.url, token));
  batch.resolve();
  const expected = new TextEncoder().encode("schedule");
  for (const bytes of await Promise.all(requests)) expect(bytes).toEqual(expected);
});

it("recovers a failed connection within the original realtime deadline", async () => {
  const get = await relay(token);
  const remote = upstream()
    .mockRejectedValueOnce(
      new TypeError("fetch failed", { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } }),
    )
    .mockResolvedValueOnce(new Response(Uint8Array.of(10, 1, 0)));
  const response = await get("/odpt/SeibuBus.pb");
  expect(await response.bytes()).toEqual(Uint8Array.of(10, 1, 0));
  expect(remote.mock.calls[1]?.[1]?.signal).toBe(remote.mock.calls[0]?.[1]?.signal);
});

it("does not relay updates without a token", async () => {
  const remote = upstream();
  const get = await relay("");
  expect((await get("/odpt/SeibuBus.pb")).status).toBe(404);
  expect(remote).not.toHaveBeenCalled();
});

it("only relays configured GET paths and never exposes upstream errors", async () => {
  const remote = upstream();
  const get = await relay(token);
  const path = "/odpt/SeibuBus.pb";
  expect((await get("/health")).status).toBe(404);
  expect((await get(`${path}?other=1`)).status).toBe(404);
  expect((await get(path, { method: "POST" })).status).toBe(404);
  expect(remote).not.toHaveBeenCalled();

  const body = Uint8Array.of(10, 3, 97, 98, 99);
  remote.mockResolvedValueOnce(new Response(body));
  const reply = await get(path);
  expect(reply.status).toBe(200);
  expect(reply.headers.get("content-type")).toBe("application/x-protobuf");
  expect(await reply.bytes()).toEqual(body);
  expect(remote.mock.calls[0]?.[0]).toBe(
    "https://api.odpt.org/api/v4/gtfs/realtime/SeibuBus_trip_update?acl:consumerKey=test%26key",
  );

  remote.mockResolvedValueOnce(new Response(token, { status: 403 }));
  const failure = await get(path);
  expect(failure.status).toBe(502);
  expect(await failure.text()).toBe("");
});
