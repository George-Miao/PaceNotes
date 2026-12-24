import { expect, it } from "vitest";
import { regionalFeeds, snapshots } from "./regional";

it("limits municipal fallback to the original published URLs", () => {
  const komaki = "https://www.city.komaki.aichi.jp/material/files/group/88/gtfs20260401part1.zip";
  expect(snapshots.get(komaki)).toBe("komaki");
  expect(snapshots.has(komaki.replace("part1", "part2"))).toBe(false);
  expect(snapshots.get("https://opendata.pref.saitama.lg.jp/resource_download/4797")).toBe(
    "saitama-bus",
  );
  expect(snapshots.has("https://www.city.daito.lg.jp/uploaded/attachment/41955.zip")).toBe(false);
});

it("keeps distinct regional releases and exact case-sensitive publisher names", () => {
  const feeds = new Map(regionalFeeds().map((feed) => [feed.id, feed.url]));
  expect(feeds.get("matsue")).toBe(
    "https://matsuekk.rgr.jp/wp-content/uploads/2026/10/GTFS1101-2.zip",
  );
  expect(feeds.get("matsue-holiday")).toBe(
    "https://matsue-bus.jp/wp-content/uploads/2026/12/GTFS20261230.zip",
  );
  expect(feeds.get("akita-YuzawaCity_Bus(DaimonLine)")).toBe(
    "https://www.akita-bus.or.jp/~akita-gtfs/YuzawaCity_Bus(DaimonLine).zip",
  );
  expect(feeds.get("HakodateCity/Alllines")).toBe(
    "https://api-public.odpt.org/api/v4/files/odpt/HakodateCity/Alllines.zip?date=current",
  );
});
