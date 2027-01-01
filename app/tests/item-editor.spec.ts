import { expect, type Locator } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { db } from "../src/db/client";
import { documents, trips } from "../src/db/schema";
import { readTripDocument } from "../src/features/collaboration/document";
import { itemForCreate, lodgingForDates } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { addDayItem, clickPlannerAction, joinTripAs, openMap } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("a new close place changes its outgoing lodging route to walking", async ({ page }) => {
  const lodging = itemForCreate("lodging", "2027-04-10", {
    id: "nearby-lodging",
    title: "Nearby lodging",
    place: { placeId: "museum-anchor" },
    lodging: {
      startDate: "2027-04-10",
      endDate: "2027-04-11",
      confirmation: "",
      leaveTimes: { "2027-04-11": "08:00" },
    },
  });
  const id = await createEmptyTrip([lodging], "2027-04-11");
  const lodgingTravelMode = async () => {
    const [stored] = await db.select().from(documents).where(eq(documents.name, id));
    if (!stored) return null;
    const saved = new Y.Doc();
    Y.applyUpdate(saved, stored.data);
    const travelMode = readTripDocument(saved).items[lodging.id]?.travelMode ?? null;
    saved.destroy();
    return travelMode;
  };
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Walking route regression");
    await openMap(page);
    await page.getByRole("button", { name: "Map location: Museum", exact: true }).click();
    const details = page.getByRole("dialog", { name: "Place details", exact: true });
    await details.getByRole("button", { name: "Add to trip" }).click();

    await expect.poll(lodgingTravelMode).toBe("WALKING");
    await expect(
      page
        .locator('[data-day-id="2027-04-10"]')
        .getByRole("combobox", { name: "Travel mode: Walk" }),
    ).toBeVisible();
  } finally {
    if (!page.isClosed()) await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("lodging entries use a select cursor rather than a drag cursor", async ({ page }) => {
  const lodging = itemForCreate("lodging", "2027-04-10", {
    id: "cursor-lodging",
    title: "Lodging",
    place: { placeId: "museum-anchor" },
    lodging: {
      startDate: "2027-04-10",
      endDate: "2027-04-11",
      confirmation: "",
      leaveTimes: { "2027-04-11": "09:00" },
    },
  });
  const id = await createEmptyTrip([lodging], "2027-04-11");
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Cursor editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    for (const day of ["2027-04-10", "2027-04-11"]) {
      await expect(
        page.locator(`[data-day-id="${day}"] .lodging-boundary .entry-select`),
      ).toHaveCSS("cursor", "pointer");
    }
  } finally {
    if (!page.isClosed()) await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("lodging booking details are shared across the stay and control its confirmed badge", async ({
  page,
}) => {
  const start = "2027-04-10";
  const end = "2027-04-11";
  const stay = itemForCreate("lodging", start, {
    title: "City hotel",
    place: { placeId: "museum-anchor" },
    lodging: lodgingForDates(start, end),
    reservation: { provider: "Hotel", confirmation: "A17" },
  });
  const id = await createEmptyTrip([stay], end);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Hotel guest");
    const entries = page.locator(".lodging-boundary");
    const editor = page.locator(".item-editor");
    const badges = entries.getByText("Confirmed", { exact: true });
    await expect(badges).toHaveCount(2);
    await entries.first().locator(".entry-select").click();
    await expect(editor.getByLabel("Confirmation")).toHaveValue("A17");
    await editor.getByLabel("Booking source").fill("Hotel direct");
    await editor.getByLabel("Confirmation").clear();
    await expect(badges).toHaveCount(0);
    await page.getByRole("button", { name: "Close editor" }).click();
    await expect(editor).toHaveCount(0);

    await entries.last().locator(".entry-select").click();
    await expect(editor.getByLabel("Booking source")).toHaveValue("Hotel direct");
    await expect(editor.getByLabel("Confirmation")).toHaveValue("");
    await editor.getByLabel("Confirmation").fill("B24");
    await expect(badges).toHaveCount(2);
    await page.getByRole("button", { name: "Close editor" }).click();
    await expect(editor).toHaveCount(0);
    await entries.first().locator(".entry-select").click();
    await expect(editor.getByLabel("Confirmation")).toHaveValue("B24");
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("switching entries collapses the previous editor while the next one expands", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Only wide layouts have inline editors");
  const day = "2027-04-10";
  const id = await createEmptyTrip(
    ["Museum", "Lunch"].map((title) => itemForCreate("note", day, { title })),
  );
  try {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Editor");
    const cards = page.locator(".itinerary-unit");
    const first = cards.nth(0);
    const second = cards.nth(1);
    await first.locator(".entry-select").click();
    await expect(first.locator(".item-editor")).toHaveCSS("opacity", "1");
    await first.locator(".item-editor textarea").fill("Keep this edit");

    const height = (card: Locator) => card.evaluate((unit) => unit.getBoundingClientRect().height);
    for (const [from, to] of [
      [first, second],
      [second, first],
    ] as const) {
      const before = await height(from);
      const closed = await height(to);
      await to.locator(".entry-select").evaluate(async (button: HTMLButtonElement) => {
        button.click();
        await Promise.resolve();
        for (const panel of document.querySelectorAll(".item-editor")) {
          for (const animation of panel.getAnimations()) {
            animation.pause();
            animation.currentTime = Number(animation.effect?.getComputedTiming().endTime) / 2;
          }
        }
      });
      await expect(to.getByRole("button", { name: "Close editor" })).toBeFocused();
      await expect(page.getByRole("button", { name: "Close editor" })).toHaveCount(1);
      const shrinking = await height(from);
      const growing = await height(to);
      await page.locator(".item-editor").evaluateAll((panels) => {
        for (const panel of panels) {
          for (const animation of panel.getAnimations()) animation.play();
        }
      });
      await expect(from.locator(".item-editor")).toHaveCount(0);
      await expect(to.locator(".item-editor")).toHaveCSS("opacity", "1");
      expect(shrinking).toBeLessThan(before);
      expect(shrinking).toBeGreaterThan(await height(from));
      expect(growing).toBeGreaterThan(closed);
      expect(growing).toBeLessThan(await height(to));
    }
    await expect(first.locator(".item-editor .markdown-preview")).toHaveText("Keep this edit");
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("opening a tall editor and switching entries keeps the clicked card in place", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Only wide layouts have inline editors");
  const day = "2027-04-10";
  const stay = itemForCreate("lodging", day, {
    title: "Overnight stay",
    place: { placeId: "museum-anchor" },
    lodging: lodgingForDates(day, "2027-04-11"),
  });
  const notes = (date: string) =>
    Array.from({ length: 20 }, (_, i) => itemForCreate("note", date, { title: `Stop ${i}` }));
  const id = await createEmptyTrip([...notes(day), stay, ...notes("2027-04-11")]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Inline guest");
    const hotel = page.locator(".lodging-boundary").first();
    const next = page.locator('[data-day-id="2027-04-11"] .itinerary-entry').nth(3);
    await expect(hotel).toBeVisible();
    for (const entry of [hotel, next]) {
      const before = await entry.evaluate((card) => {
        const panel = card.closest(".planner-scroll");
        if (!panel) throw new Error("Missing itinerary panel");
        panel.scrollTop +=
          card.getBoundingClientRect().top -
          panel.getBoundingClientRect().top -
          panel.clientHeight / 3;
        return card.getBoundingClientRect().top;
      });
      await entry.locator(".entry-select").click();
      const editor = page.locator(".item-editor:not([inert])");
      await expect(editor.getByRole("button", { name: "Close editor" })).toBeFocused();
      await expect(editor).toHaveCSS("opacity", "1");
      await expect(entry).toBeInViewport({ ratio: 1 });
      const after = await entry.evaluate((card) => card.getBoundingClientRect().top);
      expect(Math.abs(after - before)).toBeLessThan(1);
    }

    await hotel.evaluate((card) => card.scrollIntoView({ block: "end" }));
    await hotel.locator(".entry-select").click();
    const editor = page.locator(".item-editor:not([inert])");
    const close = editor.getByRole("button", { name: "Close editor" });
    await expect(close).toBeFocused();
    await expect(editor).toHaveCSS("opacity", "1");
    await expect(hotel).toBeInViewport({ ratio: 1 });
    await expect(close).toBeInViewport({ ratio: 1 });
    const spaceBelow = await close.evaluate((button) => {
      const panel = button.closest(".planner-scroll");
      if (!panel) throw new Error("Missing itinerary panel");
      return panel.getBoundingClientRect().bottom - button.getBoundingClientRect().bottom;
    });
    expect(spaceBelow).toBeLessThan(12);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("selected places and item edits save automatically", async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === "mobile";
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Place editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    await addDayItem(page, "place");
    await page.locator("gmp-place-autocomplete").evaluate((element) => {
      element.dispatchEvent(
        Object.assign(new Event("gmp-select"), {
          placePrediction: {
            toPlace: () => ({
              id: "selected-place",
              displayName: "Test destination",
              location: { lat: () => 35.6762, lng: () => 139.6503 },
              fetchFields: async () => {},
            }),
          },
        }),
      );
    });
    await expect(page.locator(".itinerary-entry")).toHaveCount(1);
    const row = page.locator(".itinerary-entry");
    await expect(row).toHaveCount(1);
    await expect(row.locator(".entry-select")).toHaveText("Test destination");
    const lookups = await page.evaluate(
      () =>
        (globalThis as typeof globalThis & { __pacenotesPlaceLookups: string[] })
          .__pacenotesPlaceLookups,
    );
    expect(lookups).not.toContain("selected-place");
    expect(lookups.filter((id) => id === "tokyo-e2e")).toHaveLength(1);
    await expect(page.locator(".map-panel")).toHaveCount(0);
    const entrySelect = row.locator(".entry-select");
    await expect(entrySelect.locator("svg")).toBeVisible();
    const offset = await row.evaluate((entry) => {
      const center = (element: Element) => {
        const rect = element.getBoundingClientRect();
        return rect.top + rect.height / 2;
      };
      const title = entry.querySelector(".entry-select span");
      const icon = entry.querySelector(".entry-select svg");
      if (!title || !icon) throw new Error("Missing place title or icon");
      const middle = center(entry);
      return Math.max(Math.abs(center(title) - middle), Math.abs(center(icon) - middle));
    });
    expect(offset).toBeLessThan(0.5);
    await entrySelect.focus();
    await entrySelect.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(entrySelect).toBeFocused();
    expect(
      await row.evaluate((entry) => {
        const title = entry.querySelector(".entry-select");
        if (!(title instanceof HTMLElement)) throw new Error("The entry title is missing");
        return {
          entryOutline: getComputedStyle(entry).outlineStyle,
          titleOutline: getComputedStyle(title).outlineStyle,
        };
      }),
    ).toEqual({
      entryOutline: "solid",
      titleOutline: "none",
    });
    await expect(page.locator(".place-search")).toHaveCount(0);
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await expect(row.getByRole("button", { name: /Edit .* label/ })).toHaveCount(0);
    await row.click({ position: { x: 8, y: 8 } });
    const editor = page.locator(".item-editor");
    await expect(editor).toBeVisible();
    await expect(editor.getByRole("img", { name: "Markdown supported" })).toBeVisible();
    await expect(editor.getByRole("img", { name: "Markdown supported" })).toHaveText("");
    await expect(editor.getByText("Place", { exact: true })).toHaveCount(0);
    const changePlace = editor.getByRole("button", { name: "Change Place", exact: true });
    const editTitle = editor.getByRole("button", { name: "Edit Test destination label" });
    await expect(changePlace).toBeVisible();
    const editBox = await editTitle.boundingBox();
    const changeBox = await changePlace.boundingBox();
    expect(editBox && changeBox && editBox.x < changeBox.x).toBe(true);
    expect(editBox?.width).toBeLessThanOrEqual(24);
    expect(editBox?.height).toBeLessThanOrEqual(24);
    expect((changeBox?.x ?? 0) - ((editBox?.x ?? 0) + (editBox?.width ?? 0))).toBeGreaterThan(16);
    expect(
      await row.evaluate(
        (entry) =>
          !!entry.nextElementSibling?.classList.contains("item-editor") &&
          getComputedStyle(entry.nextElementSibling).position !== "sticky",
      ),
    ).toBe(!mobile);
    await changePlace.click();
    const editPlaceSearch = editor.locator("gmp-place-autocomplete");
    await expect(editPlaceSearch).toBeVisible();
    const placeFieldGeometry = await editor.evaluate((element) => {
      const picker = element.querySelector("gmp-place-autocomplete");
      const panel = picker?.closest(".place-picker")?.parentElement;
      const close = (element.closest('[role="dialog"]') ?? element).querySelector(
        '[aria-label="Close editor"]',
      );
      if (!picker || !panel || !close) throw new Error("Missing editor place field");
      return {
        panelPosition: getComputedStyle(panel).position,
        pickerRight: picker.getBoundingClientRect().right,
        editorRight: element.getBoundingClientRect().right,
        closeBottom: close.getBoundingClientRect().bottom,
        pickerTop: picker.getBoundingClientRect().top,
      };
    });
    expect(placeFieldGeometry.panelPosition).not.toBe("absolute");
    expect(placeFieldGeometry.pickerRight).toBeLessThanOrEqual(placeFieldGeometry.editorRight + 1);
    expect(placeFieldGeometry.closeBottom).toBeLessThanOrEqual(placeFieldGeometry.pickerTop);
    await changePlace.click();
    const details = page.getByRole("dialog", { name: "Place details", exact: true });
    await expect(page.locator(".map-panel")).toHaveCount(0);
    if (mobile) await expect(details).toBeVisible();
    else await expect(details).toHaveCount(0);
    await expect(editor.locator("gmp-place-details")).toHaveCount(0);
    await expect(editor.getByRole("heading", { name: "Test destination" })).toBeVisible();
    await editor.getByRole("button", { name: "Edit Test destination label" }).click();
    const label = editor.getByRole("textbox", { name: "Itinerary label" });
    await expect(label).toHaveValue("Test destination");
    const editingTitleBox = await label.boundingBox();
    const editingPlaceBox = await changePlace.boundingBox();
    expect(
      Math.abs(
        (editingTitleBox?.y ?? 0) +
          (editingTitleBox?.height ?? 0) / 2 -
          ((editingPlaceBox?.y ?? 0) + (editingPlaceBox?.height ?? 0) / 2),
      ),
    ).toBeLessThan(2);
    await label.press("Enter");
    await editor.getByRole("button", { name: "Edit Test destination label" }).click();
    const longTitle = "W".repeat(300);
    await label.fill(longTitle);
    await label.press("Enter");
    expect(
      await editor.evaluate(
        (element) =>
          element.scrollWidth <= element.clientWidth + 1 &&
          element.getBoundingClientRect().right <=
            (element.parentElement?.getBoundingClientRect().right ?? Number.POSITIVE_INFINITY) + 1,
      ),
    ).toBe(true);
    const centers = await editor.locator(".section-heading button").evaluateAll((buttons) =>
      buttons.map((button) => {
        const { top, height } = button.getBoundingClientRect();
        return top + height / 2;
      }),
    );
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2);
    await editor.getByRole("button", { name: `Edit ${longTitle} label` }).click();
    await label.fill("Meeting point");
    await label.press("Enter");
    await expect(row.locator(".entry-select")).toHaveText("Meeting point");

    await editor.locator("textarea").fill("Bring tickets");
    await expect(editor).toBeVisible();
    await page.getByRole("button", { name: "Close editor" }).click();
    await expect(editor).toHaveCount(0);
    await expect(row).toContainText("Bring tickets");
    await expect(details).toHaveCount(0);
    await page.locator(".date-tabs [data-day-tab]").nth(1).click();
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await page.locator(".date-tabs [data-day-tab]").nth(0).click();
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await expect(row.getByRole("button", { name: /^Reorder / })).toHaveCount(0);
    const detailsPosition = await row
      .getByText("Bring tickets", { exact: true })
      .evaluate((element) => {
        const card = element.closest(".itinerary-entry");
        if (!card) throw new Error("The item details have no entry");
        const bounds = element.getBoundingClientRect();
        const entry = card.getBoundingClientRect();
        return {
          x: bounds.x - entry.x + bounds.width / 2,
          y: bounds.y - entry.y + bounds.height / 2,
        };
      });
    await row.click({ position: detailsPosition });
    await expect(page.locator(".item-editor")).toBeVisible();
    await page.waitForTimeout(550);
    await editor.getByRole("button", { name: "Edit Meeting point label" }).click();
    await label.fill("Updated by autosave");
    await label.press("Escape");
    await expect(row.locator(".entry-select")).toHaveText("Updated by autosave");
    await page.waitForTimeout(550);
    await clickPlannerAction(page, "Undo");
    await expect(row.locator(".entry-select")).toHaveText("Meeting point");
    await editor.getByRole("button", { name: "Edit Meeting point label" }).click();
    await label.fill("");
    await label.press("Enter");
    await expect(row.locator(".entry-select")).toHaveText("Test destination");
    await expect
      .poll(async () => {
        const [stored] = await db.select().from(documents).where(eq(documents.name, id));
        if (!stored) return null;
        const saved = new Y.Doc();
        Y.applyUpdate(saved, stored.data);
        const item = Object.values(readTripDocument(saved).items).find(
          (item) => item.place?.placeId === "selected-place",
        );
        saved.destroy();
        return item;
      })
      .toMatchObject({
        title: "",
        details: "Bring tickets",
        place: { placeId: "selected-place" },
      });
    await page.reload();
    await expect(row.locator(".entry-select")).toHaveText("Test destination");
    await addDayItem(page, "note");
    await row.first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move Test destination down", exact: true }).click();
    await expect(row.nth(1).locator(".entry-select")).toHaveText("Test destination");
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await row.nth(1).locator(".entry-select").press("Shift+F10");
    await page.getByRole("menuitem", { name: "Move Test destination up", exact: true }).click();
    await expect(row.nth(0).locator(".entry-select")).toHaveText("Test destination");
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await row.nth(1).click({ position: { x: 8, y: 8 } });
    await expect(editor.getByRole("heading", { name: "New note" })).toBeVisible();
    if (mobile) await page.getByRole("button", { name: "Close editor" }).click();
    page.once("dialog", (dialog) => dialog.accept());
    await row.nth(1).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await expect(row).toHaveCount(1);
    await expect(row.nth(0).locator(".entry-select")).toHaveText("Test destination");
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await row.nth(0).click({ position: { x: 8, y: 8 } });
    await page.reload();
    await openMap(page);
    const map = page.getByRole("button", { name: "Map", exact: true });
    await map.click();
    const scheduledPlace = row.nth(0);
    await scheduledPlace.click({ position: { x: 8, y: 8 } });
    await expect(editor.getByRole("heading", { name: "Test destination" })).toBeVisible();
    await expect(map).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".map-panel")).toHaveCount(0);
    await openMap(page);
    await expect(details).toBeVisible();
    await page.getByRole("button", { name: "Map location: Cafe", exact: true }).click();
    await expect(page.locator(".item-editor")).toHaveCount(0);
    await expect(details).toBeVisible();
    await expect(details.getByRole("heading", { name: "Corner Cafe" })).toBeVisible();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("deleting a day cancels its pending place addition", async ({ page }) => {
  const dayId = "2027-04-10";
  const id = await createEmptyTrip([
    itemForCreate("place", dayId, {
      title: "Existing place",
      place: { placeId: "museum" },
    }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Day editor");
    const firstDay = page.locator(".day-section").first();
    await expect(firstDay.locator(".entry-select")).toHaveText("Existing place");
    await addDayItem(page, "place");
    await page.locator("gmp-place-autocomplete").evaluate((element) => {
      element.dispatchEvent(
        Object.assign(new Event("gmp-select"), {
          placePrediction: {
            toPlace: () => ({
              id: "late-place",
              location: { lat: () => 35.6762, lng: () => 139.6503 },
              fetchFields: async () => {
                const { promise, resolve } = Promise.withResolvers<void>();
                setTimeout(resolve, 500);
                await promise;
              },
            }),
          },
        }),
      );
    });
    page.once("dialog", (dialog) => dialog.accept());
    await firstDay.getByRole("button", { name: /^Day actions for / }).click();
    await page.getByRole("menuitem", { name: /^Delete day / }).click();
    await expect(page.locator(".day-section")).toHaveCount(2);
    await expect(page.locator(".place-search")).toHaveCount(0);
    await page.waitForTimeout(1_000);
    const [stored] = await db.select().from(documents).where(eq(documents.name, id));
    if (!stored) throw new Error("Missing test document");
    const saved = new Y.Doc();
    Y.applyUpdate(saved, stored.data);
    const candidate = Object.values(readTripDocument(saved).items).find(
      (item) => item.place?.placeId === "late-place",
    );
    saved.destroy();
    expect(candidate).toBeUndefined();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("schedule warnings stay on one line", async ({ page }) => {
  const dayId = "2027-04-10";
  const id = await createEmptyTrip([
    itemForCreate("place", dayId, {
      title: "First stop",
      place: { placeId: "warning-first" },
      startTime: "09:00",
      durationMinutes: 60,
    }),
    itemForCreate("place", dayId, {
      title: "Second stop",
      place: { placeId: "warning-second" },
      startTime: "09:30",
      durationMinutes: 60,
    }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Warning editor");

    const warning = page.locator(".schedule-warning");
    await expect(warning).toHaveText(
      "Overlaps First stop. Travel from First stop cannot finish before this start time.",
    );
    await expect(warning).toHaveCSS("white-space", "nowrap");
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("auto placement includes the day's lodging destination", async ({ page }) => {
  const dayId = "2027-04-10";
  const id = await createEmptyTrip([
    itemForCreate("place", dayId, {
      id: "portland",
      title: "Portland",
      place: { placeId: "placement-portland" },
      startTime: "13:00",
      durationMinutes: 60,
    }),
    itemForCreate("lodging", dayId, {
      id: "ellsworth",
      title: "Ellsworth",
      place: { placeId: "placement-ellsworth" },
      lodging: lodgingForDates(dayId, "2027-04-11"),
      durationMinutes: 0,
    }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Placement editor");
    await addDayItem(page, "place");
    await page.locator("gmp-place-autocomplete").evaluate((element) => {
      element.dispatchEvent(
        Object.assign(new Event("gmp-select"), {
          placePrediction: {
            toPlace: () => ({
              id: "placement-camden",
              displayName: "Test destination",
              location: { lat: () => 3, lng: () => 0 },
              fetchFields: async () => {},
            }),
          },
        }),
      );
    });

    await expect(page.locator(".day-section").first().locator(".entry-select")).toHaveText([
      "Portland",
      "Test destination",
      "Ellsworth",
    ]);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("notes show formatting until edited and keep the original Markdown", async ({ page }) => {
  const day = "2027-04-10";
  const details = "Meet **outside** [the station][map].\n\n[map]: https://example.org/";
  const id = await createEmptyTrip([
    itemForCreate("place", day, { title: "Station", place: { placeId: "station" }, details }),
    itemForCreate("note", day, { title: "Meeting point", details }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Note editor");
    const editor = page.locator(".item-editor");
    for (const name of ["Station", "Meeting point"]) {
      const select = page.getByRole("button", { name, exact: true });
      const card = page.locator(".itinerary-entry").filter({ has: select });
      await expect(card.locator("small strong")).toHaveText("outside");
      await expect(card.locator("small")).toHaveText("Meet outside the station.");
      await expect(card.getByRole("link")).toHaveCount(0);
      await card.locator(".entry-select").click();
      await expect(editor.getByRole("link", { name: "the station" })).toHaveAttribute(
        "href",
        "https://example.org/",
      );
      await expect(editor.locator("textarea")).toHaveCount(0);
      await editor.getByRole("button", { name: "Edit", exact: true }).click();
      const notes = editor.getByRole("textbox", { name: "Notes" });
      await expect(notes).toHaveValue(details);
      await notes.fill("Use the *west* exit.\n\n- [x] Booked");
      await editor.getByRole("button", { name: "Preview" }).click();
      await expect(editor.locator(".markdown-preview em")).toHaveText("west");
      await expect(editor.locator(".markdown-preview input")).toBeChecked();
      await page.getByRole("button", { name: "Close editor" }).click();
      await expect(editor).toHaveCount(0);
      await expect(card.locator("small em")).toHaveText("west");
    }
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("note images are only requested on demand, without a referrer", async ({ page }) => {
  const image = "https://example.org/entrance.svg";
  const details = `![Entrance](${image}) [![Map](https://example.org/map.svg)](https://example.org/)`;
  const id = await createEmptyTrip([
    itemForCreate("note", "2027-04-10", { title: "Gate", details }),
  ]);
  try {
    const requests: string[] = [];
    await page.route("https://example.org/**", async (route) => {
      requests.push(route.request().url());
      await route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>',
      });
    });
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Image reader");
    await expect(page.locator(".entry-copy small")).toHaveText("Entrance Map");
    await page.locator(".entry-select").click();
    const preview = page.locator(".item-editor .markdown-preview");
    await expect(preview.getByRole("link", { name: "Map" })).toBeVisible();
    const load = preview.getByRole("button", { name: "Load image" });
    await expect(load).toBeVisible();
    await expect(preview.locator("img")).toHaveCount(0);
    expect(requests).toEqual([]);
    const requested = page.waitForRequest(image);
    await load.click();
    expect((await requested).headers().referer).toBeUndefined();
    await expect(preview.getByRole("img", { name: "Entrance" })).toBeVisible();
    expect(requests).toEqual([image]);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("small screens share a flush drawer between place details and entry editing", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Small-screen layout");
  const day = "2027-04-10";
  const id = await createEmptyTrip([
    itemForCreate("place", day, {
      title: "Museum",
      place: { placeId: "museum" },
      startTime: "10:00",
    }),
    itemForCreate("note", day, { title: "Pack lunch" }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Traveller");
    const drawer = page.getByRole("dialog");
    const edit = drawer.getByRole("tab", { name: "Edit", exact: true });
    const close = drawer.getByRole("button", { name: "Close editor" });
    const entries = page.locator(".itinerary-unit");
    const gap = () =>
      entries.evaluateAll(([a, b]) => {
        if (!a || !b) throw new Error("Missing entries");
        return b.getBoundingClientRect().top - a.getBoundingClientRect().bottom;
      });
    const before = await gap();
    await entries.getByRole("button", { name: "Museum", exact: true }).tap();
    await expect(edit).toHaveAttribute("aria-selected", "true");
    await expect(close).toBeFocused();
    await expect(page.locator(".planner-scroll .item-editor")).toHaveCount(0);
    expect(await gap()).toBeCloseTo(before, 0);
    await expect
      .poll(() =>
        drawer.evaluate((element) => {
          const { left, right, bottom } = element.getBoundingClientRect();
          return [left, innerWidth - right, innerHeight - bottom].map(Math.round);
        }),
      )
      .toEqual([0, 0, 0]);
    const notes = drawer.getByRole("textbox", { name: "Notes" });
    await notes.fill("Buy tickets");
    await drawer.getByRole("tab").first().tap();
    await expect(drawer.getByRole("heading", { name: "City Museum" })).toBeVisible();
    await edit.tap();
    await expect(notes).toHaveValue("Buy tickets");
    await close.tap();
    await expect(drawer).toHaveCount(0);
    await expect(entries.first()).toContainText("Buy tickets");
    await expect(page.locator(".map-panel")).toHaveCount(0);
    await entries.getByRole("button", { name: "Pack lunch", exact: true }).tap();
    await expect(drawer.getByRole("tab")).toHaveCount(1);
    await expect(edit).toHaveAttribute("aria-selected", "true");
    await expect(drawer.getByRole("heading", { name: "Pack lunch" })).toBeVisible();
    const grip = drawer.getByRole("button", { name: "Resize panel" });
    const form = drawer.locator(".item-editor");
    const formHeight = await form.evaluate((element) => element.offsetHeight);
    const height = () => drawer.evaluate((element) => element.offsetHeight);
    const compact = await height();
    const limit = await drawer.evaluate((element) =>
      parseFloat(getComputedStyle(element).maxHeight),
    );
    const bounds = await grip.boundingBox();
    if (!bounds) throw new Error("Missing drawer grip");
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: 10 }],
    });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
    await expect.poll(height).toBe(Math.round(limit));
    expect(await height()).toBeGreaterThan(compact + 40);
    expect(await form.evaluate((element) => element.offsetHeight)).toBe(formHeight);
    await grip.press("Enter");
    await expect.poll(height).toBe(compact);
    await page.setViewportSize({ width: 1024, height: 760 });
    await expect(drawer).toHaveCount(0);
    await expect(entries.last().locator(".item-editor")).toBeVisible();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("item editors expand inline and collapse with the list", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Only wide layouts have inline editors");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Inline editor");
    await addDayItem(page, "note");
    await addDayItem(page, "note");
    const entries = page.locator(".day-section").first().locator(".itinerary-entry");
    await expect(entries).toHaveCount(2);
    const entryGap = () =>
      entries.evaluateAll(([first, second]) => {
        if (!first || !second) throw new Error("Missing itinerary entries");
        return second.getBoundingClientRect().top - first.getBoundingClientRect().bottom;
      });
    const editor = page.locator(".item-editor");
    // Seek instead of racing the compositor on a busy browser.
    const midpointGap = async (control: Locator) => {
      await control.evaluate(async (button: HTMLButtonElement) => {
        const unit = button.closest(".itinerary-unit");
        button.click();
        await Promise.resolve();
        const panel = unit?.querySelector(".item-editor");
        if (!panel) throw new Error("Missing inline editor");
        for (const animation of panel.getAnimations()) {
          animation.pause();
          animation.currentTime = Number(animation.effect?.getComputedTiming().endTime) / 2;
        }
      });
      const gap = await entryGap();
      await editor.evaluate((panel) => {
        for (const animation of panel.getAnimations()) animation.play();
      });
      return gap;
    };
    const gapBefore = await entryGap();
    const opening = await midpointGap(entries.first().locator(".entry-select"));
    await expect(editor).toBeVisible();
    expect(
      await entries
        .nth(0)
        .evaluate((entry) => entry.nextElementSibling?.classList.contains("item-editor")),
    ).toBe(true);
    const close = editor.getByRole("button", { name: "Close editor" });
    await expect(close).toBeVisible();
    await expect(editor).toHaveCSS("opacity", "1");
    const editorHeight = await editor.evaluate((element) => element.getBoundingClientRect().height);
    const gapOpen = await entryGap();
    expect(gapOpen).toBeGreaterThan(gapBefore + editorHeight - 2);

    const closing = await midpointGap(close);
    for (const halfway of [opening, closing]) {
      expect(halfway).toBeGreaterThan(gapBefore + 1);
      expect(halfway).toBeLessThan(gapOpen - 1);
    }
    await expect(editor).toHaveCount(0);
    await expect.poll(entryGap).toBeCloseTo(gapBefore, 0);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});
