import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { db } from "../src/db/client";
import { documents, trips } from "../src/db/schema";
import { readTripDocument } from "../src/features/collaboration/document";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { mockGoogle } from "./support/google";
import { joinTripAs, openMap } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("entry hover enlarges pins and brings a hidden stop to the front of its stack", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop pointer and marker clustering");
  const day = "2027-04-10";
  const items = Array.from({ length: 6 }, (_, index) =>
    itemForCreate("place", day, {
      id: `visit-${index}`,
      title: `Visit ${index + 1}`,
      place: { placeId: index === 0 ? "museum" : `nearby-${index}` },
      startTime: `${10 + index}:00`,
    }),
  );
  const id = await createEmptyTrip(items, day, "JPY");
  const page = await browser.newPage();
  try {
    await mockGoogle(page, true);
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Visitor");
    await openMap(page);
    const single = page.getByRole("button", { name: "Stop 1: Visit 1" });
    const stack = page.locator(".map-marker-stack-pin");
    await expect(single).toBeVisible();
    await expect(stack).toHaveCount(4);
    const original = await stack.allTextContents();
    const hidden = items.findIndex((_, i) => i > 0 && !original.includes(String(i + 1)));
    expect(hidden).toBeGreaterThan(0);
    const number = String(hidden + 1);
    const entry = page.locator(".entry-select").filter({ hasText: `Visit ${number}` });
    const pinWidth = () => stack.last().evaluate((el) => el.getBoundingClientRect().width);
    const normalPin = await pinWidth();
    const width = async () => single.evaluate((el) => el.getBoundingClientRect().width);
    const normal = await width();
    await page.locator(".entry-select").filter({ hasText: "Visit 1" }).hover();
    await expect.poll(width).toBeGreaterThan(normal);
    await entry.hover();
    await expect.poll(width).toBe(normal);
    await expect(stack.last()).toHaveText(number);
    await expect.poll(pinWidth).toBeGreaterThan(normalPin);
    await page.getByRole("button", { name: "Calendar", exact: true }).click();
    await expect(stack).toHaveText(original);
    await page.locator(`[data-calendar-item-id="visit-${hidden}"]`).hover();
    await expect(stack.last()).toHaveText(number);
    await page.getByRole("button", { name: "Itinerary", exact: true }).click();
    await entry.click();
    const amount = page.locator(".item-editor").getByRole("textbox", { name: "Amount" });
    await amount.fill("1200");
    await amount.press("Enter");
    await expect(page.getByRole("button", { name: "Clear cost" })).toBeVisible();
    await page.getByRole("button", { name: "Expenses", exact: true }).click();
    await page
      .getByRole("listitem")
      .filter({ hasText: `Visit ${number}` })
      .hover();
    await expect(stack.last()).toHaveText(number);
    await page.locator(".planner-header").hover();
    await expect(stack).toHaveText(original);
  } finally {
    await page.close();
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("map marker numbers restart for each day after an earlier-day addition", async ({ page }) => {
  const id = await createEmptyTrip(
    [
      itemForCreate("place", "2027-04-11", {
        id: "map-number-later",
        title: "Later day place",
        place: { placeId: "museum" },
      }),
      itemForCreate("place", "2027-04-10", {
        id: "map-number-first",
        title: "First day place",
        place: { placeId: "cafe-anchor" },
      }),
    ],
    "2027-04-11",
  );
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Map number editor");
    await openMap(page);

    await expect(page.getByRole("button", { name: "Stop 1: First day place" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Stop 1: Later day place" })).toBeVisible();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("map search stays on the map and the itinerary starts below the date tabs", async ({
  page,
}) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}#2027-04-10`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Toolbar search editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    await openMap(page);

    const itinerary = page.locator(".planner-header .content-tabs").getByRole("button", {
      name: "Itinerary",
      exact: true,
    });
    const mapPanel = page.locator(".map-panel");
    const search = mapPanel.getByRole("button", { name: "Search Google Places" });
    await expect(itinerary).toHaveAttribute("aria-pressed", "true");
    await itinerary.click();
    await expect(page.locator(".planner-body")).toHaveClass(/view-map/);
    await expect(page.locator(".planner-header .view-tabs button")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await itinerary.click();
    await expect(page.locator(".planner-body")).toHaveClass(/view-split/);
    await expect(itinerary).toHaveAttribute("aria-pressed", "true");
    const layout = await page.evaluate(() => {
      const dates = document.querySelector(".date-tabs");
      const header = document.querySelector(".planner-header");
      const body = document.querySelector(".planner-body");
      const panel = document.querySelector(".planner-panel");
      const scroll = panel?.querySelector(".planner-scroll");
      const map = document.querySelector(".map-panel");
      const button = map?.querySelector(".planner-search-button");
      if (!dates || !header || !body || !panel || !scroll || !map || !button)
        throw new Error("Missing planner layout");
      const mapBox = map.getBoundingClientRect();
      const buttonBox = button.getBoundingClientRect();
      const mobile = matchMedia("(max-width: 48rem)").matches;
      const handle = panel.querySelector(".mobile-sheet-handle");
      const contentTop = mobile
        ? handle?.getBoundingClientRect().bottom
        : panel.getBoundingClientRect().top;
      if (contentTop === undefined) throw new Error("Missing sheet drag target");
      return {
        dateGap: body.getBoundingClientRect().top - header.getBoundingClientRect().bottom,
        datesAboveMap: dates.getBoundingClientRect().bottom <= mapBox.top,
        desktopPanelGap: panel.getBoundingClientRect().top - body.getBoundingClientRect().top,
        mobile,
        panelGap: scroll.getBoundingClientRect().top - contentTop,
        mapRightGap: mapBox.right - buttonBox.right,
        mapTopGap: buttonBox.top - mapBox.top,
      };
    });
    expect(Math.abs(layout.dateGap)).toBeLessThan(1);
    expect(layout.datesAboveMap).toBe(true);
    if (!layout.mobile) expect(Math.abs(layout.desktopPanelGap)).toBeLessThan(1);
    expect(Math.abs(layout.panelGap)).toBeLessThanOrEqual(1);
    expect(layout.mapRightGap).toBeGreaterThanOrEqual(0);
    expect(layout.mapRightGap).toBeLessThanOrEqual(16);
    expect(layout.mapTopGap).toBeGreaterThanOrEqual(0);
    expect(layout.mapTopGap).toBeLessThanOrEqual(16);
    await search.click();
    await expect(mapPanel.locator(".map-global-search .place-search")).toBeVisible();
    await expect(page.locator("[data-day-id] .place-search")).toHaveCount(0);
    await expect(page.locator("gmp-place-autocomplete")).toHaveAttribute(
      "aria-label",
      "Search Google Places",
    );
    await expect(itinerary).toHaveAttribute("aria-pressed", "true");
    await search.click();
    await page.getByRole("button", { name: "Hide itinerary", exact: true }).click();
    await search.click();
    await expect(page.locator(".planner-body")).toHaveClass(/view-map/);
    await expect(mapPanel.locator(".map-global-search .place-search")).toBeVisible();
    await expect(page.locator(".planner-header .view-tabs button")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator(".planner-header .view-tabs button")).toBeDisabled();
    await search.click();
    await itinerary.click();
    await expect(page.locator(".planner-body")).toHaveClass(/view-split/);
    await expect(itinerary).toHaveAttribute("aria-pressed", "true");

    await search.click();
    const picker = mapPanel.locator("gmp-place-autocomplete");
    await picker.evaluate((element) => {
      // Google draws predictions below the input without increasing the host's height.
      const root = element.attachShadow({ mode: "open" });
      const input = document.createElement("input");
      input.style.height = "48px";
      const popup = document.createElement("div");
      popup.style.height = "0";
      const predictions = document.createElement("div");
      predictions.part.add("prediction-list");
      for (let i = 1; i <= 5; i++) {
        const result = document.createElement("button");
        result.textContent = `Museum ${i}`;
        result.style.cssText = "display: block; height: 52px";
        result.onclick = () => {
          element.dispatchEvent(
            Object.assign(new Event("gmp-select"), {
              placePrediction: {
                toPlace: () => ({
                  id: `museum-${i}`,
                  displayName: result.textContent,
                  location: { lat: () => 36, lng: () => 140 },
                  fetchFields: async () => {},
                }),
              },
            }),
          );
        };
        predictions.append(result);
      }
      popup.append(predictions);
      root.append(input, popup);
    });
    const results = picker.getByRole("button");
    await expect(results.first()).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 490, height: 470 });
    await results.last().scrollIntoViewIfNeeded();
    await expect(results.last()).toBeInViewport({ ratio: 1 });
    await expect(picker.locator("input")).toBeInViewport({ ratio: 1 });
    await results.last().click();
    await expect(picker).toHaveCount(0);
    await expect(page.locator(".itinerary-entry")).toContainText("Museum 5");
  } finally {
    try {
      await page.goto("/");
    } finally {
      await db.delete(trips).where(eq(trips.id, id));
    }
  }
});

test("an unplanned map place opens its details from expenses", async ({ page }) => {
  const id = await createEmptyTrip([], "2027-04-12", "USD");
  try {
    await page.goto(`/trips/${id}?view=expenses`);
    await joinTripAs(page, "Map expense editor");
    await expect(page.getByRole("heading", { name: "Expenses", exact: true })).toBeVisible();
    await openMap(page);
    await page.getByRole("button", { name: "Map location: Museum", exact: true }).click();
    const details = page.getByRole("dialog", { name: "Place details" });
    await expect(details.getByRole("heading", { name: "City Museum" })).toBeVisible();
    await expect(details.getByRole("tab", { name: "Google Places" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(details.getByRole("tab", { name: "Gohan" })).toHaveCount(0);
    await expect(details.getByRole("button", { name: "Add to trip" })).toBeVisible();
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("map place additions choose the nearest day and open the editor", async ({
  page,
}, testInfo) => {
  const mobile = testInfo.project.name === "mobile";
  const cafeAnchor = itemForCreate("place", "2027-04-10", {
    id: "map-cafe-anchor",
    title: "Cafe anchor",
    place: { placeId: "cafe-anchor" },
  });
  const museumAnchor = itemForCreate("place", "2027-04-11", {
    id: "map-museum-anchor",
    title: "Museum anchor",
    place: { placeId: "museum-anchor" },
  });
  const id = await createEmptyTrip([cafeAnchor, museumAnchor]);
  const readAddedPlace = async (placeId: string) => {
    const [stored] = await db.select().from(documents).where(eq(documents.name, id));
    if (!stored) return null;
    const saved = new Y.Doc();
    Y.applyUpdate(saved, stored.data);
    const added = Object.values(readTripDocument(saved).items).find(
      (item) => item.place?.placeId === placeId,
    );
    saved.destroy();
    return added ? { id: added.id, dayId: added.dayId, travelMode: added.travelMode } : null;
  };
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Map editor");
    await openMap(page);
    const map = await page.locator(".map-canvas > div").elementHandle();
    const details = page.getByRole("dialog", { name: "Place details", exact: true });

    await page.getByRole("button", { name: "Map location: Museum", exact: true }).click();
    await expect(details.getByRole("heading", { name: "City Museum" })).toBeVisible();
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await details.getByRole("button", { name: "Add to trip" }).click();

    await expect
      .poll(async () => {
        const added = await readAddedPlace("museum");
        return added ? { dayId: added.dayId, travelMode: added.travelMode } : null;
      })
      .toEqual({ dayId: "2027-04-11", travelMode: "WALKING" });
    await expect(page.locator(".date-tabs [data-day-tab]").nth(1)).toHaveAttribute(
      "aria-current",
      "date",
    );
    const museumDay = page.locator('[data-day-id="2027-04-11"]');
    const listEditor = (mobile ? details : museumDay).locator(".item-editor");
    await expect(listEditor).toBeVisible();
    const closeEditor = page.getByRole("button", { name: "Close editor" });
    if (mobile) await closeEditor.click();
    const museumTravelMode = museumDay.getByRole("combobox", { name: /^Travel mode:/ }).last();
    await expect(museumTravelMode).toHaveAccessibleName("Travel mode: Walk");
    await museumTravelMode.click();
    await page
      .getByRole("listbox", { name: "Travel mode" })
      .getByRole("option", { name: "Car" })
      .click();
    await expect(museumTravelMode).toHaveAccessibleName("Travel mode: Car");
    await expect.poll(async () => (await readAddedPlace("museum"))?.travelMode).toBe("DRIVING");
    const addedEntry = museumDay.locator(".itinerary-entry").last();
    const [iconBox, titleBox, timeBox] = await Promise.all([
      addedEntry.locator(".entry-type-icon").boundingBox(),
      addedEntry.locator(".entry-copy").boundingBox(),
      addedEntry.locator("time").boundingBox(),
    ]);
    expect(iconBox).not.toBeNull();
    expect(titleBox).not.toBeNull();
    expect(timeBox).not.toBeNull();
    expect(timeBox?.x).toBeLessThan(iconBox?.x ?? 0);
    expect(iconBox?.x).toBeLessThan(titleBox?.x ?? 0);
    if (!mobile) await closeEditor.click();

    await page.getByRole("button", { name: "Calendar", exact: true }).click();
    const calendar = page.getByRole("region", { name: "Trip calendar" });
    await expect(calendar).toBeVisible();
    await page.getByRole("button", { name: "Map location: Cafe", exact: true }).click();
    await expect(details.getByRole("heading", { name: "Corner Cafe" })).toBeVisible();
    await details.getByRole("button", { name: "Add to trip" }).click();

    let cafeId = "";
    await expect
      .poll(async () => {
        const added = await readAddedPlace("cafe");
        cafeId = added?.id ?? "";
        return added ? { dayId: added.dayId, travelMode: added.travelMode } : null;
      })
      .toEqual({ dayId: "2027-04-10", travelMode: "WALKING" });
    await expect(page.locator(".date-tabs [data-day-tab]").first()).toHaveAttribute(
      "aria-current",
      "date",
    );
    await expect(page).toHaveURL(/#2027-04-10$/);
    await expect(calendar.locator(`[data-calendar-item-id="${cafeId}"]`).first()).toHaveAttribute(
      "data-calendar-selected",
      "true",
    );
    await expect((mobile ? details : calendar).locator(".item-editor")).toBeVisible();
    await expect.poll(async () => (await readAddedPlace("museum"))?.travelMode).toBe("DRIVING");
    await expect(closeEditor).toBeVisible();
    expect(await map?.evaluate((element) => element.isConnected)).toBe(true);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});
