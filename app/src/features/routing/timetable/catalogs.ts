import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { z } from "zod";
import {
  mobilityRow,
  repositoryRow,
  repositoryUrl,
  transitousIndex,
  tripUpdates,
} from "./realtime";
import { regionalFeeds } from "./regional";
import type { Feed } from "./types";

const atlasUrl =
  "https://raw.githubusercontent.com/transitland/transitland-atlas/main/feeds/tshimada291.github.com.dmfr.json";
const repositoryIndex = "https://api.gtfs-data.jp/v2/feeds";
const mobilityUrl = "https://files.mobilitydatabase.org/feeds_v2.csv";
const hodaUrl = "https://ckan.hoda.jp/api/3/action/package_show?id=gtfs-data";
const bodikUrl = "https://data.bodik.jp/api/3/action/package_search?q=GTFS&rows=500";
const manifestUrl =
  "https://raw.githubusercontent.com/public-transport/transitous/main/feeds/jp.json";

function filename(name: string, prefix: string) {
  if (name.length <= 240 && /^[A-Za-z0-9._%-]+$/.test(name)) return name;
  const digest = createHash("sha256").update(name).digest("hex").slice(0, 16);
  return `jp_${prefix}-${digest}.gtfs.zip`;
}

function byId(a: Feed, b: Feed) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function transitous(index: string): Feed[] {
  const names = new Set<string>();
  for (const anchor of index.matchAll(/<a\s[^>]*>/gi)) {
    const link = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(anchor[0]);
    const name = link?.[1] ?? link?.[2] ?? link?.[3];
    if (name && /^jp_[^/\\?#]*\.gtfs\.zip$/.test(name)) names.add(name);
  }
  return [...names].sort().map((name) => ({
    catalog: "Transitous",
    id: name.slice(0, -".gtfs.zip".length),
    url: new URL(name, transitousIndex).href,
    filename:
      name === "jp_japan-rail.gtfs.zip"
        ? "jp_japan-rail.source.gtfs.zip"
        : filename(name, "transitous"),
  }));
}

function publicUrl(value: string) {
  const url = URL.parse(value);
  if (
    !url ||
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.hash
  )
    return null;
  for (const key of url.searchParams.keys())
    if (/token|secret|password|signature|api[-_]?key|^key$|consumer[-_]?key|auth/i.test(key))
      return null;
  return url;
}

const atlasEntry = z.object({
  spec: z.literal("gtfs"),
  id: z.string(),
  urls: z.object({ static_current: z.string() }),
});
function atlas(rows: unknown[]) {
  const feeds: Feed[] = [];
  for (const value of rows) {
    const row = atlasEntry.safeParse(value).data;
    if (!row) continue;
    const url = row.urls.static_current;
    const id = row.id.replace(/^f-/, "").replace(/~jp$/, "");
    if (id && publicUrl(url)?.hostname === "api3.ottop.org")
      feeds.push({
        catalog: "Transitland Atlas",
        id,
        url,
        filename: filename(`jp_ottop-${id.replaceAll("~", "-")}.gtfs.zip`, "ottop"),
      });
  }
  return feeds.sort(byId);
}

function repository(rows: z.infer<typeof repositoryRow>[], today: string) {
  const feeds: Feed[] = [];
  for (const row of rows) {
    if (
      row.feed_is_discontinued === true ||
      (row.latest_feed_end_date && row.latest_feed_end_date < today)
    )
      continue;
    const { organization_id: org, feed_id: id } = row;
    const url = repositoryUrl(org, id);
    const safe = `${org}-${id}`.replace(/[^A-Za-z0-9._-]/gu, "_");
    const future = row.latest_feed_start_date && row.latest_feed_start_date > today;
    for (const suffix of future ? ["", "-next"] : [""])
      feeds.push({
        catalog: "GTFS Data Repository",
        id: `${org}/${id}${suffix}`,
        url: suffix ? `${url}?rid=next_1` : url,
        filename: filename(`jp_repository-${safe}${suffix}.gtfs.zip`, "repository"),
      });
  }
  return feeds.sort(byId);
}

function mobility(rows: z.infer<typeof mobilityRow>[]) {
  const feeds: Feed[] = [];
  for (const row of rows) {
    const url = row["urls.direct_download"] || row["urls.latest"];
    if (row.data_type !== "gtfs" || !url) continue;
    const parsed = publicUrl(url);
    if (!parsed || parsed.hostname === "api.gtfs-data.jp") continue;
    feeds.push({
      catalog: "Mobility Database",
      id: row.id,
      url,
      filename: filename(`jp_mobility-${row.id}.gtfs.zip`, "mobility"),
    });
  }
  return feeds.sort(byId);
}

const resource = z.object({ state: z.literal("active"), url: z.string() });
function hoda(rows: unknown[]) {
  const feeds: Feed[] = [];
  for (const value of rows) {
    const row = resource.safeParse(value).data;
    if (!row) continue;
    const parsed = publicUrl(row.url);
    if (parsed?.origin !== "https://ckan.hoda.jp") continue;
    const id = /\/([\w.-]+)\.zip$/.exec(parsed.pathname)?.[1];
    if (id)
      feeds.push({
        catalog: "Hokkaido Open Data",
        id,
        url: row.url,
        filename: filename(`jp_hoda-${id}.gtfs.zip`, "hoda"),
      });
  }
  return feeds.sort(byId);
}

const dataset = z.object({ name: z.string(), resources: z.array(z.unknown()) });
const revision = resource.extend({
  id: z.string(),
  last_modified: z.string().nullish(),
  created: z.string().nullish(),
});
const bodikDownload =
  /^https:\/\/data\.bodik\.jp\/(?:ja\/)?dataset\/[\w-]+\/resource\/[\w-]+\/download\/[^/?#\\]+\.zip$/i;
function bodik(rows: unknown[]) {
  const feeds: Feed[] = [];
  for (const row of rows) {
    const entry = dataset.safeParse(row).data;
    if (!entry || entry.name.includes("archive") || entry.name === "282090_bus") continue;
    // Most publishers release revisions; these four publish parallel services.
    const multiple = /^(440001|250007|402036|252069)_/.test(entry.name);
    const resources = validRows(entry.resources, revision);
    resources.sort((a, b) =>
      (b.last_modified || b.created || "").localeCompare(a.last_modified || a.created || ""),
    );
    for (const { id: resourceId, url } of resources) {
      if (!bodikDownload.test(url)) continue;
      const id = `${entry.name}-${resourceId}`;
      feeds.push({
        catalog: "BODIK",
        id,
        url,
        filename: filename(`jp_bodik-${id}.gtfs.zip`, "bodik"),
      });
      if (!multiple) break;
    }
  }
  return feeds;
}

function validRows<T>(rows: unknown[], schema: z.ZodType<T>) {
  const result: T[] = [];
  for (const value of rows) {
    const parsed = schema.safeParse(value);
    if (parsed.success) result.push(parsed.data);
  }
  return result;
}

export async function discover(
  get: (url: string) => Promise<Uint8Array>,
  today: string,
): Promise<Feed[]> {
  const decoder = new TextDecoder();
  async function json<T>(url: string, schema: z.ZodType<T>) {
    const bytes = await get(url);
    try {
      return schema.parse(JSON.parse(decoder.decode(bytes)));
    } catch {
      throw new Error(`Invalid catalog at ${url}`);
    }
  }
  const rows = z.array(z.unknown());
  const mirrors = transitous(decoder.decode(await get(transitousIndex)));
  if (!mirrors.length) throw new Error("Transitous returned no Japan GTFS feeds");
  if (!mirrors.some((feed) => feed.id === "jp_japan-rail"))
    throw new Error("Transitous did not list the Japan rail feed");
  const ottop = atlas((await json(atlasUrl, z.object({ feeds: rows }))).feeds);
  const body = validRows(
    (await json(repositoryIndex, z.object({ body: rows }))).body,
    repositoryRow,
  );
  const current = repository(body, today);
  if (!current.length) throw new Error("GTFS Data Repository returned no current feeds");
  const csv = await get(mobilityUrl);
  let records: unknown[];
  try {
    records = parse(decoder.decode(csv), {
      columns: true,
      skip_empty_lines: true,
      on_record: (row: Record<string, string>) =>
        row["location.country_code"] === "JP" ? row : null,
    });
  } catch {
    throw new Error("Invalid Mobility Database catalog");
  }
  const mobilityRows = validRows(records, mobilityRow);
  const hokkaido = hoda(
    (await json(hodaUrl, z.object({ result: z.object({ resources: rows }) }))).result.resources,
  );
  const municipalities = await json(bodikUrl, z.object({ result: z.object({ results: rows }) }))
    .then((doc) => bodik(doc.result.results))
    .catch(() => []);
  const sources = await json(manifestUrl, z.object({ sources: rows }))
    .then((doc) => doc.sources)
    .catch(() => []);
  const updates = tripUpdates(body, sources, mobilityRows);
  const unique = new Map<string, Feed>();
  for (const group of [
    mirrors,
    ottop,
    current,
    mobility(mobilityRows),
    hokkaido,
    municipalities,
    regionalFeeds(),
  ]) {
    for (const feed of group) {
      if (unique.has(feed.url)) continue;
      const update = updates.get(feed.url);
      if (update) feed.updateUrl = update;
      unique.set(feed.url, feed);
    }
  }
  return [...unique.values()];
}
