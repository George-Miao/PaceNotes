import unittest

from realtime import trip_updates


STATIC = "https://api.gtfs-data.jp/v2/organizations/chitetsu/feeds/chitetsubus/files/feed.zip"
UPDATE = "https://gtfs-rt-files.buscatch.jp/toyama/chitetsu/TripUpdates.pb"
REPOSITORY = {
    "organization_id": "chitetsu",
    "feed_id": "chitetsubus",
    "real_time": {"trip_update_url": UPDATE},
}


def mobility_pair(static, update):
    return (
        {
            "location.country_code": "JP",
            "data_type": "gtfs",
            "id": "bus",
            "urls.direct_download": static,
        },
        {
            "location.country_code": "JP",
            "data_type": "gtfs_rt",
            "entity_type": "tu",
            "id": "bus-tu",
            "static_reference": "bus",
            "urls.direct_download": update,
        },
    )


class TripUpdatesTest(unittest.TestCase):
    def test_pairs_mixed_versions_without_using_positions(self):
        pairs = trip_updates({}, {})
        loc = "https://loc.bus-vision.jp"
        self.assertEqual(
            pairs[f"{loc}/gtfs/wakayama/gtfsFeed"],
            f"{loc}/realtime/wakayama_trip_update.bin",
        )
        self.assertEqual(
            pairs[f"{loc}/gtfs_v2/wakayamabusnaga/gtfsFeed"],
            f"{loc}/realtime/wakayamabusnaga_trip_update_v2.bin",
        )
        self.assertNotIn(f"{loc}/gtfs_v2/toyohashishi/gtfsFeed", pairs)
        self.assertEqual(
            pairs["https://okdweb.jcld.jp/gtfs/gtfs.zip"],
            "https://okdweb.jcld.jp/gtfs/realtime/trip_update.bin",
        )
        self.assertNotIn("https://api-public.odpt.org/api/v4/files/Toei/data/ToeiBus-GTFS.zip", pairs)

    def test_accepts_only_public_repository_trip_update_paths(self):
        self.assertEqual(trip_updates({"body": [REPOSITORY]}, {})[STATIC], UPDATE)
        for url in (
            None,
            UPDATE.replace("https:", "http:"),
            UPDATE.replace(".jp/", ".jp.example/"),
            UPDATE.replace(".jp/", ".jp@other.example/"),
            UPDATE.replace("chitetsu", "../admin"),
            UPDATE.replace("TripUpdates", "VehiclePositions"),
            UPDATE + "?token=required",
            UPDATE + "\n",
        ):
            with self.subTest(url=url):
                row = {**REPOSITORY, "real_time": {"trip_update_url": url, "vehicle_position_url": UPDATE}}
                self.assertNotIn(STATIC, trip_updates({"body": [row]}, {}))

    def test_mirror_requires_unskipped_matching_static_reference_and_update(self):
        mirror = "https://api.transitous.org/gtfs/jp_%E3%83%90%E3%82%B9.gtfs.zip"
        static = {"name": "バス", "type": "mobility-database", "mdb-id": "bus"}
        live = {**static, "mdb-id": "bus-tu", "spec": "gtfs-rt"}
        archive, update = mobility_pair(STATIC + "?rid=current", UPDATE)

        def select(source=live, row=update):
            return trip_updates(
                {"body": [REPOSITORY]}, {"sources": [static, source]}, iter([row, archive])
            )

        self.assertEqual(select()[mirror], UPDATE)
        self.assertNotIn(mirror, select(source={**live, "skip": True}))
        self.assertNotIn(mirror, select(source={**live, "name": "tram"}))
        self.assertNotIn(mirror, select(row={**update, "static_reference": "tram"}))
        self.assertNotIn(mirror, select(row={**update, "entity_type": "vp"}))
        other = UPDATE.replace("chitetsu", "chitetsu_tram")
        self.assertNotIn(mirror, select(row={**update, "urls.direct_download": other}))

    def test_odpt_requires_matching_public_release(self):
        base = "https://api-public.odpt.org/api/v4"
        static = f"{base}/files/odpt/AomoriCity/AllLines.zip?date=current"
        update = f"{base}/gtfs/realtime/odpt_AomoriCity_AllLines_trip_update"
        archive, live = mobility_pair(static, update)
        self.assertEqual(trip_updates({}, {}, [archive, live])[static], update)
        for change in (
            {"urls.authentication_type": "1"},
            {"status": "deprecated"},
            {"urls.direct_download": update.replace("AomoriCity", "GunmaBus")},
            {"urls.direct_download": update + "?key=required"},
        ):
            self.assertNotIn(static, trip_updates({}, {}, [archive, {**live, **change}]))
        test_static = f"{base}/files/odpt/KeifukuBus/keifuku_rosen.zip?date=current"
        test_update = f"{base}/gtfs/realtime/odpt_KeifukuBus_keifuku_rosen_trip_update"
        self.assertEqual(
            trip_updates({}, {}, mobility_pair(test_static, test_update))[test_static], test_update
        )
