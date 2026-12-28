import json, glob
for f in sorted(glob.glob('looks/*/rows.jsonl')):
    print('==', f)
    rows = [l for l in open(f).read().split('\n') if l.strip()]
    for i, l in enumerate(rows):
        r = json.loads(l)
        text = ' '.join(str(o[0]) for o in r['seen'])
        if 'potatoes' not in text and 'market' not in text: continue
        low = [o for o in r['seen'] if any(w in str(o[0]) for w in ('potatoes', 'onions'))]
        end = min((o[2] for o in low), default=400) + 8
        near = [[o[0][:24], o[1], o[2], o[3]] + ([[p[:3] if isinstance(p, list) else p for p in o[6]][:3]] if len(o) > 6 and o[6] else []) for o in r['seen'] if o[2] <= end and o[1] < 400]
        print(i, r.get('closer'), json.dumps(r.get('near'))[:90], json.dumps(near[-7:], ensure_ascii=False)[:700])
