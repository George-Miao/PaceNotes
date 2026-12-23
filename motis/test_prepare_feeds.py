import tempfile
import unittest
import zipfile
from datetime import date
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

import feed_catalogs as catalogs
from prepare_feeds import DownloadedFeed, apply_revisions, deduplicate_feeds, download_feed, write_config
from regional_feeds import regional_feeds
from service_dates import service_period


class PrepareFeedsTest(unittest.TestCase):
    def test_selects_only_japan_gtfs_archives(self) -> None:
        index = """
        <a href="jp_city.gtfs.zip">city</a>
        <a href="jp_japan-rail.gtfs.zip">rail</a>
        <a href="de_city.gtfs.zip">other country</a>
        <a href="jp_notes.txt">not GTFS</a>
        """

        feeds = catalogs.transitous_feeds(index)

        self.assertEqual(
            [feed.filename for feed in feeds],
            ["jp_city.gtfs.zip", "jp_japan-rail.source.gtfs.zip"],
        )

    def test_accepts_non_utf8_index_labels(self) -> None:
        index = b'<a href="jp_city.gtfs.zip">city \xe3..</a>'

        feeds = catalogs.transitous_feeds_from_index(index)

        self.assertEqual([feed.filename for feed in feeds], ["jp_city.gtfs.zip"])

    def test_shortens_long_transitous_filenames(self) -> None:
        filename = f"jp_{'%E3' * 100}.gtfs.zip"
        index = f'<a href="{filename}">long name</a>'

        feeds = catalogs.transitous_feeds(index)

        self.assertEqual(len(feeds), 1)
        self.assertLessEqual(len(feeds[0].filename.encode()), 240)
        self.assertRegex(feeds[0].filename, r"^jp_transitous-[0-9a-f]{16}\.gtfs\.zip$")
        self.assertTrue(feeds[0].url.endswith(filename))

    def test_selects_ottop_feeds_from_target_host(self) -> None:
        document = {
            "feeds": [
                {
                    "id": "f-123~jp",
                    "spec": "gtfs",
                    "urls": {
                        "static_current": "https://api3.ottop.org/download/gtfs/key/123"
                    },
                },
                {
                    "id": "f-unlabeled~jp",
                    "spec": "gtfs",
                    "urls": {
                        "static_current": "https://api3.ottop.org/download/gtfs/key/unlabeled"
                    },
                },
                {
                    "id": "f-other~jp",
                    "spec": "gtfs",
                    "urls": {"static_current": "https://example.com/feed.zip"},
                },
            ]
        }

        feeds = catalogs.ottop_feeds(document)

        self.assertEqual([feed.feed_id for feed in feeds], ["123", "unlabeled"])
        self.assertEqual(feeds[0].filename, "jp_ottop-123.gtfs.zip")

    def test_selects_current_repository_feeds(self) -> None:
        def feed(feed_id: str, end_date: str, discontinued: bool = False):
            return {
                "organization_id": "city",
                "feed_id": feed_id,
                "latest_feed_end_date": end_date,
                "feed_is_discontinued": discontinued,
            }

        document = {
            "body": [
                feed("current", "2027-03-31"),
                feed("expired", "2026-09-14"),
                feed("closed", "2027-03-31", discontinued=True),
                feed("second-current", "2027-03-31"),
            ]
        }

        feeds = catalogs.repository_feeds(document, date(2026, 9, 15))

        self.assertEqual(
            [feed.feed_id for feed in feeds],
            ["city/current", "city/second-current"],
        )
        self.assertEqual(
            feeds[0].url,
            "https://api.gtfs-data.jp/v2/organizations/city/feeds/current/files/feed.zip",
        )

    def test_selects_additional_mobility_database_feeds(self) -> None:
        document = (
            "id,data_type,location.country_code,status,urls.authentication_type,"
            "urls.direct_download,urls.latest\n"
            "mdb-active,gtfs,JP,active,0,https://example.com/active.zip,\n"
            "mdb-default,gtfs,JP,,,https://example.com/default.zip,\n"
            "mdb-inactive,gtfs,JP,inactive,0,https://example.com/inactive.zip,\n"
            "mdb-realtime,gtfs-rt,JP,active,0,https://example.com/realtime.zip,\n"
            "mdb-other-country,gtfs,US,active,0,https://example.com/us.zip,\n"
            "mdb-authenticated,gtfs,JP,active,1,https://example.com/auth.zip,\n"
            "mdb-repository,gtfs,JP,active,0,"
            "https://api.gtfs-data.jp/v2/organizations/city/feeds/bus/files/feed.zip,\n"
        )

        feeds = catalogs.mobility_database_feeds(document)

        self.assertEqual(
            [feed.feed_id for feed in feeds],
            ["mdb-active", "mdb-default"],
        )
        self.assertEqual(
            [feed.filename for feed in feeds],
            [
                "jp_mobility-mdb-active.gtfs.zip",
                "jp_mobility-mdb-default.gtfs.zip",
            ],
        )

    def test_discovers_active_hokkaido_zips_on_the_publisher_host(self) -> None:
        document = {
            "result": {
                "resources": [
                    {
                        "state": "active",
                        "url": "https://ckan.hoda.jp/download/abashiri_bus.zip",
                    },
                    {
                        "state": "inactive",
                        "url": "https://ckan.hoda.jp/download/bankei_bus.zip",
                    },
                    {
                        "state": "active",
                        "url": "https://ckan.hoda.jp/download/sightseeing.xlsx",
                    },
                    {
                        "state": "active",
                        "url": "https://example.com/download/old_feed.zip",
                    },
                ]
            }
        }

        feeds = catalogs.hoda_feeds(document)

        self.assertEqual([feed.feed_id for feed in feeds], ["abashiri_bus"])

    def test_bodik_keeps_parallel_oita_routes_but_only_latest_ikoma_revision(self):
        def resource(name, modified):
            return {
                "id": name,
                "state": "active",
                "last_modified": modified,
                "url": f"https://data.bodik.jp/ja/dataset/bus/resource/{name}/download/{name}.zip",
            }

        datasets = [
            {"name": "440001_gtfs10_highwaybus", "resources": [
                resource("oita", "2026-10-01"), resource("hita", "2026-11-30"),
            ]},
            {"name": "292095_1714108666", "resources": [
                resource("new", "2026-03-09"), resource("old", "2025-05-23"),
                {"state": "active", "url": "https://example.org/redirect.zip"},
            ]},
        ]
        feeds = catalogs.bodik_feeds({"result": {"results": datasets}})
        self.assertEqual({feed.url.split("/")[-1] for feed in feeds}, {"oita.zip", "hita.zip", "new.zip"})

    def test_forbidden_municipal_downloads_still_require_valid_service(self):
        feeds = {feed.feed_id: feed for feed in regional_feeds()}
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            for name in (
                "saitama-bus", "saitama-taxi", "kumagaya", "kasukabe", "honjo",
                "chichibu", "komaki", "obu", "kariya", "tsushima",
            ):
                feed = feeds[name]
                forbidden = HTTPError(feed.url, 403, "Forbidden", {}, None)
                with self.subTest(name=name), patch("prepare_feeds.download", side_effect=forbidden):
                    results, errors = download_feed(feed, output, date(2026, 12, 24), {})
                    self.assertEqual(errors, [])
                    expected = {"saitama-bus": 6, "saitama-taxi": 8}.get(name, 1)
                    self.assertEqual(len(results), expected)
                    for result in results:
                        self.assertTrue((output / result.feed.filename).is_file())
                    expired, errors = download_feed(feed, output, date(2030, 1, 1), {})
                    self.assertFalse(expired)
                    self.assertIn("no agency or service in the import window", errors[0])

    def test_removed_municipal_download_does_not_restore_old_service(self):
        feed = next(f for f in regional_feeds() if f.feed_id == "komaki")
        with tempfile.TemporaryDirectory() as directory:
            removed = HTTPError(feed.url, 404, "Not Found", {}, None)
            with patch("prepare_feeds.download", side_effect=removed), self.assertRaises(HTTPError):
                download_feed(feed, Path(directory), date(2026, 12, 24), {})

    def test_replacement_preserves_base_before_and_after_the_holidays(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            path = output / "base.zip"
            with zipfile.ZipFile(path, "w") as archive:
                archive.writestr(
                    "calendar_dates.txt",
                    "service_id,date,exception_type\nextra,20261229,1\nextra,20261231,1\nbase,20270104,2\n",
                )
                archive.writestr(
                    "calendar.txt", "service_id,start_date,end_date\nbase,20261101,20270131\n"
                )
                archive.writestr("trips.txt", "service_id,trip_id\nbase,bus\n")
            base = DownloadedFeed(
                catalogs.Feed("Regional", "matsue", "base", path.name), "before", "bus",
                service_period(path),
            )
            holiday = DownloadedFeed(
                catalogs.Feed("Regional", "matsue-holiday", "special", "special.zip"),
                "other", "bus", (date(2026, 12, 30), date(2027, 1, 3)),
            )
            self.assertEqual(apply_revisions([base], output), [base])
            retained = apply_revisions([base, holiday], output)
            self.assertNotEqual(retained[0].sha256, base.sha256)
            with zipfile.ZipFile(path) as archive:
                self.assertEqual(
                    archive.read("calendar_dates.txt").decode().splitlines()[1:],
                    ["extra,20261229,1", "base,20270104,2", "base,20261230,2",
                     "base,20261231,2", "base,20270101,2", "base,20270102,2", "base,20270103,2"],
                )

    def test_parallel_services_keep_their_schedules_but_poll_an_update_only_once(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            feeds = []
            for catalog, name in [("Transitous", "jp_hiroden"), ("Hiroshima Bus Association", "hiroden"),
                                  ("Regional", "another-route")]:
                feed = catalogs.Feed(catalog, name, name, name + ".zip")
                (output / feed.filename).touch()
                feeds.append(DownloadedFeed(feed, name, "shared", update_url="https://example.org/live"))
            selected = deduplicate_feeds(feeds, output)
            self.assertEqual(
                [(f.feed.feed_id, f.update_url) for f in selected],
                [("hiroden", "https://example.org/live"), ("another-route", None)],
            )
            self.assertFalse((output / "jp_hiroden.zip").exists())

    def test_generates_all_dataset_entries(self) -> None:
        feeds = [
            DownloadedFeed(
                feed=catalogs.Feed(
                    catalog="Transitous",
                    feed_id="jp_japan-rail",
                    url="https://example.com/rail.zip",
                    filename="jp_japan-rail.source.gtfs.zip",
                ),
                sha256="rail",
                agencies="rail",
            ),
            DownloadedFeed(
                feed=catalogs.Feed(
                    catalog="Transitous",
                    feed_id="jp_city",
                    url="https://example.com/city.zip",
                    filename="jp_city.gtfs.zip",
                ),
                sha256="city",
                agencies="city",
                update_url="https://example.org/live",
            ),
        ]
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / "config.yml"
            config.write_text(
                "timetable:\n  datasets:\n    old:\n      path: old.zip\nstreet_routing: false\n"
            )

            write_config(config, feeds)

            self.assertEqual(
                config.read_text(),
                "timetable:\n"
                "  datasets:\n"
                "    feed0001:\n"
                "      path: jp_japan-rail.gtfs.zip\n"
                "    feed0002:\n"
                "      path: jp_city.gtfs.zip\n"
                "      rt:\n"
                '        - url: "https://example.org/live"\n'
                "street_routing: false\n",
            )


if __name__ == "__main__":
    unittest.main()
