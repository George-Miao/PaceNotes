#!/usr/bin/env python3

import argparse
import copy
import csv
import hashlib
import io
import json
import os
import shutil
import tempfile
import zipfile
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Optional

from mlit import load_mlit
from rail_geometry import Point, distance_meters
from rail_network import Stop, match_sequence

MINIMUM_BUILD_COVERAGE = 0.95
HIGH_SPEED_ROUTE_TYPE = "101"
GENERATED_SHAPE_PREFIX = "pn_n02_"


@dataclass(frozen=True)
class EnrichmentStats:
    candidate_trips: int
    enriched_trips: int
    generated_shapes: int


def enrich_gtfs(gtfs_path: Path, mlit_path: Path) -> EnrichmentStats:
    with zipfile.ZipFile(gtfs_path) as archive:
        routes, _ = read_csv(archive, "routes.txt")
        trips, trip_fields = read_csv(archive, "trips.txt")
        high_speed_routes = {
            row["route_id"] for row in routes if row.get("route_type") == HIGH_SPEED_ROUTE_TYPE
        }
        candidates = {
            row["trip_id"]
            for row in trips
            if row.get("route_id") in high_speed_routes and not row.get("shape_id", "").strip()
        }
        if not candidates:
            return EnrichmentStats(0, 0, 0)
        sequences = read_stop_sequences(archive, candidates)
        required_stops = {stop_id for sequence in sequences.values() for stop_id in sequence}
        stops = read_stops(archive, required_stops)

    sequence_trips: dict[tuple[str, ...], list[str]] = {}
    for trip_id in sorted(candidates):
        sequence = sequences.get(trip_id, ())
        if len(sequence) >= 2:
            sequence_trips.setdefault(tuple(sequence), []).append(trip_id)

    if not sequence_trips:
        return EnrichmentStats(len(candidates), 0, 0)

    graphs, network, station_matcher = load_mlit(mlit_path)
    generated: dict[str, list[Point]] = {}
    assignments: dict[str, str] = {}
    for sequence, trip_ids in sorted(sequence_trips.items()):
        path = match_sequence(sequence, stops, graphs, network, station_matcher)
        if path is None:
            continue
        shape_id = shape_id_for(sequence)
        generated[shape_id] = path
        for trip_id in trip_ids:
            assignments[trip_id] = shape_id

    if generated:
        rewrite_gtfs(gtfs_path, trips, trip_fields, assignments, generated)
    return EnrichmentStats(
        candidate_trips=len(candidates),
        enriched_trips=len(assignments),
        generated_shapes=len(generated),
    )


def read_stop_sequences(
    archive: zipfile.ZipFile, trip_ids: set[str]
) -> dict[str, tuple[str, ...]]:
    ordered: dict[str, list[tuple[int, str]]] = {trip_id: [] for trip_id in trip_ids}
    with csv_reader(archive, "stop_times.txt") as reader:
        for row in reader:
            trip_id = row.get("trip_id", "")
            if trip_id not in ordered:
                continue
            ordered[trip_id].append((int(row["stop_sequence"]), row["stop_id"]))
    return {
        trip_id: tuple(stop_id for _, stop_id in sorted(values))
        for trip_id, values in ordered.items()
    }


def read_stops(archive: zipfile.ZipFile, stop_ids: set[str]) -> dict[str, Stop]:
    result: dict[str, Stop] = {}
    with csv_reader(archive, "stops.txt") as reader:
        for row in reader:
            stop_id = row.get("stop_id", "")
            if stop_id not in stop_ids:
                continue
            result[stop_id] = Stop(
                name=row.get("stop_name", ""),
                point=(float(row["stop_lon"]), float(row["stop_lat"])),
            )
    return result


def rewrite_gtfs(
    path: Path,
    trips: list[dict[str, str]],
    trip_fields: list[str],
    assignments: dict[str, str],
    generated: dict[str, list[Point]],
) -> None:
    with tempfile.TemporaryDirectory(dir=path.parent) as directory:
        root = Path(directory)
        trips_path = root / "trips.txt"
        shapes_path = root / "shapes.txt"
        output_path = root / path.name
        write_trips(trips_path, trips, trip_fields, assignments)
        with zipfile.ZipFile(path) as source:
            write_shapes(shapes_path, source, generated)
            with zipfile.ZipFile(
                output_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9
            ) as target:
                for info in source.infolist():
                    if info.filename in {"trips.txt", "shapes.txt"}:
                        continue
                    copied = copy.copy(info)
                    copied.compress_type = zipfile.ZIP_DEFLATED
                    with source.open(info) as input_file, target.open(copied, "w") as output_file:
                        shutil.copyfileobj(input_file, output_file)
                target.write(trips_path, "trips.txt")
                target.write(shapes_path, "shapes.txt")
        os.replace(output_path, path)


def write_trips(
    path: Path,
    trips: list[dict[str, str]],
    fields: list[str],
    assignments: dict[str, str],
) -> None:
    output_fields = fields if "shape_id" in fields else [*fields, "shape_id"]
    with path.open("w", encoding="utf-8", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=output_fields, lineterminator="\n")
        writer.writeheader()
        for row in trips:
            value = dict(row)
            trip_id = value.get("trip_id", "")
            if trip_id in assignments:
                value["shape_id"] = assignments[trip_id]
            else:
                value.setdefault("shape_id", "")
            writer.writerow(value)


def write_shapes(
    path: Path, archive: zipfile.ZipFile, generated: dict[str, list[Point]]
) -> None:
    fields = [
        "shape_id",
        "shape_pt_lat",
        "shape_pt_lon",
        "shape_pt_sequence",
        "shape_dist_traveled",
    ]
    with path.open("w", encoding="utf-8", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        if "shapes.txt" in archive.namelist():
            with csv_reader(archive, "shapes.txt") as reader:
                for row in reader:
                    writer.writerow({field: row.get(field, "") for field in fields})
        for shape_id, points in sorted(generated.items()):
            distance = 0.0
            previous: Optional[Point] = None
            for sequence, point in enumerate(points, start=1):
                if previous is not None:
                    distance += distance_meters(previous, point)
                writer.writerow(
                    {
                        "shape_id": shape_id,
                        "shape_pt_lat": format_coordinate(point[1]),
                        "shape_pt_lon": format_coordinate(point[0]),
                        "shape_pt_sequence": str(sequence),
                        "shape_dist_traveled": f"{distance:.1f}",
                    }
                )
                previous = point


def shape_id_for(sequence: tuple[str, ...]) -> str:
    digest = hashlib.sha256("\0".join(sequence).encode()).hexdigest()[:20]
    return f"{GENERATED_SHAPE_PREFIX}{digest}"


def read_csv(
    archive: zipfile.ZipFile, name: str
) -> tuple[list[dict[str, str]], list[str]]:
    with csv_reader(archive, name) as reader:
        rows = list(reader)
        fields = list(reader.fieldnames or ())
    return rows, fields


class CsvReaderContext:
    def __init__(self, archive: zipfile.ZipFile, name: str) -> None:
        self._source = archive.open(name)
        self._text = io.TextIOWrapper(self._source, encoding="utf-8-sig", newline="")
        self.reader = csv.DictReader(self._text)

    def __enter__(self) -> csv.DictReader:
        return self.reader

    def __exit__(
        self, _exception_type: object, _exception: object, _traceback: object
    ) -> None:
        self._text.close()


def csv_reader(archive: zipfile.ZipFile, name: str) -> CsvReaderContext:
    return CsvReaderContext(archive, name)


def format_coordinate(value: float) -> str:
    return f"{value:.6f}".rstrip("0").rstrip(".")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Add MLIT N02 high-speed railway shapes to a GTFS archive."
    )
    parser.add_argument("gtfs", type=Path)
    parser.add_argument("mlit", type=Path)
    return parser.parse_args()


def main() -> None:
    arguments = parse_args()
    stats = enrich_gtfs(arguments.gtfs, arguments.mlit)
    if stats.candidate_trips:
        coverage = stats.enriched_trips / stats.candidate_trips
        if coverage < MINIMUM_BUILD_COVERAGE:
            raise SystemExit(
                f"rail shape coverage {coverage:.1%} is below {MINIMUM_BUILD_COVERAGE:.0%}"
            )
    print(json.dumps(asdict(stats), sort_keys=True))


if __name__ == "__main__":
    main()
