# find.py <fuel.geojsonseq> <mil.geojsonseq> <state> <out dir>: stations on or next to military land, and what to cut out around each
import json, re, sys
from shapely.geometry import shape, Point, mapping
from shapely.ops import unary_union
from shapely.strtree import STRtree
import math
fuel, mil, state, out = sys.argv[1:]
EX = re.compile(r"aafes|exchange|\bnex\b|\bmcx\b|\bcgx\b|navy|naval|marine corps|\barmy\b|air force|\bafb\b|military|commissary|coast guard|shoppette|^express$|\bbase\b|^fort |^camp |\bjoint\b|\bguard\b", re.I)
CLUB = re.compile(r"costco|sam'?s ?club|sam’s ?club|^bj|wholesale|\bclub\b|member|pricesmart", re.I)
polys, tags = [], []
for line in open(mil):
    f = json.loads(line)
    try: g = shape(f['geometry'])
    except Exception: continue
    if not g.is_valid: g = g.buffer(0)
    polys.append(g); tags.append((f['id'], f['properties']))
tree = STRtree(polys)
M = 111320.0
cands, clubs, cuts, e0, keys = [], [], [], [], {}
for line in open(fuel):
    f = json.loads(line); t = f['properties']
    if t.get('amenity') != 'fuel': continue
    g = shape(f['geometry']); b = g.bounds; lng, lat = (b[0]+b[2])/2, (b[1]+b[3])/2; p = Point(lng, lat)
    words = ' '.join(str(t.get(k, '')) for k in ('name', 'brand', 'operator'))
    if any(CLUB.search(str(t.get(k, ''))) for k in ('name', 'brand', 'operator')) or 'membership' in t:
        clubs.append({'id': f['id'], 'lat': lat, 'lng': lng, 'state': state, 'tags': t})
    for k in t:
        if k.startswith('fuel:'): keys[k + '=' + str(t[k])[:30]] = keys.get(k + '=' + str(t[k])[:30], 0) + 1
    if any(re.search(r'ethanol|e0\b|recreation|marine|clear', k + '=' + str(v), re.I) for k, v in t.items() if k.startswith('fuel') or k in ('description', 'note', 'website:fuel')): e0.append({'id': f['id'], 'lat': lat, 'lng': lng, 'state': state, 'tags': t})
    near = []
    for i in tree.query(p.buffer(0.004)):
        g2 = polys[i]; inside = g2.contains(p)
        d = (g2.boundary.distance(p) if inside else g2.distance(p)) * M
        if inside or d < 250: near.append({'id': tags[i][0], 'tags': tags[i][1], 'inside': inside, 'edge_m': round(d), 'km2': round(g2.area * M * M * math.cos(math.radians(lat)) / 1e6, 3), 'i': int(i)})
    inside = [n for n in near if n['inside']]
    if not near and not EX.search(words) and t.get('access') not in ('military', 'permit'): continue
    c = {'id': f['id'], 'lat': round(lat, 6), 'lng': round(lng, 6), 'state': state, 'tags': t, 'near': near}
    cands.append(c)
    area = [p.buffer(0.012)] + [polys[n['i']].buffer(0.002).simplify(0.0005) for n in near if n['km2'] < 1500]
    u = unary_union(area).simplify(0.0005)
    cuts.append({'output': f"{state}-{f['id']}.osm.pbf", 'u': u})
json.dump(cands, open(f'{out}/{state}.cands.json', 'w')); json.dump(clubs, open(f'{out}/{state}.clubs.json', 'w'))
u = unary_union([c['u'] for c in cuts]).simplify(0.0003).buffer(0) if cuts else None
def ring(r): return [[round(x, 5), round(y, 5)] for x, y in r.coords]
if u is not None:
    ps = list(u.geoms) if u.geom_type == 'MultiPolygon' else [u]
    json.dump({'type': 'FeatureCollection', 'features': [{'type': 'Feature', 'properties': {}, 'geometry': {'type': 'MultiPolygon', 'coordinates': [[ring(q.exterior)] for q in ps]}}]}, open('cut.geojson', 'w'))
n = len(cuts)
json.dump({'e0': e0, 'keys': keys}, open(f'{out}/{state}.e0.json', 'w'))
used = {n['id'] for c in cands for n in c['near']}
with open(f'{out}/{state}.bases.jsonl', 'w') as o:
    for g, (i, t) in zip(polys, tags):
        if i in used: o.write(json.dumps({'id': i, 'tags': t, 'geometry': mapping(g.simplify(0.00005))}) + '\n')
print(state, len(polys), 'military areas', len(cands), 'stations near', sum(any(n['inside'] for n in c['near']) for c in cands), 'on one', len(clubs), 'clubs', n, 'cuts')
