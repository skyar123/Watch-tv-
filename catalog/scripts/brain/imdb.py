import os; PUB=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../public/')
import json,gzip,collections
D=os.environ['BRAIN_DATA'].rstrip('/')+'/'
P=json.load(open(D+'pool.json')); want={r['imdb']:r['i'] for r in P if r['imdb']}
R={}
with gzip.open(D+'title.ratings.tsv.gz','rt') as f:
    next(f)
    for l in f: a,r,n=l.rstrip().split('\t'); R[a]=(float(r),int(n))
eps=collections.defaultdict(list)
with gzip.open(D+'title.episode.tsv.gz','rt') as f:
    next(f)
    for l in f:
        e,p,s,n=l.rstrip().split('\t')
        if p in want and s!='\\N' and n!='\\N' and int(s)>0 and int(n)>0: eps[p].append((int(s),int(n),*R.get(e,(0,0))))
wr={}
with gzip.open(D+'title.crew.tsv.gz','rt') as f:
    next(f)
    for l in f:
        t,d,w=l.rstrip('\n').split('\t')
        if t in want: wr[t]=w.split(',')[:200] if w!='\\N' else []
pr=collections.defaultdict(list)
with gzip.open(D+'title.principals.tsv.gz','rt') as f:
    next(f)
    for l in f:
        t=l[:l.index('\t')]
        if t in want:
            c=l.rstrip('\n').split('\t'); pr[t].append((int(c[1]),c[2],c[3],c[4]))
ids={p[1] for v in pr.values() for p in v}
nm={}
with gzip.open(D+'name.basics.tsv.gz','rt') as f:
    next(f)
    for l in f:
        c=l.split('\t',2)
        if c[0] in ids: nm[c[0]]=c[1]
json.dump(dict(eps=eps,wr=wr,pr=pr,nm=nm,want=want,R={t:R[t] for t in want if t in R}),open(D+'imdb.json','w'))
print(len(eps),len(wr),len(pr),len(nm)); t='tt0903747'; print(pr[t],wr[t][:5])
