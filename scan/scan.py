"""Looks for price-like numbers in camera pictures. Prints numbers and brand words only, keeps no picture."""
import re,sys,json,time,urllib.request,cv2,numpy as np
from rapidocr_onnxruntime import RapidOCR
ocr=RapidOCR(); ocr.text_score=0.2; ocr.text_detector.postprocess_op.thresh=0.2; ocr.text_detector.postprocess_op.box_thresh=0.3
PRICE=re.compile(r'^\D{0,2}([2-6][.,:]?\d[.,:]?\d(?:[\d.,]{0,8}))\D{0,2}$')
BRAND=re.compile(r'averi|maver|sinc|incla|evron|chev|sincl|exxon|shell|texac|conoc|phill|smith|costco|holiday|speedw|eleven|love|pilot|flying|tesor|sunoc|harmon|walmart|regular|unlead|diesel|cash|credit|marathon|mobil|citgo|gulf|circle|sheetz|getgo|kroger|valero|speedway|costc|olida|elf.?serv|gas\b|fuel|cat.?scale',re.I)
def scan(im,scale=4):
    h,w=im.shape[:2]; out=[]
    tw,th=min(w,240*max(1,w//960)),min(h,160*max(1,w//960))
    xs=list(range(0,max(1,w-tw+1),tw-60)); ys=list(range(0,max(1,h-th+1),th-45))
    if xs[-1]+tw<w: xs.append(w-tw)
    if ys[-1]+th<h: ys.append(h-th)
    for y in ys:
        for x in xs:
            t=cv2.resize(im[y:y+th,x:x+tw],None,fx=scale,fy=scale,interpolation=cv2.INTER_CUBIC)
            r,_=ocr(t)
            for box,txt,s in r or []:
                b=np.array(box)/scale+[x,y]; out.append((txt,float(s),b))
    seen=[];
    for txt,s,b in sorted(out,key=lambda o:-o[1]):
        c=b.mean(0)
        if any(np.hypot(*(c-q))<8 for q in [k[2].mean(0) for k in seen]): continue
        seen.append((txt,s,b))
    p=[];br=[]
    for txt,s,b in seen:
        u=txt.replace(' ','').replace('O','0').replace('o','0').replace('l','1').replace('I','1')
        m=PRICE.match(u); hh=np.linalg.norm(b[0]-b[3])
        if m and s>0.3: p.append([''.join(m.groups()),round(s,2),*[int(v) for v in b.mean(0)],round(float(hh),1)])
        elif BRAND.search(txt): br.append([BRAND.search(txt)[0].lower(),*[int(v) for v in b.mean(0)]])
    return p,br
if __name__=='__main__':
    if sys.argv[1]=='local':
        for f in sys.argv[2:]:
            im=cv2.imread(f); im=im[30:570] if im.shape[0]==600 else im; t=time.time(); print(f.split('/')[-1],*scan(im[:522]),round(time.time()-t,1))
    else:
        L=json.load(open(sys.argv[2])); k,n=int(sys.argv[3]),int(sys.argv[4])
        for i,o in enumerate(L):
            if i%n!=k: continue
            t=time.time()
            try:
                q=urllib.request.Request(o['url'],headers={'User-Agent':'gas-price-sign-reader/1.0'})
                im=cv2.imdecode(np.frombuffer(urllib.request.urlopen(q,timeout=30).read(9000000),np.uint8),1)
                if im is None: raise ValueError('no picture')
                h,w=im.shape[:2]; print('SCAN',json.dumps([o['id'],[w,h],*scan(im, 4 if w<1900 else 2)]),flush=True)
            except Exception as e: print('SCAN',json.dumps([o['id'],type(e).__name__+' '+str(e)[:60]]),flush=True)
            time.sleep(max(0,3-(time.time()-t)))
