CODES=dict(f='feelings',w='warm',s='smart_dialogue',i='idealistic',m='medical',q='queer',k='workplace',l='woman_lead',e='ensemble',p='present_day',c='comedy',d='drama',g='gore',z='serialized',y='glossy',t='true_story',o='politics',x='dark',j='legal_crime',r='procedural',a='spy_action',h='period',n='cynical',u='genius_man',b='broad_comedy')
def load(path, pool):
    """tags.txt as {tvmaze id: [tags]}, and the titles it could not place."""
    ids={r['i']:r for r in pool}
    out,miss={},[]
    for line in open(path,encoding='utf8'):
        line=line.strip()
        if not line or line[0]=='#': continue
        i,codes,name=(line.split(' ',2)+[''])[:3]; i=int(i)
        if i not in ids: miss.append(name); continue
        out[i]=[CODES[c] for c in dict.fromkeys(codes)]
    return out,miss
