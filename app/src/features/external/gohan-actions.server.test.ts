import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { handleRpcText } from "../../../server/routes/api/v1/transport";
import { grantedGohan } from "../gohan/connection.server";
import type { Restaurant } from "../gohan/model";
import * as service from "../gohan/service.server";
import { externalResults, type GohanMethod } from "./contract";

vi.mock("../../db/client", () => ({ sql: async () => [{ count: 1 }] }));
vi.mock("../../sync/hocuspocus", () => ({}));
vi.mock("../gohan/connection.server", () => ({ grantedGohan: vi.fn() }));

const user = { id: 1, name: "Member" };

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  vi.mocked(grantedGohan).mockImplementation(async (credential) => {
    if (credential !== "connected") throw new service.GohanError("forbidden");
    return { user, token: "test", connectionId: "connection" };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

function call(credentialId: string | null, method: GohanMethod, params?: object) {
  return handleRpcText(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), {
    tripId: null,
    credentialId,
    baseUrl: "https://planner.example",
    clientAddress: "127.0.0.1",
  });
}

function restaurant(id: string, lng: number, wanted = true): Restaurant {
  return {
    id,
    name: "Cafe",
    placeId: `google-${id}`,
    lat: 0,
    lng,
    wanted,
    address: null,
    area: null,
    prefecture: null,
    genre: "Coffee",
    googleRating: null,
    googleReviewCount: null,
    tabelogRating: null,
    tabelogReviewCount: null,
    tabelogUrl: null,
    verdict: "must",
    reviewCount: 1,
    url: `https://dining.example/p/${id}`,
  };
}

it("filters the personal catalog before paging by distance, including across the date line", async () => {
  vi.spyOn(service, "getGohanCatalog").mockResolvedValue({
    user,
    origin: "https://dining.example",
    places: [
      restaurant("far", 179),
      restaurant("second", 179.995),
      restaurant("first", -179.999),
      restaurant("other", 179.999, false),
    ],
  });
  const filters = {
    query: "cafe",
    wanted: true,
    near: { lat: 0, lng: 179.999, radiusMeters: 500 },
    limit: 1,
  };
  const response = await call("connected", "gohan.search", filters);
  if (!("result" in response)) throw new Error("Expected search results");
  const first = externalResults["gohan.search"].parse(response.result);
  expect(first.places).toMatchObject([{ id: "first", distanceMeters: 222 }]);
  const cursor = first.nextCursor;
  expect(cursor).toBeTypeOf("string");
  expect(await call("connected", "gohan.search", { ...filters, cursor })).toMatchObject({
    result: { places: [{ id: "second" }], nextCursor: null },
  });
  expect(
    await call("connected", "gohan.search", { ...filters, cursor, wanted: false }),
  ).toMatchObject({
    error: { code: -32602 },
  });
  expect(await call("connected", "gohan.search", { placeId: "google-other" })).toMatchObject({
    result: { places: [{ id: "other" }] },
  });
});

it("rejects direct reads and writes without a connection, even when Gohan is public", async () => {
  const forbidden = { error: { code: -32003 } };
  expect(await call(null, "gohan.search")).toMatchObject(forbidden);
  expect(await call("disconnected", "gohan.get", { id: "cafe" })).toMatchObject(forbidden);
  expect(await call("disconnected", "gohan.setWanted", { id: "cafe", wanted: true })).toMatchObject(
    forbidden,
  );
  expect(fetch).not.toHaveBeenCalled();
});

it("never retries an unconfirmed wishlist change", async () => {
  const setWanted = vi
    .spyOn(service, "setGohanWanted")
    .mockRejectedValue(new service.GohanError("uncertain"));
  expect(await call("connected", "gohan.setWanted", { id: "cafe", wanted: true })).toMatchObject({
    error: { code: -32052, data: { status: "uncertain", retryable: false } },
  });
  expect(setWanted).toHaveBeenCalledOnce();
});
