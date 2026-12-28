"""Build optional close details for the Shihu C4–C6 courtyard shells.
blender -b -t 2 --python-exit-code 1 -P scripts/shihu-courts.py
Site axes are (x, south, elevation). Blender uses (x, -south, elevation).
"""
from pathlib import Path
from math import pi
import json
import bpy

root = Path(__file__).resolve().parents[1]
config = json.loads((root/'src/data/teaching-courts.json').read_text())
output = root/'public/models/shihu/courts'
output.mkdir(exist_ok=True)
left = (config['west']-config['east'])/2
right = -left-config['endDepth']
width, mid = right-left, (left+right)/2
outer, inside = config['halfDepth'], config['courtRadius']
wall = inside + config['balconyDepth']
pitch = config['storey']


def part(finish, x, z, y, length, depth, height):
    verts, faces = batches[finish]
    offset = len(verts)
    for v in (-height/2,height/2):
        for u,w in ((-1,-1),(1,-1),(1,1),(-1,1)):
            verts.append((x+u*length/2, -z+w*depth/2, y+v))
    for corners in [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
        faces.append(tuple(offset+i for i in corners))


def letters(code,x,z,y,angle):
    text = bpy.data.curves.new(code,'FONT')
    text.body, text.size, text.extrude, text.bevel_depth = code,6.9,.13,.03
    text.align_x = text.align_y = 'CENTER'
    text.resolution_u = 5
    obj = bpy.data.objects.new(code,text)
    bpy.context.collection.objects.link(obj)
    obj.rotation_euler = (pi/2,0,angle)
    obj.location = (x,-z,y)
    obj.data.materials.append(materials['stone'])
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target='MESH')
    obj.select_set(False)


def wing(side,block):
    levels = block['levels']
    height = levels*pitch
    z = side*(outer+wall)/2
    # Gable identification, vertical reveal and stacked sunshades.
    letters(block['code'],left-.83,z,height-5,-pi/2)
    part('bronze',left-.85,z,height-8,.22,8,.28)
    for j in range(4):
        part('bronze',left-.8,z-3+2*j,(height-10)/2,.34,.38,height-10)
    for i in range(levels):
        y = i*pitch
        part('stone',mid,side*(outer+1),y+6.7,width-3,2.2,.32)
        part('metal',mid,side*(outer+.24),y+2,width-3,.56,.29)
        part('light',mid,side*(outer+.26),y+5.2,width-5,.16,.2)
        part('light',mid,side*(wall-.27),y+5.25,width-5,.18,.21)
        for j in range(16):
            x = left+3+(width-6)*(j+.5)/16
            part('light',x,side*(outer+.3),y+4.1,.24,.28,4.45)
            if j%3 == 0:
                part('glass',x,side*(wall-.23),y+2.6,3.2,.42,4.9)
                part('bronze',x,side*(wall-.49),y+5.24,3.9,.46,.6)
            if i and j>0:
                part('metal',x,side*(inside+.32),y+1.89,.24,.23,.46)
    # Two roof curbs and paired stair overruns with screened vents.
    for edge in (outer,wall):
        part('stone',mid,side*edge,height+.88,width,.56,.94)
    for x in (left+18,right-18):
        part('brick',x,z,height+2.16,14,8.4,3.42)
        part('stone',x,z,height+3.95,15.2,9.4,.46)
        for t in (-1,1):
            part('metal',x,z+t*4.25,height+2.2,11,.32,2.02)
            for j in range(3):
                part('light',x,z+t*4.49,height+1.55+j*.62,11,.22,.16)
    for j in range(8):
        x = mid+(j-3.5)*9.5
        part('metal',x,z,height+.88,7.8,5,.76)
        for shift in (-1.2,1.2):
            part('glass',x,z+shift,height+1.36,7.35,2.14,.26)
    # Tall external stair facing the east gallery. Keep its through lane open.
    part('brick',right+1.6,z,height/2,3.2,10,height)
    part('stone',right+1.6,z,height+.48,3.5,10.4,.57)
    for j in range(-2,3):
        part('bronze',right+3.35,z+j*1.55,height/2,.32,.32,height-.8)


for block in config['blocks']:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    finishes = dict(stone='fff2da',bronze='cd9855',glass='345a70',light='c1d5d7',
                    metal='3c515c',brick=block['brick'])
    batches, materials = {}, {}
    for name, color in finishes.items():
        mat = bpy.data.materials.new(name)
        mat.diffuse_color = tuple((v/255)**2.2 for v in bytes.fromhex(color))+(1,)
        mat.roughness = .28 if name=='glass' else .78
        materials[name],batches[name] = mat,([],[])
    for side in (-1,1):
        wing(side,block)
    # Exposed rafters and a continuous bronze fascia over the east walkway.
    x = right + config['endDepth']/2
    for j in range(-8,9):
        part('light',x,j*4,block['levels']*pitch+.79,11,.32,.19)
    for level in range(1,block['levels']+1):
        part('bronze',-left+.08,0,level*pitch-.10,.42,2*outer,.42)
    for material,(verts,faces) in batches.items():
        mesh = bpy.data.meshes.new(material)
        mesh.from_pydata(verts,[],faces)
        mesh.update()
        mesh.materials.append(materials[material])
        bpy.context.collection.objects.link(bpy.data.objects.new(material,mesh))
    bpy.ops.export_scene.gltf(filepath=str(output/(block['code'].lower()+'.glb')),
        export_format='GLB',export_yup=True,export_animations=False,export_cameras=False,export_lights=False)
