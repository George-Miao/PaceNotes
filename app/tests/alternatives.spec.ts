import { expect, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import type { AlternativeChange } from "../src/features/trip/alternatives";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { mockGoogle } from "./support/google";
import { clickPlannerAction, joinTripAs, openMap } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

function googleRequests(page: Page) {
  return page.evaluate(() => {
    const scope = globalThis as typeof globalThis & {
      __pacenotesPlaceLookups?: string[];
      __pacenotesRoutedLegs?: number;
    };
    return {
      places: scope.__pacenotesPlaceLookups?.toSorted() ?? [],
      legs: scope.__pacenotesRoutedLegs ?? 0,
    };
  });
}

test("places and route legs are requested only for the options being used", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Google request accounting runs once");
  const day = "2027-04-10";
  const id = await createEmptyTrip(
    [
      itemForCreate("place", day, {
        id: "origin",
        title: "Start",
        place: { placeId: "cafe-anchor" },
      }),
      itemForCreate("place", day, { id: "visit", title: "Visit", place: { placeId: "museum" } }),
      itemForCreate("place", day, { id: "park", place: { placeId: "placement-portland" } }),
      itemForCreate("transport", day, {
        id: "train",
        title: "Train ride",
        transport: {
          mode: "train",
          customMode: "",
          from: { placeId: "no-detail-start" },
          to: { placeId: "no-detail-end" },
        },
      }),
      itemForCreate("place", day, {
        id: "meal",
        title: "Lunch stop",
        place: { placeId: "ramen-shop" },
      }),
      itemForCreate("place", day, { id: "finish", title: "Finish", place: { placeId: "cafe" } }),
      itemForCreate("place", null, { id: "idea", place: { placeId: "museum-anchor" } }),
    ],
    day,
    "JPY",
    day,
    [
      {
        kind: "create",
        id: "journey",
        name: "Journey",
        dayId: day,
        optionId: "detour",
        optionName: "Detour",
        itemIds: ["visit"],
      },
      { kind: "addOption", choiceId: "journey", optionId: "direct", name: "Direct" },
      { kind: "addOption", choiceId: "journey", optionId: "walk", name: "Walk" },
      { kind: "assign", optionId: "walk", itemId: "park" },
      { kind: "addOption", choiceId: "journey", optionId: "rail", name: "Rail" },
      { kind: "assign", optionId: "rail", itemId: "train" },
      {
        kind: "create",
        id: "lunch",
        name: "Lunch",
        parentOptionId: "rail",
        dayId: day,
        optionId: "packed",
        optionName: "Packed",
        itemIds: [],
      },
      { kind: "addOption", choiceId: "lunch", optionId: "eat", name: "Eat out" },
      { kind: "assign", optionId: "eat", itemId: "meal" },
    ],
  );
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Visitor");
    const section = page.locator(".day-section").first();
    const ready = section.locator(".transport-leg.state-ready");
    await expect(ready).toHaveCount(2);
    const initial = ["cafe", "cafe-anchor", "museum", "museum-anchor", "tokyo-e2e"];
    await clickPlannerAction(page, "Alternatives");
    const list = page.getByRole("dialog", { name: "Alternatives" });
    await expect(list.getByRole("heading", { name: "Journey" })).toBeVisible();
    // Direct only uses known endpoints. It must not trigger a shortcut route request.
    expect(await googleRequests(page)).toEqual({ places: initial, legs: 2 });

    await list
      .getByRole("region", { name: "Journey" })
      .getByRole("button", { name: "Manage options" })
      .click();
    const manager = page.getByRole("dialog", { name: "Journey" });
    await expect(manager.getByRole("region", { name: "Walk" })).toContainText("Test destination");
    const named = [...initial, "placement-portland"].sort();
    expect(await googleRequests(page)).toEqual({ places: named, legs: 2 });
    await page.keyboard.press("Escape");
    await expect(manager).toHaveCount(0);

    await section.getByRole("button", { name: "Journey: Detour" }).click();
    await page.getByRole("menuitem", { name: "Rail", exact: true }).click();
    await expect(section.getByText("Train ride", { exact: true })).toBeVisible();
    await expect(ready).toHaveCount(2);
    const visited = [...named, "no-detail-start", "no-detail-end"].sort();
    expect(await googleRequests(page)).toEqual({ places: visited, legs: 4 });
    await section.getByRole("button", { name: "Journey: Rail" }).click();
    await page.getByRole("menuitem", { name: "Detour", exact: true }).click();
    await expect(section.getByText("Visit", { exact: true })).toBeVisible();
    await expect(ready).toHaveCount(2);
    expect(await googleRequests(page)).toEqual({ places: visited, legs: 4 });

    await section.getByRole("button", { name: "Compare routes" }).click();
    const compare = page.getByRole("dialog", { name: "Compare routes" });
    await expect(compare.getByRole("columnheader")).toHaveCount(4);
    // The direct leg and two legs via the park are new. Lunch is not in these paths.
    await expect.poll(() => googleRequests(page)).toEqual({ places: visited, legs: 7 });
    await page.keyboard.press("Escape");
    await expect(compare).toHaveCount(0);

    await page.getByRole("button", { name: "Expenses", exact: true }).click();
    await page.getByRole("button", { name: "Add expense" }).click();
    const expense = page.getByRole("dialog", { name: "Add expense" });
    await expense.getByRole("combobox", { name: /^Itinerary item/ }).click();
    await expense.getByRole("option", { name: /Lunch stop/ }).click();
    await expect(expense.getByRole("combobox", { name: "Category: Food" })).toBeVisible();
    expect(await googleRequests(page)).toEqual({
      places: [...visited, "ramen-shop"].sort(),
      legs: 7,
    });
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("alternatives keep schedule edits local to the option and preserve another editor's view", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two live editors share the same trip");
  const day = "2027-04-10";
  const id = await createEmptyTrip(
    [
      itemForCreate("place", day, {
        id: "stop",
        title: "Station visit",
        place: { placeId: "museum" },
        startTime: "08:00",
      }),
    ],
    "2027-04-11",
    "JPY",
  );
  const second = await browser.newPage();
  try {
    await mockGoogle(second);
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Alice");
    const firstDay = page.locator(".day-section").first();
    await firstDay.getByRole("button", { name: /^Day actions for / }).click();
    await page.getByRole("menuitem", { name: "Alternative", exact: true }).click();
    const create = page.getByRole("dialog", { name: "Add alternative" });
    await create.getByLabel("Alternative name").fill("Departure");
    await create.getByLabel("First option name").fill("Early");
    await create.getByRole("checkbox", { name: /Station visit/ }).check();
    await create.getByRole("button", { name: "Create alternative" }).click();
    await page
      .getByRole("dialog", { name: "Departure" })
      .getByRole("button", { name: "Add option" })
      .click();
    const add = page.getByRole("dialog", { name: "Add option" });
    await add.getByLabel("Option name").fill("Late");
    await add.getByLabel("Option note").fill("**Sleep in**");
    await add.getByRole("button", { name: "Add option" }).click();
    await expect(firstDay.getByRole("button", { name: "Departure: Late" })).toBeVisible();
    await expect(firstDay.locator("strong").filter({ hasText: "Sleep in" })).toBeVisible();
    await expect(firstDay.locator(".itinerary-entry")).not.toContainText("Late");
    await firstDay.getByRole("button", { name: "Station visit", exact: true }).click();
    const editor = page.locator(".item-editor");
    await expect(editor).toContainText("Details are shared across options.");
    const scope = editor.getByRole("button", { name: "Schedule: Late" });
    await scope.click();
    const actions = page.getByRole("menu", { name: "Schedule: Late" });
    await expect(actions.getByRole("menuitem", { name: "Remove from this option" })).toBeVisible();
    page.once("dialog", (dialog) => dialog.dismiss());
    await actions.getByRole("menuitem", { name: "Delete everywhere" }).click();
    await expect(editor.getByLabel("Start time")).toHaveValue("08:00");
    await editor.getByLabel("Start time").fill("09:30");
    await editor.locator("textarea").fill("Meet at the gate");
    await expect(firstDay.locator(".itinerary-entry time")).toHaveText("09:30");
    await page.getByRole("button", { name: "Close editor" }).click();
    await second.goto(`/trips/${id}`);
    await joinTripAs(second, "Bob");
    const otherDay = second.locator(".day-section").first();
    await expect(otherDay.getByRole("button", { name: "Departure: Early" })).toBeVisible();
    await expect(otherDay.locator(".itinerary-entry time")).toHaveText("08:00");
    await expect(otherDay.locator(".itinerary-entry")).toContainText("Meet at the gate");
    await firstDay.getByRole("button", { name: "Select for trip" }).click();
    await expect(firstDay.getByRole("button", { name: "Selected for trip" })).toBeDisabled();
    await expect(second.getByText("Another editor selected a different route.")).toBeVisible();
    await expect(otherDay.locator(".itinerary-entry time")).toHaveText("08:00");
    await second.getByRole("button", { name: "Show route", exact: true }).click();
    await expect(otherDay.locator(".itinerary-entry time")).toHaveText("09:30");
    await second.reload();
    await expect(otherDay.getByRole("button", { name: "Departure: Late" })).toBeVisible();
    await second.getByRole("button", { name: "Calendar", exact: true }).click();
    const calendar = second.getByRole("region", { name: "Trip calendar" });
    await expect(calendar.locator('[data-calendar-item-id="stop"]')).toContainText("09:30");
    await expect(calendar.locator('[data-calendar-item-id="stop"]')).not.toContainText("Late");
    await expect(calendar.getByRole("button", { name: "Selected for trip" })).toBeDisabled();
    await calendar.getByRole("button", { name: "Departure: Late" }).click();
    await second.getByRole("menuitem", { name: "Early", exact: true }).click();
    await expect(calendar.locator('[data-calendar-item-id="stop"]')).toContainText("08:00");
    await expect(calendar.getByRole("button", { name: "Select for trip" })).toBeEnabled();
    await calendar.getByRole("button", { name: "Compare routes" }).click();
    const comparison = second.getByRole("dialog", { name: "Compare routes" });
    const visits = comparison.locator('[data-calendar-item-id="stop"]');
    await expect(visits).toHaveCount(2);
    const [early, late] = await visits.evaluateAll((blocks) =>
      blocks.map((block) => block.getBoundingClientRect().top),
    );
    expect(late).toBeGreaterThan(early ?? 0);
    await expect(
      comparison.getByRole("button", { name: "Route 2: Selected for trip" }),
    ).toBeDisabled();
    await comparison.getByRole("button", { name: "Route 1: Select for trip" }).click();
    await expect(
      comparison.getByRole("button", { name: "Route 1: Selected for trip" }),
    ).toBeDisabled();
    await expect(firstDay.getByRole("button", { name: "Select for trip" })).toBeEnabled();
    await second.keyboard.press("Escape");
    await expect(calendar.getByRole("button", { name: "Selected for trip" })).toBeDisabled();
    await expect(firstDay.locator(".itinerary-entry time")).toHaveText("09:30");
    await firstDay.locator(".itinerary-entry").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Remove from this option", exact: true }).click();
    await expect(firstDay.locator(".itinerary-entry")).toHaveCount(0);
    await expect(firstDay.getByRole("button", { name: "Departure: Late" })).toBeVisible();
    await clickPlannerAction(page, "Undo");
    await expect(firstDay.locator(".itinerary-entry time")).toHaveText("09:30");
  } finally {
    await second.close();
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("alternative expenses keep one date and a link even when the item is hidden", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Ledger integration runs once");
  const day = "2027-04-10";
  const end = "2027-04-11";
  const id = await createEmptyTrip(
    [itemForCreate("note", day, { id: "pass", title: "Train pass" })],
    end,
    "JPY",
    day,
    [
      {
        kind: "create",
        id: "travel",
        name: "Travel",
        dayId: day,
        optionId: "today",
        optionName: "Today",
        itemIds: ["pass"],
      },
      { kind: "addOption", choiceId: "travel", optionId: "later", name: "Tomorrow" },
      { kind: "assign", optionId: "later", itemId: "pass", fromOptionId: "today", dayId: end },
      { kind: "addOption", choiceId: "travel", optionId: "skip", name: "Skip" },
    ],
  );
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Alice");
    const firstDay = page.locator(".day-section").first();
    await firstDay.getByRole("button", { name: "Travel: Today" }).click();
    await expect(page.getByRole("menu", { name: "Travel" })).toContainText(`${day}, ${end}`);
    await page.getByRole("menuitem", { name: "Tomorrow", exact: true }).click();
    await page
      .locator(".day-section")
      .nth(1)
      .getByRole("button", { name: "Train pass", exact: true })
      .click();
    const amount = page.locator(".item-editor").getByRole("textbox", { name: "Amount" });
    await amount.fill("1200");
    await amount.press("Enter");
    await expect(page.getByRole("button", { name: "Clear cost" })).toBeVisible();
    await firstDay.getByRole("button", { name: "Travel: Tomorrow" }).click();
    await page.getByRole("menuitem", { name: "Skip", exact: true }).click();
    await expect(page.locator(".itinerary-entry")).toHaveCount(0);
    await page.getByRole("button", { name: "Expenses", exact: true }).click();
    const row = page.getByRole("listitem").filter({ hasText: "Train pass" });
    await expect(row).toHaveCount(1);
    await expect(row.locator("time")).toHaveAttribute("datetime", end);
    await row.locator(".text-button").click();
    await expect(firstDay.getByRole("button", { name: "Travel: Today" })).toBeVisible();
    await expect(page.locator(".item-editor")).toContainText("Train pass");
    await page.getByRole("button", { name: "Expenses", exact: true }).click();
    await expect(row.locator("time")).toHaveAttribute("datetime", end);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("a long alternatives list keeps the title and actions in view", async ({ page }) => {
  const day = "2027-04-10";
  const choices = Array.from(
    { length: 8 },
    (_, index): AlternativeChange => ({
      kind: "create",
      id: `choice-${index}`,
      name: `Stop ${index + 1}`,
      dayId: day,
      optionId: `option-${index}`,
      optionName: "Visit",
      itemIds: [],
    }),
  );
  const id = await createEmptyTrip([], day, null, day, choices);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Visitor");
    await clickPlannerAction(page, "Alternatives");
    const dialog = page.getByRole("dialog", { name: "Alternatives" });
    const last = dialog.getByRole("button", { name: "Compare routes" }).last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await expect(dialog.getByRole("heading", { name: "Stop 1" })).not.toBeInViewport();
    await expect(dialog.getByRole("heading", { name: "Alternatives" })).toBeInViewport();
    await expect(dialog.getByRole("button", { name: "Close dialog" })).toBeInViewport();
    const add = dialog.getByRole("button", { name: "Add alternative" });
    await expect(add).toBeInViewport({ ratio: 1 });
    await add.click();
    await expect(page.getByRole("dialog", { name: "Add alternative" })).toBeVisible();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("option actions stay with their route while the manager scrolls", async ({ page }) => {
  const day = "2027-04-10";
  const end = "2027-04-11";
  const id = await createEmptyTrip(
    [
      itemForCreate("note", day, { id: "walk", title: "Riverside" }),
      itemForCreate("note", end, { id: "lunch", title: "Park picnic" }),
    ],
    end,
    null,
    day,
    [
      {
        kind: "create",
        id: "outing",
        name: "Afternoon",
        dayId: day,
        optionId: "outdoors",
        optionName: "Outside",
        itemIds: ["walk", "lunch"],
      },
      ...Array.from(
        { length: 12 },
        (_, index): AlternativeChange => ({
          kind: "addOption",
          choiceId: "outing",
          optionId: `indoor-${index}`,
          name: `Gallery ${index + 1}`,
        }),
      ),
    ],
  );
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Visitor");
    const first = page.locator(".day-section").first();
    await first.getByRole("button", { name: "Manage options" }).click();
    const manager = page.getByRole("dialog", { name: "Afternoon" });
    const outside = manager.getByRole("region", { name: "Outside" });
    await expect(outside.getByRole("button", { name: "Selected for trip" })).toBeDisabled();
    await expect(outside.getByRole("button", { name: "Showing now" })).toBeDisabled();
    await expect(outside.getByRole("listitem").last().locator("time")).toHaveText(end);
    const last = manager.getByRole("region", { name: "Gallery 12" });
    const more = last.getByRole("button", { name: /More actions/ });
    await more.scrollIntoViewIfNeeded();
    await expect(manager.getByRole("button", { name: "Add option" })).toBeInViewport();
    await expect(manager.getByRole("button", { name: "Close dialog" })).toBeInViewport();
    expect(await manager.evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth)).toBe(0);
    const tools = manager.getByRole("button", { name: "More actions: Afternoon" });
    const triggerX = await tools.evaluate((button) => button.getBoundingClientRect().x);
    await tools.click();
    await expect(page.getByRole("menuitem", { name: "Rename alternative" })).toBeVisible();
    expect(await tools.evaluate((button) => button.getBoundingClientRect().x)).toBe(triggerX);
    await page.keyboard.press("Escape");
    await more.click();
    await page.getByRole("menuitem", { name: "Edit option" }).click();
    await expect(page.getByLabel("Option name", { exact: true })).toHaveValue("Gallery 12");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await last.getByRole("button", { name: "Select for trip" }).click();
    await expect(last.getByRole("button", { name: "Selected for trip" })).toBeDisabled();
    await outside.getByRole("button", { name: "Show route" }).click();
    await expect(first.getByRole("button", { name: "Afternoon: Outside" })).toBeVisible();
    await expect(first.getByRole("button", { name: "Select for trip" })).toBeEnabled();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("comparison scrolls across many routes with shared stops in view", async ({ page }) => {
  const day = "2027-04-10";
  const meeting = itemForCreate("place", day, {
    id: "meeting",
    title: "Meet at the station",
    place: { placeId: "cafe-anchor" },
    startTime: "13:00",
  });
  const visit = itemForCreate("place", day, {
    id: "visit",
    title: "Museum visit",
    place: { placeId: "museum" },
    startTime: "09:00",
  });
  const garden = itemForCreate("place", day, {
    id: "garden",
    place: { placeId: "museum-anchor" },
    startTime: "10:00",
  });
  const id = await createEmptyTrip([meeting, visit, garden], day, null, day, [
    {
      kind: "create",
      id: "trip",
      name: "Departure",
      dayId: day,
      optionId: "early",
      optionName: "Early",
      itemIds: ["visit"],
    },
    ...Array.from(
      { length: 20 },
      (_, index): AlternativeChange => ({
        kind: "addOption",
        choiceId: "trip",
        optionId: `train-${index}`,
        name: `Train ${index}`,
        ...(index < 19 ? { copyFromId: "early" } : {}),
      }),
    ),
    { kind: "assign", optionId: "train-19", itemId: "garden" },
  ]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Visitor");
    await page.getByRole("button", { name: "Compare routes" }).first().click();
    const compare = page.getByRole("dialog", { name: "Compare routes" });
    const table = compare.getByRole("table");
    const stop = table.locator('[data-calendar-item-id="meeting"]');
    await expect(stop).toHaveCount(1);
    await expect(stop.locator("strong")).toHaveText("Meet at the station");
    await expect(stop.locator("time")).toContainText("13:00");
    // Only the last route skips the museum. Earlier columns must not promise it to everyone.
    const visits = table.locator('[data-calendar-item-id="visit"]');
    await expect(visits.first()).toBeVisible();
    const firstWidth = await table
      .getByRole("columnheader")
      .first()
      .evaluate((el) => el.clientWidth);
    expect(await visits.first().evaluate((el) => el.clientWidth)).toBeLessThanOrEqual(firstWidth);
    const scroll = async (fraction: number) =>
      table.evaluate((el, fraction) => {
        const viewport = el.parentElement;
        if (!viewport) throw new Error("Missing calendar viewport");
        viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) * fraction;
        return viewport.scrollLeft;
      }, fraction);
    const lastStop = table.locator('[data-calendar-item-id="garden"]');
    await expect(lastStop).toHaveCount(0);
    await expect
      .poll(() => googleRequests(page))
      .toEqual({
        places: ["cafe-anchor", "museum", "tokyo-e2e"],
        legs: 1,
      });
    expect(await scroll(1)).toBeGreaterThan(0);
    await expect(table.getByRole("columnheader")).toHaveCount(21);
    await expect(lastStop).toContainText("Test destination");
    await expect
      .poll(() => googleRequests(page))
      .toEqual({
        places: ["cafe-anchor", "museum", "museum-anchor", "tokyo-e2e"],
        legs: 2,
      });
    await expect(visits).toHaveCount(20);
    await expect(stop).toHaveCount(1);
    for (const fraction of [0.47, 1, 0]) {
      await scroll(fraction);
      const visible = await stop.evaluate((block) => {
        const bounds = block.closest("table")?.parentElement?.getBoundingClientRect();
        const gutter = block.closest("tr")?.querySelector("[data-calendar-time-gutter]");
        if (!bounds || !gutter) return false;
        const left = gutter.getBoundingClientRect().right;
        return [...block.querySelectorAll("strong, time")].every((part) => {
          const box = part.getBoundingClientRect();
          return box.left >= left - 1 && box.right <= bounds.right + 1 && box.width > 0;
        });
      });
      expect(visible).toBe(true);
    }
    await expect(
      compare.getByRole("button", { name: "Route 1: Selected for trip" }),
    ).toBeDisabled();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("alternatives compare nested routes and export only the displayed stops", async ({ page }) => {
  const day = "2027-04-10";
  const end = "2027-04-11";
  const items = [
    itemForCreate("place", day, {
      id: "station",
      title: "Station",
      place: { placeId: "cafe-anchor" },
      startTime: "07:59",
    }),
    itemForCreate("place", day, {
      id: "castle",
      title: "Castle",
      place: { placeId: "museum" },
      startTime: "09:00",
    }),
    itemForCreate("note", day, { id: "lunch", title: "Station lunch" }),
    itemForCreate("place", day, {
      id: "onsen",
      title: "Onsen",
      place: { placeId: "cafe" },
      startTime: "13:00",
    }),
    itemForCreate("note", end, { id: "return", title: "Return trip" }),
  ];
  const id = await createEmptyTrip(items, end, null, day, [
    {
      kind: "create",
      id: "outbound",
      name: "Outbound",
      dayId: day,
      optionId: "early",
      optionName: "Early",
      itemIds: ["castle"],
    },
    {
      kind: "addOption",
      choiceId: "outbound",
      optionId: "direct",
      name: "Direct",
      note: "No detour",
    },
    {
      kind: "create",
      id: "meal",
      name: "Meal",
      dayId: day,
      parentOptionId: "direct",
      optionId: "eat",
      optionName: "Eat here",
      itemIds: ["lunch"],
    },
    { kind: "addOption", choiceId: "meal", optionId: "go", name: "Keep going" },
  ]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Visitor");
    await openMap(page);
    const section = page.locator(".day-section").first();
    const exported = section.getByRole("link", { name: "Open this day in Google Maps" });
    await expect(exported).toHaveAttribute("href", /museum/);
    await expect(section.getByText("Station lunch")).toHaveCount(0);
    await section.getByRole("button", { name: "Station", exact: true }).click();
    const editor = page.locator(".item-editor");
    await expect(editor).toBeVisible();
    await expect(editor).not.toContainText("All options");
    await page.getByRole("button", { name: "Close editor" }).click();
    await section.getByRole("button", { name: "Outbound: Early" }).click();
    await page.getByRole("menuitem", { name: "Direct", exact: true }).click();
    await expect(section.getByRole("button", { name: "Meal: Eat here" })).toBeVisible();
    await expect(section.locator(".entry-select")).toHaveText([
      "Station",
      "Station lunch",
      "Onsen",
    ]);
    await expect(exported).toHaveAttribute("href", /destination_place_id=cafe/);
    await expect(exported).not.toHaveAttribute("href", /museum/);
    await expect(page.locator(".map-number-marker")).toHaveCount(2);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (globalThis as typeof globalThis & { __pacenotesDashedTransportPolylines?: number })
              .__pacenotesDashedTransportPolylines ?? 0,
        ),
      )
      .toBeGreaterThan(0);
    const opaqueDashes = await page.evaluate(() => {
      const scope = globalThis as typeof globalThis & {
        __pacenotesPolylineOptions: Array<{ dashPath?: string; dashOpacity?: number }>;
      };
      return scope.__pacenotesPolylineOptions
        .filter((line) => line.dashPath)
        .every((line) => line.dashOpacity === 1);
    });
    expect(opaqueDashes).toBe(true);
    await section.getByRole("button", { name: "Compare routes" }).first().click();
    const compare = page.getByRole("dialog", { name: "Compare routes" });
    await expect(compare).toContainText("No detour");
    await expect(compare).toContainText("Castle");
    await expect(compare).not.toContainText("Keep going");
    await expect(compare).toContainText("Eat here");
    const onsen = compare.locator('[data-calendar-item-id="onsen"]');
    await expect(onsen).toHaveCount(1);
    await expect(onsen).toContainText("Onsen");
    await expect(compare.locator("[data-calendar-track] button")).toHaveCount(0);
    const span = await onsen.evaluate((block) => block.getBoundingClientRect().width);
    const headers = compare.getByRole("columnheader");
    const width = await headers.first().evaluate((cell) => cell.getBoundingClientRect().width);
    await expect(headers).toHaveCount(2);
    expect(span).toBeGreaterThan(width * 1.9);
    await expect(compare.getByRole("img", { name: "Depart", exact: true }).first()).toBeVisible();
    await expect(compare.getByRole("img", { name: "Total travel" }).first()).toBeVisible();

    const map = compare.locator(".map-canvas");
    const eyes = compare.getByRole("button", { name: /Show route \d+ on the map/ });
    await expect(eyes).toHaveCount(2);
    const lines = () =>
      map.locator(":scope > div").evaluate((canvas) => {
        type Line = { options: { path: { lat: number }[]; strokeWeight: number } };
        const { lines } = canvas as HTMLElement & { lines: Set<Line> };
        const widths = { direct: 0, castle: 0 };
        for (const { options } of lines) {
          const route = options.path.some((point) => point.lat === 36.001) ? "castle" : "direct";
          widths[route] = Math.max(widths[route], options.strokeWeight);
        }
        return widths;
      });
    await expect(map.getByRole("button", { name: "Castle" })).toBeVisible();
    await expect.poll(async () => (await lines()).castle).toBeGreaterThan(0);
    await expect.poll(async () => (await lines()).direct).toBeGreaterThan(0);
    const mouse = !test.info().project.use.hasTouch;
    if (mouse) {
      await compare.getByRole("heading", { name: "Compare routes" }).hover();
      const normal = await lines();
      await compare.getByRole("columnheader").nth(1).hover();
      await expect.poll(async () => (await lines()).castle).toBeGreaterThan(normal.castle);
      await compare.getByText("Early", { exact: true }).hover();
      await expect.poll(async () => (await lines()).castle).toBeGreaterThan(normal.castle);
      await headers.first().hover();
      await expect.poll(async () => (await lines()).direct).toBeGreaterThan(normal.direct);
      await expect.poll(async () => (await lines()).castle).toBe(normal.castle);
      await expect(map).toBeInViewport();
      await compare.getByRole("heading", { name: "Compare routes" }).hover();
      await expect.poll(lines).toEqual(normal);
    }
    if (!mouse) {
      await map.getByRole("button", { name: "Castle" }).tap();
      const details = page.getByRole("dialog", { name: "Place details" });
      await expect(details).toBeVisible();
      await expect
        .poll(() =>
          details.evaluate((panel) => {
            const rect = panel.getBoundingClientRect();
            return [rect.left, innerWidth - rect.right, innerHeight - rect.bottom];
          }),
        )
        .toEqual([0, 0, 0]);
      await details.getByRole("button", { name: "Close place details" }).tap();
      await expect(details).toHaveCount(0);
      await expect(compare).toBeVisible();
    }
    // Only the second route visits the castle.
    await eyes.nth(1).click();
    await expect(eyes.nth(1)).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => (await lines()).castle).toBe(0);
    await expect(map.getByRole("button", { name: "Castle" })).toHaveCount(0);
    await expect(compare.locator('[data-calendar-item-id="castle"]')).toBeVisible();
    await eyes.first().click();
    await expect.poll(lines).toEqual({ direct: 0, castle: 0 });
    await expect(map).toBeInViewport();
    await eyes.nth(1).click();
    await expect(eyes.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(map.getByRole("button", { name: "Castle" })).toBeVisible();
    await expect.poll(async () => (await lines()).castle).toBeGreaterThan(0);
    await expect(compare.getByRole("button", { name: "Itinerary", exact: true })).toHaveCount(0);
    await expect(eyes.first()).toHaveAttribute("aria-pressed", "false");
    await compare.getByRole("button", { name: "Route 1: Select for trip" }).click();
    await expect(
      compare.getByRole("button", { name: "Route 1: Selected for trip" }),
    ).toBeDisabled();
    await expect(compare.getByRole("button", { name: "Route 2: Select for trip" })).toBeEnabled();
    await expect(eyes.first()).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Escape");
    await expect(compare).toHaveCount(0);
    await section.getByRole("button", { name: "Compare routes" }).nth(1).click();
    await expect(compare.getByRole("table", { name: "Meal" })).toBeVisible();
    await expect(map.getByRole("button", { name: "Onsen" })).toBeVisible();
    await expect.poll(async () => (await lines()).direct).toBeGreaterThan(0);
    expect((await lines()).castle).toBe(0);
    // One main map and one comparison map, even after closing and opening another choice.
    expect(
      await page.evaluate(
        () =>
          (globalThis as typeof globalThis & { __pacenotesMapConstructions: number })
            .__pacenotesMapConstructions,
      ),
    ).toBe(2);
    await expect(headers).toHaveCount(2);
    await expect(compare).toContainText("Eat here");
    await expect(compare).toContainText("Keep going");
    await expect(compare).not.toContainText("Castle");
    await compare.getByRole("button", { name: "Route 2: Select for trip" }).click();
    await expect(
      compare.getByRole("button", { name: "Route 2: Selected for trip" }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(compare).toHaveCount(0);
    await expect(section.getByRole("button", { name: "Outbound: Direct" })).toBeVisible();
    await expect(section.getByRole("button", { name: "Meal: Keep going" })).toBeVisible();
    await expect(section.getByRole("button", { name: "Selected for trip" })).toHaveCount(2);
    await expect(section.locator(".entry-select")).toHaveText(["Station", "Onsen"]);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});
