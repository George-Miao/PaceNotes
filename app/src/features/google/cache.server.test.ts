import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { googleCache } from "./cache.server";
import { plannerRoutes } from "./planner-routes.server";

const entries = vi.hoisted(() => new Map<string, Buffer>());
vi.mock("./valkey.server", () => ({
  sharedCache: () => ({
    get: async (id: string) => entries.get(id) ?? null,
    set: async (id: string, value: Buffer) => {
      entries.set(id, value);
    },
  }),
}));

afterEach(() => {
  entries.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("reuses a warm response in a fresh process cache without extending its deadline", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const start = Date.now();
  const fresh = () => googleCache("photo", z.instanceof(Buffer), 2, 60_000);
  const load = vi.fn(async () => Buffer.from("photo bytes"));
  await fresh()("secret", "photo-name", load);
  vi.setSystemTime(start + 59_999);
  const restarted = fresh();
  expect(await restarted("secret", "photo-name", load)).toEqual(Buffer.from("photo bytes"));
  expect(load).toHaveBeenCalledTimes(1);
  vi.setSystemTime(start + 60_000);
  await restarted("secret", "photo-name", load);
  expect(load).toHaveBeenCalledTimes(2);
  await fresh()("rotated", "photo-name", load);
  expect(load).toHaveBeenCalledTimes(3);
});

it("treats swapped or damaged entries as misses and coalesces their replacement", async () => {
  const fresh = (name: string) => googleCache(name, z.string(), 5, 60_000);
  const first = fresh("place");
  await first("secret", "one", async () => "one");
  await first("secret", "two", async () => "two");
  const [firstEntry, secondEntry] = entries;
  if (!firstEntry || !secondEntry) throw new Error("Expected two cached places");
  const [one, value] = firstEntry;
  const [two] = secondEntry;
  entries.set(one, Buffer.from("invalid"));
  entries.set(two, value);
  const second = fresh("place");
  const load = vi.fn(async () => "new");
  const read = (id: string) => second("secret", id, load);
  expect(await Promise.all([read("one"), read("two"), read("two")])).toEqual(["new", "new", "new"]);
  expect(load).toHaveBeenCalledTimes(2);
  expect(await fresh("zone")("secret", "one", async () => "zone")).toBe("zone");
});

it("batches only uncached adjacent legs after asynchronous reads across a restart", async () => {
  const input = [1, 2, 3].map((from) => ({
    from: String(from),
    to: String(from + 1),
    mode: "WALKING" as const,
  }));
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const {
      origin,
      intermediates = [],
    }: { origin: { placeId: string }; intermediates?: { placeId: string }[] } = JSON.parse(
      String(init.body),
    );
    const legs = [origin, ...intermediates].map(({ placeId }) => ({
      duration: `${placeId}s`,
      polyline: {
        geoJsonLinestring: {
          type: "LineString",
          coordinates: [
            [1, 1],
            [2, 2],
          ],
        },
      },
    }));
    return Response.json({ routes: [{ legs }] });
  });
  vi.stubGlobal("fetch", fetch);
  await plannerRoutes("key", "trip", "en", input.slice(0, 1));
  vi.resetModules();
  const { plannerRoutes: restarted } = await import("./planner-routes.server");
  const read = () => restarted("key", "trip", "en", input);
  const [a, b] = await Promise.all([read(), read()]);
  expect(a).toEqual(b);
  expect(a.map((route) => route?.durationMillis)).toEqual([1000, 2000, 3000]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(fetch.mock.calls[1]?.[1].body))).toMatchObject({
    origin: { placeId: "2" },
    intermediates: [{ placeId: "3" }],
    destination: { placeId: "4" },
  });
});
