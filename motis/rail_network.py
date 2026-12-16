import heapq
import math
import unicodedata
from dataclasses import dataclass
from typing import Iterable, Optional

from rail_geometry import (
    Point,
    append_path,
    closest_points,
    distance_meters,
    paths_are_close,
    polyline_distance,
    simplify_path,
)

LineKey = tuple[str, str]
RailState = tuple[LineKey, Point]

ENDPOINT_REPAIR_METERS = 300.0
STOP_SNAP_METERS = 500.0
MAXIMUM_PATH_RATIO = 2.5
SIMPLIFY_TOLERANCE_METERS = 20.0


@dataclass(frozen=True)
class Stop:
    name: str
    point: Point


class RailGraph:
    def __init__(self) -> None:
        self._edges: dict[Point, list[tuple[Point, float]]] = {}
        self._endpoints: list[Point] = []
        self._nodes: list[Point] = []
        self._path_cache: dict[tuple[Point, Point], Optional[tuple[Point, ...]]] = {}

    def add_line(self, points: list[Point]) -> None:
        if len(points) < 2:
            return
        self._endpoints.extend((points[0], points[-1]))
        for start, end in zip(points, points[1:]):
            self._add_edge(start, end)

    def finish(self) -> None:
        endpoints = tuple(dict.fromkeys(self._endpoints))
        for index, start in enumerate(endpoints):
            for end in endpoints[index + 1 :]:
                if start == end:
                    continue
                distance = distance_meters(start, end)
                if distance <= ENDPOINT_REPAIR_METERS:
                    self._add_edge(start, end, distance)
        self._nodes = list(self._edges)
        if not self._nodes:
            raise ValueError("MLIT archive has no eligible railway geometry")

    def nearest_node(self, point: Point, limit: float) -> Optional[Point]:
        nearest: Optional[Point] = None
        nearest_distance = math.inf
        for node in self._nodes:
            distance = distance_meters(point, node)
            if distance < nearest_distance:
                nearest = node
                nearest_distance = distance
        return nearest if nearest_distance <= limit else None

    def path(self, start: Point, end: Point) -> Optional[tuple[Point, ...]]:
        if start == end:
            return (start,)
        key = (start, end)
        if key in self._path_cache:
            return self._path_cache[key]
        reverse_key = (end, start)
        if reverse_key in self._path_cache:
            reverse = self._path_cache[reverse_key]
            return None if reverse is None else tuple(reversed(reverse))

        distances = {start: 0.0}
        previous: dict[Point, Point] = {}
        queue = [(distance_meters(start, end), 0.0, start)]
        while queue:
            _, current_distance, current = heapq.heappop(queue)
            if current_distance != distances.get(current):
                continue
            if current == end:
                break
            for neighbor, weight in self._edges.get(current, ()):
                candidate = current_distance + weight
                if candidate >= distances.get(neighbor, math.inf):
                    continue
                distances[neighbor] = candidate
                previous[neighbor] = current
                estimate = candidate + distance_meters(neighbor, end)
                heapq.heappush(queue, (estimate, candidate, neighbor))

        if end not in distances:
            self._path_cache[key] = None
            return None
        result = [end]
        while result[-1] != start:
            result.append(previous[result[-1]])
        result.reverse()
        path = tuple(result)
        self._path_cache[key] = path
        return path

    def _add_edge(self, start: Point, end: Point, distance: Optional[float] = None) -> None:
        if start == end:
            return
        weight = distance if distance is not None else distance_meters(start, end)
        self._edges.setdefault(start, []).append((end, weight))
        self._edges.setdefault(end, []).append((start, weight))


class RailNetwork:
    def __init__(self, graphs: dict[LineKey, RailGraph]) -> None:
        self._edges: dict[RailState, list[tuple[RailState, float]]] = {}
        self._path_cache: dict[
            tuple[RailState, RailState], Optional[tuple[Point, ...]]
        ] = {}
        for key, graph in graphs.items():
            for point, neighbors in graph._edges.items():
                state = (key, point)
                self._edges[state] = [
                    ((key, neighbor), weight) for neighbor, weight in neighbors
                ]

    def connect(
        self, first_key: LineKey, first: Point, second_key: LineKey, second: Point
    ) -> None:
        if first_key == second_key:
            return
        first_state = (first_key, first)
        second_state = (second_key, second)
        distance = distance_meters(first, second)
        self._edges[first_state].append((second_state, distance))
        self._edges[second_state].append((first_state, distance))

    def path(
        self, start_key: LineKey, start: Point, end_key: LineKey, end: Point
    ) -> Optional[tuple[Point, ...]]:
        start_state = (start_key, start)
        end_state = (end_key, end)
        key = (start_state, end_state)
        if key in self._path_cache:
            return self._path_cache[key]
        reverse_key = (end_state, start_state)
        if reverse_key in self._path_cache:
            reverse = self._path_cache[reverse_key]
            return None if reverse is None else tuple(reversed(reverse))

        distances = {start_state: 0.0}
        previous: dict[RailState, RailState] = {}
        queue = [(distance_meters(start, end), 0.0, start_state)]
        while queue:
            _, current_distance, current = heapq.heappop(queue)
            if current_distance != distances.get(current):
                continue
            if current == end_state:
                break
            for neighbor, weight in self._edges.get(current, ()):
                candidate = current_distance + weight
                if candidate >= distances.get(neighbor, math.inf):
                    continue
                distances[neighbor] = candidate
                previous[neighbor] = current
                estimate = candidate + distance_meters(neighbor[1], end)
                heapq.heappush(queue, (estimate, candidate, neighbor))

        if end_state not in distances:
            self._path_cache[key] = None
            return None
        states = [end_state]
        while states[-1] != start_state:
            states.append(previous[states[-1]])
        states.reverse()
        path = tuple(state[1] for state in states)
        self._path_cache[key] = path
        return path


class StationMatcher:
    def __init__(
        self,
        graphs: dict[LineKey, RailGraph],
        stations: Iterable[tuple[str, LineKey, list[Point]]],
    ) -> None:
        self._graphs = graphs
        self._matches: dict[Stop, dict[LineKey, Point]] = {}
        self._by_name: dict[str, list[tuple[LineKey, Point]]] = {}
        self._all: list[tuple[LineKey, Point]] = []
        for name, key, points in stations:
            values = [(key, point) for point in points]
            self._by_name.setdefault(normalize_name(name), []).extend(values)
            self._all.extend(values)

    def match(self, stop: Stop) -> dict[LineKey, Point]:
        if stop not in self._matches:
            named = self._by_name.get(normalize_name(stop.name), ())
            matches = self._match_candidates(stop.point, named)
            self._matches[stop] = matches or self._match_candidates(stop.point, self._all)
        return self._matches[stop]

    def _match_candidates(
        self, stop: Point, candidates: Iterable[tuple[LineKey, Point]]
    ) -> dict[LineKey, Point]:
        nearest: dict[LineKey, tuple[Point, float]] = {}
        for key, point in candidates:
            distance = distance_meters(stop, point)
            if distance > STOP_SNAP_METERS:
                continue
            current = nearest.get(key)
            if current is None or distance < current[1]:
                nearest[key] = (point, distance)
        result: dict[LineKey, Point] = {}
        for key, (point, _) in nearest.items():
            node = self._graphs[key].nearest_node(point, STOP_SNAP_METERS)
            if node is not None:
                result[key] = node
        return result


def connect_shared_stations(
    network: RailNetwork,
    graphs: dict[LineKey, RailGraph],
    stations: Iterable[tuple[str, LineKey, list[Point]]],
) -> None:
    by_name: dict[str, list[tuple[LineKey, list[Point]]]] = {}
    for name, key, points in stations:
        by_name.setdefault(normalize_name(name), []).append((key, points))
    for candidates in by_name.values():
        for index, (first_key, first_points) in enumerate(candidates):
            for second_key, second_points in candidates[index + 1 :]:
                if first_key == second_key:
                    continue
                pair = closest_points(first_points, second_points)
                if pair is None or distance_meters(*pair) > STOP_SNAP_METERS:
                    continue
                first = graphs[first_key].nearest_node(pair[0], STOP_SNAP_METERS)
                second = graphs[second_key].nearest_node(pair[1], STOP_SNAP_METERS)
                if first is not None and second is not None:
                    network.connect(first_key, first, second_key, second)


def match_sequence(
    sequence: tuple[str, ...],
    stops: dict[str, Stop],
    graphs: dict[LineKey, RailGraph],
    network: RailNetwork,
    matcher: StationMatcher,
) -> Optional[list[Point]]:
    route: list[Point] = []
    for start_id, end_id in zip(sequence, sequence[1:]):
        start_stop = stops.get(start_id)
        end_stop = stops.get(end_id)
        if start_stop is None or end_stop is None:
            return None
        start_matches = matcher.match(start_stop)
        end_matches = matcher.match(end_stop)
        valid = [
            result
            for key in start_matches.keys() & end_matches.keys()
            if (
                result := validated_path(
                    graphs[key],
                    start_matches[key],
                    end_matches[key],
                    start_stop,
                    end_stop,
                )
            )
            is not None
        ]
        if not valid:
            valid = [
                result
                for start_key, start in start_matches.items()
                for end_key, end in end_matches.items()
                if start_key != end_key
                and (
                    result := validated_network_path(
                        network,
                        start_key,
                        start,
                        end_key,
                        end,
                        start_stop,
                        end_stop,
                    )
                )
                is not None
            ]
        pair_path = select_path(valid)
        if pair_path is None:
            return None
        simplified = simplify_path(pair_path, SIMPLIFY_TOLERANCE_METERS)
        append_path(route, simplified)
    return route if len(route) >= 2 else None


def validated_path(
    graph: RailGraph,
    start: Point,
    end: Point,
    start_stop: Stop,
    end_stop: Stop,
) -> Optional[tuple[float, tuple[Point, ...]]]:
    if start == end:
        return None
    return validate_path(graph.path(start, end), start_stop, end_stop)


def validate_path(
    path: Optional[tuple[Point, ...]], start_stop: Stop, end_stop: Stop
) -> Optional[tuple[float, tuple[Point, ...]]]:
    if path is None:
        return None
    direct = distance_meters(start_stop.point, end_stop.point)
    path_distance = polyline_distance(path)
    if direct <= 0.0 or path_distance > direct * MAXIMUM_PATH_RATIO:
        return None
    return path_distance, path


def validated_network_path(
    network: RailNetwork,
    start_key: LineKey,
    start: Point,
    end_key: LineKey,
    end: Point,
    start_stop: Stop,
    end_stop: Stop,
) -> Optional[tuple[float, tuple[Point, ...]]]:
    path = network.path(start_key, start, end_key, end)
    return validate_path(path, start_stop, end_stop)


def select_path(
    valid: list[tuple[float, tuple[Point, ...]]]
) -> Optional[tuple[Point, ...]]:
    if not valid:
        return None
    valid.sort(key=lambda value: value[0])
    path = valid[0][1]
    if any(not paths_are_close(path, alternative) for _, alternative in valid[1:]):
        return None
    return path


def normalize_name(value: str) -> str:
    normalized = unicodedata.normalize("NFKC", value)
    return "".join(normalized.split()).removesuffix("駅")
