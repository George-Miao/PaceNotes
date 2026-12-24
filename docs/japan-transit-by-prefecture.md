# Japan public transport feeds by prefecture

Research date: 2026-12-23. Scope: rail, fixed-route and demand buses, trams, airport links and passenger ferries in all 47 prefectures. This is a source and timetable audit for PaceNotes, not a new production build. Sources were not filtered by license. Registration and data formats matter here because they determine how to obtain a timetable.

[Jump to the 47-prefecture index](#prefecture-index) or [the 19 local journey checks](#tested-journeys).

## Where to expand first

**Start with regional buses.** The [national rail ZIP](https://api.transitous.org/gtfs/jp_japan-rail.gtfs.zip) had scheduled trains at every reference station below. That does not get a visitor from Beppu Station to the hot springs, or from Kushiro Airport to Lake Akan. Both journeys worked with separate bus timetables.

| Priority | Source to evaluate | Evidence and action |
| --- | --- | --- |
| 1 | [Oita](#44-oita) and [Saga](#41-saga) | 15 Oita ZIPs yielded 2,411 Thursday trip records before overlap checks. Saga's single ZIP yielded 1,915 across five agencies. Airport and sightseeing routes worked locally. Test Oita download reliability before automating it. |
| 2 | [Akita](#05-akita), [Niigata](#15-niigata), [Aichi](#23-aichi), [Wakayama](#30-wakayama) and [Okayama](#33-okayama) | Operator downloads cover whole networks or depots, not just town loops. Start with Akita Chuo, Echigo local, Toyotetsu Bus, Wakayama Bus and Ryobi. Several have matching live trip updates. |
| 3 | [Hokkaido](#01-hokkaido), [Tottori](#31-tottori) and [Hiroshima](#34-hiroshima) | Extend sources PaceNotes already knows: Abashiri, Akan, eight additional Tottori ZIPs with Thursday service, Hatsukaichi and Etajima. Compare Hiroden copies before importing both. |
| 4 | [Shimane](#32-shimane), [Yamaguchi](#35-yamaguchi), [Kagawa](#37-kagawa) and [Fukui](#18-fukui) | Matsue plus Ichibata, Iwakuni, Kotoden Bus and Tsuruga have dated timetables even where the national repository is sparse. Handle Matsue's holiday replacement separately. |
| 5 | [Kyoto](#26-kyoto), [Kanagawa](#14-kanagawa), [Ehime](#38-ehime) and [Hyogo](#28-hyogo) | Obtain ODPT developer and Jorudan access for city-scale networks. A public catalog page is not a tested ZIP. |

**Kanazawa is two different problems.** The [Flat Bus](#17-ishikawa) worked to Omicho Market. None of its 92 stops serves Ono. The [Hokutetsu timetable for routes 34, 60, 61 and 63](https://www.hokutetsu.co.jp/_wp/wp-content/uploads/2026/03/Minma-and-Minma-Ono_20260315.pdf) includes Ono and Ono Port, but the [operator warns that stops are omitted](https://www.hokutetsu.co.jp/route-bus/timetable/). Request the full stop sequence, service exceptions and GTFS-JP export. Adding municipal buses or changing rail data will not substitute for that feed.

## What PaceNotes selects

Replaying [the selectors](https://github.com/George-Miao/PaceNotes/blob/1338e13/motis/feed_catalogs.py) on the survey date produced **1,274 distinct candidate URLs**. The [December 14 build](https://github.com/George-Miao/PaceNotes/actions/runs/49369908229) prepared 1,234 archives and skipped three. Those figures describe different stages and dates. The difference is not 40 new feeds.

| Source | Candidates | How to interpret them |
| --- | ---: | --- |
| [GTFS Data Repository](https://api.gtfs-data.jp/v2/feeds) | 556 | 624 listings before excluding discontinued or expired records. 419 distinct organization IDs. |
| [Transitous](https://api.transitous.org/gtfs/) | 542 | Japanese ZIPs, including national and Tokyo rail. Many mirror the repository. [Japan manifest](https://github.com/public-transport/transitous/blob/main/feeds/jp.json) |
| [Mobility Database](https://files.mobilitydatabase.org/feeds_v2.csv) | 57 | Japanese static feeds without required authentication, excluding repository URLs. Includes ODPT files. |
| [Transitland Atlas](https://github.com/transitland/transitland-atlas/blob/main/feeds/tshimada291.github.com.dmfr.json) | 51 | OTTOP distributions. Compare URL agency codes, not Atlas display names. |
| [Hokkaido Open Data (HODA)](https://ckan.hoda.jp/dataset/gtfs-data) | 50 | Selected filenames, not every listed archive. |
| [Hiroshima Bus Association](https://www.bus-kyo.or.jp/gtfs-open-data) | 14 | Explicit operator URLs. |
| [Tottori Open Data](https://odp-pref-tottori.tori-info.co.jp/bus.html) | 4 | Files 1, 2, 4 and 14 only. |

### Other acquisition paths

- [ODPT](https://ckan.odpt.org/dataset/?q=GTFS): 218 search results. Format labels included GTFS/GTFS-JP on 144, Protocol Buffers on 46 and GTFS-Flex on 16. Labels can overlap. Of 46 selected resource pages, 10 pointed to `api-public`, 35 to `api` and one to `api-challenge`. Use the actual resource's access instructions and dates, not its title. [Developer portal](https://developer.odpt.org/) and [Challenge 2026](https://challenge2026.odpt.org/) are distinct access paths.
- [Jorudan Public Transport Data Hub](https://www.ptd-hs.jp/#sectionrevision): 443 operator records flagged static. Latest posted revision dates covered December 23 for 98; 87 had ended, two started later and 256 had insufficient dates. Nine listed a realtime channel. Use the [API reference](https://www.ptd-hs.jp/static/PTD-HS-API-Reference.pdf): `GetAgencyList`, `GetAgencyDetail`, then authorized `GetContentData`. Compare effective dates, not revision timestamps. No registration-only file was counted as downloaded.
- [BODIK](https://data.bodik.jp/api/3/action/package_search?q=GTFS&rows=500): 75 dataset results. Enumerate resources inside each dataset. Some are old releases, some are different operators and some link back to the national repository. Do not treat HTTP 403 as evidence that an operator has no feed.
- [National rail](https://api.transitous.org/gtfs/jp_japan-rail.gtfs.zip): 129 agency rows; 128 associated with scheduled trips on December 24. This copy declares November 20, 2026 through February 28, 2027. Its [source manifest](https://github.com/public-transport/transitous/blob/main/feeds/jp.json) identifies a third-party compilation. It is not an operator guarantee. [MLIT railway geometry](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html) supplies shapes, not missing departures.

## What worked in MOTIS

We checked **260 distinct static URLs** in two groups. The main sample covered **236 URLs**, including mirrors and selected feeds for comparison. Of these, 161 parsed directly: 135 had at least one timed trip on Thursday, December 24, and 26 did not. Another 58 requests failed (44 HTTP 403, nine HTTP 404, five redirect loops). The remaining 17 inputs had archive layout, file naming, encoding or content problems. A separate check of 23 selected URLs and one dated Sakurajima ferry edition found Thursday service in all 24. Neither sample is random or a nationwide coverage percentage.

| Service day | Main sample with timed trips, out of 161 directly parsed |
| --- | ---: |
| Thursday 2026-12-24 | 135 |
| Sunday 2026-12-27 | 111 |
| Monday 2027-01-18 | 129 |
| Thursday 2027-04-15 | 64 |

For each [GTFS schedule](https://gtfs.org/documentation/schedule/reference/), apply weekday flags and date bounds, add and remove `calendar_dates` exceptions, join `trips` by service ID and require a departure followed by a later stop sequence with an arrival. Counts are trip IDs per file, not passengers, distinct lines or frequency-expanded departures. They do not check booking eligibility or actual operation. Zero can mean a holiday, a different weekday, an upcoming revision or an expired file. It does not by itself mean withdrawal.

In a temporary copy, opening nested ZIPs, flattening directories, correcting calendar extensions and converting non-UTF-8 text recovered **18 more Thursday inputs**, including 14 Saitama subfeeds. Removing four schedule matches from 135 + 18 left **149 inputs**. All produced nonzero trip counts in a [MOTIS 2.11.4](https://github.com/motis-project/motis/releases/tag/v2.11.4) timetable-only import starting December 23 for 35 days. These are not 149 net additions. Seven inputs logged errors: Abashiri and Chutetsu had unresolved trip or service references, Fujikyu Shonan had invalid event times, Shinshiro had missing transfer stops, and Taiwa and both Kochi ferry samples had translation errors. Nonzero counts do not imply a clean import.

### Tested journeys

All 19 queries returned transit, including three ferries. Queries used `/api/v6/plan` at 09:00 JST on December 24 with stop IDs, `TRANSIT` and a 1,000 m radius. Times below are the returned vehicle legs, not door-to-door estimates or necessarily the earliest possible departures. No street graph, national rail, realtime, Google fallback or deployed-image comparison was involved. Nearby platforms can change which operator wins.

| From | To | Operator or feed | Board | Arrive |
| --- | --- | --- | ---: | ---: |
| Abashiri Station | Memanbetsu Airport | [Abashiri Bus](#01-hokkaido) | 09:35 | 10:05 |
| Kushiro Airport | Lake Akan bus center | [Akan Bus](#01-hokkaido) | 10:57 | 12:10 |
| Asahikawa 6-jo 9-chome | Asahikawa Airport | [Asahikawa Denkikido](#01-hokkaido) | 11:05 | 12:00 |
| Akita Station west exit | Akita Kosei Medical Center | [Akita Chuo](#05-akita) | 09:20 | 09:55 |
| Kanazawa Station | Omicho Market / Ichihime Shrine | [Flat Bus](#17-ishikawa) | 09:04 | 09:13 |
| Kawaguchiko Station | Mt. Fuji Station | [Fujikyu](#19-yamanashi) | 09:00 | 09:08 |
| JR Wakayama | Wakayama Castle | [Wakayama Bus](#30-wakayama) | 09:00 | 09:06 |
| Matsue Station | Matsue Castle / Prefectural Office | [Ichibata Bus](#32-shimane) | 09:00 | 09:08 |
| Okayama Station | Saidaiji | [Ryobi](#33-okayama) | 09:00 | 09:40 |
| Kurashiki Station | Ohara Museum | [Ryobi](#33-okayama) | 09:00 | 09:02 |
| Okayama Station | Korakuen | [Okaden Bus](#33-okayama) | 09:00 | 09:12 |
| Iwakuni Station | Kintai Bridge | [Iwakuni](#35-yamaguchi) | 09:27 | 09:48 |
| Takamatsu Station | Ritsurin Garden | [Kotoden Bus](#37-kagawa) | 09:00 | 09:20 |
| Nagahama | Tanezaki | [Kochi prefectural ferry](#39-kochi) | 09:00 | 09:05 |
| Katashima Port | 母島港 (Okinoshima) | [Sukumo ferry](#39-kochi) | 14:30 | 15:15 |
| Meinohama | Nokonoshima | [Fukuoka municipal ferry](#40-fukuoka), normalized | 09:15 | 09:25 |
| Saga Station bus center | Saga Airport | [Saga City](#41-saga) | 09:55 | 10:25 |
| Oita Airport | Beppu Kitahama | [Oita Kotsu](#44-oita) | 09:50 | 10:40 |
| Beppu Station west exit | Umi Jigoku | [Kamenoi](#44-oita) | 09:05 | 09:29 |

### Realtime checks

[The surveyed configuration](https://github.com/George-Miao/PaceNotes/blob/1338e13/motis/config.yml) loads static schedules. In the national repository, 50 of the 556 candidates advertised live URLs: 48 with trip updates and positions, including 23 with alerts, plus two with positions only. This misses live data distributed on other sites. Positions alone do not provide stop-by-stop predictions.

One [GTFS-RT](https://gtfs.org/documentation/realtime/reference/) trip-update response per source, decoded with MOTIS `pb2json` and joined to the corresponding static ZIP. Header times are JST on December 23. The last column counts update entities whose trip ID also had service that day, not distinct vehicles or measured accuracy.

| Trip updates | Header | Entities | ID in static ZIP | Active on date |
| --- | ---: | ---: | ---: | ---: |
| [Ryobi](https://loc.bus-vision.jp/realtime/ryobi_trip_update.bin) | 18:04:46 | 50 | 50 | 50 |
| [Wakayama Bus](https://loc.bus-vision.jp/realtime/wakayama_trip_update.bin) | 18:04:49 | 34 | 34 | 34 |
| [Akita Chuo](https://ajt-mobusta-gtfs.mcapps.jp/realtime/52/trip_updates.bin) | 18:04:59 | 35 | 35 | 35 |
| [Saga](http://opendata.sagabus.info/route.pb) | 18:05:02 | 98 | 98 | 97 |
| [Kyushu Sanko](https://km.bus-vision.jp/realtime/sankobus_trip_update.bin) | 18:05:17 | 188 | 188 | 188 |

Start with Sanko: its static data already matches a selected source. Saga's 98 entities referenced 97 distinct trip IDs. Check service day, start time and feed version before applying updates. This was a join test, not a live routing test or uptime measurement.

### Avoid stale or duplicate service

1. **Select by travel date.** Of 556 repository candidates, 14 latest editions started after the survey and 346 latest end dates fell on or before March 31, 2027. [Uchinada](https://api.gtfs-data.jp/v2/organizations/uchinadatown/feeds/communitybus) illustrates why this matters: the default ZIP matched `rid=current` through December 31, while `next_1` covers 2027. The [365-day configuration](../app/src/features/routing/timetable/prepare.ts) cannot extend source calendars.
2. **Compare service, not just ZIP bytes.** The [importer](../app/src/features/routing/timetable/selection.ts) detects equal archive hashes. Akan and Nagasaki Prefectural Bus each had byte-identical mirrors. Hiroden and Kumagaya each had different ZIP bytes but equal multisets of first departure, last arrival and ordered stop IDs on December 24. This is a duplicate warning, not proof of equality for other days, fares or intermediate times. Compare multiple dates and operator IDs before choosing one copy.
3. **Use route tests after import.** Check both weekday and holiday departures, transfers, first and last trips, overnight ferries, and reservation rules. A later date returned by a router is not evidence of service on the requested day. Keep [the previous route checks](japan-transit-feeds.md) separate from this snapshot.

## Prefecture index

Select a prefecture for the sources, download links and calendar checks. **Repository** counts candidates by `feed_pref_id` in the [national catalog](https://api.gtfs-data.jp/v2/feeds). **RT** counts those with a trip update, vehicle position or alert URL. **Hub** counts [Jorudan](https://www.ptd-hs.jp/#sectionrevision) static listings including undated and expired ones. Six Hub listings in the “Other” group are not assigned to a prefecture. Catalogs overlap. A zero is not a statement about all transport in the prefecture.

**Rail** counts distinct scheduled trip IDs calling at one exact `stop_id` on December 24, not every platform, nearby station, route or operator. Each of the 47 stops also had service on December 27, January 18 and February 28. Direct rail counts below require both stops in order on the same trip. The [national ZIP](https://api.transitous.org/gtfs/jp_japan-rail.gtfs.zip) used here had SHA-256 `e7a1e89788e43a7a872a0cfa8a9939827a073bb9de3cd1b420f2ccfc2060919f`. Rolling URLs may now serve different data.

| Prefecture | Repository | RT | Hub | Rail stop (ID) | Rail |
| --- | ---: | ---: | ---: | --- | ---: |
| [01 Hokkaido](#01-hokkaido) | 4 | 0 | 68 | 札幌 (`245`) | 652 |
| [02 Aomori](#02-aomori) | 27 | 0 | 7 | 青森 (`544`) | 144 |
| [03 Iwate](#03-iwate) | 3 | 0 | 17 | 盛岡 (`508`) | 344 |
| [04 Miyagi](#04-miyagi) | 2 | 1 | 9 | 仙台 (`1029`) | 1,456 |
| [05 Akita](#05-akita) | 3 | 0 | 0 | 秋田 (`823`) | 197 |
| [06 Yamagata](#06-yamagata) | 31 | 0 | 1 | 山形 (`780`) | 181 |
| [07 Fukushima](#07-fukushima) | 4 | 0 | 6 | 福島 (`4967`) | 380 |
| [08 Ibaraki](#08-ibaraki) | 8 | 1 | 29 | 水戸 (`4987`) | 362 |
| [09 Tochigi](#09-tochigi) | 7 | 0 | 5 | 宇都宮 (`1365`) | 417 |
| [10 Gunma](#10-gunma) | 4 | 1 | 1 | 前橋 (`1456`) | 106 |
| [11 Saitama](#11-saitama) | 20 | 1 | 22 | 大宮 (`5176`) | 2,091 |
| [12 Chiba](#12-chiba) | 10 | 1 | 23 | 千葉 (`1636`) | 1,596 |
| [13 Tokyo](#13-tokyo) | 10 | 0 | 11 | 東京 (`1748`) | 4,715 |
| [14 Kanagawa](#14-kanagawa) | 7 | 0 | 4 | 横浜 (`6019`) | 4,550 |
| [15 Niigata](#15-niigata) | 5 | 0 | 6 | 新潟 (`1272`) | 360 |
| [16 Toyama](#16-toyama) | 25 | 25 | 31 | 富山 (`2675`) | 277 |
| [17 Ishikawa](#17-ishikawa) | 6 | 0 | 9 | 金沢 (`2663`) | 343 |
| [18 Fukui](#18-fukui) | 0 | 0 | 5 | 福井 (`11291`) | 362 |
| [19 Yamanashi](#19-yamanashi) | 5 | 0 | 4 | 甲府 (`1832`) | 248 |
| [20 Nagano](#20-nagano) | 45 | 2 | 25 | 長野 (`2116`) | 404 |
| [21 Gifu](#21-gifu) | 35 | 0 | 2 | 岐阜 (`2402`) | 470 |
| [22 Shizuoka](#22-shizuoka) | 8 | 0 | 7 | 静岡 (`2207`) | 361 |
| [23 Aichi](#23-aichi) | 32 | 3 | 13 | 名古屋 (`2396`) | 2,206 |
| [24 Mie](#24-mie) | 40 | 10 | 2 | 津 (`2527`) | 480 |
| [25 Shiga](#25-shiga) | 11 | 0 | 6 | 大津 (`2782`) | 349 |
| [26 Kyoto](#26-kyoto) | 0 | 0 | 11 | 京都 (`2784`) | 2,231 |
| [27 Osaka](#27-osaka) | 2 | 0 | 8 | 大阪 (`2796`) | 2,039 |
| [28 Hyogo](#28-hyogo) | 33 | 0 | 9 | 三ノ宮 (`2807`) | 690 |
| [29 Nara](#29-nara) | 2 | 0 | 7 | 奈良 (`2981`) | 565 |
| [30 Wakayama](#30-wakayama) | 13 | 0 | 8 | 和歌山 (`3157`) | 463 |
| [31 Tottori](#31-tottori) | 0 | 0 | 13 | 鳥取 (`3252`) | 166 |
| [32 Shimane](#32-shimane) | 10 | 0 | 4 | 松江 (`3278`) | 99 |
| [33 Okayama](#33-okayama) | 10 | 0 | 5 | 岡山 (`3449`) | 926 |
| [34 Hiroshima](#34-hiroshima) | 0 | 0 | 4 | 広島 (`3863`) | 767 |
| [35 Yamaguchi](#35-yamaguchi) | 0 | 0 | 1 | 新山口 (`3895`) | 261 |
| [36 Tokushima](#36-tokushima) | 15 | 0 | 5 | 徳島 (`3718`) | 230 |
| [37 Kagawa](#37-kagawa) | 6 | 0 | 6 | 高松 (`3571`) | 301 |
| [38 Ehime](#38-ehime) | 0 | 0 | 6 | 松山 (`3622`) | 189 |
| [39 Kochi](#39-kochi) | 51 | 0 | 4 | 高知 (`3800`) | 161 |
| [40 Fukuoka](#40-fukuoka) | 39 | 0 | 8 | 博多 (`4102`) | 1,573 |
| [41 Saga](#41-saga) | 1 | 0 | 2 | 佐賀 (`4205`) | 207 |
| [42 Nagasaki](#42-nagasaki) | 2 | 0 | 1 | 長崎 (`4230`) | 162 |
| [43 Kumamoto](#43-kumamoto) | 7 | 4 | 2 | 熊本 (`4446`) | 372 |
| [44 Oita](#44-oita) | 9 | 0 | 4 | 大分 (`4382`) | 332 |
| [45 Miyazaki](#45-miyazaki) | 0 | 0 | 5 | 宮崎 (`4549`) | 151 |
| [46 Kagoshima](#46-kagoshima) | 2 | 0 | 10 | 鹿児島中央 (`4535`) | 336 |
| [47 Okinawa](#47-okinawa) | 2 | 1 | 1 | 県庁前 (`10855`) | 308 |

### Reading the local checks

Links in the tables are the sampled downloads. Columns show timed trip IDs on December 24 and 27, 2026, then January 18 and April 15, 2027. Saitama's two bundles sum their subfeeds separately. The source notes also include publication leads that were not downloaded. A passenger map, timetable PDF or search form is not an importable timetable.

- **Selected**: exact URL in the 1,274 candidates. **Edition**: same ODPT file path, different date parameter. Neither proves acceptance in a deployed build.
- **Direct**: downloaded outside those exact URLs. It can still duplicate a selected schedule. **Repacked**: needed a temporary format or layout correction before counting.
- **Imported** means the file was in the 149-input test. **Errors** means it was included but logged loader errors. **Checked** means calendar analysis only. The tables include tested local schedules in 45 prefectures. For Ehime and Miyazaki, where no local bus or ferry ZIP was validated, the evidence is direct rail counts and publisher listings.

## Hokkaido and Tohoku

### 01 Hokkaido

Abashiri, Akan and Asahikawa Denkikido are outside the 50-file HODA selection. The two Akan ZIPs matched exactly. Nayoro ended June 23 and the East Hokkaido sample had no agency rows. The Jorudan hub also lists Hokkaido Chuo (`0102`) with a live channel.

- Compare direct GTFS ZIPs from [Tobetsu Fureai Bus](https://www.town.tobetsu.hokkaido.jp/site/fureai-bus/33942.html) and [Akan Bus](https://www.akanbus.co.jp/gtfs/) against HODA by service dates and trips. [Hakodate tram](https://ckan.odpt.org/dataset/hakodate_city_alllines) has public all-line GTFS plus [positions, trip updates and alerts](https://ckan.odpt.org/dataset/odpt_hakodate_city_alllines); [Sapporo subway](https://www.city.sapporo.jp/st/s110/113189.html) publishes station PDFs for conversion.
- Hokkaido Takushoku Bus splits token-based ODPT GTFS into [local services](https://ckan.odpt.org/dataset/hokkaido_takushoku_bus_takusyoku_regular_line) and [Obihiro Airport hotel service, North Liner to Asahikawa and Potato Liner to Sapporo](https://ckan.odpt.org/dataset/hokkaido_takushoku_bus_takusyoku_highway_line). Deduplicate joint operations. Its [RT notice](https://ckan.odpt.org/dataset/odpt_hokkaido_takushoku_bus_takusyoku_regular_line/resource/aca5790d-4f8f-4714-a0ed-3ba8b5bb691e) excludes community, intercity and airport buses.
- Token-based ferry GTFS: [Okushiri Island Ferry](https://ckan.odpt.org/dataset/okushiri_island_ferry_okushiri_esashi_ferry_route) covers Okushiri to Esashi through December 2026; inspect dates inside [Haboro Enkai Ferry](https://ckan.odpt.org/dataset/f_ferry_gtfs-haboroenkaiferry). For Wakkanai to Rebun, [Heart Land Ferry](https://heartlandferry.jp/timetable/time1/) marks seasonal sailings via Rishiri in its HTML timetable.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Abashiri](https://ckan.hoda.jp/dataset/24d1dd70-5395-4d6b-b41f-0d83e8eabdb9/resource/c84abf64-f7ba-4d22-8cc1-acac7adbdc6f/download/abashiri_bus.zip) | Direct | 128 | 104 | 128 | 0 | Errors |
| [Akan (HODA)](https://ckan.hoda.jp/dataset/24d1dd70-5395-4d6b-b41f-0d83e8eabdb9/resource/e3bb6e27-d2bb-4925-a42c-adb5f49bb924/download/akan_bus.zip) | Direct | 144 | 88 | 144 | 144 | Imported |
| [Asahikawa Denkikido](https://ckan.hoda.jp/dataset/24d1dd70-5395-4d6b-b41f-0d83e8eabdb9/resource/41ea2ac6-c6e4-47b2-9c1c-b482feaee17c/download/asahikawa_denki.zip) | Direct | 18 | 19 | 625 | 607 | Imported |
| [Nayoro](https://ckan.hoda.jp/dataset/24d1dd70-5395-4d6b-b41f-0d83e8eabdb9/resource/4abe45b3-7390-4d7d-8bf1-e8c7230ab962/download/nayoroshi_com.zip) | Direct | 0 | 0 | 0 | 0 | Checked |
| [East Hokkaido Express](https://ckan.hoda.jp/dataset/24d1dd70-5395-4d6b-b41f-0d83e8eabdb9/resource/4215a2dd-3491-4005-bf66-10fda633d1af/download/easthokkaido_expressbus.zip) | Direct | 0 | 0 | 0 | 0 | Checked |
| [Tobetsu](https://www.town.tobetsu.hokkaido.jp/img/bus_gtfs.zip) | Direct | 62 | 39 | 62 | 62 | Imported |
| [Akan (operator)](https://www.akanbus.co.jp/gtfs/GTFS-JP-akanbus.zip) | Direct | 144 | 88 | 144 | 144 | Checked |
| [Hakodate tram](https://api-public.odpt.org/api/v4/files/odpt/HakodateCity/Alllines.zip?date=20261211) | Direct | 267 | 239 | 267 | 267 | Imported |

### 02 Aomori

Mi-Bus is also listed in the national repository. Jorudan lists Nanbu Bus (`0205`) with live data but no usable expiry here. Confirm its current version before adding it.

- Keep two public ODPT GTFS feeds distinct: [Aomori municipal bus](https://ckan.odpt.org/dataset/aomori_city_all_lines) and [community buses including Nebutan-go](https://ckan.odpt.org/dataset/urban_development_aomori_city_all_lines). Each has separate positions, trip updates and alerts ([municipal RT](https://ckan.odpt.org/dataset/odpt_aomori_city_all_lines), [community RT](https://ckan.odpt.org/dataset/odpt_urban_development_aomori_city_all_lines)).
- [Misawa](https://www.city.misawa.lg.jp/index.cfm/22%2C45535%2C66%2C295%2Chtml) hosts the April 2026 Mi-Bus community ZIP directly. [Shichinohe](https://www.town.shichinohe.lg.jp/gyosei/syoukai/access/community-bus.html) publishes community and shuttle buses through the GTFS repository.
- [Goshogawara's Goshokuru](https://ckan.odpt.org/dataset/monet_goshogawara_goshokuru) and [Hirakawa's Norassa](https://ckan.odpt.org/dataset/monet_hirakawa_norassa) offer GTFS-Flex during the 2026 ODPT challenge only. Use the service windows and pickup points, not the separate historical demand CSVs.
- [Aoimori Railway](https://aoimorirailway.com/%E6%99%82%E5%88%BB%E8%A1%A8) publishes station tables and a line PDF for Metoki via Hachinohe to Aomori. [Tsugaru Kaikyo Ferry](https://www.tsugarukaikyo.co.jp/service/timetable/hakodate-aomori/) lists Hakodate sailings in HTML; preserve next-day arrivals in conversion.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Misawa](https://www.city.misawa.lg.jp/index.cfm/22,45535,c,html/45535/20260401.zip) | Direct | 40 | 25 | 40 | 0 | Imported |

### 03 Iwate

Jorudan lists Iwate Kenpoku (`0301`) with a live channel but without dated confirmation. Nishiwaga alone cannot establish coverage in Morioka.

- [Nishiwaga](https://www.town.nishiwaga.lg.jp/soshikikarasagasu/kikakuzaisei/2/1/2_1/1/3379.html) links a [Bus-Vision GTFS download](https://mc.bus-vision.jp/nishiwaga/view/opendataNishiwaga.html) for town buses, including a corridor to Morioka. Check `feed_info.txt` and exclude Odekake runs shifted from fixed to on-demand service.
- For regional buses, convert [Iwate Kenpoku's Morioka to Miyako 106 express](https://www.iwate-kenpokubus.co.jp/archives/16465/) weekday and weekend PDFs separately. [Iwateken Kotsu](https://www.iwatekenkotsu.co.jp/hanamaki_kukou.html) posts date-banded airport PDFs; Hanamaki Airport Station is pickup only toward the airport and drop-off only on return.
- [Sanriku Railway](https://www.sanrikutetsudou.com/%E6%99%82%E5%88%BB%E8%A1%A8/) supplies separate Kuji to Sakari and reverse Rias Line PDFs. Check transfers at Miyako against the 106 coach, not just local bus stops.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Nishiwaga](https://mc.bus-vision.jp/gtfs/nishiwaga/gtfsFeed) | Direct | 15 | 9 | 15 | 0 | Imported |

### 04 Miyagi

The [Sendai Tsubame attachment](https://www.city.sendai.jp/kokyo/documents/gtfstubame_r8.zip) returned HTTP 404. The normalized Natori ZIP ended March 31, 2026. Use the catalog to locate replacements.

- [Sendai municipal bus](https://ckan.odpt.org/dataset/sendai_municipal_bus_realtime_information) offers public GTFS and [positions, trip updates and alerts](https://ckan.odpt.org/dataset/odpt_sendai_municipal_bus_realtime_information). Select by service date: the catalog lists a separate December 31 timetable. [Miyagi Kotsu and Miyako Bus](https://www.miyakou.co.jp/bus-route/) have separate timetable search and passenger arrival tools, not proof of a reusable RT endpoint.
- Municipal GTFS listings include [Sendai's Noriai Tsubame](https://miyagi.dataeye.jp/resources/277), [Tomiya](https://miyagi.dataeye.jp/resources/32585), [Taiwa's Miyatoko line](https://miyagi.dataeye.jp/resources/32881) and [Ishinomaki](https://miyagi.dataeye.jp/datasets/231). The [Ishinomaki scope](https://www.city.ishinomaki.lg.jp/cont/10053500/bus/20130322165030.html) includes shared taxis; check booking rules and use the individual ZIP, not the historical bundle.
- [Sendai Airport Transit](https://www.senat.co.jp/timetable) publishes an Access Line PDF and station tables for conversion. The token-based [Marubun Matsushima Kisen ferry GTFS](https://ckan.odpt.org/dataset/marubun_kisen_all_lines/resource/52e5a9c6-0206-4694-a349-842ebe56f8ff) expired December 2025; request a new edition.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Tomiya](https://miyagi.dataeye.jp/resource_download/32585) | Direct | 45 | 0 | 45 | 45 | Imported |
| [Taiwa](https://miyagi.dataeye.jp/resource_download/32881) | Direct | 11 | 0 | 11 | 0 | Errors |
| [Ishinomaki](https://miyagi.dataeye.jp/resource_download/32660) | Direct | 61 | 5 | 63 | 0 | Imported |
| [Natori](https://miyagi.dataeye.jp/resource_download/32285) | Repacked | 0 | 0 | 0 | 0 | Checked |

### 05 Akita

Start with Akita Chuo and Shuhoku. Daisen 01 and 02 ended in March 2025, while 03 still ran. Check Ugo against the repository's Honjo and Tazawako files before combining.

- The [Akita Bus Association](https://www.akita-bus.or.jp/pages/42/) maintains local ZIP pages. [Shuhoku Bus](https://www.akita-bus.or.jp/pages/41/) includes city loops and Michinoku and Jupiter intercity coaches; select the November 2026 revision over October. [Ugo Kotsu](https://www.akita-bus.or.jp/pages/40/) lists regular routes across southern Akita.
- [Akita Chuo Kotsu](https://www.akita-bus.or.jp/pages/38/) publishes a rolling static ZIP and public trip updates, vehicle positions and alerts, refreshed every 15 seconds. The listed scope is regular buses in Akita, Katagami, Gojome and Ikawa.
- [Akita City](https://www.akita-bus.or.jp/pages/39/) separately offers My-Town and Gururu GTFS and 30-second positions excluding reservation services. [ODPT](https://ckan.odpt.org/dataset/odpt_akita_city_akita_city_bus) adds token-based trip updates; match IDs against [its static feed](https://ckan.odpt.org/dataset/akita_city_akita_city_bus).
- [Daisen](https://www.akita-bus.or.jp/pages/61/) splits services across three ZIPs. [Yuzawa](https://www.akita-bus.or.jp/pages/65/) separates ordinary buses, reservation routes and named shared-taxi operators; do not route every trip as walk-up.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Akita Chuo](https://ajt-mobusta-gtfs.mcapps.jp/static/52/latest.zip) | Direct | 748 | 425 | 744 | 744 | Imported |
| [Oga](https://www.city.oga.akita.jp/material/files/group/2/bus-ogacity-2.zip) | Direct | 105 | 56 | 105 | 105 | Imported |
| [Shuhoku](https://www.akita-bus.or.jp/~akita-gtfs/bus-shuhokubus20261101.zip) | Direct | 434 | 166 | 434 | 352 | Imported |
| [Ugo](https://www.akita-bus.or.jp/~akita-gtfs/ugo-bus-jp_20261001.zip) | Direct | 412 | 196 | 412 | 0 | Imported |
| [Kazuno](https://www.akita-bus.or.jp/~akita-gtfs/gtfs-kazunoshi20261001.zip) | Direct | 39 | 9 | 39 | 0 | Imported |
| [Akita City](https://www.akita-bus.or.jp/~akita-gtfs/bus-akitacity.zip) | Direct | 247 | 202 | 247 | 247 | Imported |
| [Katagami](https://www.akita-bus.or.jp/~akita-gtfs/bus-katagamicity.zip) | Direct | 53 | 0 | 53 | 53 | Imported |
| [Yurihonjo](https://www.akita-bus.or.jp/~akita-gtfs/bus-yurihonjyocity.zip) | Direct | 108 | 28 | 116 | 0 | Imported |
| [Daisen 01](https://www.akita-bus.or.jp/~akita-gtfs/bus-daisencity-01.zip) | Direct | 0 | 0 | 0 | 0 | Checked |
| [Daisen 02](https://www.akita-bus.or.jp/~akita-gtfs/bus-daisencity-02.zip) | Direct | 0 | 0 | 0 | 0 | Checked |
| [Daisen 03](https://www.akita-bus.or.jp/~akita-gtfs/bus-daisencity-03.zip) | Direct | 34 | 22 | 34 | 34 | Imported |
| [Yuzawa 01](https://www.akita-bus.or.jp/~akita-gtfs/bus-city-yuzawa01.zip) | Direct | 13 | 0 | 13 | 13 | Imported |
| [Yuzawa 02](https://www.akita-bus.or.jp/~akita-gtfs/bus-city-yuzawa02.zip) | Direct | 24 | 24 | 24 | 0 | Imported |
| [Shinsei Taxi](https://www.akita-bus.or.jp/~akita-gtfs/ShinseiTaxi_Noriai.zip) | Direct | 20 | 0 | 20 | 0 | Imported |
| [Senshu Taxi](https://www.akita-bus.or.jp/~akita-gtfs/SenshuTaxi_Noriai.zip) | Direct | 69 | 7 | 79 | 69 | Imported |
| [Yuzawa Taxi](https://www.akita-bus.or.jp/~akita-gtfs/YuzawaTaxi_Noriai.zip) | Direct | 70 | 15 | 70 | 70 | Imported |
| [Yuzawa Daimon](https://www.akita-bus.or.jp/~akita-gtfs/YuzawaCity_Bus%28DaimonLine%29.zip) | Direct | 3 | 0 | 3 | 0 | Imported |

### 06 Yamagata

The downloaded Yamako file declared service through April 29, 2027, later than the prefecture index below. Jorudan also lists a live feed under `0601`.

- The [prefecture's GTFS index](https://www.pref.yamagata.jp/020057/kurashi/kendo/kotsuseisaku/kokyokotsu_gtfs-jp.html) links repository ZIPs for Yamagata City, Tsuruoka, Sakata, Shonai Kotsu, Yamagata Kotsu (`yamakobus`) and Yamagata Railway's Flower Nagai Line. Check actual calendars: the index lists November 2026 end dates for Yamagata Kotsu and Yonezawa.
- Compare local bus coverage with [Shonai Kotsu's airport buses](https://www.shonaikotsu.jp/limousine/index.html) to Tsuruoka and Sakata and the [Yamagata Airport city shuttle](https://www.yamagata-airport.co.jp/access/liner_01.html). These are flight-dependent passenger timetables; reconcile cancellations separately.
- [Sakata Ferry Office's token-based GTFS](https://ckan.odpt.org/dataset/f_ferry_gtfs-sakataferryoffice/resource/cf3d6da7-d687-465f-ab17-0e9b60b3b14e) covers only April 2024 through March 2025. Use [Sakata City's Tobishima ferry calendar](https://www.city.sakata.lg.jp/sangyo/kotsu/teikisen/index.html) for PDF conversion or request a refresh; daily sailing status is separate.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Yamako Bus](https://api.gtfs-data.jp/v2/organizations/yamakobus/feeds/YAMAKOBUS/files/feed.zip) | Selected | 738 | 409 | 738 | 724 | Checked |

### 07 Fukushima

For buses beyond Iwaki, Jorudan lists Aizu Bus (`0702`) through May 31, 2027 and Fukushima Kotsu (`0704`) through January 31, 2027. Both list live channels.

- [Shin Joban Kotsu](https://www.joko.co.jp/route-bus/#10) explicitly publishes static GTFS-JP for regular buses via the repository. Use its December 2026 timetable PDF to check Iwaki coverage; the passenger tracker and highway services are separate.
- [Fukushima Kotsu](https://www.fukushima-koutu.co.jp/route/) splits downloadable timetables into Nakadori/Soso and Aizu. Its [Aizu location service](https://www.aizubus.com/rosen/bus_location) displays positions and predicted arrivals; request a machine feed before using it for RT.
- [Koriyama to Fukushima Airport](https://www.fukushima-koutu.co.jp/express/line/06.html) has HTML and PDF schedules; corresponding buses are cancelled when airlines announce suspended flights. For rail, [Fukushima Kotsu's Iizaka Line](https://ii-den.jp/time/) supplies separate directional PDFs for weekdays and weekends/holidays.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Shin Joban](https://api.gtfs-data.jp/v2/organizations/shinjobankotsu/feeds/SHINJOBANKOTSU/files/feed.zip) | Selected | 543 | 207 | 567 | 567 | Checked |

## Kanto

### 08 Ibaraki

Jorudan lists the Ibaraki Kotsu revision through May 31, 2027. Inashiki is a separate municipal network.

- [Inashiki City](https://www.city.inashiki.lg.jp/opendata.php?mode=detail&code=11) offers a [direct static GTFS-JP download](https://www.city.inashiki.lg.jp/opendata_download.php?code=70) effective April 1, 2026. For the wider bus network, register with [Jorudan PTD-HS](https://www.ptd-hs.jp/#sectionrevision) for Ibaraki Kotsu (`0806`); check the separate Michinori express (`0002`) and airport coach (`0003`) feeds too.
- [Tsukuba Express](https://ckan.odpt.org/dataset/train-mir) has an ODPT developer-token GTFS ZIP and [GTFS-RT alerts](https://ckan.odpt.org/dataset/r_train_gtfs_rt-odpt_train-mir), not train positions. [Kanto Railway](https://www.kantetsu.co.jp/train/routemap) publishes train-by-train PDFs: separate weekdays and holidays for the Joso Line, one all-days timetable for Ryugasaki. Convert these separately from bus schedules.
- [MOL Sunflower](https://www.sunflower.co.jp/route/facilities/timetable/) publishes quarterly Oarai to Tomakomai ferry calendars, including early 2027. Convert actual sailing dates and distinguish evening from late-night departures.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Inashiki](https://www.city.inashiki.lg.jp/opendata_download.php?code=70) | Direct | 80 | 43 | 80 | 0 | Imported |

### 09 Tochigi

The Jorudan revision for Kanto Jidosha runs through November 29, 2027. The Sano sample is a municipal timetable, not that network.

- [Jorudan PTD-HS](https://www.ptd-hs.jp/#sectionrevision) lists Kanto Jidosha (`0904`) with a registered static ZIP and realtime vehicle data. The [service specification, Appendix A](https://www.ptd-hs.jp/static/PTD-HS-UserPolicy.pdf) calls for server-side RT collection, not direct requests from passenger devices.
- [Sano City](https://www.city.sano.lg.jp/kurashi_gyosei/shiseijoho_nyusatsu/tokei_johokokai/1/8590.html) provides a [route-bus archive](https://www.city.sano.lg.jp/material/files/group/103/260401_133.zip) separately from stop-coordinate CSVs. [Oyama's O-Bus ZIP](https://www.city.oyama.tochigi.jp/opendata.php?mode=detail&code=2) is labelled `220401`; check service dates before using it.
- [Utsunomiya Light Rail](https://www.miyarail.co.jp/rail-time) supplies full-line arrival/departure PDFs by direction and day type. Apply the [January 2027 revision](https://www.miyarail.co.jp/info/4683) from January 4 for weekdays and January 9 for weekends and holidays.
- For regional rail, [Tobu GTFS](https://ckan.odpt.org/dataset/tobu_train) and [positions, trip updates and alerts](https://ckan.odpt.org/dataset/r_train_gtfs_rt-odpt_train-tobu) require a Challenge 2026 token. [Tobu Bus](https://ckan.odpt.org/dataset/tobu_bus__b_bus_timetable) is a separate Challenge JSON timetable API requiring conversion.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Sano](https://www.city.sano.lg.jp/material/files/group/103/260401_133.zip) | Direct | 55 | 51 | 55 | 0 | Imported |

### 10 Gunma

- [Nippon Chuo Bus](https://ckan.odpt.org/dataset/nippon_chuo_bus_maebashi_area) publishes one public ODPT ZIP including Okutano and express coaches since October 2025, despite the `Maebashi_Area` filename. Use its matching [GTFS-RT](https://ckan.odpt.org/dataset/odpt_nippon_chuo_bus_maebashi_area). [Gunma Bus](https://ckan.odpt.org/dataset/gunma_bus_all_lines) and [Joshin Kanko Bus](https://ckan.odpt.org/dataset/joshin_kanko_bus_all_lines) have separate public ZIPs.
- [Kan-etsu Kotsu](https://kan-etsu.net/publics/index/193/) offers dated GTFS-JP ZIPs excluding express, demand and certain shuttle services. Its [public ODPT realtime feeds](https://ckan.odpt.org/dataset/odpt_kan_etsu_transportation_all_lines) cover only parts of Maebashi, Takasaki and Shibukawa. Select by effective date, not upload order.
- Direct municipal ZIPs include [Kiryu Orihime](https://www.city.kiryu.lg.jp/kurashi/kotsu/bus/orihime_od.html), [Fujioka Megurun](https://www.city.fujioka.gunma.jp/soshiki/somubu/chiikianzen/2/1/951.html), [Minakami's Hoshi Line](https://www.town.minakami.gunma.jp/politics/06gyousei/koutsuu/2023-0412-1627-26.html) and [Shimonita](https://www.town.shimonita.lg.jp/shimonita-bus/m01/shimonita_opendata.html). Check Shimonita's November 2026 demand-bus change against its April fixed-route ZIP.
- [Jomo Electric Railway](https://www.jomorailway.com/timetable.html) has directional timetable PDFs for conversion. [JR East's Challenge GTFS](https://ckan.odpt.org/dataset/jreast_tokyo_area) includes only limited express trains on the Joetsu and Agatsuma lines, not their local trains.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Kiryu](https://www.city.kiryu.lg.jp/_res/common/opendata/1014528/kiryu_orihime_gtfs.zip) | Direct | 164 | 164 | 164 | 0 | Imported |
| [Fujioka](https://www.city.fujioka.gunma.jp/material/files/group/9/rosenbus_gtfsdata_20261001.zip) | Direct | 34 | 34 | 42 | 0 | Imported |
| [Minakami](https://www.town.minakami.gunma.jp/politics/06gyousei/koutsuu/files/GTFS20261210.zip) | Direct | 8 | 8 | 8 | 8 | Imported |
| [Numata](https://www.city.numata.gunma.jp/_res/projects/default_project/_page_/001/013/089/gtfs20260218.zip) | Direct | 2 | 0 | 2 | 0 | Imported |
| [Shimonita](https://www.town.shimonita.lg.jp/shimonita-bus/m01/gtfs.20260401shimonita.zip) | Direct | 73 | 40 | 73 | 0 | Imported |

### 11 Saitama

Both Saitama downloads were ZIPs of ZIPs. The six bus feeds and eight taxi feeds all had Thursday trips and none on Sunday. The Kumagaya copies matched the Thursday schedule comparison despite different archive hashes.

- [Saitama City](https://opendata.pref.saitama.lg.jp/datasets/1225) publishes separate June 2026 GTFS-JP ZIPs for [six community bus routes](https://opendata.pref.saitama.lg.jp/resource_download/4797) and [eight shared taxi routes](https://opendata.pref.saitama.lg.jp/resource_download/6357). Check for overlap with individual ward feeds before combining.
- The prefectural portal also hosts [Kumagaya Yu-Yu Bus](https://opendata.pref.saitama.lg.jp/resources/3194), [Kasukabe](https://opendata.pref.saitama.lg.jp/resources/6515), [Honjo Hanipon Shuttle](https://opendata.pref.saitama.lg.jp/resources/1684) and [Chichibu's Urayama Line](https://opendata.pref.saitama.lg.jp/datasets/279). Compare against the [prefectural register](https://www.pref.saitama.lg.jp/a0109/bus-zyokyo/buss-1.html): 44 municipalities with community buses and 30 with demand transport as of April 2026, not mutually exclusive.
- ODPT developer access covers [Seibu Bus GTFS](https://ckan.odpt.org/dataset/seibu_bus__b-bus_gtfs) and [positions and trip updates](https://ckan.odpt.org/dataset/seibu_bus__b-bus_gtfs_rt). [Asahi Motor](https://ckan.odpt.org/dataset/asahi_bus_20261001) spans Saitama, Ibaraki, Gunma and Tokyo; the November release covers only through December 31, 2026.
- [Chichibu Railway](https://www.chichibu-railway.co.jp/train/download.html) offers full-line weekday and holiday PDFs for conversion. [Seibu Railway's Challenge station times](https://ckan.odpt.org/dataset/seibu__r_station_timetable) are JSON departures, not the Seibu Bus ZIP or a through-train feed.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Saitama buses (6)](https://opendata.pref.saitama.lg.jp/resource_download/4797) | Repacked | 124 | 0 | 124 | 0 | Imported |
| [Saitama shared taxis (8)](https://opendata.pref.saitama.lg.jp/resource_download/6357) | Repacked | 126 | 0 | 126 | 0 | Imported |
| [Kumagaya (prefecture)](https://opendata.pref.saitama.lg.jp/resource_download/3194) | Direct | 107 | 91 | 107 | 107 | Imported |
| [Kasukabe](https://opendata.pref.saitama.lg.jp/resource_download/6515) | Direct | 52 | 0 | 0 | 0 | Imported |
| [Honjo](https://opendata.pref.saitama.lg.jp/resource_download/1684) | Direct | 27 | 27 | 27 | 0 | Imported |
| [Chichibu](https://opendata.pref.saitama.lg.jp/resource_download/8489) | Direct | 8 | 7 | 8 | 0 | Imported |
| [Kumagaya (repository)](https://api.gtfs-data.jp/v2/organizations/kumagayacity/feeds/yuuyuubus/files/feed.zip) | Selected | 107 | 91 | 107 | 107 | Checked |

### 12 Chiba

Do not start with the municipal downloads below. Chiba's sampled calendar ended March 31, 2023 and Sakae's ended April 6, 2026 even after fixing its folder layout.

- [Keisei Bus Chiba West](https://ckan.odpt.org/dataset/keisei_transit_bus_all_lines) has public ODPT GTFS and [positions, trip updates and alerts](https://ckan.odpt.org/dataset/odpt_keisei_transit_bus_all_lines). The `KeiseiTransitBus/AllLines` name overstates coverage: Ichikawa including Waku Waku Bus, plus parts of Funabashi and Urayasu only.
- [Chiba City](https://www.city.chiba.jp/toshi/toshi/kotsu/opendate.html) offers a direct GTFS-JP ZIP for Wakaba's Sarashina, Omago and Izumi routes. [Sakae](https://www.town.sakae.chiba.jp/opendata.php?mode=detail&code=4) publishes a separate circulator ZIP; [Tateyama](https://www.city.tateyama.chiba.jp/jouhou/page111005.html) labels its downtown loop June 2023, so verify currency.
- For Narita, compare [Keisei's rail station schedules](https://www.keisei.co.jp/keisei/tetudou/skyliner/jp/timetable/) and [express coach routes](https://www.keiseibus.co.jp/express-bus/) independently of the West feed. These are passenger timetable interfaces, not GTFS downloads.
- [Tokyo Wan Ferry](https://www.tokyowanferry.com/diagram/schedule/) posts a Kanaya to Kurihama (Kanagawa) sailing calendar through March 2027. Convert the day-specific timetable codes and starred exceptions, not a single daily frequency.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Chiba Izumi area](https://www.city.chiba.jp/toshi/toshi/kotsu/documents/gtfs_for_google_chiba_izumiarea_cb.zip) | Direct | 0 | 0 | 0 | 0 | Checked |
| [Sakae](https://www.town.sakae.chiba.jp/opendata_download.php?code=268) | Repacked | 0 | 0 | 0 | 0 | Checked |

### 13 Tokyo

The sampled Minato file ended December 31. Look for its next release before using it for January trips. The small Itabashi network is separate.

- Toei offers public [bus](https://api-public.odpt.org/api/v4/files/Toei/data/ToeiBus-GTFS.zip) and [rail](https://api-public.odpt.org/api/v4/files/Toei/data/Toei-Train-GTFS.zip) ZIPs. [Bus RT](https://ckan.odpt.org/dataset/b_bus_gtfs_rt-toei) supplies positions. [Rail RT](https://ckan.odpt.org/dataset/r_train_gtfs_rt-odpt_train-toei) supplies positions and trip updates for the subway and Sakura Tram; alerts also include the Nippori-Toneri Liner.
- [Tokyo Metro GTFS](https://ckan.odpt.org/dataset/train-tokyometro) and [alerts](https://ckan.odpt.org/dataset/r_train_gtfs_rt-odpt_train-tokyometro) use a developer token. [JR East GTFS](https://ckan.odpt.org/dataset/jreast_tokyo_area) and [RT](https://ckan.odpt.org/dataset/odpt_jreast_tokyo_area) require [Challenge 2026](https://challenge2026.odpt.org/) access. No Shinkansen; even the Joban Line has different limits, Sakamoto for static and Hatori for RT.
- [Keio Bus](https://ckan.odpt.org/dataset/keio_bus_all_lines) and [its RT data](https://ckan.odpt.org/dataset/odpt_keio_bus_all_lines) use ODPT developer access. Direct static alternatives for local service include [Fuji Express's Minato Chii Bus](https://bus.fujikyu.co.jp/rosen/gtfs) and [Itabashi Rin Rin GO](https://www.city.itabashi.tokyo.jp/bunka/kanko/1006732.html).
- [Tokai Kisen Group](https://ckan.odpt.org/dataset/tokai_kisen_all_lines) offers token-gated Izu and Ogasawara island ferry GTFS. The [October to December 2026 resource](https://ckan.odpt.org/dataset/tokai_kisen_all_lines/resource/506a932e-8c1c-4ec9-98da-092560ed973f) omits fares and selects just one port where alternatives exist. Refresh quarterly and match [Oshima Bus](https://ckan.odpt.org/dataset/oshima_bus_all_lines) separately.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Minato Chii Bus](https://gtfs-jp.buskita.com/fxc/gtfs.zip) | Direct | 370 | 323 | 0 | 0 | Imported |
| [Itabashi](https://www.city.itabashi.tokyo.jp/_res/projects/default_project/_page_/001/006/732/rinringo_gtfs_20260803.zip) | Direct | 19 | 19 | 19 | 0 | Imported |

### 14 Kanagawa

The Shonan file had service through December but MOTIS skipped invalid event times. The Kosuzume archive needed its outer folder removed. The second Yokohama calendar ended July 31, 2026.

- Yokohama Municipal's token-gated [bus GTFS-JP v3](https://ckan.odpt.org/dataset/yokohama_municipal_bus) and [subway GTFS](https://ckan.odpt.org/dataset/yokohama_municipal_train) have distinct [bus](https://ckan.odpt.org/dataset/b_bus_gtfs_rt-yokohamamunicipal) and [rail](https://ckan.odpt.org/dataset/r_train_gtfs_rt-yokohamamunicipal) positions, trip updates and alerts. The listed subway ZIP ends December 31, 2026; look for its successor.
- [Kawasaki City Bus](https://ckan.odpt.org/dataset/transportation_bureau_city_of_kawasaki_all_lines) and [its three RT streams](https://ckan.odpt.org/dataset/odpt_transportation_bureau_city_of_kawasaki_all_lines) require ODPT registration. [Kawasaki Tsurumi Rinko Bus](https://ckan.odpt.org/dataset/kawasaki_tsurumi_rinko_bus_allrinko) and [Izuhakone Bus](https://ckan.odpt.org/dataset/izuhakone_bus_izhb) are separate dated GTFS releases.
- [Fujikyu Mobility Shonan](https://bus.fujikyu.co.jp/rosen/gtfs) provides a [direct western Kanagawa ZIP](https://gtfs-jp.buskita.com/fmo_shonan/gtfs.zip). Yokohama also hosts independent static ZIPs for [Kosuzume-go in Totsuka](https://data.city.yokohama.lg.jp/dataset/toshi_kosuzume-bus) and [Shiki Meguri-go in Asahi](https://data.city.yokohama.lg.jp/dataset/toshi_asahi-bus).
- Challenge 2026 distinguishes [Sotetsu's GTFS rail ZIP](https://ckan.odpt.org/dataset/sotetsu_train) from [Tokyu](https://ckan.odpt.org/dataset/tokyu__r_station_timetable) and [Odakyu](https://ckan.odpt.org/dataset/odakyu__r_station_timetable) station-timetable JSON. The latter two require trip reconstruction or another source for complete train runs.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Fujikyu Shonan](https://gtfs-jp.buskita.com/fmo_shonan/gtfs.zip) | Direct | 168 | 88 | 0 | 0 | Errors |
| [Yokohama Kosuzume](https://www.city.yokohama.lg.jp/kurashi/machizukuri-kankyo/kotsu/chiikikokyo/huyasu/odekake/torikumitiku/kosuzume-bus.files/0064_20260513.zip) | Repacked | 11 | 0 | 11 | 0 | Imported |
| [Yokohama Shiki Meguri](https://www.city.yokohama.lg.jp/kurashi/machizukuri-kankyo/kotsu/chiikikokyo/huyasu/odekake/torikumitiku/asahi-bus.files/0026_20250801.zip) | Direct | 0 | 0 | 0 | 0 | Checked |

## Chubu

### 15 Niigata

Do not substitute the Toki express feed for Echigo local buses. Nagaoka 10 had six trips on January 18 despite zero on both December sample dates.

- [Niigata City](https://www.city.niigata.lg.jp/shisei/seisaku/it/open-data/opendata-kankou/od-busgtfsjp.html) publishes two GTFS-JP ZIPs: ward buses and resident buses plus Kita winter extras. Both exclude Niigata Kotsu extensions. Check the operator's [urban and airport timetables](https://www.niigata-kotsu.co.jp/~noriai/route-bus/timetable/route/) separately.
- [Toki Liner](https://loc.bus-vision.jp/toki-liner/view/opendataNiigata.html) publishes separate static feeds, trip updates, positions and alerts for Niigata Kotsu, Echigo Kotsu, Kubiki Jidosha, Kanbara Tetsudo and IK Alliance. These are prefectural express buses, not their entire local networks.
- [Nagaoka Bus i](https://bus-vision.jp/nagaoka/view/opendataNagaoka.html) offers Echigo Kotsu local GTFS and all three RT channels. [Nagaoka City](https://www.city.nagaoka.niigata.jp/shisei/cate10/gtfs.html) lists five more rural ZIPs, including Oguni and Kawaguchi. Check their older calendars.
- [Sado Kisen's 2027 timetable](https://www.sadokisen.co.jp/news/20261030-2/) needs PDF conversion. Separate Niigata to Ryotsu jetfoils and car ferries from seasonal Naoetsu to Ogi sailings.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Niigata ward buses](https://www.city.niigata.lg.jp/shisei/seisaku/it/open-data/opendata-kankou/od-busgtfsjp.files/20261005_kubus-niigatacity-niigata-jp.zip) | Direct | 95 | 45 | 95 | 0 | Imported |
| [Niigata resident buses](https://www.city.niigata.lg.jp/shisei/seisaku/it/open-data/opendata-kankou/od-busgtfsjp.files/20261201_bus-niigatacity-niigata-jp.zip) | Direct | 57 | 15 | 61 | 57 | Imported |
| [Toki: Niigata](https://loc.bus-vision.jp/gtfs_v2/niigatakotsu/gtfsFeed) | Direct | 18 | 14 | 18 | 18 | Imported |
| [Toki: Echigo](https://loc.bus-vision.jp/gtfs_v2/echigokotsu/gtfsFeed) | Direct | 36 | 32 | 36 | 36 | Imported |
| [Toki: Kubiki](https://loc.bus-vision.jp/gtfs_v2/kubikijidosha/gtfsFeed) | Direct | 14 | 14 | 14 | 14 | Imported |
| [Toki: Kanbara](https://loc.bus-vision.jp/gtfs_v2/kanbaratetsudo/gtfsFeed) | Direct | 0 | 0 | 0 | 0 | Checked |
| [Toki: IK Alliance](https://loc.bus-vision.jp/gtfs_v2/ikalliance/gtfsFeed) | Direct | 18 | 13 | 18 | 18 | Imported |
| [Echigo local](https://bus-vision.jp/gtfs_v2/nagaoka/gtfsFeed) | Direct | 624 | 438 | 624 | 0 | Imported |
| [Nagaoka 06](https://www.city.nagaoka.niigata.jp/shisei/cate10/file/gtfs-06.zip) | Direct | 14 | 0 | 14 | 0 | Imported |
| [Nagaoka 07](https://www.city.nagaoka.niigata.jp/shisei/cate10/file/gtfs-07.zip) | Direct | 6 | 0 | 0 | 0 | Imported |
| [Nagaoka 08](https://www.city.nagaoka.niigata.jp/shisei/cate10/file/gtfs-08.zip) | Direct | 27 | 0 | 27 | 0 | Imported |
| [Nagaoka 09](https://www.city.nagaoka.niigata.jp/shisei/cate10/file/gtfs-09.zip) | Direct | 18 | 0 | 18 | 0 | Imported |
| [Nagaoka 10](https://www.city.nagaoka.niigata.jp/shisei/cate10/file/gtfs-10.zip) | Direct | 0 | 0 | 6 | 0 | Checked |

### 16 Toyama

All 25 selected repository records advertised at least one realtime URL. This is endpoint discovery, not a live availability test.

- Toyama Chihou Railway publishes separate [bus](https://api.gtfs-data.jp/v2/organizations/chitetsu/feeds/chitetsubus) and [city tram](https://api.gtfs-data.jp/v2/organizations/chitetsu/feeds/chitetsushinaidensha) GTFS. Both and [Manyosen](https://api.gtfs-data.jp/v2/organizations/manyosen/feeds/manyosen) list BusCatch trip updates and vehicle positions. Match each RT pair to its own static IDs.
- Kaetsuno splits [regular buses](https://api.gtfs-data.jp/v2/organizations/kaetsunou/feeds/kaetsunouippan), [World Heritage buses](https://api.gtfs-data.jp/v2/organizations/kaetsunou/feeds/kaetsunousekaiisan) and the [Himi loop](https://api.gtfs-data.jp/v2/organizations/kaetsunou/feeds/kaetsunouhimi), each with static and RT links.
- The [prefecture's live system](https://www.pref.toyama.jp/8000/kendodukuri/koukyou/koukyoukoutsuu/kj00021125.html) also covers Chitetsu regional trains, distinct from trams, and points to a separate Ainokaze tracker. Check [airport buses](https://www.chitetsu.co.jp/?page_id=733) against the flight-linked timetable and holiday exceptions.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Chitetsu bus](https://api.gtfs-data.jp/v2/organizations/chitetsu/feeds/chitetsubus/files/feed.zip) | Selected | 857 | 515 | 857 | 851 | Checked |
| [Chitetsu tram](https://api.gtfs-data.jp/v2/organizations/chitetsu/feeds/chitetsushinaidensha/files/feed.zip) | Selected | 379 | 344 | 379 | 0 | Checked |

### 17 Ishikawa

**Rail is not the bus gap.** On December 24 the national rail ZIP had 37 direct trips from Hokutetsu Kanazawa to Uchinada, 17 from Nanao to Anamizu and 59 from Kanazawa to Higashi-Kanazawa. The latter two were labeled `JR` in this file. Do not infer actual operators from that label. The nine Jorudan listings were municipal, including Kanazawa and Nanao, not a Hokutetsu network export. No complete Hokutetsu bus GTFS was located in the surveyed sources.

- **Hokutetsu:** [route PDFs](https://www.hokutetsu.co.jp/route-bus/timetable/) cover Kanazawa and Hakusan, Hokutetsu Kaga Bus in Kaga and Komatsu, and Hokutetsu Noto Bus in Noto and Oku-Noto. Ask the group for GTFS-JP exports: its [Hokuriku Com scheduling software](https://www.hopnet.co.jp/news/?p=566) supports them, but that is not a public feed. Preserve [school-break exceptions](https://www.hokutetsu.co.jp/news/news-13884/).
- The [February GPS rollout](https://www.hokutetsu.co.jp/_wp/wp-content/uploads/2026/02/8ef5dcd2f6c160a19b1945b093b81697.pdf) names Hokuriku Railroad, Hokutetsu Kanazawa Bus and Hokutetsu Hakusan Bus. [Arrival lookup](https://bus.hokutetsu.co.jp/) is passenger-facing, not documented GTFS-RT. Request machine access and confirm Kaga and Noto separately.
- Other timetable conversions: [Noto express buses](https://www.hokutetsu.co.jp/highway-bus/noto/), [Komatsu Airport](https://www.hokutetsu.co.jp/airport-bus/) from Kanazawa and Komatsu with a December 25 change, and weekday versus weekend rail PDFs for [Ishikawa](https://www.hokutetsu.co.jp/railway/ishikawasen/) and [Asanogawa](https://www.hokutetsu.co.jp/railway/asanogawasen/).
- [Kanazawa Flat Bus](https://catalog-data.city.kanazawa.ishikawa.jp/dataset/172014-flatbus) and [Kahoku municipal and welfare buses](https://www.city.kahoku.lg.jp/001/116/117/d000198.html) have separate ZIPs through March 2027. [Nakanihon Tour Bus](https://loc.bus-vision.jp/cjt-bus/view/opendataCjtbus.html) offers Hokuriku to Tokyo coaches in static GTFS plus trip updates, positions and alerts.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Kanazawa Flat Bus](https://catalog-data.city.kanazawa.ishikawa.jp/dataset/1196beb4-f9f9-463c-9723-5b38d8127425/resource/9636cac5-1449-4656-893b-ec98d834eb23/download/flatbus20260401.zip) | Direct | 116 | 116 | 116 | 0 | Imported |
| [Kahoku municipal](https://www.city.kahoku.lg.jp/001/116/117/d000198_d/fil/GTFS-JP_R8kahokusiei.zip) | Direct | 26 | 4 | 26 | 0 | Imported |
| [Kahoku welfare](https://www.city.kahoku.lg.jp/001/116/117/d000198_d/fil/GTFS-JP_R8kahokufukushi.zip) | Direct | 12 | 0 | 16 | 0 | Imported |
| [Nakanihon coaches](https://loc.bus-vision.jp/gtfs_v2/cjt-bus/gtfsFeed) | Direct | 4 | 4 | 4 | 4 | Imported |

### 18 Fukui

Of the 26 linked prefectural ZIPs, nine had usable Thursday trips as downloaded. Eleven Fukui City files had calendars ending in 2023 to 2025. [Eiheiji](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/eiheiji_bus.zip) still lacked stop times after unpacking and [Mihama](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/mihama_bus.zip) lacked routes. The ODPT Keifuku edition had 61 active route IDs versus 59 in the prefectural file. Compare versions rather than merging them.

- [Fukui Prefecture](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp.html) links 26 individual GTFS-JP ZIPs, including Keifuku, Yamato Kotsu, Fukutetsu buses, Tsuruga, Sabae and Fukui City's shared taxi. Dates vary by municipality. Check service validity and booking requirements before routing.
- Prefer the newer [Keifuku ODPT release](https://ckan.odpt.org/dataset/keifuku_bus_keifuku_rosen/resource/fa5353e3-2dca-4683-bbf2-f5a344cb8207) for comparison with the prefectural copy. Its public ZIP covers Komatsu Airport changes and the JAM Fukui Katsuyama direct bus. Despite the `20261201` label, validity starts December 15. [RT resources](https://ckan.odpt.org/dataset/odpt_keifuku_bus_keifuku_rosen) are explicitly test-only.
- The prefectural Fukutetsu ZIP is for buses. [Fukui Railway](https://fukutetsu.jp/train/timetable.php) offers an all-trains PDF for separate conversion.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Tsuruga](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/tsuruga_bus.zip) | Direct | 179 | 132 | 179 | 0 | Imported |
| [Obama](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/gtfs_obamashi.zip) | Repacked | 0 | 0 | 0 | 0 | Checked |
| [Ono](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/onoshiei_bus.zip) | Direct | 16 | 7 | 16 | 0 | Imported |
| [Katsuyama](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/gtfs_katsuyamashi.zip) | Direct | 50 | 38 | 50 | 0 | Imported |
| [Sabae](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/gtfs_sabae.zip) | Repacked | 0 | 0 | 0 | 0 | Checked |
| [Echizen City](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/echizensi_bus.zip) | Direct | 24 | 0 | 24 | 0 | Imported |
| [Sakai](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/sakaisi_bus.zip) | Direct | 5 | 0 | 5 | 0 | Imported |
| [Ikeda](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/gtfs_fukui_ikedacho_com.zip) | Direct | 8 | 0 | 8 | 0 | Imported |
| [Echizen Town](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/gtfs_echizenchou_com.zip) | Direct | 13 | 0 | 13 | 13 | Imported |
| [Wakasa](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/wakasa_bus.zip) | Direct | 3 | 3 | 3 | 0 | Imported |
| [Keifuku (prefecture)](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/keifuku_bus.zip) | Direct | 547 | 366 | 546 | 546 | Imported |
| [Yamato Kotsu](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/yamato_kotsu.zip) | Direct | 0 | 0 | 0 | 0 | Checked |
| [Fukutetsu bus](https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/gtfs_fukutetu.zip) | Repacked | 0 | 0 | 0 | 0 | Checked |
| [Keifuku (ODPT)](https://api-public.odpt.org/api/v4/files/odpt/KeifukuBus/keifuku_rosen.zip?date=20261201) | Edition | 580 | 382 | 587 | 590 | Imported |

### 19 Yamanashi

The local import returned a direct eight-minute bus leg from Kawaguchiko to Mt. Fuji Station. This does not establish airport coach coverage.

- [Fujikyu's operator downloads](https://bus.fujikyu.co.jp/rosen/gtfs/) include a [static GTFS-JP ZIP](https://gtfs-jp.buskita.com/fjb/gtfs.zip) for the Fuji Five Lakes, Kofu and eastern Yamanashi. Use the separate [Nanbu municipal bus feed](https://api.gtfs-data.jp/v2/organizations/yamanashi-nanbutown/feeds/nanbucyoueibasu) in the south.
- Check [Yamanashi Kotsu's route and stop timetables](https://ykbus.jp/route_bus/search_route_map/) independently. [Fujikyu highway schedules](https://bus.fujikyu.co.jp/highway/) include Narita and Haneda connections; verify them before counting those coaches in the local ZIP.
- [Fujikyu Railway](https://www.fujikyu-railway.jp/) links a separate all-trains PDF effective March 14, 2026. Request a structured timetable or convert it for rail connections.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Fujikyu](https://gtfs-jp.buskita.com/fjb/gtfs.zip) | Direct | 463 | 308 | 0 | 0 | Imported |

### 20 Nagano

The express and Nagano depot ZIPs had different weekday and Sunday service patterns. Keep them separate when checking ski destinations.

- [Matsumoto City](https://www.city.matsumoto.nagano.jp/soshiki/222/88191.html) moved static bus data to the repository. Use its [route bus feed](https://api.gtfs-data.jp/v2/organizations/matsumotocity/feeds/guruttomatsumotobus3), not a legacy city attachment.
- Nagaden Bus publishes [Nagano depot](https://api.gtfs-data.jp/v2/organizations/nagadenbus/feeds/nagadenbus-nagano), [Iizuna depot](https://api.gtfs-data.jp/v2/organizations/nagadenbus/feeds/nagadenbus-iizuna) and [three Nakano routes](https://api.gtfs-data.jp/v2/organizations/nagadenbus/feeds/nagadenbus-nakano) separately. Compare Shiga Kogen and Nozawa Onsen against the [full route list](https://www.nagadenbus.co.jp/local/diagram/).
- [Alpico](https://www.alpico.co.jp/traffic/news/673/) confirms GTFS preparation for selected Kamikochi and Norikura buses for Google Maps, not a download. Request the seasonal export. Its [Kamikochi railway](https://www.alpico.co.jp/traffic/rail/) has a separate timetable PDF.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Nagaden Nagano](https://api.gtfs-data.jp/v2/organizations/nagadenbus/feeds/nagadenbus-nagano/files/feed.zip) | Selected | 361 | 192 | 361 | 0 | Checked |
| [Nagaden express](https://api.gtfs-data.jp/v2/organizations/nagadenbus/feeds/nagadenbus-exp/files/feed.zip) | Selected | 105 | 105 | 109 | 0 | Checked |

### 21 Gifu

- [Gifu City's community bus ZIP](https://gifu-opendata.pref.gifu.lg.jp/dataset/c212016-031) has a FY2026 edition below older files. This is not the commercial [Gifu Bus network](https://www.gifubus.co.jp/rosen/timetable.html), which lists route PDFs including the city loop and Seiryu Liner.
- Nohi separates [ordinary routes](https://api.gtfs-data.jp/v2/organizations/nouhibus/feeds/nouhibus), [tourist routes](https://api.gtfs-data.jp/v2/organizations/nouhibus/feeds/nouhibus_kanko) and the [Takayama loop](https://api.gtfs-data.jp/v2/organizations/nouhibus/feeds/takayama_shuyu). Check the [December 1 revision](https://www.nouhibus.co.jp/261020-2/): direct Takayama to Kanazawa coaches skip Shirakawa-go, unlike the restored reservation-only outbound trip to Shirakawa-go.
- [Ena City](https://www.city.ena.lg.jp/soshikiichiran/machizukurikikakubu/koutsuu/1/4548.html) links separate municipal bus and Akechi Railway GTFS. [Tohtetsu](https://api.gtfs-data.jp/v2/organizations/tohtetsu/feeds/tohtetsu_ena) specifies Ena depot only. [Ogaki](https://api.gtfs-data.jp/v2/organizations/ogakicity/feeds/meihankintetsubus) publishes Meihan Kintetsu Bus separately.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Gifu City](https://gifu-opendata.pref.gifu.lg.jp/dataset/3d24be7e-7355-4114-a2b0-86402ea7ee8a/resource/bc42293b-0cd9-4bdc-8761-a1e1aa129052/download/gifu_city_20260401.zip) | Direct | 196 | 119 | 196 | 0 | Imported |

### 22 Shizuoka

- [Fujikyu Mobility](https://bus.fujikyu.co.jp/rosen/gtfs/) has a [Gotemba, Susono and Oyama ZIP](https://gtfs-jp.buskita.com/fmo/gtfs.zip). Municipal downloads include [Mishima](https://opendata.pref.shizuoka.jp/dataset/8895.html), [Yaizu](https://opendata.pref.shizuoka.jp/dataset/8091.html), [Kikugawa](https://opendata.pref.shizuoka.jp/dataset/fuji-942.html) and [Fukuroi](https://www.city.fukuroi.shizuoka.jp/soshiki/2/2/bus/1553644434284.html).
- [Izuhakone Bus](https://ckan.odpt.org/dataset/izuhakone_bus_izhb) and [Akiha Bus](https://ckan.odpt.org/dataset/akiha_bus_service_all_lines) have dated ODPT GTFS requiring a developer key. Select by service day: December 26 and January 1 editions respectively were already listed.
- [Shizutetsu Justline PDFs](https://www.justline.co.jp/timetable-2/) generally omit minor stops. Request full stop times rather than interpolating from those or its [live arrival display](https://www.justline.co.jp/busnavi/buslocation/). [Entetsu e-wing](https://ewing-bus.jp/timetable/) lists Centrair airport coaches, including journeys requiring transfers.
- [Fujikyu Marine Resort's ODPT ferry files](https://ckan.odpt.org/dataset/f_ferry_gtfs-fujikyumarineresort) end in March 2022. Request a refresh. [Suruga Bay Ferry](https://www.223-ferry.or.jp/) separately publishes Shimizu to Toi sailing times and cancellations for conversion.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Fujikyu Gotemba](https://gtfs-jp.buskita.com/fmo/gtfs.zip) | Direct | 170 | 136 | 0 | 0 | Imported |
| [Yaizu](https://opendata.pref.shizuoka.jp/dataset/8091/resource/105423/Yaizushi-GTFS-JP.zip) | Direct | 50 | 40 | 50 | 0 | Imported |
| [Mishima](https://opendata.pref.shizuoka.jp/dataset/8895/resource/107451/%E4%B8%89%E5%B3%B6%E5%B8%82GTFS20260921.zip) | Direct | 69 | 65 | 69 | 69 | Imported |
| [Kikugawa](https://opendata.pref.shizuoka.jp/dataset/fuji-942/resource/105743/gtfs_%E8%8F%8A%E5%B7%9D%E5%B8%82%E3%82%B3%E3%83%9F%E3%83%A5%E3%83%8B%E3%83%86%E3%82%A3%E3%83%90%E3%82%B92026_4_1.zip) | Direct | 53 | 0 | 53 | 0 | Imported |
| [Fukuroi](https://www.city.fukuroi.shizuoka.jp/material/files/group/8/20260313_GTFSJP3.zip) | Direct | 25 | 0 | 25 | 0 | Imported |

### 23 Aichi

Toyotetsu Bus had 148 active route IDs. The combined railway and tram download had service, but the separate Atsumi file ended September 5, 2026. The [Nagoya municipal attachment](https://data.bodik.jp/dataset/c5794008-8053-42ab-99b9-ee7f6fdf9a9e/resource/125a1d12-7df6-489c-abde-911856e05d1b/download/20260328_bus-gtfs-jp.zip) returned HTTP 403. SRT is not a replacement for the city network.

- [Nagoya City Bus](https://data.bodik.jp/dataset/231002_7109030000_bus-gtfs-jp) offers a March 28, 2026 GTFS-JP ZIP on BODIK. [Nagoya SRT](https://ckan.odpt.org/ja/dataset/nagoya_housing_city_planning_bureau_nagoya_srt_all_lines) has its own public ODPT ZIP including New Year service exceptions. [Subway station schedules](https://www.kotsu.city.nagoya.jp/rp/subway/timetable.html) require separate acquisition.
- [Toyotetsu Bus, Toyohashi Railroad and Toyohashi City](https://bus-viewer.jp/toyotetsu/view/opendataToyotetsu.html) publish three static downloads. The [city tram record](https://opendata-east-mikawa.jp/node/3018) points there; the [Atsumi railway](https://opendata-east-mikawa.jp/node/2645) has a distinct ZIP. Check `feed_info.txt` for dates.
- Additional municipal GTFS ZIPs include [Ichinomiya](https://www.city.ichinomiya.aichi.jp/machidukuri/chiikikoutsuu/1044086/1010058/1023705/1029389.html), [Komaki](https://www.city.komaki.aichi.jp/admin/soshiki/toshiseisakubu/toshiseibi/2/opendata/17331.html) and [Gamagori](https://opendata-east-mikawa.jp/node/3096). [Meitetsu Bus location lookup](https://www.meitetsu-bus.co.jp/rosen/location) and [airport routes](https://www.meitetsu-bus.co.jp/airport/index) are passenger information, not documented GTFS endpoints.
- [Meitetsu Kaijo Kankosen](https://api.gtfs-data.jp/v2/organizations/meikaijo/feeds/ship) publishes high-speed boat GTFS. Its [timetable](https://www.meikaijo.co.jp/timetable) distinguishes Himakajima's west and east passenger piers from the north car ferry pier. Do not collapse them into one stop.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Toyohashi Railroad](https://loc.bus-vision.jp/gtfs_v2/toyohashitetsudo/gtfsFeed) | Direct | 408 | 317 | 408 | 408 | Imported |
| [Toyohashi City](https://loc.bus-vision.jp/gtfs_v2/toyohashishi/gtfsFeed) | Direct | 52 | 0 | 52 | 52 | Imported |
| [Nagoya SRT](https://api-public.odpt.org/api/v4/files/odpt/NagoyaHousingCityPlanningBureau/NagoyaSRT_AllLines.zip?date=20261203) | Edition | 0 | 20 | 20 | 0 | Checked |
| [Toyotetsu Bus](https://loc.bus-vision.jp/gtfs/toyotetsu/gtfsFeed) | Direct | 918 | 822 | 922 | 0 | Imported |
| [Toyohashi RR (regional file)](https://opendata-east-mikawa.jp/node/2645/download) | Direct | 0 | 0 | 0 | 0 | Checked |
| [Gamagori](https://opendata-east-mikawa.jp/node/3096/download) | Repacked | 61 | 0 | 0 | 61 | Imported |
| [Shinshiro](https://opendata-east-mikawa.jp/node/3024/download) | Direct | 48 | 0 | 49 | 0 | Errors |
| [Tahara](https://opendata-east-mikawa.jp/node/3025/download) | Direct | 59 | 52 | 51 | 0 | Imported |
| [Toyokawa](https://opendata-east-mikawa.jp/node/1784/download) | Direct | 110 | 83 | 99 | 110 | Imported |

## Kinki

### 24 Mie

Eight depot records already point to Sanco Bus-Vision in the national repository. Toba municipal ferry trips are separate from the city bus schedule.

- [Mie Kotsu (Sanco) Bus-Vision](https://bus-vision.jp/sanco/view/opendataSanco.html) publishes ten direct static feeds: Kuwana, Yokkaichi, Chusei, Iga, Matsusaka, Ise, Shima, Nanki, plus Ise Okage Bus and Komono Kamoshika. Each has separate trip updates, vehicle positions and alerts, refreshed every 15 seconds. Match RT by depot or municipality, not company alone.
- [Kisosaki Town](https://www.town.kisosaki.lg.jp/0000001461.html) links a municipal bus GTFS ZIP dated 20251001 and a vehicle-position protobuf. Check the ZIP calendar before attaching live positions.
- Toba publishes separate GTFS for [Kamome Bus](https://api.gtfs-data.jp/v2/organizations/tobacity/feeds/communitybus) and [municipal ferries](https://api.gtfs-data.jp/v2/organizations/tobacity/feeds/teikisen). Check rail connections against the [city's winter sailing timetable](https://www.city.toba.mie.jp/soshiki/t_kanri/gyomu/doro_kotsu/kokyo_kotsu/3151.html), in force October 16 through February.
- [Kintetsu's limited express PDF](https://www.kintetsu.co.jp/railway/Dia/pdf/B_osakanamba_kyoto_kashikojima.pdf) covers Osaka Namba and Kyoto to Ise-Shima. Convert train numbers and day restrictions, including [Shimakaze](https://www.kintetsu.co.jp/senden/shimakaze/); this is not a local train feed.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Sanco Ise](https://api.gtfs-data.jp/v2/organizations/mie-kotsu/feeds/sancoise/files/feed.zip) | Selected | 274 | 250 | 274 | 0 | Checked |
| [Sanco Yokkaichi](https://api.gtfs-data.jp/v2/organizations/mie-kotsu/feeds/sancoyokkaichi/files/feed.zip) | Selected | 580 | 389 | 580 | 0 | Checked |
| [Toba Kamome Bus](https://api.gtfs-data.jp/v2/organizations/tobacity/feeds/communitybus/files/feed.zip) | Selected | 79 | 72 | 79 | 0 | Checked |
| [Toba ferries](https://api.gtfs-data.jp/v2/organizations/tobacity/feeds/teikisen/files/feed.zip) | Selected | 66 | 66 | 66 | 66 | Checked |

### 25 Shiga

The Kusatsu and Koka BODIK downloads returned HTTP 403 here. Their repository counterparts parsed. None of the Mame, Kurutto or Akakon samples had Sunday trips.

- [Kusatsu's BODIK dataset](https://data.bodik.jp/ja/dataset/252069_00134) has two direct static GTFS ZIPs, Mame Bus and the Kusatsu, Ritto and Moriyama Kurutto Bus. Both resource records were updated December 8, 2026. Compare with repository copies before adding either.
- Other community bus ZIPs include [Takashima](https://api.gtfs-data.jp/v2/organizations/takashimacity/feeds/takasimasicommunitybus) on the west shore and [Omihachiman Akakon Bus](https://api.gtfs-data.jp/v2/organizations/omihachimancity/feeds/akakonbus) on the east. Neither represents the wider private bus network.
- [Ohmi Railway](https://www.ohmitetudo.co.jp/railway/ride/timetable/) provides all-line weekday and weekend/holiday PDFs for conversion. [Ohmi Bus and Kokoku Bus](https://www.ohmitetudo.co.jp/bus/timetable/) offer timetable and approaching-bus searches through NAVITIME, not a bulk GTFS-RT download on this page.
- [Biwako Kisen](https://www.biwakokisen.co.jp/cruise/chikubu/price_time/) publishes HTML sailing tables for Chikubushima from Nagahama and Imazu, including cross-lake itineraries. Encode winter, normal and peak calendars separately.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Kusatsu Mame](https://api.gtfs-data.jp/v2/organizations/kusatsucity/feeds/kusatsusimamebus/files/feed.zip) | Selected | 55 | 0 | 55 | 0 | Checked |
| [Kurutto](https://api.gtfs-data.jp/v2/organizations/moriyamacity/feeds/kuruttobus/files/feed.zip) | Selected | 20 | 0 | 20 | 0 | Checked |
| [Koka](https://api.gtfs-data.jp/v2/organizations/kokacity/feeds/sinaicommunitybus/files/feed.zip) | Selected | 213 | 97 | 227 | 0 | Checked |
| [Omihachiman](https://api.gtfs-data.jp/v2/organizations/omihachimancity/feeds/akakonbus/files/feed.zip) | Selected | 133 | 0 | 133 | 133 | Checked |

### 26 Kyoto

The Ujitawara calendar ended March 31, 2024. For city trips the main acquisition target is municipal transit, not another copy of that ZIP.

- The city's ODPT [municipal bus](https://ckan.odpt.org/ja/dataset/kyoto_municipal_transportation_kyoto_city_bus_gtfs) and [subway](https://ckan.odpt.org/ja/dataset/kyoto_municipal_transportation_kyoto_city_subway_gtfs) GTFS ZIPs require a [developer token](https://developer.odpt.org/). Both listed schedules run through March 31, 2027, but subway publication is explicitly limited to Challenge 2026. Schedule validity does not guarantee continued access.
- Private Kyoto Bus is separate. Pair ODPT's [parent/child stop GTFS](https://ckan.odpt.org/ja/dataset/kyoto_bus_all_lines) with [matching RT](https://ckan.odpt.org/ja/dataset/odpt_kyoto_bus_all_lines) for positions, trip updates and alerts. The [operator catalog](https://ckan.odpt.org/ja/organization/kyoto_bus) also offers a signpost-only pair. Choose one pair, not both.
- [Jorudan's registered data hub](https://www.ptd-hs.jp/#sectionrevision) lists static community bus data for Nantan through February 28 and Kyotamba through May 31, 2027. [Ujitawara](https://www.town.ujitawara.kyoto.jp/soshiki/machimiraisozo/oshirase/2857.html) directly links a GTFS ZIP for the western and school routes; check freshness because the page dates to 2023.
- For northern rail, [Kyoto Tango Railway](https://trains.willer.co.jp/timetable/) publishes directional PDFs for the Miyafuku, Miyamai and Miyatoyo lines effective March 14, 2026. Convert those separately from city transit.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Ujitawara](https://www.town.ujitawara.kyoto.jp/material/files/group/11/heartbusGTFS-JP.zip) | Repacked | 0 | 0 | 0 | 0 | Checked |

### 27 Osaka

The Daito ZIP required character conversion before it could be read. It supplied Thursday and Sunday trips, not Osaka City Bus coverage.

- [Osaka Metro subway timetables](https://kensaku.osakametro.co.jp/timetable/ja/sp) and [Osaka City Bus](https://bus.osakametro.co.jp/jikokuhyou_select.php) provide rider lookups; [e METRO](https://www.osakametro.co.jp/page/emetro_chikatetsu_bus.php) shows train and bus positions. Request bulk schedules and RT from the operators. These interfaces do not document feed downloads.
- [Daito City](https://www.city.daito.lg.jp/site/kokyokotsu/68741.html) publishes a [FY2026 community bus GTFS-JP ZIP](https://www.city.daito.lg.jp/uploaded/attachment/41955.zip). Track the annual release separately from Osaka City Bus.
- Shinki Kanko publishes separate [LIMON Golden Route](https://api.gtfs-data.jp/v2/organizations/shinkikanko/feeds/limonbus) and [Kani Bus](https://api.gtfs-data.jp/v2/organizations/shinkikanko/feeds/kanibus) GTFS. The latter sells [one-way trips to Yuhigaura and Shotenkyo](https://www.limonbus.com/contents/plan1/2021kanikosoku/). For Kansai Airport, [KATE's Osaka Station timetable](https://www.kate.co.jp/timetable/detail/UM) is an HTML conversion source with operator and terminal columns.
- Registered ODPT ferry GTFS includes [Meimon Taiyo](https://ckan.odpt.org/dataset/meimon_taiyo_ferry_all_lines) in monthly releases and [Hankyu Ferry](https://ckan.odpt.org/ja/dataset/hankyu_ferry_schedul_hankyu) from Izumiotsu to Shinmoji. Select by service date, not newest file: both list February 2027 in advance.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Daito](https://www.city.daito.lg.jp/uploaded/attachment/41955.zip) | Repacked | 84 | 69 | 112 | 0 | Imported |

### 28 Hyogo

- [Jorudan's hub](https://www.ptd-hs.jp/#sectionrevision) lists Kobe City Transportation Bureau static data expiring June 7, 2027. Registration and approval unlock downloads and an API key. Check route coverage against the [municipal bus search](https://kotsu.city.kobe.lg.jp/search-ktb/timetable/); the [live bus locator](https://kotsucitykobe.bus-service.jp/ja/) is a rider interface.
- The [prefecture](https://web.pref.hyogo.lg.jp/ks05/gtfs-jp.html) directs users to the GTFS repository. Kobe's [Shiokaze feed](https://api.gtfs-data.jp/v2/organizations/kobecity/feeds/kobe-shiokaze) is for [Shioya in Tarumi Ward](https://www.city.kobe.lg.jp/a80014/shise/kekaku/jutakutoshikyoku/sogokotsu/shioya.html), not the whole city. [Akashi Tako Bus and Mini](https://api.gtfs-data.jp/v2/organizations/akashicity/feeds/tacobustacobusmini) already list a January 1, 2027 revision alongside the current ZIP.
- [Toyooka](https://www.city.toyooka.lg.jp/kurashi/dorokotsu/buskotsu/index.html) separates the [Kobus downtown loop](https://api.gtfs-data.jp/v2/organizations/toyookacity/feeds/kobus) and [Inacar municipal buses](https://api.gtfs-data.jp/v2/organizations/toyookacity/feeds/inacar) into two static feeds. Check the city's holiday exceptions for both.
- [Kobe subway](https://kotsu.city.kobe.lg.jp/subway/timetable/) offers station timetables for Seishin-Yamate, Hokushin and Kaigan; verify rail coverage separately. [Hankyu Ferry's ODPT GTFS](https://ckan.odpt.org/ja/dataset/hankyu_ferry_schedul_hankyu) includes Rokko Island to Shinmoji in the same dataset as Osaka.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Akashi Tako](https://api.gtfs-data.jp/v2/organizations/akashicity/feeds/tacobustacobusmini/files/feed.zip) | Selected | 229 | 217 | 229 | 229 | Checked |
| [Kobe Shiokaze](https://api.gtfs-data.jp/v2/organizations/kobecity/feeds/kobe-shiokaze/files/feed.zip) | Selected | 109 | 16 | 109 | 109 | Checked |

### 29 Nara

Ikoma's March 2026 revision worked. The latest displayed Jorudan revision for Kashiba starts January 5, 2027, so its 2032 end date says nothing about December service.

- BODIK has direct GTFS ZIPs for [Kashihara community bus](https://data.bodik.jp/dataset/292052_timetable_community_bus) with fares from October 1, 2026, and [Ikoma Takemaru](https://data.bodik.jp/dataset/292095_1714108666/resource/bb299b6f-5560-417d-b183-6d11c0a55726) from March 14, 2026. Select Ikoma's dated revision rather than its first, older resource.
- [Jorudan's hub](https://www.ptd-hs.jp/#sectionrevision) lists Kashiba community bus static data, with login required. Its displayed 2032 expiry warrants checking the actual service calendar. Do not count the undated Nara City listing as confirmed coverage.
- [Nara Kotsu's Bus Navi](https://navi.narakotsu.co.jp/) has fare, timetable and live location lookups. For the [Yagi to Shingu express](https://www.narakotsu.co.jp/temporary/yagi-shingu/), the [Gojo and Totsukawa corridor PDF](https://navi.narakotsu.co.jp/lang/ja/community/gojo_totsukawa.pdf) shows which journeys overlap the weekday medical shuttle. Convert separately so the shuttle's holiday exclusions do not suppress express trips.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Ikoma](https://data.bodik.jp/ja/dataset/f305e5a9-a0ee-4d71-8313-2cf7e25bc483/resource/bb299b6f-5560-417d-b183-6d11c0a55726/download/ikoma20260314.zip) | Direct | 67 | 0 | 75 | 0 | Imported |

### 30 Wakayama

The sampled Kushimoto community ZIP ended July 25, 2026. Prefer the active operator schedules and check the sightseeing loop separately.

- [Bus-Vision](https://loc.bus-vision.jp/wakayama/view/opendataWaka.html) publishes separate open static feeds for Wakayama Bus and Wakayama Bus Naga, each with trip updates, positions and alerts every 15 seconds. Use the published URLs: only Naga uses the `gtfs_v2` path.
- The [prefectural index](https://www.pref.wakayama.lg.jp/prefg/062500/kotsu/d00217817.html) points to repository ZIPs for Meiko, Ryujin, Kumano Gobo Nankai (Kumano and Gobo separately), Nankai Rinkan (Koyasan and Hashimoto separately) and the Kushimoto sightseeing loop.
- Separate static community bus downloads include [Hashimoto](https://www.city.hashimoto.lg.jp/kurashi_tetsuduki/koukyoukoutsuu/15879.html), [Kainan](https://data.bodik.jp/dataset/302023_community_bus_gtfs), [Nachikatsuura](https://www.town.nachikatsuura.wakayama.jp/info/619) and [Kushimoto](https://www.town.kushimoto.wakayama.jp/gyosei/opendata/). Check the latter's `202107v6` ZIP calendar and keep it distinct from the sightseeing loop.
- [Wakayama Electric Railway](https://wakayama-dentetsu.co.jp/timetable-all/) publishes Kishigawa Line weekday and weekend/holiday tables plus an all-line PDF. These require conversion or an operator export.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Wakayama Bus](https://loc.bus-vision.jp/gtfs/wakayama/gtfsFeed) | Direct | 799 | 636 | 816 | 0 | Imported |
| [Wakayama Bus Naga](https://loc.bus-vision.jp/gtfs_v2/wakayamabusnaga/gtfsFeed) | Direct | 169 | 98 | 169 | 169 | Imported |
| [Hashimoto](https://www.city.hashimoto.lg.jp/material/files/group/72/hashimoto_gtfsjp.zip) | Direct | 36 | 0 | 36 | 36 | Imported |
| [Kushimoto community](https://www.town.kushimoto.wakayama.jp/gyosei/opendata/files/gtfs_304280_CommunityBus_202107v6.zip) | Direct | 0 | 0 | 0 | 0 | Checked |

## Chugoku and Shikoku

### 31 Tottori

Eight of the nine additional town files worked on Thursday. The ninth, Yonago, starts January 4, 2027. Importing only the most recent file can erase December service.

- [Tottori Open Data](https://odp-pref-tottori.tori-info.co.jp/bus.html) lists 13 bus GTFS-JP ZIPs. Beyond Nihon Kotsu, Hinomaru, Iwami and Kofu, check Tottori City (`3`), Wakasa (`5`), Yazu (`6`), Misasa (`7`), Kotoura (`8`), Yonago (`9`), Nanbu (`11`), Nichinan (`12`) and Hino (`13`). Verify calendars: the table says January 2025. Sakaiminato's Hama Loop ended in March 2025.
- The same page lists vehicle positions for Nihon Kotsu and Hinomaru (`.json`) and Tottori City (`.bin`), not all municipal services. Poll at most once per 30 seconds. Check airport coverage against [Tottori Airport's station and Kurayoshi shuttle PDFs](https://www.ttj-ap-bld.co.jp/access/bus).
- Rail conversion sources: [Wakasa Railway](https://wakatetsu.co.jp/info) publishes directional timetable graphics and [Chizu Express](https://www.chizukyu.co.jp/chizukyu/syaryou_eki/) a Chizu Line PDF, both revised March 14, 2026. [Oki Kisen](https://www.oki-kisen.co.jp/timetable/) lists Sakaiminato ferry departures and connecting buses.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Tottori City](https://odp-pref-tottori.tori-info.co.jp/bus_data/3.zip) | Direct | 132 | 75 | 132 | 0 | Imported |
| [Wakasa](https://odp-pref-tottori.tori-info.co.jp/bus_data/5.zip) | Direct | 24 | 19 | 24 | 0 | Imported |
| [Yazu](https://odp-pref-tottori.tori-info.co.jp/bus_data/6.zip) | Direct | 58 | 20 | 58 | 58 | Imported |
| [Misasa](https://odp-pref-tottori.tori-info.co.jp/bus_data/7.zip) | Direct | 11 | 6 | 11 | 0 | Imported |
| [Kotoura](https://odp-pref-tottori.tori-info.co.jp/bus_data/8.zip) | Direct | 48 | 41 | 48 | 48 | Imported |
| [Yonago](https://odp-pref-tottori.tori-info.co.jp/bus_data/9.zip) | Direct | 0 | 0 | 74 | 74 | Checked |
| [Nanbu](https://odp-pref-tottori.tori-info.co.jp/bus_data/11.zip) | Direct | 19 | 8 | 19 | 0 | Imported |
| [Nichinan](https://odp-pref-tottori.tori-info.co.jp/bus_data/12.zip) | Direct | 30 | 30 | 30 | 30 | Imported |
| [Hino](https://odp-pref-tottori.tori-info.co.jp/bus_data/13.zip) | Direct | 29 | 0 | 29 | 0 | Imported |

### 32 Shimane

The base file included both operators and 71 active route IDs. The special file covers December 30 through January 3 only, outside all four sampled dates. Do not infer that it is empty.

- [Matsue City Bus](https://matsue-bus.jp/opendata) publishes combined municipal and Ichibata Bus GTFS-JP ZIPs. Reconcile the November base with the December 30 to January 3 special edition. [ODPT](https://ckan.odpt.org/dataset/odpt_matsue_city_traffic_office_all_lines) provides registered live access and explains the mixed IDs: trip prefixes `0001` municipal, `0002` Ichibata headquarters, `0003` Ichibata Izumo.
- [Matsue community buses](http://www.docodemo-bus.net/opendata/opendata.html) have nine separate district ZIPs, including Mihonoseki, Tamayu and Higashiizumo, marked valid through April 30, 2027. [Ichibata Electric Railway](https://railway.ichibata.co.jp/operate/timetable/list/) supplies station PDFs, distinct from Ichibata Bus.
- Convert [Oki Kisen's mainland ferry and connection tables](https://www.oki-kisen.co.jp/timetable/) separately from [Oki Kanko's inter-island PDFs](https://www.okikankou.com/inter-island-ferry/). Rainbow Jet and its connecting bus are suspended December 1, 2026 through February 28, 2027; this is not a blanket ferry suspension.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Matsue base](https://matsuekk.rgr.jp/wp-content/uploads/2026/10/GTFS1101-2.zip) | Direct | 606 | 452 | 606 | 0 | Imported |
| [Matsue New Year](https://matsue-bus.jp/wp-content/uploads/2026/12/GTFS20261230.zip) | Direct | 0 | 0 | 0 | 0 | Checked |

### 33 Okayama

The direct Shimoden ZIP was retrievable without a token; the separate resource below uses registration. Chutetsu logged missing service references. The Korakuen plan used Okaden and the Kurashiki museum plan used Ryobi, not necessarily the feed containing the requested stop ID.

- [Bus-Vision](https://loc.bus-vision.jp/ryobi/view/opendata.html) offers direct static, trip update and vehicle position downloads for Ryobi, Okaden, Chutetsu and Hakko buses. Chutetsu and Hakko also have alerts. The separate [Okayama tram ZIP](https://okdweb.jcld.jp/gtfs/gtfs.zip) and tram RT are explicitly test releases.
- ODPT lists [Uno Bus schedules](https://ckan.odpt.org/dataset/uno_bus_all_lines) and [RT](https://ckan.odpt.org/en/dataset/odpt_uno_bus_all_lines), plus [Shimoden local buses](https://ckan.odpt.org/organization/shimoden?license_id=odpt-ptodbl). [Shimoden's separate December 21 resource](https://ckan.odpt.org/dataset/shimoden_shimoden_bus_gtfs_realtime/resource/3290661d-a550-43ab-9163-1f120470b4e0) uses a developer token.
- [Maniwa's Maniwa-kun ZIPs](https://www.okayama-opendata.jp/datasets/2772) only list revisions through April 2024. Check actual validity and compare airport trips with [Chutetsu's Okayama and Kurashiki tables](https://www.chutetsu-bus.co.jp/rosen/rimujin.htm). [Shikoku Kisen](https://shikokukisen.com/routes/) separates Uno sailings by Naoshima landing.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Shimoden](https://api-public.odpt.org/api/v4/files/odpt/Shimoden/Shimoden_GTFS_Static.zip?date=20261221) | Direct | 249 | 181 | 249 | 249 | Imported |
| [Uno](https://api-public.odpt.org/api/v4/files/odpt/UnoBus/AllLines.zip?date=20261130) | Direct | 280 | 264 | 280 | 280 | Imported |
| [Ryobi](https://loc.bus-vision.jp/gtfs/ryobi/gtfsFeed) | Direct | 628 | 426 | 654 | 0 | Imported |
| [Okaden Bus](https://loc.bus-vision.jp/gtfs/okaden/gtfsFeed) | Direct | 894 | 669 | 0 | 0 | Imported |
| [Chutetsu](https://loc.bus-vision.jp/gtfs_v2/chutetsu/gtfsFeed) | Direct | 126 | 76 | 214 | 214 | Errors |
| [Hakko](https://loc.bus-vision.jp/gtfs_v2/hakkou/gtfsFeed) | Direct | 78 | 78 | 78 | 78 | Imported |
| [Okayama tram](https://okdweb.jcld.jp/gtfs/gtfs.zip) | Direct | 432 | 424 | 432 | 432 | Imported |

### 34 Hiroshima

The two Hiroden files matched on the Thursday schedule comparison. The Geiyo files did not: the fixed file had 157 active route IDs versus 56 in Mobusta. Compare actual stop patterns and RT identifiers before choosing. Hatsukaichi and Etajima are separate candidates.

- The [Hiroshima Bus Association](https://www.bus-kyo.or.jp/gtfs-open-data) also lists [Hiroden](https://ajt-mobusta-gtfs.mcapps.jp/static/8/current_data.zip), [Hatsukaichi municipal buses](https://ajt-mobusta-gtfs.mcapps.jp/static/19/current_data.zip) and [Etajima Bus](https://gtfs-st.busit.jp/api/etajimabus). For Mobusta, `current_data.zip` is today's version, `latest.zip` an upcoming revision. Hiroden and Hatsukaichi have trips, positions and alerts; Etajima lists trip updates only.
- [Geiyo Bus](https://www.geiyo.co.jp/gtfs.html) separately maintains a [fixed ZIP](https://www.geiyo.co.jp/upload/files/gtfs/GTFS-JPgeiyobus.zip) covering Shiraichi and Saijo airport service. Compare with the association's bus location system export before merging or pairing with RT.
- Check rail separately against [Hiroden's tram stop search](https://www.hiroden.co.jp/cgi-bin/rlist.cgi) and [Astram Line's weekday and holiday PDFs](https://www.astramline.co.jp/station/timetable.html). For Miyajimaguchi to Miyajima, convert [JR West Miyajima Ferry](https://jr-miyajimaferry.co.jp/timetable/) and [Miyajima Matsudai Kisen](https://miyajima-matsudai.co.jp/schedule.html) separately, including peak and New Year schedules.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Hiroden (Transitous)](https://api.transitous.org/gtfs/jp_hiroden.gtfs.zip) | Selected | 4,008 | 2,756 | 4,068 | 4,068 | Checked |
| [Geiyo (Mobusta)](https://ajt-mobusta-gtfs.mcapps.jp/static/11/current_data.zip) | Selected | 628 | 415 | 628 | 630 | Imported |
| [Hiroden (Mobusta)](https://ajt-mobusta-gtfs.mcapps.jp/static/8/current_data.zip) | Direct | 4,008 | 2,756 | 4,068 | 4,068 | Imported |
| [Hatsukaichi](https://ajt-mobusta-gtfs.mcapps.jp/static/19/current_data.zip) | Direct | 76 | 64 | 76 | 76 | Imported |
| [Etajima](https://gtfs-st.busit.jp/api/etajimabus) | Direct | 209 | 124 | 209 | 209 | Imported |
| [Geiyo (operator)](https://www.geiyo.co.jp/upload/files/gtfs/GTFS-JPgeiyobus.zip) | Direct | 664 | 449 | 664 | 664 | Imported |

### 35 Yamaguchi

Iwakuni yielded a 21-minute ride to Kintai Bridge. The January sample had more service than December, so check school and holiday calendars.

- Prefectural CKAN has open GTFS ZIPs for [Iwakuni](https://yamaguchi-opendata.jp/ckan/dataset/352080-gtfsjp) local and Yu district buses and [Hikari](https://yamaguchi-opendata.jp/ckan/dataset/352101_kotsu001) regional, Gururin and municipal buses. [Mine's similarly titled record](https://yamaguchi-opendata.jp/ckan/dataset/352136_gtfs-jp) explicitly says it does not publish GTFS-JP.
- [Funaki Tetsudou](https://ckan.odpt.org/dataset/sentetsu_bus_all_lines) is a bus feed for Ube, Sanyo-Onoda and Mine, with registered ODPT [vehicle positions and trip updates](https://ckan.odpt.org/dataset/odpt_sentetsu_bus_all_lines). Ube City Transportation Bureau's [Shin-Yamaguchi airport bus](https://www.yamaguchiube-airport.jp/mapaccess/bus/bus_shin_yamaguchi/) has separate flight-linked tables.
- [Boyo Ferry](https://www.boyoferry.co.jp/c_timetable.html) publishes HTML schedules for Yanai to Mitsuhama in Ehime. Preserve selected calls at Ihota on Suo-Oshima and Sunday/Monday exclusions on overnight departures.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Iwakuni](https://yamaguchi-opendata.jp/ckan/dataset/2dbaeb43-5134-4880-90a3-62870504f1d3/resource/bac76226-a946-466f-a94c-d61dcb6ab0dc/download/352080_gtfs-jp.zip.zip) | Direct | 161 | 39 | 185 | 0 | Imported |
| [Hikari](https://yamaguchi-opendata.jp/ckan/dataset/db885818-b1bd-4848-986f-45119e8acb31/resource/69f536aa-4a3f-452d-baed-18e43cddda39/download/hikari_gtf_20261126.zip) | Direct | 55 | 41 | 55 | 0 | Imported |

### 36 Tokushima

The Shikoku Kotsu ZIP had three active route IDs. Do not infer prefecture-wide Iya Valley coverage from this one file.

- The prefecture's [Tokushima Bus](https://opendata.pref.tokushima.lg.jp/dataset/2646.html), [Tokushima Bus Nanbu](https://opendata.pref.tokushima.lg.jp/dataset/2648.html), [municipal bus](https://opendata.pref.tokushima.lg.jp/dataset/2649.html) and [Asa Coast Railway DMV](https://opendata.pref.tokushima.lg.jp/dataset/2652.html) records flag migration to the GTFS Data Repository. Resolve the linked ZIPs as potential duplicates, retaining the dual-mode road and rail service.
- [Shikoku Kotsu's release index](https://yonkoh.co.jp/archives/info-cat/gtfsjp) points to a [direct GTFS-JP ZIP](https://yonkoh.co.jp/gtfs/gtfs.zip). Check against the [October 2026 Iya changes](https://yonkoh.co.jp/archives/info/local20261001-1): the shuttle was discontinued and the Iya Gorge route introduced.
- [Tokushima Bus](https://www.tokubus.co.jp/airportbus/) publishes flight-linked airport limousine tables; check the effective period before conversion. [Nankai Ferry](https://nankai-ferry.co.jp/timetable/) provides separate directional sailing tables for Tokushima and Wakayama ports.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Shikoku Kotsu](https://yonkoh.co.jp/gtfs/gtfs.zip) | Direct | 30 | 30 | 30 | 30 | Imported |

### 37 Kagawa

The downloaded Kotoden railway file declared December 12, 2025 through February 28, 2027 despite the older web label. Naoshima's prefectural copy ended March 31, 2026; the repository ZIP worked. Okawa's declared period and calendar disagree, so do not use its maximum date alone.

- [Kotoden](https://www.kotoden.co.jp/publichtm/gtfs/index.html) offers separate open ZIPs for [electric rail](https://www.kotoden.co.jp/publichtm/gtfs/gtfsdata/gtfs_kd.zip) and [buses](https://www.kotoden.co.jp/publichtm/gtfs/gtfsdata/latest/gtfs_kb.zip). Verify each calendar independently: the page labels the rail revision December 2023 and the bus revision October 2026.
- [Kagawa's GTFS catalog](https://opendata.pref.kagawa.lg.jp/dataset/search/?s%5Btag%5D=GTFS) links Okawa, Naoshima town, Sanuki, Mitoyo and two Kotosan Sakaide bus downloads. Prefer checking [ODPT's October 2026 Shodoshima Olive Bus ZIP](https://ckan.odpt.org/ja/dataset/shodoshima_olive_bus_alllines/resource/91107d89-2c40-47f2-8286-fe2001ab621d) over relying on the [2022 prefectural record](https://opendata.pref.kagawa.lg.jp/dataset/543.html).
- [Shikoku Kisen](https://shikokukisen.com/routes/) publishes route timetables for Takamatsu and Uno to Naoshima and onward island connections. Match Miyanoura ferry arrivals to [Naoshima town bus GTFS](https://opendata.pref.kagawa.lg.jp/dataset/865.html), not a generic island stop.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Kotoden rail](https://www.kotoden.co.jp/publichtm/gtfs/gtfsdata/gtfs_kd.zip) | Direct | 345 | 282 | 345 | 0 | Imported |
| [Kotoden Bus](https://www.kotoden.co.jp/publichtm/gtfs/gtfsdata/latest/gtfs_kb.zip) | Direct | 511 | 435 | 511 | 0 | Imported |
| [Okawa](https://opendata.pref.kagawa.lg.jp/dataset/872/resource/15285/gtfs.zip) | Repacked | 0 | 0 | 0 | 0 | Checked |
| [Naoshima (prefecture)](https://opendata.pref.kagawa.lg.jp/dataset/865/resource/15133/naoshima_GTFS.zip) | Direct | 0 | 0 | 0 | 0 | Checked |
| [Naoshima (repository)](https://api.gtfs-data.jp/v2/organizations/naoshimatown/feeds/naoshima/files/feed.zip) | Selected | 75 | 75 | 49 | 75 | Checked |
| [Sanuki](https://opendata.pref.kagawa.lg.jp/dataset/693/resource/16118/gtfs_2025v1.zip) | Direct | 71 | 8 | 71 | 71 | Imported |

### 38 Ehime

The national rail ZIP contained 18 direct Matsuyama to Uwajima trips on December 24. For Dogo Onsen there were 77 direct trips from the tram stop 松山市駅 (`10549`) and 66 from JR Matsuyama Ekimae (`10547`). The similarly named suburban rail stop 松山市 (`10502`) gave zero direct trips to Dogo. Keep the stops separate and check their walking transfer. The Iyotetsu bus ZIP was not downloaded.

- [Iyotetsu Bus on ODPT](https://ckan.odpt.org/organization/iyotetsu_bus) offers a [December 2026 GTFS ZIP](https://ckan.odpt.org/dataset/iyotetsu_bus_all_lines/resource/f75b9479-0b92-4652-a25a-d91c8925fb7e) and [RT positions, trip updates and alerts](https://ckan.odpt.org/dataset/odpt_iyotetsu_bus_all_lines). Both require a registered developer token.
- [Iyotetsu's timetable index](https://www.iyotetsu.co.jp/railbus/timetable/) has distinct Matsuyama tram, suburban railway and airport bus PDFs. In the southwest, [Uwajima Bus](https://www.uwajima-bus.co.jp/rosen) provides route-group PDFs and fare search, including Yawatahama and Mikame.
- Convert Setonaikai Kisen's Matsuyama to Kure and Hiroshima [high-speed](https://setonaikaikisen.co.jp/kouro/jet/) and [cruise ferry](https://setonaikaikisen.co.jp/kouro/cruise/) timetables separately. Apply the ferry's temporary weekday reductions through December 25 and inspection schedule from January 6 to March 12, 2027.

### 39 Kochi

Both ferry files worked despite translation errors. The Katashima to Okinoshima leg departed at 14:30, five and a half hours after the query. Show waits explicitly for infrequent crossings.

- [Kochi's operator matrix](https://www.pref.kochi.lg.jp/opendata/bosai_anzen_machizukuri/) distinguishes static and live coverage. [Tosaden](https://ckan.odpt.org/organization/tosaden_traffic) has separate public ODPT ZIPs for streetcars, regular buses and airport buses, RT for buses only. [Kochi Seinan](https://ckan.odpt.org/organization/kochi_seinan_traffic) splits local, express, loop and sightseeing services. [Tosa Kuroshio Railway](https://www.tosakuro.com/schedules-and-stations) offers line PDFs.
- [Mobility Navigation Kochi](https://www.kochi-mobility.net/publishing.html) directly links position, trip and alert protobufs for Kochi Tobu, Nankoku and Ino, but only alerts for Kochi Ekimae Kanko airport buses and Sakawa. Limit requests for hosted files to three per minute; match to repository schedules.
- ODPT publishes permanent current and next ferry ZIP links for the [prefectural ferry](https://ckan.odpt.org/dataset/kochi_pref_prefferry), [Susaki](https://ckan.odpt.org/dataset/susaki_city_cityferry) and [Sukumo's Okinoshima service](https://ckan.odpt.org/dataset/sukumo_city_sukumocityferry). Check Sukumo's summer extra sailings separately from its island bus.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Sukumo ferry](https://api-public.odpt.org/api/v4/files/odpt/SukumoCity/sukumocityferry.zip?date=20261201) | Direct | 2 | 2 | 2 | 2 | Errors |
| [Prefectural ferry](https://api-public.odpt.org/api/v4/files/odpt/KochiPref/prefferry.zip?date=20261201) | Direct | 38 | 36 | 38 | 0 | Errors |

## Kyushu and Okinawa

### 40 Fukuoka

The municipal ferry ZIP contained `calendar.csv` and `calendar_dates.csv` rather than the required `.txt` names. Renaming them in a temporary copy produced a working Meinohama to Nokonoshima route.

- [Kitakyushu Municipal Bus](https://www.ptd-hs.jp/#sectionrevision) has static GTFS listed through 2027-05-31; Jorudan's hub requires registration and login. [Nishitetsu](https://www.nishitetsu.jp/) publishes bus and rail searches, and [Fukuoka Subway](https://subway.city.fukuoka.lg.jp/schedule/index.php) has station timetables and a train locator. Seek bulk schedules separately for both networks.
- [Kurume](https://data.bodik.jp/dataset/402036_0001000_00004) publishes separate Jojima and Kitano Yorimichi Bus ZIPs. [Iizuka](https://data.bodik.jp/dataset/402052_27) also posts the joint Miyawaka route; select the latest revision, not every historical file.
- [Fukuoka Municipal Ferry](https://www.city.fukuoka.lg.jp/kowan/kyakusen/shisei/shieitosen_opendata.html) offers a direct schedule ZIP, not sailing status. [Munakata's Oshima](https://api.gtfs-data.jp/v2/organizations/munakatacity/feeds/MunakataCityOshimaFerry) and [Shingu](https://api.gtfs-data.jp/v2/organizations/shingutown/feeds/TownFerryShingu) ferries have separate GTFS. [Itoshima's Himeshima ZIP](https://data.bodik.jp/dataset/402303_tosen) advertises service only through 2025-10-31.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Fukuoka ferries](https://www.city.fukuoka.lg.jp/kowan/kyakusen/shisei/documents/data.zip) | Repacked | 94 | 94 | 92 | 94 | Imported |

### 41 Saga

The only selected repository record was Imari. The combined ZIP had 92 active route IDs and the Saga Airport journey worked. Compare each effective revision rather than stacking January service on December.

- [Saga Bus](http://opendata.sagabus.info/) publishes [one current ZIP](http://opendata.sagabus.info/saga-current.zip) covering Saga City Transport Bureau, Yutoku, Showa, Saga City and Ureshino. Only the first three have realtime coverage (`route.pb`, `vehicle.pb`, `alert.pb`). The [future manifest](https://www.sagabus.info/api/v1/publish_infos/future) lists a 2027-01-01 revision.
- [Saga Municipal Bus](http://www.bus.saga.saga.jp/rosenkuko.html) warns that airport buses can change or be cancelled with flights. Check these trips against its connection timetable. [Matsuura Railway](https://matutetu.com/pages/750/) posts directional timetables for conversion and flags a 2027-03-13 revision.
- [Karatsu City](https://www.city.karatsu.lg.jp/page/1013.html) lists seven island services with a combined PDF and individual timetables, including [Kawaguchi Kisen's Yobuko to Ogawashima](https://www.city.karatsu.lg.jp/page/1542.html). Convert those separately from [Kyushu Yusen's](https://www.kyu-you.co.jp/route/) seasonal ferry schedules serving Karatsu East and Iki.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Saga combined](http://opendata.sagabus.info/saga-current.zip) | Direct | 1,915 | 1,545 | 1,921 | 1,904 | Imported |

### 42 Nagasaki

The BODIK bus archive matched the repository download byte for byte. The nested Tainoura to Nagasaki ferry archive ended in March 2024 and did not add current sailings.

- [Nagasaki Prefectural Bus](https://www.keneibus.jp/local/OpenData) links open GTFS. Its [feed record](https://api.gtfs-data.jp/v2/organizations/keneibus/feeds/nagasaki-kenei-bus) includes airport limousine and holiday changes, with versions starting 2027-01-05 and 2027-01-09. Respect the second change rather than running both January files together.
- [Nagasaki Bus](https://www.nagasaki-bus.co.jp/localbus/diagram) is a distinct private network with stop timetables. [Nagasaki Electric Tramway](https://www.naga-den.com/pages/9/) posts timetable images and a live map. Request structured exports; the passenger screens are not GTFS-RT endpoints. [Jorudan](https://www.ptd-hs.jp/#sectionrevision) lists Hirado community transport behind login without a displayed expiry.
- [Kyushu Shosen](https://kyusho.co.jp/posts/6911) posts an all-routes timetable through March 2027 for conversion. Check [sailing status](https://kyusho.co.jp/status) separately for Nagasaki and Sasebo links to the Goto Islands. [Kyushu Yusen](https://www.kyu-you.co.jp/route/) has a different seasonal PDF and date search for Iki and Tsushima.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Prefectural bus (BODIK)](https://data.bodik.jp/ja/dataset/9ccf45a4-2601-41ae-9bc1-63098ce55dff/resource/97f91f64-2124-4bf1-b3e3-422de17fc080/download/feed_keneibus_nagasaki-kenei-bus_20261201_20261125111402.zip) | Direct | 1,608 | 1,042 | 0 | 0 | Imported |
| [Prefectural bus (repository)](https://api.gtfs-data.jp/v2/organizations/keneibus/feeds/nagasaki-kenei-bus/files/feed.zip) | Selected | 1,608 | 1,042 | 0 | 0 | Checked |
| [Tainoura ferry](https://data.bodik.jp/ja/dataset/80da3e1f-5e26-4b85-a9f1-61fa560b91b1/resource/5acda669-d9be-4610-9df0-0d82a098b579/download/tainoura-nagasaki_gtfs.zip) | Repacked | 0 | 0 | 0 | 0 | Checked |

### 43 Kumamoto

All four direct downloads were byte-identical to the corresponding repository ZIPs: [Sanko](https://api.gtfs-data.jp/v2/organizations/sankobus/feeds/sankobus/files/feed.zip), [Kumamoto Dentetsu Bus](https://api.gtfs-data.jp/v2/organizations/kumamotodentetsu/feeds/kumamotodentetsu-bus/files/feed.zip), [Kumamoto Bus](https://api.gtfs-data.jp/v2/organizations/kuma-bus/feeds/kuma-bus/files/feed.zip), [Kumamoto Toshi Bus](https://api.gtfs-data.jp/v2/organizations/kumamoto-toshibus/feeds/kumamoto-toshibus/files/feed.zip). Keep one static copy and attach the correct trip updates.

- [Bus Kita Kumasan](https://km.bus-vision.jp/kumamoto/view/opendataKuma.html) provides four direct static downloads for Sanko, Kumamoto Dentetsu Bus, Kumamoto Bus and Kumamoto Toshi Bus, each with separate GTFS-RT trip updates, vehicle positions and alerts. Use these static IDs for matching.
- [Prefectural coverage](https://www.pref.kumamoto.jp/soshiki/25/3935.html) includes the airport limousine, castle loop and some intercity services, not all express coaches. [Kyushu Sanko](https://prtimes.jp/main/html/rd/p/000000057.000116908.html) subsequently announced tracking for Fukuoka's Hinokuni service including Nishitetsu runs, excluding Hikari-no-Mori. Check the public RT files for these trips before counting them.
- [City trams](https://api.gtfs-data.jp/v2/organizations/kumamoto-shiden/feeds/kumamotoshiden) and [Kumamoto Dentetsu trains](https://api.gtfs-data.jp/v2/organizations/kumamotodentetsu/feeds/kumamotodentetsu) have separate static GTFS through 2027-03-31. [Yatsushiro](https://data.bodik.jp/dataset/432024_noriai_taxi) offers a GTFS-JP ZIP specifically for scheduled shared taxis.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Sanko](https://km.bus-vision.jp/gtfs/sankobus/gtfsFeed) | Direct | 2,412 | 1,818 | 2,412 | 0 | Imported |
| [Kumamoto Dentetsu Bus](https://km.bus-vision.jp/gtfs/dentetsu/gtfsFeed) | Direct | 483 | 310 | 483 | 0 | Imported |
| [Kumamoto Bus](https://km.bus-vision.jp/gtfs/kumabus/gtfsFeed) | Direct | 347 | 204 | 347 | 0 | Imported |
| [Kumamoto Toshi Bus](https://km.bus-vision.jp/gtfs/toshibus/gtfsFeed) | Direct | 1,073 | 637 | 1,073 | 0 | Imported |

### 44 Oita

Eight of the nine local operator downloads worked, as did all four express and three community files. [Daiko Hokubu](https://data.bodik.jp/dataset/1e5193a5-c771-419a-9e7a-903d45ced2f3/resource/dd886eca-3abb-4244-a866-a62f676ccb83/download/gtfs07_daikohokubu.zip) returned HTTP 403. The repository's nine records were Kusu and eight Nakatsu routes, not a substitute for the major networks.

- [Oita Prefecture](https://data.bodik.jp/organization/440001?q=GTFS) publishes nine local bus GTFS datasets including [Oita Bus](https://data.bodik.jp/dataset/440001_gtfs01_oitabus), [Oita Kotsu](https://data.bodik.jp/dataset/440001_gtfs04_oitakotsu), Kamenoi and Hita Bus. Its [express coach collection](https://data.bodik.jp/dataset/440001_gtfs10_highwaybus) has four additional ZIPs grouped by lead operator. Fetch all four, not just the first resource.
- [Community GTFS](https://data.bodik.jp/dataset/440001_gtfs11_communitybus) is split into Usuki, Taketa and Yufu. [Jorudan](https://www.ptd-hs.jp/#sectionrevision) also lists Yufu through March 2027 behind login; compare before merging. Kitsuki and Saiki listings need date checks.
- [Oita Airport](https://www.oita-airport.jp/news/detail/601) links airport coaches, separate outbound and inbound Nishi-Oita hovercraft PDFs and the station connector. [Oita Kotsu](https://www.oitakotsu.co.jp/) links passenger trackers, not documented RT downloads. Convert [Himeshima's municipal ferry table](https://www.himeshima.jp/access/#ferry-info) separately and connect to the bus at Imi Port.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Express: Oita Bus](https://data.bodik.jp/dataset/4e332c7a-3ac9-4c7a-a4b0-f78665e635da/resource/5713d7c2-b881-48e6-86b8-ed4eb0e9006f/download/gtfs10_highway01oitabus.zip) | Direct | 10 | 10 | 10 | 10 | Imported |
| [Express: Oita Kotsu](https://data.bodik.jp/dataset/4e332c7a-3ac9-4c7a-a4b0-f78665e635da/resource/3ece7365-9739-4c5d-92a8-f008922325ff/download/gtfs10_highway02oitakotsu.zip) | Direct | 48 | 56 | 48 | 48 | Imported |
| [Express: Kamenoi](https://data.bodik.jp/dataset/4e332c7a-3ac9-4c7a-a4b0-f78665e635da/resource/be2e8be4-44d1-4a85-aea6-78c8147f41c5/download/gtfs10_highway03kamenoi.zip) | Direct | 52 | 52 | 52 | 52 | Imported |
| [Express: Hita](https://data.bodik.jp/dataset/4e332c7a-3ac9-4c7a-a4b0-f78665e635da/resource/17806124-f3bd-4146-b276-675133184953/download/gtfs10_highway04hita.zip) | Direct | 69 | 65 | 69 | 69 | Imported |
| [Usuki](https://data.bodik.jp/ja/dataset/bf767ad7-4651-42f8-a9b1-78874542e046/resource/95513da5-7317-4b97-911a-5df29d387900/download/gtfs11_combus06_usuki.zip) | Direct | 14 | 8 | 8 | 14 | Imported |
| [Taketa](https://data.bodik.jp/ja/dataset/bf767ad7-4651-42f8-a9b1-78874542e046/resource/0f39370a-d524-43f1-998b-d59c87c4e9ae/download/gtfs11_combus08_taketa.zip) | Direct | 35 | 10 | 37 | 0 | Imported |
| [Yufu](https://data.bodik.jp/ja/dataset/bf767ad7-4651-42f8-a9b1-78874542e046/resource/9b537213-f309-4116-9952-53050ea768ba/download/gtfs11_combus13_yufu.zip) | Direct | 10 | 0 | 12 | 0 | Imported |
| [Oita Kotsu](https://data.bodik.jp/dataset/09f3116a-418d-42be-9bd5-4d395c7b3467/resource/899d5ccc-75ee-48a8-bc96-e241a6a0c0cd/download/gtfs04_oitakotsu.zip) | Direct | 436 | 369 | 493 | 493 | Imported |
| [Oita Bus](https://data.bodik.jp/ja/dataset/6b8c3167-971c-4c3c-ab84-4eae561be553/resource/9c3c2dbb-493a-40be-991d-44923919908c/download/gtfs01_oitabus.zip) | Direct | 928 | 577 | 928 | 928 | Imported |
| [Kamenoi](https://data.bodik.jp/dataset/b9319381-3841-4a1c-a796-33e7953b193a/resource/8d18cbd7-eef0-48c6-9fa3-eae936d56f40/download/gtfs08_kamenoibus.zip) | Direct | 441 | 381 | 441 | 441 | Imported |
| [Hita](https://data.bodik.jp/dataset/2dcbcc0d-6fbb-4c6b-9790-2f54ed41bf4f/resource/e37c6f56-ed8b-4032-a91f-4fc24639a18e/download/gtfs09_hitabus.zip) | Direct | 47 | 42 | 47 | 47 | Imported |
| [Kyushin](https://data.bodik.jp/dataset/af52f355-1e78-405c-9d89-9df309bbb30f/resource/76e548c5-617e-4273-81f7-23499ec3aafe/download/gtfs03_kyushinkotsu.zip) | Direct | 81 | 21 | 81 | 81 | Imported |
| [Kunisaki Kanko](https://data.bodik.jp/ja/dataset/53ed44a0-0507-4002-aa9e-c4421d290dd4/resource/5469eca7-e04b-4fba-8cdd-208a4538a7e9/download/gtfs05_kunisakikanko.zip) | Direct | 96 | 61 | 96 | 96 | Imported |
| [Kusu Kanko](https://data.bodik.jp/ja/dataset/b90a15f4-9680-4b7c-bcf9-d510d426e210/resource/d99bc99a-4358-4eab-af68-b140c12477a0/download/gtfs06_kusukanko.zip) | Direct | 43 | 11 | 43 | 43 | Imported |
| [Ono Taketa](https://data.bodik.jp/dataset/82f8e394-562d-4ccf-b279-cf31e2454d13/resource/c9321261-fa35-434a-8a6a-ad0c992b1194/download/gtfs02_oonotaketabus.zip) | Direct | 101 | 44 | 101 | 0 | Imported |

### 45 Miyazaki

The national rail ZIP had 31 direct Miyazaki to Miyazaki Airport trips, eight to Aoshima and 34 from Nobeoka to Hyugashi on December 24. The Nobeoka and Hyuga municipal ZIP requests returned HTTP 403. Neither bus timetable was verified.

- [Nobeoka](https://data.bodik.jp/dataset/20221024_bus-taxi) publishes a static community bus and shared taxi GTFS-JP ZIP. [Hyuga](https://data.bodik.jp/dataset/452068_sougou2211_001_bus) offers GTFS plus separate KML. [Kushima's Yoka Bus](https://data.bodik.jp/dataset/452076_busgtfs) file is labelled 2022-10-01; check its service dates first.
- [Miyazaki Kotsu](https://www.miyakoh.co.jp/rosen/timetable-rosen.html) supplies route PDFs and [in-app bus positions](https://www.miyakoh.co.jp/news/2025/01/content-7.html), not bulk feeds on those pages. Request operator data before converting PDFs. [Jorudan](https://www.ptd-hs.jp/#sectionrevision) lists Hinokage, Kawaminami, Mimata and Saito municipal services behind login without expiry dates.
- [Miyazaki Car Ferry](https://www.miyazakicarferry.com/schedule/) publishes both directions of the overnight Kobe route as HTML plus a PDF cancellation calendar. Encode next-day arrivals and the earlier Sunday departure from Kobe.

### 46 Kagoshima

The BODIK city bus file returned HTTP 403 here. Ai Bus had no trips on the Sunday sample; the ferry had more than on Thursday. Test these independently.

- [Kagoshima City Bus](https://data.bodik.jp/dataset/462012_bus-kagoshimacity-kagoshima-jp) offers a GTFS-JP ZIP revised 2026-10-01. [Ai Bus](https://api.gtfs-data.jp/v2/organizations/kagoshimacity/feeds/aibus) is a separate community feed. The [municipal tram and bus search](https://www.kotsu-city-kagoshima.jp/wp/timesearch/) covers both modes; the city bus ZIP is not evidence of tram coverage.
- [Nangoku Kotsu](https://nangoku-kotsu.com/ashuttle/kagoshima/) and [Kagoshima Kotsu](https://www.iwasaki-corp.com/kagoshima_kotsu/airport-bus/airport/) publish airport PDFs. Check for duplicate city runs and request all stops where the latter lists only principal stops.
- Sakurajima Ferry publishes CSV departures from [Kagoshima Port](https://data.bodik.jp/ja/dataset/462012_ferryjikoku-kagoshimako) and [Sakurajima Port](https://data.bodik.jp/dataset/462012_ferryjikoku-sakurajimako). Convert both, applying [holiday service notices](https://www.city.kagoshima.lg.jp/sakurajima-ferry/) separately.
- [OTTOP's directory](https://api3.ottop.org/agencies) lists Marix Line and A-Line Ferry. Compare with [A-Line's Amami to Okinawa sailing calendars](https://www.aline-ferry.com/kagoshima/time/). [Amami Kaiun](https://www.aline-ferry.com/amami/time) publishes a distinct Kikai and China route PDF, four weekly sailings from 2026-11-02.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Ai Bus](https://api.gtfs-data.jp/v2/organizations/kagoshimacity/feeds/aibus/files/feed.zip) | Selected | 100 | 0 | 118 | 0 | Checked |
| [Sakurajima Ferry](https://api-public.odpt.org/api/v4/files/odpt/KagoshimaCityMaritimeBureau/AllLines.zip?date=20251010) | Edition | 94 | 103 | 94 | 0 | Checked |

### 47 Okinawa

The [OTTOP API](https://api3.ottop.org/agencies) returned 53 agency records. Comparing codes with the 51 Atlas URL suffixes identified two additional ferry candidates: Marix Line (`9340001004024`) and A-Line Ferry (`5340001010554`). Confirm the actual downloadable schedules and routes before counting them. Yanbaru's sampled repository file ended December 31.

- [OTTOP's agency directory](https://api3.ottop.org/agencies) lists Okinawa Bus, Toyo Bus, Okinawa Airport Shuttle, Yui Rail, Miyako Kyoei Bus, Azuma Bus, Anei Kanko and Yaeyama Kanko Ferry. Its [migration notice](https://www.ottop.org/post/%E4%BA%88%E5%91%8A-gtfs-scudule-%E9%85%8D%E4%BF%A1-api-%E3%81%AE%E5%88%87%E3%82%8A%E6%9B%BF%E3%81%88%E3%81%AB%E3%81%A4%E3%81%84%E3%81%A6) describes a planned switch from keyed ZIPs to keyless `/feeds` discovery with current and upcoming versions. Confirm launch before switching.
- [OTTOP's realtime list](https://www.ottop.org/gtfs-opendata) names Nanjo City, Iriomote Kotsu and Tokyo Bus only. Its [API documentation](https://swagger.ottop.org/) labels vehicle positions and trip updates as demonstrations and notes rate limits. Do not project this coverage onto the ferry or monorail schedules.
- [Norimono NAVI](https://www.busnavi-okinawa.com/top) covers mainland timetables and links [bus positions](https://www.busnavi-okinawa.com/top/Location). Pursue Naha Bus and Ryukyu Bus Kotsu directly; neither appears by name in the OTTOP directory. Yanbaru Express appears both there and in the [GTFS repository](https://api.gtfs-data.jp/v2/organizations/yanbaru-expressbus/feeds/yanbaru-express-bus); check for overlap and renewal past 2026-12-31.

| Download | Source | Dec 24 | Dec 27 | Jan 18 | Apr 15 | Test |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Yanbaru Express](https://api.gtfs-data.jp/v2/organizations/yanbaru-expressbus/feeds/yanbaru-express-bus/files/feed.zip) | Selected | 45 | 38 | 0 | 0 | Checked |
