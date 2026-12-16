"""Original schematic facades in pack coordinates. Run with Blender 4.3+.
blender -b -t 2 --python-exit-code 1 -P scripts/tianping-models.py
"""
from pathlib import Path
from math import hypot, atan2, cos, sin
import json
import bpy

root = Path(__file__).resolve().parents[1]
buildings = json.loads((root / 'packs/usts-tianping-campus/campus.json').read_text())['buildings']
out = root / 'public/models/tianping'
out.mkdir(parents=True, exist_ok=True)
# Nominal facade divisions and finish colours are visual estimates, not floor data.
profiles = {
    'tp-library': (8, 'b57d44', [(845, 568, 18, 26), (840, 647, 15, 10)]),
    'tp-teaching-1': (6, 'ac5136', [(448, 462, 19, 8), (581, 462, 16, 8)]),
    'tp-canteen': (4, 'a55437', [(1395, 101, 33, 10), (1409, 170, 13, 10)]),
}

def part(mat, u, offset, y, w, depth, h):
    verts, faces = batches[mat]
    start = len(verts)
    for height in (y-h/2, y+h/2):
        for a,b in [(-1,-1), (1,-1), (1,1), (-1,1)]:
            s, t = u + a*w/2, offset - b*depth/2
            verts.append((x+s*cos(yaw)-t*sin(yaw), -z-s*sin(yaw)-t*cos(yaw), height))
    for face in [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
        faces.append(tuple(start+i for i in face))

for building in buildings:
    key = building['id']
    if key not in profiles:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    levels, brick, equipment = profiles[key]
    H = building['height']
    cx,cz = building['position']
    ring = [(u-cx,v-cz) for u,v in building['footprint']]
    colors = dict(stone='f1e8d5', brick=brick, metal='384650', glass='276174', edge='c4ddd6')
    batches = {mat:([],[]) for mat in colors}
    for i,(x,z) in enumerate(ring):
        # Right-handed plan in x,z. Local negative z points out from the wall.
        u,v = ring[(i+1)%len(ring)]
        yaw = atan2(v-z,u-x)
        length = hypot(u-x,v-z)
        mid = length/2
        part('metal',mid,-.16,H-.22,length+.28,.94,.55)
        part('stone',mid,-.28,H+.26,length+.50,1.26,.42)
        if length < 3:
            continue
        library = key == 'tp-library'
        if library:
            part('glass',mid,-.34,H/2,length+.22,.32,H-.5)
        for f in range(1,levels):
            part('stone',mid,-.38,1.1+(H-1.4)*f/levels,length+.12,.9,.31)
        bays = max(1,round(length/(2.75 if library else 7.1)))
        for j in range(bays):
            part('brick',length*(j+.5)/bays,-.55,H/2,.32 if library else .96,1.2,H-.1)
        if key == 'tp-teaching-1' and i in (2,4):
            # Two staircase bays and a central colonnade.
            for side in (-1,1):
                p = mid+side*length*.29
                part('glass',p,-.86,H/2,7,1.65,H)
                for n in range(-2,3):
                    part('edge',p+1.42*n,-1.76,H/2,.14,.21,H)
                part('stone',p,-1,H+.6,8,2.7,.75)
        if (key,i) in [('tp-teaching-1',4),('tp-library',14),('tp-library',4),('tp-canteen',0),('tp-canteen',13)]:
            w = min(15,length*.8)
            part('metal',mid,-1.1,3.25,w,2.3,6.5)
            for n in (-1,1):
                part('brick',mid+n*w*.54,-1.3,4,w*.12,2.8,8)
                part('stone',mid+n*w*.48,-4.5,3,.49,.5,6)
            part('stone',mid,-2.75,6.22,w+4,6,.57)
            part('brick',mid,-2.75,6.66,w+3.6,5.7,.32)
            for j in range(3):
                part('stone',mid,-3.5-j*.36,.05,w+1+j*.86,5+j*.8,1-j*.26)
    # The plan uses the same drawing origin and scale recorded in the audit.
    for a,b,w,d in equipment:
        x,z,yaw = (a-1020)*.36-cx,(b-546)*.36-cz,0
        part('metal',0,0,H+1.25,w,d,2.5)
        part('stone',0,0,H+2.5,w+.72,d+.72,.33)
        for j in range(5):
            part('glass',(j-2)*w/5,0,H+2.8,w/5-.32,d-.52,.3)
    for name,(verts,faces) in batches.items():
        if not faces:
            continue
        mat = bpy.data.materials.new(name)
        mat.diffuse_color = tuple((v/255)**2.2 for v in bytes.fromhex(colors[name]))+(1,)
        mat.roughness = .28 if name=='glass' else .75
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(verts,[],faces)
        mesh.update()
        mesh.materials.append(mat)
        bpy.context.collection.objects.link(bpy.data.objects.new(name,mesh))
    bpy.ops.export_scene.gltf(filepath=str(out/(key[3:]+'.glb')), export_format='GLB', export_yup=True,
                              export_animations=False, export_cameras=False, export_lights=False)
