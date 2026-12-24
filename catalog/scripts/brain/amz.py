import os; PUB=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../public/')
import json,re,collections,unicodedata,sys
D=os.environ['BRAIN_DATA'].rstrip('/')+'/'
C=PUB
votes=json.load(open(C+'imdb-votes.json'))['votes']
shows=json.load(open(C+'catalogue-core.json'))['shows']+json.load(open(C+'catalogue.json'))['shows']
def norm(s):
    s=unicodedata.normalize('NFKD',s).encode('ascii','ignore').decode().lower().replace('&',' and ')
    s=re.sub(r"[']",'',s); s=re.sub(r'[^a-z0-9]+',' ',s).strip()
    return re.sub(r'^(the|a) ','',s)
by={}
for s in shows:
    v=(votes.get(s.get('d') or '') or [0,0])[1]
    k=norm(s['n'])
    if v>=100 and len(k)>1 and k not in('the','tv') and s['n'].isascii()|(len(k)>=0.6*len(s['n'])) and (k not in by or v>by[k][1]): by[k]=(s['i'],v)
print('names',len(by))
NUM='(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|final|last)'
CUE=re.compile(r'\b(season|seasons|series|complete|episodes?|volume|vol|collection)\b')
def cand(t):
    t=re.sub(r'\[[^\]]*\]|\([^)]*\)',' ',t)
    out=[t]
    out.append(re.split(r'[:\-–,]\s*(?=(?:the\s+)?(?:complete|season|series|volume|vol|'+NUM+r'\s+season))',t,flags=re.I)[0])
    out.append(re.split(r'\s+(?:the\s+)?(?:complete\b|'+NUM+r'\s+season|seasons?\s+\d|season\s+'+NUM+r'|series\s+'+NUM+r'|volume|vol\b)',t,flags=re.I)[0])
    out.append(re.split(r'[:\-–]\s',t)[0])
    return out
m={};n=0;hit=collections.Counter()
for line in open(D+'meta.jsonl'):
    n+=1
    d=json.loads(line); t=d.get('title') or ''
    f=' '.join(d.get('features') or [])
    tv=bool(re.search(r'\d+ episodes?',f)) or bool(CUE.search(t.lower()))
    if not tv: continue
    for i,c in enumerate(cand(t)):
        k=norm(c)
        if len(k)>1 and k in by:
            m[d['parent_asin']]=by[k][0]; hit[by[k][0]]+=1; break
print(n,'products;',len(m),'mapped to',len(hit),'shows')
names={s['i']:s['n'] for s in shows}
print([names[i] for i,_ in hit.most_common(25)])
# ratings: strongest per user-show
U={}
out=[]
import csv
with open(D+'ratings0.csv') as fh:
    next(fh)
    for line in fh:
        u,a,r,ts=line.rstrip().split(',')
        s=m.get(a)
        if s: out.append((u,s,float(r),int(ts)))
agg=collections.defaultdict(dict)
for u,s,r,ts in out:
    p=agg[u].get(s); 
    if p is None or r>p: agg[u][s]=r
multi={u:v for u,v in agg.items() if len(v)>=2}
print(len(out),'ratings',len(agg),'users',len(multi),'with 2+', sum(1 for v in agg.values() if len(v)>=8),'with 8+')
json.dump(multi,open(D+'users.json','w'))
