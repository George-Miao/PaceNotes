import { once } from "node:events";
import { createServer } from "node:http";
import { z } from "zod";
import { type Feed, HttpError } from "./types";

const api = "https://api.odpt.org/api/v4";
const relayHost = "127.0.0.1";
const relayPort = 8090;
const highway = "HokkaidoTakushokuBus/Takusyoku_highway_line";

// Only pair updates with the timetable edition whose trip IDs they reference.
const realtime = new Map([
  ["AkihaBusService/AllLines", "odpt_AkihaBusService_AllLines"],
  [
    "HokkaidoTakushokuBus/Takusyoku_regular_line",
    "odpt_HokkaidoTakushokuBus_Takusyoku_regular_line",
  ],
  ["IyotetsuBus/AllLines", "odpt_IyotetsuBus_AllLines"],
  ["IzuhakoneBus/IZHB", "odpt_IzuhakoneBus_IZHB"],
  ["JuoBus/Isesaki_Honjo_Line", "odpt_JuoBus_Isesaki_Honjo_Line"],
  ["KantoBus/AllLines", "odpt_KantoBus_AllLines"],
  ["KawasakiTsurumiRinkoBus/allrinko", "odpt_KawasakiTsurumiRinkoBus_allrinko"],
  ["KyotoBus/AllLines", "odpt_KyotoBus_AllLines"],
  ["NishiTokyoBus/NTBus", "odpt_NishiTokyoBus_NTBus"],
  ["SeibuBus/data/SeibuBus-GTFS", "SeibuBus"],
  [
    "TransportationBureau_CityOfKawasaki/AllLines",
    "odpt_TransportationBureau_CityOfKawasaki_AllLines",
  ],
  ["YokohamaMunicipal/Bus", "YokohamaMunicipalBus"],
]);
const names = [
  ...realtime.keys(),
  "AsahiBus/20261001",
  "HankyuFerry/schedul_hankyu",
  highway,
  "ItsukishimaKisen/AllLines",
  "KyotoMunicipalTransportation/Kyoto_City_Bus_GTFS",
  "MeimonTaiyoFerry/AllLines",
  "OkushiriIslandFerry/Okushiri_Esashi_Ferry_Route",
  "OrangeFerry/AllLines",
  "OshimaBus/AllLines",
  "SanwaMerchantVessel/AllLines",
  "SuonadaFerry/AllLines",
  "TokaiKisen/AllLines",
  "TokyoChuoCity/Alldata",
  "TokyuBus/tokyubus_community_MeguroCity",
  "TokyuBus/tokyubus_community_OtaCity",
  "TokyuBus/tokyubus_community_ShinagawaCity",
  "TsukubaKankouKotsu/CoCoBusNogawa",
  "UwajimaUnyu/AllLines",
];

function schedule(id: string, edition = "current"): string {
  if (id.startsWith("SeibuBus/")) return `${api}/files/${id}.zip`;
  return `${api}/files/odpt/${id}.zip?date=${edition}`;
}

// ODPT published January's highway timetable early. Allow a queued December
// download to finish even after the edition changes at midnight in Japan.
const decemberHighway = schedule(highway, "20261118");
const schedules = new Set(names.map((id) => schedule(id)));
schedules.add(decemberHighway);
const routes = new Map<string, string>();
for (const resource of realtime.values()) {
  routes.set(`/odpt/${resource}.pb`, `${api}/gtfs/realtime/${resource}_trip_update`);
}

export function odptFeeds(today: string): Feed[] {
  return names.map((id) => {
    const feed: Feed = {
      catalog: "ODPT",
      id,
      url: id === highway && today < "2027-01-01" ? decemberHighway : schedule(id),
      filename: `jp_odpt-${id.replaceAll("/", "-")}.gtfs.zip`,
    };
    const resource = realtime.get(id);
    if (resource) feed.updateUrl = `http://${relayHost}:${relayPort}/odpt/${resource}.pb`;
    return feed;
  });
}

const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const blobRedirect = z
  .string()
  .startsWith("https://dataodpt.blob.core.windows.net/")
  .transform((value) => new URL(value))
  .refine((url) => !url.searchParams.has("acl:consumerKey"));

// MOTIS polls every trip-update endpoint together. Limit concurrent connections
// to ODPT, starting each request's timeout only when it gets a slot.
let available = 4;
const waiting: Array<() => void> = [];

async function request(url: string, token: string, timeoutMs: number): Promise<Uint8Array> {
  if (available > 0) available--;
  else {
    const slot = Promise.withResolvers<void>();
    waiting.push(slot.resolve);
    await slot.promise;
  }
  try {
    const options: RequestInit = { redirect: "manual", signal: AbortSignal.timeout(timeoutMs) };
    const separator = url.includes("?") ? "&" : "?";
    const target = `${url}${separator}acl:consumerKey=${encodeURIComponent(token)}`;
    let response = await fetch(target, options).catch((error: unknown) => {
      // A connect timeout happens before ODPT receives the request. One new
      // connection may use the time remaining in this poll, not a new budget.
      if (
        !(error instanceof TypeError) ||
        !error.cause ||
        typeof error.cause !== "object" ||
        !("code" in error.cause) ||
        error.cause.code !== "UND_ERR_CONNECT_TIMEOUT"
      )
        throw error;
      return fetch(target, options);
    });
    if (redirectStatuses.has(response.status)) {
      await response.body?.cancel();
      // Follow only one signed blob URL, without copying the API query.
      const location = blobRedirect.parse(response.headers.get("location"));
      response = await fetch(location.href, options);
    }
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new HttpError(response.status);
    }
    return await response.bytes();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Protocol and body errors may contain the request target or signed URL.
    throw new Error("ODPT request failed");
  } finally {
    const next = waiting.shift();
    if (next) next();
    else available++;
  }
}

export async function downloadOdpt(url: string, token: string): Promise<Uint8Array> {
  if (!schedules.has(url)) throw new Error("Unknown ODPT schedule");
  if (!token) throw new Error("Missing ODPT token");
  return request(url, token, 120_000);
}

export async function startRelay(token: string): Promise<() => void> {
  const server = createServer(async (req, res) => {
    const target = routes.get(req.url ?? "");
    if (req.method !== "GET" || !target || !token) {
      res.writeHead(404).end();
      return;
    }
    try {
      const body = await request(target, token, 20_000);
      res
        .writeHead(200, {
          "Content-Type": "application/x-protobuf",
          "Content-Length": body.byteLength,
        })
        .end(body);
    } catch {
      res.writeHead(502).end();
    }
  });
  await once(server.listen(relayPort, relayHost), "listening");
  return () => {
    server.close();
  };
}
