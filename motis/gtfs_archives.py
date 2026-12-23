"""Prepare regional GTFS downloads that aren't distributed as flat UTF-8 ZIPs."""

from __future__ import annotations

import shutil
import tempfile
from io import TextIOWrapper
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

# Count both the bundle contents and the expanded tables of all its subfeeds.
_MAX_EXPANDED = 128 * 1024 * 1024
_TABLES = frozenset(
    {
        "agency",
        "agency_jp",
        "attributions",
        "calendar",
        "calendar_dates",
        "fare_attributes",
        "fare_rules",
        "feed_info",
        "frequencies",
        "office_jp",
        "pattern_jp",
        "routes",
        "routes_jp",
        "shapes",
        "stop_times",
        "stops",
        "transfers",
        "translations",
        "trips",
        "trips_jp",
    }
)


def _check(archive: ZipFile, remaining: int) -> int:
    members = archive.infolist()
    if len(members) > 256:
        raise ValueError("too many ZIP members")
    if len(members) != len(set(archive.namelist())):
        raise ValueError("duplicate ZIP member")
    for member in members:
        name = member.filename
        if name.startswith("/") or "\\" in name or ":" in name or ".." in name.split("/"):
            raise ValueError("unsafe ZIP member path")
        if member.compress_type not in (ZIP_STORED, ZIP_DEFLATED):
            raise ValueError("unsupported ZIP compression")
        remaining -= member.file_size
        if remaining < 0:
            raise ValueError("regional GTFS download expands beyond size limit")
    return remaining


def _utf8(archive: ZipFile, member: ZipInfo) -> bool:
    with archive.open(member) as source:
        with TextIOWrapper(source, encoding="utf-8", newline="") as text:
            try:
                while text.read(65536):
                    pass
            except UnicodeDecodeError:
                return False
    return True


def _feed(path: Path, archive: ZipFile) -> Path:
    # Obama packages the finished gtfs/ alongside several temporary exports.
    roots = {
        directory
        for directory, _, name in (n.rpartition("/") for n in archive.namelist())
        if name in ("agency.txt", "agency.csv")
    }
    if not roots:
        return path  # Let the caller report missing GTFS files.
    if "" in roots:
        root = ""
    else:
        if len(roots) > 1:
            roots = {r for r in roots if r.rpartition("/")[2].lower() == "gtfs"}
        if len(roots) != 1:
            raise ValueError("ambiguous GTFS directories")
        root = roots.pop()

    files: dict[str, ZipInfo] = {}
    cp932 = set()
    for member in archive.infolist():
        directory, _, name = member.filename.rpartition("/")
        if directory != root or member.is_dir():
            continue
        table, _, extension = name.rpartition(".")
        if table in _TABLES and extension in ("txt", "csv"):
            name = f"{table}.txt"
            if not _utf8(archive, member):
                cp932.add(name)
        if name in files:
            raise ValueError(f"duplicate GTFS table {name}")
        files[name] = member

    if not cp932 and all(name == member.filename for name, member in files.items()):
        return path

    with tempfile.NamedTemporaryFile(
        dir=path.parent, suffix=".zip", delete=False
    ) as output:
        with ZipFile(output, "w") as target:
            for name, member in sorted(files.items()):
                info = ZipInfo(name)  # Fixed timestamp for archive hash comparisons.
                info.compress_type = ZIP_DEFLATED
                with archive.open(member) as source, target.open(info, "w") as dest:
                    if name in cp932:
                        with TextIOWrapper(source, encoding="cp932", newline="") as text:
                            while chunk := text.read(65536):
                                dest.write(chunk.encode("utf-8"))
                    else:
                        shutil.copyfileobj(source, dest)
        return Path(output.name)


def normalize(path: Path) -> list[Path]:
    """Return feeds in stable order in the caller's private temporary directory."""
    with ZipFile(path) as archive:
        remaining = _check(archive, _MAX_EXPANDED)
        nested = sorted(n for n in archive.namelist() if n.lower().endswith(".zip"))
        if not nested or "agency.txt" in archive.namelist():
            return [_feed(path, archive)]
        if len(nested) > 32:
            raise ValueError("too many bundled GTFS archives")

        feeds = []
        for name in nested:
            with tempfile.NamedTemporaryFile(
                dir=path.parent, suffix=".zip", delete=False
            ) as output:
                with archive.open(name) as source:
                    shutil.copyfileobj(source, output)
            with ZipFile(output.name) as child:
                remaining = _check(child, remaining)
                if any(n.lower().endswith(".zip") for n in child.namelist()):
                    raise ValueError("GTFS bundle nested more than one level")
                feeds.append(_feed(Path(output.name), child))
        return feeds
