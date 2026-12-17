import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { startGohan } from "../../../tests/support/gohan";
import { gohanOrigin } from "./config.server";
import { filterRestaurants } from "./model";
import {
  addGohanRestaurant,
  type GohanAccess,
  getGohanCatalog,
  getGohanRestaurant,
  matchGohanRestaurant,
} from "./service.server";

let site: Awaited<ReturnType<typeof startGohan>>;
let actor: GohanAccess;
beforeAll(async () => {
  site = await startGohan();
  vi.stubEnv("PACENOTES_GOHAN_URL", site.origin);
  actor = {
    connectionId: crypto.randomUUID(),
    user: { id: 2001, name: "Aya" },
    token: site.token,
  };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await site.close();
});

it("limits public reads to the upstream's public projection without leaking personal wishlist membership", async () => {
  const guest = await getGohanCatalog(null);
  expect(guest.user).toBeNull();
  expect(guest.places.find((p) => p.id === "cafe")).toMatchObject({
    wanted: false,
    placeId: "cafe",
    googleReviewCount: 1284,
    tabelogReviewCount: 97,
  });
  expect(guest.places.find((p) => p.id === "ramen")).toMatchObject({
    googleReviewCount: null,
    tabelogReviewCount: 0,
  });
  const item = await getGohanRestaurant(null, "cafe");
  expect(item.canEdit).toBe(false);
  expect(item).not.toHaveProperty("want_by");
  expect(item.reviews[0]?.author).toBe("Ren");
  for (const review of item.reviews) {
    expect(review.mine).toBe(false);
    expect(review).not.toHaveProperty("user");
  }
  site.state.members = true;
  try {
    await expect(getGohanCatalog(null)).rejects.toMatchObject({ code: "connect" });
    await expect(getGohanRestaurant(null, "cafe")).rejects.toMatchObject({ code: "connect" });
    const personal = await getGohanCatalog(actor);
    expect(personal.user).toEqual(actor.user);
    const results = filterRestaurants(personal.places, {
      query: "ｶﾌｪ",
      genre: "カフェ",
      wanted: true,
      verdict: "must",
    });
    expect(results.map((p) => p.id)).toEqual(["cafe"]);
    expect(results[0]?.url).toBe(`${site.origin}/p/cafe`);
  } finally {
    site.state.members = false;
  }
});

it("refuses a revoked personal token even if anonymous access is allowed", async () => {
  await expect(getGohanCatalog({ ...actor, token: "revoked" })).rejects.toMatchObject({
    code: "connect",
  });
});

it("returns an existing branch without replacing its listing on a duplicate submission", async () => {
  const input = { placeId: "east-branch", name: "East branch", lat: 35.1, lng: 139.2 };
  const created = await addGohanRestaurant(actor, input);
  expect(created.created).toBe(true);
  const existing = await addGohanRestaurant(actor, { ...input, name: "Other name" });
  expect(existing).toMatchObject({
    created: false,
    restaurant: { id: created.restaurant.id, name: input.name, placeId: input.placeId },
  });
});

it("does not let another author or a stale picker overwrite a restaurant branch", async () => {
  const other = { ...actor, user: { id: 2002, name: "Ren" }, token: site.other };
  await expect(matchGohanRestaurant(other, "ramen", "wrong")).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(matchGohanRestaurant(actor, "ramen", "cafe")).rejects.toMatchObject({
    code: "conflict",
  });
  const match = await matchGohanRestaurant(actor, "ramen", "ramen-branch");
  expect(match.placeId).toBe("ramen-branch");
  await expect(matchGohanRestaurant(actor, "ramen", "wrong")).rejects.toMatchObject({
    code: "conflict",
  });
  expect((await getGohanRestaurant(null, "ramen")).placeId).toBe("ramen-branch");
});

it("blocks non-origin targets and refuses to send credentials beyond the configured site", () => {
  try {
    for (const url of [
      "http://not-local.test",
      "https://user:pass@site.test",
      "https://example.test/go",
      "https://site.test/?query",
      "https://site.test/#abc",
    ]) {
      vi.stubEnv("PACENOTES_GOHAN_URL", url);
      expect(gohanOrigin).toThrow("HTTPS origin");
    }
    vi.stubEnv("PACENOTES_GOHAN_URL", "https://example.test/");
    expect(gohanOrigin()).toBe("https://example.test");
  } finally {
    vi.stubEnv("PACENOTES_GOHAN_URL", site.origin);
  }
});
