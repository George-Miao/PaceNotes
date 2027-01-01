import { expect, type Locator } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { db } from "../src/db/client";
import { documents, trips } from "../src/db/schema";
import { readTripDocument } from "../src/features/collaboration/document";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { addDayItem, clickPlannerAction, joinTripAs, openMap } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("holding a stop opens its menu without dragging or shifting a long itinerary", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Uses the touchscreen");
  const stops = Array.from({ length: 90 }, (_, index) =>
    itemForCreate("place", `2027-04-1${Math.floor(index / 10)}`, {
      title: `Stop ${index}`,
      place: { placeId: `stop-${index}` },
      details: "Meet outside the station",
    }),
  );
  const id = await createEmptyTrip(stops, "2027-04-23");
  try {
    await page.goto(`/trips/${id}#2027-04-17`);
    await joinTripAs(page, "Traveller");
    // Chrome can suppress native scroll anchoring during a drag.
    await page.addStyleTag({ content: ".planner-scroll { overflow-anchor: none }" });
    const day = page.locator("#day-2027-04-17");
    const rows = day.locator(".itinerary-entry");
    const entry = rows.nth(4);
    await expect(entry.locator(".entry-select")).toHaveText("Stop 74");
    await page.locator(".date-tabs [data-day-tab]").nth(7).focus();
    await entry.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
    const center = (row: Locator) =>
      row.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      });
    const top = () => day.evaluate((node) => node.getBoundingClientRect().top);
    const before = await top();
    const session = await page.context().newCDPSession(page);
    const press = async (row: Locator) =>
      session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [await center(row)],
      });
    const release = () =>
      session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    // Near the bottom the menu opens above the finger. The focused date tab
    // blurs, but releasing must not tap the underlying entry.
    await press(rows.nth(8));
    const menu = page.getByRole("menu", { name: "Calendar actions for Stop 78" });
    await expect(menu).toBeVisible();
    await expect(page.locator(".is-dragging, .item-editor")).toHaveCount(0);
    await release();
    await expect(menu.getByRole("menuitem", { name: "Move Stop 78 up" })).toBeEnabled();
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    expect(await top()).toBeCloseTo(before, 0);

    // Moving after a short press still reorders. Mounting and removing distant
    // drop targets must not move the day under the finger in either direction.
    const next = await center(rows.nth(5));
    await press(entry);
    await page.waitForTimeout(180);
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [next] });
    await expect(entry).toHaveClass(/is-dragging/);
    expect(await top()).toBeCloseTo(before, 0);
    await release();
    await expect(rows.nth(5).locator(".entry-select")).toHaveText("Stop 74");
    await expect(page.locator(".is-dragging, .item-editor")).toHaveCount(0);
    expect(await top()).toBeCloseTo(before, 0);
    await entry.tap();
    await expect(page.getByRole("button", { name: "Close editor" })).toBeVisible();
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("pointer drops rejoin the reordered list without a pause", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Mouse drag coverage runs on desktop");
  const id = await createEmptyTrip([
    itemForCreate("note", "2027-04-10", { title: "First stop" }),
    itemForCreate("note", "2027-04-10", { title: "Second stop" }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Drag editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    const entries = page.locator(".day-section").first().locator(".itinerary-entry");
    await expect(entries).toHaveCount(2);

    const handleBox = await entries.nth(0).boundingBox();
    const targetBox = await entries.nth(1).boundingBox();
    if (!handleBox || !targetBox) throw new Error("Missing drag geometry");
    const list = page.locator(".day-section").first().locator(".itinerary-list");
    const nextBoxBefore = await entries.nth(1).boundingBox();
    if (!nextBoxBefore) throw new Error("Missing next entry geometry");
    await page.mouse.move(handleBox.x + 8, handleBox.y + 8);
    await page.mouse.down();
    await page.mouse.move(handleBox.x + 9, handleBox.y + 8);
    await expect(page.locator(".itinerary-entry.is-dragging")).toHaveCount(0);
    await page.mouse.move(handleBox.x + 10, handleBox.y + 8);
    await expect(page.locator(".itinerary-entry.is-dragging")).toHaveCount(1);
    await expect(list.locator(".itinerary-entry")).toHaveCount(2);
    await expect(list).toHaveAttribute("data-drop-preview", "");
    const originalPreviewTop = await list.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return box.top + Number.parseFloat(getComputedStyle(element, "::after").top);
    });
    expect(originalPreviewTop).toBeCloseTo(handleBox.y, 0);
    await page.mouse.move(handleBox.x + handleBox.width + 400, handleBox.y + 150, { steps: 8 });
    await expect(list).toHaveAttribute("data-drop-preview", "");
    const sourceOverlap = await list.evaluate((element) => {
      const other = element.querySelector<HTMLElement>(".itinerary-entry:not(.is-dragging)");
      if (!other) throw new Error("Missing entry beside the source target");
      const listBox = element.getBoundingClientRect();
      const style = getComputedStyle(element, "::after");
      const top = listBox.top + Number.parseFloat(style.top);
      const bottom = top + Number.parseFloat(style.height);
      const box = other.getBoundingClientRect();
      return Math.max(0, Math.min(bottom, box.bottom) - Math.max(top, box.top));
    });
    expect(sourceOverlap).toBeLessThanOrEqual(1);
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height - 2, {
      steps: 8,
    });
    await expect(list).toHaveAttribute("data-drop-preview", "");
    const previewHeight = await list.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element, "::after").height),
    );
    expect(previewHeight).toBeCloseTo(handleBox.height, 0);
    await page.mouse.move(handleBox.x + 8, handleBox.y + 8, { steps: 8 });
    await expect(list).toHaveAttribute("data-origin-preview", "");
    const nextBoxAtReturn = await entries.nth(1).boundingBox();
    if (!nextBoxAtReturn) throw new Error("Missing next entry on return");
    expect(nextBoxAtReturn.y).toBeLessThanOrEqual(nextBoxBefore.y + 1);
    await expect
      .poll(async () => (await entries.nth(1).boundingBox())?.y)
      .toBeCloseTo(nextBoxBefore.y, 0);
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height - 2, {
      steps: 8,
    });
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector(".itinerary-entry.is-dragging")) {
          performance.mark("drag-drop-complete");
          observer.disconnect();
        }
      });
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ["class"],
        childList: true,
        subtree: true,
      });
      document.addEventListener("mouseup", () => performance.mark("drag-mouseup"), {
        capture: true,
        once: true,
      });
    });
    await page.mouse.up();
    await expect(page.locator(".itinerary-entry.is-dragging")).toHaveCount(0, { timeout: 200 });
    await expect(list).not.toHaveAttribute("data-drop-preview", "");
    const dropDuration = await page.evaluate(
      () => performance.measure("drag-drop", "drag-mouseup", "drag-drop-complete").duration,
    );
    expect(dropDuration).toBeLessThan(200);
    await expect(entries.nth(1).locator(".entry-select")).toHaveText("First stop");
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("upward drag shows only the target marker", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Mouse drag coverage runs on desktop");
  const id = await createEmptyTrip([
    itemForCreate("note", "2027-04-10", { title: "First stop" }),
    itemForCreate("note", "2027-04-10", { title: "Second stop" }),
    itemForCreate("note", "2027-04-10", { title: "Third stop" }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Upward drag");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    const list = page.locator(".day-section").first().locator(".itinerary-list");
    const entries = list.locator(".itinerary-entry");
    await expect(entries).toHaveCount(3);
    const first = await entries.nth(0).boundingBox();
    const second = await entries.nth(1).boundingBox();
    if (!first || !second) throw new Error("Missing upward drag entries");
    await page.mouse.move(second.x + 8, second.y + 8);
    await page.mouse.down();
    await page.mouse.move(second.x + 8, second.y + 16);
    await page.mouse.move(first.x + first.width / 2, first.y + 2, { steps: 8 });
    await expect(list).toHaveAttribute("data-drop-preview", "");
    await expect(list.locator(".itinerary-entry")).toHaveCount(3);
    const previewTop = await list.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return box.top + Number.parseFloat(getComputedStyle(element, "::after").top);
    });
    expect(previewTop).toBeCloseTo(first.y, 0);
    await page.mouse.up();
    await expect(list.locator(".entry-select")).toHaveText([
      "Second stop",
      "First stop",
      "Third stop",
    ]);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("entries can be dragged to another day", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Mouse drag coverage runs on desktop");
  const id = await createEmptyTrip([
    itemForCreate("note", "2027-04-11", { title: "Destination note" }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Day editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    await addDayItem(page, "note");
    const days = page.locator(".day-section");
    await page.waitForTimeout(600);
    const source = days.nth(0);
    const destination = days.nth(1);
    const handleBox = await source.locator(".itinerary-entry").boundingBox();
    const destinationBox = await destination.locator(".itinerary-list").boundingBox();
    if (!handleBox || !destinationBox) throw new Error("Missing cross-day drag geometry");

    await page.mouse.move(handleBox.x + 8, handleBox.y + 8);
    await page.mouse.down();
    await page.mouse.move(handleBox.x + 8, handleBox.y + 16);
    await expect(page.locator(".itinerary-entry.is-dragging")).toHaveCount(1);
    const targetList = destination.locator(".itinerary-list");
    await page.mouse.move(destinationBox.x + destinationBox.width / 2, destinationBox.y + 8, {
      steps: 8,
    });
    await expect(targetList).toHaveAttribute("data-drop-preview", "");
    const targetTop = await targetList.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return box.top + Number.parseFloat(getComputedStyle(element, "::after").top);
    });
    expect(targetTop).toBeCloseTo(destinationBox.y, 0);
    await expect(source.locator(".itinerary-entry")).toHaveCount(1);
    await page.mouse.up();
    await expect(source.locator(".itinerary-entry")).toHaveCount(0);
    await expect(source.locator(".day-empty")).toBeVisible();
    await expect(destination.locator(".entry-select")).toHaveCount(2);
    await clickPlannerAction(page, "Undo");
    await expect(source.locator(".entry-select")).toHaveText("New note");
    await expect(destination.locator(".entry-select")).toHaveCount(1);
    await clickPlannerAction(page, "Redo");
    await expect(destination.locator(".entry-select")).toHaveCount(2);
    await page.reload();
    await expect(days.nth(1).locator(".entry-select")).toHaveCount(2);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("itinerary drag remains active while the list scrolls", async ({ page }) => {
  const dates = Array.from(
    { length: 8 },
    (_, offset) => `2027-04-${String(10 + offset).padStart(2, "0")}`,
  );
  const items = dates.flatMap((date, dayIndex) =>
    Array.from({ length: 4 }, (_, itemIndex) =>
      itemForCreate("note", date, {
        id: `scroll-drag-${dayIndex}-${itemIndex}`,
        title: `Day ${dayIndex + 1} item ${itemIndex + 1}`,
      }),
    ),
  );
  const id = await createEmptyTrip(items, dates.at(-1));
  try {
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Scroll drag editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    const scroll = page.locator(".planner-scroll");
    const days = page.locator(".day-section");
    const sourceDay = days.nth(1);
    await sourceDay.scrollIntoViewIfNeeded();
    await expect(sourceDay).toHaveAttribute("data-rendered", "true");
    const sourceEntries = sourceDay.locator(".itinerary-entry");
    await expect(sourceEntries).toHaveCount(4);
    const sourceBox = await sourceEntries.first().boundingBox();
    if (!sourceBox) throw new Error("Missing scroll drag geometry");

    await page.mouse.move(sourceBox.x + 8, sourceBox.y + 8);
    await page.mouse.down();
    await page.mouse.move(sourceBox.x + 8, sourceBox.y + 16);
    await expect(page.locator(".itinerary-entry.is-dragging")).toHaveCount(1);
    const scrollBefore = await scroll.evaluate((element) => element.scrollTop);
    await scroll.evaluate((element) => {
      element.scrollTop += 1000;
    });
    await expect
      .poll(() => scroll.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(scrollBefore);
    await expect(sourceDay).toHaveAttribute("data-rendered", "true");
    await expect(sourceEntries).toHaveCount(4);
    await expect(page.locator(".itinerary-entry.is-dragging")).toHaveCount(1);

    await page.mouse.up();
    await expect(page.locator(".itinerary-entry.is-dragging")).toHaveCount(0);
    await expect
      .poll(() =>
        page
          .locator(".day-heading b")
          .allTextContents()
          .then((counts) => counts.reduce((total, count) => total + Number(count), 0)),
      )
      .toBe(items.length);
    await expect
      .poll(() => page.locator('.day-section[data-rendered="true"] .itinerary-entry').count())
      .toBeGreaterThan(0);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("Places to visit can jump into view and drag an item into a day", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Mouse drag coverage runs on desktop");
  const id = await createEmptyTrip([
    itemForCreate("place", "2027-04-12", {
      id: "inbox-walk-anchor",
      title: "Existing stop",
      place: { placeId: "cafe-anchor" },
    }),
    itemForCreate("place", null, {
      id: "inbox-walk-candidate",
      title: "Visit later",
      place: { placeId: "cafe" },
      travelMode: "DRIVING",
    }),
  ]);
  const readCandidateTravelMode = async () => {
    const [stored] = await db.select().from(documents).where(eq(documents.name, id));
    if (!stored) return null;
    const saved = new Y.Doc();
    Y.applyUpdate(saved, stored.data);
    const travelMode = readTripDocument(saved).items["inbox-walk-candidate"]?.travelMode ?? null;
    saved.destroy();
    return travelMode;
  };
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Inbox editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    await openMap(page);
    const panel = page.locator(".planner-panel");
    const inbox = page.locator(".inbox-section");
    const inboxTab = page.getByRole("button", { name: "Places to visit", exact: true });
    const candidatePin = page.locator('.map-number-marker[aria-label*="Visit later"]');
    const dayPin = page.locator('.map-number-marker[aria-label*="Existing stop"]');
    const pinColor = (pin: Locator) =>
      pin.evaluate((node) => getComputedStyle(node, "::before").backgroundColor);
    await expect.poll(() => pinColor(candidatePin)).toMatch(/^rgb\((\d+), \1, \1\)$/);
    const dayColor = await pinColor(dayPin);
    expect(await pinColor(candidatePin)).not.toBe(dayColor);
    await inboxTab.click();
    await expect(inbox).toBeInViewport();
    await expect(inboxTab).toHaveAttribute("aria-current", "true");

    await panel.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    const source = inbox.locator(".itinerary-entry");
    const destination = page.locator(".day-section").last();
    const handleBox = await source.boundingBox();
    const destinationBox = await destination.locator(".itinerary-list").boundingBox();
    if (!handleBox || !destinationBox) throw new Error("Missing inbox drag geometry");

    // Lift horizontally so the dragged row's top clears the existing stop's midpoint.
    const liftY = handleBox.y + handleBox.height / 8;
    await page.mouse.move(handleBox.x + 8, liftY);
    await page.mouse.down();
    await page.mouse.move(handleBox.x + 16, liftY);
    await expect(page.locator(".itinerary-entry.is-dragging")).toHaveCount(1);
    await page.mouse.move(
      destinationBox.x + destinationBox.width / 2,
      destinationBox.y + destinationBox.height * 0.875,
      { steps: 8 },
    );
    await page.mouse.up();

    await expect(source).toHaveCount(0);
    await expect(destination.locator(".entry-select")).toHaveText(["Existing stop", "Visit later"]);
    await expect.poll(() => pinColor(candidatePin)).toBe(dayColor);
    await expect.poll(readCandidateTravelMode).toBe("WALKING");
    await page.reload();
    await expect(page.locator(".day-section").last().locator(".entry-select")).toHaveCount(2);
    await destination.getByRole("combobox").click();
    await page.getByRole("option", { name: "Car", exact: true }).click();
    await expect.poll(readCandidateTravelMode).toBe("DRIVING");
    await page.reload();
    await expect.poll(readCandidateTravelMode).toBe("DRIVING");
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});
