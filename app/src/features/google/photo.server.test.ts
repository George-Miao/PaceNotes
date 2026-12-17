import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { googleCache } from "./cache.server";
import { grantPhoto, placePhotoRequest } from "./photo.server";

const access = vi.hoisted(() => ({ active: true, editor: true }));
vi.mock("../../db/client", () => ({ sql: async () => ({ count: access.active ? 1 : 0 }) }));
vi.mock("../auth/config.server", () => ({ authConfig: () => ({}) }));
vi.mock("../auth/session.server", () => ({
  getSession: async () => (access.editor ? { id: "account" } : null),
}));
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const photoUri = "https://lh3.googleusercontent.com/places/opaque";
const image = () => new Response(png, { headers: { "Content-Type": "image/png" } });
const request = (url: string) =>
  placePhotoRequest(new Request(`https://example.org${url}`), url.split("/").at(-1));

beforeEach(() => {
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "photo-server");
  vi.stubEnv("GOOGLE_MAPS_API_KEY", "browser");
  access.active = true;
  access.editor = true;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("shares one photo download between authorized viewers, but checks each new request", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const url = grantPhoto("photo-server", "first-trip", "places/station/photos/one");
  const other = grantPhoto("photo-server", "second-trip", "places/station/photos/one");
  expect(url).not.toBe(other);
  expect(url).not.toMatch(/station|first-trip|photo-server/);
  const fetch = vi.fn(async (target: string, _init: RequestInit) =>
    target === photoUri ? image() : Response.json({ photoUri }),
  );
  vi.stubGlobal("fetch", fetch);
  const [first, second] = await Promise.all([request(url), request(other)]);
  expect(Buffer.from(await first.arrayBuffer())).toEqual(png);
  expect(second.headers.get("content-type")).toBe("image/png");
  expect(second.headers.get("cache-control")).toContain("no-store");
  expect(new Headers(fetch.mock.calls[0]?.[1].headers).get("X-Goog-Api-Key")).toBe("photo-server");
  expect(fetch.mock.calls[1]).toEqual([
    photoUri,
    { redirect: "error", signal: expect.any(AbortSignal) },
  ]);
  expect((await request(url)).status).toBe(200);
  access.editor = false;
  expect((await request(url)).status).toBe(404);
  access.editor = true;
  access.active = false;
  expect((await request(url)).status).toBe(404);
  access.active = true;
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "rotated");
  expect((await request(url)).status).toBe(404);
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "photo-server");
  vi.setSystemTime(Date.now() + 86_400_000);
  expect((await request(url)).status).toBe(404);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(
    (await request(grantPhoto("photo-server", "first-trip", "places/station/photos/one"))).status,
  ).toBe(200);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("serves lazy photo URLs after a restart without bypassing the current access check", async () => {
  const url = grantPhoto("photo-server", "photo-trip", "places/pond/photos/thirty");
  const fetch = vi.fn(async (target: string) =>
    target === photoUri ? image() : Response.json({ photoUri }),
  );
  vi.stubGlobal("fetch", fetch);
  expect((await request(url)).status).toBe(200);
  vi.resetModules();
  const { placePhotoRequest: restarted } = await import("./photo.server");
  const read = () => restarted(new Request(`https://example.org${url}`), url.split("/").at(-1));
  access.editor = false;
  expect((await read()).status).toBe(404);
  access.editor = true;
  expect(Buffer.from(await (await read()).arrayBuffer())).toEqual(png);
});

it("never contacts arbitrary hosts or retains invalid or oversized photo bytes", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ photoUri: "https://lh3.googleusercontent.com.example.org/not-a-photo" }),
    )
    .mockResolvedValueOnce(Response.json({ photoUri }))
    .mockResolvedValueOnce(
      new Response("not a photo", { headers: { "Content-Type": "image/jpeg" } }),
    )
    .mockResolvedValueOnce(Response.json({ photoUri }))
    .mockResolvedValueOnce(
      new Response(png, {
        headers: { "Content-Type": "image/png", "Content-Length": String(3 * 1024 * 1024) },
      }),
    )
    .mockResolvedValueOnce(Response.json({ photoUri }))
    .mockResolvedValueOnce(image());
  vi.stubGlobal("fetch", fetch);
  const url = grantPhoto("photo-server", "other-trip", "places/park/photos/two");
  expect((await request(`${url}bad`)).status).toBe(404);
  expect((await request(url)).ok).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((await request(url)).ok).toBe(false);
  expect((await request(url)).ok).toBe(false);
  expect((await request(url)).status).toBe(200);
  expect(fetch).toHaveBeenCalledTimes(7);
});

it("evicts the least recently used bytes without retaining an oversized result", async () => {
  const images = googleCache("test", z.string(), 10, 60_000, undefined, {
    max: 5,
    size: (value) => value.length,
  });
  const reads: string[] = [];
  const get = (id: string) =>
    images("key", id, async () => {
      reads.push(id);
      return id;
    });
  for (const id of ["a", "bbb", "a", "cc", "a", "too large", "cc", "bbb", "too large"])
    await get(id);
  expect(reads).toEqual(["a", "bbb", "cc", "too large", "bbb", "too large"]);
});
