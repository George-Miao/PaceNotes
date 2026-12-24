import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { excludePeriod } from "./calendars";
import { hash } from "./downloads";
import type { Downloaded, Feed } from "./types";

export const railSource = "jp_japan-rail.source.gtfs.zip";
const priority = [
  "GTFS Data Repository",
  "Transitland Atlas",
  "Mobility Database",
  "Hokkaido Open Data",
  "Hiroshima Bus Association",
  "Tottori Open Data",
  "ODPT",
  "Regional",
  "BODIK",
  "Transitous",
];

// Some publishers reorder rows or repackage the same service. Agency IDs alone
// cannot identify duplicates: distinct depots often share an ID.
const mirrors = new Map([
  ["Transitous:jp_hiroden", "Hiroshima Bus Association:hiroden"],
  ["Regional:geiyo-bus", "Hiroshima Bus Association:geiyo"],
  ["Regional:kumagaya", "GTFS Data Repository:kumagayacity/yuuyuubus"],
  ["Regional:kariya", "GTFS Data Repository:kariyacity/communitybus"],
  ["Regional:gamagori", "GTFS Data Repository:gamagoricity/communitybus"],
  ["Regional:keifuku", "Mobility Database:odpt-KeifukuBus-keifuku_rosen"],
]);

const repositoryCopies = {
  "KochiPref/akicitygenkibus": "akicity/GTFS-Akicity_Bus",
  "KochiPref/hidakavillagebus": "hidakavillage/GTFS-Hidakavill_Bus",
  "KochiPref/kamicitybus": "kamicity/GTFS-Kamicity_Bus",
  "KochiPref/kamicitydemandbus": "kamicity/GTFS-Kamicity_Demandbus",
  "KochiPref/konancitybus": "kochi-konancity/GTFS-Konancity_Bus",
  "KochiPref/miharavillagebus": "miharavillage/GTFS-Miharavill_Bus",
  "KochiPref/motoyamatownbus": "motoyamatown/GTFS-Motoyamatown_Bus",
  "KochiPref/murotocitybus": "murotocity/GTFS-Murotocity_Bus",
  "KochiPref/niyodogawacitizenbus": "niyodogawatown/GTFS-Niyodogawatown_Townsbus",
  "KochiPref/prefferry": "kochi_pref/GTFS-Kochipref_Ferry",
  "KochiPref/shimantocitybus": "shimantocity/GTFS-Shimantocity_Bus",
  "KochiPref/shimantotownbus": "shimantotown/GTFS-Shimantotown_Bus",
  "KochiPref/tanotownbus": "tanotown/GTFS-Tanotown_Bus",
  "KochiPref/tosashimizucitybus": "tosashimizucity/GTFS-Tosashimizucity_Bus",
  "KochiPref/tsunotownbus": "tsunotown/GTFS-Tsunotown_Bus",
  "KochiPref/yasudatownbus": "yasudatown/GTFS-Yasudatown_Bus",
  "SukumoCity/hanabus": "sukumocity/GTFS-Sukumocity_Hanabus",
  "SukumoCity/sukumocityferry": "sukumocity/GTFS-Sukumocity_Ferry",
  "SukumoCity/yurubus": "sukumocity/GTFS-Sukumocity_Yururinbus",
};
for (const [name, id] of Object.entries(repositoryCopies)) {
  mirrors.set(`ODPT:${name}`, `GTFS Data Repository:${id}`);
}

function key(feed: Feed) {
  return `${feed.catalog}:${feed.id}`;
}

export function deduplicate(feeds: Downloaded[]) {
  feeds.sort(
    (a, b) =>
      Number(b.filename === railSource) - Number(a.filename === railSource) ||
      Number(!!b.updateUrl) - Number(!!a.updateUrl) ||
      priority.indexOf(a.catalog) - priority.indexOf(b.catalog) ||
      a.id.localeCompare(b.id),
  );
  const hashes = new Set<string>();
  const sources = new Set<string>();
  const updates = new Set<string>();
  const selected = [];
  for (const feed of feeds) {
    const source = mirrors.get(key(feed)) ?? key(feed);
    if (hashes.has(feed.sha256) || sources.has(source)) continue;
    hashes.add(feed.sha256);
    sources.add(source);
    if (feed.updateUrl) {
      if (updates.has(feed.updateUrl)) delete feed.updateUrl;
      else updates.add(feed.updateUrl);
    }
    selected.push(feed);
  }
  return selected.sort((a, b) => key(a).localeCompare(key(b)));
}

export function applyRevisions(feeds: Downloaded[], directory: string) {
  const byUrl = new Map(feeds.map((feed) => [feed.url, feed]));
  const holiday = feeds.find((feed) => key(feed) === "Regional:matsue-holiday");
  return feeds.filter((feed) => {
    const revision =
      feed.catalog === "GTFS Data Repository"
        ? byUrl.get(`${feed.url}?rid=next_1`)
        : key(feed) === "Regional:matsue"
          ? holiday
          : undefined;
    if (!revision?.period || !feed.period) return true;
    const [baseStart, baseEnd] = feed.period;
    const [newStart, newEnd] = revision.period;
    const start = baseStart.localeCompare(newStart) > 0 ? baseStart : newStart;
    const end = baseEnd.localeCompare(newEnd) < 0 ? baseEnd : newEnd;
    if (start === feed.period[0] && end === feed.period[1]) return false;
    if (start <= end) {
      const path = join(directory, feed.filename);
      const bytes = excludePeriod(readFileSync(path), start, end);
      writeFileSync(path, bytes);
      feed.sha256 = hash(bytes);
    }
    return true;
  });
}
