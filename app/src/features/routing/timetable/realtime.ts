import { z } from "zod";

export const transitousIndex = "https://api.transitous.org/gtfs/";
const odpt = "https://api-public.odpt.org/api/v4";
const mobusta = "https://ajt-mobusta-gtfs.mcapps.jp";

function quote(value: string) {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function repositoryUrl(organization: string, feed: string) {
  return `https://api.gtfs-data.jp/v2/organizations/${quote(organization)}/feeds/${quote(feed)}/files/feed.zip`;
}

function odptUpdate(operator: string, feed: string) {
  return `${odpt}/gtfs/realtime/odpt_${operator}_${feed}_trip_update`;
}

// Bus-Vision versions identify the trip ID namespace as well as the archive.
const busVision = [
  ["loc.bus-vision.jp", "", "ryobi okaden wakayama toyotetsu"],
  ["km.bus-vision.jp", "", "sankobus dentetsu kumabus toshibus"],
  [
    "loc.bus-vision.jp",
    "_v2",
    "chutetsu hakkou wakayamabusnaga niigatakotsu echigokotsu kubikijidosha kanbaratetsudo ikalliance cjt-bus",
  ],
  [
    "bus-vision.jp",
    "_v2",
    "nagaoka chugokubus ikasabus tomotetsubus kuwana yokkaichi chusei iga matsusaka ise shima nanki iseshi komono",
  ],
] as const;

function operatorUpdates() {
  const result = new Map([
    ["http://opendata.sagabus.info/saga-current.zip", "http://opendata.sagabus.info/route.pb"],
    [
      "https://okdweb.jcld.jp/gtfs/gtfs.zip",
      "https://okdweb.jcld.jp/gtfs/realtime/trip_update.bin",
    ],
    [
      "https://gtfs-st.busit.jp/api/etajimabus",
      "https://gtfs-rt.busit.jp/api/Etajimabus/TripUpdates",
    ],
    [
      `${odpt}/files/Toei/data/Toei-Train-GTFS.zip`,
      `${odpt}/gtfs/realtime/toei_odpt_train_trip_update`,
    ],
  ]);
  for (const [operator, feed, host] of [
    ["kochi-tobu-kotsu", "GTFS-Tobutraffic_Localbus", "tobu"],
    ["nangokucity", "GTFS-Nankokucity_Bus", "nankoku-city"],
    ["inotown", "GTFS-Inotown_Loopbus", "ino-town"],
  ] as const)
    result.set(
      repositoryUrl(operator, feed),
      `https://${host}.kochi-mobility.net/gtfs-rt/TripUpdate.pb`,
    );
  for (const [operator, feed] of [
    ["HakodateCity", "Alllines"],
    ["UrbanDevelopment_AomoriCity", "AllLines"],
    ["UnoBus", "AllLines"],
  ] as const) {
    result.set(
      `${odpt}/files/odpt/${operator}/${feed}.zip?date=current`,
      odptUpdate(operator, feed),
    );
  }
  for (const [host, version, operators] of busVision) {
    for (const operator of operators.split(" "))
      result.set(
        `https://${host}/gtfs${version}/${operator}/gtfsFeed`,
        `https://${host}/realtime/${operator}_trip_update${version}.bin`,
      );
  }
  for (const operator of [8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 52, 53, 54]) {
    result.set(
      `${mobusta}/static/${operator}/${operator === 52 ? "latest" : "current_data"}.zip`,
      `${mobusta}/realtime/${operator}/trip_updates.bin`,
    );
  }
  return result;
}

const operators = operatorUpdates();
const allowed = new Set([
  ...Array.from(operators.values()).filter(
    (url) =>
      url.startsWith("https://bus-vision.jp/") || url.startsWith("https://km.bus-vision.jp/"),
  ),
  "https://nagai.nolbe.net/buslocation/TripUpdate.pb",
  "https://s3-ajt-mobusta-gtfs.s3.ap-northeast-1.amazonaws.com/realtime/35/trip_updates.bin",
  "https://realtime.gtfs.info/api/trip_update/F23EA2FD-DAB8-4E7D-AC4F-67E482555472",
  "https://gtfs-rt-files.buscatch.jp/owariasahi-city/asapygo/TripUpdates.pb",
]);

// Recurring server requests require complete public endpoints, not just trusted hosts.
function publicUpdate(url: string) {
  return (
    allowed.has(url) ||
    /^https:\/\/(?:gtfs-rt-files\.buscatch\.jp\/toyama\/[A-Za-z0-9_-]+\/TripUpdates\.pb|realtime\.gtfs\.info\/(?:takeyakotsu|tsuchiura|hvshuttle|chita|gruun)\/trip_update\.pb)$/.test(
      url,
    )
  );
}

const source = z.object({
  type: z.literal("mobility-database"),
  spec: z.enum(["gtfs", "gtfs-rt"]).default("gtfs"),
  "mdb-id": z.string(),
  name: z.string(),
  skip: z.unknown().optional(),
  "url-override": z.unknown().optional(),
});

export const mobilityRow = z.object({
  id: z.string().min(1),
  data_type: z.enum(["gtfs", "gtfs_rt"]),
  "location.country_code": z.literal("JP"),
  status: z.enum(["", "active"]).optional(),
  "urls.authentication_type": z.enum(["", "0"]).optional(),
  "urls.direct_download": z.string().optional(),
  "urls.latest": z.string().optional(),
  static_reference: z.string().optional(),
  entity_type: z.string().optional(),
});

export const repositoryRow = z.object({
  organization_id: z.string(),
  feed_id: z.string(),
  feed_is_discontinued: z.unknown().optional(),
  latest_feed_start_date: z.string().nullish(),
  latest_feed_end_date: z.string().nullish(),
  real_time: z.object({ trip_update_url: z.string() }).nullish().catch(null),
});

export function tripUpdates(
  repository: z.infer<typeof repositoryRow>[],
  sources: unknown[],
  mobility: z.infer<typeof mobilityRow>[],
) {
  const result = new Map(operators);
  for (const row of repository) {
    const update = row.real_time?.trip_update_url;
    if (!row.feed_is_discontinued && update && publicUpdate(update))
      result.set(repositoryUrl(row.organization_id, row.feed_id), update);
  }
  const names = { gtfs: new Map<string, string>(), "gtfs-rt": new Map<string, string>() };
  for (const value of sources) {
    const row = source.safeParse(value).data;
    if (row && !row.skip && !row["url-override"]) names[row.spec].set(row["mdb-id"], row.name);
  }
  const archives = new Map<string, string>();
  for (const row of mobility) {
    const url = row["urls.direct_download"];
    if (row.data_type === "gtfs" && url) archives.set(row.id, url);
  }
  for (const row of mobility) {
    const reference = row.static_reference;
    const update = row["urls.direct_download"];
    if (row.data_type !== "gtfs_rt" || row.entity_type !== "tu" || !reference || !update) continue;
    const url = archives.get(reference);
    if (!url) continue;
    const match =
      /^https:\/\/api-public\.odpt\.org\/api\/v4\/files\/odpt\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\.zip\?date=current$/.exec(
        url,
      );
    if (match?.[1] && match[2] && update === odptUpdate(match[1], match[2]))
      result.set(url, update);
    else if (result.get(url.replace(/\?rid=current$/, "")) !== update) continue;
    // A name match alone does not prove that the mirror uses this timetable.
    const name = names.gtfs.get(reference);
    if (name && names["gtfs-rt"].get(row.id) === name)
      result.set(`${transitousIndex}jp_${quote(name)}.gtfs.zip`, update);
  }
  return result;
}
