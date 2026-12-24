import { expect, it } from "vitest";
import { mobilityRow, repositoryRow, tripUpdates } from "./realtime";

const archive =
  "https://api.gtfs-data.jp/v2/organizations/chitetsu/feeds/chitetsubus/files/feed.zip";
const update = "https://gtfs-rt-files.buscatch.jp/toyama/chitetsu/TripUpdates.pb";
const repository = (url: string | null) =>
  repositoryRow.parse({
    organization_id: "chitetsu",
    feed_id: "chitetsubus",
    real_time: { trip_update_url: url, vehicle_position_url: update },
  });

function pair(url: string, live: string, changes: Record<string, string> = {}) {
  const schedule = mobilityRow.parse({
    "location.country_code": "JP",
    data_type: "gtfs",
    id: "bus",
    "urls.direct_download": url,
  });
  const rt = mobilityRow.safeParse({
    "location.country_code": "JP",
    data_type: "gtfs_rt",
    entity_type: "tu",
    static_reference: "bus",
    id: "bus-tu",
    "urls.direct_download": live,
    ...changes,
  });
  return rt.success ? [rt.data, schedule] : [schedule];
}

it("pairs mixed versions without using vehicle positions", () => {
  const urls = tripUpdates([], [], []);
  const loc = "https://loc.bus-vision.jp";
  expect(urls.get(`${loc}/gtfs/wakayama/gtfsFeed`)).toBe(
    `${loc}/realtime/wakayama_trip_update.bin`,
  );
  expect(urls.get(`${loc}/gtfs_v2/wakayamabusnaga/gtfsFeed`)).toBe(
    `${loc}/realtime/wakayamabusnaga_trip_update_v2.bin`,
  );
  expect(urls.has(`${loc}/gtfs_v2/toyohashishi/gtfsFeed`)).toBe(false);
  expect(urls.get("https://okdweb.jcld.jp/gtfs/gtfs.zip")).toBe(
    "https://okdweb.jcld.jp/gtfs/realtime/trip_update.bin",
  );
  expect(urls.has("https://api-public.odpt.org/api/v4/files/Toei/data/ToeiBus-GTFS.zip")).toBe(
    false,
  );
});

it("accepts only complete public repository trip update paths", () => {
  expect(tripUpdates([repository(update)], [], []).get(archive)).toBe(update);
  for (const url of [
    null,
    update.replace("https:", "http:"),
    update.replace(".jp/", ".jp.example/"),
    update.replace(".jp/", ".jp@other.example/"),
    update.replace("chitetsu", "../admin"),
    update.replace("TripUpdates", "VehiclePositions"),
    `${update}?token=required`,
    `${update}\n`,
  ]) {
    expect(tripUpdates([repository(url)], [], []).has(archive)).toBe(false);
  }
});

it("requires unskipped mirror names, matching static reference and approved trip update", () => {
  const mirror = "https://api.transitous.org/gtfs/jp_%E3%83%90%E3%82%B9.gtfs.zip";
  const source = { name: "バス", type: "mobility-database", "mdb-id": "bus" };
  const live = { ...source, "mdb-id": "bus-tu", spec: "gtfs-rt" };
  function select(change: Record<string, unknown> = {}, row: Record<string, string> = {}) {
    return tripUpdates(
      [repository(update)],
      [source, { ...live, ...change }],
      pair(`${archive}?rid=current`, update, row),
    ).get(mirror);
  }
  expect(select()).toBe(update);
  expect(select({ skip: true })).toBeUndefined();
  expect(select({ "url-override": "https://example.org/other" })).toBeUndefined();
  expect(select({ name: "tram" })).toBeUndefined();
  expect(select({}, { static_reference: "tram" })).toBeUndefined();
  expect(select({}, { entity_type: "vp" })).toBeUndefined();
  expect(
    select({}, { "urls.direct_download": update.replace("chitetsu", "chitetsu_tram") }),
  ).toBeUndefined();
});

it.each([
  ["AomoriCity", "AllLines"],
  ["KeifukuBus", "keifuku_rosen"],
])("requires the matching public %s release", (operator, feed) => {
  const base = "https://api-public.odpt.org/api/v4";
  const url = `${base}/files/odpt/${operator}/${feed}.zip?date=current`;
  const live = `${base}/gtfs/realtime/odpt_${operator}_${feed}_trip_update`;
  expect(tripUpdates([], [], pair(url, live)).get(url)).toBe(live);
  const changes: Record<string, string>[] = [
    { "urls.authentication_type": "1" },
    { status: "deprecated" },
    { "urls.direct_download": live.replace(operator, "GunmaBus") },
    { "urls.direct_download": `${live}?key=required` },
  ];
  for (const change of changes)
    expect(tripUpdates([], [], pair(url, live, change)).has(url)).toBe(false);
});
