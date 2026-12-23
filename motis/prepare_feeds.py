#!/usr/bin/env python3

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import feed_catalogs as catalogs
from gtfs_archives import normalize
from realtime import trip_updates
from regional_feeds import SNAPSHOTS, regional_feeds
from service_dates import exclude_period, service_period

REQUIRED_GTFS_FILES = frozenset(
    {"agency.txt", "routes.txt", "stops.txt", "stop_times.txt", "trips.txt"}
)
USER_AGENT = "PaceNotes MOTIS feed builder"


@dataclass(frozen=True)
class DownloadedFeed:
    feed: catalogs.Feed
    sha256: str
    agencies: str
    period: tuple[date, date] | None = None
    update_url: str | None = None


def request(url: str) -> urllib.request.Request:
    return urllib.request.Request(url, headers={"User-Agent": USER_AGENT})


def request_bytes(url: str) -> bytes:
    with urllib.request.urlopen(request(url), timeout=120) as response:
        return response.read()


def download(url: str, path: Path) -> None:
    # Aichi redirects back to the same URL with cookies. Yamaguchi rejects
    # urllib's TLS handshake but accepts curl with normal certificate checks.
    if url in SNAPSHOTS or url.startswith("https://yamaguchi-opendata.jp/"):
        result = subprocess.run(
            [
                "curl", "-q", "--silent", "--fail", "--location", "--cookie", "",
                "--proto", "=https", "--max-time", "120", "--user-agent", USER_AGENT,
                "--output", path, "--write-out", "%{http_code}", "--url", url,
            ],
            stdout=subprocess.PIPE,
            text=True,
        )
        if result.returncode == 22:
            raise urllib.error.HTTPError(url, int(result.stdout), "download failed", {}, None)
        if result.returncode:
            raise OSError(f"curl exited with status {result.returncode}")
        return

    with urllib.request.urlopen(request(url), timeout=120) as response, path.open("wb") as output:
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


def fetch_archive(url: str, path: Path) -> None:
    for attempt in range(3):
        try:
            download(url, path)
            return
        except OSError as error:
            if isinstance(error, urllib.error.HTTPError) and error.code < 500:
                if error.code != 403 or url not in SNAPSHOTS:
                    raise
                snapshot = SNAPSHOTS[url]
                shutil.copyfile(snapshot, path)
                print(f"HTTP 403: using municipal snapshot {snapshot.name}", flush=True)
                return
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def download_feed(
    feed: catalogs.Feed, output_dir: Path, today: date, updates: dict[str, str]
) -> tuple[list[DownloadedFeed], list[str]]:
    regional = feed.catalog in {"Regional", "ODPT", "BODIK", "Hokkaido Open Data"}
    results = []
    failures = []
    with tempfile.TemporaryDirectory(dir=output_dir) as directory:
        path = Path(directory) / "download.zip"
        fetch_archive(feed.url, path)
        archives = normalize(path) if regional else [path]
        for index, archive in enumerate(archives, 1):
            part = feed
            if len(archives) > 1:
                part = replace(
                    feed,
                    feed_id=f"{feed.feed_id}/{index}",
                    filename=feed.filename.replace(".gtfs.zip", f"-{index}.gtfs.zip"),
                )
            try:
                agencies = validate_gtfs(archive)
                period = None
                if regional or feed.catalog == "GTFS Data Repository":
                    period = service_period(archive)
                    if not agencies or period[1] < today or period[0] >= today + timedelta(days=365):
                        raise ValueError("no agency or service in the import window")
                digest = file_sha256(archive)
                os.replace(archive, output_dir / part.filename)
                results.append(DownloadedFeed(part, digest, agencies, period, updates.get(feed.url)))
            except (ValueError, KeyError, csv.Error, zipfile.BadZipFile) as error:
                failures.append(f"{part.feed_id}: {error}")
    return results, failures


def apply_revisions(feeds: list[DownloadedFeed], output_dir: Path) -> list[DownloadedFeed]:
    # Only displace the base calendar when the replacement actually downloaded.
    by_url = {item.feed.url: item for item in feeds}
    by_id = {item.feed.feed_id: item for item in feeds if item.feed.catalog == "Regional"}
    retained = []
    for item in feeds:
        revision = None
        if item.feed.catalog == "GTFS Data Repository":
            revision = by_url.get(item.feed.url + "?rid=next_1")
        elif item.feed.catalog == "Regional" and item.feed.feed_id == "matsue":
            revision = by_id.get("matsue-holiday")
        if revision and revision.period and item.period:
            start = max(item.period[0], revision.period[0])
            end = min(item.period[1], revision.period[1])
            path = output_dir / item.feed.filename
            if (start, end) == item.period:
                path.unlink()
                continue
            if start <= end:
                exclude_period(path, start, end)
                item = replace(item, sha256=file_sha256(path))
        retained.append(item)
    return retained


def write_config(config_path: Path, feeds: list[DownloadedFeed]) -> None:
    config = config_path.read_text()
    start = config.index("  datasets:\n")
    end = re.search(r"^\S", config[start:], re.MULTILINE)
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
        if downloaded.update_url:
            datasets.append(f"      rt:\n        - url: {json.dumps(downloaded.update_url)}\n")
    suffix = config[start + end.start():] if end else ""
    config_path.write_text(config[:start] + "".join(datasets) + suffix)


def write_manifest(path: Path, feeds: list[DownloadedFeed]) -> None:
    with path.open("w", newline="") as output:
        writer = csv.writer(output, delimiter="\t", lineterminator="\n")
        writer.writerow(["catalog", "feed_id", "url", "file", "sha256", "agencies", "trip_updates"])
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
                    downloaded.update_url or "",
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
        "ODPT": 7,
        "Regional": 8,
        "BODIK": 9,
        "Transitous": 10,
    }
    ordered = sorted(
        feeds,
        key=lambda item: (
            0 if item.feed.filename == "jp_japan-rail.source.gtfs.zip" else 1,
            item.update_url is None,
            priorities[item.feed.catalog],
            item.feed.feed_id,
        ),
    )
    # These mirrors may repackage the same service with different ZIP metadata
    # or row order. Never collapse whole agencies: depots often share an ID.
    mirrors = {
        ("Transitous", "jp_hiroden"): ("Hiroshima Bus Association", "hiroden"),
        ("Regional", "geiyo-bus"): ("Hiroshima Bus Association", "geiyo"),
        ("Regional", "kumagaya"): ("GTFS Data Repository", "kumagayacity/yuuyuubus"),
        ("Regional", "kariya"): ("GTFS Data Repository", "kariyacity/communitybus"),
        ("Regional", "gamagori"): ("GTFS Data Repository", "gamagoricity/communitybus"),
        ("Regional", "keifuku"): ("Mobility Database", "odpt-KeifukuBus-keifuku_rosen"),
    }
    for name, repository_id in {
        "KochiPref/akicitygenkibus": "akicity/GTFS-Akicity_Bus",
        "KochiPref/hidakavillagebus": "hidakavillage/GTFS-Hidakavill_Bus",
        "KochiPref/kamicitybus": "kamicity/GTFS-Kamicity_Bus",
        "KochiPref/kamicitydemandbus": "kamicity/GTFS-Kamicity_Demandbus",
        "KochiPref/konancitybus": "kochi-konancity/GTFS-Konancity_Bus",
        "KochiPref/miharavillagebus": "miharavillage/GTFS-Miharavill_Bus",
        "KochiPref/motoyamatownbus": "motoyamatown/GTFS-Motoyamatown_Bus",
        "KochiPref/murotocitybus": "murotocity/GTFS-Murotocity_Bus",
        "KochiPref/niyodogawacitizenbus": "niyodogawatown/GTFS-Niyodogawatown_Townsbus",
        "KochiPref/prefferry": "kochi_pref/GTFS-Kochipref_Ferry",
        "KochiPref/shimantocitybus": "shimantocity/GTFS-Shimantocity_Bus",
        "KochiPref/shimantotownbus": "shimantotown/GTFS-Shimantotown_Bus",
        "KochiPref/tanotownbus": "tanotown/GTFS-Tanotown_Bus",
        "KochiPref/tosashimizucitybus": "tosashimizucity/GTFS-Tosashimizucity_Bus",
        "KochiPref/tsunotownbus": "kochi-tsunotown/GTFS-Tsunotown_Bus",
        "KochiPref/yasudatownbus": "yasudatown/GTFS-Yasudatown_Bus",
        "SukumoCity/hanabus": "sukumocity/GTFS-Sukumocity_Hanabus",
        "SukumoCity/sukumocityferry": "sukumocity/GTFS-Sukumocity_Ferry",
        "SukumoCity/yurubus": "sukumocity/GTFS-Sukumocity_Yururinbus",
    }.items():
        mirrors["ODPT", name] = ("GTFS Data Repository", repository_id)
    unique = []
    hashes = set()
    sources = set()
    updates = set()
    for downloaded in ordered:
        feed = downloaded.feed
        key = (feed.catalog, feed.feed_id)
        source = mirrors.get(key, key)
        if downloaded.sha256 in hashes or source in sources:
            (output_dir / feed.filename).unlink()
            continue
        hashes.add(downloaded.sha256)
        sources.add(source)
        if downloaded.update_url in updates:
            downloaded = replace(downloaded, update_url=None)
        elif downloaded.update_url:
            updates.add(downloaded.update_url)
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
    today = datetime.now(timezone(timedelta(hours=9))).date()
    repository = catalogs.repository_feeds(repository_document, today)
    mobility = catalogs.mobility_database_feeds(mobility_document)
    hoda = catalogs.hoda_feeds(hoda_document)
    hiroshima = catalogs.hiroshima_feeds()
    tottori = catalogs.tottori_open_data_feeds()
    failures: list[str] = []
    try:
        bodik = catalogs.bodik_feeds(json.loads(request_bytes(catalogs.BODIK_URL)))
    except (OSError, ValueError, KeyError, TypeError) as error:
        failures.append(f"BODIK catalog: {error}")
        bodik = []
    try:
        manifest = json.loads(request_bytes(catalogs.TRANSITOUS_MANIFEST_URL))
    except (OSError, ValueError) as error:
        failures.append(f"Transitous realtime metadata: {error}")
        manifest = {}
    updates = trip_updates(repository_document, manifest, csv.DictReader(io.StringIO(mobility_document)))
    regional = regional_feeds()
    feeds = transitous + ottop + repository + mobility + hoda + hiroshima + tottori
    feeds.extend(bodik)
    existing = {feed.url for feed in feeds}
    feeds.extend(feed for feed in regional if feed.url not in existing)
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
        f"{len(hiroshima)} Hiroshima Bus Association, {len(tottori)} Tottori Open Data, "
        f"{len(bodik)} BODIK and {len(regional)} regional/ODPT feeds",
        flush=True,
    )

    downloaded: list[DownloadedFeed] = []
    with ThreadPoolExecutor(max_workers=12) as executor:
        jobs = {
            executor.submit(download_feed, feed, output_dir, today, updates): feed for feed in feeds
        }
        for job in as_completed(jobs):
            feed = jobs[job]
            try:
                results, errors = job.result()
                downloaded.extend(results)
                failures.extend(errors)
                if results:
                    print(f"Downloaded {feed.feed_id}", flush=True)
            except Exception as error:
                failures.append(f"{feed.feed_id}: {error}")

    for failure in failures:
        print(f"Skipped {failure}", file=sys.stderr, flush=True)
    downloaded = deduplicate_feeds(downloaded, output_dir)
    downloaded = apply_revisions(downloaded, output_dir)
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
