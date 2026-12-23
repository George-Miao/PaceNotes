import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from gtfs_archives import normalize


def bundle(files: dict[str, bytes]) -> bytes:
    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return buffer.getvalue()


class GtfsArchivesTest(unittest.TestCase):
    def setUp(self) -> None:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "download.zip"

    def test_preserves_original_bytes_for_archive_deduplication(self) -> None:
        original = bundle(
            {
                "agency.txt": "agency_name\r\n大東市".encode("utf-8-sig"),
                "trips.txt": "trip_headsign\n北条中学校".encode(),
                "result.txt": "正常".encode("cp932"),
            }
        )
        self.path.write_bytes(original)

        self.assertEqual(normalize(self.path), [self.path])
        self.assertEqual(self.path.read_bytes(), original)

    def test_splits_bundle_in_name_order_and_repairs_each_feed_separately(self) -> None:
        flat = bundle({"agency.txt": b"agency_name\nbus"})
        agency = "agency_name\r\n大東市".encode("utf-8-sig")
        trips = "trip_headsign\r\n北条中学校\r\n"
        wrapped = bundle(
            {
                "export/gtfs/agency.txt": agency,
                "export/gtfs/trips.txt": trips.encode("cp932"),
                "export/gtfs/calendar.csv": b"service_id\nS1",
                "export/gtfs/calendar_dates.csv": b"service_id,date,exception_type",
                "export/gtfs/stop_times.csv": b"trip_id,stop_id",
                "export/temp/agency.txt": b"agency_name\nold",
                "export/temp/stops.txt": b"stop_id\nobsolete",
            }
        )
        self.path.write_bytes(bundle({"routes/b.zip": flat, "routes/a.zip": wrapped}))

        first, second = normalize(self.path)

        self.assertEqual(first.parent, self.path.parent)
        self.assertEqual(second.parent, self.path.parent)
        self.assertEqual(second.read_bytes(), flat)
        with ZipFile(first) as feed:
            self.assertEqual(feed.read("agency.txt"), agency)
            self.assertEqual(feed.read("trips.txt"), trips.encode())
            self.assertEqual(feed.read("calendar.txt"), b"service_id\nS1")
            self.assertEqual(feed.read("calendar_dates.txt"), b"service_id,date,exception_type")
            self.assertEqual(feed.read("stop_times.txt"), b"trip_id,stop_id")
            self.assertNotIn("stops.txt", feed.namelist())

    def test_reencodes_mixed_feed_without_layout_changes(self) -> None:
        text = "trip_headsign\n" + "A" * 65536 + "南津の辺店"
        self.path.write_bytes(
            bundle({"agency.txt": b"agency_name\ncity", "trips.txt": text.encode("cp932")})
        )

        (path,) = normalize(self.path)

        with ZipFile(path) as feed:
            self.assertEqual(feed.read("trips.txt"), text.encode())

    def test_rejects_traversal_in_nested_zip(self) -> None:
        self.path.write_bytes(bundle({"bad.zip": bundle({"../agency.txt": b"bad"})}))

        with self.assertRaisesRegex(ValueError, "unsafe ZIP member"):
            normalize(self.path)

    def test_rejects_another_bundle_inside_a_bundle(self) -> None:
        feed = bundle({"agency.txt": b"agency_name\nbus"})
        self.path.write_bytes(bundle({"inner.zip": bundle({"feed.zip": feed})}))

        with self.assertRaisesRegex(ValueError, "nested more than one level"):
            normalize(self.path)


if __name__ == "__main__":
    unittest.main()
