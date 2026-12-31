import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { test } from "./support/fixtures";
import { joinTripAs, openMap } from "./support/planner";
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

  const dayMenu = page.getByRole("button", { name: /^Day actions for / }).first();
  const dayMenuLabel = await dayMenu.getAttribute("aria-label");
  if (!dayMenuLabel) throw new Error("Day menu label is missing");
  await dayMenu.hover();
  await expect(tooltip).toHaveText(dayMenuLabel);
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

test("navbar keeps each view mode available", async ({ page }) => {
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
    await expect(map).toHaveAttribute("aria-pressed", "false");
    await expect(mapPanel).toHaveCount(0);
    await page.locator(".content-tabs").getByRole("button", { name: "Itinerary" }).click();
    await expect(mapPanel).toHaveCount(0);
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
        const actions = bounds(".planner-header-actions");
        const identity = bounds(".presence-stack button");
        const status = bounds('[role="status"] svg');
        const share = bounds(".planner-share-button");
        const selected = bounds('.planner-view-tools [aria-pressed="true"]');
        return {
          shareOnFirstRow: share.top - actions.top <= 8,
          tabsAreCompact: selected.height <= size * 2.5,
          controlsDoNotOverlap: bounds(".date-tabs").right <= actions.left,
          statusBesideIdentity: status.left >= actions.left && status.right <= identity.left,
        };
      }, fontSize);
      expect(layout).toEqual({
        shareOnFirstRow: true,
        tabsAreCompact: true,
        controlsDoNotOverlap: true,
        statusBesideIdentity: true,
      });
    }
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("narrow planner controls keep titles and actions readable", async ({ page }) => {
  const id = await createEmptyTrip([], "2027-04-18");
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
      const share = page.getByRole("button", { name: "Share", exact: true });
      const offset = await share.evaluate((button) => {
        const box = button.getBoundingClientRect();
        const icon = button.querySelector("svg")?.getBoundingClientRect();
        if (!icon) throw new Error("Missing share icon");
        return Math.abs(icon.left + icon.width / 2 - box.left - box.width / 2);
      });
      expect(offset).toBeLessThan(1);
      const tools = page.locator(".planner-view-tools");
      const dates = page.locator(".date-tabs");
      const navigation = await tools.boundingBox();
      const strip = await dates.boundingBox();
      if (!navigation || !strip) throw new Error("Missing mobile navigation");
      expect(navigation.x + navigation.width).toBeLessThanOrEqual(strip.x);
      const center = navigation.y + navigation.height / 2;
      expect(Math.abs(center - strip.y - strip.height / 2)).toBeLessThan(1);
      expect(strip.x + strip.width).toBeLessThanOrEqual(width);
      const alignment = await page.locator(".planner-header").evaluate((header) => {
        const center = (el: Element | null) => {
          if (!el) throw new Error("Missing header control");
          const box = el.getBoundingClientRect();
          return box.left + box.width / 2;
        };
        const brand = center(header.querySelector(".brand-mark"));
        return {
          left: brand - center(header.querySelector(".content-tabs button")),
          right:
            header.clientWidth - center(header.querySelector(".planner-share-button svg")) - brand,
        };
      });
      expect(Math.abs(alignment.left)).toBeLessThan(1);
      expect(Math.abs(alignment.right)).toBeLessThan(1);
      await expect(tools.getByRole("button")).toHaveCount(4);
      await expect(tools.locator("button svg")).toHaveCount(4);
      await expect(tools.locator("button")).toHaveText(["", "", "", ""], { useInnerText: true });
      const divider = await tools.locator(".planner-view-separator").boundingBox();
      const views = await tools.locator(".content-tabs").boundingBox();
      const map = await tools.locator(".view-tabs").boundingBox();
      if (!divider || !views || !map) throw new Error("Missing map toggle or divider");
      expect(divider.x).toBeGreaterThanOrEqual(views.x + views.width);
      expect(divider.x + divider.width).toBeLessThanOrEqual(map.x);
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
            sharesRow: title.getBoundingClientRect().bottom > actions.getBoundingClientRect().top,
            actionsInside: [...actions.children].every((action) => {
              const rect = action.getBoundingClientRect();
              return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
            }),
          };
        });
      expect(dayLayout.titleHeight).toBeLessThanOrEqual(44);
      expect(dayLayout.sharesRow).toBe(true);
      expect(dayLayout.actionsInside).toBe(true);
    }

    const dates = page.locator(".date-tabs");
    const inbox = dates.locator(".places-tab");
    await inbox.scrollIntoViewIfNeeded();
    await expect(inbox).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".planner-view-tools")).toBeInViewport({ ratio: 1 });
    const more = page.getByRole("button", { name: "More actions" });
    await expect(more).toBeVisible();
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(more).toBeFocused();
    await more.click();
    await expect(page.getByRole("menuitem", { name: "Tripmates", exact: true })).toHaveCount(0);
    for (const name of ["Undo", "Redo", "Trip settings"]) {
      await expect(page.getByRole("menuitem", { name, exact: true })).toBeVisible();
    }
    await page.getByRole("menuitem", { name: "Trip settings" }).click();
    const settings = page.getByRole("dialog", { name: "Trip settings" });
    await expect(settings).toBeVisible();
    await expect(settings.getByRole("button", { name: "Delete trip" })).toBeVisible();
    await settings.getByRole("button", { name: "Close dialog" }).click();
    await expect(settings).toBeHidden();
    await expect(more).toHaveAttribute("aria-expanded", "false");
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("Tab follows the visible planner rows in both directions", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Keyboard traveler");
    const header = page.locator(".planner-header");
    const title = header.getByRole("textbox", { name: "Trip title" });
    const button = (name: string) => header.getByRole("button", { name, exact: true });
    const dates = header.locator("[data-day-tab]");
    const navigation = [
      button("Itinerary"),
      button("Calendar"),
      button("Expenses"),
      button("Map"),
      dates.nth(0),
      dates.nth(1),
      dates.nth(2),
      button("Places to visit"),
    ];
    for (const width of [1440, 390, 960]) {
      await page.setViewportSize({ width, height: 720 });
      const identity = button("Tripmates: Keyboard traveler");
      const actions =
        width > 1152
          ? [identity, button("Alternatives"), button("Trip settings"), button("Share")]
          : [identity, button("More actions"), button("Share")];
      await expect(button("More actions")).toBeVisible({ visible: width <= 1152 });
      await expect(header.getByRole("button").first()).toHaveAccessibleName(
        width > 768 ? "Itinerary" : "Tripmates: Keyboard traveler",
      );
      const order = width > 768 ? [...navigation, ...actions] : [...actions, ...navigation];
      await title.focus();
      for (const control of order) {
        await page.keyboard.press("Tab");
        await expect(control).toBeFocused();
      }
      for (const control of [title, ...order.slice(0, -1)].reverse()) {
        await page.keyboard.press("Shift+Tab");
        await expect(control).toBeFocused();
      }
    }
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("the date strip accumulates wheel ticks and leaves zoom and horizontal gestures alone", async ({
  page,
}) => {
  const id = await createEmptyTrip([], "2027-05-09");
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Wheel navigator");
    const dates = page.locator(".date-tabs");
    const offset = () => dates.evaluate((rail) => rail.scrollLeft);
    await dates.evaluate((rail) => {
      for (let tick = 0; tick < 3; tick++) {
        rail.dispatchEvent(
          new WheelEvent("wheel", { deltaY: 60, bubbles: true, cancelable: true }),
        );
      }
    });
    await expect.poll(offset).toBeCloseTo(180, 0);

    await page.emulateMedia({ reducedMotion: "reduce" });
    const result = await dates.evaluate((rail) => {
      const wheel = (options: WheelEventInit) =>
        rail.dispatchEvent(
          new WheelEvent("wheel", { deltaY: -60, bubbles: true, cancelable: true, ...options }),
        );
      const native = [wheel({ ctrlKey: true }), wheel({ shiftKey: true }), wheel({ deltaX: 40 })];
      wheel({});
      return { native, left: rail.scrollLeft };
    });
    expect(result.native).toEqual([true, true, true]);
    expect(result.left).toBeCloseTo(120, 0);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("a long trip scrolls dates between fixed controls and indicates hidden dates", async ({
  page,
}) => {
  const id = await createEmptyTrip([], "2027-05-09");
  try {
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Date navigator");
    const header = page.locator(".planner-header");
    const earlier = header.getByRole("button", { name: "Show earlier dates" });
    const later = header.getByRole("button", { name: "Show later dates" });
    const dates = header.locator(".date-tabs");
    const first = dates.locator("[data-day-tab]").first();
    const inbox = dates.locator(".places-tab");
    const views = header.locator(".planner-view-tools");
    await expect(later).toBeVisible();
    await expect(earlier).toBeHidden();
    const controls = await views.boundingBox();
    const checkEdge = async (edge: "left" | "right") => {
      const strip = await header.locator(".date-strip").boundingBox();
      const rail = await dates.boundingBox();
      if (!strip || !rail) throw new Error("Missing date controls");
      const inset =
        edge === "left" ? rail.x - strip.x : strip.x + strip.width - rail.x - rail.width;
      expect(Math.abs(inset)).toBeLessThan(1);
      await expect(edge === "left" ? first : inbox).toBeInViewport({ ratio: 1 });
    };
    const checkSpacing = async () => {
      const layout = await header.evaluate((bar) => {
        const dates = bar.querySelector(".date-tabs")?.getBoundingClientRect();
        if (!dates) throw new Error("Missing date strip");
        const buttons = [...bar.querySelectorAll(".date-scroll")];
        const [left, right] = buttons.map((arrow) => arrow.getBoundingClientRect());
        if (!left || !right) throw new Error("Missing scroll controls");
        const map = bar.querySelector(".view-tabs")?.getBoundingClientRect();
        const views = bar.querySelector(".content-tabs")?.getBoundingClientRect();
        if (!map || !views) throw new Error("Missing view controls");
        const spacing = (selector: string) => {
          const steps: number[] = [];
          let previous: number | undefined;
          for (const button of bar.querySelectorAll(selector)) {
            const box = button.getBoundingClientRect();
            const center = box.left + box.width / 2;
            if (previous !== undefined) steps.push(center - previous);
            previous = center;
          }
          return steps;
        };
        const steps = [...spacing(".content-tabs button"), ...spacing(".date-tabs button")];
        const slot = Math.min(...steps);
        return {
          leftInset: left.left - dates.left,
          rightInset: dates.right - right.right,
          opaque: buttons.every(
            (button) =>
              getComputedStyle(button).backgroundColor === getComputedStyle(bar).backgroundColor,
          ),
          compact:
            Math.min(left.width, right.width) >= 24 && Math.max(left.width, right.width) < slot,
          variation: Math.max(...steps) - slot,
          leftGap: map.left - views.right,
          rightGap: left.left - map.right,
        };
      });
      expect(Math.abs(layout.leftInset)).toBeLessThan(1);
      expect(Math.abs(layout.rightInset)).toBeLessThan(1);
      expect(layout.opaque).toBe(true);
      expect(layout.compact).toBe(true);
      expect(layout.variation).toBeLessThan(1);
      expect(layout.leftGap).toBeGreaterThan(0);
      expect(Math.abs(layout.leftGap - layout.rightGap)).toBeLessThan(1);
    };
    const gaps = await header.evaluate((bar) => {
      const bounds = (selector: string) => {
        const el = bar.querySelector(selector);
        if (!el) throw new Error(`Missing ${selector}`);
        return el.getBoundingClientRect();
      };
      const middle = bounds(".planner-tabs");
      return [
        middle.left - bounds(".planner-header-title").right,
        bounds(".planner-header-actions").left - middle.right,
      ];
    });
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(48);
    await dates.hover();
    await page.mouse.wheel(0, 240);
    await expect(first).not.toBeInViewport();
    await page.mouse.wheel(0, -1000);
    await expect(earlier).toBeHidden();
    await expect(first).toBeInViewport({ ratio: 1 });
    await page.keyboard.down("Shift");
    await page.mouse.wheel(0, 240);
    await page.keyboard.up("Shift");
    await expect(earlier).toBeVisible();
    await expect(later).toBeVisible();
    const offset = await dates.evaluate((rail) => rail.scrollLeft);
    await dates.evaluate((rail) => rail.scrollBy({ left: 7 }));
    await checkSpacing();
    expect(await dates.evaluate((rail) => rail.scrollLeft)).toBeCloseTo(offset + 7, 0);
    await expect(first).not.toBeInViewport();
    await expect(first).toHaveAttribute("aria-current", "date");
    await earlier.press("Enter");
    await expect(first).toBeInViewport({ ratio: 1 });
    await expect(earlier).toBeHidden();
    await expect(first).toBeFocused();
    await dates.hover();
    await page.mouse.wheel(3000, 0);
    await expect(inbox).toBeInViewport({ ratio: 1 });
    await expect(later).toBeHidden();
    await expect(earlier).toBeVisible();
    // Set an exact CSS pixel offset independent of the emulated device's wheel scale.
    await dates.evaluate((rail) => rail.scrollBy({ left: -7 }));
    await expect(later).toBeVisible();
    const remaining = await dates.evaluate(
      (rail) => rail.scrollWidth - rail.clientWidth - rail.scrollLeft,
    );
    expect(remaining).toBeCloseTo(7, 0);
    await page.mouse.wheel(100, 0);
    await expect(later).toBeHidden();
    await earlier.press("Enter");
    await expect(later).toBeVisible();
    await later.press("Enter");
    await expect(later).toBeHidden();
    await expect(inbox).toBeFocused();
    await expect(inbox).toBeInViewport({ ratio: 1 });
    await expect(first).toHaveAttribute("aria-current", "date");
    expect(await views.boundingBox()).toEqual(controls);
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await first.focus();
      await expect(earlier).toBeHidden();
      await checkEdge("left");
      await later.click();
      await expect(earlier).toBeVisible();
      await expect(later).toBeVisible();
      await checkSpacing();
      await inbox.focus();
      await expect(later).toBeHidden();
      await checkEdge("right");
    }
    await page.setViewportSize({ width: 2560, height: 800 });
    await expect(earlier).toBeHidden();
    await expect(later).toBeHidden();
    await checkEdge("left");
    await checkEdge("right");
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("planner keeps view icons beside dates when right actions collapse", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Header editor");
    const header = page.locator(".planner-header");
    const more = header.getByRole("button", { name: "More actions" });
    for (const width of [1280, 1153, 1100, 900, 800, 490, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(more).toBeVisible({ visible: width <= 1152 });
      const layout = await header.evaluate((element) => {
        const box = (selector: string) => {
          const control = element.querySelector(selector);
          if (!control) throw new Error(`Missing header control: ${selector}`);
          return control.getBoundingClientRect();
        };
        const views = box(".planner-view-tools");
        const dates = box(".date-strip");
        const title = box(".planner-header-title");
        const actions = box(".planner-header-actions");
        const share = box(".planner-share-button");
        const header = element.getBoundingClientRect();
        return {
          sameButtonWidth: share.width === box(".planner-header-actions .icon-button").width,
          centered: Math.abs(views.left + dates.right - header.left - header.right) < 2,
          aligned: Math.abs(views.top + views.bottom - dates.top - dates.bottom) < 2,
          viewsBeforeDates: views.right <= dates.left,
          actionsFit: title.right <= actions.left && actions.right <= header.right,
          betweenControls: views.left >= title.right && dates.right <= actions.left,
          belowControls: views.top >= Math.max(actions.bottom, title.bottom),
        };
      });
      expect(layout).toEqual({
        sameButtonWidth: true,
        centered: true,
        aligned: true,
        viewsBeforeDates: true,
        actionsFit: true,
        betweenControls: width > 768,
        belowControls: width <= 768,
      });
      for (const name of ["Itinerary", "Calendar", "Expenses", "Map"]) {
        const button = header.getByRole("button", { name, exact: true });
        await expect(button.locator("svg")).toBeVisible();
        await expect(button).toHaveText("");
      }
      if (width <= 1152) {
        await more.click();
        await expect(page.getByRole("menuitem", { name: "Trip settings" })).toBeVisible();
        await page.keyboard.press("Escape");
      }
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
    await openMap(page);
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
    await openMap(page);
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
