import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { db } from "../src/db/client";
import { documents, trips } from "../src/db/schema";
import { readTripDocument } from "../src/features/collaboration/document";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { joinTripAs } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("calendar drop below a flexible item preserves item order", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Calendar drag coverage runs once");
  const dayId = "2027-04-10";
  const moved = itemForCreate("place", dayId, {
    id: "calendar-order-moved",
    title: "Moved stop",
    startTime: null,
    durationMinutes: 60,
  });
  const acadia = itemForCreate("place", dayId, {
    id: "calendar-order-acadia",
    title: "Acadia National Park",
    startTime: null,
    durationMinutes: 60,
  });
  const id = await createEmptyTrip([moved, acadia], "2027-04-11");
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/trips/${id}?view=calendar#${dayId}`);
    await joinTripAs(page, "Calendar order editor");
    const calendar = page.getByRole("region", { name: "Trip calendar" });
    const movedBlock = calendar.locator('[data-calendar-item-id="calendar-order-moved"]').first();
    const acadiaBlock = calendar.locator('[data-calendar-item-id="calendar-order-acadia"]').first();
    await expect(movedBlock.locator("time")).toContainText("Flexible");
    await expect(acadiaBlock.locator("time")).toContainText("Flexible");
    const [movedBox, acadiaBox, trackBox] = await Promise.all([
      movedBlock.boundingBox(),
      acadiaBlock.boundingBox(),
      calendar.locator(`[data-calendar-track="${dayId}"]`).boundingBox(),
    ]);
    if (!movedBox || !acadiaBox || !trackBox) {
      throw new Error("Missing flexible order drag geometry");
    }
    const x = movedBox.x + movedBox.width / 2;
    const y = movedBox.y + movedBox.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 8, y, { steps: 2 });
    await expect(calendar.locator("[data-calendar-drag-proxy]")).toBeVisible();
    await page.mouse.move(x, acadiaBox.y + acadiaBox.height + trackBox.height / 48, {
      steps: 4,
    });
    await page.mouse.up();
    await expect(movedBlock.locator("time")).not.toContainText("Flexible");
    await expect
      .poll(async () => {
        const [stored] = await db.select().from(documents).where(eq(documents.name, id));
        if (!stored) return [];
        const saved = new Y.Doc();
        Y.applyUpdate(saved, stored.data);
        const snapshot = readTripDocument(saved);
        saved.destroy();
        return snapshot.order.filter((itemId) => snapshot.items[itemId]?.dayId === dayId);
      })
      .toEqual(["calendar-order-acadia", "calendar-order-moved"]);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("calendar drag follows scrolling and rejects outside drops", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Calendar drag coverage runs once");
  const dayId = "2027-04-10";
  const flexible = itemForCreate("place", dayId, {
    id: "calendar-flexible-drag",
    title: "Flexible stop",
    startTime: null,
    durationMinutes: 600,
  });
  const id = await createEmptyTrip([flexible], "2027-04-11");
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/trips/${id}?view=calendar#${dayId}`);
    await joinTripAs(page, "Calendar drag editor");
    const calendar = page.getByRole("region", { name: "Trip calendar" });
    const block = calendar.locator('[data-calendar-item-id="calendar-flexible-drag"]').first();
    const time = block.locator("time");
    await expect(time).toHaveText("Flexible · 08:00 - 18:00");
    const scroller = calendar.locator(":scope > div").first();
    await block.scrollIntoViewIfNeeded();

    const blockBox = await block.boundingBox();
    const initialScrollerBox = await scroller.boundingBox();
    if (!blockBox || !initialScrollerBox) throw new Error("Missing flexible block geometry");
    await page.mouse.click(
      blockBox.x + blockBox.width / 2,
      Math.min(
        blockBox.y + blockBox.height * 0.8,
        initialScrollerBox.y + initialScrollerBox.height - 20,
      ),
    );
    const editor = calendar.locator(".item-editor");
    await expect(editor).toBeVisible();
    await editor.getByRole("button", { name: "Close editor" }).click();
    await expect(editor).toHaveCount(0);

    const dragBox = await block.boundingBox();
    const scrollerBox = await scroller.boundingBox();
    const trackBox = await calendar.locator(`[data-calendar-track="${dayId}"]`).boundingBox();
    if (!dragBox || !scrollerBox || !trackBox) {
      throw new Error("Missing calendar drag geometry");
    }
    const dragX = dragBox.x + dragBox.width / 2;
    const dragY = dragBox.y + dragBox.height * 0.8;
    await page.mouse.move(dragX, dragY);
    await page.mouse.down();
    await page.mouse.move(dragX + 8, dragY, { steps: 2 });
    const proxy = calendar.locator("[data-calendar-drag-proxy]");
    const dropPreview = calendar.locator("[data-calendar-drop-preview]").first();
    await expect(proxy).toBeVisible();
    await expect(dropPreview).toBeVisible();
    const initialProxyBox = await proxy.boundingBox();
    const initialPreviewBox = await dropPreview.boundingBox();
    if (!initialProxyBox || !initialPreviewBox) {
      throw new Error("Missing initial calendar preview geometry");
    }
    const initialDifference = initialProxyBox.y - initialPreviewBox.y;
    await scroller.evaluate((element, distance) => {
      element.scrollTop += distance;
    }, trackBox.height / 24);
    await expect
      .poll(async () => {
        const proxyBox = await proxy.boundingBox();
        const previewBox = await dropPreview.boundingBox();
        if (!proxyBox || !previewBox) throw new Error("Missing calendar preview geometry");
        return Math.abs(proxyBox.y - previewBox.y - initialDifference);
      })
      .toBeLessThan(2);

    await page.mouse.move(
      scrollerBox.x + scrollerBox.width + 20,
      scrollerBox.y + scrollerBox.height / 2,
    );
    await page.mouse.up();
    await expect(proxy).toBeHidden();
    await expect(time).toHaveText("Flexible · 08:00 - 18:00");

    await block.scrollIntoViewIfNeeded();
    const restoredBox = await block.boundingBox();
    if (!restoredBox) throw new Error("Missing restored block geometry");
    await page.mouse.click(
      restoredBox.x + restoredBox.width / 2,
      restoredBox.y + restoredBox.height * 0.8,
    );
    await expect(editor).toBeVisible();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("duration-only changes keep a flexible item untimed", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Calendar resize coverage runs once");
  const dayId = "2027-04-10";
  const target = itemForCreate("place", dayId, {
    id: "duration-only-target",
    title: "Duration only target",
    startTime: null,
    durationMinutes: 60,
  });
  const id = await createEmptyTrip([target], dayId);
  const savedTiming = async () => {
    const [stored] = await db.select().from(documents).where(eq(documents.name, id));
    if (!stored) return null;
    const document = new Y.Doc();
    Y.applyUpdate(document, stored.data);
    const item = readTripDocument(document).items[target.id];
    document.destroy();
    return item ? { startTime: item.startTime, durationMinutes: item.durationMinutes } : null;
  };
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/trips/${id}?view=calendar#${dayId}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Duration-only editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    const calendar = page.getByRole("region", { name: "Trip calendar" });
    const block = calendar.locator('[data-calendar-item-id="duration-only-target"]').first();
    await expect(block.locator("time")).toContainText("Flexible");

    await block.getByRole("button", { name: "Duration only target", exact: true }).click();
    const editor = calendar.locator(".item-editor");
    await editor.getByLabel("Duration in minutes").fill("75");
    await expect.poll(savedTiming, { timeout: 5_000 }).toEqual({
      startTime: null,
      durationMinutes: 75,
    });
    await expect(block.locator("time")).toContainText("Flexible");
    await editor.getByRole("button", { name: "Close editor" }).click();

    await block.click({ button: "right" });
    const actions = page.getByRole("menu", {
      name: "Calendar actions for Duration only target",
    });
    await actions.getByRole("menuitem", { name: "15 minutes longer" }).click();
    await expect.poll(savedTiming, { timeout: 5_000 }).toEqual({
      startTime: null,
      durationMinutes: 90,
    });
    await expect(block.locator("time")).toContainText("Flexible");

    const track = calendar.locator(`[data-calendar-track="${dayId}"]`);
    const endHandle = block.getByRole("button", {
      name: "Change end of Duration only target",
    });
    const [endHandleBox, trackBox] = await Promise.all([
      endHandle.boundingBox(),
      track.boundingBox(),
    ]);
    if (!endHandleBox || !trackBox) throw new Error("Missing end resize geometry");
    const snapDistance = trackBox.height / 96;
    await page.mouse.move(
      endHandleBox.x + endHandleBox.width / 2,
      endHandleBox.y + endHandleBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      endHandleBox.x + endHandleBox.width / 2,
      endHandleBox.y + endHandleBox.height / 2 + snapDistance,
      { steps: 4 },
    );
    await expect(calendar.locator("[data-calendar-drop-preview] time")).toContainText(
      "08:00 - 09:45 (1 hr 45 min)",
    );
    await page.mouse.up();
    await expect.poll(savedTiming, { timeout: 5_000 }).toEqual({
      startTime: null,
      durationMinutes: 105,
    });
    await expect(block.locator("time")).toContainText("Flexible");

    const startHandle = block.getByRole("button", {
      name: "Change start of Duration only target",
    });
    const startHandleBox = await startHandle.boundingBox();
    if (!startHandleBox) throw new Error("Missing start resize geometry");
    await page.mouse.move(
      startHandleBox.x + startHandleBox.width / 2,
      startHandleBox.y + startHandleBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      startHandleBox.x + startHandleBox.width / 2,
      startHandleBox.y + startHandleBox.height / 2 + snapDistance,
      { steps: 4 },
    );
    await expect(calendar.locator("[data-calendar-drop-preview] time")).toContainText(
      "08:15 - 09:45 (1 hr 30 min)",
    );
    await page.mouse.up();
    await expect.poll(savedTiming, { timeout: 5_000 }).toEqual({
      startTime: "08:15",
      durationMinutes: 90,
    });
    await expect(block.locator("time")).not.toContainText("Flexible");
  } finally {
    if (!page.isClosed()) await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("keyboard users can add a stay or select a time on an empty calendar day", async ({
  page,
}) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}?view=calendar`);
    await joinTripAs(page, "Keyboard editor");
    const lodging = page.getByRole("button", { name: /^Add lodging for / }).first();
    const timed = page.getByRole("button", { name: /^Add calendar item for / }).first();
    await lodging.focus();
    await lodging.press("Shift+F10");
    const menu = page.getByRole("menu", { name: "Add calendar item" });
    await expect(menu.getByRole("menuitem", { name: "Add lodging" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await timed.focus();
    await timed.press("ArrowDown");
    await expect(timed).toHaveAccessibleName(/06:15$/);
    await timed.press("Enter");
    await menu.getByRole("menuitem", { name: "Add reservation" }).press("Enter");
    await expect(page.locator(".place-search").getByLabel("Start time")).toHaveValue("06:15");
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("changing calendar duration keeps item order", async ({ page }) => {
  const dayId = "2027-04-10";
  const target = itemForCreate("place", dayId, {
    id: "duration-target",
    title: "Duration target",
    startTime: "09:00",
    durationMinutes: 60,
  });
  const peer = itemForCreate("place", dayId, {
    id: "duration-peer",
    title: "Same-time peer",
    startTime: "09:00",
    durationMinutes: 60,
  });
  const id = await createEmptyTrip([target, peer], dayId);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Duration editor");
    const itineraryEntries = page.locator(`[data-day-id="${dayId}"] .entry-select`);
    await expect(itineraryEntries).toHaveText(["Duration target", "Same-time peer"]);
    const entry = page.locator(".itinerary-entry").filter({
      has: page.getByRole("button", { name: "Duration target", exact: true }),
    });
    const time = entry.locator("time");
    await itineraryEntries.first().hover();
    await expect(time).toHaveText("09:00");
    await expect(time).toHaveCSS("opacity", "1");
    await itineraryEntries.first().focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(itineraryEntries.first()).toBeFocused();
    await expect(time).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(entry).toHaveClass(/is-selected/);
    await expect(time).toHaveCSS("opacity", "1");
    const editor = page.getByRole("complementary", { name: "Duration target" });
    await expect(editor).toBeVisible();
    const close = page.getByRole("button", { name: "Close editor", exact: true });
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS("outline-style", "solid");
    await close.click();
    await page.getByRole("button", { name: "Calendar", exact: true }).click();
    const targetBlock = page.locator('[data-calendar-item-id="duration-target"]').first();
    await expect(targetBlock).toBeVisible();
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await targetBlock.click({ button: "right" });
    const actions = page.getByRole("menu", {
      name: "Calendar actions for Duration target",
    });
    await actions.getByRole("menuitem", { name: "15 minutes longer" }).click();
    await expect(targetBlock).toContainText("09:00 - 10:15");

    await page.getByRole("button", { name: "Itinerary", exact: true }).click();
    await expect(itineraryEntries).toHaveText(["Duration target", "Same-time peer"]);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});
