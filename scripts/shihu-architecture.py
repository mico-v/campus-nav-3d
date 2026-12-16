"""Blender 4.3+ · generate original illustrative landmark overlays.
Run from the repository root with blender -b -t 2 --python-exit-code 1 -P scripts/shihu-architecture.py
Author at height 40 in local campus x,z, with y up. Blender axes are x,-z,y.
The source rings, not the render embellishments, set the footprints.
"""
from pathlib import Path
from math import atan2, pi, hypot, cos, sin
import json
import bpy

root = Path(__file__).resolve().parents[1]
refs = json.loads((root / 'src/data/shihu-exteriors.json').read_text())
out = root / 'public/models/shihu'
out.mkdir(parents=True, exist_ok=True)
# Each finish is one batched mesh. Keep each GLB independently streamable.
colors = dict(stone='f2e5d2', accent='b55d39', bronze='c9945d', glass='315666',
              metal='344251', light='c1dde0', concrete='9cabae')
profiles = {
    'place-03': ('c4', 4, 'ad5436', [6,0], [(-9,-15,34,11),(-36,12,22,8)]),
    'place-32': ('c5', 3, '985136', [6,0], [(-29,-1,15,30),(23,-16,22,9)]),
    'place-33': ('c6', 4, 'a76944', [8,0], [(-35,-14,32,10),(10,11,24,10)]),
    'place-05': ('library', 11, 'a77748', [5,13], [(-18,-58,47,28),(42,68,35,28)]),
}
def box(material, x, z, y, w, d, h, angle=0):
    verts, faces = batches[material]
    k = len(verts)
    c, s = cos(angle), sin(angle)
    for v in (-h/2,h/2):
        for u,t in ((-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2)):
            verts.append((x+c*u+s*t,-z-s*u+c*t,y+v))
    for face in [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
        faces.append(tuple(k+i for i in face))

def letters(label,x,z,y,angle):
    text = bpy.data.curves.new('Building code', 'FONT')
    text.body = label
    text.align_x = text.align_y = 'CENTER'
    text.size, text.extrude, text.bevel_depth = 6.6, .11, .035
    text.resolution_u = 6
    obj = bpy.data.objects.new(label,text)
    bpy.context.collection.objects.link(obj)
    obj.location = (x,-z,y)
    obj.rotation_euler = (pi/2,0,-angle)
    obj.data.materials.append(materials['stone'])
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target='MESH')
    obj.select_set(False)

def facade(a,b,feature):
    # Edges run clockwise in plan. Reversing them points local +z outwards.
    x,z = b
    dx,dz = a[0]-x,a[1]-z
    length, yaw = hypot(dx,dz), atan2(dz,dx)
    def at(u,v):
        return (x+u*cos(yaw)-v*sin(yaw),z+u*sin(yaw)+v*cos(yaw))
    def part(mat,u,v,y,w,d,h):
        box(mat,*at(u,v),y,w,d,h,yaw)
    mid = length/2
    part('metal',mid,.35,39.65,length+.8,1.6,1.25)
    part('stone',mid,.45,40.6,length+1.5,2.15,.65)
    if length < 8:
        return
    # Projecting brow, pier and recessed shadow line.
    n = max(1,int((length-3)/8.5))
    for f in range(1,floors):
        y = 1.1+38.6*f/floors
        part('stone',mid,.66,y,length+.2,1.72,.52)
        if not lib:
            part('metal',mid,.66,y-.47,length,.96,.39)
    for k in range(n+1):
        u = .5+(length-1)*k/n
        part('stone' if lib or name=='c5' else 'accent',u,.52,20, .68 if lib else 1.26,1.45,39)
        if k<n and length>19:
            part('bronze' if lib else 'stone',length*(k+.5)/n,.35,20,.24,.38,38)
    if not feature:
        return
    # Double-height entry with a projecting canopy and fluted blade walls.
    width = 23 if lib else 16
    part('glass',mid,1.75,20,width,2,40)
    for k in range(7):
        part('light',mid+width*(k-3)/6,2.9,20,.2,.42,39)
    for f in range(1,floors):
        part('metal',mid,2.9,1.1+38.6*f/floors,width,.6,.56)
    for side in [-1,1]:
        u = mid+side*(width/2+1.35)
        part('stone',u,1.82,21,2.3,4,42)
        part('accent',u,4.02,21,1.45,.58,42)
        part('metal',u,7.2,3.76,.68,.68,7.5)
    part('metal',mid,2.1,42,width+6,5,.9)
    part('stone',mid,4.5,7.85,width+10,9,.85)
    part('bronze',mid,4.5,8.43,width+9.4,8.5,.38)
    for k in range(4):
        part('concrete',mid,5+k*1.15,.12,width+3+k*1.35,6.6+k*1.15,1.4-k*.34)
    if not lib:
        u = mid+width/2+8.5
        part('accent',u,1.58,20,11.8,3.5,40)
        part('metal',u,1.65,40.65,12.7,4.3,1.38)
        for k in range(3):
            part('bronze',u+4.8-k*.5,3.5,16,.17,.25,31)
        letters(name.upper(),*at(u-.5,3.51),34,yaw)
    else:
        for i in range(-4,5):
            part('bronze',mid+i*2.55,3.5,25,.45,1.25,32)
        part('stone',mid,3.25,41.55,width+5,7,.75)

def roof(x,z,w,d):
    base = 7 if lib else 3.7
    box('metal',x,z,40+base/2,w,d,base)
    box('stone',x,z,40+base,w+1.5,d+1.5,.7)
    for i in range(3):
        box('light',x,z,40.8+i*(base-.8)/3,w+.4,d+.4,.32)
    for i in range(6):
        box('glass',x+(i-2.5)*w/6,z,40.55+base,w/6-.4,d-.9,.32)

for key,(name,floors,brick,fronts,roofs) in profiles.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    lib = name=='library'
    colors['accent']=brick
    materials, batches = {}, {}
    for mat,code in colors.items():
        m = bpy.data.materials.new(mat)
        m.diffuse_color = tuple((v/255)**2.2 for v in bytes.fromhex(code))+(1,)
        m.roughness = .26 if mat=='glass' else .74
        materials[mat],batches[mat] = m,([],[])
    points = refs[key]['offsets']
    for i,a in enumerate(points):
        facade(a,points[(i+1)%len(points)],i in fronts)
    for dims in roofs:
        roof(*dims)
    for mat,(verts,faces) in batches.items():
        if not faces:
            continue
        mesh = bpy.data.meshes.new(mat)
        mesh.from_pydata(verts,[],faces)
        mesh.update()
        mesh.materials.append(materials[mat])
        obj = bpy.data.objects.new(mat,mesh)
        bpy.context.collection.objects.link(obj)
    bpy.ops.export_scene.gltf(filepath=str(out/(name+'.glb')),export_format='GLB',export_yup=True,
                              export_animations=False,export_cameras=False,export_lights=False)
