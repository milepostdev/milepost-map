"""Builds data/places.json. Usage: build_places.py RAW_DIR DATA_DIR
Crossings: Federal Railroad Administration inventory. Bridges: National Bridge Inventory. City limits: Census.
Exits: OpenStreetMap. Rest areas and chain stations: Colorado Department of Transportation."""
import json,gzip,glob,csv,re,sys,collections as C
from math import cos,radians,hypot
import numpy as np, shapely
from shapely.geometry import LineString,Point,shape
import shapefile,zipfile,io
RAW,DATA=sys.argv[1:3];KY=68.99;kx=lambda la:cos(radians(la))*69.172
H=json.load(open(DATA+'/highways.json'))['lines']
# every road: name, kind, points, miles
roads=[(l['n'],l.get('a',[]),True,l['p']) for l in H];seen=set()
for f in glob.glob(DATA+'/t/*.json'):
    t=json.load(open(f))
    for L in t['lines']:
        if L[0] in seen: continue
        seen.add(L[0]);p=L[3];X,Y=p[0],p[1];q=[(X/1e5,Y/1e5)]
        for i in range(2,len(p),2): X+=p[i];Y+=p[i+1];q.append((X/1e5,Y/1e5))
        roads.append((t['names'][L[1]],[],False,q))
K=kx(39);geo=[LineString([(a[0]*K,a[1]*KY) for a in r[3]]) for r in roads];tree=shapely.STRtree(geo)
words=lambda s:set(re.findall(r'[A-Z]+|\d+',re.sub(r'\b(COUNTY ROAD|CO RD|CNTY RD|CR|RD|ROAD|ST|STREET|AVE|AVENUE|LN|LANE|DR|DRIVE|BLVD|HWY|HIGHWAY|US|SH|CO|N|S|E|W)\b',' ',s.upper())))
def snap(lo,la,name='',want=None,far=.05):
    pt=Point(lo*K,la*KY);best=None;w=words(name)
    for i in tree.query(pt,'dwithin',far):
        n,a,h,_=roads[i]
        d=geo[i].distance(pt);s=d
        if want: s+=0 if n==want else .2
        elif w and w&words(n+' '+' '.join(x[2] for x in a)): s-=.03
        if best is None or s<best[0]: best=(s,i,d)
    return best
out={}
# ---- crossings
def title(s): return re.sub(r'\b(Bnsf|Uprr|Rr|Us|Cr|Nb|Sb|Eb|Wb|Ml|Sh)\b',lambda m:m[0].upper(),re.sub(r"(\d)(St|Nd|Rd|Th)\b",lambda m:m[1]+m[2].lower(),' '.join(s.split()).title().replace("'S","'s")))
def rail(s): return re.sub(r',? (Incorporated|Llc|L C|Railroad Company|Railway Company)$','',title(s)).replace(' --',',').replace('Regional Transit District- Commuter','RTD commuter rail').replace('Regional Transportation District, Denver','RTD light rail')
rr=[];ph=[];X=[];n=C.Counter();off=[]
ix=lambda L,v:L.index(v) if v in L else (L.append(v) or len(L)-1)
for l in gzip.open(RAW+'/../crossings.jsonl.gz','rt'):
    x=json.loads(l)
    if x['crossingclosed']=='Yes' or x['crossingposition']!='At Grade' or x.get('reasoncode')=='16' : n['closed or bridge']+=1;continue
    try: la,lo=float(x['latitude']),float(x['longitude'])
    except KeyError: n['no position']+=1;continue
    if not(36.9<la<41.1 and -109.1<lo<-102): n['outside']+=1;continue
    s=x.get('street','').strip();b=snap(lo,la,s)
    p=re.sub(r'\D','',x.get('emergencytelephonenumber') or '');p=p[1:] if len(p)==11 and p[0]=='1' else p
    if len(p)!=10 or len(set(p))<3: p='';n['no phone']+=1
    private=x.get('crossingtype')=='Private';path='Ped' in(x.get('crossingpurpose') or '')
    road=roads[b[1]][0] if b and b[2]<.03 and not path else '';side=''
    # a driveway or street beside a highway crosses the tracks next to it, not on it
    if road and(private or roads[b[1]][2] and not(x.get('crossingonstatehighwaysystem')=='Yes' or words(s)&words(road) or b[2]<.008)): side,road=road,''
    n['beside a highway']+=bool(side)
    if b: off.append(b[2])
    n['on a listed road' if road else 'not on a listed road']+=1;n[x['railroadname']]+=0
    X.append([round(lo,5),round(la,5),x['crossingid'],ix(rr,rail(x['railroadname'])),ix(ph,p),road,title(s),2 if path else 1 if private else 0,side])
print('crossings',len(X),{k:v for k,v in n.items() if v},'median off',np.median(off),C.Counter(rr[x[3]] for x in X).most_common(12))
out['rr'],out['ph'],out['x']=rr,ph,X
# ---- bridges
B=[];n=C.Counter();PRE={'1':'I-','2':'US ','3':'CO '};names={r[0] for r in roads if r[2]}
dms=lambda s,d:int(s[:d])+int(s[d:d+2])/60+int(s[d+2:])/360000
for b in csv.DictReader(open(RAW+'/bridges.txt',encoding='latin1'),quotechar="'"):
    a,o=b['LAT_016'].strip().zfill(8),b['LONG_017'].strip().zfill(9)
    try: la,lo=dms(a,2),-dms(o,3)
    except ValueError: n['bad position']+=1;continue
    if not(36.9<la<41.1 and -109.1<lo<-102): n['bad position']+=1;continue
    m=re.match(r'0*(\d+)',b['ROUTE_NUMBER_005D']);want=PRE.get(b['ROUTE_PREFIX_005B'],'')+(m[1] if m else '')
    want=want if want in names else None
    fac=b['FACILITY_CARRIED_007'].strip();q=snap(lo,la,fac,want,.12 if want else .06)
    ok=q and(roads[q[1]][0]==want if want else q[2]<.05);n['highway' if want and ok else 'local' if ok else 'not on a listed road']+=1
    B.append([round(lo,5),round(la,5),b['STRUCTURE_NUMBER_008'].strip(),roads[q[1]][0] if ok else '',title(b['FEATURES_DESC_006A']),'' if ok else title(fac)])
print('bridges',len(B),dict(n));out['b']=B
# ---- exits, rest areas, chain stations: [line name, mile, text, direction]
def project(l,lo,la):
    k=kx(la);best=(9,0)
    for a,b in zip(l['p'],l['p'][1:]):
        ax,ay=(a[0]-lo)*k,(a[1]-la)*KY;ex,ey=(b[0]-a[0])*k,(b[1]-a[1])*KY;L2=ex*ex+ey*ey
        t=max(0,min(1,-(ax*ex+ay*ey)/L2)) if L2 else 0;d=hypot(ax+t*ex,ay+t*ey)
        if d<best[0]: best=(d,a[2]+t*(b[2]-a[2]))
    return best
E=C.defaultdict(list);bad=[]
for l in open(RAW+'/osm_places.jsonl'):
    f=json.loads(l);t=f['properties']
    if t.get('highway')!='motorway_junction' or not t.get('ref'): continue
    lo,la=f['geometry']['coordinates']
    c=sorted((project(l,lo,la),l['n']) for l in H if min(p[0] for p in l['p'])-.01<lo<max(p[0] for p in l['p'])+.01 and min(p[1] for p in l['p'])-.01<la<max(p[1] for p in l['p'])+.01)
    for ref in re.split(r'[;,/]\s*',t['ref']):
        m=re.match(r'(\d+) ?([A-Z]{0,2})',ref.strip().upper())
        if not m: continue
        z=[(d,mi,nm) for (d,mi),nm in c if d<.08 and abs(mi-int(m[1]))<(2.2 if nm.startswith('I-') else 1.5)]
        if z: E[z[0][2],m[1]+m[2]].append(z[0][1])
        else: bad.append((ref,[(round(a[0][0],3),round(a[0][1],1),a[1]) for a in c[:1]]))
S=[[h,round(float(np.median(m)),2),'Exit '+r,'','e'] for (h,r),m in E.items()]
print('exits',len(S),C.Counter(s[0] for s in S),'skipped',len(bad),bad[:12])
L=lambda num,mi:None if num is None or mi is None else next((l['n'] for l in H if re.sub(r'\D','',l['n'])==str(num) and l['p'][0][2]-1<=mi<=l['p'][-1][2]+1),None)
R=C.defaultdict(list)
for f in json.load(open(RAW+'/rest0.json')):
    t=f['properties'];R[t['highway_number'],t['refpt']].append((t['identifier'],t.get('city')))
REST={(13,.19):('Rifle',''),(160,191.39):('Shaw Creek',''),(160,46.42):('Sleeping Ute',''),(25,111.69):('Pueblo','Southbound'),(25,114.99):('Pueblo','Northbound'),(25,17.79):('El Moro',''),(25,268.475):('Prospect Road',''),(25,74.39):('Cuerno Verde',''),(287,383.51):('Virginia Dale',''),(287,55.2):('Gobblers Knob',''),(34,144.52):('Wiggins',''),(340,.3):('Fruita',''),(385,309.24):('Julesburg',''),(40,101):('Hayden',''),(50,467.39):('Holly',''),(6,406.05):('Sterling',''),(70,119):('No Name',''),(70,121.02):('Grizzly Creek',''),(70,126.13):('Hanging Lake',''),(70,130):('Bair Ranch',''),(70,190):('Vail Pass',''),(70,383.3):('Arriba',''),(70,437.6):('Burlington','')}
for k in R:
    if k not in REST and k not in((70,189),): print('rest area left out, no usable mile:',k,R[k][:2])      # 189 is the same stop as 190
for (h,m),(nm,d) in REST.items(): assert (h,m) in R and L(h,m),(h,m);S.append([L(h,m),round(m,2),nm+' rest area',d,'r'])
W={'NB':'Northbound','SB':'Southbound','EB':'Eastbound','WB':'Westbound'}
for f in json.load(open(RAW+'/chain0.json')):
    t=f['properties'];m=t['BegRefPoint'];x=re.search(r' CS [NSEW] ([\d.]+)$',t['IDENTIFIER']);m=float(x[1]) if x and abs(float(x[1])-m)<1.1 else m
    nm=re.sub(r'(?i)LARKSPUR REST AREA \(CLOSED\) \| ','LARKSPUR ',t['NAME']);nm=re.sub(r'(?i)\s*(MP-\d+|\b[NSEW]B\b|eastbound|westbound|chain(-up)? station)\s*',' ',nm);nm=' '.join(nm.split()).title()
    S.append([L(t['HighwayNumber'],m),round(m,2),nm+' chain station',W[t['DIRECTION']],'c'])
def spot(n,m):
    for l in H:
        p=l['p']
        if l['n']==n and p[0][2]-1<=m<=p[-1][2]+1:
            m=max(p[0][2],min(p[-1][2],m))
            for a,b in zip(p,p[1:]):
                if a[2]<=m<=b[2]: t=(m-a[2])/((b[2]-a[2]) or 1);return [round(a[0]+t*(b[0]-a[0]),5),round(a[1]+t*(b[1]-a[1]),5)]
S=[spot(x[0],x[1])+x for x in S];out['s']=S
# ---- city limits: incorporated places only
z=zipfile.ZipFile(RAW+'/place.zip');g=lambda e:io.BytesIO(z.read(next(n for n in z.namelist() if n.endswith(e))))
r=shapefile.Reader(shp=g('.shp'),dbf=g('.dbf'),shx=g('.shx'));P=[];pts=0;kinds=C.Counter()
for s in r.iterShapeRecords():
    t=s.record.as_dict();kinds[t['CLASSFP'],t['FUNCSTAT']]+=1
    if t['CLASSFP'][0]!='C' or t['FUNCSTAT']!='A': continue
    G=shape(s.shape.__geo_interface__).simplify(.00006,preserve_topology=True);q=G.representative_point();rings=[]
    for po in getattr(G,'geoms',[G]):
        for ring in [po.exterior,*po.interiors]:
            c=[(round(a*1e5),round(b*1e5)) for a,b in ring.coords];c=[c[0]]+[v for u,v in zip(c,c[1:]) if u!=v]
            if len(c)<4: continue
            f=[*c[0]];[f.extend((v[0]-u[0],v[1]-u[1])) for u,v in zip(c,c[1:])];rings.append(f);pts+=len(c)
    P.append([t['NAME'],round(q.x,4),round(q.y,4),round(G.area*K*KY,1),rings])
P.sort(key=lambda p:-p[3]);print('cities',len(P),pts,kinds);out['c']=P
json.dump(out,open(DATA+'/places.json','w'),separators=(',',':'))
import os;print('bytes',os.path.getsize(DATA+'/places.json'),'gz',len(gzip.compress(open(DATA+'/places.json','rb').read())),{k:len(json.dumps(v,separators=(',',':'))) for k,v in out.items()})
