import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { db } from "../src/db/client";
import { documents, trips } from "../src/db/schema";
import { readTripDocument } from "../src/features/collaboration/document";
import { itemForCreate, lodgingForDates } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { mockGoogle } from "./support/google";
import { clickPlannerAction, joinTripAs } from "./support/planner";
import { createEmptyTrip, destination } from "./support/trips";

test("first and last day controls extend the trip", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Day range editor");
    const menus = page.getByRole("button", { name: /^Day actions for / });
    const before = page.getByRole("menuitem", { name: /^Add a day before / });
    const after = page.getByRole("menuitem", { name: /^Add a day after / });
    await menus.first().click();
    await expect(after).toHaveCount(0);
    await before.click();
    await expect(page.locator(".day-section")).toHaveCount(4);
    await menus.last().click();
    await expect(before).toHaveCount(0);
    await after.click();
    await expect(page.locator(".day-section")).toHaveCount(5);

    await expect
      .poll(async () => {
        const [stored] = await db.select().from(documents).where(eq(documents.name, id));
        if (!stored) return null;
        const document = new Y.Doc();
        Y.applyUpdate(document, new Uint8Array(stored.data));
        const snapshot = readTripDocument(document);
        document.destroy();
        return { startDate: snapshot.startDate, endDate: snapshot.endDate };
      })
      .toEqual({ startDate: "2027-04-09", endDate: "2027-04-13" });
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("trip settings change the date range without a fieldset border", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Date settings editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    await clickPlannerAction(page, "Trip settings");
    const settings = page.getByRole("dialog", { name: "Trip settings" });
    const startDate = settings.getByRole("textbox", { name: "Start", exact: true });
    const endDate = settings.getByRole("textbox", { name: "End", exact: true });
    await expect(startDate).toHaveValue("2027-04-10");
    await expect(endDate).toHaveValue("2027-04-12");
    await expect(settings.locator(".trip-date-range")).toHaveCSS("border-top-width", "0px");

    await startDate.fill("2027-04-09");
    await endDate.fill("2027-04-13");
    await settings.getByRole("button", { name: "Save settings" }).click();
    await expect(page.locator(".day-section")).toHaveCount(5);
    await expect
      .poll(async () => {
        const [stored] = await db.select().from(documents).where(eq(documents.name, id));
        if (!stored) return null;
        const document = new Y.Doc();
        Y.applyUpdate(document, new Uint8Array(stored.data));
        const snapshot = readTripDocument(document);
        document.destroy();
        return { startDate: snapshot.startDate, endDate: snapshot.endDate };
      })
      .toEqual({ startDate: "2027-04-09", endDate: "2027-04-13" });

    await page.reload();
    await clickPlannerAction(page, "Trip settings");
    await expect(settings.getByRole("textbox", { name: "Start", exact: true })).toHaveValue(
      "2027-04-09",
    );
    await expect(settings.getByRole("textbox", { name: "End", exact: true })).toHaveValue(
      "2027-04-13",
    );
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("settings save moves an excluded reservation to the inbox and changes currency", async ({
  page,
}) => {
  const id = await createEmptyTrip(
    [
      itemForCreate("reservation", "2027-04-10", {
        title: "Dinner",
        startTime: "18:00",
        place: { placeId: "reservation-settings" },
        reservation: { provider: "Restaurant", confirmation: "Table 7" },
      }),
    ],
    "2027-04-12",
    "USD",
  );
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Settings editor");
    page.on("dialog", (dialog) => void dialog.accept());
    await clickPlannerAction(page, "Trip settings");
    const settings = page.getByRole("dialog", { name: "Trip settings" });
    await settings.getByRole("textbox", { name: "Start", exact: true }).fill("2027-04-11");
    await settings.getByRole("textbox", { name: "End", exact: true }).fill("2027-04-13");
    await settings.getByRole("combobox", { name: "Trip currency: USD" }).click();
    await page
      .getByRole("listbox", { name: "Trip currency" })
      .getByRole("option", { name: "EUR" })
      .click();
    await settings.getByRole("button", { name: "Save settings" }).click();
    await expect(settings).toHaveCount(0);
    await expect(page.locator(".inbox-section .entry-select")).toHaveText("Dinner");
    await page.reload();
    await clickPlannerAction(page, "Trip settings");
    await expect(settings.getByRole("textbox", { name: "Start", exact: true })).toHaveValue(
      "2027-04-11",
    );
    await expect(settings.getByRole("textbox", { name: "End", exact: true })).toHaveValue(
      "2027-04-13",
    );
    await expect(settings.getByRole("combobox", { name: "Trip currency: EUR" })).toBeVisible();
    await settings.getByRole("button", { name: "Cancel" }).click();
    await page.locator(".inbox-section .entry-select").click();
    const editor = page.locator(".item-editor");
    await expect(editor.getByLabel("Start time")).toHaveValue("18:00");
    await expect(editor.getByLabel("Booking source")).toHaveValue("Restaurant");
    await expect(editor.getByLabel("Confirmation")).toHaveValue("Table 7");
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("deleting a day keeps its reservation in Places to visit from the calendar", async ({
  page,
}) => {
  const reservation = itemForCreate("reservation", "2027-04-10", {
    title: "Dinner",
    startTime: "18:00",
    place: destination,
    reservation: { provider: "Restaurant", confirmation: "Table 7" },
  });
  const id = await createEmptyTrip([reservation]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Reservation editor");
    page.once("dialog", (dialog) => dialog.accept());
    await page
      .getByRole("button", { name: /^Day actions for / })
      .first()
      .click();
    await page.getByRole("menuitem", { name: /^Delete day / }).click();
    await expect(page.locator(".day-section")).toHaveCount(2);
    await page.getByRole("button", { name: "Calendar", exact: true }).click();
    await page.getByRole("button", { name: "Places to visit", exact: true }).click();
    await expect(page.getByRole("button", { name: "Itinerary", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const row = page.locator(".inbox-section .entry-select");
    await expect(row).toHaveText("Dinner");
    await row.click();
    await expect(page.locator(".item-editor").getByLabel("Start time")).toHaveValue("18:00");
    await expect(page.locator(".item-editor").getByLabel("Confirmation")).toHaveValue("Table 7");
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("trip time zone and lodging edits reject missing times and allow shorter stays", async ({
  page,
}) => {
  const start = "2027-03-13";
  const end = "2027-03-15";
  const stay = itemForCreate("lodging", start, {
    title: "City hotel",
    place: destination,
    lodging: lodgingForDates(start, end, { "2027-03-14": "02:15" }),
  });
  const id = await createEmptyTrip([stay], end, "USD", start);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Lodging editor");
    await clickPlannerAction(page, "Trip settings");
    const settings = page.getByRole("dialog", { name: "Trip settings" });
    const zone = settings.getByLabel("Trip time zone");
    const save = settings.getByRole("button", { name: "Save settings" });
    await expect(zone).toHaveValue("Asia/Tokyo");
    await zone.fill("Unknown/City");
    await expect(save).toBeDisabled();
    await zone.fill("America/New_York");
    await save.click();
    await expect(settings.getByRole("alert")).toContainText("2027-03-14 02:15");
    await zone.fill("Asia/Tokyo");
    await settings.getByRole("button", { name: "Cancel" }).click();

    const firstNight = page.locator(`[data-day-id="${start}"] .lodging-boundary .entry-select`);
    const editor = page.locator(".item-editor");
    await firstNight.click();
    await editor.getByLabel("Leave at").fill("03:15");
    await page.getByRole("button", { name: "Close editor" }).click();
    await clickPlannerAction(page, "Trip settings");
    await zone.fill("America/New_York");
    await save.click();
    await expect(settings).toHaveCount(0);
    await firstNight.click();
    await editor.getByLabel("Leave at").fill("02:45");
    await expect(editor.getByRole("alert")).toContainText("02:45 does not exist");
    await page.getByRole("button", { name: "Close editor" }).click();
    await page.reload();
    await firstNight.click();
    await expect(editor.getByLabel("Leave at")).toHaveValue("03:15");
    await page.getByRole("button", { name: "Close editor" }).click();
    await page.locator("[data-day-tab]").last().click();
    const finalMorning = page.locator(`[data-day-id="${end}"] .lodging-boundary .entry-select`);
    await finalMorning.click();
    await editor.getByLabel("Check-out date").fill("2027-03-14");
    await expect(finalMorning).toHaveCount(0);
    await clickPlannerAction(page, "Trip settings");
    await expect(zone).toHaveValue("America/New_York");
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("trip time zone edits preserve remote settings and stop on a conflict", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor settings coverage runs once");
  const id = await createEmptyTrip([], "2027-04-12", "USD");
  const first = await browser.newPage();
  const second = await browser.newPage();
  try {
    await Promise.all([mockGoogle(first), mockGoogle(second)]);
    await Promise.all([first.goto(`/trips/${id}`), second.goto(`/trips/${id}`)]);
    await Promise.all([joinTripAs(first, "Zone editor"), joinTripAs(second, "Date editor")]);
    await Promise.all([
      clickPlannerAction(first, "Trip settings"),
      clickPlannerAction(second, "Trip settings"),
    ]);
    const local = first.getByRole("dialog", { name: "Trip settings" });
    const remote = second.getByRole("dialog", { name: "Trip settings" });
    await local.getByLabel("Trip time zone").fill("Europe/Paris");
    await remote.getByRole("textbox", { name: "End", exact: true }).fill("2027-04-13");
    await remote.getByRole("button", { name: "Save settings" }).click();
    await expect(local.getByRole("textbox", { name: "End", exact: true })).toHaveValue(
      "2027-04-13",
    );
    await local.getByRole("button", { name: "Save settings" }).click();
    await expect(local).toHaveCount(0);

    await clickPlannerAction(second, "Trip settings");
    await expect(remote.getByLabel("Trip time zone")).toHaveValue("Europe/Paris");
    await expect(remote.getByRole("textbox", { name: "End", exact: true })).toHaveValue(
      "2027-04-13",
    );
    await remote.getByLabel("Trip time zone").fill("Europe/Rome");
    await clickPlannerAction(first, "Trip settings");
    await local.getByLabel("Trip time zone").fill("America/New_York");
    await local.getByRole("button", { name: "Save settings" }).click();
    await expect(remote.getByRole("alert")).toContainText("Another editor changed the trip");
    await expect(remote.getByLabel("Trip time zone")).toHaveValue("Europe/Rome");
    await expect(remote.getByRole("button", { name: "Save settings" })).toBeDisabled();
  } finally {
    await Promise.all([first.close(), second.close()]);
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("the editor and calendar ask which repeated time to save", async ({ page }) => {
  const date = "2027-11-07";
  const stop = itemForCreate("place", date, { title: "Breakfast", startTime: "08:00" });
  const id = await createEmptyTrip([stop], date, "USD", date);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Clock editor");
    await clickPlannerAction(page, "Trip settings");
    const settings = page.getByRole("dialog", { name: "Trip settings" });
    await settings.getByLabel("Trip time zone").fill("America/New_York");
    await settings.getByRole("button", { name: "Save settings" }).click();
    await expect(settings).toHaveCount(0);

    const row = page.locator(".day-section .entry-select");
    const editor = page.locator(".item-editor");
    const choice = editor.getByRole("combobox", { name: /^Local time:/ });
    await row.click();
    await editor.getByLabel("Start time").fill("01:30");
    await expect(editor).toContainText("01:30 occurs twice");
    await choice.click();
    await page.getByRole("option", { name: "Later (UTC-05:00)" }).click();
    await page.getByRole("button", { name: "Close editor" }).click();
    await page.reload();
    await row.click();
    await expect(choice).toHaveAccessibleName("Local time: Later (UTC-05:00)");
    await page.getByRole("button", { name: "Close editor" }).click();

    await page.getByRole("button", { name: "Calendar", exact: true }).click();
    const block = page.locator(`[data-calendar-item-id="${stop.id}"]`).first();
    await block.click({ button: "right" });
    await page.getByRole("menuitem", { name: "15 minutes later" }).click();
    const prompt = page.getByRole("dialog", { name: "Local time" });
    await expect(prompt).toContainText("01:45 occurs twice");
    await prompt.getByRole("button", { name: "Earlier (UTC-04:00)" }).click();
    await page.getByRole("button", { name: "Itinerary", exact: true }).click();
    await row.click();
    await expect(editor.getByLabel("Start time")).toHaveValue("01:45");
    await expect(choice).toHaveAccessibleName("Local time: Earlier (UTC-04:00)");
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});
