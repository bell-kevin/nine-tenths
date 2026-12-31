import sys; sys.path.insert(0, "cameras")
from pictures import get
for u in ("https://www.trimarc.org/robots.txt","https://more.achdidaho.org/robots.txt","https://www.trimarc.org/images/milestone/CCTV_05_71_0103.jpg","https://goky.ky.gov/robots.txt","https://goky.ky.gov/","https://maps.kytc.ky.gov/robots.txt","https://chart.maryland.gov/robots.txt"):
    try: b, h = get(u, timeout=12); print("##", u, h.get("Content-Type"), len(b), b[:600] if "text" in str(h.get("Content-Type")) else "")
    except Exception as e: print("##", u, e)
