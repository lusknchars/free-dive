import base64, zlib
f = 'looks/windows-latest-small-2/rows.jsonl'
rows = [l for l in open(f).read().split('\n') if l.strip()]
data = base64.b64encode(zlib.compress('\n'.join(rows[17:20]).encode(), 9)).decode()
print('LOOKS', len(rows), len(data))
for i in range(0, len(data), 3000):
    print('PART', data[i:i + 3000])
