"""Rebuild Shihu A/B/C exteriors from the site survey and schematic local axes.

blender -b -t 2 --python-exit-code 1 -P scripts/shihu-courts.py
Append -- --study /path/to/folder for a layered .blend and field cameras.
No photos, maps, external fonts or network access needed to open the result.
"""
from pathlib import Path
from math import sin, cos, pi, ceil
from random import Random
import json
import sys

import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[1]
cfg = json.loads((root/'src/data/teaching-courts.json').read_text())
output = root/'public/models/shihu/courts'
output.mkdir(exist_ok=True)
west, east = cfg['west'], cfg['east']
end = east - cfg['endDepth']
outer, inner = cfg['halfDepth'], cfg['courtRadius']
wall = inner + cfg['balconyDepth']
pitch = cfg['storey']
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
colors = dict(stone='f2eedf', render='dcd6c6', glass='385566', bronze='936649',
              steel='465864', tile='515e65', sill='a5b1ab', shade='587776',
              clay='af8976', foliage='648548', hedge='375d42', blue='196497')
materials = {}
for name, color in colors.items():
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = tuple((v/255)**2.2 for v in bytes.fromhex(color))+(1,)
    mat.roughness = .29 if name == 'glass' else .79
    materials[name] = mat

# Author in absolute map coordinates (east, south, height). Keep the Blender
# objects separated by feature. Batch the web copy by finish, in local axes.
def vec(x, z, y):
    return Vector((x, -z, y))


def begin(code, center):
    global collection, origin, batches
    collection = bpy.data.collections.new(code)
    scene.collection.children.link(collection)
    origin = vec(*center, 0)
    batches = {k: ([], []) for k in colors}


def section(name):
    global verts, faces, finishes, label
    label, verts, faces, finishes = name, [], [], []


def shape(mat, vertices, polygons):
    offset = len(verts)
    verts.extend(v-origin for v in vertices)
    faces.extend(tuple(offset+i for i in ring) for ring in polygons)
    finishes.extend([mat]*len(polygons))


def mesh_object(name, v, f, slots, parent):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(v, [], f)
    mesh.update()
    for key in slots:
        mesh.materials.append(materials[key])
    obj = bpy.data.objects.new(name, mesh)
    parent.objects.link(obj)
    return obj


def finish():
    keys = list(dict.fromkeys(finishes))
    obj = mesh_object(collection.name+' · '+label, verts, faces, keys, collection)
    obj.location = origin
    obj.data.polygons.foreach_set('material_index', [keys.index(k) for k in finishes])
    # Use separate index maps to keep vertices shared within each solid.
    indices = {k: {} for k in keys}
    for k, ring in zip(finishes, faces):
        v, f = batches[k]
        for i in ring:
            if i not in indices[k]:
                indices[k][i] = len(v)
                v.append(verts[i])
        f.append(tuple(indices[k][i] for i in ring))


def export(code):
    bpy.ops.object.select_all(action='DESELECT')
    temp = []
    for name, (v, f) in batches.items():
        if f:
            obj = mesh_object(code+'_'+name, v, f, [name], scene.collection)
            obj.select_set(True)
            temp.append(obj)
    bpy.ops.export_scene.gltf(filepath=str(output/(code.lower()+'.glb')),
                              use_selection=True, export_format='GLB', export_yup=True,
                              export_normals=False, export_texcoords=False, export_animations=False,
                              export_cameras=False, export_lights=False)
    for obj in temp:
        mesh = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)


# Build solids from two counterclockwise rings in Blender space.
def prism(mat, a, b):
    n = len(a)
    shape(mat, a+b, [tuple(reversed(range(n))), tuple(range(n, 2*n))] +
          [(i, (i+1)%n, (i+1)%n+n, i+n) for i in range(n)])


def box(mat, x, z, y, w, d, h, slope=0):
    # Elevation change from the north to the south edge, e.g. a pitched roof.
    def ring(level):
        return [vec(x+i*w/2, z+j*d/2, level+j*slope/2)
                for i, j in [(-1, 1), (1, 1), (1, -1), (-1, -1)]]
    prism(mat, ring(y-h/2), ring(y+h/2))


def bar(mat, a, b, r, sides=4):
    start, stop = vec(*a), vec(*b)
    axis = (stop-start).normalized()
    u = axis.cross(Vector((0, 0, 1)) if abs(axis.z)<.99 else Vector((0, 1, 0))).normalized()
    v = axis.cross(u)
    corners = [r*(u*cos((i+.5)*2*pi/sides)+v*sin((i+.5)*2*pi/sides)) for i in range(sides)]
    prism(mat, [start+p for p in corners], [stop+p for p in corners])


def rail(x, z, y, length, along_z=False):
    for h, size in ((.56, .09), (1.18, .09), (1.87, .19)):
        w, d = (.16, length) if along_z else (length, .16)
        box('steel', x, z, y+h, w, d, size)
    n = ceil(length/4.3)
    for i in range(n+1):
        t = length*(i/n-.5)
        box('steel', x if along_z else x+t, z+t if along_z else z, y+.95, .14, .14, 1.9)


def sun_grid(a, b, z, side, levels, bays):
    # Deep concrete brise-soleil with separate high transoms (B01/B13, C01–06).
    cx, w = (a+b)/2, b-a
    for level in range(levels):
        y = level*pitch
        box('glass', cx, z+side*.08, y+4.22, w, .32, 5.36)
        for h, depth, thick in ((.38, 2.55, .76), (5.2, 2.35, .4), (pitch-.24, 2.55, .5)):
            box('stone', cx, z+side*depth/2, y+h, w, depth, thick)
        box('sill', cx, z+side*.25, y+1.53, w, .5, .2)
        for i in range(bays):
            box('steel', a+(i+.5)*w/bays, z+side*.29, y+4, .14, .16, 5.4)
    for i in range(bays+1):
        box('stone', a+i*w/bays, z+side*1.29, levels*pitch/2, .56, 2.64, levels*pitch)


def roof(a, b, z, d, h):
    w, x = b-a, (a+b)/2
    rise, run = 5.1, d/2+1.15
    def triangle(at):
        return [vec(at, z+run, h), vec(at, z-run, h), vec(at, z, h+rise)]
    prism('shade', triangle(a), triangle(b))
    for side in (-1, 1):
        center = z+side*run/2
        box('tile', x, center, h+rise/2+.25, w+2.2, run, .48, -side*rise)
        box('stone', x, z+side*run, h, w+2.35, .47, .67)
        for edge in (a-1, b+1):
            box('stone', edge, center, h+rise/2+.02, .51, run+.12, .95, -side*rise)
            box('steel', edge, z+side*run*.29, h+1.1, .31, .34, 2.2)
    box('steel', x, z, h+rise+.57, w+2.6, .6, .42)
    for edge in (a-1, b+1):
        box('steel', edge, z, h+2.25, .38, .38, 4.5)
        box('steel', edge, z, h+.33, .46, d, .67)


def tower(x, z, w, d, h, side, levels):
    box('render', x, z, h/2, w, d, h)
    box('stone', x, z, h-.35, w+.55, d+.55, .74)
    for i in range(levels+1):
        y = (i+.5)*pitch
        for s in (-1, 1):
            for t in (-1, 1):
                box('glass', x+side*w/2, z+s*1.6, y+t*1.21, .28, 1.48, 1.83)
            box('glass', x+s*1.06, z-d/2, y, 2, .22, 4.5)
        box('glass', x+side*2.3, z+d/2, y, 3.5, .23, 4.1)
        box('sill', x, z, i*pitch+.04, w+.1, d+.1, .11)


def louver(x, z, w, base, top):
    box('glass', x, z, (base+top)/2, .47, w, top-base)
    for i in range(int((top-base)/.63)):
        box('shade', x, z, base+.31+.63*i, .87, w, .32)


def canopy(x, z, w):
    box('glass', x-1.9, z, 6.38, 4.8, w, .21)
    for delta in (-w*.4, w*.4):
        box('steel', x-2, z+delta, 6.18, 4.9, .24, .27)
        bar('steel', (x, z+delta, 9), (x-4, z+delta, 6.4), .1)


# Convert a few surveyed signs to actual outlines. Font data stays off the web.
font_file = Path('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc')
font = bpy.data.fonts.load(str(font_file)) if font_file.exists() else None


def sign(text, x, z, y, size, facing, vertical=False, mat='steel'):
    if not font:
        return
    curve = bpy.data.curves.new('inscription', 'FONT')
    curve.font = font
    curve.body = '\n'.join(text) if vertical else text
    curve.align_x, curve.align_y = 'CENTER', 'CENTER'
    curve.resolution_u = 2
    curve.size = size
    obj = bpy.data.objects.new('inscription', curve)
    scene.collection.objects.link(obj)
    mesh = obj.to_mesh()
    mesh.calc_loop_triangles()
    # Front normals point west/east on end walls or south above the C7 portal.
    across = {'W': (0, 1, 0), 'E': (0, -1, 0), 'S': (1, 0, 0)}[facing]
    points = [vec(x, z, y)+v.co.x*vec(*across)+vec(0, 0, v.co.y) for v in mesh.vertices]
    shape(mat, points, [tuple(t.vertices) for t in mesh.loop_triangles])
    obj.to_mesh_clear()
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.curves.remove(curve)


def tree(x, z, y, scale, seed):
    rng = Random(seed)
    bar('bronze', (x, z, y), (x, z, y+8*scale), .46*scale, 7)
    bar('stone', (x, z, y), (x, z, y+2.6*scale), .48*scale, 7)
    for i in range(5):
        angle = i*2.4
        offset = (0 if i == 4 else rng.uniform(1.6, 3.2))*scale
        cx, cz = x+offset*cos(angle), z+offset*sin(angle)
        cy = y+scale*(12 if i == 4 else rng.uniform(7, 10))
        bar('bronze', (x, z, y+4*scale), (cx, cz, cy), .21*scale)
        radius = rng.uniform(3.15, 4.75)*scale
        # Staggered rings give each tree an irregular, rounded crown.
        points = [vec(cx, cz, cy-radius*.76), vec(cx, cz, cy+radius*1.07)]
        facets = []
        for k, (elevation, width) in enumerate([(-.52, .74), (.02, 1), (.61, .79)]):
            for j in range(9):
                angle = (j+k*.43)*2*pi/9
                reach = width*radius*rng.uniform(.82, 1.14)
                points.append(vec(cx+reach*cos(angle), cz-reach*sin(angle),
                                  cy+radius*(elevation+rng.uniform(-.17, .17))))
                a, b = 2+9*k+j, 2+9*k+(j+1)%9
                if k == 0:
                    facets.append((0, b, a))
                else:
                    facets.extend([(a-9, b-9, a), (a, b-9, b)])
                if k == 2:
                    facets.append((1, a, b))
        shape('foliage' if i in (1, 3, 4) else 'hedge', points, facets)


def wing(block, side):
    code, levels, axis = block['code'], block['levels'], block['axis']
    h, d = levels*pitch, outer-wall
    mid, width = (west+end)/2, end-west
    z = axis+side*(outer+wall)/2
    label = '南排' if side == 1 else '北排'
    section(label+' / 遮阳格栅')
    box('render', mid, z-side*1.2, h/2, width, d-2.4, h)
    sun_grid(west+1, end-1, axis+side*(outer-2.4), side, levels, 21)
    for i in range(levels):
        y = pitch*i
        box('glass', mid, axis+side*wall, y+4, width-3, .23, 4.5)
        for j in range(6):
            x = west+14+j*22
            box('steel', x, axis+side*(wall-.2), y+2.5, 3.55, .34, 5)
            box('bronze', x, axis+side*(wall-.5), y+5.7, 2, .23, .55)
    finish()
    section(label+' / 瓦面山墙与百叶')
    roof(west, end, z, d, h)
    louver(west-.21, z, d-3, 1.3, h)
    for t in (-1, 1):
        box('stone', west-.42, z+t*(d/2-.66), h/2, 1.11, 1.4, h)
    for i in range(levels+1):
        box('stone', west-.4, z, i*pitch, 1.3, d, .72)
    finish()
    section(label+' / 内阳台')
    for i in range(levels+1):
        y = pitch*i
        box('stone', mid, axis+side*(inner+wall)/2, y+.14, width, wall-inner, .62)
        if 0 < i < levels:
            link = block['link']
            spans = [(west, link[0]), (link[1], end)] if link else [(west, end)]
            for a, b in spans:
                rail((a+b)/2, axis+side*(inner+.25), y+.39, b-a)
            rail(west+.3, axis+side*(inner+wall)/2, y+.39, wall-inner, True)
    for j in range(17):
        x = west+.65+(width-1.3)*j/16
        for edge in (inner+.58, wall-.38):
            box('stone', x, axis+side*edge, h/2, .92, .95, h)
    finish()
    section(label+' / 楼梯塔')
    if side == 1:
        tower(west+5, z+1, 13, 15, h+pitch, -1, levels)
        if code == 'C6':
            sign('学行楼', west-1.66, z+6, h+1.5, 3.15, 'W', True)
    else:
        tower(end-6.7, z, 13, d, h+pitch, 1, levels)
    if code == 'C5':
        box('stone', west, axis+side*18.8, 8, 7, 9, 16)
        box('glass', west-3.53, axis+side*18, 11, .2, 4.6, 4.4)
        box('glass', west-3.53, axis+side*18, 2.8, .3, 5.6, 5.6)
        canopy(west-3.5, axis+side*18, 6.5)
    finish()


def court(block, index):
    code, levels, axis = block['code'], block['levels'], block['axis']
    begin(code, ((west+east)/2, axis))
    for side in (-1, 1):
        wing(block, side)
    if block['link']:
        section('院口上跨短廊 / '+('B11' if code == 'C5' else 'A07'))
        a, b = block['link']
        for i in range(1, levels+1):
            y = i*pitch
            box('stone', (a+b)/2, axis, y, b-a, inner*2, .95)
            if i < levels:
                for x in (a+.33, b-.33):
                    rail(x, axis, y+.46, inner*2, True)
        for x in (a+.64, b-.64):
            for sign_z in (-1, 1):
                box('stone', x, axis+sign_z*8.2, levels*pitch/2, 1.16, 1.16, levels*pitch)
        if code == 'C5':
            box('glass', a-2, axis, 6.95, 4, 2*inner, .29)
        sign_x = west-(3.74 if code == 'C5' else 1.23)
        at = axis-(19.7 if code == 'C5' else 22.1)
        box('shade', sign_x, at, 7.77, .35, 4.88, 1.82)
        sign(code+'楼', sign_x-.21, at, 7.77, 1.47, 'W', mat='stone')
        finish()
    section('东侧楼内回廊')
    cx = (end+east)/2
    for i in range(levels+1):
        y = i*pitch
        box('stone', cx, axis, y+.14, east-end, outer*2, .66)
        if 0 < i < levels:
            rail(end+.41, axis, y+.43, 2*inner, True)
            if i>1:
                rail(east-.42, axis, y+.43, 2*outer, True)
            else:
                landing = 5 if index == 0 else 0
                for a, b in [(-outer, landing-8), (landing+8, outer)]:
                    rail(east-.42, axis+(a+b)/2, y+.43, b-a, True)
    for x in (end+.6, east-.6):
        for i in (-33, -25, -13, -6, 6, 13, 25, 33):
            box('stone', x, axis+i, levels*pitch/2, 1.18, 1.15, levels*pitch)
    finish()
    section('楼间低廊 / B04 B06')
    for side in (-1, 1):
        neighbor = index+side
        if not 0 <= neighbor < len(cfg['blocks']):
            continue
        gap = abs(axis-cfg['blocks'][neighbor]['axis'])/2-outer
        z = axis+side*(outer+gap/2)
        top = cfg['sharedLevels']*pitch
        for i in range(cfg['sharedLevels']+1):
            box('stone', cx, z, i*pitch+.14, east-end, gap, .74)
        for x in (end+.63, east-.63):
            box('stone', x, z, top/2, 1, 1, top)
            rail(x, z, top+.47, gap, True)
            rail(x, z, pitch+.47, gap, True)
    finish()
    section('铺地与树池 / A08')
    mid = (west+end)/2
    box('clay', mid, axis, .035, end-west, inner*2, .14)
    for j in range(12):
        box('render', west+4+12*j, axis, .118, 1.15, 2*inner, .04)
    for j in range(3):
        x, z = west+42+j*33, axis+5
        box('bronze', x, z, 1, 5.2, 5.2, 1.8)
        box('clay', x, z, 1.8, 5.65, 5.65, .44)
        box('hedge', x, z, 2, 4.7, 4.7, .26)
        tree(x, z, 2, 1.13, j+index*4)
    finish()
    export(code)


def east_block(item):
    code, (x, z), (w, d) = item['code'], item['center'], item['size']
    begin(code, (x, z))
    a, b = x-w/2, x+w/2
    h = pitch*4
    section('南北立面 / C01–06')
    box('render', x, z, h/2, w-1, d-4.4, h)
    for side in (-1, 1):
        sun_grid(a+11, b-11, z+side*(d/2-2.18), side, 4, 10)
        for i in range(4):
            box('glass', x-side*(w/2-5), z+side*(d/2-2.1), i*pitch+4.1, 5.8, .34, 4)
    box('tile', x, z, h+.04, w, d, .42)
    for s in (-1, 1):
        box('stone', x, z+s*(d/2-.3), h+.68, w, .6, 1.8)
        box('stone', x+s*(w/2-.32), z, h+.65, .63, d, 1.66)
    box('render', x-3, z, h+1.55, 21, 9, 2.72)
    for i in range(6):
        box('sill', x-11+3.2*i, z, h+3, 2.5, 6, .42)
    finish()
    section('端部塔楼与通风井')
    side = 1 if code == 'C3' else -1
    tx = x+side*(w/2-4.3)
    tower(tx, z-4.3*side, 10.5, 12, h+pitch, side, 4)
    louver(tx+side*4.8, z+side*4.8, 5.2, 1.5, h+2.3)
    box('bronze', tx, z-4.3*side, h+pitch+.04, 8, 9, .16)
    for i in range(4):
        box('glass', x-side*w/2, z, 4+i*pitch, .32, 8, 4.3)
    if code == 'C1':
        sign('地理科学与测绘工程学院', tx-5.43, z+8, 23, 2.08, 'W', True)
    if code == 'C3':
        box('stone', b-.1, z+8.42, h/2, 1, 6, h)
        sign('商学院', b+.51, z+8.5, 21.8, 3.43, 'E', True)
    finish()
    export(code)


def plaza(item):
    begin('Deck · 待核实接缝', item['center'])
    x = item['center'][0]
    # The stair landings and open column bases are visible. The extent of
    # the deck between them is an editable hypothesis; never a routing edge.
    section('架空平台 / 范围暂估')
    top, bottom = 174, 373
    box('render', x, (top+bottom)/2, pitch, 42, bottom-top, .88)
    for j in range(25):
        box('sill', x, top+2+8*j, pitch+.46, 41, .18, .055)
    for t in (-1, 1):
        box('sill', x+t*12.8, (top+bottom)/2, pitch+.46, .47, bottom-top, .05)
        for z in (196, 241, 316, 340):
            box('stone', x+t*15, z, pitch+1.08, 4.2, 10, 1.22)
            box('hedge', x+t*15, z, pitch+1.97, 3.71, 9.52, .83)
            box('bronze', x+t*12.1, z, pitch+1.1, 1.7, 7.8, .43)
            for dz in (-3, 3):
                box('steel', x+t*12.1, z+dz, pitch+.76, 1.18, .49, .65)
    for edge in (-1, 1):
        for j in range(17):
            z = top+3+j*12
            box('stone', x+edge*18, z, pitch/2, 1.6, 1.6, pitch)
            box('stone', x+edge*18, z, pitch-1, 3, 3, 1.35)
        for lo, hi in ([(190, 257), (273, 345), (361, bottom)] if edge<0 else
                       [(top, 206), (222, 276), (292, 357)]):
            rail(x+edge*20.68, (lo+hi)/2, pitch+.44, hi-lo, True)
    finish()
    section('东西接点 / 示意')
    for side in (-1, 1):
        for block in (cfg['blocks'] if side < 0 else cfg['frontages'][:3]):
            if side < 0:
                a, b = east, x-21
                z = min(max(top+8, block['axis']), bottom-8)
            else:
                a, b = x+21, block['center'][0]-block['size'][0]/2
                z = min(block['center'][1], bottom-8)
            box('stone', (a+b)/2, z, pitch, b-a, 16, .86)
            for t in (-1, 1):
                rail((a+b)/2, z+t*7.74, pitch+.41, b-a)
                box('stone', (a+b)/2+3, z+t*7, pitch/2, 1.15, 1.15, pitch)
    finish()
    for side, edge in ((-1, top), (1, bottom)):
        section('北阶 / B07 C01' if side < 0 else '南阶 / B02')
        for j in range(24):
            h = (pitch+.44)*(24-j)/24
            box('sill', x, edge+side*(j+.5), h/2, 37, 1, h)
            box('stone', x, edge+side*(j+.98), h-.04, 37, .14, .09)
        for t in (-1, 1):
            xx = x+t*18.3
            bar('steel', (xx, edge, pitch+2.4), (xx, edge+side*24, 1.94), .14)
            for i in range(7):
                box('steel', xx, edge+side*(4*i), (pitch+.44)*(6-i)/6+.94, .19, .2, 2.15)
            for i in range(12):
                h = (pitch+.44)*(12-i)/12
                box('render', xx+t*2.55, edge+side*(i*2+1), h/2, 4, 2, h)
                box('hedge', xx+t*2.55, edge+side*(i*2+1), h+.55, 4.3, 2.28, 1.3)
        finish()
    export('deck')


def environment(item):
    begin('C7', item['center'])
    section('折线体量 / 轮廓近似')
    # Rectangular runs of the existing display footprint. Preserve the
    # recess on the photographed south face for the glazed entrance.
    h = 4*pitch
    for a, b, n, s in [(-172, -45, 188, 212), (-204, -113, 203, 226),
                       (-113, -89, 212, 227), (-113, -75, 227, 295),
                       (-113, -109, 295, 313), (-238, -113, 272, 302),
                       (-262, -195, 302, 331), (-145, -109, 302, 331),
                       (-109, -87, 312, 331), (-195, -145, 302, 324)]:
        x, z = (a+b)/2, (n+s)/2
        box('render', x, z, h/2, b-a, s-n, h)
        box('tile', x, z, h+.4, b-a, s-n, .82)
        for side in (-1, 1):
            for i in range(4):
                box('glass', x, z+side*(s-n)/2, i*pitch+4, b-a-3, .27, 4.2)
            box('stone', x, z+side*(s-n)/2, h+.65, b-a, .84, 1.3)
            for j in range(ceil((b-a)/6)):
                box('stone', a+1+j*6, z+side*(s-n)/2, h/2, .97, 1.8, h)
    finish()
    section('南立面 / A03')
    box('glass', -170, 324.8, 11.3, 50, .95, 22.6)
    for i in range(-6, 7):
        box('steel', -170+i*3.75, 325.4, 11.3, .23, .36, 22.6)
    for i in range(4):
        box('sill', -170, 325.4, i*5.6, 46, .32, .24)
    for side in (-1, 1):
        x = -170+side*26
        box('stone', x, 328.1, 13, 9, 8, 26)
        for i in range(-1, 2):
            for j in range(5):
                box('sill', x+i*1.46, 332.16, 14+j*1.5, .61, .18, .6)
    box('stone', -170, 328, 23.7, 61, 8.4, 5.6)
    box('bronze', -170, 332.28, 26, 61, .27, .33)
    sign('环境科学与工程学院', -170, 332.32, 23.5, 3.11, 'S', mat='shade')
    finish()
    export('c7')


def gate(item):
    begin('二号门', item['center'])
    x, z = item['center']
    section('门卫室 / A01')
    z += 12
    box('stone', x, z, 3.6, 13, 8, 7.2)
    for side in (-1, 1):
        box('glass', x+side*6.51, z, 4.1, .19, 6, 2.9)
        box('glass', x, z+side*4, 4, 11, .2, 2.7)
        box('tile', x, z+side*2.52, 7.94, 15, 5, .37, -side*1.65)
    box('tile', x, z, 8.86, 15.4, .49, .5)
    finish()
    section('门架与弧顶雨棚')
    z -= 18
    for j in range(12):
        angle = (j+.5)*pi/12
        dz, y = -4.3*cos(angle), 5.9+2.3*sin(angle)
        box('blue', x, z+dz, y, 12, 1.16*sin(angle), .24, .61*cos(angle))
    for t in (-1, 1):
        for s in (-1, 1):
            box('steel', x+s*5.6, z+t*4.22, 3, .23, .23, 6)
        box('stone', x, z+6+t*11, 5, .66, .66, 10)
    box('sill', x, z+6, 9.92, .82, 22.6, .64)
    for i in range(9):
        box('bronze', x+2, z-3.6+i*.92, 1.46, .21, .16, 2.93)
    finish()
    export('gate')


def bridge(item):
    begin('石桥', item['center'])
    x, z = item['center']
    section('石栏与桥头 / A04–06')
    for side in (-1, 1):
        zz = z+side*13.48
        box('render', x, zz, .46, 68, 1.47, .89)
        for i in range(17):
            xx = x-32+i*4
            box('stone', xx, zz, 1.55, .88, .88, 2.84)
            box('stone', xx, zz, 3.02, 1.2, 1.21, .39)
            bar('stone', (xx, zz, 3.15), (xx, zz, 3.83), .42, 8)
            if i<16:
                for y in (1.12, 2.33):
                    box('stone', xx+2, zz, y, 4.1, .51, .35)
                for j in (-1, 0, 1):
                    box('render', xx+2+j*.92, zz, 1.63, .44, .38, 1.2)
        for t in (-1, 1):
            xx = x+t*33
            for h, w, d in ((1, 2.66, 1.5), (2.5, 2.13, 2), (3.6, 2.46, .46),
                            (4.3, 1.54, 1.41), (5.36, 1.28, 1.16)):
                box('stone', xx, zz, h, w, w, d)
        box('stone', x, zz, 1.93, 8, 1.33, 2.13)
        box('bronze', x, zz, 2.8, 7, 1.4, .22)
    finish()
    export('bridge')


for index, block in enumerate(cfg['blocks']):
    court(block, index)
for item in cfg['frontages']:
    {'C7': environment, 'gate': gate}.get(item['code'], east_block)(item)
for item in cfg['landmarks']:
    {'deck': plaza, 'bridge': bridge}[item['code']](item)


def study(folder):
    """Local review only. None of this context overrides the map's own terrain."""
    folder.mkdir(exist_ok=True, parents=True)
    begin('场地 / 对照用', (0, 0))
    for name, color in [('lawn', 'a8b68c'), ('water', '6eaca8'), ('asphalt', '909492'),
                        ('path', 'd3ccb9'), ('paint', 'efe8c7')]:
        m = bpy.data.materials.new(name)
        m.diffuse_color = tuple((v/255)**2.2 for v in bytes.fromhex(color))+(1,)
        m.roughness = .85
        materials[name] = m
        batches[name] = ([], [])
    section('道路轴线和河道 / 示意')
    box('lawn', 40, 250, -1.28, 1090, 710, 2)
    for i, (x, z, w, d) in enumerate([(-145, 353, 404, 23), (46, 253, 23, 420), (434, 270, 18, 441),
                       (250, 403, 361, 8), (250, 124, 360, 9), (-50, 275, 9, 155)]):
        box('path', x, z, -.22+i*.003, w+7, d+7, .19)
        box('asphalt', x, z, -.11+i*.003, w, d, .13)
        for j in range(int(max(w, d)/14)):
            box('paint', x-w/2+8+j*14 if w>d else x, z if w>d else z-d/2+8+j*14,
                -.038, 6 if w>d else .26, .26 if w>d else 6, .04)
    for z in (177, 265, 353):
        box('clay', 73, z, -.11, 31, 26, .21)
        for dx in (62, 67, 72, 77, 82):
            box('path', dx, z, -.003, .42, 26, .01)
        for t in (-1, 1):
            box('hedge', 79, z+t*16, 1.02, 14, 4, 2.35)
            box('path', 79, z+t*16, .22, 15, 4.8, .51)
    for x in (76, 250, 418):
        box('path', x, 262, -.22, 7, 277, .22)
    for z in (145, 309):
        box('path', 342, z, -.23, 177, 7, .22)
    box('path', 281, 273, -.164, 52, 273, .16)
    box('path', 168, 265, -.26, 169, 249, .22)
    box('path', -12, 353, -.01, 68, 27, .06)
    # The river bends southwest beneath the avenue.
    shore = [(0, 135), (-8, 230), (5, 323), (-12, 353), (-61, 394), (-73, 513)]
    for (a, b), (c, d) in zip(shore, shore[1:]):
        prism('water', *[[vec(x, z, y) for x, z in
                          [(c-14, d), (c+14, d), (a+14, b), (a-14, b)]] for y in (-.4, -.19)])
    finish()
    section('树阵与花池 / 示意')
    rng = Random(6)
    for x in (25, 69, 423, -30):
        for z in range(110, 404, 17):
            if x==69 and z>=380:
                continue
            if min(abs(z-b) for b in (177, 265, 353))>17 and z<397:
                tree(x, z, 0, rng.uniform(1.12, 1.85), z+x)
    for z in (336, 371):
        for x in range(-321, -46, 17):
            tree(x, z, 0, rng.uniform(1.25, 2), z+x)
    for x in range(94, 413, 17):
        if x<244 or x>315:
            tree(x, 416, 0, rng.uniform(1.22, 1.75), x)
    for z in (221, 309):
        for x in range(105, 196, 17):
            tree(x, z+2, 0, rng.uniform(.77, 1.27), x+z)
        for s in (-1, 1):
            box('hedge', 159, z+s*5, 1, 122, 2.5, 2)
    for z in (180, 246, 330, 392):
        for x in range(322, 414, 19):
            tree(x, z, 0, rng.uniform(.91, 1.37), x+z)
    finish()
    cameras = bpy.data.collections.new('复核机位')
    scene.collection.children.link(cameras)

    def camera(name, pos, look, length=36, ortho=0):
        data = bpy.data.cameras.new(name)
        obj = bpy.data.objects.new(name, data)
        cameras.objects.link(obj)
        obj.location = vec(*pos)
        obj.rotation_euler = (vec(*look)-obj.location).to_track_quat('-Z', 'Y').to_euler()
        data.lens, data.clip_end = length, 5000
        if ortho:
            data.type = 'ORTHO'
            data.ortho_scale = ortho
        return obj

    views = {
        'overview': camera('C组团 / 西南鸟瞰', (-96, 787, 470), (244, 264, 8), ortho=532),
        'gate': camera('二号门至C组团', (-800, 892, 683), (33, 265, 7), ortho=891),
        'a07': camera('A07 · 学行楼', (39, 353, 3.2), (126, 353, 20), 23),
        'a08': camera('A08 · 内院', (118, 351, 3), (190, 353, 12), 22),
        'b01': camera('B01 · 西南转角', (49, 411, 4), (117, 371, 19), 25),
        'b04': camera('B04 · 楼间低廊', (206, 309, 4), (244, 309, 10), 21),
        'b11': camera('B11 · 学思楼', (43, 265, 3.1), (120, 265, 15), 24),
        'c01': camera('C01 · 北台阶', (252, 112, 4), (310, 202, 14), 27),
        'south': camera('南阶与商学院', (592, 711, 214), (249, 317, 15), ortho=403),
        'plan': camera('平面 · 上北', (228, 265, 700), (228, 265, 0), ortho=565),
    }
    light = bpy.data.lights.new('西南日照', 'SUN')
    light.energy, light.angle = 3.1, .12
    light.color = (1, .927, .82)
    sun = bpy.data.objects.new('西南日照', light)
    cameras.objects.link(sun)
    sun.rotation_euler = Vector((.85, .6, -1)).to_track_quat('-Z', 'Y').to_euler()
    world = bpy.data.worlds.new('柔光')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (.65, .81, 1, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = .72
    scene.world = world
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 18
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = False
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.render.resolution_x, scene.render.resolution_y = 1620, 1080
    scene.render.resolution_percentage = 100
    scene.camera = views['overview']
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                view = area.spaces.active
                view.clip_end = 5000
                view.shading.color_type = 'MATERIAL'
                view.overlay.show_overlays = False
                view.region_3d.view_perspective = 'CAMERA'
    note = bpy.data.texts.new('说明.txt')
    note.write('石湖教学组团 · A/B/C 实拍推演\n北为 +Y，东为 +X，Z 为高度。按校园示意坐标建模，尺寸不可用作实测。\n'
               '隐藏 Deck 集合可去除平台假设。C5/C6 院口横廊和东侧楼间低廊分别建模。\n'
               '机位为近似复拍视角。院系牌文字按实拍，挂靠楼号待核。场地仅辅助比对。\n')
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(folder/'shihu-abc.blend'), compress=True)
    if '--render' in sys.argv:
        for key in sys.argv[sys.argv.index('--render')+1:]:
            scene.camera = views[key]
            scene.render.filepath = str(folder/(key+'.png'))
            bpy.ops.render.render(write_still=True)


if '--study' in sys.argv:
    study(Path(sys.argv[sys.argv.index('--study')+1]).resolve())
