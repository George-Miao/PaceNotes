import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { db, sql } from "../src/db/client";
import { documents, trips } from "../src/db/schema";
import { encodeTripDocument, readTripDocument } from "../src/features/collaboration/document";
import { createInitialSnapshot, itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { addDayItem, openMap } from "./support/planner";
import { createEmptyTrip, destination } from "./support/trips";

test("landing page is installable, accessible, and fits the viewport", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Build the day/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Where does the trip go?" })).toBeVisible();

  const manifest = await page.request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBe(true);
  const metadata = await manifest.json();
  expect(metadata.display).toBe("standalone");
  const installAssets = [...metadata.icons, ...metadata.screenshots].filter(
    (image) => image.type === "image/png",
  );
  const sizes = await page.evaluate(async (assets) => {
    return Promise.all(
      assets.map(async ({ src }) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return `${image.naturalWidth}x${image.naturalHeight}`;
      }),
    );
  }, installAssets);
  expect(sizes).toEqual(installAssets.map(({ sizes }) => sizes));
  expect(metadata.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192", purpose: "any" }),
      expect.objectContaining({ sizes: "512x512", purpose: "any" }),
      expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
    ]),
  );
  const browser = await page.context().newCDPSession(page);
  const { installabilityErrors } = await browser.send("Page.getInstallabilityErrors");
  expect(installabilityErrors).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test("saved language applies to legal pages and missing links before and after hydration", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("pacenotes-ui-language", "zh-CN"));
  await page.goto("/terms");
  await expect(page.getByRole("heading", { name: "分享链接" })).toBeVisible();
  await expect(page.getByRole("link", { name: "返回首页" })).toBeVisible();
  const response = await page.goto("/license");
  expect(await response?.text()).toContain('<html lang="zh-CN"');
  await expect(page.locator("article a")).toHaveText("阅读 AGPL-3.0 许可证全文");
  await page.goto("/missing-page");
  await expect(page.getByText("页面不存在")).toBeVisible();
  await page.goto("/trips/missing-itinerary-0000");
  await expect(page.getByText("找不到行程")).toBeVisible();
});

test("landing removes deleted trips from recent trips", async ({ page }) => {
  const validId = await createEmptyTrip();
  const deletedId = "deleted-recent-trip-1234";
  try {
    await page.addInitScript(
      ({ validId, deletedId }) => {
        localStorage.setItem(
          "pacenotes-recent-trips",
          JSON.stringify([
            {
              id: deletedId,
              title: "Deleted trip",
              href: `${location.origin}/trips/${deletedId}`,
              openedAt: "2027-04-12T00:00:00.000Z",
            },
            {
              id: validId,
              title: "Valid trip",
              href: `${location.origin}/trips/${validId}`,
              openedAt: "2027-04-11T00:00:00.000Z",
            },
          ]),
        );
      },
      { validId, deletedId },
    );
    await page.goto("/");

    await expect(page.getByRole("link", { name: /Valid trip/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Deleted trip/ })).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() =>
          JSON.parse(localStorage.getItem("pacenotes-recent-trips") ?? "[]").map(
            (trip: { href: string }) => ({
              ...trip,
              href: new URL(trip.href, location.origin).pathname,
            }),
          ),
        ),
      )
      .toEqual([
        {
          id: validId,
          title: "Valid trip",
          href: `/trips/${validId}`,
          openedAt: "2027-04-11T00:00:00.000Z",
        },
      ]);
  } finally {
    await db.delete(trips).where(eq(trips.id, validId));
  }
});

test("mobile landing omits the route preview and fills the viewport", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Mobile layout coverage runs once");
  await page.goto("/");
  await expect(
    page.getByRole("img", { name: "Sample route with three planned stops" }),
  ).toHaveCount(0);
  const heroBox = await page.locator(".hero").boundingBox();
  if (!heroBox) throw new Error("Missing mobile hero geometry");
  expect(heroBox.x).toBeCloseTo(0, 0);
  expect(heroBox.width).toBeCloseTo(page.viewportSize()?.width ?? 0, 0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
});

test("new trips use a transient title and keep the map between days", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "The desktop project covers trip creation");
  await page.goto("/");
  await expect(page.getByLabel("Trip title", { exact: true })).toHaveCount(0);
  await page.locator("gmp-place-autocomplete").evaluate((element) => {
    element.dispatchEvent(
      Object.assign(new Event("gmp-select"), {
        placePrediction: {
          toPlace: () => ({
            id: "new-trip-destination",
            displayName: "Test destination",
            location: { lat: () => 35.6762, lng: () => 139.6503 },
            fetchFields: async () => {},
          }),
        },
      }),
    );
  });
  await page.getByRole("button", { name: "Create trip", exact: true }).click();
  await expect(page).toHaveURL(/\/trips\//);
  const createdId = new URL(page.url()).pathname.slice("/trips/".length);
  try {
    const join = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await join.getByRole("textbox", { name: "New tripmate" }).fill("Creating editor");
    await join.getByRole("button", { name: "Create tripmate" }).click();
    const title = page.getByLabel("Trip title", { exact: true });
    await expect(title).toHaveValue("Trip to Test destination");
    await title.focus();
    await title.press("Tab");
    await title.focus();
    await title.fill("Discard this title");
    await title.press("Escape");
    await expect(title).toHaveValue("Trip to Test destination");
    await title.focus();
    await title.fill("Paris with friends");
    await title.press("Enter");
    await expect(title).toHaveValue("Paris with friends");
    await title.focus();
    await title.fill("");
    await title.press("Enter");
    await expect(title).toHaveValue("Trip to Test destination");
    await expect(page).toHaveTitle("Trip to Test destination - PaceNotes");
    const [storedTrip] = await db.select().from(trips).where(eq(trips.id, createdId));
    const [storedDocument] = await db.select().from(documents).where(eq(documents.name, createdId));
    expect(JSON.stringify(storedTrip)).not.toContain("Test destination");
    expect(storedDocument?.data.toString()).not.toContain("Test destination");
    expect(await page.evaluate(() => localStorage.getItem("pacenotes-recent-trips"))).not.toContain(
      "Test destination",
    );

    await openMap(page);
    const canvas = page.locator(".map-canvas > div");
    await expect(canvas).toHaveCount(1);
    const map = await canvas.elementHandle();
    await page.locator(".date-tabs [data-day-tab]").nth(1).click();
    await expect(page.locator(".date-tabs [data-day-tab]").nth(1)).toHaveAttribute(
      "aria-current",
      "date",
    );
    await addDayItem(page, "note", 1);
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await page
      .locator(".entry-select")
      .filter({ hasText: /^New note$/ })
      .click();
    await expect(page.locator(".item-editor")).toBeVisible();
    await page.locator(".date-tabs [data-day-tab]").nth(0).click();
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await page.locator(".date-tabs [data-day-tab]").nth(1).click();
    await expect(page.locator(".item-editor")).toHaveCount(0);
    expect(await map?.evaluate((element) => element.isConnected)).toBe(true);
    await expect
      .poll(async () => {
        const [stored] = await db.select().from(documents).where(eq(documents.name, createdId));
        if (!stored) return null;
        const saved = new Y.Doc();
        Y.applyUpdate(saved, stored.data);
        const snapshot = readTripDocument(saved);
        saved.destroy();
        return {
          title: snapshot.title,
          hasNote: Object.values(snapshot.items).some((item) => item.type === "note"),
        };
      })
      .toEqual({ title: "", hasNote: true });

    await page.goto("/");
    const recent = page.locator(".recent-list a strong");
    await recent.scrollIntoViewIfNeeded();
    await expect(recent).toHaveText("Trip to Test destination");
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, createdId));
  }
});

test("link previews use the saved itinerary and refresh changed images once per UTC day", async ({
  browser,
}, info) => {
  test.skip(info.project.name !== "chromium", "Server HTML and PNG do not depend on viewport size");
  const id = await createEmptyTrip();
  const page = await browser.newPage({ javaScriptEnabled: false });
  const day = "2027-01-03";
  const snapshot = createInitialSnapshot(id, {
    title: "秋田 & 青森",
    startDate: day,
    endDate: "2027-01-04",
    destination,
    timeZone: "Asia/Tokyo",
  });
  const item = itemForCreate("place", day, {
    id: "stop",
    place: { placeId: "hidden-provider-id" },
    title: "Kakunodate",
    details: "Not for the card",
  });
  snapshot.items[item.id] = item;
  snapshot.order = [item.id];
  const save = async () => {
    await sql`UPDATE documents SET data = ${Buffer.from(encodeTripDocument(snapshot))}, updated_at = now() WHERE name = ${id}`;
  };
  const imageUrl = async () => {
    const response = await page.goto(`/trips/${id}?source=test`);
    const html = await response?.text();
    expect(html).not.toContain("Not for the card");
    expect(html).not.toContain("hidden-provider-id");
    const url = await page.locator('meta[property="og:image"]').getAttribute("content");
    if (!url) throw new Error("No trip preview");
    expect(new URL(url).origin).toBe(new URL(page.url()).origin);
    expect(url).not.toContain(id);
    await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute("content", url);
    return url;
  };
  try {
    await save();
    const first = await imageUrl();
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      "content",
      snapshot.title,
    );
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      "content",
      page.url().split("?")[0] ?? "",
    );
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      /2027.*Kakunodate/,
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      "content",
      "summary_large_image",
    );
    const response = await page.request.get(first);
    expect(response.headers()["content-type"]).toBe("image/png");
    expect(response.headers()["cache-control"]).toContain("no-store");
    const png = await response.body();
    expect(png.length).toBeLessThan(1_000_000);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    item.title = "Aomori";
    await save();
    expect(await imageUrl()).toBe(first);
    expect((await (await page.request.get(first)).body()).equals(png)).toBe(true);
    await sql`UPDATE trip_images SET generated_at = now() - interval '1 day' WHERE trip_id = ${id}`;
    const next = await imageUrl();
    expect(next).not.toBe(first);
    const changed = await page.request.get(next);
    expect(changed.status()).toBe(200);
    expect((await changed.body()).equals(png)).toBe(false);
    item.details = "Other note";
    await save();
    await sql`UPDATE trip_images SET generated_at = now() - interval '1 day' WHERE trip_id = ${id}`;
    expect(await imageUrl()).toBe(next);
    expect((await page.request.head(next)).status()).toBe(200);
    const [cached] =
      await sql`SELECT generated_at < date_trunc('day', now(), 'UTC') AS reused FROM trip_images WHERE trip_id = ${id}`;
    expect(cached?.reused).toBe(true);
    await db.delete(trips).where(eq(trips.id, id));
    expect((await page.request.get(next)).status()).toBe(404);
  } finally {
    await page.close();
    await db.delete(trips).where(eq(trips.id, id));
  }
});
