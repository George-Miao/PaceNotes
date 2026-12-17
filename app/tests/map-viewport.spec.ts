import { expect } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";
import * as Y from "yjs";
import { db } from "../src/db/client";
import { documents, trips } from "../src/db/schema";
import { addTripItem, readTripDocument } from "../src/features/collaboration/document";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { joinTripAs } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("route updates do not replay an old day map focus", async ({ page }, testInfo) => {
  const first = itemForCreate("place", "2027-04-10", {
    id: "focus-first",
    title: "Cafe anchor",
    place: { placeId: "cafe-anchor" },
  });
  const second = itemForCreate("place", "2027-04-11", {
    id: "focus-second",
    title: "Museum anchor",
    place: { placeId: "museum-anchor" },
  });
  const id = await createEmptyTrip([first, second]);
  const fitBoundsCalls = () =>
    page.evaluate(
      () =>
        (
          globalThis as typeof globalThis & {
            __pacenotesMapFitBoundsCalls?: number;
          }
        ).__pacenotesMapFitBoundsCalls ?? 0,
    );
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Map focus regression");
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                __pacenotesRoutePolylines?: number;
              }
            ).__pacenotesRoutePolylines ?? 0,
        ),
      )
      .toBeGreaterThan(0);
    await page.locator(".day-map-focus").nth(1).click();
    await expect.poll(fitBoundsCalls).toBeGreaterThan(0);
    await page.waitForTimeout(700);
    const callsAfterFocus = await fitBoundsCalls();

    await page.getByRole("button", { name: "Map location: Cafe", exact: true }).click();
    const details = page.getByRole("dialog", { name: "Place details", exact: true });
    await details.getByRole("button", { name: "Add to trip" }).click();
    await expect(page.locator(`[data-day-id="${first.dayId}"] .itinerary-entry`)).toHaveCount(2);
    if (testInfo.project.name === "mobile") {
      await expect(details.getByRole("tab", { name: "Edit", exact: true })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    } else {
      await expect(details.getByRole("button", { name: "Remove from day 1" })).toBeVisible();
    }
    await page.waitForTimeout(700);

    expect(await fitBoundsCalls()).toBe(callsAfterFocus);
  } finally {
    if (!page.isClosed()) await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("map keeps locations from every day visible", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    const [stored] = await db.select().from(documents).where(eq(documents.name, id));
    if (!stored) throw new Error("Missing trip document");
    const document = new Y.Doc();
    Y.applyUpdate(document, stored.data);
    const snapshot = readTripDocument(document);
    addTripItem(
      document,
      itemForCreate("place", snapshot.days[0]?.id ?? null, {
        title: "First day place",
        place: { placeId: "first-day-place" },
      }),
    );
    addTripItem(
      document,
      itemForCreate("place", snapshot.days[1]?.id ?? null, {
        title: "Second day place",
        place: { placeId: "second-day-place" },
      }),
    );
    await db
      .update(documents)
      .set({ data: Buffer.from(Y.encodeStateAsUpdate(document)) })
      .where(eq(documents.name, id));
    document.destroy();

    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Map editor");
    const firstMarker = page.getByRole("button", { name: "Stop 1: First day place" });
    const secondMarker = page.getByRole("button", { name: "Stop 1: Second day place" });
    await expect(firstMarker).toBeVisible();
    await expect(secondMarker).toBeVisible();

    await page.locator(".date-tabs [data-day-tab]").nth(1).click();
    await expect(page.locator(".date-tabs [data-day-tab]").nth(1)).toHaveAttribute(
      "aria-current",
      "date",
    );
    await expect(firstMarker).toBeVisible();
    await expect(secondMarker).toBeVisible();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("day changes and reload keep the current map viewport", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Map viewport coverage runs once");
  const firstDay = "2027-04-10";
  const secondDay = "2027-04-11";
  const first = itemForCreate("place", firstDay, {
    id: "viewport-first",
    title: "Viewport first",
    place: { placeId: "museum" },
    startTime: "09:00",
  });
  const second = itemForCreate("place", firstDay, {
    id: "viewport-second",
    title: "Viewport second",
    place: { placeId: "cafe" },
    startTime: "10:00",
  });
  const third = itemForCreate("place", secondDay, {
    id: "viewport-third",
    title: "Viewport third",
    place: { placeId: "museum-anchor" },
    startTime: "09:00",
  });
  const id = await createEmptyTrip([first, second, third], secondDay);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/trips/${id}?view=calendar#${firstDay}`);
    await joinTripAs(page, "Map viewport editor");
    const fitBoundsCalls = () =>
      page.evaluate(
        () =>
          (
            globalThis as typeof globalThis & {
              __pacenotesMapFitBoundsCalls?: number;
            }
          ).__pacenotesMapFitBoundsCalls ?? 0,
      );
    await expect.poll(fitBoundsCalls).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    const initialFitBoundsCalls = await fitBoundsCalls();

    await page.locator(".date-tabs [data-day-tab]").nth(1).click();
    await page.waitForTimeout(100);
    expect(await fitBoundsCalls()).toBe(initialFitBoundsCalls);

    const block = page
      .getByRole("region", { name: "Trip calendar" })
      .locator('[data-calendar-item-id="viewport-first"]')
      .first();
    const panCalls = () =>
      page.evaluate(
        () =>
          (
            globalThis as typeof globalThis & {
              __pacenotesMapPanCalls?: number;
            }
          ).__pacenotesMapPanCalls ?? 0,
      );
    await block.click();
    await expect.poll(panCalls).toBeGreaterThan(0);
    await page
      .locator(".item-editor")
      .getByRole("button", { name: "Close editor", exact: true })
      .click();
    await block.click({ button: "right" });
    expect(await fitBoundsCalls()).toBe(initialFitBoundsCalls);
    await page
      .getByRole("menu", { name: "Calendar actions for Viewport first" })
      .getByRole("menuitem", { name: "Next day", exact: true })
      .click();
    await expect
      .poll(async () => {
        const [stored] = await db.select().from(documents).where(eq(documents.name, id));
        if (!stored) return null;
        const saved = new Y.Doc();
        Y.applyUpdate(saved, stored.data);
        const dayId = readTripDocument(saved).items[first.id]?.dayId ?? null;
        saved.destroy();
        return dayId;
      })
      .toBe(secondDay);
    await page.waitForTimeout(500);
    expect(await fitBoundsCalls()).toBe(initialFitBoundsCalls);
    await page.evaluate(() => {
      const map = (
        globalThis as typeof globalThis & {
          __pacenotesMap?: {
            emit: (name: string) => void;
            setCenter: (center: { lat: number; lng: number }) => void;
            setZoom: (zoom: number) => void;
          };
        }
      ).__pacenotesMap;
      if (!map) throw new Error("Map is not ready");
      map.setCenter({ lat: 44.123, lng: -71.456 });
      map.setZoom(9);
      map.emit("idle");
    });
    await expect
      .poll(() =>
        page.evaluate(
          (tripId) =>
            JSON.parse(localStorage.getItem(`pacenotes-map-viewport-${tripId}`) ?? "null"),
          id,
        ),
      )
      .toEqual({ latitude: 44.123, longitude: -71.456, zoom: 9 });
    await page.reload();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const map = (
            globalThis as typeof globalThis & {
              __pacenotesMap?: {
                getCenter: () => { lat: () => number; lng: () => number };
                getZoom: () => number;
              };
            }
          ).__pacenotesMap;
          const center = map?.getCenter();
          return map && center
            ? { latitude: center.lat(), longitude: center.lng(), zoom: map.getZoom() }
            : null;
        }),
      )
      .toEqual({ latitude: 44.123, longitude: -71.456, zoom: 9 });
    expect(await fitBoundsCalls()).toBe(0);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("each day can focus its route on the map", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Map viewport coverage runs once");
  const id = await createEmptyTrip([
    itemForCreate("place", "2027-04-10", {
      title: "First cafe",
      place: { placeId: "cafe-anchor" },
      startTime: "09:00",
    }),
    itemForCreate("place", "2027-04-10", {
      title: "Second cafe",
      place: { placeId: "cafe" },
      startTime: "10:00",
    }),
    itemForCreate("place", "2027-04-11", {
      title: "First museum",
      place: { placeId: "museum-anchor" },
      startTime: "09:00",
    }),
    itemForCreate("place", "2027-04-11", {
      title: "Second museum",
      place: { placeId: "museum" },
      startTime: "10:00",
    }),
  ]);
  const fittedLongitudes = () =>
    page
      .evaluate(() => [
        ...new Set(
          (
            globalThis as typeof globalThis & {
              __pacenotesMapFitBoundsPoints?: { lat: number; lng: number }[];
            }
          ).__pacenotesMapFitBoundsPoints?.map((point) => point.lng) ?? [],
        ),
      ])
      .then((values) => values.sort((left, right) => left - right));
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Day route map editor");
    const focusButtons = page.locator(".day-map-focus");
    await expect(focusButtons).toHaveCount(3);
    await expect(focusButtons.nth(0)).toHaveAccessibleName("Show Saturday, April 10 route on map");
    await expect(focusButtons.nth(0).locator("svg")).toBeVisible();
    await expect(focusButtons.nth(1)).toHaveAccessibleName("Show Sunday, April 11 route on map");
    await expect(focusButtons.nth(2)).toBeDisabled();

    await page.getByRole("button", { name: "Map", exact: true }).click();
    await focusButtons.nth(0).click();
    await expect.poll(fittedLongitudes).toEqual([139]);
    await focusButtons.nth(1).click();
    await expect.poll(fittedLongitudes).toEqual([139, 140]);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("map features stay visible across every trip day", async ({ page }) => {
  const routeTrip = await createEmptyTrip([
    itemForCreate("place", "2027-04-10", {
      title: "First map place",
      place: { placeId: "first-map-place" },
    }),
    itemForCreate("place", "2027-04-11", {
      title: "Second map place",
      place: { placeId: "second-map-place" },
    }),
    itemForCreate("place", "2027-04-12", {
      title: "Repeated second map place",
      place: { placeId: "second-map-place" },
    }),
    itemForCreate("place", "2027-04-12", {
      title: "Third map place",
      place: { placeId: "third-map-place" },
    }),
  ]);
  const transportTrip = await createEmptyTrip([
    itemForCreate("transport", "2027-04-11", {
      title: "Second-day train",
      transport: {
        mode: "train",
        customMode: "",
        from: { placeId: "second-day-train-from" },
        to: { placeId: "second-day-train-to" },
      },
    }),
    itemForCreate("transport", "2027-04-12", {
      title: "Third-day train",
      transport: {
        mode: "train",
        customMode: "",
        from: { placeId: "third-day-train-from" },
        to: { placeId: "third-day-train-to" },
      },
    }),
  ]);
  const routePolylines = () =>
    page.evaluate(
      () =>
        (
          globalThis as typeof globalThis & {
            __pacenotesRoutePolylines?: number;
          }
        ).__pacenotesRoutePolylines ?? 0,
    );
  const transportPolylines = () =>
    page.evaluate(
      () =>
        (
          globalThis as typeof globalThis & {
            __pacenotesTransportPolylines?: number;
          }
        ).__pacenotesTransportPolylines ?? 0,
    );
  const dashedTransportPolylines = () =>
    page.evaluate(
      () =>
        (
          globalThis as typeof globalThis & {
            __pacenotesDashedTransportPolylines?: number;
          }
        ).__pacenotesDashedTransportPolylines ?? 0,
    );
  try {
    await page.goto(`/trips/${routeTrip}`);
    await joinTripAs(page, "Trip-wide map");
    const dates = page.locator(".date-tabs [data-day-tab]");
    await expect(dates.nth(0)).toHaveAttribute("aria-current", "date");
    await expect(page.locator(".map-number-marker")).toHaveCount(3);
    expect(await page.locator(".map-number-marker span").allTextContents()).toEqual([
      "1",
      "1",
      "1",
    ]);
    await expect.poll(routePolylines).toBe(2);
    await dates.nth(2).click();
    await expect(page.locator(".map-number-marker")).toHaveCount(3);
    await expect.poll(routePolylines).toBe(2);

    await page.goto(`/trips/${transportTrip}`);
    await joinTripAs(page, "Transport map");
    await expect(dates.nth(0)).toHaveAttribute("aria-current", "date");
    await expect(page.locator(".map-number-marker")).toHaveCount(4);
    expect(await page.locator(".map-number-marker span").allTextContents()).toEqual([
      "1",
      "2",
      "1",
      "2",
    ]);
    await expect.poll(transportPolylines).toBe(2);
    await expect.poll(dashedTransportPolylines).toBe(2);
    await dates.nth(1).click();
    await expect(page.locator(".map-number-marker")).toHaveCount(4);
    await expect.poll(transportPolylines).toBe(2);
    await expect.poll(dashedTransportPolylines).toBe(2);
  } finally {
    await db.delete(trips).where(inArray(trips.id, [routeTrip, transportTrip]));
  }
});
