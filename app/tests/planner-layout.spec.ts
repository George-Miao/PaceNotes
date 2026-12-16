import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { test } from "./support/fixtures";
import { joinTripAs } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("icon buttons show their accessible labels on hover", async ({ page, tripId }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Touch screens do not have hover");
  await page.goto(`/trips/${tripId}`);
  const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
  await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Tooltip tester");
  await tripmate.getByRole("button", { name: "Create tripmate" }).click();
  await expect(tripmate).toHaveCount(0);
  const tooltip = page.getByRole("tooltip");
  await page.getByRole("button", { name: "Trip settings" }).hover();
  await expect(tooltip).toHaveText("Trip settings");
  await expect(tooltip).toHaveCSS("opacity", "1");

  const deleteDay = page.locator('.day-heading .icon-button[aria-label^="Delete day "]').first();
  const deleteDayLabel = await deleteDay.getAttribute("aria-label");
  if (!deleteDayLabel) throw new Error("Delete day label is missing");
  await deleteDay.hover();
  await expect(tooltip).toHaveText(deleteDayLabel);
  await expect(tooltip).toHaveCSS("opacity", "1");

  await page.mouse.move(0, 0);
  await page.getByRole("button", { name: "Place 001", exact: true }).first().press("Enter");
  const closeEditor = page.getByRole("button", { name: "Close editor" });
  await expect(tooltip).toHaveText("Close editor");
  await expect(tooltip).toHaveCSS("opacity", "1");
  await expect(closeEditor).toBeFocused();
  await page.locator(".planner-scroll").evaluate((panel) => {
    panel.scrollTop = panel.scrollHeight;
  });
  await expect(closeEditor).not.toBeInViewport();
  await expect(closeEditor).toBeFocused();
  await expect(tooltip).toHaveCount(0);
  await closeEditor.hover();
  await expect(tooltip).toHaveText("Close editor");
  await expect(tooltip).toHaveCSS("opacity", "1");
  await closeEditor.click();
  await expect(closeEditor).toHaveCount(0);
  await expect(tooltip).toHaveCount(0);

  await page.mouse.move(0, 0);
  await expect(tooltip).toHaveCount(0);
});

test("navbar centers view controls and keeps each view mode available", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("View editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    const controls = page.getByRole("group", { name: "Planner view" });
    const map = controls.getByRole("button", { name: "Map", exact: true });
    const itinerary = page.getByRole("region", { name: "Itinerary", exact: true });
    const mapPanel = page.locator(".map-panel");
    await expect(controls.getByRole("button")).toHaveCount(1);
    await expect
      .poll(() =>
        page.locator(".planner-header").evaluate((header) => {
          const group = header.querySelector(".planner-view-tools");
          if (!group) return Number.POSITIVE_INFINITY;
          const headerBox = header.getBoundingClientRect();
          const groupBox = group.getBoundingClientRect();
          return Math.abs((groupBox.left + groupBox.right - headerBox.left - headerBox.right) / 2);
        }),
      )
      .toBeLessThan(1);
    await expect(map).toHaveAttribute("aria-pressed", "true");
    await map.click();
    await expect(mapPanel).toBeHidden();
    await expect(itinerary).toBeVisible();
    await expect(page.getByRole("button", { name: "Hide itinerary", exact: true })).toBeHidden();
    await expect(itinerary).toHaveCSS("border-top-width", "0px");
    await expect(map).toHaveAttribute("aria-pressed", "false");

    const expenses = page.getByRole("button", { name: "Expenses", exact: true });
    await expenses.click();
    await expect(page.getByRole("heading", { name: "Expenses", exact: true })).toBeVisible();
    await expect(mapPanel).toBeHidden();
    await expect(map).toHaveAttribute("aria-pressed", "false");

    await map.focus();
    await map.press("Enter");
    await expect(mapPanel).toBeVisible();
    await expect(itinerary).toBeVisible();
    await expect(map).toHaveAttribute("aria-pressed", "true");
    await expect(map).toBeEnabled();

    const hideItinerary = page.getByRole("button", { name: "Hide itinerary", exact: true });
    await expect(hideItinerary).toHaveAttribute("aria-expanded", "true");
    await hideItinerary.click();
    await expect(itinerary).toBeHidden();
    await expect(map).toHaveAttribute("aria-pressed", "true");
    await expect(map).toBeDisabled();
    const calendar = page.locator(".planner-header .content-tabs").getByRole("button", {
      name: "Calendar",
      exact: true,
    });
    await calendar.click();
    await expect(calendar).toHaveAttribute("aria-pressed", "true");
    await expect(itinerary).toBeVisible();
    await expect(mapPanel).toBeVisible();
  } finally {
    try {
      await page.goto("/");
    } finally {
      await db.delete(trips).where(eq(trips.id, id));
    }
  }
});

test("planner header keeps controls compact with larger text", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop header layout");
  const id = await createEmptyTrip();
  try {
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Header editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    for (const fontSize of [20, 24]) {
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}px`;
      }, fontSize);
      const layout = await page.locator(".planner-header").evaluate((header, size) => {
        const bounds = (selector: string) => {
          const element = header.querySelector(selector);
          if (!element) throw new Error(`Missing header control: ${selector}`);
          return element.getBoundingClientRect();
        };
        const tools = bounds(".planner-view-tools");
        const actions = bounds(".planner-header-actions");
        const status = bounds(".sync-state");
        const dot = bounds(".sync-state i");
        const share = bounds(".planner-header-actions .secondary-button");
        const selected = bounds('.planner-view-tools [aria-pressed="true"]');
        return {
          shareOnFirstRow: share.top - actions.top <= 8,
          tabsAreCompact: selected.height <= size * 2.4,
          controlsDoNotOverlap: tools.right <= status.left,
          statusDotCentered: Math.abs(dot.top + dot.bottom - status.top - status.bottom) <= 2,
        };
      }, fontSize);
      expect(layout).toEqual({
        shareOnFirstRow: true,
        tabsAreCompact: true,
        controlsDoNotOverlap: true,
        statusDotCentered: true,
      });
    }
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("narrow planner controls keep titles and actions readable", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Mobile editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);

    for (const width of [490, 390, 320]) {
      await page.setViewportSize({ width, height: 720 });
      const layout = await page.locator(".planner-header").evaluate((header) => {
        const title = header.querySelector(".planner-header-title");
        const actions = header.querySelector(".planner-header-actions");
        if (!title || !actions) throw new Error("Missing header controls");
        return {
          height: header.getBoundingClientRect().height,
          rowDifference: Math.abs(
            title.getBoundingClientRect().top - actions.getBoundingClientRect().top,
          ),
        };
      });
      expect(layout.height).toBeLessThanOrEqual(100);
      expect(layout.rowDifference).toBeLessThanOrEqual(12);
      const navigation = await page.locator(".planner-header").evaluate((header) => {
        const group = header.querySelector(".planner-view-tools");
        const buttons = [...(group?.querySelectorAll("button") ?? [])];
        if (!group || buttons.length !== 4) throw new Error("Missing planner view tabs");
        const headerBox = header.getBoundingClientRect();
        const groupBox = group.getBoundingClientRect();
        const padding = getComputedStyle(header);
        const left = headerBox.left + Number.parseFloat(padding.paddingLeft);
        const right = headerBox.right - Number.parseFloat(padding.paddingRight);
        const first = buttons[0]?.getBoundingClientRect();
        const last = buttons.at(-1)?.getBoundingClientRect();
        return {
          fillsRow:
            Math.abs(groupBox.left - left) <= 1 &&
            Math.abs(groupBox.right - right) <= 1 &&
            first !== undefined &&
            last !== undefined &&
            Math.abs(first.left - left) <= 1 &&
            Math.abs(last.right - right) <= 1,
          labelsVisible: buttons.every(
            (button) =>
              Number.parseFloat(getComputedStyle(button).fontSize) > 0 &&
              button.textContent?.trim() !== "" &&
              button.scrollWidth <= button.clientWidth + 1,
          ),
        };
      });
      expect(navigation).toEqual({ fillsRow: true, labelsVisible: true });
      const dayLayout = await page
        .locator(".day-heading")
        .first()
        .evaluate((heading) => {
          const title = heading.querySelector("h2");
          const actions = heading.querySelector(".day-actions");
          if (!title || !actions) throw new Error("Missing day controls");
          const bounds = heading.getBoundingClientRect();
          return {
            titleHeight: title.getBoundingClientRect().height,
            actionsInside: [...actions.children].every((action) => {
              const rect = action.getBoundingClientRect();
              return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
            }),
          };
        });
      expect(dayLayout.titleHeight).toBeLessThanOrEqual(44);
      expect(dayLayout.actionsInside).toBe(true);
    }

    const more = page.getByRole("button", { name: "More actions" });
    await expect(more).toBeVisible();
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(more).toBeFocused();
    await more.click();
    for (const name of ["Undo", "Redo", "Tripmates", "Trip settings", "Delete trip"]) {
      await expect(page.getByRole("menuitem", { name, exact: true })).toBeVisible();
    }
    await page.getByRole("menuitem", { name: "Trip settings" }).click();
    const settings = page.getByRole("dialog", { name: "Trip settings" });
    await expect(settings).toBeVisible();
    await settings.getByRole("button", { name: "Close dialog" }).click();
    await expect(settings).toBeHidden();
    await expect(more).toHaveAttribute("aria-expanded", "false");
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("planner keeps tabs in the header when right actions collapse", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Header editor");
    const header = page.locator(".planner-header");
    const more = header.getByRole("button", { name: "More actions" });
    for (const width of [1280, 1100, 900, 800]) {
      await page.setViewportSize({ width, height: 800 });
      const layout = await header.evaluate((element) => {
        const title = element.querySelector(".planner-header-title")?.getBoundingClientRect();
        const tabs = element.querySelector(".planner-view-tools")?.getBoundingClientRect();
        const actions = element.querySelector(".planner-header-actions")?.getBoundingClientRect();
        if (!title || !tabs || !actions) throw new Error("Missing planner header controls");
        const bounds = element.getBoundingClientRect();
        return {
          titleRight: title.right,
          titleCenter: title.top + title.height / 2,
          tabsLeft: tabs.left,
          tabsRight: tabs.right,
          tabsCenter: tabs.top + tabs.height / 2,
          tabsMidpoint: (tabs.left + tabs.right) / 2,
          actionsLeft: actions.left,
          actionsRight: actions.right,
          actionsCenter: actions.top + actions.height / 2,
          headerMidpoint: (bounds.left + bounds.right) / 2,
          headerRight: bounds.right,
        };
      });
      expect(Math.abs(layout.titleCenter - layout.tabsCenter)).toBeLessThan(3);
      expect(Math.abs(layout.tabsCenter - layout.actionsCenter)).toBeLessThan(3);
      expect(Math.abs(layout.tabsMidpoint - layout.headerMidpoint)).toBeLessThan(1);
      expect(layout.titleRight).toBeLessThanOrEqual(layout.tabsLeft + 1);
      expect(layout.tabsRight).toBeLessThanOrEqual(layout.actionsLeft + 1);
      expect(layout.actionsRight).toBeLessThanOrEqual(layout.headerRight + 1);
      if (width <= 1152) {
        await expect(more).toBeVisible();
        await more.click();
        await expect(page.getByRole("menuitem", { name: "Trip settings" })).toBeVisible();
        await page.keyboard.press("Escape");
      } else {
        await expect(more).toBeHidden();
      }
    }
    for (const width of [490, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(more).toBeVisible();
      const layout = await header.evaluate((element) => {
        const tabs = element.querySelector(".planner-view-tools")?.getBoundingClientRect();
        const title = element.querySelector(".planner-header-title")?.getBoundingClientRect();
        if (!tabs || !title) throw new Error("Missing planner tabs");
        return {
          tabsTop: tabs.top,
          titleBottom: title.bottom,
          tabsBottom: tabs.bottom,
          headerBottom: element.getBoundingClientRect().bottom,
        };
      });
      expect(layout.tabsTop).toBeGreaterThanOrEqual(layout.titleBottom);
      expect(layout.tabsBottom).toBeLessThanOrEqual(layout.headerBottom + 1);
      for (const name of ["Itinerary", "Calendar", "Expenses", "Map"])
        await expect(header.getByRole("button", { name, exact: true })).toBeVisible();
    }
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("drawer button resizes without closing and restores the sidebar width", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "The drawer button is a desktop control");
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Drawer editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    const itinerary = page.getByRole("region", { name: "Itinerary", exact: true });
    const drawer = page.getByRole("button", { name: "Hide itinerary", exact: true });
    await expect(drawer).toBeVisible();
    const width = () => itinerary.evaluate((element) => element.getBoundingClientRect().width);
    const initialWidth = await width();
    const bounds = await drawer.boundingBox();
    if (!bounds) throw new Error("The drawer button is not visible");
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 120, y, { steps: 8 });
    await page.mouse.up();
    await expect(itinerary).toBeVisible();
    await expect.poll(width).toBeGreaterThan(initialWidth + 100);
    const resizedWidth = await width();

    await drawer.focus();
    await drawer.press("ArrowLeft");
    await expect.poll(width).toBeLessThan(resizedWidth - 10);
    await drawer.press("ArrowRight");
    await expect.poll(width).toBeCloseTo(resizedWidth, 0);
    await drawer.click();
    await expect(itinerary).toBeHidden();
    const show = page.getByRole("button", { name: "Show itinerary", exact: true });
    await expect(show).toHaveAttribute("aria-expanded", "false");
    const controls = page.getByRole("group", { name: "Planner view" });
    await expect(controls.getByRole("button")).toHaveCount(1);
    await expect(controls.getByRole("button", { name: "Map", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await show.click();
    await expect(itinerary).toBeVisible();
    await expect.poll(width).toBeCloseTo(resizedWidth, 0);
    await drawer.press("Enter");
    await expect(itinerary).toBeHidden();
    await show.press("Space");
    await expect(itinerary).toBeVisible();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("mobile itinerary sheet follows pointer drag", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "The mobile project covers sheet resizing");
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Mobile sheet editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    const panel = page.getByRole("region", { name: "Itinerary", exact: true });
    const handle = page.locator(".mobile-sheet-handle");
    await expect(handle).toBeVisible();
    const initialHeight = await panel.evaluate((element) => element.getBoundingClientRect().height);
    const bounds = await handle.boundingBox();
    if (!bounds) throw new Error("The mobile sheet handle is not visible");
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: y - 120 }],
    });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect
      .poll(() => panel.evaluate((element) => element.getBoundingClientRect().height))
      .toBeGreaterThan(initialHeight + 80);
    await handle.focus();
    await handle.press("Enter");
    await expect(panel).toBeHidden();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});
