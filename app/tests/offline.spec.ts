import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { joinTripAs } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("a cold offline launch reads the saved trip but cannot edit it", async ({ page, context }) => {
  const day = "2027-04-10";
  const id = await createEmptyTrip([
    itemForCreate("note", day, { title: "Rail pass", details: "Meet at **platform 3**." }),
    itemForCreate("reservation", day, {
      place: { placeId: "museum" },
      title: "Evening tour",
      startTime: "18:00",
      reservation: { provider: "Welcome desk", confirmation: "TOUR-42" },
    }),
    itemForCreate("note", null, { title: "Pack raincoats" }),
  ]);
  const path = `/trips/${id}`;
  try {
    await page.goto(path);
    await joinTripAs(page, "Traveller");
    const title = page.getByRole("textbox", { name: "Trip title", exact: true });
    await title.fill("Weekend in Tokyo");
    await title.press("Enter");
    await Promise.all([
      page.evaluate(async () => {
        await navigator.serviceWorker.ready;
      }),
      // Wait for the edit to reach the real server, not just the local input.
      expect
        .poll(async () => {
          const [trip] = await db
            .select({ title: trips.title })
            .from(trips)
            .where(eq(trips.id, id));
          return trip?.title;
        })
        .toBe("Weekend in Tokyo"),
    ]);
    // Reopening a page must not depend on a running React tree, socket or HTTP cache.
    const reader = await context.newPage();
    await page.goto("about:blank");
    const sockets: string[] = [];
    reader.on("websocket", (ws) => sockets.push(new URL(ws.url()).pathname));
    await context.setOffline(true);
    await reader.goto("/");
    const saved = reader.getByRole("link", { name: /Weekend in Tokyo/ });
    await expect(saved).toBeVisible();
    const logo = reader.getByRole("link", { name: "PaceNotes home" }).locator("img");
    await expect
      .poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);
    await saved.click();
    await expect(reader.getByRole("heading", { name: "Weekend in Tokyo" })).toBeVisible();
    const status = reader.locator(".planner-header").getByRole("status");
    await expect(status).toContainText("Offline");
    await expect(status).toContainText("Read-only");
    await expect(reader.getByRole("textbox", { name: "Trip title" })).toHaveCount(0);
    await expect(reader.getByRole("button", { name: "Map", exact: true })).toHaveCount(0);
    await expect(
      reader.locator("[data-rfd-draggable-id], .entry-select[aria-keyshortcuts], .item-editor"),
    ).toHaveCount(0);
    await reader.getByRole("button", { name: "Rail pass", exact: true }).click();
    await expect(reader.locator(".markdown-preview strong")).toHaveText("platform 3");
    await reader.getByRole("button", { name: "Evening tour", exact: true }).click();
    await expect(reader.getByText(/TOUR-42/)).toBeVisible();
    await expect(reader.getByText("Pack raincoats")).toBeVisible();
    await reader.goto(`${path}?view=calendar#${day}`);
    await expect(reader.locator("[data-trip-calendar]")).toContainText("Evening tour");
    await reader.getByRole("button", { name: "Expenses", exact: true }).click();
    await expect(reader.getByText("No expenses yet.")).toBeVisible();
    await expect(reader.getByRole("button", { name: "Add expense" })).toHaveCount(0);
    await reader.goto("/trips/missing-itinerary-0000");
    await expect(reader.getByText("This trip is not saved on this device.")).toBeVisible();
    await expect(reader.getByText("Evening tour")).toHaveCount(0);
    await reader.goto(path);
    await expect(reader.getByText("Evening tour")).toBeVisible();
    expect(sockets).toEqual([]);
    expect(
      await reader.evaluate(async () => {
        for (const name of await caches.keys()) {
          for (const request of await (await caches.open(name)).keys()) {
            const url = new URL(request.url);
            if (
              url.origin !== location.origin ||
              /^\/(trips|auth|media|api|_serverFn)\//.test(url.pathname)
            )
              return true;
          }
        }
        return false;
      }),
    ).toBe(false);
    await reader.route("https://**/*", (route) => route.abort());
    await context.setOffline(false);
    await expect(status).toContainText("Connected");
    await expect(reader.getByRole("textbox", { name: "Trip title" })).toBeEditable();
    await reader.goto("/");
    await reader.getByRole("button", { name: "Forget" }).click();
    await expect(reader.getByText("No recent trips.")).toBeVisible();
    await context.setOffline(true);
    await reader.goto(path);
    await expect(reader.getByText("This trip is not saved on this device.")).toBeVisible();
    await expect(saved).toHaveCount(0);
  } finally {
    await context.setOffline(false);
    await db.delete(trips).where(eq(trips.id, id));
  }
});
