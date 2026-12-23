"""Keep superseded timetables out of MOTIS, including holiday replacements."""

import csv
import io
import shutil
from datetime import date, timedelta
from pathlib import Path
from zipfile import ZipFile, ZipInfo


def _rows(archive: ZipFile, table: str):
    if table in archive.namelist():
        with archive.open(table) as source:
            yield from csv.DictReader(io.TextIOWrapper(source, encoding="utf-8-sig"))


def service_period(path: Path) -> tuple[date, date]:
    with ZipFile(path) as archive:
        start, end = date.max, date.min
        for row in _rows(archive, "calendar.txt"):
            start = min(start, date.fromisoformat(row["start_date"]))
            end = max(end, date.fromisoformat(row["end_date"]))
        for row in _rows(archive, "calendar_dates.txt"):
            if row["exception_type"] == "1":
                day = date.fromisoformat(row["date"])
                start, end = min(start, day), max(end, day)
        info = next(_rows(archive, "feed_info.txt"), {})
        if info.get("feed_start_date"):
            start = max(start, date.fromisoformat(info["feed_start_date"]))
        if info.get("feed_end_date"):
            end = min(end, date.fromisoformat(info["feed_end_date"]))
        if end < start or not next(_rows(archive, "trips.txt"), None):
            raise ValueError("no scheduled service")
        return start, end


def exclude_period(path: Path, start: date, end: date) -> None:
    """Remove additions and suppress regular service during a replacement edition."""
    table = "calendar_dates.txt"
    first, last = start.strftime("%Y%m%d"), end.strftime("%Y%m%d")
    updated = path.with_suffix(".tmp")
    with ZipFile(path) as archive, ZipFile(updated, "w") as target:
        for member in archive.infolist():
            if member.filename != table:
                info = ZipInfo(member.filename, member.date_time)
                info.compress_type = member.compress_type
                with archive.open(member) as source, target.open(info, "w") as dest:
                    shutil.copyfileobj(source, dest)
        with target.open(ZipInfo(table), "w") as raw:
            with io.TextIOWrapper(raw, encoding="utf-8", newline="") as text:
                writer = csv.writer(text)
                writer.writerow(("service_id", "date", "exception_type"))
                for row in _rows(archive, table):
                    if not first <= row["date"] <= last:
                        writer.writerow((row["service_id"], row["date"], row["exception_type"]))
                for row in _rows(archive, "calendar.txt"):
                    day = max(start, date.fromisoformat(row["start_date"]))
                    until = min(end, date.fromisoformat(row["end_date"]))
                    while day <= until:
                        writer.writerow((row["service_id"], day.strftime("%Y%m%d"), "2"))
                        day += timedelta(days=1)
    updated.replace(path)
