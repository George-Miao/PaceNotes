import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { test } from "./support/fixtures";
import { clickPlannerAction } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("expense participant lists archived tripmates under a muted group", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    const join = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await join.getByRole("textbox", { name: "New tripmate" }).fill("Alice");
    await join.getByRole("button", { name: "Create tripmate" }).click();
    await clickPlannerAction(page, "Tripmates");
    const manager = page.getByRole("dialog", { name: "Tripmates" });
    await manager.getByRole("button", { name: "Add Tripmate" }).click();
    const newTripmate = page.getByRole("dialog", { name: "New Tripmate" });
    await newTripmate.getByRole("textbox", { name: "Name" }).fill("Bob");
    await newTripmate.getByRole("button", { name: "Save" }).click();
    await manager.getByRole("button", { name: "Archive Bob" }).click();
    await manager.getByRole("button", { name: "Save", exact: true }).click();

    await page.goto(`/trips/${id}?view=expenses`);
    const participant = page.getByRole("combobox", { name: "Participant: Everyone" });
    await participant.click();
    const list = page.getByRole("listbox", { name: "Participant" });
    await expect(list.getByRole("option")).toHaveText(["Everyone", "Alice", "Bob"]);
    await expect(list.locator("div", { hasText: /^Archived$/ })).toHaveCount(1);
    const active = list.getByRole("option", { name: "Alice" });
    const archived = list.getByRole("option", { name: "Bob (archived)" });
    await expect(archived).toHaveText("Bob");
    const activeColor = await active.evaluate((node) => getComputedStyle(node).color);
    await expect(archived).not.toHaveCSS("color", activeColor);
    await archived.click();
    const selected = page.getByRole("combobox", { name: "Participant: Bob (archived)" });
    await expect(selected).toHaveText("Bob");
    await expect(selected.getByText("Bob")).not.toHaveCSS("color", activeColor);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("expense sort and involving-me controls have room to fit", async ({ page }, testInfo) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}?view=expenses`);
    const join = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await join.getByRole("textbox", { name: "New tripmate" }).fill("Alice");
    await join.getByRole("button", { name: "Create tripmate" }).click();
    if (testInfo.project.name === "chromium") {
      await page.setViewportSize({ width: 1920, height: 900 });
    }

    const directionBox = await page.getByRole("button", { name: "High to low" }).boundingBox();
    const checkboxBox = await page.getByRole("checkbox", { name: "Involving me" }).boundingBox();
    expect(directionBox).not.toBeNull();
    expect(checkboxBox).not.toBeNull();
    if (directionBox && checkboxBox) {
      if (testInfo.project.name === "chromium") {
        expect(checkboxBox.y).toBeLessThan(directionBox.y + directionBox.height);
        expect(checkboxBox.x - (directionBox.x + directionBox.width)).toBeGreaterThanOrEqual(12);
      } else {
        expect(checkboxBox.y).toBeGreaterThanOrEqual(directionBox.y + directionBox.height);
      }
    }
    const amountFits = await page
      .getByRole("combobox", { name: "Sort expenses: Amount" })
      .getByText("Amount")
      .evaluate((element) => element.scrollWidth <= element.clientWidth);
    expect(amountFits).toBe(true);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("expense sort direction describes the selected order", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}?view=expenses`);
    await page
      .getByRole("dialog", { name: "Who are you on this trip?" })
      .getByRole("button", { name: "Later" })
      .click();
    await expect(page.getByRole("heading", { name: "Expenses", exact: true })).toHaveCount(1);
    const participantLabel = await page.getByText("Participant", { exact: true }).boundingBox();
    const sortLabel = await page.getByText("Sort", { exact: true }).boundingBox();
    const participant = await page
      .getByRole("combobox", { name: "Participant: Everyone" })
      .boundingBox();
    const sort = await page.getByRole("combobox", { name: "Sort expenses: Amount" }).boundingBox();
    expect(participantLabel).not.toBeNull();
    expect(sortLabel).not.toBeNull();
    expect(participant).not.toBeNull();
    expect(sort).not.toBeNull();
    expect(sort?.height).toBe(participant?.height);
    if (await page.evaluate(() => matchMedia("(max-width: 600px)").matches)) {
      expect(sortLabel?.y).toBeGreaterThan(participantLabel?.y ?? 0);
    } else {
      expect(sortLabel?.y).toBe(participantLabel?.y);
      expect(sortLabel?.x).toBeGreaterThan(participantLabel?.x ?? 0);
    }

    const highToLow = page.getByRole("button", { name: "High to low" });
    await expect(highToLow).toHaveAttribute("title", "High to low");
    await highToLow.click();
    const lowToHigh = page.getByRole("button", { name: "Low to high" });
    await expect(lowToHigh).toHaveAttribute("title", "Low to high");

    await page.getByRole("combobox", { name: "Sort expenses: Amount" }).click();
    await page.getByRole("option", { name: "Date" }).click();
    const earlyToLate = page.getByRole("button", { name: "Early to late" });
    await expect(earlyToLate).toHaveAttribute("title", "Early to late");
    await earlyToLate.click();
    const lateToEarly = page.getByRole("button", { name: "Late to early" });
    await expect(lateToEarly).toHaveAttribute("title", "Late to early");

    await page.getByRole("combobox", { name: "Sort expenses: Date" }).click();
    await page.getByRole("option", { name: "Amount" }).click();
    await expect(page.getByRole("button", { name: "High to low" })).toHaveAttribute(
      "title",
      "High to low",
    );
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("expense export menu downloads CSV", async ({ page }) => {
  const id = await createEmptyTrip([], "2027-04-12", "USD");
  try {
    await page.goto(`/trips/${id}?view=expenses`);
    await page
      .getByRole("dialog", { name: "Who are you on this trip?" })
      .getByRole("button", { name: "Later" })
      .click();

    const settle = page.getByRole("button", { name: "Settle up" });
    const exportButton = page.getByRole("button", { name: "Export", exact: true });
    await expect(exportButton).toHaveAttribute("title", "Export");
    const settleBox = await settle.boundingBox();
    const exportBox = await exportButton.boundingBox();
    expect(settleBox).not.toBeNull();
    expect(exportBox).not.toBeNull();
    expect(exportBox?.x).toBeGreaterThan(settleBox?.x ?? 0);

    const formats = page.getByRole("menu", { name: "Export format" });
    await exportButton.press("ArrowDown");
    await expect(exportButton).toHaveAttribute("aria-expanded", "true");
    await expect(exportButton).toHaveAttribute("aria-haspopup", "menu");
    const csv = formats.getByRole("menuitem", { name: "CSV" });
    await expect(csv).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(formats).toHaveCount(0);
    await expect(exportButton).toBeFocused();

    await exportButton.click();
    const downloadPromise = page.waitForEvent("download");
    await formats.getByRole("menuitem", { name: "CSV" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("trip-expenses.csv");
    await expect(formats).toHaveCount(0);
    await expect(exportButton).toBeFocused();
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});
