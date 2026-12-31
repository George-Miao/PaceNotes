import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { expect, type Locator, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { itemForCreate } from "../src/features/trip/model";
import { test as base } from "./support/fixtures";
import { listenLocal } from "./support/identity-provider";
import { serveTiles } from "./support/map-tiles";
import { joinTripAs, openMap } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

const browserKey = "test-browser";
const privateKey = "test-server-only";

const test = base.extend<{ googleKeys: Record<string, string> }>({
  googleKeys: { GOOGLE_MAPS_API_KEY: browserKey },
  baseURL: async ({ baseURL, googleKeys }, use) => {
    if (Object.entries(googleKeys).every(([name, key]) => (process.env[name] ?? "") === key)) {
      return use(baseURL);
    }
    const probe = createServer();
    const origin = await listenLocal(probe);
    await probe[Symbol.asyncDispose]();
    const app = spawn(process.execPath, [".output/server/index.mjs"], {
      env: {
        ...process.env,
        HOST: "127.0.0.1",
        PORT: new URL(origin).port,
        ...googleKeys,
      },
      stdio: "ignore",
    });
    try {
      await expect
        .poll(async () => (await fetch(`${origin}/health/ready`).catch(() => null))?.status)
        .toBe(200);
      await use(origin);
    } finally {
      if (app.exitCode === null && app.signalCode === null) {
        const closed = once(app, "exit");
        app.kill("SIGKILL");
        await closed;
      }
    }
  },
});

function mapTrip() {
  return createEmptyTrip([
    itemForCreate("place", "2027-04-10", {
      title: "Garden walk",
      place: { placeId: "no-detail-start" },
    }),
    itemForCreate("place", "2027-04-11", {
      title: "River walk",
      details: "Meet at the bridge",
      place: { placeId: "no-detail-end" },
    }),
  ]);
}

async function saveMap(page: Page, id: string) {
  const provider = await serveTiles(page, browserKey);
  await page.goto(`/trips/${id}`);
  await joinTripAs(page, "Map reader");
  await openMap(page);
  await expect(page.getByRole("button", { name: "Stop 1: River walk" })).toBeVisible();
  await page.getByRole("button", { name: "Offline map" }).click();
  const dialog = page.getByRole("dialog", { name: "Offline map" });
  const download = dialog.getByRole("button", { name: "Download map" });
  await expect(download).toBeEnabled();
  expect(provider.sessions).toBe(0);
  await download.click();
  await expect(dialog.getByRole("status")).toHaveText("Map saved on this device.");
  return { provider, dialog };
}

function pinX(pin: Locator) {
  return pin.evaluate((button) => button.getBoundingClientRect().x);
}

async function exerciseMap(page: Page) {
  const map = page.getByRole("application", { name: "Trip map" });
  const garden = map.getByRole("button", { name: "Stop 1: Garden walk" });
  const river = map.getByRole("button", { name: "Stop 1: River walk" });
  await expect(page.getByText("Example cartography")).toBeVisible();
  await expect(map.locator("img").first()).toHaveJSProperty("naturalWidth", 256);
  await expect(river).toBeVisible();
  await expect(garden).toBeVisible();
  const box = await map.boundingBox();
  const sheet = await page.locator(".planner-panel").boundingBox();
  if (!box || !sheet) throw new Error("Missing map or itinerary");
  if (sheet.y > box.y) expect(box.y + box.height).toBeLessThanOrEqual(sheet.y);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const initial = await pinX(garden);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 32, y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => pinX(garden)).toBeCloseTo(initial + 32, 0);
  const fit = map.getByRole("button", { name: "Show all stops" });
  await fit.press("ArrowLeft");
  await expect.poll(() => pinX(garden)).toBeCloseTo(initial + 112, 0);
  await fit.press("Home");
  await expect.poll(() => pinX(garden)).toBeCloseTo(initial, 0);
  await page.getByRole("button", { name: "Zoom out" }).click();
  await expect.poll(() => pinX(garden)).toBeGreaterThan(initial + 10);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => pinX(garden)).toBeCloseTo(initial, 0);
  await garden.click();
  await expect(garden).toHaveAttribute("aria-current", "true");
  await expect(map.locator("img[data-zoom='16']").first()).toHaveJSProperty("naturalWidth", 256);
  await expect(river).toHaveCount(0);
  await fit.click();
  await expect(river).toBeVisible();
  await page.getByRole("button", { name: "River walk", exact: true }).click();
  await expect(river).toHaveAttribute("aria-current", "true");
  await expect(garden).toHaveCount(0);
}

test.describe("separate Google credentials", () => {
  test.use({
    googleKeys: { GOOGLE_MAPS_API_KEY: browserKey, GOOGLE_MAPS_SERVER_API_KEY: privateKey },
  });
  test("the root loader publishes only the browser key", async ({ request }) => {
    const response = await request.get("/");
    const html = await response.text();
    expect(response.status()).toBe(200);
    expect(html).toContain(browserKey);
    expect(html).not.toContain(privateKey);
  });
});

test.describe("server credential reused as the browser key", () => {
  test.use({
    googleKeys: { GOOGLE_MAPS_API_KEY: ` ${privateKey} `, GOOGLE_MAPS_SERVER_API_KEY: privateKey },
  });
  test("the root loader rejects the collision without disclosing the key", async ({ request }) => {
    const response = await request.get("/");
    expect(await response.text()).not.toContain(privateKey);
    expect(response.status()).toBe(500);
  });
});

test("a saved map stays interactive on a cold offline launch after a failed update", async ({
  page,
  context,
}) => {
  const id = await mapTrip();
  try {
    const { provider, dialog } = await saveMap(page, id);
    provider.denied = true;
    await dialog.getByRole("button", { name: "Update map" }).click();
    await expect(dialog.getByText(/Google denied/)).toBeVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.goto("about:blank");
    const reader = await context.newPage();
    const external = new Set<string>();
    reader.on("request", (request) => {
      const { protocol, hostname } = new URL(request.url());
      if (protocol === "https:" && hostname.endsWith("googleapis.com")) external.add(hostname);
    });
    await reader.emulateMedia({ reducedMotion: "reduce" });
    await context.setOffline(true);
    await reader.goto(`/trips/${id}`);
    await expect(reader.locator(".planner-body")).toHaveClass(/view-list/);
    await expect(reader.locator(".map-panel")).toHaveCount(0);
    await openMap(reader);
    await exerciseMap(reader);
    await expect(reader.getByRole("button", { name: "Offline map" })).toHaveCount(0);
    await expect(reader.getByRole("textbox", { name: "Trip title" })).toHaveCount(0);
    expect([...external]).toEqual([]);
  } finally {
    await context.setOffline(false);
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("an open planner switches to offline tiles on disconnect and allows removal after reconnect", async ({
  page,
}) => {
  const id = await mapTrip();
  const resume = Promise.withResolvers<void>();
  const disconnect = Promise.withResolvers<() => Promise<void>>();
  let paused = false;
  await page.routeWebSocket("**/sync", async (socket) => {
    if (paused) await resume.promise;
    const server = socket.connectToServer();
    disconnect.resolve(async () => {
      paused = true;
      await socket.close();
      await server.close();
    });
  });
  try {
    const { dialog } = await saveMap(page, id);
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await (await disconnect.promise)();
    await expect(page.getByText("Example cartography")).toBeVisible();
    await expect(page.getByRole("button", { name: "Offline map" })).toHaveCount(0);
    await page.getByRole("button", { name: "Stop 1: River walk" }).click();
    await expect(page.locator(".map-panel img[data-zoom='16']").first()).toBeVisible();
    await page.getByRole("button", { name: "Stop 1: River walk" }).click();
    resume.resolve();
    const open = page.getByRole("button", { name: "Offline map" });
    await open.click();
    await dialog.getByRole("button", { name: "Remove map" }).click();
    await expect(dialog.getByRole("button", { name: "Download map" })).toBeEnabled();
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await open.click();
    await expect(dialog.getByRole("button", { name: "Download map" })).toBeEnabled();
    await expect(dialog.getByRole("button", { name: "Remove map" })).toHaveCount(0);
  } finally {
    resume.resolve();
    await page.goto("about:blank");
    await db.delete(trips).where(eq(trips.id, id));
  }
});
