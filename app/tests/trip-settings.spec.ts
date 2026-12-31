import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { db } from "../src/db/client";
import { documents, trips } from "../src/db/schema";
import { readTripDocument } from "../src/features/collaboration/document";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { clickPlannerAction, openMap } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("trip language localizes existing Google places and routes", async ({ page }) => {
  const id = await createEmptyTrip([
    itemForCreate("place", "2027-04-10", {
      title: "",
      place: { placeId: "language-place-one" },
    }),
    itemForCreate("place", "2027-04-10", {
      title: "",
      place: { placeId: "language-place-two" },
    }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Language test");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    await expect(page.locator(".entry-select").first()).toHaveText("Test destination");

    await clickPlannerAction(page, "Trip settings");
    const dialog = page.getByRole("dialog", { name: "Trip settings" });
    const language = dialog.getByRole("combobox", { name: /^Trip language:/ });
    await expect(language).toHaveAccessibleName("Trip language: Follow UI language (English)");
    await language.click();
    const languages = page.getByRole("listbox", { name: "Trip language" });
    await expect(languages.getByRole("option", { name: "简体中文" })).toBeVisible();
    await expect(languages.getByRole("option", { name: "繁體中文" })).toBeVisible();
    await languages.getByRole("option", { name: "简体中文" }).click();
    await expect(language).toHaveAccessibleName("Trip language: 简体中文");
    await dialog.getByRole("button", { name: "Save settings" }).click();

    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
    await expect(page.locator(".entry-select").first()).toHaveText("简体-language-place-one");
    const placeLanguages = await page.evaluate(
      () =>
        (
          globalThis as typeof globalThis & {
            __pacenotesPlaceLanguages?: string[];
          }
        ).__pacenotesPlaceLanguages ?? [],
    );
    expect(placeLanguages).toContain("zh-CN");
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                __pacenotesRouteLanguages?: string[];
              }
            ).__pacenotesRouteLanguages ?? [],
        ),
      )
      .toContain("zh-CN");
    await expect(page.locator(".transport-leg").first()).toContainText("10 min - 1.0 km");
    await page.getByRole("button", { name: "Calendar", exact: true }).click();
    await expect(page.locator("[data-calendar-route-duration]").first()).toContainText("10 min");
    await openMap(page);
    await page.getByRole("button", { name: "Map location: Museum", exact: true }).click();
    await expect(page.getByRole("heading", { name: "简体-museum" })).toBeVisible();
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("trip settings control language, units, default travel, and persist", async ({ page }) => {
  const id = await createEmptyTrip([
    itemForCreate("place", "2027-04-10", {
      title: "Museum",
      place: { placeId: "museum" },
    }),
    itemForCreate("place", "2027-04-10", {
      title: "Cafe",
      place: { placeId: "cafe" },
    }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Settings editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);

    await expect(page.locator(".transport-leg").first()).toContainText("10 min - 1.0 km");
    await page.locator(".day-section").first().getByRole("button", { name: "Place" }).click();
    await page.locator("gmp-place-autocomplete").evaluate((element) => {
      element.dispatchEvent(
        Object.assign(new Event("gmp-select"), {
          placePrediction: {
            toPlace: () => ({
              id: "near-settings-place",
              displayName: "Test destination",
              location: { lat: () => 35.001, lng: () => 139 },
              fetchFields: async () => {},
            }),
          },
        }),
      );
    });
    const nearPlaceUnit = page
      .locator(".itinerary-unit")
      .filter({ has: page.locator(".entry-select").filter({ hasText: /^Test destination$/ }) })
      .last();
    await expect(nearPlaceUnit.getByRole("combobox", { name: "Travel mode: Walk" })).toBeVisible();

    await clickPlannerAction(page, "Trip settings");
    const settings = page.getByRole("dialog", { name: "Trip settings" });
    const uiLanguage = settings.getByRole("combobox", { name: "UI language: English" });
    const tripLanguage = settings.getByRole("combobox", {
      name: "Trip language: Follow UI language (English)",
    });
    await expect(uiLanguage).toBeVisible();
    await expect(tripLanguage).toBeVisible();
    await expect(settings.getByRole("checkbox", { name: /Gohan/ })).toHaveCount(0);
    await expect(settings.getByRole("combobox", { name: "Distance units: Metric" })).toBeVisible();
    await expect(
      settings.getByRole("combobox", { name: "Default transportation: Car" }),
    ).toBeVisible();
    const calendarStart = settings.getByRole("combobox", {
      name: "Calendar day starts: 06:00",
    });
    await calendarStart.click();
    await expect(
      page.getByRole("listbox", { name: "Calendar day starts" }).getByRole("option"),
    ).toHaveCount(24);
    await calendarStart.press("Escape");
    await page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    await clickPlannerAction(page, "Trip settings");
    await page.mouse.click(4, 4);
    await expect(settings).toHaveCount(0);

    await clickPlannerAction(page, "Trip settings");
    await settings.getByRole("combobox", { name: "Distance units: Metric" }).click();
    await page
      .getByRole("listbox", { name: "Distance units" })
      .getByRole("option", { name: "Imperial" })
      .click();
    let discardPrompt = "";
    page.once("dialog", (dialog) => {
      discardPrompt = dialog.message();
      void dialog.dismiss();
    });
    await page.keyboard.press("Escape");
    await expect(settings).toBeVisible();
    expect(discardPrompt).toBe("Discard unsaved trip settings?");
    await expect(
      settings.getByRole("combobox", { name: "Distance units: Imperial" }),
    ).toBeVisible();

    page.once("dialog", (dialog) => dialog.accept());
    await page.mouse.click(4, 4);
    await expect(settings).toHaveCount(0);
    await clickPlannerAction(page, "Trip settings");
    await expect(settings.getByRole("combobox", { name: "Distance units: Metric" })).toBeVisible();
    await uiLanguage.click();
    await page
      .getByRole("listbox", { name: "UI language" })
      .getByRole("option", { name: "Français" })
      .click();
    await settings.getByRole("combobox", { name: "Distance units: Metric" }).click();
    await page
      .getByRole("listbox", { name: "Distance units" })
      .getByRole("option", { name: "Imperial" })
      .click();
    await settings.getByRole("combobox", { name: "Default transportation: Car" }).click();
    await page
      .getByRole("listbox", { name: "Default transportation" })
      .getByRole("option", { name: "Walk" })
      .click();
    await calendarStart.click();
    await page
      .getByRole("listbox", { name: "Calendar day starts" })
      .getByRole("option", { name: "07:00" })
      .click();
    await settings.getByRole("button", { name: "Save settings" }).click();

    await expect(page.locator(".day-heading h2").first()).toContainText("samedi 10 avril");
    await page.getByRole("button", { name: "Calendrier", exact: true }).click();
    const calendarHourLabels = page.locator("[data-calendar-time-gutter] time");
    await expect(calendarHourLabels.first()).toHaveText("07:00");
    await expect(calendarHourLabels.last()).toHaveText("31:00");
    await page.getByRole("button", { name: "Itinéraire", exact: true }).click();
    await expect(page.locator(".transport-leg").first()).toContainText(/10\s*min - 0,6\s*mi/);
    await page.locator(".day-section").first().getByRole("button", { name: "Lieu" }).click();
    await page.locator("gmp-place-autocomplete").evaluate((element) => {
      element.dispatchEvent(
        Object.assign(new Event("gmp-select"), {
          placePrediction: {
            toPlace: () => ({
              id: "settings-place",
              displayName: "Test destination",
              location: { lat: () => 35.6762, lng: () => 139.6503 },
              fetchFields: async () => {},
            }),
          },
        }),
      );
    });
    const addedUnit = page
      .locator(".itinerary-unit")
      .filter({ has: page.locator(".entry-select").filter({ hasText: /^Test destination$/ }) })
      .last();
    await expect(
      addedUnit.getByRole("combobox", { name: "Mode de déplacement: Marche" }),
    ).toBeVisible();

    await expect
      .poll(async () => {
        const [stored] = await db.select().from(documents).where(eq(documents.name, id));
        if (!stored) return null;
        const document = new Y.Doc();
        Y.applyUpdate(document, new Uint8Array(stored.data));
        const snapshot = readTripDocument(document);
        document.destroy();
        return {
          tripLanguage: snapshot.tripLanguage,
          distanceUnit: snapshot.distanceUnit,
          defaultTravelMode: snapshot.defaultTravelMode,
          calendarStartHour: snapshot.calendarStartHour,
        };
      })
      .toEqual({
        tripLanguage: null,
        distanceUnit: "imperial",
        defaultTravelMode: "WALKING",
        calendarStartHour: 7,
      });
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("pacenotes-ui-language")))
      .toBe("fr");
    await page.reload();
    await clickPlannerAction(page, "Paramètres du voyage");
    const savedSettings = page.getByRole("dialog", { name: "Paramètres du voyage" });
    await expect(
      savedSettings.getByRole("combobox", { name: "Langue de l’interface: Français" }),
    ).toBeVisible();
    await expect(
      savedSettings.getByRole("combobox", {
        name: "Langue du voyage: Utiliser la langue de l’interface (Français)",
      }),
    ).toBeVisible();
    await expect(
      savedSettings.getByRole("combobox", { name: "Unités de distance: Impérial" }),
    ).toBeVisible();
    await expect(
      savedSettings.getByRole("combobox", { name: "Transport par défaut: Marche" }),
    ).toBeVisible();
    await expect(
      savedSettings.getByRole("combobox", { name: "Début du jour du calendrier: 07:00" }),
    ).toBeVisible();
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("trip language can override the local UI language", async ({ page }) => {
  const id = await createEmptyTrip();
  try {
    await page.addInitScript(() => localStorage.setItem("pacenotes-ui-language", "ja"));
    await page.goto(`/trips/${id}`);
    const join = page.getByRole("dialog", { name: "この旅行であなたは誰ですか？" });
    await join.getByRole("textbox", { name: "新しい旅行仲間" }).fill("言語の確認");
    await join.getByRole("button", { name: "旅行仲間を作成" }).click();
    await expect(join).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                __pacenotesPlaceLanguages?: string[];
              }
            ).__pacenotesPlaceLanguages?.at(-1) ?? "",
        ),
      )
      .toBe("ja");

    await page.getByRole("button", { name: "4月10日土曜日の操作", exact: true }).click();
    await page.getByRole("menuitem", { name: "メモを追加" }).click();
    await expect(page.locator(".entry-select").first()).toHaveText("新しいメモ");

    await clickPlannerAction(page, "旅行設定");
    const settings = page.getByRole("dialog", { name: "旅行設定" });
    const uiLanguage = settings.getByRole("combobox", { name: "UIの言語: 日本語" });
    const tripLanguage = settings.getByRole("combobox", {
      name: "旅行の言語: UIの言語に合わせる（日本語）",
    });
    await expect(uiLanguage).toBeVisible();
    await expect(tripLanguage).toBeVisible();
    const [uiBox, tripBox] = await Promise.all([
      uiLanguage.boundingBox(),
      tripLanguage.boundingBox(),
    ]);
    expect(uiBox?.y).toBe(tripBox?.y);
    await tripLanguage.click();
    await page
      .getByRole("listbox", { name: "旅行の言語" })
      .getByRole("option", { name: "Français" })
      .click();
    await settings.locator('button[type="submit"]').click();

    await expect
      .poll(async () => {
        const [stored] = await db.select().from(documents).where(eq(documents.name, id));
        if (!stored) return null;
        const document = new Y.Doc();
        Y.applyUpdate(document, new Uint8Array(stored.data));
        const tripLanguage = readTripDocument(document).tripLanguage;
        document.destroy();
        return tripLanguage;
      })
      .toBe("fr");
    await clickPlannerAction(page, "旅行設定");
    const savedSettings = page.getByRole("dialog", { name: "旅行設定" });
    const savedUiLanguage = savedSettings.getByRole("combobox", { name: "UIの言語: 日本語" });
    const savedTripLanguage = savedSettings.getByRole("combobox", {
      name: "旅行の言語: Français",
    });
    await expect(savedUiLanguage).toBeVisible();
    await expect(savedTripLanguage).toBeVisible();
    await savedUiLanguage.click();
    await page
      .getByRole("listbox", { name: "UIの言語" })
      .getByRole("option", { name: "Deutsch" })
      .click();
    await expect(savedTripLanguage).toHaveAccessibleName("旅行の言語: Français");
    await page.getByRole("dialog", { name: "旅行設定" }).locator('button[type="submit"]').click();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("pacenotes-ui-language")))
      .toBe("de");
    await openMap(page);
    await page.getByRole("button", { name: "Google Places durchsuchen" }).click();
    await expect(page.locator("gmp-place-autocomplete")).toHaveJSProperty(
      "requestedLanguage",
      "fr",
    );
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                __pacenotesPlaceLanguages?: string[];
              }
            ).__pacenotesPlaceLanguages?.at(-1) ?? "",
        ),
      )
      .toBe("fr");
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});
