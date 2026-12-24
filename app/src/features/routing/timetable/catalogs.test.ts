import { expect, it } from "vitest";
import { discover } from "./catalogs";

const longName = `jp_${"%E3".repeat(100)}.gtfs.zip`;
const rail = '<a href="jp_japan-rail.gtfs.zip">rail</a>';
const city = { organization_id: "city", feed_id: "current", latest_feed_end_date: "2026-09-15" };
const resource = (id: string, last_modified: string) => ({
  id,
  state: "active",
  last_modified,
  url: `https://data.bodik.jp/ja/dataset/bus/resource/${id}/download/${id}.zip`,
});
const index = `${rail}<a href="jp_city.gtfs.zip">city</a><a href="de_city.gtfs.zip">DE</a><a href="jp_notes.txt">notes</a><a href="${longName}">long</a>`;
const testCatalogs: Record<string, string> = {
  "api.transitous.org": index,
  "raw.githubusercontent.com": JSON.stringify({
    feeds: ["123", "unlabeled", "other"].map((id) => ({
      id: `f-${id}~jp`,
      spec: "gtfs",
      urls: {
        static_current: `https://${id === "other" ? "example.org" : "api3.ottop.org"}/download/gtfs/key/${id}`,
      },
    })),
  }),
  "api.gtfs-data.jp": JSON.stringify({
    body: [
      city,
      { ...city, feed_id: "expired", latest_feed_end_date: "2026-09-14" },
      { ...city, feed_id: "closed", feed_is_discontinued: true },
      { ...city, feed_id: "second-current", latest_feed_start_date: "2026-09-16" },
    ],
  }),
  "files.mobilitydatabase.org": `\uFEFFid,data_type,location.country_code,status,urls.authentication_type,urls.direct_download,urls.latest
mdb-active,gtfs,JP,active,0,https://example.com/active.zip,
mdb-default,gtfs,JP,,,https://example.com/default.zip,
mdb-inactive,gtfs,JP,inactive,0,https://example.com/inactive.zip,
mdb-realtime,gtfs-rt,JP,active,0,https://example.com/realtime.zip,
mdb-other-country,gtfs,US,active,0,https://example.com/us.zip,
mdb-authenticated,gtfs,JP,active,1,https://example.com/auth.zip,
mdb-repository,gtfs,JP,active,0,https://api.gtfs-data.jp/v2/organizations/city/feeds/bus/files/feed.zip,
`,
  "ckan.hoda.jp": JSON.stringify({
    result: {
      resources: [
        { state: "active", url: "https://ckan.hoda.jp/download/abashiri_bus.zip" },
        { state: "inactive", url: "https://ckan.hoda.jp/download/bankei_bus.zip" },
        { state: "active", url: "https://ckan.hoda.jp/download/sightseeing.xlsx" },
        { state: "active", url: "https://example.com/download/old_feed.zip" },
      ],
    },
  }),
  "data.bodik.jp": JSON.stringify({
    result: {
      results: [
        {
          name: "440001_gtfs10_highwaybus",
          resources: [resource("oita", "2026-10-01"), resource("hita", "2026-11-30")],
        },
        {
          name: "292095_1714108666",
          resources: [
            resource("new", "2026-03-09"),
            resource("old", "2025-05-23"),
            { state: "active", url: "https://example.org/redirect.zip" },
          ],
        },
      ],
    },
  }),
};

function collect(overrides: Record<string, string> = {}) {
  return discover(async (url) => {
    const host = new URL(url).hostname;
    if (url.endsWith("/jp.json")) throw new Error("Optional manifest unavailable");
    const text = overrides[host] ?? testCatalogs[host];
    if (text === undefined) throw new Error("Unexpected catalog");
    const bytes = new TextEncoder().encode(text);
    if (text === index) bytes[text.indexOf("city</a>")] = 0xe3;
    return bytes;
  }, "2026-09-15");
}

it("keeps Japanese links despite invalid label bytes and shortens only the local filename", async () => {
  const feeds = (await collect()).filter((feed) => feed.catalog === "Transitous");
  expect(feeds.map((feed) => feed.filename)).toEqual([
    expect.stringMatching(/^jp_transitous-[0-9a-f]{16}\.gtfs\.zip$/),
    "jp_city.gtfs.zip",
    "jp_japan-rail.source.gtfs.zip",
  ]);
  expect(feeds[0]?.url).toBe(`https://api.transitous.org/gtfs/${longName}`);
});

it("limits Atlas, Mobility Database and Hokkaido downloads to eligible archives", async () => {
  const feeds = await collect();
  const files = (catalog: string) =>
    feeds.filter((feed) => feed.catalog === catalog).map((feed) => feed.filename);
  expect(files("Transitland Atlas")).toEqual([
    "jp_ottop-123.gtfs.zip",
    "jp_ottop-unlabeled.gtfs.zip",
  ]);
  expect(files("Mobility Database")).toEqual([
    "jp_mobility-mdb-active.gtfs.zip",
    "jp_mobility-mdb-default.gtfs.zip",
  ]);
  expect(files("Hokkaido Open Data")).toEqual(["jp_hoda-abashiri_bus.gtfs.zip"]);
});

it("keeps current and upcoming repository releases but not discontinued or expired archives", async () => {
  const feeds = (await collect()).filter((feed) => feed.catalog === "GTFS Data Repository");
  expect(feeds.map((feed) => feed.id)).toEqual([
    "city/current",
    "city/second-current",
    "city/second-current-next",
  ]);
  expect(feeds[0]?.url).toBe(
    "https://api.gtfs-data.jp/v2/organizations/city/feeds/current/files/feed.zip",
  );
  expect(feeds[2]?.url).toBe(`${feeds[1]?.url}?rid=next_1`);
});

it("keeps parallel Oita services and only the latest Ikoma release", async () => {
  const feeds = (await collect()).filter((feed) => feed.catalog === "BODIK");
  expect(feeds.map((feed) => feed.url.split("/").at(-1)).sort()).toEqual([
    "hita.zip",
    "new.zip",
    "oita.zip",
  ]);
});

it("retains a single paired schedule if supplemental catalogs fail and a regional URL repeats", async () => {
  const url = "https://okdweb.jcld.jp/gtfs/gtfs.zip";
  const feeds = await collect({
    "data.bodik.jp": "invalid",
    "files.mobilitydatabase.org": `id,data_type,location.country_code,urls.direct_download\ntram,gtfs,JP,${url}\n`,
  });
  expect(feeds.filter((feed) => feed.url === url)).toEqual([
    expect.objectContaining({
      id: "tram",
      updateUrl: "https://okdweb.jcld.jp/gtfs/realtime/trip_update.bin",
    }),
  ]);
});

it("requires rail and a current national catalog", async () => {
  await expect(
    collect({ "api.transitous.org": '<a href="jp_bus.gtfs.zip">bus</a>' }),
  ).rejects.toThrow("Japan rail");
  await expect(collect({ "api.gtfs-data.jp": '{"body":[]}' })).rejects.toThrow("no current feeds");
});
