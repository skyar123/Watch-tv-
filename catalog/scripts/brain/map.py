import os; PUB=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../public/')
from train import *
import onnxruntime as ort, struct, hashlib, os, sys, html
from tokenizers import Tokenizer
tvm=json.load(open(D+'tvm.json'))
cat={s['i']:s for f in('catalogue-core.json','catalogue.json') for s in json.load(open(PUB+f))['shows']}
gen=sorted({g for r in P for g in r['g']}); G=np.zeros((N,len(gen)+3),'f4')
for i,r in enumerate(P):
    for g in r['g']: G[i,gen.index(g)]=1
    G[i,-3+{'Scripted':0,'Animation':1}.get(r['t'],2)]=1.2
G=l2(G*np.sqrt(np.log(N/(1+(G>0).sum(0)))))
prime=np.array([cat.get(r['i'],{}).get('c')=='Prime Video' for r in P])
def assemble(X,dim=64):
    V,n,act,S,Pn,T=build(X)
    warm=n>=10; m=V[prime&warm].mean(0)-V[~prime&warm].mean(0); m/=np.linalg.norm(m)
    V=V.copy(); V[prime]=l2(V[prime]-np.maximum(0,V[prime]@m-(V[~prime]@m).mean())[:,None]*m*.8)
    _,_,vt=np.linalg.svd(T[::3],full_matrices=False); TP=l2(T@vt[:48].T)
    _,_,w=np.linalg.svd(G[::3],full_matrices=False); GP=l2(G@w[:16].T)
    a=(n/(n+25))[:,None]; w=.25+.5*a
    F=np.hstack([V*np.sqrt(w),TP*np.sqrt((1-w)*.55),GP*np.sqrt((1-w)*.45)]).astype('f4')
    lam,vec=np.linalg.eigh(F.T@F); R=l2(F@vec[:,::-1][:,:dim])   # uncentred: keeps cosines
    return np.round(R/np.abs(R).max(1,keepdims=True)*127).astype('i1'),n
MOODS=dict(cozy='a warm, gentle, heartwarming comfort show about kind people and friendship',funny='a hilarious comedy full of jokes and absurd situations',
 gripping='a tense, suspenseful thriller with twists and high stakes',moving='an emotional, tender story about grief, family and healing that makes you cry',
 weird='a strange, surreal, mind-bending mystery about reality',romantic='a love story, two people falling in love, romance',
 dark='a dark, disturbing, violent and bleak story of murder and corruption',smart='a documentary exploring real science, history or nature')
def moods():
    tk=Tokenizer.from_file(D+'tokenizer.json'); S=ort.InferenceSession(D+'bge.onnx'); out=[]
    for q in MOODS.values():
        e=tk.encode(q); f=dict(input_ids=np.array([e.ids]),attention_mask=np.array([e.attention_mask])); f['token_type_ids']=f['input_ids']*0
        h=S.run(None,f)[0][0,0]; out.append(h/np.linalg.norm(h))
    s=E@np.array(out).T; s=s-s.mean(1,keepdims=True)*.6
    return np.round(s.argsort(0).argsort(0)/(N-1)*255).astype('u1')
M=moods()
for j,k in enumerate(MOODS):
    o=[i for i in np.argsort(-M[:,j].astype(int)*1e6-np.array([r['v'] for r in P])) if P[i]['v']>40000][:9]; print(k,[P[i]['n'] for i in o])
cnt=collections.Counter(); mk={}
for r in P:
    c=[p for o,p,c,j in im['pr'].get(r['imdb'],[]) if re.search(r'creat',j) and c in('writer','creator','producer','director')][:3]; mk[r['i']]=list(dict.fromkeys(c)); cnt.update(set(c))
ppl=[p for p,c in cnt.items() if c>=2 and p in im['nm']]; pi={p:i for i,p in enumerate(ppl)}
facts={}
for r in P:
    ep=im['eps'].get(r['imdb'] or ''); f={}
    if ep:
        f['e']=len(ep); ss=sorted({e[0] for e in ep}); f['s']=len(ss); q=[]
        for s in ss:
            x=[e for e in ep if e[0]==s and e[3]>=15]
            if len(x)<max(2,.6*sum(e[0]==s for e in ep)) or sum(e[3] for e in x)/len(x)<40: q=None;break
            q.append(round(sum(e[2] for e in x)/len(x),1))
        if q and len(q)>1 and len(q)<=30: f['q']=q
        last=max(ep,key=lambda e:(e[0],e[1])); rated=[e[2] for e in ep if e[3]>=40]
        if last[3]>=100 and len(rated)>=5: f['f']=round(last[2]-sum(rated)/len(rated),1)
    c=[pi[p] for p in mk[r['i']] if p in pi]
    if c: f['c']=c
    if f: facts[r['i']]=f
def write(out,X):
    V,n=assemble(X); b=struct.pack('<3I',N,V.shape[1],len(MOODS))+np.array([r['i'] for r in P],'<u4').tobytes()+V.tobytes()+M.tobytes()
    j=json.dumps(dict(moods=list(MOODS),people=[im['nm'][p] for p in ppl],facts=facts),separators=(',',':'),ensure_ascii=False).encode()
    os.makedirs(out,exist_ok=True); h=lambda x:hashlib.sha256(x).hexdigest()[:10]
    for f in os.listdir(out):
        if re.fullmatch(r'brain(-facts)?\.[0-9a-f]{10}\.(bin|json)',f): os.unlink(out+f)
    vf,ff=f'brain.{h(b)}.bin',f'brain-facts.{h(j)}.json'
    open(out+vf,'wb').write(b); open(out+ff,'wb').write(j)
    json.dump(dict(version=1,vectors='/'+vf,facts='/'+ff,shows=N,ratings=1516547,viewers=945209),open(out+'brain-manifest.json','w'))
    print(out,len(b),len(j)); return V,n
V,n=write(D+'heldout/',mat([k for k in range(len(users)) if k not in test]))
VV=l2(V.astype('f4')); pop=np.log1p(n); evaluate({'popularity':lambda L:pop,'shipped 64d int8':lambda L:(np.sort(VV@VV[L].T,axis=1)[:,-3:]).mean(1)+.05*pop},pop)
json.dump([dict(liked=[P[i]['i'] for i,r in users[k] if r>=4],no=[P[i]['i'] for i,r in users[k] if r<=2]) for k in list(test)[:400]],open(D+'heldout/viewers.json','w'))
V,n=write(PUB,mat(range(len(users)))); VV=l2(V.astype('f4'))
for t in ['Severance','Fleabag','The Bear','Heartstopper','Abbott Elementary','Derry Girls','Orphan Black','Somebody Somewhere','Pose','Bluey','Slow Horses','Andor','Only Murders in the Building']: nn(VV,n,t,9,5000)
