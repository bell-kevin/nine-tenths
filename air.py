# Public aerial pictures (USGS, public domain) of places named in air.json, a kilometer across.
import json, math, os, sys, urllib.parse, urllib.request
os.makedirs('out/air3', exist_ok=True); half=float(os.environ.get('HALF','420'))
for p in json.load(open('air.json')):
    dy=half/111320; dx=dy/math.cos(math.radians(p['lat'])); box=f"{p['lng']-dx},{p['lat']-dy},{p['lng']+dx},{p['lat']+dy}"
    q=urllib.parse.urlencode(dict(bbox=box,bboxSR=4326,imageSR=3857,size='1100,1100',format='jpg',f='image'))
    for name,u in [('naip','https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?'),('base','https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?')]:
        try:
            b=urllib.request.urlopen(urllib.request.Request(u+q,headers={'User-Agent':'nine-tenths'}),timeout=60).read()
            if len(b)<15000: print(p['id'],name,'small',len(b),b[:80]); continue
            open(f"out/air3/{p['id']}.jpg",'wb').write(b); print(p['id'],name,len(b)); break
        except Exception as e: print(p['id'],name,e)
