"""Match public GTFS trip updates to exact static URLs before archive deduplication."""

from __future__ import annotations

import re
from collections.abc import Iterable
from urllib.parse import quote

import feed_catalogs

_ODPT = "https://api-public.odpt.org/api/v4"
_MOBUSTA = "https://ajt-mobusta-gtfs.mcapps.jp"

# Versions refer to both the archive and the trip ID namespace. Not every
# Bus-Vision archive has trip updates (e.g. Toyohashi Railroad and City).
_BUS_VISION = (
    ("loc.bus-vision.jp", "", "ryobi okaden wakayama toyotetsu"),
    ("km.bus-vision.jp", "", "sankobus dentetsu kumabus toshibus"),
    (
        "loc.bus-vision.jp",
        "_v2",
        "chutetsu hakkou wakayamabusnaga niigatakotsu echigokotsu kubikijidosha "
        "kanbaratetsudo ikalliance cjt-bus",
    ),
    (
        "bus-vision.jp",
        "_v2",
        "nagaoka chugokubus ikasabus tomotetsubus kuwana yokkaichi chusei iga "
        "matsusaka ise shima nanki iseshi komono",
    ),
)


def _odpt_update(operator: str, feed: str) -> str:
    return f"{_ODPT}/gtfs/realtime/odpt_{operator}_{feed}_trip_update"


def _operator_updates() -> dict[str, str]:
    result = {
        "http://opendata.sagabus.info/saga-current.zip": "http://opendata.sagabus.info/route.pb",
        "https://okdweb.jcld.jp/gtfs/gtfs.zip": "https://okdweb.jcld.jp/gtfs/realtime/trip_update.bin",
        "https://gtfs-st.busit.jp/api/etajimabus": "https://gtfs-rt.busit.jp/api/Etajimabus/TripUpdates",
        f"{_ODPT}/files/Toei/data/Toei-Train-GTFS.zip": f"{_ODPT}/gtfs/realtime/toei_odpt_train_trip_update",
    }
    for operator, feed, host in (
        ("kochi-tobu-kotsu", "GTFS-Tobutraffic_Localbus", "tobu"),
        ("nangokucity", "GTFS-Nankokucity_Bus", "nankoku-city"),
        ("inotown", "GTFS-Inotown_Loopbus", "ino-town"),
    ):
        static = feed_catalogs.repository_url(operator, feed)
        result[static] = f"https://{host}.kochi-mobility.net/gtfs-rt/TripUpdate.pb"
    # Public ODPT resources not yet paired in Mobility Database.
    for operator, feed in (
        ("HakodateCity", "Alllines"),
        ("UrbanDevelopment_AomoriCity", "AllLines"),
        ("UnoBus", "AllLines"),
    ):
        static = f"{_ODPT}/files/odpt/{operator}/{feed}.zip?date=current"
        result[static] = _odpt_update(operator, feed)
    for host, version, operators in _BUS_VISION:
        for operator in operators.split():
            static = f"https://{host}/gtfs{version}/{operator}/gtfsFeed"
            result[static] = f"https://{host}/realtime/{operator}_trip_update{version}.bin"
    for operator in (8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 52, 53, 54):
        archive = "latest" if operator == 52 else "current_data"
        static = f"{_MOBUSTA}/static/{operator}/{archive}.zip"
        result[static] = f"{_MOBUSTA}/realtime/{operator}/trip_updates.bin"
    return result


# Catalog data becomes a recurring server-side request. Accept complete public
# endpoints, never arbitrary URLs, redirects supplied as parameters or API keys.
_OPERATOR_UPDATES = _operator_updates()
_REPOSITORY_UPDATES = {
    url
    for url in _OPERATOR_UPDATES.values()
    if url.startswith(("https://bus-vision.jp/", "https://km.bus-vision.jp/"))
} | {
    "https://nagai.nolbe.net/buslocation/TripUpdate.pb",
    "https://s3-ajt-mobusta-gtfs.s3.ap-northeast-1.amazonaws.com/realtime/35/trip_updates.bin",
    "https://realtime.gtfs.info/api/trip_update/F23EA2FD-DAB8-4E7D-AC4F-67E482555472",
    "https://gtfs-rt-files.buscatch.jp/owariasahi-city/asapygo/TripUpdates.pb",
}


def _public_update(url: str) -> bool:
    return url in _REPOSITORY_UPDATES or bool(
        re.fullmatch(
            r"https://(?:gtfs-rt-files\.buscatch\.jp/toyama/[A-Za-z0-9_-]+/TripUpdates\.pb"
            r"|realtime\.gtfs\.info/(?:takeyakotsu|tsuchiura|hvshuttle|chita|gruun)/trip_update\.pb)",
            url,
        )
    )


def _mobility_pairs(rows: Iterable[dict]) -> Iterable[tuple[str, str, str, str]]:
    static = {}
    updates = []
    for row in rows:
        if (
            row.get("location.country_code") != "JP"
            or row.get("status", "") not in ("", "active")
            or row.get("urls.authentication_type", "") not in ("", "0")
            or not row.get("id")
            or not row.get("urls.direct_download")
        ):
            continue
        if row.get("data_type") == "gtfs":
            static[row["id"]] = row["urls.direct_download"]
        elif row.get("data_type") == "gtfs_rt" and row.get("entity_type") == "tu":
            updates.append(row)
    for row in updates:
        reference = row.get("static_reference")
        if reference in static:
            yield reference, static[reference], row["id"], row["urls.direct_download"]


def trip_updates(
    repository: dict, transitous: dict, mobility: Iterable[dict] = ()
) -> dict[str, str]:
    """Return candidate pairs; attach each live URL to only one retained archive."""
    result = _OPERATOR_UPDATES.copy()
    for entry in repository.get("body", []):
        if not isinstance(entry, dict) or entry.get("feed_is_discontinued"):
            continue
        organization = entry.get("organization_id")
        feed = entry.get("feed_id")
        realtime = entry.get("real_time")
        if not isinstance(realtime, dict):
            continue
        update = realtime.get("trip_update_url")
        if (
            isinstance(organization, str)
            and isinstance(feed, str)
            and isinstance(update, str)
            and _public_update(update)
        ):
            result[feed_catalogs.repository_url(organization, feed)] = update

    # Transitous uses the same name for a schedule and its RT sources. Require
    # the actual Mobility Database static reference too, not a name-only match.
    names = {
        (source.get("spec", "gtfs"), source["mdb-id"]): source["name"]
        for source in transitous.get("sources", [])
        if isinstance(source, dict)
        and source.get("type") == "mobility-database"
        and source.get("spec", "gtfs") in ("gtfs", "gtfs-rt")
        and isinstance(source.get("mdb-id"), str)
        and isinstance(source.get("name"), str)
        and not source.get("skip")
        and not source.get("url-override")
    }
    for reference, static, update_id, update in _mobility_pairs(mobility):
        odpt = re.fullmatch(
            re.escape(_ODPT) + r"/files/odpt/([A-Za-z0-9_-]+)/([A-Za-z0-9_-]+)\.zip\?date=current",
            static,
        )
        if odpt and update == _odpt_update(*odpt.groups()):
            result[static] = update
        elif result.get(static.removesuffix("?rid=current")) != update:
            continue
        name = names.get(("gtfs", reference))
        if name and name == names.get(("gtfs-rt", update_id)):
            mirror = f"{feed_catalogs.TRANSITOUS_INDEX_URL}jp_{quote(name, safe='')}.gtfs.zip"
            result[mirror] = update
    return result
