import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { clickPlannerAction, joinTripAs } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("daily weather follows visits, transport arrivals and the destination without refetching across views", async ({
  page,
}) => {
  const days = ["2027-04-10", "2027-04-11", "2027-04-12"] as const;
  await page.clock.setFixedTime(new Date("2027-04-09T16:00:00Z"));
  const requests: URL[] = [];
  await page.route("https://api.open-meteo.com/**", (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const forecasts = url.searchParams
      .get("latitude")
      ?.split(",")
      .map((latitude) => {
        const high = Number(latitude) === 34.972 ? 10 : Number(latitude) === 36.036 ? 20 : 30;
        return {
          daily: {
            time: days,
            weather_code: [0, 61, 71],
            temperature_2m_min: [-2.3, 0, 5],
            temperature_2m_max: [high, high + 1, high + 2],
          },
        };
      });
    return route.fulfill({ json: forecasts });
  });
  const id = await createEmptyTrip([
    itemForCreate("note", days[0], { title: "Before breakfast" }),
    itemForCreate("place", days[0], { place: { placeId: "cafe" }, title: "Breakfast" }),
    itemForCreate("transport", days[1], {
      transport: {
        from: { placeId: "cafe" },
        to: { placeId: "museum" },
        mode: "train",
        customMode: "",
      },
    }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Weather editor");
    const headers = page.locator(".day-heading");
    const clear = headers.nth(0).getByRole("button", { name: /Clear · Low -2°C · High 10°C/ });
    await expect(clear).toBeVisible();
    await expect(
      headers.nth(1).getByRole("button", { name: /Rain · Low 0°C · High 21°C/ }),
    ).toBeVisible();
    await expect(
      headers.nth(2).getByRole("button", { name: /Snow · Low 5°C · High 32°C/ }),
    ).toBeVisible();
    await clear.click();
    const popup = page.getByRole("dialog", { name: "Izu" });
    await expect(popup.getByRole("link", { name: "GeoNames" })).toBeVisible();
    await expect(popup.getByRole("link", { name: /Open-Meteo/ })).toHaveAttribute(
      "href",
      "https://open-meteo.com/en/licence",
    );
    await page.keyboard.press("Escape");
    await expect(popup).not.toBeVisible();
    await clickPlannerAction(page, "Trip settings");
    const settings = page.getByRole("dialog", { name: "Trip settings" });
    await settings.getByRole("combobox", { name: "Distance units: Metric" }).click();
    await page.getByRole("option", { name: "Imperial" }).click();
    await settings.getByRole("button", { name: "Save settings" }).click();
    await expect(
      headers.nth(0).getByRole("button", { name: /Clear · Low 28°F · High 50°F/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Calendar", exact: true }).click();
    const calendar = page.locator('[data-calendar-day-header="2027-04-11"]');
    await expect(
      calendar.getByRole("button", { name: /Rain · Low 32°F · High 70°F/ }),
    ).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.searchParams.get("timezone")).toBe("Asia/Tokyo");
    // The provider must receive GeoNames city centres, not rounded Google stops.
    expect(requests[0]?.searchParams.get("latitude")?.split(",").sort()).toEqual([
      "34.972",
      "35.589",
      "36.036",
    ]);
    expect(requests[0]?.searchParams.get("longitude")?.split(",").sort()).toEqual([
      "0.069",
      "138.946",
      "139.961",
    ]);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});
