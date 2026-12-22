"""Hand tags in, tags for 11,000 shows out. Run last: it reads the finished map."""
import os,json,glob,struct,hashlib,numpy as np
from codes import CODES,load
HERE=os.path.dirname(os.path.abspath(__file__)); PUB=HERE+'/../../public/'; D=os.environ['BRAIN_DATA'].rstrip('/')+'/'
P=json.load(open(D+'pool.json')); E=np.load(D+'emb.npy').astype('f4'); TG=list(CODES.values()); letter={v:k for k,v in CODES.items()}
T,miss=load(HERE+'/tags.txt',P); print(len(T),'tagged by hand; not in the pool:',miss)
b=open(PUB+json.load(open(PUB+'brain-manifest.json'))['vectors'][1:],'rb').read(); n,dim,m=struct.unpack('<3I',b[:12])
V=np.frombuffer(b,'i1',n*dim,12+4*n).reshape(n,dim).astype('f4'); V/=np.linalg.norm(V,axis=1,keepdims=True)
gen=sorted({g for r in P for g in r['g']}); G=np.array([[g in r['g'] for g in gen] for r in P],'f4')
E/=np.linalg.norm(E,axis=1,keepdims=True); E=E-E.mean(0); X=np.hstack([V,E*1.6,G*.6]); ix={r['i']:k for k,r in enumerate(P)}
ids=sorted(T); A=X[[ix[i] for i in ids]]; Y=np.array([[t in T[i] for t in TG] for i in ids],'f4')
def fit(A,Y,lam=3): mu=Y.mean(0); return mu,np.linalg.solve(A@A.T+lam*np.eye(len(A)),Y-mu)
def auc(s,y): p,q=s[y>0],s[y==0]; return (p[:,None]>q).mean()+.5*(p[:,None]==q).mean()
f=np.arange(len(ids))%10; C=np.zeros_like(Y)          # every show scored by a model that never saw it
for k in range(10): mu,al=fit(A[f!=k],Y[f!=k]); C[f==k]=mu+A[f==k]@A[f!=k].T@al
a=[auc(C[:,j],Y[:,j]) for j in range(len(TG))]; print('held out, right order %.0f%%:'%(100*np.mean(a)),' '.join(f'{t} {x:.2f}' for t,x in zip(TG,a)))
# each tag fires about as often as it does by hand
th=np.array([np.quantile(C[:,j],1-Y[:,j].mean()) for j in range(len(TG))]); mu,al=fit(A,Y); S=mu+X@A.T@al; guess={}
for k,r in enumerate(P):
    if r['i'] in T or r['l']!='English' or (r.get('v') or 0)<300: continue
    c=''.join(letter[TG[j]] for j in range(len(TG)) if S[k,j]>=th[j])
    if c: guess[str(r['i'])]=c
doc=json.dumps(dict(codes=CODES,hand={str(i):''.join(letter[t] for t in T[i]) for i in ids},guess=guess,notes=json.load(open(HERE+'/notes.json'))),separators=(',',':'))
for g in glob.glob(PUB+'tags.*.json'): os.unlink(g)
name=f'tags.{hashlib.sha256(doc.encode()).hexdigest()[:10]}.json'; open(PUB+name,'w').write(doc)
m=json.load(open(PUB+'brain-manifest.json')); m['tags']='/'+name; json.dump(m,open(PUB+'brain-manifest.json','w')); print(name,len(guess),'read by the model')
