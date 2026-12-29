import { afterEach, expect, it, vi } from "vitest";
import { maxMapBytes } from "../offline/map";
import { downloadMap, TileAccessError } from "./tiles";

afterEach(() => {
  vi.unstubAllGlobals();
});

const places = [
  {
    placeId: "station",
    latitude: 35.68,
    longitude: 139.76,
    displayName: "Station",
    countryCode: "JP",
    primaryType: null,
    types: [],
  },
];
const session = {
  session: "test/session+token",
  expiry: "4102444800",
  tileWidth: 256,
  tileHeight: 256,
  imageFormat: "png",
};

function serve(tile: (init: RequestInit) => Response) {
  const fetch = vi.fn(async (target: string, init: RequestInit) => {
    const url = new URL(target);
    if (url.pathname === "/v1/createSession") return Response.json(session);
    if (url.pathname === "/tile/v1/viewport") {
      const zoom = Number(url.searchParams.get("zoom"));
      return Response.json({
        copyright: zoom <= 12 ? "Map data" : "Local sources",
        maxZoomRects: [{ maxZoom: 14, north: 90, south: -90, west: -180, east: 180 }],
      });
    }
    return tile(init);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

it("keeps credits, skips unavailable zooms and never sends the trip URL or cookies", async () => {
  const fetch = serve(() => new Response("tile", { headers: { "Content-Type": "image/png" } }));
  vi.stubGlobal("createImageBitmap", async () => ({ width: 256, height: 256, close: vi.fn() }));
  const progress = vi.fn();
  const map = await downloadMap("tiles", places, "ja", new AbortController().signal, progress);
  expect(map.attribution).toBe("Map data · Local sources");
  expect(Math.max(...map.tiles.map(({ z }) => z))).toBe(14);
  expect(progress).toHaveBeenLastCalledWith(map.tiles.length, map.tiles.length);
  for (const [target, init] of fetch.mock.calls) {
    const url = new URL(target);
    expect(url.origin).toBe("https://tile.googleapis.com");
    expect(url.searchParams.get("key")).toBe("tiles");
    expect(init).toMatchObject({
      referrerPolicy: "origin",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
    if (url.pathname === "/v1/createSession") {
      expect(JSON.parse(String(init.body))).toMatchObject({ mapType: "roadmap", language: "ja" });
    } else {
      expect(url.searchParams.get("session")).toBe(session.session);
    }
  }
});

it("rejects an invalid session before spending tile quota", async () => {
  const fetch = vi.fn(async () => Response.json({ ...session, tileWidth: 512 }));
  vi.stubGlobal("fetch", fetch);
  await expect(
    downloadMap("tiles", places, "en", new AbortController().signal, vi.fn()),
  ).rejects.toThrow(TileAccessError);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("aborts the other tile requests on denied access instead of draining the queue", async () => {
  const requests: AbortSignal[] = [];
  let total = 0;
  const progress = (_done: number, count: number) => {
    total = count;
  };
  serve((init) => {
    if (init.signal) requests.push(init.signal);
    return new Response(null, { status: 403 });
  });
  await expect(
    downloadMap("tiles", places, "ja", new AbortController().signal, progress),
  ).rejects.toThrow(TileAccessError);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.length).toBeLessThan(total);
  expect(requests.every((request) => request.aborted)).toBe(true);
});

it("rejects oversized responses before trying to decode them", async () => {
  serve(
    () =>
      new Response("tile", {
        headers: { "Content-Type": "image/png", "Content-Length": String(maxMapBytes + 1) },
      }),
  );
  const decode = vi.fn();
  vi.stubGlobal("createImageBitmap", decode);
  await expect(
    downloadMap("tiles", places, "en", new AbortController().signal, vi.fn()),
  ).rejects.toThrow();
  expect(decode).not.toHaveBeenCalled();
});

it("cancels without reporting or returning partial tiles", async () => {
  const controller = new AbortController();
  const progress = vi.fn((done: number) => {
    if (done === 1) controller.abort();
  });
  serve(() => new Response("tile", { headers: { "Content-Type": "image/png" } }));
  vi.stubGlobal("createImageBitmap", async () => ({ width: 256, height: 256, close: vi.fn() }));
  await expect(
    downloadMap("tiles", places, "en", controller.signal, progress),
  ).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(progress.mock.calls.map(([done]) => done)).toEqual([0, 1]);
});
