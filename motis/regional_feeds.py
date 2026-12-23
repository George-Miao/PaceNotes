"""Public fixed schedules outside the national catalogs, ordered by region."""

from pathlib import Path

from feed_catalogs import Feed


# Prefer rolling publisher URLs. Dated releases are checked against their
# service calendars during import, not selected by ZIP timestamp.
_DIRECT = {
    "tobetsu": "https://www.town.tobetsu.hokkaido.jp/img/bus_gtfs.zip",
    "misawa": "https://www.city.misawa.lg.jp/index.cfm/22,45535,c,html/45535/20260401.zip",
    "nishiwaga": "https://mc.bus-vision.jp/gtfs/nishiwaga/gtfsFeed",
    "tomiya": "https://miyagi.dataeye.jp/resource_download/32585",
    "taiwa": "https://miyagi.dataeye.jp/resource_download/32881",
    "ishinomaki": "https://miyagi.dataeye.jp/resource_download/32660",
    "akita-chuo": "https://ajt-mobusta-gtfs.mcapps.jp/static/52/latest.zip",
    "oga": "https://www.city.oga.akita.jp/material/files/group/2/bus-ogacity-2.zip",
    **{
        f"akita-{name}": f"https://www.akita-bus.or.jp/~akita-gtfs/{name}.zip"
        for name in (
            "bus-shuhokubus20261101",
            "ugo-bus-jp_20261001",
            "gtfs-kazunoshi20261001",
            "bus-akitacity",
            "bus-katagamicity",
            "bus-yurihonjyocity",
            "bus-daisencity-03",
            "bus-city-yuzawa01",
            "bus-city-yuzawa02",
            "ShinseiTaxi_Noriai",
            "SenshuTaxi_Noriai",
            "YuzawaTaxi_Noriai",
            "YuzawaCity_Bus(DaimonLine)",
        )
    },
    "inashiki": "https://www.city.inashiki.lg.jp/opendata_download.php?code=70",
    "sano": "https://www.city.sano.lg.jp/material/files/group/103/260401_133.zip",
    "kiryu": "https://www.city.kiryu.lg.jp/_res/common/opendata/1014528/kiryu_orihime_gtfs.zip",
    "fujioka": "https://www.city.fujioka.gunma.jp/material/files/group/9/rosenbus_gtfsdata_20261001.zip",
    "minakami": "https://www.town.minakami.gunma.jp/politics/06gyousei/koutsuu/files/GTFS20261210.zip",
    "numata": "https://www.city.numata.gunma.jp/_res/projects/default_project/_page_/001/013/089/gtfs20260218.zip",
    "shimonita": "https://www.town.shimonita.lg.jp/shimonita-bus/m01/gtfs.20260401shimonita.zip",
    "saitama-bus": "https://opendata.pref.saitama.lg.jp/resource_download/4797",
    "saitama-taxi": "https://opendata.pref.saitama.lg.jp/resource_download/6357",
    "kumagaya": "https://opendata.pref.saitama.lg.jp/resource_download/3194",
    "kasukabe": "https://opendata.pref.saitama.lg.jp/resource_download/6515",
    "honjo": "https://opendata.pref.saitama.lg.jp/resource_download/1684",
    "chichibu": "https://opendata.pref.saitama.lg.jp/resource_download/8489",
    "chii-bus": "https://gtfs-jp.buskita.com/fxc/gtfs.zip",
    "itabashi": "https://www.city.itabashi.tokyo.jp/_res/projects/default_project/_page_/001/006/732/rinringo_gtfs_20260803.zip",
    "fujikyu-shonan": "https://gtfs-jp.buskita.com/fmo_shonan/gtfs.zip",
    "yokohama-kosuzume": "https://www.city.yokohama.lg.jp/kurashi/machizukuri-kankyo/kotsu/chiikikokyo/huyasu/odekake/torikumitiku/kosuzume-bus.files/0064_20260513.zip",
    "niigata-ward": "https://www.city.niigata.lg.jp/shisei/seisaku/it/open-data/opendata-kankou/od-busgtfsjp.files/20261005_kubus-niigatacity-niigata-jp.zip",
    "niigata-community": "https://www.city.niigata.lg.jp/shisei/seisaku/it/open-data/opendata-kankou/od-busgtfsjp.files/20261201_bus-niigatacity-niigata-jp.zip",
    "niigatakotsu": "https://loc.bus-vision.jp/gtfs_v2/niigatakotsu/gtfsFeed",
    "echigokotsu": "https://loc.bus-vision.jp/gtfs_v2/echigokotsu/gtfsFeed",
    "kubikijidosha": "https://loc.bus-vision.jp/gtfs_v2/kubikijidosha/gtfsFeed",
    "ikalliance": "https://loc.bus-vision.jp/gtfs_v2/ikalliance/gtfsFeed",
    "cjt-bus": "https://loc.bus-vision.jp/gtfs_v2/cjt-bus/gtfsFeed",
    "toyohashi-rail": "https://loc.bus-vision.jp/gtfs_v2/toyohashitetsudo/gtfsFeed",
    "toyohashi-city": "https://loc.bus-vision.jp/gtfs_v2/toyohashishi/gtfsFeed",
    "nagaoka": "https://bus-vision.jp/gtfs_v2/nagaoka/gtfsFeed",
    "nagaoka-06": "https://www.city.nagaoka.niigata.jp/shisei/cate10/file/gtfs-06.zip",
    "nagaoka-07": "https://www.city.nagaoka.niigata.jp/shisei/cate10/file/gtfs-07.zip",
    "nagaoka-08": "https://www.city.nagaoka.niigata.jp/shisei/cate10/file/gtfs-08.zip",
    "nagaoka-09": "https://www.city.nagaoka.niigata.jp/shisei/cate10/file/gtfs-09.zip",
    "nagaoka-10": "https://www.city.nagaoka.niigata.jp/shisei/cate10/file/gtfs-10.zip",
    "kanazawa-flat": "https://catalog-data.city.kanazawa.ishikawa.jp/dataset/1196beb4-f9f9-463c-9723-5b38d8127425/resource/9636cac5-1449-4656-893b-ec98d834eb23/download/flatbus20260401.zip",
    "kahoku-city": "https://www.city.kahoku.lg.jp/001/116/117/d000198_d/fil/GTFS-JP_R8kahokusiei.zip",
    "kahoku-welfare": "https://www.city.kahoku.lg.jp/001/116/117/d000198_d/fil/GTFS-JP_R8kahokufukushi.zip",
    "tsuruga": "https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/tsuruga_bus.zip",
    "ono": "https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/onoshiei_bus.zip",
    "katsuyama": "https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/gtfs_katsuyamashi.zip",
    "echizen-city": "https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/echizensi_bus.zip",
    "sakai": "https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/sakaisi_bus.zip",
    "ikeda": "https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/gtfs_fukui_ikedacho_com.zip",
    "echizen-town": "https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/gtfs_echizenchou_com.zip",
    "eiheiji": "https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/eiheiji_bus.zip",
    "mihama": "https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/mihama_bus.zip",
    "wakasa": "https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/wakasa_bus.zip",
    "keifuku": "https://www.pref.fukui.lg.jp/doc/dx-suishin/opendata/gtfs_jp_d/fil/keifuku_bus.zip",
    "fujikyu": "https://gtfs-jp.buskita.com/fjb/gtfs.zip",
    "fujikyu-gotemba": "https://gtfs-jp.buskita.com/fmo/gtfs.zip",
    "gifu": "https://gifu-opendata.pref.gifu.lg.jp/dataset/3d24be7e-7355-4114-a2b0-86402ea7ee8a/resource/bc42293b-0cd9-4bdc-8761-a1e1aa129052/download/gifu_city_20260401.zip",
    "yaizu": "https://opendata.pref.shizuoka.jp/dataset/8091/resource/105423/Yaizushi-GTFS-JP.zip",
    "mishima": "https://opendata.pref.shizuoka.jp/dataset/8895/resource/107451/%E4%B8%89%E5%B3%B6%E5%B8%82GTFS20260921.zip",
    "kikugawa": "https://opendata.pref.shizuoka.jp/dataset/fuji-942/resource/105743/gtfs_%E8%8F%8A%E5%B7%9D%E5%B8%82%E3%82%B3%E3%83%9F%E3%83%A5%E3%83%8B%E3%83%86%E3%82%A3%E3%83%90%E3%82%B92026_4_1.zip",
    "fukuroi": "https://www.city.fukuroi.shizuoka.jp/material/files/group/8/20260313_GTFSJP3.zip",
    "toyotetsu": "https://loc.bus-vision.jp/gtfs/toyotetsu/gtfsFeed",
    "gamagori": "https://opendata-east-mikawa.jp/node/3096/download",
    "shinshiro": "https://opendata-east-mikawa.jp/node/3024/download",
    "tahara": "https://opendata-east-mikawa.jp/node/3025/download",
    "toyokawa": "https://opendata-east-mikawa.jp/node/1784/download",
    "ichinomiya": "https://www.city.ichinomiya.aichi.jp/_res/projects/default_project/_page_/001/029/389/GTFS20261001.zip",
    "komaki": "https://www.city.komaki.aichi.jp/material/files/group/88/gtfs20260401part1.zip",
    "obu": "https://www.city.obu.aichi.jp/_res/projects/default_project/_page_/001/017/133/obu-gtfs_20261020.zip",
    "kariya": "https://www.city.kariya.lg.jp/_res/projects/default_project/_page_/001/007/323/232106_bus_gtfs/232106_bus_gtfs_20260401.zip",
    "tsushima": "https://www.city.tsushima.lg.jp/kurashi/koutsuudourokasen/koutsuu/fureaibus/bus-opendata.files/gtfs_tsushima_com20251222.zip",
    "kisosaki": "https://www.town.kisosaki.lg.jp/cmsfiles/contents/0000001/1461/GTFS20251001.zip",
    "iseshi": "https://bus-vision.jp/gtfs_v2/iseshi/gtfsFeed",
    "komono": "https://bus-vision.jp/gtfs_v2/komono/gtfsFeed",
    "daito": "https://www.city.daito.lg.jp/uploaded/attachment/41955.zip",
    "wakayama": "https://loc.bus-vision.jp/gtfs/wakayama/gtfsFeed",
    "wakayama-naga": "https://loc.bus-vision.jp/gtfs_v2/wakayamabusnaga/gtfsFeed",
    "hashimoto": "https://www.city.hashimoto.lg.jp/material/files/group/72/hashimoto_gtfsjp.zip",
    "matsue": "https://matsuekk.rgr.jp/wp-content/uploads/2026/10/GTFS1101-2.zip",
    "matsue-holiday": "https://matsue-bus.jp/wp-content/uploads/2026/12/GTFS20261230.zip",
    "ryobi": "https://loc.bus-vision.jp/gtfs/ryobi/gtfsFeed",
    "okaden": "https://loc.bus-vision.jp/gtfs/okaden/gtfsFeed",
    "chutetsu": "https://loc.bus-vision.jp/gtfs_v2/chutetsu/gtfsFeed",
    "hakko": "https://loc.bus-vision.jp/gtfs_v2/hakkou/gtfsFeed",
    "okayama-tram": "https://okdweb.jcld.jp/gtfs/gtfs.zip",
    "geiyo-bus": "https://www.geiyo.co.jp/upload/files/gtfs/GTFS-JPgeiyobus.zip",
    "iwakuni": "https://yamaguchi-opendata.jp/ckan/dataset/2dbaeb43-5134-4880-90a3-62870504f1d3/resource/bac76226-a946-466f-a94c-d61dcb6ab0dc/download/352080_gtfs-jp.zip.zip",
    "hikari": "https://yamaguchi-opendata.jp/ckan/dataset/db885818-b1bd-4848-986f-45119e8acb31/resource/69f536aa-4a3f-452d-baed-18e43cddda39/download/hikari_gtf_20261126.zip",
    "shikoku-kotsu": "https://yonkoh.co.jp/gtfs/gtfs.zip",
    "kotoden": "https://www.kotoden.co.jp/publichtm/gtfs/gtfsdata/gtfs_kd.zip",
    "kotoden-bus": "https://www.kotoden.co.jp/publichtm/gtfs/gtfsdata/latest/gtfs_kb.zip",
    "sanuki": "https://opendata.pref.kagawa.lg.jp/dataset/693/resource/16118/gtfs_2025v1.zip",
    "fukuoka-ferry": "https://www.city.fukuoka.lg.jp/kowan/kyakusen/shisei/documents/data.zip",
    "saga": "http://opendata.sagabus.info/saga-current.zip",
}

# Only these public municipal downloads have redistributable copies in the image build.
SNAPSHOTS = {
    _DIRECT[name]: Path(__file__).with_name("snapshots") / f"{name}.zip"
    for name in (
        "saitama-bus", "saitama-taxi", "kumagaya", "kasukabe", "honjo",
        "chichibu", "komaki", "obu", "kariya", "tsushima",
    )
}

_ODPT = (
    "Shimoden/Shimoden_GTFS_Static",
    "UnoBus/AllLines",
    "HakodateCity/Alllines",
    "KochiPref/akicitygenkibus",
    "KochiPref/hidakavillagebus",
    "KochiPref/niyodogawacitizenbus",
    "KochiPref/konancitybus",
    "KochiPref/kamicitydemandbus",
    "KochiPref/kamicitybus",
    "SukumoCity/sukumocityferry",
    "SukumoCity/yurubus",
    "SukumoCity/hanabus",
    "KochiPref/tanotownbus",
    "KochiPref/shimantotownbus",
    "KochiPref/shimantocitybus",
    "KochiPref/miharavillagebus",
    "KochiPref/prefferry",
    "KochiPref/tsunotownbus",
    "KochiPref/motoyamatownbus",
    "KochiPref/yasudatownbus",
    "KochiPref/murotocitybus",
    "KochiPref/tosashimizucitybus",
)


def regional_feeds() -> list[Feed]:
    feeds = [
        Feed("Regional", name, url, f"jp_regional-{name}.gtfs.zip")
        for name, url in _DIRECT.items()
    ]
    for name in _ODPT:
        feeds.append(
            Feed(
                "ODPT",
                name,
                f"https://api-public.odpt.org/api/v4/files/odpt/{name}.zip?date=current",
                f"jp_odpt-{name.replace('/', '-')}.gtfs.zip",
            )
        )
    return feeds
