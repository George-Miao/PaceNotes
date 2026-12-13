# Japan public transit feeds

Research date: 2026-09-16

The Japan MOTIS image imported **1,241 unique GTFS archives** from seven sources, 101 more than the previous build. It rejected two archives. It found routes for five test trips, including a train and bus connection to Hiroshima Airport. It found no route from Kanazawa Station to Ono because the source catalogs had no timetable for the Hokutetsu buses.

These results apply to the data and departure dates in this check. Operators can change their timetables.

## Route checks

We tested departures on 2026-09-16 with the image built that day:

| Origin | Destination | Plans returned | First plan duration | Notes |
| --- | --- | ---: | ---: | --- |
| Tokyo Station | Shinjuku Station | 5 | 14 min | |
| Osaka Station | Kyoto Station | 6 | 34 min | |
| Sapporo Station | New Chitose Airport Station | 5 | 37 min | |
| Hiroshima Station | Hiroshima Airport | 5 | 81 min | Rail and bus legs |
| Tottori Station | Tottori Airport | 5 | 25 min | Bus leg |

The same image returned no plan from Kanazawa Station to Ono Karakuri Memorial Museum, and no plan from the museum to ANA Crowne Plaza Kanazawa.

## Feed sources and build results

PaceNotes builds one Japan MOTIS data set from seven GTFS sources. The importer validates required GTFS files, removes exact duplicate archives, records accepted URLs, archive hashes, and agency identifiers in `/data/input-sources.tsv`, and logs rejected downloads in `/data/input-failures.txt`.

| Source | Candidates reviewed | Imported unique archives | Selection notes |
| --- | --- | ---: | --- |
| [Transitous GTFS output index](https://api.transitous.org/gtfs/) | 542 `jp_*.gtfs.zip` files | 541 | Indexed Japan GTFS archives |
| [Transitland Japan feed record](https://github.com/transitland/transitland-atlas/blob/main/feeds/tshimada291.github.com.dmfr.json) | 51 current OTTOP URLs | 50 | OTTOP feed list |
| [GTFS Data Repository API](https://api.gtfs-data.jp/v2/feeds) | 603 listed (551 current, non-discontinued selected) | 549 | Discontinued entries excluded |
| [Mobility Database](https://mobilitydatabase.org/) | 44 additional Japan candidates | 33 | Candidates outside the GTFS Data Repository |
| [Hokkaido Open Data Platform](https://ckan.hoda.jp/dataset/gtfs-data) | 50 current Hokkaido feeds | 50 | Not present in the first four sources |
| [Hiroshima Bus Association](https://www.bus-kyo.or.jp/gtfs-open-data) | 14 current Hiroshima feeds | 14 | Not present in the first four sources |
| [Tottori Prefecture Open Data Portal](https://odp-pref-tottori.tori-info.co.jp/) | 4 current or next-month feeds | 4 | Not present in the other sources |
| **Total** | | **1,241** | 101 more unique archives than the previous build |

Catalog counts represent feed files rather than unique operators. Validation rejected two archives:

- `shinonsentown/yumetsubame` had no service calendar.
- `tsukubacity/TSUKUBUS` had neither `stop_times.txt` nor `trips.txt`.

## Ishikawa coverage

To investigate the missing Kanazawa corridor, we checked public GTFS availability across Ishikawa Prefecture on 2026-09-16:

| Service | Source | Finding on 2026-09-16 |
| --- | --- | --- |
| Kahoku city bus and welfare loop bus | [Kahoku open data page](https://www.city.kahoku.lg.jp/001/116/117/d000198.html) | Direct GTFS files cover 2026-04-01 through 2027-03-31. |
| Nonoichi Notty and Nonkey | [Nonoichi open data page](https://www.city.nonoichi.lg.jp/soshiki/10/155.html) | Fixed `notty_current.zip` source updated on 2026-04-01. |
| Hakusan Meguru | [GTFS Data Repository Ishikawa API](https://api.gtfs-data.jp/v2/feeds?pref=17) | Listed service period ends on 2027-03-15. |
| Komatsu Kibagata, north, and south routes | [GTFS Data Repository Ishikawa API](https://api.gtfs-data.jp/v2/feeds?pref=17) | Kibagata ends on 2026-09-30; north and south feeds end on 2027-03-31. |
| Uchinada service | [GTFS Data Repository Ishikawa API](https://api.gtfs-data.jp/v2/feeds?pref=17) | Listed service period ends on 2026-12-31. |
| Kanazawa Flat Bus | [Kanazawa city data catalog](https://catalog-data.city.kanazawa.ishikawa.jp/api/3/action/package_show?id=172014-flatbus) | City catalog provides a GTFS archive. |
| Tsubata service | [Kanazawa area catalog search](https://catalog-data.city.kanazawa.ishikawa.jp/api/3/action/package_search?q=GTFS&rows=100) | Uses non-standard CSV names for required GTFS files; not MOTIS-ready. |

No public GTFS source was found for Hokutetsu, IR Ishikawa Railway, or Noto Railway. Because the Kanazawa Station to Ono Karakuri Memorial Museum corridor relies on Hokutetsu buses, adding 101 archives from the expanded catalogs did not change that result.

During the same check, consumer Google Maps showed Hokutetsu bus routes 34 and 61 for the Kanazawa Station to Ono corridor, whereas the Google Maps JavaScript Routes API and Directions service returned no route for the same places and departure times. A wider MOTIS stop search found an alternate route through Uchinada requiring about 30 minutes of walking; PaceNotes keeps its 1,000 meter search radius so it reports the corridor as unavailable instead of returning that detour.
