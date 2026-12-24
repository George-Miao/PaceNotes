import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { schedules } from "./archives";
import { cached, hash } from "./downloads";
import { configuration } from "./prepare";
import { latest } from "./runtime.server";
import { deduplicate } from "./selection";
import { type Downloaded, HttpError, japanDay } from "./types";

function directory() {
  const dir = mkdtempSync(join(tmpdir(), "pace-feeds-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

it("reuses only validated downloads for the current Japan service day", async () => {
  const dir = directory();
  const url = "https://example.org/live.zip";
  const load = vi
    .fn()
    .mockResolvedValueOnce(readFileSync("snapshots/obu.zip"))
    .mockResolvedValueOnce(Buffer.from("not a zip"))
    .mockRejectedValueOnce(new HttpError(403));
  const get = () => cached(dir, url, japanDay(), load, (bytes) => schedules(bytes, true));
  const first = await get();
  expect((await get())[0]?.agencies).toBe(first[0]?.agencies);
  expect(load).toHaveBeenCalledTimes(1);
  const file = join(dir, hash(url));
  utimesSync(file, 1, 1);
  await expect(get()).rejects.toThrow(/ZIP/);
  expect(readFileSync(file)).toEqual(readFileSync("snapshots/obu.zip"));
  await expect(get()).rejects.toThrow("HTTP 403");
});

it("does not serve an authenticated or incomplete generation after redeployment without a token", async () => {
  const dir = directory();
  const now = "2026-12-24";
  const previous = "2.11.4-v1-public-2026-12-23";
  const privateName = `2.11.4-v1-odpt-${now}`;
  for (const name of [previous, privateName, `2.11.4-v1-public-${now}`]) {
    const subdir = join(dir, name);
    mkdirSync(subdir);
    for (const file of ["tt.bin", "config.yml", "tags.bin", "shapes_data.bin"]) {
      if (file !== "tags.bin" || name === previous || name === privateName)
        writeFileSync(join(subdir, file), "ok");
    }
  }
  expect(await latest(dir, true, now)).toBe(privateName);
  expect(await latest(dir, false, now)).toBe(previous);
  expect(japanDay(Date.parse("2026-12-24T15:00:00Z"))).toBe("2026-12-25");
});

it("keeps parallel routes but polls a shared update once and removes known and exact mirrors", () => {
  const feed = (catalog: string, id: string, sha256 = id): Downloaded => ({
    catalog,
    id,
    sha256,
    agencies: "shared",
    url: `https://example.org/${id}`,
    filename: `${id}.zip`,
    updateUrl: "https://example.org/live",
  });
  const selected = deduplicate([
    feed("Transitous", "jp_hiroden"),
    feed("Hiroshima Bus Association", "hiroden"),
    feed("Regional", "another-route"),
    feed("Transitous", "mirror", "another-route"),
  ]);
  expect(selected.map(({ id }) => id)).toEqual(["hiroden", "another-route"]);
  expect(configuration(selected).match(/https:\/\/example.org\/live/g)).toHaveLength(1);
});
