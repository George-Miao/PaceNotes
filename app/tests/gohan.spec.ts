import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { trips } from "../src/db/schema";
import { itemForCreate } from "../src/features/trip/model";
import { en } from "../src/features/trip/translations/en";
import { test } from "./support/fixtures";
import { startGohan } from "./support/gohan";
import { cameraView, mockGoogle } from "./support/google";
import { listenLocal, startTestIssuer } from "./support/identity-provider";
import { addDayItem, clickPlannerAction, joinTripAs, openMap } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test.use({ trace: "off" });

test("Gohan reviews are read-only and personal access stays separate from anonymous trips", async ({
  page,
  playwright,
  browser,
  database,
}, info) => {
  test.skip(info.project.name !== "chromium", "One isolated loopback deployment");
  test.setTimeout(75_000);
  page.setDefaultTimeout(8000);
  const issuer = await startTestIssuer();
  const site = await startGohan();
  site.state.members = true;
  const probe = createServer();
  const origin = await listenLocal(probe);
  await probe[Symbol.asyncDispose]();
  const trip = await createEmptyTrip([
    itemForCreate("place", "2027-04-10", {
      place: { placeId: "cafe" },
      id: "cafe-stop",
      title: "Breakfast",
    }),
    itemForCreate("place", "2027-04-10", {
      place: { placeId: "cafe-anchor" },
      title: "After breakfast",
    }),
    itemForCreate("place", "2027-04-10", {
      place: { placeId: "ramen-shop" },
      title: "Lunch",
    }),
    ...Array.from({ length: 4 }, (_, index) =>
      itemForCreate("place", "2027-04-10", {
        place: { placeId: `near-soba-${index}` },
        title: `Nearby stop ${index + 1}`,
      }),
    ),
  ]);
  await database.update(trips).set({ publicItinerary: true }).where(eq(trips.id, trip));
  const app = spawn(process.execPath, [".output/server/index.mjs"], {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: new URL(origin).port,
      PACENOTES_AUTH_ORIGIN: origin,
      PACENOTES_OIDC_ISSUER: issuer.origin,
      PACENOTES_OIDC_CLIENT_ID: issuer.client,
      PACENOTES_OIDC_CLIENT_SECRET: issuer.secret,
      PACENOTES_GOHAN_URL: site.origin,
      PACENOTES_GOHAN_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
      PACENOTES_EXTERNAL_ENABLED: "true",
      PACENOTES_UPLOADS_ENABLED: "true",
      GOOGLE_MAPS_SERVER_API_KEY: "",
    },
    stdio: "ignore",
  });
  const exited = once(app, "exit");
  const http = await playwright.request.newContext({ baseURL: origin });
  const visitor = await browser.newPage();
  await mockGoogle(visitor, true);
  try {
    await expect
      .poll(async () => (await http.get("/health/ready").catch(() => null))?.status(), {
        timeout: 15000,
      })
      .toBe(200);
    const url = `${origin}/trips/${trip}`;
    await page.setViewportSize({ width: 1550, height: 1000 });
    await page.goto(`${origin}/auth/login?returnTo=/trips/${trip}`);
    await joinTripAs(page, "Planner");
    await openMap(page);
    const details = page.getByRole("dialog", { name: en.placeDetails, exact: true });
    const gohanTab = details.getByRole("tab", { name: en.grantGohan });
    const panel = page.getByRole("region", { name: "Gohan", exact: true });
    const venueName = panel.getByRole("textbox", { name: en.gohanVenueName });
    const genre = panel.getByRole("textbox", { name: en.gohanListingGenre });
    const submitListing = panel.getByRole("button", { name: en.gohanListPlace });
    await page.getByRole("button", { name: /^Stop \d+: Lunch$/ }).click();
    await gohanTab.click();
    await expect(venueName).toHaveValue("麺処 山川");
    await expect(genre).toHaveValue("ラーメン屋");
    await expect(panel.getByRole("link", { name: en.gohanBrowseConnect })).toHaveCount(0);
    await genre.fill("つけ麺");
    const opening = page.context().waitForEvent("page");
    await submitListing.click();
    const account = await opening;
    await account.getByLabel(en.grantGohanToken).fill(site.token);
    await account.getByRole("button", { name: en.grantGohanVerify }).click();
    await expect(account.locator("#gohan-heading")).toContainText("Aya");
    await expect(account.locator("#gohan-results input[type=password]")).toHaveCount(0);
    await account.getByRole("button", { name: en.grantGohanConnect }).click();
    await expect(account.getByRole("button", { name: en.grantGohanDisconnect })).toBeVisible();
    await page.bringToFront();
    await expect(submitListing).toHaveAccessibleDescription(/Aya/);
    await expect(genre).toHaveValue("つけ麺");
    expect(site.places.some((place) => place.google_place_id === "ramen-shop")).toBe(false);
    await page.goto(`${origin}/auth/account`);
    const create = page.getByRole("region", { name: en.grantNewKey });
    await create.getByLabel(en.grantName).fill("Dining client");
    await expect(create.getByRole("combobox")).toHaveCount(0);
    await create.getByRole("button", { name: en.grantNewKey }).click();
    const key = (await page.locator("#issued-key").textContent())?.trim();
    if (!key) throw new Error("Missing issued key");
    await expect(page.locator("#key-results").getByRole("combobox")).toHaveCount(0);
    const headers = { Authorization: `Bearer ${key}` };
    const call = async (method: string, params: object = {}, scope?: string) =>
      (
        await http.post("/api/v1/rpc", {
          headers: { ...headers, ...(scope ? { "X-PaceNotes-Trip-Id": scope } : {}) },
          data: { jsonrpc: "2.0", id: 1, method, params },
        })
      ).json();
    const catalog = async () => {
      const version = "2026-07-28";
      const response = await http.post("/mcp", {
        headers: {
          ...headers,
          Accept: "application/json, text/event-stream",
          "Mcp-Protocol-Version": version,
          "Mcp-Method": "tools/list",
        },
        data: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {
            _meta: {
              "io.modelcontextprotocol/protocolVersion": version,
              "io.modelcontextprotocol/clientCapabilities": {},
            },
          },
        },
      });
      return (await response.json()).result.tools
        .map((t: { name: string }) => t.name)
        .filter((name: string) => name.startsWith("gohan."));
    };
    const tools = await catalog();
    expect(tools).toEqual(expect.arrayContaining(["gohan.search", "gohan.get"]));
    expect(tools).not.toContain("gohan.createUpload");
    expect(tools).not.toContain("gohan.publishReview");
    expect((await call("gohan.createUpload")).error.code).toBe(-32601);
    const review = { id: "cafe", idempotencyKey: randomUUID(), body: "Breakfast" };
    expect((await call("gohan.publishReview", review)).error.code).toBe(-32601);
    expect(
      (await call("gohan.nearItem", { itemId: "cafe-stop", radiusMeters: 1000 }, trip)).result
        .places[0],
    ).toMatchObject({ id: "cafe", distanceMeters: 0 });
    expect((await call("gohan.setWanted", { id: "cafe", wanted: false })).result.wanted).toBe(
      false,
    );
    const cafe = (await call("gohan.get", { id: "cafe" })).result;
    expect(cafe.url).toBe(`${site.origin}/p/cafe`);
    const photo = cafe.reviews[0].photos[0];
    expect((await http.get(photo)).status()).toBe(401);
    expect((await http.get(photo, { headers })).status()).toBe(200);
    const ownPhoto = await page.request.get(origin + photo);
    expect(ownPhoto.status()).toBe(200);
    expect(ownPhoto.headers()["cache-control"]).toContain("no-store");
    const lists = site.state.lists;
    const catalogReady = Promise.withResolvers<void>();
    site.state.catalogReady = catalogReady.promise;
    await page.goto(url);
    try {
      await openMap(page);
      await page.getByRole("button", { name: /^Stop 1: Breakfast$/ }).click();
      await expect(gohanTab).toHaveAttribute("aria-selected", "true");
      const loading = details.getByRole("status", { name: en.loadingPlaceDetails });
      await expect(loading).toBeInViewport();
      expect(await loading.evaluate((element) => element.clientHeight)).toBeGreaterThan(100);
    } finally {
      catalogReady.resolve();
    }
    await expect(details.getByRole("heading", { name: "港の喫茶店" })).toBeVisible();
    await details.getByRole("button", { name: en.closePlaceDetails }).click();
    await expect(page.locator('.day-section [data-verdict="must"]').first()).toBeVisible();
    const filters = page.getByRole("button", { name: en.gohanLayerFilters, exact: true });
    const layer = page.getByRole("checkbox", { name: en.gohanLayer });
    const save = page.getByRole("button", { name: en.saveSettings });
    await clickPlannerAction(page, en.tripSettings);
    await expect(layer).not.toBeChecked();
    await layer.check();
    page.once("dialog", (dialog) => dialog.accept());
    await page.keyboard.press("Escape");
    await expect(layer).toHaveCount(0);
    await expect(filters).toHaveCount(0);
    await clickPlannerAction(page, en.tripSettings);
    await expect(layer).not.toBeChecked();
    await layer.check();
    await save.click();
    const inView = (count: number) =>
      expect(filters).toHaveAccessibleDescription(
        count ? en.gohanLayerCount.replace("{count}", String(count)) : en.gohanLayerEmpty,
      );
    await inView(5);
    await page.setViewportSize({ width: 412, height: 840 });
    const handle = page.locator(".mobile-sheet-handle");
    await expect(handle).toBeVisible();
    const canvas = await page.locator(".map-canvas").boundingBox();
    const grip = await handle.boundingBox();
    if (!canvas || !grip) throw new Error("Missing map or sheet");
    const dragTo = async (latitude: number) => {
      const y = canvas.y + ((90 - latitude) / 180) * canvas.height;
      await page.mouse.move(200, y);
    };
    await page.mouse.move(200, grip.y + grip.height / 2);
    await page.mouse.down();
    // The cafe is merged into a stop south of the other four restaurants.
    await dragTo(37);
    await inView(4);
    await dragTo(42);
    await inView(0);
    await page.mouse.up();
    await handle.press("Enter");
    await inView(5);
    await page.getByRole("button", { name: "Map location: Cafe" }).click();
    await expect(details.getByRole("heading", { name: "港の喫茶店" })).toBeVisible();
    await inView(0);
    await details.getByRole("button", { name: en.closePlaceDetails }).click();
    await inView(5);
    await page.setViewportSize({ width: 1550, height: 1000 });
    await page.getByRole("button", { name: en.showItinerary }).click();
    await filters.click();
    const query = page.getByRole("searchbox", { name: en.gohanBrowseQuery });
    await query.fill("煮干し");
    await inView(1);
    await expect(page.getByRole("button", { name: /^Stop 1: Breakfast$/ })).toBeVisible();
    await query.clear();
    await page.keyboard.press("Escape");
    // Gohan lists the cafe far from its numbered Google pin.
    await page.getByRole("button", { name: /^Stop 1: Breakfast .*港の喫茶店/ }).click();
    await expect(details.getByRole("heading", { name: "港の喫茶店" })).toBeVisible();
    await expect.poll(async () => (await cameraView(page))?.lng).toBeCloseTo(139, 5);
    await expect.poll(async () => (await cameraView(page))?.visibleLat).toBeCloseTo(35.001, 5);
    await details.getByRole("button", { name: en.closePlaceDetails }).click();

    await page.getByRole("button", { name: /Gohan: 煮干し/ }).click();
    await expect.poll(async () => (await cameraView(page))?.lng).toBeCloseTo(140.747, 5);
    await expect.poll(async () => (await cameraView(page))?.visibleLat).toBeCloseTo(40.819, 5);
    await expect(details.getByRole("button", { name: en.gohanFindBranch })).toBeVisible();
    await expect(details.getByText("4.2", { exact: true })).toBeVisible();
    await expect(details.getByText("(0)", { exact: true })).toHaveCount(1);
    const googleTab = details.getByRole("tab", { name: en.googlePlaces });
    await expect(gohanTab).toHaveAttribute("aria-selected", "true");
    await expect(googleTab).toHaveCount(0);
    await details.getByRole("button", { name: en.closePlaceDetails }).click();

    await page.getByRole("button", { name: en.map, exact: true }).click();
    await expect(page.locator(".map-panel")).toHaveCount(0);
    await addDayItem(page, "place", 1);
    await page.getByRole("tab", { name: "Gohan" }).click();
    await page.getByRole("searchbox", { name: en.gohanBrowseQuery }).fill("山路");
    await page.getByRole("button", { name: /^手打ちそば/ }).click();
    await expect(gohanTab).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".map-panel")).toHaveCount(0);
    await panel.getByRole("button", { name: en.gohanUsePlace }).click();
    const soba = page.locator(".day-section").nth(1).locator(".itinerary-entry");
    await expect(soba.locator('[data-verdict="ok"]')).toBeVisible();
    await expect(soba.getByRole("link", { name: en.gohanBrowseOpen })).toHaveCount(0);
    await expect(page.locator(".map-panel")).toHaveCount(0);
    await openMap(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await soba.locator(".entry-select").click();
    const tabs = details.getByRole("tab");
    await expect(tabs).toHaveCount(3);
    await expect(tabs.nth(0)).toHaveAccessibleName(en.googlePlaces);
    await expect(tabs.nth(1)).toHaveAccessibleName(en.grantGohan);
    await expect(tabs.nth(2)).toHaveAccessibleName(en.edit);
    await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");
    await gohanTab.click();
    await expect(panel.getByRole("button", { name: en.gohanAnotherVisit })).toBeVisible();
    await tabs.nth(2).click();
    await expect(
      page.locator(".item-editor").getByRole("link", { name: en.gohanBrowseOpen }),
    ).toHaveAttribute("href", `${site.origin}/p/soba`);
    await page.getByRole("button", { name: en.closeEditor, exact: true }).click();
    await expect(details).toHaveCount(0);
    await page.setViewportSize({ width: 1550, height: 1000 });
    expect(site.state.lists - lists).toBe(1);
    await page.getByRole("button", { name: "Map location: Cafe" }).click();
    const anotherVisit = panel.getByRole("button", { name: en.gohanAnotherVisit });
    const addToInbox = panel.getByRole("button", { name: en.gohanAddToInbox });
    await anotherVisit.click();
    await expect(addToInbox).toBeVisible();
    await panel.getByRole("button", { name: en.cancel, exact: true }).click();
    await expect(addToInbox).toHaveCount(0);
    await expect(anotherVisit).toBeVisible();
    await expect(panel.getByRole("button", { name: /Breakfast/ })).toBeVisible();
    await panel.getByRole("button", { name: en.gohanWish, exact: true }).click();
    await expect(panel.getByRole("button", { name: en.gohanUnwish })).toBeVisible();
    await expect(panel.getByRole("link", { name: en.gohanBrowseOpen })).toHaveAttribute(
      "href",
      cafe.url,
    );
    const googleRating = panel.locator("span").filter({
      has: page.getByRole("img", { name: en.googlePlaces }),
    });
    await expect(googleRating).toContainText("4.2(1,284)");
    const tabelog = panel.getByRole("link", { name: /Tabelog/ });
    await expect(tabelog).toHaveAttribute("href", cafe.tabelogUrl);
    await expect(tabelog).toContainText("3.6(97)");
    await expect(panel.getByText(cafe.reviews[0].body)).toBeVisible();
    const posts = panel.getByRole("article");
    await expect(posts).toHaveCount(cafe.reviews.length);
    const lastReview = posts.last();
    await expect(lastReview).not.toBeInViewport();
    await lastReview.scrollIntoViewIfNeeded();
    await expect(lastReview).toBeInViewport();
    await expect(gohanTab).toBeInViewport();
    await expect(details.getByRole("button", { name: en.closePlaceDetails })).toBeInViewport();
    await expect(panel.getByRole("img", { name: "Photo 1 by Ren" })).toHaveAttribute("src", photo);
    await expect(panel.getByRole("button", { name: /write a review/i })).toHaveCount(0);
    await expect(panel.locator('input[type="file"]')).toHaveCount(0);
    const tabTop = await googleTab.evaluate((tab) => tab.getBoundingClientRect().top);
    await gohanTab.press("ArrowLeft");
    await expect(googleTab).toBeFocused();
    await expect(details.locator("gmp-place-details")).toHaveCount(0);
    await googleTab.press("Enter");
    const google = details.getByRole("heading", { name: "Corner Cafe" });
    await expect(google).toBeVisible();
    await expect(panel).toBeHidden();
    expect(await googleTab.evaluate((tab) => tab.getBoundingClientRect().top)).toBe(tabTop);
    await gohanTab.click();
    await expect(lastReview).toBeInViewport();
    await expect(google).toBeHidden();
    await details.getByRole("button", { name: en.closePlaceDetails }).click();
    const lookups = (placeId: string) =>
      page.evaluate(
        (placeId) =>
          (
            globalThis as typeof globalThis & { __pacenotesPlaceLookups?: string[] }
          ).__pacenotesPlaceLookups?.filter((id) => id === placeId).length ?? 0,
        placeId,
      );

    await page.getByRole("button", { name: /^Stop \d+: Lunch$/ }).click();
    const beforeLunch = await lookups("ramen-shop");
    await gohanTab.click();
    await expect(venueName).toHaveValue("麺処 山川");
    await expect(genre).toHaveValue("ラーメン屋");
    expect(await lookups("ramen-shop")).toBe(beforeLunch + 1);
    await genre.fill("つけ麺");
    await googleTab.click();
    await gohanTab.click();
    await expect(genre).toHaveValue("つけ麺");
    await panel.getByRole("button", { name: en.cancel, exact: true }).click();
    await gohanTab.click();
    await expect(genre).toHaveValue("ラーメン屋");
    await details.getByRole("button", { name: en.closePlaceDetails }).click();

    await page.getByRole("button", { name: "Map location: Museum" }).click();
    await expect(details.getByRole("heading", { name: "City Museum" })).toBeVisible();
    await expect(googleTab).toHaveAttribute("aria-selected", "true");
    await gohanTab.click();
    await expect(details.getByRole("heading", { name: "City Museum" })).toBeHidden();
    await expect(venueName).toHaveValue("市立博物館");
    await expect(genre).toHaveValue("");
    await expect(submitListing).toBeVisible();
    const museumLookups = await lookups("museum");
    await venueName.fill("Museum Cafe");
    await googleTab.click();
    await expect(details.getByRole("heading", { name: "City Museum" })).toBeVisible();
    await gohanTab.click();
    await expect(venueName).toHaveValue("Museum Cafe");
    await panel.getByRole("button", { name: en.cancel, exact: true }).click();
    await expect(googleTab).toBeFocused();
    await expect(googleTab).toHaveAttribute("aria-selected", "true");
    await expect(venueName).toBeHidden();
    await gohanTab.click();
    await expect(venueName).toHaveValue("市立博物館");
    expect(await lookups("museum")).toBe(museumLookups);
    await visitor.goto(url);
    const sharedSoba = visitor.locator(".day-section").nth(1).locator(".itinerary-entry");
    await expect(sharedSoba).toBeVisible();
    await expect(sharedSoba.getByRole("link", { name: en.gohanBrowseOpen })).toHaveCount(0);
    await expect(visitor.locator(".map-panel")).toHaveCount(0);
    await openMap(visitor);
    const stacks = visitor.locator(".map-marker-stack");
    await expect(stacks.first()).toBeVisible();
    await expect(visitor.getByRole("button", { name: en.gohanLayerFilters })).toHaveCount(0);
    await visitor.getByRole("button", { name: en.tripSettings }).click();
    const visitorLayer = visitor.getByRole("checkbox", { name: en.gohanLayer });
    await expect(visitorLayer).not.toBeChecked();
    await expect(visitor.getByRole("button", { name: en.deleteTrip })).toHaveCount(0);
    await visitorLayer.check();
    await visitor.getByRole("button", { name: en.saveSettings }).click();
    await visitor.getByRole("button", { name: en.gohanLayerFilters }).click();
    await expect(visitor.getByText(en.gohanErrorConnect)).toBeVisible();
    await expect(visitor.locator("[data-verdict]")).toHaveCount(0);
    site.state.members = false;
    await visitor.getByRole("button", { name: en.retry }).click();
    await expect(visitor.locator('.day-section [data-verdict="must"]').first()).toBeVisible();
    await expect(sharedSoba.locator('[data-verdict="ok"]')).toBeVisible();
    const overflow = stacks.filter({ hasText: "+1" });
    const counter = overflow.getByText("+1", { exact: true });
    await expect(counter.locator('[data-verdict="ok"]')).toBeVisible();
    await expect(overflow.locator("[data-verdict]")).toHaveCount(1);
    const cafeBadge = stacks.locator('[data-verdict="must"]');
    await expect(cafeBadge).toBeVisible();
    const cafeStack = stacks.filter({ has: visitor.locator('[data-verdict="must"]') });
    await expect(cafeStack.locator(".map-marker-stack-more")).toHaveCount(0);
    const bounds = await cafeStack.boundingBox();
    const badge = await cafeBadge.boundingBox();
    if (!bounds || !badge) throw new Error("Missing restaurant stack geometry");
    expect(badge.x + badge.width).toBeGreaterThan(bounds.x + bounds.width);
    expect(badge.y).toBeLessThan(bounds.y);
    await visitor.keyboard.press("Escape");
    await visitor.getByRole("button", { name: "Map location: Cafe" }).click();
    await expect(visitor.getByRole("heading", { name: "港の喫茶店" })).toBeVisible();
    await expect(visitor.getByRole("link", { name: en.gohanBrowseOpen })).toHaveAttribute(
      "href",
      cafe.url,
    );
    await expect(visitor.getByRole("button", { name: en.gohanWish })).toHaveCount(0);
    await expect(visitor.getByText(cafe.reviews[0].body)).toBeVisible();
    await visitor.getByRole("tab", { name: en.googlePlaces }).click();
    await expect(visitor.getByRole("heading", { name: "Corner Cafe" })).toBeVisible();
    await visitor.getByRole("button", { name: en.closePlaceDetails }).click();
    await visitor.getByRole("button", { name: "Map location: Museum" }).click();
    await expect(visitor.getByRole("heading", { name: "City Museum" })).toBeVisible();
    await expect(
      visitor
        .getByRole("dialog", { name: en.placeDetails })
        .getByRole("tab", { name: en.grantGohan }),
    ).toHaveCount(0);
    await venueName.fill("Museum Cafe");
    await submitListing.click();
    await expect(panel.getByRole("heading", { name: "Museum Cafe" })).toBeVisible();
    await expect(gohanTab).toHaveAttribute("aria-selected", "true");
    await expect(submitListing).toHaveCount(0);
    await page.goto(`${origin}/auth/gohan`);
    await page.getByRole("button", { name: en.grantGohanDisconnect }).click();
    await expect(page.getByLabel(en.grantGohanToken)).toBeVisible();
    await expect(page.getByRole("button", { name: en.grantGohanDisconnect })).toHaveCount(0);
    expect(await catalog()).toEqual([]);
    expect((await call("gohan.search")).error.code).toBe(-32003);
    expect((await call("gohan.setWanted", { id: "soba", wanted: true })).error.code).toBe(-32003);
    expect((await http.get(photo, { headers })).status()).toBe(403);
    await page.goto(url);
    await openMap(page);
    await expect(filters).toBeVisible();
    await clickPlannerAction(page, en.tripSettings);
    await expect(layer).toBeChecked();
    await layer.uncheck();
    await save.click();
    await expect(filters).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Gohan: 煮干し/ })).toHaveCount(0);
    await page.getByRole("button", { name: /^Stop \d+: Lunch$/ }).click();
    await gohanTab.click();
    await expect(venueName).toHaveValue("麺処 山川");
    await expect(genre).toHaveValue("ラーメン屋");
    await expect(panel.getByRole("link", { name: en.gohanBrowseConnect })).toHaveCount(0);
  } finally {
    await visitor.close();
    await http.dispose();
    app.kill("SIGKILL");
    await exited;
    await issuer.close();
    await site.close();
    await database.delete(trips).where(eq(trips.id, trip));
  }
});
