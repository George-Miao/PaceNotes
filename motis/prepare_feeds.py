#!/usr/bin/env python3

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import os
import shutil
import sys
import tempfile
import time
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path

import feed_catalogs as catalogs

REQUIRED_GTFS_FILES = frozenset(
    {"agency.txt", "routes.txt", "stops.txt", "stop_times.txt", "trips.txt"}
)
USER_AGENT = "PaceNotes MOTIS feed builder"


@dataclass(frozen=True)
class DownloadedFeed:
    feed: catalogs.Feed
    sha256: str
    agencies: str


def request(url: str) -> urllib.request.Request:
    return urllib.request.Request(url, headers={"User-Agent": USER_AGENT})


def request_bytes(url: str) -> bytes:
    with urllib.request.urlopen(request(url), timeout=120) as response:
        return response.read()


def download(url: str, output: io.BufferedWriter) -> None:
    with urllib.request.urlopen(request(url), timeout=120) as response:
        shutil.copyfileobj(response, output, length=1024 * 1024)


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        while chunk := source.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def validate_gtfs(path: Path) -> str:
    with zipfile.ZipFile(path) as archive:
        bad_file = archive.testzip()
        if bad_file:
            raise ValueError(f"corrupt member {bad_file}")
        names = set(archive.namelist())
        missing = REQUIRED_GTFS_FILES - names
        if missing:
            raise ValueError(f"missing {', '.join(sorted(missing))}")
        if "calendar.txt" not in names and "calendar_dates.txt" not in names:
            raise ValueError("missing service calendar")
        agency_text = archive.read("agency.txt").decode("utf-8-sig")

    agencies = []
    for row in csv.DictReader(io.StringIO(agency_text)):
        agency_id = row.get("agency_id", "").strip()
        agency_name = row.get("agency_name", "").strip()
        label = agency_id or agency_name
        if label:
            agencies.append(label.replace("\t", " ").replace("\n", " "))
    return "; ".join(agencies)


def download_feed(feed: catalogs.Feed, output_dir: Path) -> DownloadedFeed:
    destination = output_dir / feed.filename
    last_error: Exception | None = None
    for attempt in range(3):
        try:
            with tempfile.NamedTemporaryFile(dir=output_dir, delete=False) as temporary:
                temporary_path = Path(temporary.name)
                download(feed.url, temporary)
            agencies = validate_gtfs(temporary_path)
            sha256 = file_sha256(temporary_path)
            os.replace(temporary_path, destination)
            return DownloadedFeed(feed=feed, sha256=sha256, agencies=agencies)
        except Exception as error:
            last_error = error
            if "temporary_path" in locals():
                temporary_path.unlink(missing_ok=True)
            if attempt < 2:
                time.sleep(2**attempt)
    raise RuntimeError(f"{feed.feed_id}: {last_error}")


def write_config(config_path: Path, feeds: list[DownloadedFeed]) -> None:
    config = config_path.read_text()
    start = config.index("  datasets:\n")
    end = config.index("osm:", start)
    datasets = ["  datasets:\n"]
    for index, downloaded in enumerate(feeds, start=1):
        filename = downloaded.feed.filename
        if filename == "jp_japan-rail.source.gtfs.zip":
            filename = "jp_japan-rail.gtfs.zip"
        datasets.extend(
            [
                f"    feed{index:04d}:\n",
                f"      path: {filename}\n",
            ]
        )
    config_path.write_text(config[:start] + "".join(datasets) + config[end:])


def write_manifest(path: Path, feeds: list[DownloadedFeed]) -> None:
    with path.open("w", newline="") as output:
        writer = csv.writer(output, delimiter="\t", lineterminator="\n")
        writer.writerow(["catalog", "feed_id", "url", "file", "sha256", "agencies"])
        for downloaded in feeds:
            feed = downloaded.feed
            writer.writerow(
                [
                    feed.catalog,
                    feed.feed_id,
                    feed.url,
                    feed.filename,
                    downloaded.sha256,
                    downloaded.agencies,
                ]
            )


def deduplicate_feeds(
    feeds: list[DownloadedFeed], output_dir: Path
) -> list[DownloadedFeed]:
    priorities = {
        "GTFS Data Repository": 1,
        "Transitland Atlas": 2,
        "Mobility Database": 3,
        "Hokkaido Open Data": 4,
        "Hiroshima Bus Association": 5,
        "Tottori Open Data": 6,
        "Transitous": 7,
    }
    ordered = sorted(
        feeds,
        key=lambda item: (
            0 if item.feed.filename == "jp_japan-rail.source.gtfs.zip" else 1,
            priorities[item.feed.catalog],
            item.feed.feed_id,
        ),
    )
    unique = []
    hashes: set[str] = set()
    for downloaded in ordered:
        if downloaded.sha256 in hashes:
            (output_dir / downloaded.feed.filename).unlink()
            continue
        hashes.add(downloaded.sha256)
        unique.append(downloaded)
    return sorted(unique, key=lambda item: (item.feed.catalog, item.feed.feed_id))


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Fetch Japan GTFS coverage for the MOTIS image."
    )
    parser.add_argument("--config", type=Path, default=Path("config.yml"))
    parser.add_argument("--output", type=Path, default=Path("."))
    return parser.parse_args()


def main() -> None:
    arguments = parse_args()
    output_dir = arguments.output.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    transitous = catalogs.transitous_feeds_from_index(request_bytes(catalogs.TRANSITOUS_INDEX_URL))
    atlas_document = json.loads(request_bytes(catalogs.ATLAS_URL))
    repository_document = json.loads(request_bytes(catalogs.GTFS_REPOSITORY_URL))
    mobility_document = request_bytes(catalogs.MOBILITY_DATABASE_URL).decode("utf-8-sig")
    hoda_document = json.loads(request_bytes(catalogs.HODA_URL))
    ottop = catalogs.ottop_feeds(atlas_document)
    repository = catalogs.repository_feeds(repository_document)
    mobility = catalogs.mobility_database_feeds(mobility_document)
    hoda = catalogs.hoda_feeds(hoda_document)
    hiroshima = catalogs.hiroshima_feeds()
    tottori = catalogs.tottori_open_data_feeds()
    feeds = transitous + ottop + repository + mobility + hoda + hiroshima + tottori
    if not transitous:
        raise RuntimeError("Transitous returned no Japan GTFS feeds")
    if not repository:
        raise RuntimeError("GTFS Data Repository returned no current feeds")
    if not any(feed.filename == "jp_japan-rail.source.gtfs.zip" for feed in feeds):
        raise RuntimeError("Transitous did not list the Japan rail feed")
    print(
        f"Discovered {len(transitous)} Transitous, {len(ottop)} OTTOP, "
        f"{len(repository)} GTFS Data Repository, "
        f"{len(mobility)} Mobility Database, {len(hoda)} Hokkaido Open Data, "
        f"{len(hiroshima)} Hiroshima Bus Association, and "
        f"{len(tottori)} Tottori Open Data feeds",
        flush=True,
    )

    downloaded: list[DownloadedFeed] = []
    failures: list[str] = []
    with ThreadPoolExecutor(max_workers=12) as executor:
        jobs = {
            executor.submit(download_feed, feed, output_dir): feed for feed in feeds
        }
        for job in as_completed(jobs):
            feed = jobs[job]
            try:
                result = job.result()
                downloaded.append(result)
                print(f"Downloaded {feed.feed_id}", flush=True)
            except Exception as error:
                failures.append(str(error))
                print(f"Skipped {error}", file=sys.stderr, flush=True)

    downloaded = deduplicate_feeds(downloaded, output_dir)
    if not any(
        item.feed.filename == "jp_japan-rail.source.gtfs.zip" for item in downloaded
    ):
        raise RuntimeError("Japan rail feed failed validation")

    write_config(arguments.config, downloaded)
    write_manifest(output_dir / "input-sources.tsv", downloaded)
    (output_dir / "input-failures.txt").write_text(
        "\n".join(failures) + ("\n" if failures else "")
    )
    print(f"Prepared {len(downloaded)} feeds; skipped {len(failures)}", flush=True)


if __name__ == "__main__":
    main()
