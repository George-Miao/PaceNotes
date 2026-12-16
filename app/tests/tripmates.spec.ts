import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { test } from "./support/fixtures";
import { createEmptyTrip } from "./support/trips";

test("tripmate changes save only after an edit and the add dialog keeps its parent open", async ({
  page,
}) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    const join = page.getByRole("dialog", { name: "Who are you on this trip?" });
    const joinName = join.getByRole("textbox", { name: "New tripmate" });
    const joinColor = join.getByRole("button", { name: "Tripmate color" });
    const joinColorBox = await joinColor.boundingBox();
    const joinNameBox = await joinName.boundingBox();
    expect(joinColorBox?.width).toBeLessThanOrEqual(24);
    expect(joinNameBox?.x).toBeGreaterThan(joinColorBox?.x ?? 0);
    await expect(join.locator('input[type="color"]')).toHaveCSS("opacity", "0");
    await expect(joinName).toBeFocused();
    await joinName.fill("Alice");
    await join.getByRole("button", { name: "Create tripmate" }).click();
    await page.getByRole("button", { name: "Tripmates: Alice" }).click();

    const manager = page.getByRole("dialog", { name: "Tripmates" });
    const save = manager.getByRole("button", { name: "Save", exact: true });
    const add = manager.getByRole("button", { name: "Add Tripmate" });
    const aliceInput = manager.getByRole("textbox", { name: "Name for tripmate Alice" });
    const colorButton = manager.getByRole("button", { name: "Color for tripmate Alice" });
    const colorInput = manager.locator('input[type="color"]').first();
    await expect(aliceInput).toHaveValue("Alice");
    await expect(colorInput).toHaveCSS("opacity", "0");
    await expect(colorButton).toHaveCSS("border-radius", "50%");
    const colorBox = await colorButton.boundingBox();
    const nameBox = await aliceInput.boundingBox();
    const dialogBox = await manager.boundingBox();
    expect(colorBox?.width).toBeLessThanOrEqual(24);
    expect(colorBox?.x).toBeGreaterThan((dialogBox?.x ?? 0) + 8);
    expect(nameBox?.x).toBeGreaterThan(colorBox?.x ?? 0);
    await colorInput.evaluate((input) => {
      input.showPicker = () => {
        input.dataset.pickerOpened = "true";
      };
    });
    await colorButton.click();
    await expect(colorInput).toHaveAttribute("data-picker-opened", "true");
    await expect(save).toBeDisabled();
    await aliceInput.fill("Alicia");
    await aliceInput.press("Escape");
    await expect(aliceInput).toHaveValue("Alice");
    await expect(save).toBeDisabled();
    await aliceInput.fill("Alicia");
    await aliceInput.press("Enter");
    await expect(aliceInput).toHaveValue("Alicia");
    await expect(save).toBeEnabled();
    await aliceInput.fill("Alice");
    await aliceInput.press("Enter");
    await expect(save).toBeDisabled();
    await aliceInput.fill("Alicia");
    await aliceInput.press("Enter");

    await add.click();
    const newTripmate = page.getByRole("dialog", { name: "New Tripmate" });
    await expect(newTripmate).toBeVisible();
    await expect(manager).toHaveCount(0); // Only the top dialog is exposed to assistive tech.
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await newTripmate.getByRole("button", { name: "Cancel" }).click();
    await expect(newTripmate).toHaveCount(0);
    await expect(manager).toBeVisible();
    await expect(add).toBeFocused();
    await expect(aliceInput).toHaveValue("Alicia");

    await add.click();
    await newTripmate.getByRole("button", { name: "Close dialog" }).click();
    await expect(manager).toBeVisible();
    await add.click();
    await newTripmate.press("Escape");
    await expect(newTripmate).toHaveCount(0);
    await expect(manager).toBeVisible();
    await add.click();
    await expect(newTripmate).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(newTripmate).toHaveCount(0);
    await expect(manager).toBeVisible();
    await add.click();
    const newName = newTripmate.getByRole("textbox", { name: "Name" });
    await expect(newName).toHaveAttribute("placeholder", "Name");
    await newName.fill("Alicia");
    await newTripmate.getByRole("button", { name: "Save" }).click();
    await expect(newTripmate.getByRole("alert")).toBeVisible();
    await newName.fill("Bob");
    await newTripmate.getByRole("button", { name: "Save" }).click();
    await expect(newTripmate).toHaveCount(0);
    await expect(manager).toBeVisible();
    await expect(manager.getByRole("textbox", { name: "Name for tripmate Bob" })).toHaveValue(
      "Bob",
    );
    await expect(aliceInput).toHaveValue("Alicia");
    await save.click();
    await expect(manager).toHaveCount(0);

    const identity = page.getByRole("button", { name: "Tripmates: Alicia" });
    await identity.click();
    await expect(page.getByRole("dialog", { name: "Tripmates" })).toBeVisible();
    await expect(
      page.getByRole("dialog", { name: "Tripmates" }).getByRole("textbox", {
        name: "Name for tripmate Alicia",
      }),
    ).toHaveValue("Alicia");
    await expect(
      page.getByRole("dialog", { name: "Tripmates" }).getByRole("button", {
        name: "Save",
        exact: true,
      }),
    ).toBeDisabled();
    const reopened = page.getByRole("dialog", { name: "Tripmates" });
    await expect(reopened.locator("details")).toHaveCount(0);
    await reopened.getByRole("button", { name: "Archive Bob" }).click();
    const archived = reopened.locator("details");
    const archivedSummary = archived.locator("summary");
    await expect(archivedSummary).toHaveText("Archived User");
    await expect(archived).not.toHaveAttribute("open", "");
    await expect(reopened.getByRole("button", { name: "Restore Bob" })).toHaveCount(0);
    await expect(reopened.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
    await archivedSummary.focus();
    await archivedSummary.press("Enter");
    await expect(reopened.getByRole("button", { name: "Restore Bob" })).toBeVisible();
    await reopened.getByRole("button", { name: "Restore Bob" }).click();
    await expect(archived).toHaveCount(0);
    await expect(reopened.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    const pendingName = reopened.getByRole("textbox", { name: "Name for tripmate Alicia" });
    await pendingName.fill("Temporary");
    await pendingName.press("Enter");
    await expect(reopened.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
    await reopened.getByRole("button", { name: "Close dialog" }).click();
    await identity.click();
    await expect(
      page.getByRole("dialog", { name: "Tripmates" }).getByRole("textbox", {
        name: "Name for tripmate Alicia",
      }),
    ).toHaveValue("Alicia");
    const persisted = page.getByRole("dialog", { name: "Tripmates" });
    await persisted.getByRole("button", { name: "Archive Bob" }).click();
    await persisted.getByRole("button", { name: "Save", exact: true }).click();
    await identity.click();
    const folded = page.getByRole("dialog", { name: "Tripmates" }).locator("details");
    await expect(folded.locator("summary")).toHaveText("Archived User");
    await expect(folded).not.toHaveAttribute("open", "");
    await folded.locator("summary").click();
    await expect(folded.getByRole("button", { name: "Restore Bob" })).toBeVisible();
    await folded.getByRole("button", { name: "Restore Bob" }).click();
    await page
      .getByRole("dialog", { name: "Tripmates" })
      .getByRole("button", { name: "Save", exact: true })
      .click();
    await identity.click();
    await expect(
      page.getByRole("dialog", { name: "Tripmates" }).getByRole("button", {
        name: "Archive Bob",
      }),
    ).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Tripmates" }).locator("details")).toHaveCount(0);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("guest can plan without a tripmate and choose one later", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    const join = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await expect(join.getByRole("button", { name: "Later" })).toBeVisible();
    await join.getByRole("button", { name: "Later" }).click();
    const guest = page.getByRole("button", { name: "Guest", exact: true });
    await expect(guest).toBeVisible();
    await expect(guest.locator("svg")).toBeVisible();
    await expect(join).toHaveCount(0);

    const title = page.getByLabel("Trip title", { exact: true });
    await title.fill("Guest plan");
    await title.press("Enter");
    await expect(title).toHaveValue("Guest plan");
    await page.reload();
    await expect(guest).toBeVisible();
    await expect(join).toHaveCount(0);

    await guest.click();
    await expect(join).toBeVisible();
    await join.getByRole("textbox", { name: "New tripmate" }).fill("Alice");
    await join.getByRole("button", { name: "Create tripmate" }).click();
    await expect(guest).toHaveCount(0);
    await page.reload();
    await expect(join).toHaveCount(0);
    await page.getByRole("button", { name: "Tripmates: Alice" }).click();
    await expect(
      page.getByRole("dialog", { name: "Tripmates" }).getByRole("combobox", {
        name: "Your Tripmate identity: Alice",
      }),
    ).toBeVisible();
    const manager = page.getByRole("dialog", { name: "Tripmates" });
    await manager.getByRole("combobox", { name: "Your Tripmate identity: Alice" }).click();
    await manager.getByRole("option", { name: "Guest" }).click();
    await expect(
      manager.getByRole("combobox", { name: "Your Tripmate identity: Guest" }),
    ).toBeVisible();
    await manager.getByRole("button", { name: "Save", exact: true }).click();
    await expect(manager).toHaveCount(0);
    await expect(guest).toBeVisible();
    await page.reload();
    await expect(join).toHaveCount(0);
    await expect(guest).toBeVisible();
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("editing tripmates from the picker preserves the draft until an identity is chosen", async ({
  page,
}) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    const picker = page.getByRole("dialog", { name: "Who are you on this trip?" });
    const edit = picker.getByRole("button", { name: "Edit", exact: true });
    const draft = picker.getByRole("textbox", { name: "New tripmate" });
    const manager = page.getByRole("dialog", { name: "Tripmates" });
    await draft.fill("Not yet saved");
    await edit.click();
    await expect(picker).toBeHidden();
    await manager.getByRole("button", { name: "Add tripmate" }).click();
    const add = page.getByRole("dialog", { name: "New tripmate" });
    await add.getByRole("textbox", { name: "Name" }).fill("Alice");
    await add.getByRole("button", { name: "Save" }).click();
    await manager.getByRole("button", { name: "Close dialog" }).click();
    await expect(edit).toBeFocused();
    await expect(draft).toHaveValue("Not yet saved");
    await expect(picker.getByRole("button", { name: "Alice" })).toBeVisible();
    await picker.getByRole("button", { name: "Later" }).click();

    await page.getByRole("button", { name: "Guest", exact: true }).click();
    await edit.click();
    await manager.getByRole("combobox", { name: "Your Tripmate identity: Guest" }).click();
    await manager.getByRole("option", { name: "Alice" }).click();
    await manager.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Tripmates: Alice" }).click();
    await expect(
      manager.getByRole("combobox", { name: "Your Tripmate identity: Alice" }),
    ).toBeVisible();
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("tripmate join dialog dismisses on Escape and outside click", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.goto(`/trips/${id}`);
    const join = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await join.getByRole("textbox", { name: "New tripmate" }).fill("Not saved");
    await page.keyboard.press("Escape");
    await expect(join).toHaveCount(0);

    const guest = page.getByRole("button", { name: "Guest", exact: true });
    await guest.click();
    await expect(join.getByRole("textbox", { name: "New tripmate" })).toHaveValue("");
    await join.getByRole("heading", { name: "Who are you on this trip?" }).click();
    await expect(join).toBeVisible();
    await page.mouse.click(2, 2);
    await expect(join).toHaveCount(0);
    await expect(guest).toBeVisible();
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("first trip open asks for a tripmate", async ({ page, tripId }, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "The collaboration project covers editor identity",
  );
  await page.goto(`/trips/${tripId}`);
  const dialog = page.getByRole("dialog", { name: "Who are you on this trip?" });
  await expect(dialog).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (globalThis as typeof globalThis & { __pacenotesMapConstructions?: number })
            .__pacenotesMapConstructions ?? 0,
      ),
    )
    .toBeGreaterThan(0);
  const mapConstructions = await page.evaluate(
    () =>
      (globalThis as typeof globalThis & { __pacenotesMapConstructions?: number })
        .__pacenotesMapConstructions ?? 0,
  );

  await dialog.getByRole("textbox", { name: "New tripmate" }).fill("Tokyo editor");
  await dialog.getByRole("button", { name: "Create tripmate" }).click();
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(250);
  const settledMapConstructions = await page.evaluate(
    () =>
      (globalThis as typeof globalThis & { __pacenotesMapConstructions?: number })
        .__pacenotesMapConstructions ?? 0,
  );
  expect(settledMapConstructions - mapConstructions).toBeLessThanOrEqual(2);
  await page.waitForTimeout(250);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (globalThis as typeof globalThis & { __pacenotesMapConstructions?: number })
            .__pacenotesMapConstructions ?? 0,
      ),
    )
    .toBe(settledMapConstructions);
  await page.getByRole("button", { name: "Tripmates: Tokyo editor" }).click();
  await expect(
    page
      .getByRole("dialog", { name: "Tripmates" })
      .getByRole("combobox", { name: "Your Tripmate identity: Tokyo editor" }),
  ).toBeVisible();
});
