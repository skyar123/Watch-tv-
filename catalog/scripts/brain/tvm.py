import os; PUB=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../public/')
import json,urllib.request,time,sys
from concurrent.futures import ThreadPoolExecutor
out={}
def page(n):
    for a in range(8):
        try:
            r=urllib.request.urlopen(urllib.request.Request(f'https://api.tvmaze.com/shows?page={n}',headers={'User-Agent':'tonight/bake'}),timeout=30)
            return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code==404: return []
            time.sleep(2**a*.5)
        except Exception: time.sleep(2**a*.5)
    raise SystemExit(f'page {n} failed')
with ThreadPoolExecutor(3) as ex:
    for i,rows in enumerate(ex.map(page,range(0,400))):
        for s in rows: out[s['id']]=dict(n=s['name'],s=s.get('summary') or '',g=s['genres'],w=s['weight'],imdb=(s.get('externals')or{}).get('imdb'),p=s['premiered'],l=s['language'],t=s['type'])
json.dump(out,open('/tmp/claude-0/s/524683312627/scratchpad/data/tvm.json','w')); print(len(out), sum(1 for x in out.values() if len(x['s'])>40))
