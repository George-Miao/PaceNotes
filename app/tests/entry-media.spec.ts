import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { entryFiles, trips } from "../src/db/schema";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { joinTripAs } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("entry photos and tickets stay with the entry across reloads", async ({ page, database }) => {
  const item = itemForCreate("place", "2027-04-10", {
    id: "garden",
    title: "Spring garden",
    place: { placeId: "photo-stop" },
  });
  const tripId = await createEmptyTrip([item]);
  const other = await createEmptyTrip([item]);
  try {
    await page.goto(`/trips/${tripId}`);
    await joinTripAs(page, "Traveller");
    const card = page.locator(".itinerary-entry").filter({ hasText: item.title });
    const thumbnail = card.locator("[data-entry-photo]");
    const editor = page.locator(".item-editor");
    const cover = editor.locator("img").first();
    const pencil = editor.getByRole("button", { name: "Edit image" });
    const dialog = page.getByRole("dialog", { name: "Edit image" });
    await expect(thumbnail).toHaveAttribute("src", /view=Garden/);
    const gardenUrl = await thumbnail.getAttribute("src");
    await expect(card.getByRole("link", { name: "Garden" })).toHaveCount(0);
    await card.locator(".entry-select").click();
    expect(await cover.getAttribute("src")).toBe(gardenUrl);
    await expect(thumbnail).toHaveCount(0);
    const credit = editor.getByRole("link", { name: "Garden", exact: true });
    await expect(credit).toHaveAttribute("href", "https://example.com/Garden");
    const panelBox = await editor.boundingBox();
    const coverBox = await cover.boundingBox();
    const creditBox = await credit.boundingBox();
    if (!panelBox || !coverBox || !creditBox) throw new Error("Missing editor photo or credit");
    expect(coverBox.width).toBeGreaterThanOrEqual(panelBox.width - 2);
    expect(coverBox.y - panelBox.y).toBeLessThanOrEqual(1);
    expect(creditBox.x).toBeGreaterThan(coverBox.x + coverBox.width / 2);
    expect(creditBox.y).toBeGreaterThan(coverBox.y + coverBox.height / 2);
    expect(creditBox.y + creditBox.height).toBeLessThanOrEqual(coverBox.y + coverBox.height);
    await pencil.click();
    const choice = dialog.getByRole("button", { name: "Choose photo 2" });
    const author = dialog.getByRole("link", { name: "Bridge", exact: true });
    await expect(author).toHaveAttribute("href", "https://example.com/Bridge");
    const choiceBox = await choice.boundingBox();
    const authorBox = await author.boundingBox();
    if (!choiceBox || !authorBox) throw new Error("Missing photo choice or credit");
    expect(authorBox.x).toBeGreaterThan(choiceBox.x + choiceBox.width / 2);
    expect(authorBox.y).toBeGreaterThan(choiceBox.y + choiceBox.height / 2);
    expect(authorBox.y + authorBox.height).toBeLessThanOrEqual(choiceBox.y + choiceBox.height);
    await choice.click();
    await expect(cover).toHaveAttribute("src", /view=Bridge/);
    await editor.getByRole("button", { name: "Close editor" }).click();
    await expect(thumbnail).toHaveAttribute("src", /view=Bridge/);
    await page.reload();
    await expect(thumbnail).toHaveAttribute("src", /view=Bridge/);
    await card.locator(".entry-select").click();
    await pencil.click();
    const imageInput = dialog.locator("input[type=file]");
    await imageInput.setInputFiles({
      name: "invalid.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("not an image"),
    });
    await expect(dialog.getByRole("alert")).toBeVisible();
    await imageInput.setInputFiles({
      name: "cover.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await expect(dialog).toHaveCount(0);
    await expect(cover).toHaveAttribute("src", /^\/media\//);
    await expect(thumbnail).toHaveCount(0);
    await expect
      .poll(() => cover.evaluate((img) => img instanceof HTMLImageElement && img.naturalWidth))
      .toBe(1);
    const photo = await cover.getAttribute("src");
    if (!photo) throw new Error("Missing uploaded photo");
    expect((await page.request.get(photo)).headers()["content-type"]).toBe("image/jpeg");
    await expect(editor.getByRole("link", { name: "Bridge" })).toHaveCount(0);
    await pencil.click();
    await dialog.getByRole("button", { name: "Use default image" }).click();
    await expect(cover).toHaveAttribute("src", /view=Garden/);
    expect((await page.request.get(photo)).status()).toBe(404);

    const name = "乗車券 (1).pdf";
    const buffer = Buffer.from([0, 9, 64, 255]);
    const panel = editor.getByRole("region", { name: "Attachments" });
    const chooser = page.waitForEvent("filechooser");
    await panel.getByRole("button", { name: "Upload file" }).click();
    await (await chooser).setFiles({ name, mimeType: "application/pdf", buffer });
    const link = card.getByRole("link", { name });
    await expect(link).toBeVisible();
    await page.reload();
    await expect(link).toBeVisible();
    const photoBox = await thumbnail.boundingBox();
    const linkBox = await link.boundingBox();
    if (!photoBox || !linkBox) throw new Error("Missing ticket or photo");
    expect(linkBox.x + linkBox.width).toBeLessThanOrEqual(photoBox.x);
    expect(photoBox.y + photoBox.height).toBeGreaterThanOrEqual(linkBox.y + linkBox.height);
    const url = await link.getAttribute("href");
    if (!url) throw new Error("Missing file link");
    expect((await page.request.get(url.replace(tripId, other))).status()).toBe(404);
    const downloading = page.waitForEvent("download");
    await link.click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(name);
    expect(await readFile(await download.path())).toEqual(buffer);
    await expect(editor).toHaveCount(0);
    await card.locator(".entry-select").click();
    await panel.getByRole("button", { name: `Delete ${name}` }).click();
    const confirmation = page.getByRole("dialog", { name: `Delete ${name}?` });
    await confirmation.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(confirmation).toHaveCount(0);
    await expect(link).toHaveCount(0);
    expect((await page.request.get(url)).status()).toBe(404);
    expect(await database.select().from(entryFiles).where(eq(entryFiles.tripId, tripId))).toEqual(
      [],
    );
  } finally {
    for (const id of [tripId, other]) await database.delete(trips).where(eq(trips.id, id));
  }
});

test("rejects invalid covers and file names without saving an object", async ({
  request,
  database,
}) => {
  const item = itemForCreate("note", "2027-04-10", { id: randomUUID(), title: "Boarding pass" });
  const tripId = await createEmptyTrip([item]);
  try {
    const path = `/media/${tripId}`;
    const headers = { "X-PaceNotes-Item": item.id };
    const file = {
      ...headers,
      "Content-Type": "application/octet-stream",
      "X-PaceNotes-File": "ticket.html",
    };
    const data = Buffer.from("<html>not a photo</html>");
    expect(
      (
        await request.post(path, { headers: { ...headers, "Content-Type": "image/jpeg" }, data })
      ).status(),
    ).toBe(415);
    expect(
      (
        await request.post(path, { headers: { ...file, "X-PaceNotes-File": "..%2Fticket" }, data })
      ).status(),
    ).toBe(400);
    expect(
      (
        await request.post(path, { headers: { ...file, "X-PaceNotes-Item": "missing" }, data })
      ).status(),
    ).toBe(404);
    expect(
      (
        await request.post(path, { headers: file, data: Buffer.alloc(10 * 1024 * 1024 + 1) })
      ).status(),
    ).toBe(413);
    expect(await database.select().from(entryFiles).where(eq(entryFiles.tripId, tripId))).toEqual(
      [],
    );
  } finally {
    await database.delete(trips).where(eq(trips.id, tripId));
  }
});
