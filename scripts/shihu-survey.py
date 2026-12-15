"""Generate exterior-only reference shapes and audit the old drawing.
Usage: python scripts/shihu-survey.py map.json [--write]
OSM contributors, ODbL. See docs/audit/shihu-reference.md for bbox and source.
"""
import json
import math
import sys
from pathlib import Path

elements = json.loads(Path(sys.argv[1]).read_text())['elements']
nodes = {e['id']: e for e in elements if e['type'] == 'node'}
ways = {e['id']: e for e in elements if e['type'] == 'way'}
buildings = json.loads(Path('packs/usts-tianping/campus.json').read_text())['buildings']
by_id = {b['id']: b for b in buildings}
# Local equirectangular grid for measuring errors, not a pack GPS origin.
def ring(key):
    ids = ways[key]['nodes']
    assert ids[0] == ids[-1] and len(ids) >= 4
    return [complex((nodes[i]['lon']-120.57)*111195*math.cos(math.radians(31.25)),
                    (31.25-nodes[i]['lat'])*111195) for i in ids[:-1]]

def midpoint(points):
    return complex(*[(min(v)+max(v))/2 for v in ([z.real for z in points], [z.imag for z in points])])

def fit(pairs):
    a, b = (sum(col)/len(col) for col in zip(*pairs))
    scale = sum((x-a).conjugate()*(y-b) for x,y in pairs)/sum(abs(x-a)**2 for x,y in pairs)
    return lambda x: (x-a)*scale+b

pairs = [(complex(*b['position']), midpoint(ring(int(b['footprintSource'].split('/')[-1]))))
         for b in sorted(buildings, key=lambda b:b['id']) if b.get('footprintSource')]
project = fit([pair for i,pair in enumerate(pairs) if i%5])
errors = sorted(abs(project(x)-y) for x,y in pairs[::5])
print('Held-out OSM centroid errors (m):', [round(d,1) for d in errors])
print('RMSE (m):', round(math.sqrt(sum(d*d for d in errors)/len(errors)),1))
out = {}
for key,way in [('place-03',920093706),('place-32',920093707),('place-33',920093709),('place-05',920093687)]:
    b = by_id[key]
    assert ways[way]['tags']['name'] == b['name']
    ps = ring(way)
    # Preserve building identity, aspect ratio and legacy scene envelope.
    origin = midpoint(ps)
    rotation = complex(math.cos(math.radians(3)),math.sin(math.radians(3)))
    offsets = [(v-origin)*rotation for v in ps]
    sx,sz = zip(*b['footprint'])
    scale = min((max(sx)-min(sx))/(2*max(abs(v.real) for v in offsets)),
                (max(sz)-min(sz))/(2*max(abs(v.imag) for v in offsets)))
    out[key] = dict(way=way, version=ways[way]['version'], name=b['name'],
                    reference=b['footprint'],
                    offsets=[[round(v.real*scale,2),round(v.imag*scale,2)] for v in offsets])
target = Path('src/data/shihu-exteriors.json')
if '--write' in sys.argv:
    target.write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
else:
    assert json.loads(target.read_text()) == out, 'OSM or pack changed. Review before refreshing.'
