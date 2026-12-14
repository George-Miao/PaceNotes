import io
import json
import unicodedata
import zipfile
from pathlib import Path
from typing import Iterator

from rail_geometry import Point
from rail_network import LineKey, RailGraph, RailNetwork, StationMatcher, connect_shared_stations

GALA_YUZAWA_BOUNDS = (138.79, 36.93, 138.82, 36.96)


def load_mlit(
    path: Path,
) -> tuple[dict[LineKey, RailGraph], RailNetwork, StationMatcher]:
    graphs: dict[LineKey, RailGraph] = {}
    station_features: list[tuple[str, LineKey, list[Point]]] = []
    with zipfile.ZipFile(path) as archive:
        railroad = read_geojson(archive, "RailroadSection.geojson")
        stations = read_geojson(archive, "Station.geojson")

    for feature in railroad.get("features", ()):
        properties = feature.get("properties") or {}
        line = str(properties.get("N02_003") or "")
        if not eligible_line(line):
            continue
        key = line_key(properties)
        for points in geometry_lines(feature.get("geometry")):
            if not eligible_geometry(line, points):
                continue
            graphs.setdefault(key, RailGraph()).add_line(points)
    if not graphs:
        raise ValueError("MLIT archive has no eligible railway geometry")
    for graph in graphs.values():
        graph.finish()

    for feature in stations.get("features", ()):
        properties = feature.get("properties") or {}
        line = str(properties.get("N02_003") or "")
        name = str(properties.get("N02_005") or "")
        key = line_key(properties)
        if not name or not eligible_line(line) or key not in graphs:
            continue
        for points in geometry_lines(feature.get("geometry")):
            if eligible_geometry(line, points):
                station_features.append((name, key, points))
    if not station_features:
        raise ValueError("MLIT archive has no eligible railway stations")
    network = RailNetwork(graphs)
    connect_shared_stations(network, graphs, station_features)
    return graphs, network, StationMatcher(graphs, station_features)


def line_key(properties: dict[str, object]) -> LineKey:
    line = unicodedata.normalize("NFKC", str(properties.get("N02_003") or "")).strip()
    operator = unicodedata.normalize(
        "NFKC", str(properties.get("N02_004") or "")
    ).strip()
    return line, operator


def eligible_line(line: str) -> bool:
    normalized = unicodedata.normalize("NFKC", line)
    return "新幹線" in normalized or normalized in {"奥羽線", "田沢湖線", "上越線"}


def eligible_geometry(line: str, points: list[Point]) -> bool:
    if unicodedata.normalize("NFKC", line) != "上越線":
        return True
    minimum_longitude, minimum_latitude, maximum_longitude, maximum_latitude = (
        GALA_YUZAWA_BOUNDS
    )
    return all(
        minimum_longitude <= longitude <= maximum_longitude
        and minimum_latitude <= latitude <= maximum_latitude
        for longitude, latitude in points
    )


def geometry_lines(geometry: object) -> Iterator[list[Point]]:
    if not isinstance(geometry, dict):
        return
    geometry_type = geometry.get("type")
    coordinates = geometry.get("coordinates")
    if geometry_type == "LineString" and isinstance(coordinates, list):
        yield [coordinate_point(value) for value in coordinates]
    elif geometry_type == "MultiLineString" and isinstance(coordinates, list):
        for line in coordinates:
            if isinstance(line, list):
                yield [coordinate_point(value) for value in line]


def coordinate_point(value: object) -> Point:
    if not isinstance(value, list) or len(value) < 2:
        raise ValueError("Invalid MLIT coordinate")
    return float(value[0]), float(value[1])


def read_geojson(archive: zipfile.ZipFile, suffix: str) -> dict[str, object]:
    candidates = [
        name
        for name in archive.namelist()
        if "/UTF-8/" in name and name.endswith(suffix)
    ]
    if len(candidates) != 1:
        raise ValueError(f"MLIT archive must contain one UTF-8 {suffix}")
    with archive.open(candidates[0]) as source:
        value = json.load(io.TextIOWrapper(source, encoding="utf-8-sig"))
    if not isinstance(value, dict):
        raise ValueError(f"Invalid MLIT {suffix}")
    return value
