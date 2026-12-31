import { expect, type Page } from "@playwright/test";

export async function clickPlannerAction(page: Page, name: string) {
  const header = page.locator(".planner-header");
  if (await page.evaluate(() => matchMedia("(max-width: 72rem)").matches)) {
    await header.locator(".planner-header-more-trigger").click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  } else {
    await header.getByRole("button", { name, exact: true }).click();
  }
}

export async function openMap(page: Page) {
  const toggle = page.locator(".planner-header .view-tabs button");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(page.locator(".map-panel")).toBeVisible();
}

export async function joinTripAs(page: Page, name: string) {
  const join = page.getByRole("dialog", { name: "Who are you on this trip?" });
  await join.getByRole("textbox", { name: "New tripmate" }).fill(name);
  await join.getByRole("button", { name: "Create tripmate" }).click();
  await expect(join).toHaveCount(0);
}

type AddItemName = "place" | "note" | "reservation" | "lodging" | "transport";

export async function addDayItem(page: Page, type: AddItemName, dayIndex = 0) {
  const day = page.locator(".day-section").nth(dayIndex);
  if (type === "place") {
    await day.getByRole("button", { name: "Place", exact: true }).click();
    return;
  }
  await day.getByRole("button", { name: /^Day actions for / }).click();
  await page.getByRole("menuitem", { name: `Add ${type}`, exact: true }).click();
}
