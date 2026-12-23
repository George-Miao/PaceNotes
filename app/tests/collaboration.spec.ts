import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { mockGoogle } from "./support/google";
import { addDayItem, clickPlannerAction, joinTripAs } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("an open trip stays readable until the next sync, without blocking navigation", async ({
  page,
}) => {
  const day = "2027-04-15";
  const note = itemForCreate("note", day, { title: "Rail pass", details: "**Platform 3**" });
  const id = await createEmptyTrip([note], "2027-04-23", "JPY");
  const first = Promise.withResolvers<void>();
  const reconnect = Promise.withResolvers<void>();
  const disconnect = Promise.withResolvers<() => Promise<void>>();
  // Hold the actual Hocuspocus handshakes, without substituting any document data.
  let handshake = first.promise;
  await page.routeWebSocket("**/sync", async (socket) => {
    await handshake;
    const server = socket.connectToServer();
    disconnect.resolve(async () => {
      handshake = reconnect.promise;
      await socket.close();
      await server.close();
    });
  });
  try {
    await page.goto(`/trips/${id}`);
    const loading = page.getByText("Loading trip", { exact: true });
    await expect(loading).toBeVisible();
    first.resolve();
    await joinTripAs(page, "Traveller");
    const header = page.locator(".planner-header");
    const status = header.getByRole("status");
    await expect(status).toContainText("Connected");
    await header.getByRole("button", { name: "Expenses", exact: true }).click();
    const add = page.getByRole("button", { name: "Add expense" });
    await add.click();
    await expect(page.getByRole("dialog", { name: "Add expense" })).toBeVisible();
    await (await disconnect.promise)();
    await expect(status).toContainText("Read-only");
    await expect(status.locator("svg")).toBeVisible();
    await expect(loading).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Balances" })).toBeVisible();
    await expect(add).toBeDisabled();
    await expect(header.getByRole("textbox", { name: "Trip title" })).toHaveCount(0);
    await header.getByRole("button", { name: "Itinerary", exact: true }).click();
    const tab = header.locator("[data-day-tab]").nth(5);
    await tab.click();
    await expect(page.locator(".planner-panel")).toHaveAttribute("aria-busy", "false");
    await expect(tab).toHaveAttribute("aria-current", "date");
    const entry = page.getByRole("button", { name: "Rail pass", exact: true });
    await entry.click();
    await expect(entry).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("button", { name: /^More item types for / })).toHaveCount(0);
    await entry.click();
    await expect(status).toContainText("Connecting");
    reconnect.resolve();
    await expect(status).toContainText("Connected");
    await expect(tab).toHaveAttribute("aria-current", "date");
    await expect(entry).toBeInViewport();
    await expect(header.getByRole("textbox", { name: "Trip title" })).toBeEditable();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    first.resolve();
    reconnect.resolve();
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("two open planners exchange a live item edit", async ({ browser, tripId }, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "The mobile project covers layout and accessibility",
  );
  const first = await browser.newPage();
  const second = await browser.newPage();
  await Promise.all([mockGoogle(first), mockGoogle(second)]);
  await Promise.all([first.goto(`/trips/${tripId}`), second.goto(`/trips/${tripId}`)]);
  await Promise.all([joinTripAs(first, "Editor one"), joinTripAs(second, "Editor two")]);
  await expect(first.getByRole("textbox", { name: "Trip title" })).toHaveValue("Shared Tokyo plan");
  await expect(second.getByRole("textbox", { name: "Trip title" })).toHaveValue(
    "Shared Tokyo plan",
  );

  await addDayItem(first, "note");
  await expect(first.locator(".item-editor")).toHaveCount(0);
  await first
    .locator(".entry-select")
    .filter({ hasText: /^New note$/ })
    .click();
  await first.getByRole("button", { name: "Edit New note label" }).click();
  await first.getByRole("textbox", { name: "Itinerary label" }).fill("Meet at Tokyo Station");
  await first.getByRole("textbox", { name: "Itinerary label" }).press("Enter");
  await expect(
    first.locator(".entry-select").filter({ hasText: /^Meet at Tokyo Station$/ }),
  ).toBeVisible();
  await first.getByRole("button", { name: "Close editor" }).click();
  await expect(first.locator(".item-editor")).toHaveCount(0);
  await expect(second.locator(".planner-header").getByRole("status")).toContainText(/connected/i);
  await expect(second.getByText("Meet at Tokyo Station", { exact: true })).toBeVisible();
  await first.getByRole("button", { name: "Meet at Tokyo Station", exact: true }).click();
  await second.getByRole("button", { name: "Meet at Tokyo Station", exact: true }).click();
  await second.getByRole("button", { name: "Edit Meet at Tokyo Station label" }).click();
  await second.getByRole("textbox", { name: "Itinerary label" }).fill("Station entrance");
  await expect(
    first.locator(".entry-select").filter({ hasText: /^Station entrance$/ }),
  ).toBeVisible();
  await first.locator(".item-editor textarea").fill("Bring the tickets");
  await expect(
    first.locator(".entry-select").filter({ hasText: /^Station entrance$/ }),
  ).toBeVisible();
  await expect(
    second.locator(".itinerary-entry").filter({ hasText: "Station entrance" }),
  ).toContainText("Bring the tickets");
  await first.close();
  await second.close();
});

test("remote trip edits preserve an unsaved cost draft", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor draft coverage runs once");
  const item = itemForCreate("note", "2027-04-10", {
    id: "shared-cost-note",
    title: "Shared cost note",
  });
  const id = await createEmptyTrip([item], "2027-04-12", "JPY");
  const first = await browser.newPage();
  const second = await browser.newPage();
  try {
    await Promise.all([mockGoogle(first), mockGoogle(second)]);
    await Promise.all([first.goto(`/trips/${id}`), second.goto(`/trips/${id}`)]);
    await Promise.all([joinTripAs(first, "Cost editor"), joinTripAs(second, "Note editor")]);
    await first
      .locator(".entry-select")
      .filter({ hasText: /^Shared cost note$/ })
      .click();
    const amount = first.locator(".item-editor").getByRole("textbox", { name: "Amount" });
    await expect(amount).toBeEnabled();
    await amount.fill("12");
    await amount.press("Enter");
    await expect(first.getByRole("button", { name: "Clear cost" })).toBeVisible();
    await expect(amount).toHaveValue("12");

    await amount.fill("13");
    await second
      .locator(".entry-select")
      .filter({ hasText: /^Shared cost note$/ })
      .click();
    await second.getByRole("button", { name: "Edit Shared cost note label" }).click();
    await second.getByRole("textbox", { name: "Itinerary label" }).fill("Remote note title");
    await expect(
      first.locator(".entry-select").filter({ hasText: /^Remote note title$/ }),
    ).toBeVisible();
    await expect(amount).toHaveValue("13");
  } finally {
    await Promise.all([first.close(), second.close()]);
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("payment history follows local undo and blocks a draft after remote deletion", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor ledger coverage runs once");
  const id = await createEmptyTrip([], "2027-04-12", "USD");
  const first = await browser.newPage();
  const second = await browser.newPage();
  try {
    await Promise.all([mockGoogle(first), mockGoogle(second)]);
    for (const [page, name] of [
      [first, "Alice"],
      [second, "Bob"],
    ] as const) {
      await page.goto(`/trips/${id}?view=expenses`);
      await joinTripAs(page, name);
    }
    await first.getByRole("button", { name: "Settle up" }).click();
    await first.getByRole("button", { name: "Record a custom payment" }).click();
    const form = first.getByRole("dialog", { name: "Record settlement" });
    await form.getByLabel("Amount paid").fill("12");
    await form.getByLabel("Note (optional)").fill("**Train fare**");
    await form.getByRole("checkbox").check();
    await form.getByRole("button", { name: "Record payment" }).click();
    await expect(form).toHaveCount(0);
    await second.getByRole("button", { name: "Settle up" }).click();
    const payment = second.getByRole("button", { name: /Train fare/ });
    await expect(payment.locator("strong").filter({ hasText: "Train fare" })).toBeVisible();
    await clickPlannerAction(first, "Undo");
    await expect(second.getByText("No payments recorded yet.")).toBeVisible();
    first.once("dialog", (dialog) => void dialog.accept());
    await clickPlannerAction(first, "Redo");
    await payment.click();
    await expect(second.getByLabel("Note (optional)")).toHaveValue("**Train fare**");
    await second.getByLabel("Note (optional)").fill("Unsubmitted correction");
    await first.getByRole("button", { name: "Settle up" }).click();
    await first.getByRole("button", { name: /Train fare/ }).click();
    first.once("dialog", (dialog) => void dialog.accept());
    await first
      .getByRole("dialog", { name: "Edit settlement" })
      .getByRole("button", { name: "Delete" })
      .click();
    const conflict = second.getByRole("dialog", { name: "Edit settlement" });
    await expect(conflict.getByRole("alert")).toContainText("The payment changed or was removed");
    await expect(conflict.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  } finally {
    await Promise.all([first.close(), second.close()]);
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("undo keeps a tripmate used by another editor's expense", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor ledger coverage runs once");
  const id = await createEmptyTrip([], "2027-04-12", "USD");
  const first = await browser.newPage();
  const second = await browser.newPage();
  try {
    await Promise.all([mockGoogle(first), mockGoogle(second)]);
    await Promise.all([first.goto(`/trips/${id}`), second.goto(`/trips/${id}?view=expenses`)]);
    await Promise.all([joinTripAs(first, "Editor one"), joinTripAs(second, "Editor two")]);
    const title = first.getByRole("textbox", { name: "Trip title" });
    const initialTitle = await title.inputValue();
    await title.fill("Temporary title");
    await title.press("Enter");
    await expect(second.getByRole("textbox", { name: "Trip title" })).toHaveValue(
      "Temporary title",
    );

    await expect(first.locator(".presence-stack").getByTitle("Editor two")).toBeVisible();
    await first.getByRole("button", { name: "Tripmates: Editor one" }).click();
    const tripmates = first.getByRole("dialog", { name: "Tripmates" });
    await tripmates.getByRole("button", { name: "Add tripmate" }).click();
    const add = first.getByRole("dialog", { name: "New tripmate" });
    await add.getByRole("textbox", { name: "Name" }).fill("Charlie");
    await add.getByRole("button", { name: "Save" }).click();
    await tripmates.getByRole("button", { name: "Close dialog" }).click();

    await expect(
      second.getByRole("region", { name: "Balances" }).getByText("Charlie"),
    ).toBeVisible();
    await second.getByRole("button", { name: "Add expense" }).click();
    const expense = second.getByRole("dialog", { name: "Add expense" });
    await expense.getByRole("textbox", { name: "Description (optional)" }).fill("Remote lunch");
    await expense.getByRole("textbox", { name: "Amount" }).fill("12");
    await expense.getByRole("combobox", { name: /^Paid by:/ }).click();
    await second
      .getByRole("listbox", { name: "Paid by" })
      .getByRole("option", { name: "Charlie" })
      .click();
    await expense.getByRole("button", { name: "Save expense" }).click();
    await expect(second.getByText("Remote lunch")).toBeVisible();

    await clickPlannerAction(first, "Undo");
    await expect(title).toHaveValue(initialTitle);
    await expect(first.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
    await expect(
      second.getByRole("region", { name: "Balances" }).getByText("Charlie"),
    ).toBeVisible();
    await expect(second.getByText("Remote lunch")).toBeVisible();
  } finally {
    await Promise.all([first.close(), second.close()]);
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("hard deletion removes the shared trip", async ({ page, tripId }, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "The desktop project covers destructive controls",
  );
  await page.goto(`/trips/${tripId}`);
  await joinTripAs(page, "Deleting editor");
  const other = await page.context().newPage();
  await mockGoogle(other);
  await other.goto(`/trips/${tripId}`);
  const header = other.locator(".planner-header");
  const title = header.getByRole("textbox", { name: "Trip title" });
  await expect(title).toBeEditable();
  await expect(header.getByRole("status")).toContainText("Connected");
  await clickPlannerAction(page, "Trip settings");
  const settings = page.getByRole("dialog", { name: "Trip settings" });
  const remove = settings.getByRole("button", { name: "Delete trip" });
  await settings.getByLabel("Trip time zone").fill("Europe/Paris");
  await remove.click();
  const dialog = page.getByRole("dialog", { name: "Delete this trip?" });
  await dialog.getByLabel("Trip title confirmation").fill("Shared Tokyo plan");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(settings.getByLabel("Trip time zone")).toHaveValue("Europe/Paris");
  await remove.click();
  await expect(dialog.getByRole("button", { name: "Delete trip" })).toBeDisabled();
  await expect(dialog.locator("p strong")).toHaveText("Shared Tokyo plan");
  await dialog.getByLabel("Trip title confirmation").fill("Shared Tokyo plan");
  await dialog.getByRole("button", { name: "Delete trip" }).click();
  await expect(page).toHaveURL("/");
  await expect(header.getByRole("status")).toContainText("Offline");
  await expect(header.getByText("Read-only", { exact: true })).toBeVisible();
  await expect(title).toHaveCount(0);
  await expect(other.locator(".entry-select").first()).toBeVisible();
  await other.close();
  await expect
    .poll(async () => db.select().from(trips).where(eq(trips.id, tripId)))
    .toHaveLength(0);
  await page.goto(`/trips/${tripId}`);
  await expect(page.getByText("Trip not found", { exact: true })).toBeVisible();
});
