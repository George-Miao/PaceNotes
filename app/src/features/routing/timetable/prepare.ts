import {
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { stringify } from "csv-stringify/sync";
import { schedules } from "./archives";
import { discover } from "./catalogs";
import { cached, getPublic, hash } from "./downloads";
import { downloadOdpt, odptFeeds } from "./odpt";
import { enrichRail } from "./rail";
import { applyRevisions, deduplicate, railSource } from "./selection";
import { type Downloaded, type Feed, HttpError } from "./types";

const mlitUrl = "https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-25/N02-25_GML.zip";
const regional = new Set(["Regional", "ODPT", "BODIK", "Hokkaido Open Data"]);

export function configuration(feeds: Feed[]) {
  const datasets = feeds.map((feed, i) => {
    const path = feed.filename === railSource ? "jp_japan-rail.gtfs.zip" : feed.filename;
    const rt = feed.updateUrl
      ? `\n      rt:\n        - url: ${JSON.stringify(feed.updateUrl)}`
      : "";
    return `    feed${String(i + 1).padStart(4, "0")}:\n      path: ${JSON.stringify(path)}${rt}`;
  });
  return `server:
  host: 127.0.0.1
  port: 8080
  data_attribution_link: https://github.com/George-Miao/PaceNotes/blob/main/docs/routes.md
timetable:
  first_day: TODAY
  num_days: 365
  railviz: false
  with_shapes: true
  datasets:
${datasets.join("\n")}
elevators: false
street_routing: false
osr_footpath: false
geocoding: false
reverse_geocoding: false
`;
}

async function prepareRail(cache: string, work: string, rail: Downloaded) {
  // MLIT publishes immutable, year-specific geometry. Recompute only when the
  // geometry edition or the underlying rail schedule changes.
  const enriched = join(cache, `N02-25-${rail.sha256}.zip`);
  if (!existsSync(enriched)) {
    const mlit = join(cache, "N02-25.zip");
    const geometry = existsSync(mlit) ? mlit : join(work, "geometry.zip");
    if (geometry !== mlit) writeFileSync(geometry, await getPublic(mlitUrl));
    await enrichRail(join(work, rail.filename), geometry, `${enriched}.part`);
    if (geometry !== mlit) renameSync(geometry, mlit);
    renameSync(`${enriched}.part`, enriched);
  }
  linkSync(enriched, join(work, "jp_japan-rail.gtfs.zip"));
  return enriched;
}

export async function prepare(root: string, today: string, token: string) {
  const work = join(root, "timetable-staging");
  const cache = join(root, "archives");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true, mode: 0o700 });
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  const publicFeeds = await discover(getPublic, today);
  const privateFeeds = token ? odptFeeds(today) : [];
  const feeds = new Map(publicFeeds.map((feed) => [feed.url, feed]));
  for (const feed of privateFeeds) feeds.set(feed.url, feed);
  const authenticated = new Set(privateFeeds.map((feed) => feed.url));
  const pending = feeds.values();
  const first = today.replaceAll("-", "");
  const end = new Date(Date.parse(today) + 365 * 86_400_000)
    .toISOString()
    .slice(0, 10)
    .replaceAll("-", "");
  const downloaded: Downloaded[] = [];
  const failures: string[] = [];
  async function download() {
    for (const feed of pending) {
      const fetchBytes = authenticated.has(feed.url)
        ? (url: string) => downloadOdpt(url, token)
        : getPublic;
      try {
        const parts = await cached(cache, feed.url, today, fetchBytes, (bytes) =>
          schedules(bytes, regional.has(feed.catalog)),
        );
        for (const [index, part] of parts.entries()) {
          const { agencies, bytes, period } = part;
          const suffix = parts.length > 1 ? `/${index + 1}` : "";
          const id = feed.id + suffix;
          if (
            (regional.has(feed.catalog) || feed.catalog === "GTFS Data Repository") &&
            (!agencies || !period || period[1] < first || period[0] >= end)
          ) {
            failures.push(`${feed.catalog} ${id}: no service in import window`);
            continue;
          }
          // Catalog strings never become paths. Each revision gets its own
          // workspace file, independent of the unmodified download cache.
          const filename =
            feed.filename === railSource ? railSource : `${hash(feed.url)}-${index}.gtfs.zip`;
          writeFileSync(join(work, filename), bytes, { flag: "wx" });
          downloaded.push({
            ...feed,
            id,
            filename,
            agencies,
            sha256: hash(bytes),
            ...(period && { period }),
          });
        }
      } catch (error) {
        if (
          error instanceof Error &&
          "code" in error &&
          ["ENOSPC", "EIO", "EACCES", "EROFS"].includes(String(error.code))
        )
          throw error;
        const reason = error instanceof HttpError ? error.message : "download or validation failed";
        failures.push(`${feed.catalog} ${feed.id}: ${reason}`);
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, download));
  const selected = applyRevisions(deduplicate(downloaded), work);
  const rail = selected.find((feed) => feed.filename === railSource);
  if (!rail) throw new Error("Missing Japan rail schedule");
  const enriched = await prepareRail(cache, work, rail);
  writeFileSync(join(work, "config.yml"), configuration(selected));
  writeFileSync(
    join(work, "input-sources.tsv"),
    stringify(
      [
        ["catalog", "feed_id", "url", "file", "sha256", "agencies", "trip_updates"],
        ...selected.map((feed) => [
          feed.catalog,
          feed.id,
          feed.url,
          feed.filename,
          feed.sha256,
          feed.agencies,
          feed.updateUrl,
        ]),
      ],
      { delimiter: "\t" },
    ),
  );
  writeFileSync(join(work, "input-failures.txt"), failures.sort().join("\n"));
  const keep = new Set([...feeds.keys()].map((url) => hash(url)));
  for (const name of readdirSync(cache)) {
    const path = join(cache, name);
    if (!/^(?:[a-f0-9]{64}|N02-25-[a-f0-9]{64}\.zip)(?:\.part)?$/.test(name)) continue;
    if (!keep.has(name) && path !== enriched) rmSync(path);
  }
  console.info(
    `MOTIS: prepared ${selected.length} schedules (${selected.filter((feed) => authenticated.has(feed.url)).length} authenticated), ${selected.filter((feed) => feed.updateUrl).length} realtime; skipped ${failures.length}`,
  );
}
