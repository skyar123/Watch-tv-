import os; PUB=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../public/')
import json,re,html
D=os.environ['BRAIN_DATA'].rstrip('/')+'/'; C=PUB
votes=json.load(open(C+'imdb-votes.json'))['votes']
tvm=json.load(open(D+'tvm.json'))
import gzip
fresh={}
with gzip.open(D+'title.ratings.tsv.gz','rt') as f:
    next(f)
    for l in f:
        a,r,n=l.rstrip().split('\t'); fresh[a]=(float(r),int(n))
rows=[]
for i,s in tvm.items():
    v=fresh.get(s['imdb'] or '',(0,0))[1]
    txt=html.unescape(re.sub('<[^>]+>',' ',s['s'])); txt=re.sub(r'\s+',' ',txt).strip()
    recent=(s['p'] or '')>='2025-01'
    ok=len(txt)>40 and (v>=150 or (s['w'] or 0)>=60 or (recent and (s['w'] or 0)>=35))
    if s['l'] not in(None,'English') and v<1000 and (s['w'] or 0)<80: ok=False
    if ok: rows.append(dict(i=int(i),n=s['n'],g=s['g'],s=txt,imdb=s['imdb'],v=v,w=s['w'],p=s['p'],l=s['l'],t=s['t']))
rows.sort(key=lambda r:-r['v'])
print(len(rows)); json.dump(rows,open(D+'pool.json','w'))
