set -uo pipefail
mkdir -p out/near d; exec > >(tee out/log-$1.txt) 2>&1
for pair in $STATES; do
  s=${pair%%:*}; n=${pair##*:}; rm -f cut.geojson; T=$(date +%s)
  curl -sSfL --retry 12 --retry-delay 30 --retry-connrefused -A "open-data-build/1.0" -o d/a.osm.pbf "https://download.geofabrik.de/$s-latest.osm.pbf" || { echo "$n FAILED"; continue; }; echo "$n $(stat -c %s d/a.osm.pbf) bytes in $(($(date +%s)-T)) s"
  osmium tags-filter --no-progress -O -o d/fuel.osm.pbf d/a.osm.pbf nwr/amenity=fuel
  osmium export --no-progress -O -f geojsonseq -x print_record_separator=false --geometry-types=point,polygon --add-unique-id=type_id -o d/fuel.jsonl d/fuel.osm.pbf
  osmium tags-filter --no-progress -O -o d/mil.osm.pbf d/a.osm.pbf wr/landuse=military wr/military
  osmium export --no-progress -O -f geojsonseq -x print_record_separator=false --geometry-types=polygon --add-unique-id=type_id -o d/mil.jsonl d/mil.osm.pbf
  python3 find.py d/fuel.jsonl d/mil.jsonl $n out || continue
  osmium tags-filter --no-progress -O -o d/roads.osm.pbf d/a.osm.pbf w/highway=motorway,motorway_link,trunk,trunk_link,primary,primary_link,secondary,secondary_link,tertiary,tertiary_link,unclassified,residential,living_street,service,road
  [ -f cut.geojson ] && osmium extract --no-progress -O -s complete_ways -p cut.geojson -o out/near/$n.osm.pbf d/roads.osm.pbf
  echo "$n done $(du -sh out | cut -f1) $(date -u +%H:%M) $(free -m | awk 'NR==2{print $7}') MB free, $(df -m . | awk 'NR==2{print $4}') MB disk"
  ( git add -f out; git commit -qm "[results] $n"; for i in 1 2 3 4; do git pull -q --rebase -X theirs origin look && git push -q origin HEAD:look && break; sleep 3; done ) > /dev/null 2>&1
done
