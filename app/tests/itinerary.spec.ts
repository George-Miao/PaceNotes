import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { db } from "../src/db/client";
import { documents, trips } from "../src/db/schema";
import { addTripItem, readTripDocument } from "../src/features/collaboration/document";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { addDayItem, joinTripAs } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("continuous days support transport, place-bound stays, and history shortcuts", async ({
  page,
}) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Itinerary editor");
    const dates = page.locator(".date-tabs [data-day-tab]");
    const days = page.locator(".day-section");
    await expect(days).toHaveCount(3);
    await addDayItem(page, "note");
    await expect(days.nth(0).locator(".itinerary-entry")).toHaveCount(1);
    await page.keyboard.press("Control+z");
    await expect(page.locator(".itinerary-entry")).toHaveCount(0);
    await page.keyboard.press("Control+y");
    await expect(days.nth(0).locator(".itinerary-entry")).toHaveCount(1);
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+Shift+z");
    await expect(days.nth(0).locator(".itinerary-entry")).toHaveCount(1);
    await days
      .nth(0)
      .locator(".entry-select")
      .filter({ hasText: /^New note$/ })
      .click();
    await page.locator(".item-editor textarea").fill("Draft notes");
    await page.locator(".item-editor textarea").press("Control+z");
    await expect(days.nth(0).locator(".itinerary-entry")).toHaveCount(1);
    await page.getByRole("button", { name: "Close editor", exact: true }).click();
    await expect(page.locator(".item-editor")).toHaveCount(0);
    // Overflow the full-height list even on a tall phone.
    const noteCount = 19;
    for (let index = 1; index < noteCount; index += 1) {
      await addDayItem(page, "note");
    }
    await dates.nth(1).click();
    await expect(dates.nth(1)).toHaveAttribute("aria-current", "date");
    await expect(days.nth(0).locator(".itinerary-entry")).toHaveCount(noteCount);
    await expect(days.nth(1).getByRole("button", { name: "Place", exact: true })).toBeInViewport();
    await expect
      .poll(() => page.locator(".planner-scroll").evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
    await addDayItem(page, "transport", 1);
    const transportRow = days.nth(1).locator(".itinerary-entry");
    await transportRow.click({ position: { x: 8, y: 8 } });
    const editor = page.locator(".item-editor");
    await editor.getByRole("combobox", { name: /^Travel method:/ }).click();
    await page
      .getByRole("listbox", { name: "Travel method" })
      .getByRole("option", { name: "Custom" })
      .click();
    await expect(editor.getByRole("combobox", { name: "Travel method: Custom" })).toBeVisible();
    await expect(page.locator(".map-panel")).toHaveCount(0);
    await expect(editor.getByLabel("Start time")).toHaveCount(0);
    await expect(editor.getByLabel("Duration in minutes")).toHaveCount(0);
    await editor.getByLabel("Departure time").fill("23:30");
    await expect(editor.getByLabel("Arrival time")).toHaveValue("23:30");
    await editor.getByLabel("Arrival time").fill("01:15");
    await editor.getByLabel("Custom travel method", { exact: true }).fill("Cable car");
    const pick = async (label: string, placeId: string) => {
      await page
        .locator(`gmp-place-autocomplete[aria-label="${label}"]`)
        .evaluate((element, selectedId) => {
          element.dispatchEvent(
            Object.assign(new Event("gmp-select"), {
              placePrediction: {
                toPlace: () => ({
                  id: selectedId,
                  displayName: "Test destination",
                  location: { lat: () => 35.67, lng: () => 139.65 },
                  fetchFields: async () => ({}),
                }),
              },
            }),
          );
        }, placeId);
    };
    await pick("From", "airport-from");
    await expect(editor.getByRole("button", { name: "Remove From", exact: true })).toBeVisible();
    await pick("To", "station-to");
    await expect(editor.getByRole("button", { name: "Remove To", exact: true })).toBeVisible();
    for (const name of ["Change From", "Remove From", "Change To", "Remove To"]) {
      const action = editor.getByRole("button", { name, exact: true });
      await expect(action.locator("svg")).toBeVisible();
      await expect(action).toHaveText("");
    }
    await expect(transportRow).toContainText("Cable car");
    await expect(transportRow.locator(".entry-time time")).toHaveText("23:30");
    await expect(transportRow.locator(".entry-time small")).toContainText("01:15");
    await page.reload();
    await dates.nth(1).click();
    await expect(dates.nth(1)).toHaveAttribute("aria-current", "date");
    await transportRow.click({ position: { x: 8, y: 8 } });
    await expect(editor.getByLabel("Custom travel method", { exact: true })).toHaveValue(
      "Cable car",
    );
    await expect(editor.getByLabel("Departure time")).toHaveValue("23:30");
    await expect(editor.getByLabel("Arrival time")).toHaveValue("01:15");
    await expect
      .poll(async () => {
        const [stored] = await db.select().from(documents).where(eq(documents.name, id));
        if (!stored) return null;
        const saved = new Y.Doc();
        Y.applyUpdate(saved, stored.data);
        const transport = Object.values(readTripDocument(saved).items).find(
          (item) => item.type === "transport" && item.transport?.customMode === "Cable car",
        );
        saved.destroy();
        return transport
          ? { startTime: transport.startTime, durationMinutes: transport.durationMinutes }
          : null;
      })
      .toEqual({ startTime: "23:30", durationMinutes: 105 });
    await editor.getByRole("button", { name: "Remove From", exact: true }).click();
    await expect(editor.getByRole("button", { name: "Remove From", exact: true })).toHaveCount(0);
    await expect(editor.getByRole("button", { name: "Remove To", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Close editor", exact: true }).click();
    await expect(editor).toHaveCount(0);
    await transportRow.click({ position: { x: 8, y: 8 } });
    await expect(editor.getByRole("button", { name: "Remove From", exact: true })).toHaveCount(0);
    await expect(editor.getByRole("button", { name: "Remove To", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Close editor", exact: true }).click();
    await expect(editor).toHaveCount(0);
    await dates.nth(0).click();
    await expect(dates.nth(0)).toHaveAttribute("aria-current", "date");
    await addDayItem(page, "reservation");
    const reservationSearch = days.nth(0).locator(".place-search");
    await expect(reservationSearch.getByLabel("Date")).not.toHaveValue("");
    await pick("Search Google Places", "reservation-without-time");
    await reservationSearch.getByRole("button", { name: "Add reservation" }).click();
    await expect(days.nth(0).locator(".itinerary-entry")).toHaveCount(noteCount);
    await expect(reservationSearch).toContainText("Choose a date and time");
    await reservationSearch.getByLabel("Start time").fill("19:30");
    await pick("Search Google Places", "reserved-place");
    await reservationSearch.getByRole("button", { name: "Add reservation" }).click();
    await expect(days.nth(0).locator(".itinerary-entry")).toHaveCount(noteCount + 1);
    const reservationRow = days.nth(0).locator(".itinerary-entry").last();
    await reservationRow.click({ position: { x: 8, y: 8 } });
    await expect(editor.getByLabel("Start time")).toHaveValue("19:30");
    await page.getByRole("button", { name: "Close editor", exact: true }).click();
    await addDayItem(page, "lodging");
    const lodgingSearch = days.nth(0).locator(".place-search");
    await expect(lodgingSearch.getByLabel("Check-in date")).toHaveValue("2027-04-10");
    await expect(lodgingSearch.getByLabel("Check-out date")).toHaveValue("2027-04-11");
    await lodgingSearch.getByLabel("Check-out date").fill("2027-04-12");
    await pick("Search Google Places", "hotel-place");
    await lodgingSearch.getByRole("button", { name: "Add lodging" }).click();
    await expect(days.nth(0).locator(".lodging-boundary")).toHaveCount(1);
    await expect(days.nth(0).locator(".itinerary-entry").last()).toHaveClass(/lodging-boundary/);
    await days.nth(0).locator(".lodging-boundary .entry-select").click();
    await expect(editor).toHaveCSS("opacity", "1");
    await expect(editor.getByLabel("Check-in date")).toHaveValue("2027-04-10");
    await expect(editor.getByLabel("Check-out date")).toHaveValue("2027-04-12");
    const checkInBox = await editor.getByLabel("Check-in date").boundingBox();
    const notesBox = await editor.getByText("Notes", { exact: true }).boundingBox();
    expect(checkInBox?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(notesBox?.y ?? 0);
    await editor.getByLabel("Check-out date").fill("2027-04-11");
    await page.getByRole("button", { name: "Close editor", exact: true }).click();
    await dates.nth(1).click();
    await expect(dates.nth(1)).toHaveAttribute("aria-current", "date");
    const duplicateStay = days.nth(1).locator(".lodging-boundary");
    await expect(duplicateStay).toHaveCount(1);
    await expect(days.nth(1).locator(".itinerary-entry").first()).toHaveClass(/lodging-boundary/);
    await expect(
      days.nth(0).locator(".lodging-boundary button[aria-label^='Reorder']"),
    ).toHaveCount(0);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("per-day add controls target their day and date navigation follows the viewport", async ({
  page,
}) => {
  const id = await createEmptyTrip();
  try {
    const [stored] = await db.select().from(documents).where(eq(documents.name, id));
    if (!stored) throw new Error("Missing test document");
    const doc = new Y.Doc();
    Y.applyUpdate(doc, stored.data);
    for (const day of ["2027-04-10", "2027-04-11"]) {
      for (let index = 0; index < 18; index += 1) addTripItem(doc, itemForCreate("note", day));
    }
    await db
      .update(documents)
      .set({ data: Buffer.from(Y.encodeStateAsUpdate(doc)) })
      .where(eq(documents.name, id));
    doc.destroy();
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Scroll editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    const panel = page.locator(".planner-panel");
    const scroll = page.locator(".planner-scroll");
    const days = page.locator(".day-section");
    const dates = page.locator(".date-tabs [data-day-tab]");
    await expect(page.locator(".planner-toolbar")).toHaveCount(0);
    const menus = days.getByRole("button", { name: /^Day actions for / });
    for (const index of [0, 1, 2]) {
      await menus.nth(index).click();
      await expect(page.getByRole("menuitem", { name: "Add note" })).toBeVisible();
      await expect(page.getByRole("menuitem", { name: /^Delete day / })).toHaveCount(
        index === 1 ? 0 : 1,
      );
      await page.keyboard.press("Escape");
      await expect(menus.nth(index)).toBeFocused();
    }
    await expect(days.getByRole("button", { name: "Place", exact: true })).toHaveCount(3);
    await addDayItem(page, "note", 1);
    await expect(days.nth(0).locator(".itinerary-entry")).toHaveCount(18);
    await expect(days.nth(1).locator(".itinerary-entry")).toHaveCount(19);
    await addDayItem(page, "place", 1);
    await expect(days.nth(1).locator(".place-search")).toBeVisible({ timeout: 2000 });
    await expect(days.nth(0).locator(".place-search")).toHaveCount(0);
    await addDayItem(page, "place", 0);
    await expect(days.nth(1).locator(".place-search")).toHaveCount(0);
    await expect(days.nth(0).locator(".place-search")).toBeVisible();
    await page.locator("gmp-place-autocomplete").focus();
    await page.keyboard.press("Escape");
    await expect(page.locator(".place-search")).toHaveCount(0);
    await addDayItem(page, "place", 1);
    await days.nth(1).locator(".day-heading h2").click();
    await expect(page.locator(".place-search")).toHaveCount(0);
    await page.locator(".day-section").first().locator(".entry-select").first().click();
    await page.locator(".item-editor textarea").fill("Keep this draft");
    // The next day's position changes while the inline editor expands.
    await expect(page.locator(".item-editor")).toHaveCSS("opacity", "1");
    await scroll.evaluate((element) => {
      const next = element.querySelectorAll(".day-section")[1];
      if (!next) throw new Error("Missing day");
      element.scrollTop +=
        next.getBoundingClientRect().top - element.getBoundingClientRect().top - 8;
    });
    await expect(dates.nth(1)).toHaveAttribute("aria-current", "date");
    await expect(page.locator(".item-editor textarea")).toHaveValue("Keep this draft");
    await page.getByRole("button", { name: "Close editor", exact: true }).click();
    await dates.nth(2).click();
    await expect(panel).toHaveAttribute("aria-busy", "false");
    await expect(dates.nth(2)).toHaveAttribute("aria-current", "date");
    await expect(days.nth(2).locator(".day-heading")).toBeInViewport();
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test.describe("opening a trip", () => {
  test.use({ timezoneId: "UTC" });

  test("today in the trip time zone selects and reveals a short last day", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2027-04-23T15:30:00Z"));
    const id = await createEmptyTrip([], "2027-04-24");
    try {
      await page.goto(`/trips/${id}`);
      await joinTripAs(page, "Date editor");
      const dates = page.locator(".date-tabs [data-day-tab]");
      await expect(page.locator(".planner-panel")).toHaveAttribute("aria-busy", "false");
      await expect(dates.last()).toHaveAttribute("aria-current", "date");
      await expect(dates.last()).toBeInViewport({ ratio: 1 });
      await expect(page.locator("#day-2027-04-24 .day-heading")).toBeInViewport();

      await dates.first().click();
      await expect(dates.first()).toHaveAttribute("aria-current", "date");
      await page.getByRole("button", { name: "Calendar", exact: true }).click();
      await expect(page.locator('[data-calendar-day-header="2027-04-10"]')).toBeInViewport();
      await page.getByRole("button", { name: "Itinerary", exact: true }).click();
      await expect(page.locator("#day-2027-04-10 .day-heading")).toBeInViewport();
      await expect(dates.first()).toHaveAttribute("aria-current", "date");
    } finally {
      await page.goto("/");
      await db.delete(trips).where(eq(trips.id, id));
    }
  });

  test("the calendar reveals today but an itinerary link overrides it", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2027-04-19T15:30:00Z"));
    const id = await createEmptyTrip([], "2027-04-24");
    try {
      await page.goto(`/trips/${id}?view=calendar`);
      await joinTripAs(page, "Calendar editor");
      await expect(page.locator('[data-calendar-day-header="2027-04-20"]')).toBeInViewport();
      await expect(page.locator(".date-tabs [aria-current]")).toContainText("20");

      await page.goto(`/trips/${id}#2027-04-17`);
      await expect(page.locator("#day-2027-04-17 .day-heading")).toBeInViewport();
      await expect(page.locator(".date-tabs [aria-current]")).toContainText("17");
    } finally {
      await page.goto("/");
      await db.delete(trips).where(eq(trips.id, id));
    }
  });

  test("an invalid day outside the trip falls back to the first date", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2027-04-30T12:00:00Z"));
    const id = await createEmptyTrip();
    try {
      await page.goto(`/trips/${id}#2027-04-30`);
      await joinTripAs(page, "Date editor");
      await expect(page.locator(".date-tabs [data-day-tab]").first()).toHaveAttribute(
        "aria-current",
        "date",
      );
      await expect(page.locator("#day-2027-04-10 .day-heading")).toBeInViewport();
    } finally {
      await page.goto("/");
      await db.delete(trips).where(eq(trips.id, id));
    }
  });
});

test("scrolling between days keeps keyboard focus on the original entry", async ({ page }) => {
  const dates = Array.from({ length: 7 }, (_, day) => `2027-04-${day + 10}`);
  const items = dates.flatMap((day) =>
    Array.from({ length: 10 }, (_, index) =>
      itemForCreate("place", day, {
        title: `Stop ${index + 1}`,
        place: { placeId: "photo-stop" },
      }),
    ),
  );
  const id = await createEmptyTrip(items, dates.at(-1));
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Keyboard editor");
    const first = page.locator(".day-section").first().locator(".entry-select").first();
    await first.focus();
    const scroll = page.locator(".planner-scroll");
    await scroll.evaluate((panel) => {
      panel.scrollTop = panel.scrollHeight;
    });
    const tabs = page.locator(".date-tabs [data-day-tab]");
    await expect(tabs.first()).not.toHaveAttribute("aria-current", "date");
    await expect(page.locator(".date-tabs [aria-current]")).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".day-section").last().locator(".entry-select")).toHaveCount(10);
    await scroll.evaluate((panel) => {
      panel.scrollTop = 0;
    });
    await expect(tabs.first()).toHaveAttribute("aria-current", "date");
    await expect(tabs.first()).toBeInViewport({ ratio: 1 });
    await expect(first).toBeFocused();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("itinerary renders nearby days after view and date changes", async ({ page }) => {
  const dates = ["2027-04-10", "2027-04-11", "2027-04-12", "2027-04-13", "2027-04-14"];
  const id = await createEmptyTrip(
    dates.map((day, index) => itemForCreate("note", day, { title: `Day ${index + 1} note` })),
    dates[dates.length - 1],
  );
  try {
    await page.goto(`/trips/${id}?view=expenses`);
    await expect(page.locator("#expenses-title")).toBeVisible();
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Date editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    await page.getByRole("button", { name: "Itinerary", exact: true }).click();

    const sections = page.locator(".day-section");
    await expect(sections).toHaveCount(dates.length);
    await expect(sections.nth(0).locator(".entry-select")).toContainText("Day 1 note");
    await expect(sections.nth(1).locator(".entry-select")).toContainText("Day 2 note");

    await page.locator(".date-tabs [data-day-tab]").last().click();
    await expect(page.locator(".date-tabs [data-day-tab]").last()).toHaveAttribute(
      "aria-current",
      "date",
    );
    await expect(sections.nth(3).locator(".entry-select")).toContainText("Day 4 note");
    await expect(sections.nth(4).locator(".entry-select")).toContainText("Day 5 note");
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});
