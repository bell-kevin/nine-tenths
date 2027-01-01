#!/usr/bin/env bash
# Pulls every gas station out of OpenStreetMap, one state at a time, and then
# the islands that src/engine/islands.ts lists.
#
#   scripts/data/fetch-stations.sh <work folder> <results folder>
#
# Uses the daily files from download.geofabrik.de, one download after the
# other, because the live Overpass servers ask apps not to lean on them.
# Needs curl, node and osmium-tool. Writes one line per station to
# <results>/UT.jsonl, the corners of those without an address to
# <results>/UT.streets.json and the outlines of military bases to
# <results>/UT.bases.ndjson, and so on. Each download overwrites the one
# before it. STATES="utah:UT" does only that one, and STATES="none" only the islands.
#
# The islands don't have a file each, so theirs are called islands-1.jsonl and so
# on, and islands.mjs works out where each station is. Their towns, which the
# Census list leaves out, go to islands-1.places.ndjson.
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

# Where each file is, and which part of it matters: west,south,east,north. Both
# Virgin Islands and Turks and Caicos are only in the one for all of Central America.
islands="central-america/central-america:-65.2,17.6,-64.2,18.8
central-america/central-america:-72.6,21,-71,22.05
australia-oceania/american-oceania/american-oceania
australia-oceania/palau/palau
australia-oceania/micronesia/micronesia
australia-oceania/marshall-islands/marshall-islands"

fetched=
fetch() {
  if [ "$1" != "$fetched" ]; then
    # On busy days it turns a download away for a few minutes, or lets it run dry.
    curl -sSfL --retry 12 --retry-delay 60 --retry-all-errors --speed-limit 20000 --speed-time 90 -A "open-data-build/1.0" \
      -o "$work/area.osm.pbf" "https://download.geofabrik.de/$1-latest.osm.pbf"
    fetched=$1
  fi
}

# The stations in one file, and the corners of those without an address.
stations() {
  local from=$1 name=$2
  osmium tags-filter --no-progress -O -o "$work/fuel.osm.pbf" "$from" nwr/amenity=fuel
  osmium export --no-progress -O -f geojsonseq -x print_record_separator=false \
    --geometry-types=point,polygon --add-unique-id=type_id -o "$out/$name.jsonl" "$work/fuel.osm.pbf"
  echo "$name $(wc -l < "$out/$name.jsonl")"
  osmium tags-filter --no-progress -O -o "$work/roads.osm.pbf" "$from" \
    w/highway=trunk,primary,secondary,tertiary,unclassified,residential,living_street
  osmium export --no-progress -f geojsonseq -x print_record_separator=false -c "$here/roads.json" \
    --geometry-types=linestring -o - "$work/roads.osm.pbf" | node "$here/streets.mjs" "$out/$name.jsonl" "$out/$name.streets.json"
  osmium tags-filter --no-progress -O -o "$work/bases.osm.pbf" "$from" wr/landuse=military wr/military=base,airfield,naval_base,barracks
  osmium export --no-progress -O -f geojsonseq -x print_record_separator=false \
    --geometry-types=polygon -o "$out/$name.bases.ndjson" "$work/bases.osm.pbf"
}

if [ "$states" != none ]; then
  for pair in $states; do
    state=${pair%%:*}
    fetch "north-america/us/$state/$state"
    stations "$work/area.osm.pbf" "${pair##*:}"
  done
fi

n=0
for island in $islands; do
  n=$((n + 1))
  fetch "${island%%:*}"
  part="$work/area.osm.pbf"
  if [[ $island == *:* ]]; then
    part="$work/part.osm.pbf"
    osmium extract --no-progress -O -b "${island##*:}" -o "$part" "$work/area.osm.pbf"
  fi
  stations "$part" "islands-$n"
  osmium tags-filter --no-progress -O -o "$work/places.osm.pbf" "$part" n/place=city,town,village,suburb
  osmium export --no-progress -O -f geojsonseq -x print_record_separator=false \
    --geometry-types=point -o "$out/islands-$n.places.ndjson" "$work/places.osm.pbf"
done
