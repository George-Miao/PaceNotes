import math
from typing import Iterable, Optional

Point = tuple[float, float]

EARTH_RADIUS_METERS = 6_371_000.0
PARALLEL_PATH_TOLERANCE_METERS = 100.0


def simplify_path(points: Iterable[Point], tolerance: float) -> list[Point]:
    path = list(points)
    if len(path) <= 2:
        return path
    keep = {0, len(path) - 1}
    pending = [(0, len(path) - 1)]
    while pending:
        start, end = pending.pop()
        furthest_index = -1
        furthest_distance = 0.0
        for index in range(start + 1, end):
            distance = segment_distance_meters(path[index], path[start], path[end])
            if distance > furthest_distance:
                furthest_index = index
                furthest_distance = distance
        if furthest_index >= 0 and furthest_distance > tolerance:
            keep.add(furthest_index)
            pending.append((start, furthest_index))
            pending.append((furthest_index, end))
    return [point for index, point in enumerate(path) if index in keep]


def paths_are_close(first: tuple[Point, ...], second: tuple[Point, ...]) -> bool:
    return path_is_close(first, second) and path_is_close(second, first)


def path_is_close(source: tuple[Point, ...], target: tuple[Point, ...]) -> bool:
    step = max(1, len(source) // 64)
    samples = [*source[::step], source[-1]]
    return all(
        point_path_distance(point, target) <= PARALLEL_PATH_TOLERANCE_METERS
        for point in samples
    )


def point_path_distance(point: Point, path: tuple[Point, ...]) -> float:
    return min(
        segment_distance_meters(point, start, end)
        for start, end in zip(path, path[1:])
    )


def segment_distance_meters(point: Point, start: Point, end: Point) -> float:
    latitude = math.radians((start[1] + end[1] + point[1]) / 3.0)
    scale_x = EARTH_RADIUS_METERS * math.cos(latitude) * math.pi / 180.0
    scale_y = EARTH_RADIUS_METERS * math.pi / 180.0
    end_x = (end[0] - start[0]) * scale_x
    end_y = (end[1] - start[1]) * scale_y
    point_x = (point[0] - start[0]) * scale_x
    point_y = (point[1] - start[1]) * scale_y
    length_squared = end_x * end_x + end_y * end_y
    if length_squared == 0.0:
        return math.hypot(point_x, point_y)
    ratio = max(0.0, min(1.0, (point_x * end_x + point_y * end_y) / length_squared))
    return math.hypot(point_x - ratio * end_x, point_y - ratio * end_y)


def append_path(target: list[Point], points: Iterable[Point]) -> None:
    for point in points:
        if not target or target[-1] != point:
            target.append(point)


def polyline_distance(points: Iterable[Point]) -> float:
    total = 0.0
    previous: Optional[Point] = None
    for point in points:
        if previous is not None:
            total += distance_meters(previous, point)
        previous = point
    return total


def distance_meters(start: Point, end: Point) -> float:
    longitude_1, latitude_1 = map(math.radians, start)
    longitude_2, latitude_2 = map(math.radians, end)
    latitude_delta = latitude_2 - latitude_1
    longitude_delta = longitude_2 - longitude_1
    value = (
        math.sin(latitude_delta / 2.0) ** 2
        + math.cos(latitude_1)
        * math.cos(latitude_2)
        * math.sin(longitude_delta / 2.0) ** 2
    )
    return EARTH_RADIUS_METERS * 2.0 * math.atan2(math.sqrt(value), math.sqrt(1.0 - value))


def closest_points(
    first: Iterable[Point], second: Iterable[Point]
) -> Optional[tuple[Point, Point]]:
    closest: Optional[tuple[Point, Point]] = None
    closest_distance = math.inf
    for first_point in first:
        for second_point in second:
            distance = distance_meters(first_point, second_point)
            if distance < closest_distance:
                closest = first_point, second_point
                closest_distance = distance
    return closest
