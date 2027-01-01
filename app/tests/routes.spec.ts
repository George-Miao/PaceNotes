import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { itemForCreate, lodgingForDates } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { joinTripAs, openMap } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("planner loads a trip with a lodging gap", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Planner route coverage runs once");
  const firstLodging = itemForCreate("lodging", "2027-04-10", {
    id: "lodging-before-gap",
    title: "Hotel before gap",
    place: { placeId: "hotel-before-gap" },
    lodging: {
      startDate: "2027-04-10",
      endDate: "2027-04-12",
      leaveTimes: { "2027-04-11": "09:00", "2027-04-12": "09:00" },
    },
  });
  const nextLodging = itemForCreate("lodging", "2027-04-13", {
    id: "lodging-after-gap",
    title: "Hotel after gap",
    place: { placeId: "hotel-after-gap" },
    lodging: {
      startDate: "2027-04-13",
      endDate: "2027-04-14",
      leaveTimes: { "2027-04-14": "09:00" },
    },
  });
  const stop = itemForCreate("place", "2027-04-13", {
    id: "place-after-gap",
    title: "Place after gap",
    place: { placeId: "place-after-gap" },
    startTime: "10:00",
  });
  const id = await createEmptyTrip([firstLodging, nextLodging, stop], "2027-04-14");
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Lodging gap editor");
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                __pacenotesRouteComputes?: number;
              }
            ).__pacenotesRouteComputes ?? 0,
        ),
      )
      .toBeGreaterThan(0);
    await expect(page.getByRole("region", { name: "Itinerary", exact: true })).toBeVisible();
    await expect(page.getByText("Trip not found", { exact: true })).toHaveCount(0);
  } finally {
    if (!page.isClosed()) await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("fresh trip renders routes for a visible inactive day", async ({ page }) => {
  const first = itemForCreate("place", "2027-04-11", {
    title: "First second-day place",
    place: { placeId: "first-second-day-place" },
    startTime: "09:30",
  });
  const second = itemForCreate("place", "2027-04-11", {
    title: "Second second-day place",
    place: { placeId: "second-second-day-place" },
  });
  const id = await createEmptyTrip([first, second]);
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Route export");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    const dates = page.locator(".date-tabs [data-day-tab]");
    const dayTwoRoute = page
      .locator(".day-section")
      .nth(1)
      .locator(".itinerary-unit .transport-leg");
    await expect(dates.nth(0)).toHaveAttribute("aria-current", "date");
    await expect(dayTwoRoute).toContainText("10 min - 1.0 km");
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                __pacenotesRouteDepartureTimes?: Array<string | null>;
              }
            ).__pacenotesRouteDepartureTimes ?? [],
        ),
      )
      .toContain("2027-04-11T00:30:00.000Z");
    const dayOne = page.locator(".day-section").nth(0);
    const dayTwo = page.locator(".day-section").nth(1);
    await dayTwo.getByRole("button", { name: "First second-day place", exact: true }).click();
    const editor = page.locator(".item-editor");
    await editor.getByLabel("Start time").fill("10:30");
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                __pacenotesRouteDepartureTimes?: Array<string | null>;
              }
            ).__pacenotesRouteDepartureTimes ?? [],
        ),
      )
      .toContain("2027-04-11T01:30:00.000Z");
    await page.getByRole("button", { name: "Close editor" }).click();
    const unavailableDay = dayOne.getByRole("button", {
      name: "Add at least two places to export this day",
    });
    await expect(unavailableDay).toHaveAttribute("aria-disabled", "true");
    await unavailableDay.hover();
    await expect(page.getByRole("tooltip")).toHaveText(
      "Add at least two places to export this day",
    );
    await expect(
      dayTwo.getByRole("link", { name: "Open this route in Google Maps" }),
    ).toHaveAttribute("href", /https:\/\/www\.google\.com\/maps\/dir\/\?api=1/);
    await expect(
      dayTwo.getByRole("link", { name: "Open this day in Google Maps" }),
    ).toHaveAttribute("href", /origin_place_id=first-second-day-place/);

    await page.reload();
    await expect(dates.nth(0)).toHaveAttribute("aria-current", "date");
    await expect(dayTwoRoute).toContainText("10 min - 1.0 km");
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("deleting a stop only routes the new connection, even after the cache expires", async ({
  page,
}) => {
  const date = "2027-04-10";
  const id = await createEmptyTrip(
    ["Alpha", "Bravo", "Charlie", "Delta"].map((title) =>
      itemForCreate("place", date, { title, place: { placeId: title } }),
    ),
    date,
  );
  try {
    await page.clock.setFixedTime(new Date("2027-01-01T10:00Z"));
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Route editor");
    const legs = page.locator(".itinerary-unit .transport-leg.state-ready");
    await expect(legs).toHaveCount(3);
    const requests = () =>
      page.evaluate(() => {
        const scope = globalThis as typeof globalThis & {
          __pacenotesRouteEndpoints: { originPlaceId: string; destinationPlaceId: string }[];
        };
        return scope.__pacenotesRouteEndpoints;
      });
    const before = await requests();
    expect(before).toMatchObject([{ originPlaceId: "Alpha", destinationPlaceId: "Delta" }]);
    await page.clock.setFixedTime(new Date("2027-01-03T10:10Z"));
    await page.getByRole("button", { name: "Charlie", exact: true }).click({ button: "right" });
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await expect(legs).toHaveCount(2);

    expect((await requests()).slice(before.length)).toMatchObject([
      { originPlaceId: "Bravo", destinationPlaceId: "Delta" },
    ]);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("overlapping mode changes leave other legs ready and do not restart a pending leg", async ({
  page,
}) => {
  const date = "2027-04-10";
  const id = await createEmptyTrip(
    ["Alpha", "Bravo", "Charlie"].map((title) =>
      itemForCreate("place", date, { title, place: { placeId: title } }),
    ),
    date,
  );
  const gate = Promise.withResolvers<void>();
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Route editor");
    const legs = page.locator(".itinerary-unit .transport-leg");
    const ready = page.locator(".itinerary-unit .transport-leg.state-ready");
    await expect(ready).toHaveCount(2);
    await page.exposeFunction("__pacenotesWaitForRoute", (origin: string | null) =>
      origin === "Alpha" ? gate.promise : undefined,
    );
    const walks = () =>
      page.evaluate(() => {
        const scope = globalThis as typeof globalThis & {
          __pacenotesRouteEndpoints: { travelMode: string; originPlaceId: string }[];
        };
        return scope.__pacenotesRouteEndpoints
          .filter((call) => call.travelMode === "WALKING")
          .map((call) => call.originPlaceId);
      });
    const walk = async (index: number) => {
      await legs.nth(index).getByRole("combobox").click();
      await page.getByRole("option", { name: "Walk", exact: true }).click();
    };
    await walk(0);
    await expect.poll(walks).toEqual(["Alpha"]);
    await expect(legs.nth(1)).toHaveClass(/state-ready/);
    await walk(1);
    await expect(legs.nth(1)).toHaveClass(/state-ready/);
    gate.resolve();
    await expect(ready).toHaveCount(2);
    expect(await walks()).toEqual(["Alpha", "Bravo"]);
  } finally {
    gate.resolve();
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("route legs without detailed geometry use a dashed direct map line", async ({ page }) => {
  const id = await createEmptyTrip([
    itemForCreate("place", "2027-04-10", {
      id: "fallback-route-start",
      title: "Museum",
      place: { placeId: "museum-anchor" },
    }),
    itemForCreate("place", "2027-04-10", {
      id: "fallback-route-end",
      title: "Hotel",
      place: { placeId: "museum" },
      travelMode: "TRANSIT",
    }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Route geometry editor");
    await openMap(page);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const records =
            (
              globalThis as typeof globalThis & {
                __pacenotesPolylineOptions?: Array<{
                  dashPath: unknown;
                  path: Array<{ lat?: number; lng?: number }>;
                  strokeOpacity: number | undefined;
                }>;
              }
            ).__pacenotesPolylineOptions ?? [];
          return records.some(
            (record) =>
              record.strokeOpacity === 0 &&
              record.dashPath === "M 0,-1 0,1" &&
              record.path[0]?.lat === 36 &&
              record.path[0]?.lng === 140 &&
              record.path[1]?.lat === 36.001 &&
              record.path[1]?.lng === 140,
          );
        }),
      )
      .toBe(true);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("routes with provider geometry use a solid map line when details are incomplete", async ({
  page,
}) => {
  const id = await createEmptyTrip([
    itemForCreate("place", "2027-04-10", {
      id: "partial-route-start",
      title: "Start",
      place: { placeId: "no-detail-start" },
    }),
    itemForCreate("place", "2027-04-10", {
      id: "partial-route-end",
      title: "End",
      place: { placeId: "no-detail-end" },
    }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Route geometry editor");
    await openMap(page);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const records =
            (
              globalThis as typeof globalThis & {
                __pacenotesPolylineOptions?: Array<{
                  dashPath: unknown;
                  path: Array<{ lat?: number; lng?: number }>;
                  strokeOpacity: number | undefined;
                }>;
              }
            ).__pacenotesPolylineOptions ?? [];
          return records.some(
            (record) =>
              record.strokeOpacity === 0.82 &&
              record.dashPath === undefined &&
              record.path.some((point) => point.lat === 37.05 && point.lng === 141.08),
          );
        }),
      )
      .toBe(true);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("a note-only day has no loose route endpoint", async ({ page }) => {
  const place = itemForCreate("place", "2027-04-10", {
    title: "Previous day place",
    place: { placeId: "museum" },
  });
  const note = itemForCreate("note", "2027-04-11", {
    title: "Only a note",
  });
  const id = await createEmptyTrip([place, note], "2027-04-11");
  try {
    await page.goto(`/trips/${id}`);
    const days = page.locator(".day-section");
    await expect(days).toHaveCount(2);
    await expect(days.nth(1).getByText("Only a note", { exact: true })).toBeVisible();
    await expect(days.nth(1).locator(".route-endpoint")).toHaveCount(0);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("removing the only stop leaves a persistent lodging gap", async ({ page }) => {
  const previousLodging = itemForCreate("lodging", "2027-04-10", {
    title: "Previous overnight stay",
    place: { placeId: "overnight-stay" },
    lodging: lodgingForDates("2027-04-09", "2027-04-10"),
  });
  const middle = itemForCreate("place", "2027-04-10", {
    title: "Only day stop",
    place: { placeId: "museum" },
  });
  const nextLodging = itemForCreate("lodging", "2027-04-10", {
    title: "Next overnight stay",
    place: { placeId: "overnight-stay" },
    lodging: lodgingForDates("2027-04-10", "2027-04-11"),
  });
  const id = await createEmptyTrip([previousLodging, middle, nextLodging]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Lodging gap");
    await openMap(page);
    const day = page.locator(".day-section").first();
    const routeModes = day.getByRole("combobox", { name: /^Travel mode:/ });
    await expect(routeModes).toHaveCount(2);

    await page.getByRole("button", { name: "Map location: Museum", exact: true }).click();
    const details = page.getByRole("dialog", { name: "Place details" });
    await details.getByRole("button", { name: "Remove from day 1" }).click();
    await expect(details).toHaveCount(0);
    await expect(day.getByRole("button", { name: "Only day stop", exact: true })).toHaveCount(0);
    await expect(
      page.locator(".inbox-section").getByRole("button", { name: "Only day stop", exact: true }),
    ).toBeVisible();
    await expect(routeModes).toHaveCount(0);

    await page.reload();
    await expect(day.getByRole("button", { name: "Only day stop", exact: true })).toHaveCount(0);
    await expect(
      page.locator(".inbox-section").getByRole("button", { name: "Only day stop", exact: true }),
    ).toBeVisible();
    await expect(routeModes).toHaveCount(0);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("routes within one day use one day color", async ({ page }) => {
  const lodging = itemForCreate("lodging", "2027-04-10", {
    title: "Three-day stay",
    place: { placeId: "hotel" },
    lodging: lodgingForDates("2027-04-10", "2027-04-12"),
  });
  const place = itemForCreate("place", "2027-04-11", {
    title: "Middle-day place",
    place: { placeId: "middle-day-place" },
  });
  const id = await createEmptyTrip([lodging, place]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Route color check");
    await page.locator(".date-tabs [data-day-tab]").nth(1).click();
    const legs = page.locator(".day-section").nth(1).locator(".itinerary-unit .transport-leg");
    await expect(legs).toHaveCount(2);
    await expect
      .poll(async () => {
        const colors = await legs.evaluateAll((items) =>
          items.map((item) => getComputedStyle(item).getPropertyValue("--leg-color").trim()),
        );
        return { colors: new Set(colors).size, populated: colors.every(Boolean) };
      })
      .toEqual({ colors: 1, populated: true });
    const railsAreGray = await legs.locator(".leg-rail").evaluateAll((rails) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--color-border)";
      document.body.append(probe);
      const gray = getComputedStyle(probe).color;
      probe.remove();
      return rails.every((rail) => getComputedStyle(rail).backgroundColor === gray);
    });
    expect(railsAreGray).toBe(true);
    await expect(legs.locator(".leg-rail").first()).toHaveCSS("width", "1px");
    await expect(page.locator(".route-endpoint")).toHaveCount(0);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("route mode is selected from an inline dropdown", async ({ page }) => {
  const id = await createEmptyTrip([
    itemForCreate("place", "2027-04-10", {
      title: "Museum",
      place: { placeId: "route-mode-museum" },
    }),
    itemForCreate("place", "2027-04-10", {
      title: "Cafe",
      place: { placeId: "route-mode-cafe" },
    }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Route layout editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    const leg = page.locator(".itinerary-unit .transport-leg").first();
    await expect(leg).toBeVisible();
    const routeMode = leg.getByRole("combobox", { name: /^Travel mode:/ });
    await expect(routeMode).toHaveAccessibleName("Travel mode: Car");
    const initialHeight = await leg.evaluate((element) => element.getBoundingClientRect().height);
    await routeMode.click();
    await expect(page.getByRole("listbox", { name: "Travel mode" }).getByRole("option")).toHaveText(
      ["Car", "Public transport", "Walk"],
    );
    await page.getByRole("option", { name: "Public transport" }).click();
    await expect(routeMode).toHaveAccessibleName("Travel mode: Public transport");
    await expect(leg).toContainText("25 min");
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                __pacenotesDirectionsComputes?: number;
              }
            ).__pacenotesDirectionsComputes ?? 0,
        ),
      )
      .toBe(1);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const scope = globalThis as typeof globalThis & {
            __pacenotesRouteEndpoints?: Array<{
              originPlaceId: string | null;
              destinationPlaceId: string | null;
              travelMode: string;
            }>;
          };
          return scope.__pacenotesRouteEndpoints?.at(-1) ?? null;
        }),
      )
      .toEqual({
        originPlaceId: "route-mode-museum",
        destinationPlaceId: "route-mode-cafe",
        travelMode: "TRANSIT",
      });
    const selectedHeight = await leg.evaluate((element) => element.getBoundingClientRect().height);
    expect(Math.abs(initialHeight - selectedHeight)).toBeLessThan(1);
    await expect
      .poll(() =>
        leg.evaluate((element) => {
          const rail = element.querySelector(".leg-rail");
          if (!rail) return false;
          const legBox = element.getBoundingClientRect();
          const railBox = rail.getBoundingClientRect();
          return (
            Math.abs(railBox.top - legBox.top) <= 1 && Math.abs(railBox.bottom - legBox.bottom) <= 1
          );
        }),
      )
      .toBe(true);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});
