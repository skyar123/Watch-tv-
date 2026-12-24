import os; PUB=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../public/')
import json,numpy as np,scipy.sparse as sp,collections,re,sys
D=os.environ['BRAIN_DATA'].rstrip('/')+'/'
P=json.load(open(D+'pool.json')); ix={r['i']:k for k,r in enumerate(P)}; N=len(P)
E=np.load(D+'emb.npy'); im=json.load(open(D+'imdb.json')); U=json.load(open(D+'users.json'))
rng=np.random.default_rng(7)
users=[]
for u,v in U.items():
    l=[(ix[int(s)],r) for s,r in v.items() if int(s) in ix]
    if len(l)>=2: users.append(l)
print('users',len(users))
el=[k for k,l in enumerate(users) if 5<=sum(r>=4 for _,r in l)<=60]
rng.shuffle(el); test=set(el[:2500]); print('eligible',len(el))
def mat(which):
    R,C,V=[],[],[]
    for a,k in enumerate(which):
        l=[i for i,r in users[k] if r>=4]
        if len(l)<2 or len(l)>150: continue
        for i in l: R.append(a);C.append(i);V.append(1.)
    return sp.csr_matrix((V,(R,C)),shape=(len(which),N))
def feats():
    v=collections.Counter(); F=[]
    crew=im['wr']; pr=im['pr']
    for r in P:
        f=['g:'+g for g in r['g']]+['t:'+str(r['t']),'l:'+str(r['l']),'e:'+str((r['p'] or '0000')[:3])]
        t=r['imdb']
        for o,p,c,j in pr.get(t,[]):
            if 'creat' in j or c in('director','writer'): f.append('p:'+p)
            elif c in('actor','actress') and o<=5: f.append('p:'+p)
        f=list(dict.fromkeys(f)); F.append(f); v.update(f)
    keep={k:i for i,k in enumerate(k for k,c in v.items() if c>=(3 if k[0]=='p' else 5))}
    R=[(a,keep[x],{'g':1.,'t':.7,'l':.7,'e':.5,'p':.6}[x[0]]) for a,f in enumerate(F) for x in f if x in keep]
    a,b,c=zip(*R); return sp.csr_matrix((c,(a,b)),shape=(N,len(keep)))
def l2(X): return X/np.maximum(np.linalg.norm(X,axis=1,keepdims=True),1e-9)
def build(X,dim=64,shrink=20.,trust=25.,lam=8.):
    n=np.asarray(X.sum(0)).ravel(); act=np.where(n>=3)[0]; Xa=X[:,act]
    w=1/np.log2(2+np.asarray(X.sum(1)).ravel()); G=(Xa.T@sp.diags(w)@Xa).toarray(); np.fill_diagonal(G,0)
    na=G.sum(1); tot=G.sum()
    exp=np.outer(na,na)/tot
    S=np.log1p(np.maximum(0,(G)/(exp+0.5*np.sqrt(exp)+.15)))   # damped lift
    S*=G/(G+0.6)
    vals,vec=np.linalg.eigh(S.astype('f4')); o=np.argsort(-vals)[:dim]
    Z=l2(vec[:,o]*np.sqrt(np.maximum(vals[o],0)))
    # content -> collaborative space, so shows nobody rated still land near their kin
    Fs=feats(); T=E-E.mean(0); T=l2(T)
    from scipy.sparse.linalg import svds
    fd=np.asarray((Fs@sp.diags(1/np.sqrt(np.asarray(Fs.power(2).sum(0)).ravel()+3)))@np.random.default_rng(1).standard_normal((Fs.shape[1],1)))*0
    gcols=np.asarray(Fs[:, :].todense(),dtype='f4') if Fs.shape[1]<3000 else None
    if gcols is None:
        cnt=np.asarray((Fs>0).sum(0)).ravel(); top=np.argsort(-cnt)[:200]; gcols=Fs[:,top].toarray().astype('f4')
    C=np.hstack([T*3.0,gcols]); C=C-C.mean(0)
    W=np.sqrt(n[act]/(n[act]+trust))[:,None]; A=C[act]*W; B=Z*W
    M=np.linalg.solve(A.T@A+lam*np.eye(A.shape[1]),A.T@B); pred=C@M
    r=np.linalg.norm(pred,axis=1); print('pred norm',r[act].mean(),r.mean())
    Pn=l2(pred); V=Pn.copy(); al=(n[act]/(n[act]+trust))[:,None]; V[act]=l2(al*Z+(1-al)*Pn[act])
    return V,n,act,S,Pn,T
def scorers(V,n,act,S,Pn,T):
    pop=np.log1p(n); inv=-np.ones(N,int); inv[act]=np.arange(len(act))
    def mk(Vv,k=3):
        def f(L):
            s=Vv@Vv[L].T; s=np.sort(s,axis=1)[:,-k:]; return s.mean(1)
        return f
    def cf(L):
        a=inv[L]; a=a[a>=0]; o=np.zeros(N); 
        if len(a): o[act]=S[:,a].sum(1)
        return o
    out={'popularity':lambda L:pop,'cooc full':cf,'text only':mk(T),'content->cf':mk(Pn),'fused k1':mk(V,1),'fused k3':mk(V),'fused k8':mk(V,8)}
    for b in(.02,.04,.07): out[f'fused k3+{b}pop']=(lambda b:lambda L:mk(V)(L)+b*pop)(b)
    return out,pop
def evaluate(sc,pop,mask=None,seed=3):
    r=np.random.default_rng(seed); order=np.argsort(pop); rank=np.empty(N,int); rank[order]=np.arange(N)
    res=collections.defaultdict(list)
    for k in list(test)[:700]:
        L=[i for i,x in users[k] if x>=4]; h=L[r.integers(len(L))]; I=np.array([i for i in L if i!=h])
        near=order[np.clip(rank[h]+np.concatenate([np.arange(-60,0),np.arange(1,61)]),0,N-1)]; near=np.setdiff1d(near,L)
        for name,f in sc.items():
            s=f(I).astype('f8').copy(); s[I]=-1e9; t=s[h]
            res[name].append((((s>t).sum()+((s==t).sum()-1)/2), (s[near]<t).mean()+.5*(s[near]==t).mean()))
    for name,v in res.items():
        v=np.array(v); print(f'{name:18s} r@10 {(v[:,0]<10).mean():.3f} r@50 {(v[:,0]<50).mean():.3f} medrank {np.median(v[:,0]):7.0f}  AUC(same fame) {v[:,1].mean():.3f}')
def nn(V,n,name,k=9,minv=2000):
    j=next(i for i,r in enumerate(P) if r['n']==name); s=V@V[j]
    s=s*1.; s[[i for i,r in enumerate(P) if r['v']<minv]]=-9; print(name,'->',', '.join(P[i]['n'] for i in np.argsort(-s)[1:k]))
if __name__=='__main__':
    tr=[k for k in range(len(users)) if k not in test]; X=mat(tr); print(X.shape,X.nnz)
    for kw in [dict()]:
        print(kw); o=build(X,**kw); sc,pop=scorers(*o); evaluate(sc,pop)
        for t in ['Severance','Heartstopper','Fleabag','Breaking Bad','The Great British Bake Off','Schitt\'s Creek','The Bear','Orphan Black','The Pitt','Abbott Elementary']: nn(o[0],o[1],t)
