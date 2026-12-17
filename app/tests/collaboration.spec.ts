import { HocuspocusProvider } from "@hocuspocus/provider";
import { expect, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { db } from "../src/db/client";
import { documents, trips } from "../src/db/schema";
import {
  removeTripItem,
  removeTripmate,
  setTripField,
  upsertExpense,
  upsertFriend,
  upsertFriends,
} from "../src/features/collaboration/document";
import { expenseFor, financeIds, friendFor } from "../src/features/collaboration/document-fixtures";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { mockGoogle } from "./support/google";
import { addDayItem, clickPlannerAction, joinTripAs } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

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
  await expect(second.locator(".sync-state")).toContainText(/connected/i);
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

    const otherAmount = second.locator(".item-editor").getByRole("textbox", { name: "Amount" });
    await otherAmount.fill("14");
    await otherAmount.press("Enter");
    const title = second.getByRole("textbox", { name: "Trip title" });
    await title.fill("Updated costs");
    await title.press("Enter");
    await expect(first.getByRole("textbox", { name: "Trip title" })).toHaveValue("Updated costs");
    await expect(amount).toHaveValue("13");
    await amount.press("Enter");
    await expect(first.locator(".item-editor").getByRole("alert")).toContainText(
      "The expense changed or was removed",
    );
    await expect(amount).toHaveValue("13");
    await expect(amount).not.toBeEditable();
    await expect(otherAmount).toHaveValue("14");
    await clickPlannerAction(first, "Trip settings");
    const settings = first.getByRole("dialog", { name: "Trip settings" });
    // Keep the map language stable so changing UI language does not reload the page.
    await settings.getByRole("combobox", { name: /^Trip language:/ }).click();
    await first.getByRole("option", { name: "English", exact: true }).click();
    await settings.getByRole("combobox", { name: /^UI language:/ }).click();
    await first.getByRole("option", { name: "Deutsch" }).click();
    await settings.locator('button[type="submit"]').click();
    await expect(first.locator(".item-editor").getByRole("alert")).toContainText(
      "Die Ausgabe wurde geändert oder entfernt",
    );
    await first
      .getByRole("button", { name: "Entwurf verwerfen und aktuelle Kosten anzeigen" })
      .click();
    await expect(
      first.locator(".item-editor").getByRole("textbox", { name: "Betrag" }),
    ).toHaveValue("14");
  } finally {
    await Promise.all([first.close(), second.close()]);
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("expense edits keep synced fields through undo and reject competing descriptions", async ({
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
    await second.getByRole("button", { name: "Add expense" }).click();
    const description = { name: "Description (optional)" };
    const save = { name: "Save expense" };
    await second.getByRole("textbox", description).fill("Lunch");
    await second.getByRole("textbox", { name: "Amount" }).fill("12");
    await second.getByRole("button", save).click();

    const form = first.getByRole("dialog", { name: "Edit expense" });
    await first.getByRole("button", { name: /Lunch/ }).click();
    await form.getByRole("textbox", description).fill("Shared lunch");
    await second.getByRole("button", { name: /Lunch/ }).click();
    await second.getByRole("textbox", { name: "Amount" }).fill("19");
    await second.getByRole("button", save).click();
    await expect(first.getByRole("button", { name: /Lunch/, includeHidden: true })).toContainText(
      "19.00",
    );
    await form.getByRole("button", save).click();
    await expect(second.getByRole("button", { name: /Shared lunch/ })).toContainText("19.00");
    await clickPlannerAction(first, "Undo");
    await expect(second.getByRole("button", { name: /Lunch/ })).toContainText("19.00");

    await first.getByRole("button", { name: /Lunch/ }).click();
    await form.getByRole("textbox", description).fill("Local correction");
    await second.getByRole("button", { name: /Lunch/ }).click();
    await second.getByRole("textbox", description).fill("Remote correction");
    await second.getByRole("button", save).click();
    await expect(
      first.getByRole("button", { name: /Remote correction/, includeHidden: true }),
    ).toHaveCount(1);
    await form.getByRole("button", save).click();
    await expect(form.getByRole("alert")).toContainText("This draft was not saved");
    await expect(form.getByRole("textbox", description)).toHaveValue("Local correction");
    await expect(form.getByRole("textbox", description)).toHaveAttribute("readonly", "");
    await expect(form.getByRole("button", save)).toHaveCount(0);
    await expect(form.getByRole("button", { name: "Delete" })).toHaveCount(0);
    await first.reload();
    await expect(first.getByRole("button", { name: /Remote correction/ })).toContainText("19.00");
  } finally {
    await Promise.all([first.close(), second.close()]);
    await db.delete(trips).where(eq(trips.id, id));
  }
});

async function expensePeer(id: string, baseURL: string | undefined) {
  const document = new Y.Doc();
  const url = new URL("/sync", baseURL);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const synced = Promise.withResolvers<void>();
  const peer = new HocuspocusProvider({
    url: url.toString(),
    name: id,
    document,
    onSynced: () => synced.resolve(),
  });
  await synced.promise;
  return peer;
}

test("explicit payer and split reselections cannot silently lose to synced changes", async ({
  page,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor ledger coverage runs once");
  const id = await createEmptyTrip([], "2027-04-12", "EUR");
  const peer = await expensePeer(id, baseURL);
  const { document } = peer;
  try {
    const { alice, bob, meal } = financeIds;
    upsertFriends(document, [friendFor(alice, "Alice"), friendFor(bob, "Bob")]);
    const original = expenseFor(meal);
    upsertExpense(document, { ...original, split: { kind: "payer" } });
    await mockGoogle(page);
    await page.goto(`/trips/${id}?view=expenses`);
    await page.getByRole("button", { name: "Alice", exact: true }).click();
    const row = page.getByRole("button", { name: /Edit Lunch/, includeHidden: true });
    const form = page.getByRole("dialog", { name: "Edit expense" });
    const payer = form.getByRole("combobox", { name: /^Paid by:/ });
    const save = form.getByRole("button", { name: "Save expense" });
    await row.click();
    upsertExpense(document, { ...original, payerId: bob, split: { kind: "payer" } });
    await expect(payer).toHaveAccessibleName("Paid by: Bob");
    await payer.click();
    await page.getByRole("option", { name: "Alice" }).click();
    await expect(payer).toHaveAccessibleName("Paid by: Alice");
    await save.click();
    await expect(form.getByRole("alert")).toContainText("This draft was not saved");
    await form.getByRole("button", { name: "Close", exact: true }).click();
    await expect(row).toHaveAccessibleName(/paid by Bob/);

    await row.click();
    upsertExpense(document, { ...original, payerId: bob });
    await expect(row).toHaveAttribute("aria-label", /shared with Alice, Bob/);
    await form.getByRole("radio", { name: "Shared", exact: true }).check();
    await form.getByRole("radio", { name: "Payer only" }).check();
    await save.click();
    await expect(form.getByRole("alert")).toContainText("This draft was not saved");
    await expect(form.getByRole("radio", { name: "Payer only" })).toBeChecked();
    await form.getByRole("button", { name: "Close", exact: true }).click();
    await expect(row).toHaveAccessibleName(/shared with Alice, Bob/);
  } finally {
    peer.destroy();
    document.destroy();
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("an archived tripmate can stay in a matching live split but cannot be added", async ({
  page,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor ledger coverage runs once");
  const id = await createEmptyTrip([], "2027-04-12", "EUR");
  const peer = await expensePeer(id, baseURL);
  const { document } = peer;
  try {
    const { alice, bob, meal } = financeIds;
    const active = friendFor(bob, "Bob");
    const archived = { ...active, archived: true };
    const shared = expenseFor(meal);
    upsertFriends(document, [friendFor(alice, "Alice"), active]);
    upsertExpense(document, { ...shared, split: { kind: "payer" } });
    await page.goto(`/trips/${id}?view=expenses`);
    await page.getByRole("button", { name: "Alice", exact: true }).click();
    const row = page.getByRole("button", { name: /Edit Lunch/, includeHidden: true });
    await row.click();
    const form = page.getByRole("dialog", { name: "Edit expense" });
    const save = form.getByRole("button", { name: "Save expense" });
    await form.getByRole("textbox", { name: "Description (optional)" }).fill("Breakfast");
    await form.getByRole("radio", { name: "Shared", exact: true }).check();
    upsertFriend(document, archived);
    await expect(form.getByRole("alert")).toContainText("Archived tripmates cannot be added");
    await expect(save).toBeDisabled();

    // The other editor saves the same split before archiving Bob again.
    document.transact(() => {
      upsertFriend(document, active);
      upsertExpense(document, shared);
      upsertFriend(document, archived);
    });
    await expect(row).toHaveAttribute("aria-label", /shared with Alice, Bob/);
    await expect(form.getByRole("button", { name: /Bob.*archived/i })).toBeVisible();
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByRole("button", { name: /Edit Breakfast/ })).toHaveAccessibleName(
      /shared with Alice, Bob/,
    );
  } finally {
    peer.destroy();
    document.destroy();
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("an untouched payer and split can be replaced, but a lost new selection needs correction", async ({
  page,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor ledger coverage runs once");
  const id = await createEmptyTrip([], "2027-04-12", "EUR");
  const peer = await expensePeer(id, baseURL);
  const { document } = peer;
  try {
    const { alice, bob, other, manual, meal } = financeIds;
    upsertFriends(document, [
      friendFor(alice, "Alice"),
      friendFor(bob, "Bob"),
      friendFor(other, "Cara"),
      friendFor(manual, "Dan"),
    ]);
    const original = expenseFor(meal);
    upsertExpense(document, original);
    await mockGoogle(page);
    await page.goto(`/trips/${id}?view=expenses`);
    await page.getByRole("button", { name: "Bob", exact: true }).click();
    const description = page.getByRole("textbox", { name: "Description (optional)" });
    const save = page.getByRole("button", { name: "Save expense" });
    await page.getByRole("button", { name: /Edit Lunch/ }).click();
    await description.fill("Breakfast");
    upsertExpense(document, {
      ...original,
      payerId: bob,
      split: { kind: "equal", friendIds: [bob, other] },
    });
    removeTripmate(document, alice);
    setTripField(document, "title", "Alice removed");
    const title = page.getByRole("textbox", { name: "Trip title", includeHidden: true });
    await expect(title).toHaveValue("Alice removed");
    await expect(page.getByRole("combobox", { name: "Paid by: Bob" })).toBeVisible();
    await save.click();
    await expect(page.getByRole("button", { name: /Edit Breakfast/ })).toHaveAccessibleName(
      /paid by Bob.*shared with Bob, Cara/,
    );

    await page.getByRole("button", { name: "Add expense" }).click();
    await page.getByRole("radio", { name: "Shared", exact: true }).check();
    await page.getByRole("textbox", { name: "Dan's share in EUR" }).fill("2");
    removeTripmate(document, manual);
    await expect(save).toBeDisabled();
    await page.getByRole("textbox", { name: "Cara's share in EUR" }).press("Tab");
    const missing = page.getByRole("button", { name: "Dan" });
    await expect(missing).toBeFocused();
    await expect(page.getByRole("textbox", { name: "Dan's share in EUR" })).toHaveValue("2");
    await description.click();
    await expect(description).toBeFocused();
    await missing.press("Space");
    await expect(save).toBeEnabled();
    await page.getByRole("textbox", { name: "Amount" }).fill("15");
    await description.fill("Dinner");
    await save.click();
    await expect(page.getByRole("button", { name: /Edit Dinner/ })).toHaveAccessibleName(
      /shared with Bob, Cara$/,
    );
  } finally {
    peer.destroy();
    document.destroy();
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("only successful Cost details actions replace the originating inline draft", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Cost interaction coverage runs once");
  const item = itemForCreate("note", "2027-04-10", { title: "Lunch stop" });
  const id = await createEmptyTrip([item], "2027-04-12", "USD");
  try {
    await mockGoogle(page);
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Alice");
    await page.locator(".entry-select").filter({ hasText: "Lunch stop" }).click();
    const cost = page.locator(".item-editor");
    const amount = cost.getByRole("textbox", { name: "Amount" });
    const currency = cost.getByRole("combobox", { name: /^Currency:/ });
    const details = cost.getByRole("button", { name: "Cost details" });
    const form = page.getByRole("dialog", { name: /expense/i });
    await currency.click();
    await page.getByRole("option", { name: "EUR", exact: true }).click();
    await details.click();
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(currency).toHaveAccessibleName("Currency: EUR");
    await expect(amount).toHaveValue("");

    for (const value of ["17.25", "19.50"]) {
      await amount.fill("");
      await details.click();
      await form.getByRole("textbox", { name: "Amount" }).fill(value);
      await form.getByRole("button", { name: "Save expense" }).click();
      await expect(amount).toHaveValue(value);
      await expect(amount).toBeEditable();
      await expect(currency).toHaveAccessibleName("Currency: USD");
      await expect(cost.getByRole("alert")).toHaveCount(0);
    }
    await amount.fill("");
    await details.click();
    page.once("dialog", (dialog) => void dialog.accept());
    await form.getByRole("button", { name: "Delete" }).click();
    await expect(amount).toHaveValue("");
    await expect(amount).toBeEditable();
    await expect(cost.getByRole("alert")).toHaveCount(0);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

async function holdIdentityQuote(page: Page, release: Promise<void>) {
  const pending = Promise.withResolvers<void>();
  await page.route("**/*", async (route) => {
    if (!route.request().postData()?.includes("tripCurrency")) return route.fallback();
    const response = await route.fetch();
    pending.resolve();
    await release;
    await route.fulfill({ response });
  });
  return pending;
}

test("a pending cost quote and an open details form cannot restore or replace a deleted cost", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor cost coverage runs once");
  const item = itemForCreate("note", "2027-04-10", { title: "Lunch stop" });
  const id = await createEmptyTrip([item], "2027-04-12", "USD");
  const first = await browser.newPage();
  const second = await browser.newPage();
  const release = Promise.withResolvers<void>();
  try {
    // Start with a foreign cost so switching to USD makes a local identity quote, not a provider call.
    const [stored] = await db.select().from(documents).where(eq(documents.name, id));
    if (!stored) throw new Error("Missing trip document");
    const document = new Y.Doc();
    Y.applyUpdate(document, stored.data);
    const expense = expenseFor(financeIds.meal, item.id);
    upsertFriend(document, friendFor(financeIds.alice, "Alice"));
    upsertExpense(document, {
      ...expense,
      split: { kind: "payer" },
      date: item.dayId,
      conversion: { ...expense.conversion, source: "test", requestedDate: item.dayId },
    });
    await db
      .update(documents)
      .set({ data: Buffer.from(Y.encodeStateAsUpdate(document)) })
      .where(eq(documents.name, id));
    document.destroy();

    for (const [page, name] of [
      [first, "Bob"],
      [second, "Charlie"],
    ] as const) {
      await mockGoogle(page);
      await page.goto(`/trips/${id}`);
      await joinTripAs(page, name);
      await page
        .locator(".entry-select")
        .filter({ hasText: /^Lunch stop$/ })
        .click();
    }
    const pending = await holdIdentityQuote(first, release.promise);
    const cost = first.locator(".item-editor");
    const amount = cost.getByRole("textbox", { name: "Amount" });
    const otherAmount = second.locator(".item-editor").getByRole("textbox", { name: "Amount" });
    const clear = { name: "Clear cost" };
    await cost.getByRole("combobox", { name: /Currency: EUR/ }).click();
    await first.getByRole("option", { name: "USD", exact: true }).click();
    await pending.promise;
    await expect(amount).toBeDisabled();
    second.once("dialog", (dialog) => void dialog.accept());
    await second.getByRole("button", clear).click();
    await expect(first.getByRole("button", clear)).toHaveCount(0);
    release.resolve();
    await expect(cost.getByRole("alert")).toContainText("The expense changed or was removed");
    await expect(amount).toHaveValue("10.00");
    const reset = first.getByRole("button", { name: "Discard draft and show latest cost" });
    await reset.click();
    await expect(amount).toHaveValue("");
    await expect(otherAmount).toHaveValue("");

    await otherAmount.fill("14");
    await otherAmount.press("Enter");
    await expect(amount).toHaveValue("14.00");
    await first.getByRole("button", { name: "Cost details" }).click();
    const form = first.getByRole("dialog", { name: "Edit expense" });
    await form.getByRole("textbox", { name: "Description (optional)" }).fill("Old draft");
    second.once("dialog", (dialog) => void dialog.accept());
    await second.getByRole("button", clear).click();
    await expect(form.getByRole("alert")).toContainText("The expense changed or was removed");
    await otherAmount.fill("23");
    await otherAmount.press("Enter");
    await expect(cost.getByRole("textbox", { name: "Amount", includeHidden: true })).toHaveValue(
      "23.00",
    );
    await expect(form.getByRole("button", { name: "Save expense" })).toHaveCount(0);
    await expect(form.getByRole("button", { name: "Delete" })).toHaveCount(0);
    await expect(form.getByRole("textbox", { name: "Description (optional)" })).toHaveValue(
      "Old draft",
    );
    await form.getByRole("button", { name: "Close", exact: true }).click();
    await expect(amount).toHaveValue("23.00");

    // A blank input still belongs to the original cost, even at an identical replacement price.
    await amount.fill("");
    second.once("dialog", (dialog) => void dialog.accept());
    await second.getByRole("button", clear).click();
    await expect(first.getByRole("button", clear)).toHaveCount(0);
    await otherAmount.fill("23");
    await otherAmount.press("Enter");
    await expect(first.getByRole("button", clear)).toBeDisabled();
    await amount.blur();
    await expect(cost.getByRole("alert")).toContainText("The expense changed or was removed");
    await reset.click();
    await expect(amount).toHaveValue("23.00");
    await expect(otherAmount).toHaveValue("23.00");
  } finally {
    release.resolve();
    await Promise.all([first.close(), second.close()]);
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("each pending cost conflict stays visible when another editor removes the day", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor cost coverage runs once");
  const train = itemForCreate("note", "2027-04-10", { title: "Train tickets" });
  const bus = itemForCreate("note", "2027-04-10", { title: "Bus tickets" });
  const id = await createEmptyTrip([train, bus], "2027-04-12", "USD");
  const first = await browser.newPage();
  const second = await browser.newPage();
  const release = Promise.withResolvers<void>();
  const releaseBus = Promise.withResolvers<void>();
  try {
    await Promise.all([mockGoogle(first), mockGoogle(second)]);
    await Promise.all([first.goto(`/trips/${id}`), second.goto(`/trips/${id}`)]);
    await Promise.all([joinTripAs(first, "Alice"), joinTripAs(second, "Bob")]);
    await first.locator(".entry-select").filter({ hasText: "Train tickets" }).click();
    const pending = await holdIdentityQuote(first, release.promise);
    const amount = first.locator(".item-editor").getByRole("textbox", { name: "Amount" });
    await amount.fill("18");
    await amount.press("Enter");
    await pending.promise;
    await first.getByRole("button", { name: "Close editor" }).click();
    await expect(first.locator(".item-editor")).toHaveCount(0);
    await first.locator(".entry-select").filter({ hasText: "Bus tickets" }).click();
    const pendingBus = await holdIdentityQuote(first, releaseBus.promise);
    await amount.fill("9");
    await amount.press("Enter");
    await pendingBus.promise;
    second.once("dialog", (dialog) => void dialog.accept());
    await second
      .locator(".day-section")
      .first()
      .getByRole("button", { name: /^Delete day / })
      .click();
    await expect(first.locator(".item-editor")).toHaveCount(0);
    release.resolve();
    const notice = first.getByRole("dialog", { name: "Cost details" });
    await expect(notice.getByRole("alert")).toContainText("This draft was not saved");
    await expect(notice).toContainText("Train tickets: 18 USD");
    releaseBus.resolve();
    await notice.getByRole("button", { name: "Close", exact: true }).click();
    await expect(notice).toContainText("Bus tickets: 9 USD");
  } finally {
    release.resolve();
    releaseBus.resolve();
    await Promise.all([first.close(), second.close()]);
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("cost details remain available to copy when the entry disappears", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor cost coverage runs once");
  const item = itemForCreate("note", "2027-04-10", { title: "Day stop" });
  const id = await createEmptyTrip([item], "2027-04-12", "USD");
  const first = await browser.newPage();
  const second = await browser.newPage();
  try {
    await Promise.all([mockGoogle(first), mockGoogle(second)]);
    await Promise.all([first.goto(`/trips/${id}`), second.goto(`/trips/${id}`)]);
    await Promise.all([joinTripAs(first, "Alice"), joinTripAs(second, "Bob")]);
    await first.locator(".entry-select").filter({ hasText: "Day stop" }).click();
    await first.getByRole("button", { name: "Cost details" }).click();
    const form = first.getByRole("dialog", { name: "Add expense" });
    await form.getByRole("textbox", { name: "Description (optional)" }).fill("Train fare");
    await form.getByRole("combobox", { name: /^Category:/ }).click();
    await first.getByRole("option", { name: "Transport", exact: true }).click();
    await form.getByRole("combobox", { name: /^Paid by:/ }).click();
    await first.getByRole("option", { name: "Bob", exact: true }).click();
    await form.getByRole("textbox", { name: "Amount" }).fill("15");
    await form.getByRole("radio", { name: "Shared", exact: true }).check();
    const share = form.getByRole("textbox", { name: "Bob's share in USD" });
    await share.fill("5.00");
    await second.locator(".entry-select").filter({ hasText: "Day stop" }).click();
    second.once("dialog", (dialog) => void dialog.accept());
    await second.getByRole("button", { name: "Delete Day stop", exact: true }).click();
    await expect(first.locator(".item-editor")).toHaveCount(0);
    await expect(form.getByRole("alert")).toContainText("This draft was not saved");
    await expect(form.getByRole("combobox", { name: "Category: Transport" })).toBeDisabled();
    await expect(form.getByRole("combobox", { name: "Paid by: Bob" })).toBeDisabled();
    await expect(form.getByRole("combobox", { name: /Itinerary item.*Day stop/ })).toBeDisabled();
    await expect(form.locator('input[type="date"]')).toHaveValue("2027-04-10");
    await expect(share).toHaveValue("5.00");
    await expect(share).toHaveAttribute("readonly", "");
    await expect(form.getByRole("button", { name: "Save expense" })).toHaveCount(0);
  } finally {
    await Promise.all([first.close(), second.close()]);
    await db.delete(trips).where(eq(trips.id, id));
  }
});

async function holdForeignQuotes(page: Page, release: Promise<void>) {
  // Hold the conversion request locally, including any preview, without contacting a provider.
  await page.route("**/*", async (route) => {
    if (!route.request().postData()?.includes("tripCurrency")) return route.fallback();
    await release;
    await route.abort();
  });
}

test("an item deleted during a quote stays in the unsaved ledger copy with its date", async ({
  page,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor ledger coverage runs once");
  const item = itemForCreate("note", "2027-04-11", { title: "Pier stop" });
  const id = await createEmptyTrip([item], "2027-04-12", "USD");
  const peer = await expensePeer(id, baseURL);
  const release = Promise.withResolvers<void>();
  try {
    await mockGoogle(page);
    await page.goto(`/trips/${id}?view=expenses`);
    await joinTripAs(page, "Alice");
    await page.getByRole("button", { name: "Add expense" }).click();
    const form = page.getByRole("dialog", { name: "Add expense" });
    const attachment = form.getByRole("combobox", { name: /Itinerary item/ });
    const date = form.locator('input[type="date"]');
    await attachment.click();
    await page.getByRole("option", { name: /Pier stop/ }).click();
    await expect(date).toHaveValue("2027-04-11");
    await form.getByRole("combobox", { name: /^Currency:/ }).click();
    await page.getByRole("option", { name: "EUR", exact: true }).click();
    await holdForeignQuotes(page, release.promise);
    await form.getByRole("textbox", { name: "Amount" }).fill("15");
    await form.getByRole("button", { name: "Save expense" }).click();
    await expect(attachment).toBeDisabled();
    removeTripItem(peer.document, item.id);
    setTripField(peer.document, "title", "Pier removed");
    await expect(
      page.getByRole("textbox", { name: "Trip title", includeHidden: true }),
    ).toHaveValue("Pier removed");
    release.resolve();
    await expect(form.getByRole("alert")).toContainText("This draft was not saved");
    await expect(attachment).toHaveAccessibleName(/Pier stop/);
    await expect(date).toHaveValue("2027-04-11");
  } finally {
    release.resolve();
    peer.destroy();
    peer.document.destroy();
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("a participant archived during a quote stays visible and can be removed from the draft", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Two-editor ledger coverage runs once");
  const id = await createEmptyTrip([], "2027-04-12", "USD");
  const first = await browser.newPage();
  const second = await browser.newPage();
  const release = Promise.withResolvers<void>();
  try {
    await Promise.all([mockGoogle(first), mockGoogle(second)]);
    await first.goto(`/trips/${id}?view=expenses`);
    await joinTripAs(first, "Alice");
    await second.goto(`/trips/${id}?view=expenses`);
    await joinTripAs(second, "Bob");
    await expect(first.getByRole("region", { name: "Balances" }).getByText("Bob")).toBeVisible();
    await first.getByRole("button", { name: "Add expense" }).click();
    const form = first.getByRole("dialog", { name: "Add expense" });
    const description = form.getByRole("textbox", { name: "Description (optional)" });
    const amount = form.getByRole("textbox", { name: "Amount" });
    const currency = form.getByRole("combobox", { name: /^Currency:/ });
    const save = form.getByRole("button", { name: "Save expense" });
    await description.fill("Lunch");
    await form.getByRole("radio", { name: "Shared" }).check();
    await currency.click();
    await first.getByRole("option", { name: "EUR", exact: true }).click();
    await holdForeignQuotes(first, release.promise);
    await amount.fill("15");
    await save.click();
    await expect(description).toBeDisabled();
    await expect(currency).toBeDisabled();
    await expect(form.getByRole("button", { name: /Bob/ })).toBeDisabled();
    await second.getByRole("button", { name: "Tripmates: Bob" }).click();
    const tripmates = second.getByRole("dialog", { name: "Tripmates" });
    await tripmates.getByRole("button", { name: "Archive Bob" }).click();
    await tripmates.getByRole("button", { name: "Save", exact: true }).click();
    const archived = form.getByRole("button", { name: /Bob.*archived/i });
    await expect(archived).toHaveAttribute("aria-pressed", "true");
    release.resolve();
    await expect(description).toBeEditable();
    await expect(description).toHaveValue("Lunch");
    await expect(form.getByRole("alert")).toContainText("Archived tripmates cannot be added");
    await expect(save).toBeDisabled();
    await archived.click();
    await currency.click();
    await first.getByRole("option", { name: "USD", exact: true }).click();
    await amount.fill("15");
    await save.click();
    await expect(first.getByRole("button", { name: /Edit Lunch/ })).toContainText("15.00");
  } finally {
    release.resolve();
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
    await form.getByLabel("Note (optional)").fill("Train fare");
    await form.getByRole("checkbox").check();
    await form.getByRole("button", { name: "Record payment" }).click();
    await expect(form).toHaveCount(0);
    await second.getByRole("button", { name: "Settle up" }).click();
    const payment = second.getByRole("button", { name: /Train fare/ });
    await expect(payment).toBeVisible();
    await clickPlannerAction(first, "Undo");
    await expect(second.getByText("No payments recorded yet.")).toBeVisible();
    first.once("dialog", (dialog) => void dialog.accept());
    await clickPlannerAction(first, "Redo");
    await payment.click();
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
  await page.getByRole("button", { name: "Delete trip" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this trip?" });
  await expect(dialog.locator("p strong")).toHaveText("Shared Tokyo plan");
  await dialog.getByLabel("Trip title confirmation").fill("Shared Tokyo plan");
  await dialog.getByRole("button", { name: "Delete trip" }).click();
  await expect(page).toHaveURL("/");
  await expect
    .poll(async () => db.select().from(trips).where(eq(trips.id, tripId)))
    .toHaveLength(0);
  await page.goto(`/trips/${tripId}`);
  await expect(page.getByText("Trip not found", { exact: true })).toBeVisible();
});
