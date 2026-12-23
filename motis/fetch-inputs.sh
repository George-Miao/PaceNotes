#!/usr/bin/env bash
set -euo pipefail

readonly MLIT_RAIL_URL="https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-25/N02-25_GML.zip"

python3 /usr/local/lib/motis/prepare_feeds.py \
  --config config.yml \
  --output .
wget --https-only --output-document=N02-25_GML.zip "$MLIT_RAIL_URL"

for archive in ./*.gtfs.zip; do
  unzip -tq "$archive"
  file_list="${archive}.files"
  unzip -Z1 "$archive" > "$file_list"
  for name in agency.txt routes.txt stops.txt stop_times.txt trips.txt; do
    grep -Fxq "$name" "$file_list"
  done
  if ! grep -Fxq calendar.txt "$file_list" && ! grep -Fxq calendar_dates.txt "$file_list"; then
    echo "$archive has no GTFS service calendar" >&2
    exit 1
  fi
  rm "$file_list"
done
unzip -tq N02-25_GML.zip
unzip -Z1 N02-25_GML.zip > N02-25_GML.zip.files
grep -q '/UTF-8/N02-25_RailroadSection.geojson$' N02-25_GML.zip.files
grep -q '/UTF-8/N02-25_Station.geojson$' N02-25_GML.zip.files
rm N02-25_GML.zip.files

sha256sum N02-25_GML.zip ./*.gtfs.zip > input-sha256.txt
