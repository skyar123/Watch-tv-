import os; PUB=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../public/')
import json,numpy as np,onnxruntime as ort,time
from tokenizers import Tokenizer
D=os.environ['BRAIN_DATA'].rstrip('/')+'/'
P=json.load(open(D+'pool.json')); tk=Tokenizer.from_file(D+'tokenizer.json'); tk.enable_truncation(192); tk.enable_padding()
o=ort.SessionOptions(); o.intra_op_num_threads=4
S=ort.InferenceSession(D+'bge.onnx',o); names=[x.name for x in S.get_inputs()]
# title deliberately left out: two shows sharing a word in the name are not alike
T=[f"{', '.join(r['g'])}. {r['s']}"[:900] for r in P]
order=sorted(range(len(T)),key=lambda i:len(T[i])); E=np.zeros((len(T),384),'f4'); t=time.time()
for b in range(0,len(T),64):
    ix=order[b:b+64]; e=tk.encode_batch([T[i] for i in ix])
    f=dict(input_ids=np.array([x.ids for x in e]),attention_mask=np.array([x.attention_mask for x in e]))
    f['token_type_ids']=np.zeros_like(f['input_ids'])
    h=S.run(None,{k:f[k] for k in names})[0][:,0]; E[ix]=h/np.linalg.norm(h,axis=1,keepdims=True)
np.save(D+'emb.npy',E); print(E.shape,time.time()-t)
