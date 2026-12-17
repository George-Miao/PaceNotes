import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { trips } from "../src/db/schema";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { listenLocal } from "./support/identity-provider";
import { joinTripAs } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("disabling uploads keeps existing files and Google photo choices available", async ({
  page,
  request,
  database,
}) => {
  const probe = createServer();
  const origin = await listenLocal(probe);
  await probe[Symbol.asyncDispose]();
  const item = itemForCreate("place", "2027-04-10", {
    id: "garden",
    title: "Spring garden",
    place: { placeId: "photo-stop" },
  });
  const note = itemForCreate("note", "2027-04-10", { id: "memo", title: "Packing list" });
  const tripId = await createEmptyTrip([item, note]);
  const path = `/media/${tripId}`;
  const app = spawn(process.execPath, [".output/server/index.mjs"], {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: new URL(origin).port,
      PACENOTES_UPLOADS_ENABLED: "false",
    },
    stdio: "ignore",
  });
  try {
    const jpeg = await page.evaluate(() =>
      document.createElement("canvas").toDataURL("image/jpeg"),
    );
    const cover = {
      headers: { "X-PaceNotes-Item": item.id, "Content-Type": "image/jpeg" },
      data: Buffer.from(jpeg.slice(jpeg.indexOf(",") + 1), "base64"),
    };
    const ticket = {
      headers: {
        "X-PaceNotes-Item": item.id,
        "X-PaceNotes-File": "ticket.txt",
        "Content-Type": "application/octet-stream",
      },
      data: Buffer.from("Admission for two"),
    };
    // Save the files through the normal server before the restricted server opens this trip.
    for (const file of [cover, ticket]) {
      expect((await request.post(path, file)).status()).toBe(204);
    }
    await expect
      .poll(async () => (await request.get(`${origin}/health/ready`).catch(() => null))?.status())
      .toBe(200);
    for (const file of [cover, ticket]) {
      expect((await request.post(origin + path, file)).status()).toBe(403);
    }

    await page.goto(`${origin}/trips/${tripId}`);
    await joinTripAs(page, "Traveller");
    const editor = page.locator(".item-editor");
    const entries = page.locator(".itinerary-entry");
    await entries.filter({ hasText: note.title }).locator(".entry-select").click();
    const close = page.getByRole("button", { name: "Close editor" });
    await expect(close).toBeVisible();
    await expect(editor.getByRole("button", { name: /Upload/ })).toHaveCount(0);
    await expect(editor.getByRole("region", { name: "Attachments" })).toHaveCount(0);
    await close.click();
    await entries.filter({ hasText: item.title }).locator(".entry-select").click();
    const photo = editor.locator("img").first();
    await expect(photo).toHaveAttribute("src", /^\/media\//);
    await expect
      .poll(() => photo.evaluate((img) => img instanceof HTMLImageElement && img.naturalWidth))
      .toBeGreaterThan(0);
    await expect(editor.getByRole("button", { name: "Upload file" })).toHaveCount(0);
    const link = editor.getByRole("link", { name: "ticket.txt" });
    const pathToFile = await link.getAttribute("href");
    if (!pathToFile) throw new Error("Missing ticket link");
    const url = origin + pathToFile;
    expect(await (await request.get(url)).body()).toEqual(ticket.data);
    await editor.getByRole("button", { name: "Delete ticket.txt" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(editor.getByRole("region", { name: "Attachments" })).toHaveCount(0);
    expect((await request.get(url)).status()).toBe(404);

    await editor.getByRole("button", { name: "Edit image" }).click();
    const picker = page.getByRole("dialog", { name: "Edit image" });
    const choice = picker.getByRole("button", { name: "Choose photo 2" });
    await expect(choice).toBeEnabled();
    await expect(picker.getByRole("button", { name: "Upload image" })).toHaveCount(0);
    await expect(page.locator("input[type=file]")).toHaveCount(0);
    await choice.click();
    await expect(photo).toHaveAttribute("src", /view=Bridge/);
  } finally {
    if (app.exitCode === null && app.signalCode === null) {
      const closed = once(app, "exit");
      app.kill("SIGKILL");
      await closed;
    }
    await database.delete(trips).where(eq(trips.id, tripId));
  }
});
