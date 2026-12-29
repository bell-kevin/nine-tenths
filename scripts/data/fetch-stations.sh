#!/usr/bin/env bash
# Pulls every gas station out of OpenStreetMap, one state at a time.
#
#   scripts/data/fetch-stations.sh <work folder> <results folder>
#
# Uses the daily state files from download.geofabrik.de, one download after the
# other, because the live Overpass servers ask apps not to lean on them.
# Needs curl, node and osmium-tool. Writes one line per station to
# <results>/UT.jsonl and the corners of those without an address to
# <results>/UT.streets.json, and so on. Each state's download overwrites the one
# before it. STATES="utah:UT" does only that one.
set -euo pipefail
work=${1:?folder for the downloads}
out=${2:?folder for the results}
mkdir -p "$work" "$out"

here=$(cd "$(dirname "$0")" && pwd)

states=${STATES:-"alabama:AL alaska:AK arizona:AZ arkansas:AR california:CA colorado:CO connecticut:CT delaware:DE
district-of-columbia:DC florida:FL georgia:GA hawaii:HI idaho:ID illinois:IL indiana:IN iowa:IA kansas:KS
kentucky:KY louisiana:LA maine:ME maryland:MD massachusetts:MA michigan:MI minnesota:MN mississippi:MS
missouri:MO montana:MT nebraska:NE nevada:NV new-hampshire:NH new-jersey:NJ new-mexico:NM new-york:NY
north-carolina:NC north-dakota:ND ohio:OH oklahoma:OK oregon:OR pennsylvania:PA rhode-island:RI
south-carolina:SC south-dakota:SD tennessee:TN texas:TX utah:UT vermont:VT virginia:VA washington:WA
west-virginia:WV wisconsin:WI wyoming:WY"}

for pair in $states; do
  state=${pair%%:*}
  code=${pair##*:}
  curl -sSfL --retry 4 --retry-delay 15 -A "nine-tenths data build (github.com/bell-kevin/nine-tenths)" \
    -o "$work/state.osm.pbf" "https://download.geofabrik.de/north-america/us/$state/$state-latest.osm.pbf"
  osmium tags-filter --no-progress -O -o "$work/fuel.osm.pbf" "$work/state.osm.pbf" nwr/amenity=fuel
  osmium export --no-progress -O -f geojsonseq -x print_record_separator=false \
    --geometry-types=point,polygon --add-unique-id=type_id -o "$out/$code.jsonl" "$work/fuel.osm.pbf"
  echo "$code $(wc -l < "$out/$code.jsonl")"
  osmium tags-filter --no-progress -O -o "$work/roads.osm.pbf" "$work/state.osm.pbf" \
    w/highway=trunk,primary,secondary,tertiary,unclassified,residential,living_street
  osmium export --no-progress -f geojsonseq -x print_record_separator=false -c "$here/roads.json" \
    --geometry-types=linestring -o - "$work/roads.osm.pbf" | node "$here/streets.mjs" "$out/$code.jsonl" "$out/$code.streets.json"
done
