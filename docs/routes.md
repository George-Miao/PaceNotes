# Routing

## Why PaceNotes uses MOTIS

Consumer Google Maps can show a transit route that its routing API does not return to PaceNotes. In a 2026-09-16 [route check in Kanazawa](japan-transit-feeds.md#ishikawa-coverage), consumer Google Maps showed Hokutetsu buses 34 and 61 from Kanazawa Station toward Ono, while the Google routing API returned no route for the same places and departure times.

MOTIS lets PaceNotes find departures and transfers directly from published train and bus timetables. In the same 2026-09-16 check, it found a [rail and bus connection from Hiroshima Station to Hiroshima Airport](japan-transit-feeds.md#route-checks). It could not plan the Kanazawa trip either because the imported feeds did not include the Hokutetsu timetable for those buses.

Those checks are a dated test snapshot, not a coverage promise: the MOTIS image covers only the published feeds imported into that build, not all public transport in Japan.

## Alternative routes

The itinerary, calendar, and Google Maps export use the route on your screen. On the map, numbered stops and solid lines follow that route. PaceNotes loads other routes when you preview or compare them. Dashed lines show options already available on the map. An empty option skips its stops and connects the stops on either side.

**Compare routes** includes the choices inside each option and keeps unrelated choices fixed. Its map uses a different color for each route. Routes that follow the same path share a line. If a travel time is unavailable, treat it as unknown, not zero. Switching routes does not move fixed appointments to resolve a conflict.

**Open this day in Google Maps** sends the day's places in order, skipping entries without a location. You need at least two distinct places. If the route has gaps or mixes travel modes, Google Maps chooses the mode.

Up to 11 stops open in one link. For longer days, choose a numbered section. Each starts where the previous one ends. [Google Maps in mobile browsers](https://developers.google.com/maps/documentation/urls/get-started#directions-action) may skip intermediate stops on routes with more than five stops.

## Setup and operation

Google supplies all routes by default. To try MOTIS first for public transport when both places have the Google country code `JP`, set `MOTIS_URL` on the server. If MOTIS is unavailable, finds no route, or returns invalid data, PaceNotes falls back to Google.

MOTIS supplies the timetable and transit paths. The browser asks Google Routes for walking directions to, between and from stops, which can incur additional requests. It reuses walks in memory for the trip. If a walk would miss a departure, PaceNotes tries the next MOTIS itinerary, then Google transit if none fit. If walking directions are unavailable, it keeps the MOTIS estimate and shows a straight line when no walking path is available.

Link-only editors and signed-in editors can use MOTIS. In sign-in mode, anonymous readers see the itinerary without MOTIS routes.

PaceNotes sends up to 500 eligible legs in each batch. Each batch has one shared deadline of 5000 ms. Set `MOTIS_TIMEOUT_MS` to change it (maximum 60000 ms). If a request fails or the deadline expires, PaceNotes keeps the successful legs and uses the fallback only for the missing legs. Keep both settings on the server and do not expose them to the browser.

For the optional private Compose service, add:

```dotenv
MOTIS_URL=http://motis:8080
MOTIS_TIMEOUT_MS=5000
```

Then start it with:

```sh
docker compose --profile motis up -d
```

MOTIS serves the routing API, not a web interface or map tiles. Compose does not publish its port to the host. The PaceNotes server sends the coordinates to MOTIS but does not store them in Yjs or PostgreSQL.

PaceNotes still starts when MOTIS is unavailable. `/health/ready` does not depend on MOTIS, and `/health/providers` reports MOTIS as `disabled`, `ready`, or `degraded`.

## When a route is missing

If a Japan transit route does not appear or differs from what you expect:

- **Check provider status:** query `/health/providers` to confirm MOTIS is `ready` rather than `disabled` or `degraded`.
- **Check eligibility and fallback:** MOTIS runs only for public transport when both places carry the Google country code `JP`; otherwise, or if MOTIS times out, errors, or returns no plan, PaceNotes falls back to Google.
- **Check feed inclusion:** inspect `/data/input-sources.tsv` for accepted feeds and `/data/input-failures.txt` for rejected downloads in the running image, or review [Japan public transit feed research](japan-transit-feeds.md). Missing operator timetables (such as Hokutetsu in Kanazawa) or stops outside the 1,000 meter search radius will leave a corridor unrouted.
- **Expect differences on export:** a Google Maps route export asks Google to plan the route again, so its itinerary can differ from the MOTIS route shown in PaceNotes.

## Image build

PaceNotes publishes the AMD64 container image `ghcr.io/george-miao/pacenotes-motis`. Each image uses the SHA-256 verified [MOTIS 2.11.4 release binary](https://github.com/motis-project/motis/releases/tag/v2.11.4) to import and serve one Japan timetable snapshot.

At runtime MOTIS polls matching public GTFS Realtime trip updates every 60 seconds. These are outbound requests to publishers, not user route queries. Most use HTTPS, but Saga publishes over HTTP. Okayama tram and Keifuku label their updates as test data. Coverage depends on the service date, the publisher and the availability of matching trip IDs. Updating the underlying schedules still requires a new image.

During the build, PaceNotes checks each GTFS ZIP and its required GTFS files, removes exact duplicate archives, and records:

- `/data/input-sha256.txt`: SHA-256 hashes of accepted inputs
- `/data/input-sources.tsv`: accepted source URLs, imported archive hashes, agency identifiers and trip update URLs
- `/data/input-failures.txt`: rejected feeds

To build the image locally with a fresh timetable:

```sh
docker buildx build --load \
  --no-cache-filter timetable \
  --file motis/Dockerfile \
  --tag pacenotes-motis \
  .
```

## Data sources

The image combines rail geometry and public timetables without a street network. See the [prefecture survey](japan-transit-by-prefecture.md) for individual publishers, coverage gaps and dated route checks. Catalogs overlap. A public download does not necessarily permit redistribution or passenger guidance. Check the publisher's terms before deploying.

- [Transitous](https://api.transitous.org/gtfs/): an index of Japan GTFS archives
- [Transitland Atlas](https://github.com/transitland/transitland-atlas/blob/main/feeds/tshimada291.github.com.dmfr.json): the OTTOP feed list
- [GTFS Data Repository](https://api.gtfs-data.jp/v2/feeds): current schedules and announced upcoming revisions
- [BODIK](https://data.bodik.jp/dataset/?q=GTFS): prefectural and municipal schedules, including Oita buses
- [ODPT](https://ckan.odpt.org/dataset/?q=GTFS): public downloads only, including Hakodate trams and Kochi ferries
- [Regional operators and local governments](../motis/regional_feeds.py): additional bus, tram and ferry schedules, including [Saga Bus](http://opendata.sagabus.info/), [Akita Bus Association](https://www.akita-bus.or.jp/pages/42/) and [Matsue City Bus](https://matsue-bus.jp/opendata)
- [Mobility Database](https://mobilitydatabase.org/): additional feeds for Japan
- [Hokkaido Open Data Platform](https://ckan.hoda.jp/dataset/gtfs-data): feeds for Hokkaido
- [Hiroshima Bus Association](https://www.bus-kyo.or.jp/gtfs-open-data): feeds for Hiroshima
- [Tottori Prefecture Open Data Portal](https://odp-pref-tottori.tori-info.co.jp/): feeds for Tottori
- [MLIT](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html): track geometry for railway routes

### Municipal timetable snapshots

The builder requests live schedules first. If a municipal download returns HTTP 403, it can use an unmodified publisher ZIP saved on 2026-12-23. The same calendar and archive checks apply. The build log identifies each fallback. PaceNotes extracts individual feeds from bundles and converts the schedules into a MOTIS timetable.

- [Saitama City buses and shared taxis](https://opendata.pref.saitama.lg.jp/datasets/1225), [Kumagaya](https://opendata.pref.saitama.lg.jp/resources/3194), [Kasukabe](https://opendata.pref.saitama.lg.jp/resources/6515), [Honjo](https://opendata.pref.saitama.lg.jp/resources/1684) and [Chichibu](https://opendata.pref.saitama.lg.jp/resources/8489): municipal GTFS-JP data via Saitama Prefecture, [Public Data License 1.0](https://www.digital.go.jp/resources/open_data/public_data_license_v1.0).
- [Komaki City Komakuru](https://www.city.komaki.aichi.jp/admin/soshiki/toshiseisakubu/toshiseibi/2/opendata/17331.html), [Obu City Fureai Bus](https://www.city.obu.aichi.jp/kurashi/sumai/bus/1017133.html), [Kariya City Karimaru](https://www.city.kariya.lg.jp/shisei/opendata/1007323/index.html) and [Tsushima City Fureai Bus](https://www.city.tsushima.lg.jp/kurashi/koutsuudourokasen/koutsuu/fureaibus/bus-opendata.html): municipal GTFS-JP data, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## MOTIS image updates

The MOTIS timetable rebuilds daily at 03:17 UTC or when you run **Publish MOTIS image** manually in GitHub Actions. PaceNotes releases do not trigger a rebuild.

Each successful build publishes a UTC date tag (`YYYYMMDD`) and updates `latest`. Previous date tags remain available. If a build fails, `latest` still points to the last good image.
