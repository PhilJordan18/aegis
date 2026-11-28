"""Aegis Hub tour, rendered in Blender as a PNG sequence for the landing page.

Port of the landing page's three.js scene (same parts, dimensions, explode offsets, camera path).
Coordinates are written in three.js space (Y up, metres) under a root empty rotated +90 deg on X,
so every number here matches the page.

Run with Blender 4.2 or newer (4.5 LTS recommended):
    blender -b -P aegis_render.py -- --test          # one frame, prints the time it took
    blender -b -P aegis_render.py                     # full sequence (240 frames)
    blender -b -P aegis_render.py -- --start 0 --end 80   # a batch

Options: --frames N  --res 1280x720  --samples 64  --engine CYCLES|EEVEE  --out DIR  --start A --end B
Output: DIR/f_0000.png ... (RGBA, transparent background) and DIR/callouts.json
(2D positions of the part labels per frame, so the page can keep its callouts on top of the frames).

Checked against the page with Blender 4.5.10 LTS on Windows (Ryzen 7 4800H, CPU Cycles): about 40 s
per frame at 1280x720 and 64 samples. To match the page's look, material and light colours are read
the way three.js r128 reads them (hex as linear, see raw()), its legacy light units are converted
(sun strength = pi * intensity), and the four softboxes of its environment map are rebuilt as
emitters the camera never sees. AEGIS_LIGHT=1.2 (environment variable) scales all the lighting.
"""
import argparse
import json
import math
import os
import sys
import time

import bmesh
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

# ---------------------------------------------------------------- options
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
here = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.getcwd()
ap = argparse.ArgumentParser()
ap.add_argument('--test', action='store_true', help='render one frame (exploded overview) and print the time')
ap.add_argument('--frames', type=int, default=240)
ap.add_argument('--res', default='1280x720')
ap.add_argument('--samples', type=int, default=64)
ap.add_argument('--engine', default='CYCLES', choices=['CYCLES', 'EEVEE'])
ap.add_argument('--out', default=os.path.join(here, 'frames'))
ap.add_argument('--start', type=int, default=0)
ap.add_argument('--end', type=int, default=None)
args = ap.parse_args(argv)
RES_X, RES_Y = (int(v) for v in args.res.lower().split('x'))
os.makedirs(args.out, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
coll = scene.collection

# ---------------------------------------------------------------- helpers
def lin(hexc):
    """sRGB hex -> linear RGBA, as the page's colours are sRGB."""
    def f(u):
        return u / 12.92 if u <= 0.04045 else ((u + 0.055) / 1.055) ** 2.4
    return (f(((hexc >> 16) & 255) / 255), f(((hexc >> 8) & 255) / 255), f((hexc & 255) / 255), 1.0)


def raw(hexc):
    """Hex -> RGBA taken as linear, the way three.js r128 reads material and light colours (no sRGB decode).
    This is what makes the page's graphite read as a light blue-grey, so the render uses it too."""
    return (((hexc >> 16) & 255) / 255, ((hexc >> 8) & 255) / 255, (hexc & 255) / 255, 1.0)


def bsdf(m):
    return m.node_tree.nodes['Principled BSDF']


def emission_input(b):
    return b.inputs['Emission Color'] if 'Emission Color' in b.inputs else b.inputs['Emission']


def material(name, color, metal=0.0, rough=0.5, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = bsdf(m)
    b.inputs['Base Color'].default_value = raw(color)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit is not None:
        emission_input(b).default_value = raw(emit)
        b.inputs['Emission Strength'].default_value = strength
    for attr, val in (('blend_method', 'BLEND'), ('surface_render_method', 'BLENDED')):  # only matters for EEVEE fades
        if hasattr(m, attr):
            try:
                setattr(m, attr, val)
            except Exception:
                pass
    return m


def set_alpha(m, a):
    bsdf(m).inputs['Alpha'].default_value = max(0.0, min(1.0, a))


def link(ob, parent):
    coll.objects.link(ob)
    ob.parent = parent
    return ob


def empty(name, parent, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    link(e, parent)
    e.location = loc
    return e


def mesh_from_bm(name, bm, mat, parent, loc, smooth_round=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth_round:
        for poly in me.polygons:
            poly.use_smooth = len(poly.vertices) == 4
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(mat)
    link(ob, parent)
    ob.location = loc
    return ob


def box(w, h, d, mat, parent, loc=(0, 0, 0), bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= w
        v.co.y *= h
        v.co.z *= d
    ob = mesh_from_bm('box', bm, mat, parent, loc)
    if bevel > 0:
        md = ob.modifiers.new('bevel', 'BEVEL')
        md.width = min(bevel, w / 3, h / 3, d / 3)
        md.segments = 3
    return ob


def rbox(w, h, d, r, mat, parent, loc=(0, 0, 0)):
    """Rounded-corner slab: the page uses r = 0.004 with a 1.2 mm edge bevel."""
    return box(w, h, d, mat, parent, loc, bevel=max(0.0012, min(r, 0.004)))


def cyl(r, h, mat, parent, loc=(0, 0, 0), rot=(0, 0, 0), seg=32):
    """Cylinder along Y like three.js CylinderGeometry; rot is the same Euler as on the page."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=h)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'))
    ob = mesh_from_bm('cyl', bm, mat, parent, loc, smooth_round=True)
    ob.rotation_euler = rot
    return ob


def plane(w, h, mat, parent, loc=(0, 0, 0)):
    me = bpy.data.meshes.new('plane')
    me.from_pydata([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new()
    for i, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv.data[i].uv = c
    ob = bpy.data.objects.new('plane', me)
    ob.data.materials.append(mat)
    link(ob, parent)
    ob.location = loc
    return ob


def look_at(ob, target):
    ob.rotation_euler = (Vector(target) - ob.location).to_track_quat('-Z', 'Y').to_euler()


def B(x, y, z):
    """three.js world (Y up) -> Blender world (Z up), for objects outside the root."""
    return Vector((x, -z, y))


# ---------------------------------------------------------------- screen textures (no text: QR and the ready check)
def screen_image(mode):
    W, H = 320, 480
    a = np.zeros((H, W, 4), np.float32)
    bg = np.array(lin(0x070C13), np.float32)
    a[:] = bg
    a[30:34, 22:120] = lin(0x8CAEFF)                       # header line stands in for the label
    if mode == 'qr':
        n, s, oy = 25, 9, 78
        ox = (W - n * s) // 2
        a[oy - 10:oy + n * s + 10, ox - 10:ox + n * s + 10] = lin(0xF1F5FC)
        rng = np.random.default_rng(7)
        dark = np.array(lin(0x070C13), np.float32)
        for i in range(n):
            for j in range(n):
                in_finder = (i < 8 and j < 8) or (i > n - 9 and j < 8) or (i < 8 and j > n - 9)
                if not in_finder and rng.random() > 0.52:
                    a[oy + j * s:oy + (j + 1) * s, ox + i * s:ox + (i + 1) * s] = dark
        for fx, fy in ((0, 0), (n - 7, 0), (0, n - 7)):
            x0, y0 = ox + fx * s, oy + fy * s
            a[y0:y0 + 7 * s, x0:x0 + 7 * s] = dark
            a[y0 + s:y0 + 6 * s, x0 + s:x0 + 6 * s] = lin(0xF1F5FC)
            a[y0 + 2 * s:y0 + 5 * s, x0 + 2 * s:x0 + 5 * s] = dark
    else:
        yy, xx = np.mgrid[0:H, 0:W]
        a[(xx - 160) ** 2 + (yy - 200) ** 2 < 52 ** 2] = lin(0x6FDCA4)

        def seg(p, q, t):
            px, py = xx - p[0], yy - p[1]
            dx, dy = q[0] - p[0], q[1] - p[1]
            u = np.clip((px * dx + py * dy) / (dx * dx + dy * dy), 0, 1)
            return (px - u * dx) ** 2 + (py - u * dy) ** 2 < t * t
        tick = seg((135, 201), (153, 219), 5) | seg((153, 219), (187, 182), 5)
        a[tick] = lin(0x070C13)
    img = bpy.data.images.new('screen_' + mode, W, H, alpha=False)
    img.pixels.foreach_set(a[::-1].ravel())               # Blender rows start at the bottom
    img.pack()
    return img


IMG = {'qr': screen_image('qr'), 'ready': screen_image('ready')}

# ---------------------------------------------------------------- materials (same values as the page)
BASE = {
    'shell': (0x1c2230, 0.6, 0.38), 'door': (0x232a3a, 0.65, 0.3), 'signal': (0x315ee8, 0.1, 0.4),
    'alu': (0xc9cbcd, 1, 0.26), 'black': (0x141414, 0.2, 0.5), 'chip': (0x101010, 0.2, 0.35),
    'pcb': (0x1b1c1d, 0.15, 0.5), 'shield': (0xdcdfe2, 1, 0.2), 'brass': (0xd1a65a, 1, 0.28),
    'copper': (0xc0673a, 1, 0.3), 'plastic': (0x4a4844, 0, 0.5), 'gasket': (0x1a1a1a, 0, 0.85),
    'gold': (0xe0b45c, 1, 0.25), 'liner': (0x10151f, 0.3, 0.7),
}


class Mats:
    """Per-part material set, so the tour can fade one part without touching the others."""

    def __init__(self, tag):
        self.tag, self.cache, self.all = tag, {}, []

    def __call__(self, key):
        if key not in self.cache:
            c, m, r = BASE[key]
            mat = material(f'{self.tag}_{key}', c, m, r)
            self.cache[key] = mat
            self.all.append(mat)
        return self.cache[key]


# ---------------------------------------------------------------- root: three.js space
root = bpy.data.objects.new('three_root', None)
coll.objects.link(root)
root.rotation_euler = (math.pi / 2, 0, 0)

T, HW, HH, HD = 0.006, 0.15, 0.17, 0.13
SX, SY = -0.085, 0.092
parts, pmats = {}, {}


def part(name, base, off, delay=0.0):
    g = empty(name, root, base)
    g['base'], g['off'], g['delay'] = list(base), list(off), delay
    parts[name] = g
    pmats[name] = Mats(name)
    return g, pmats[name]


back, M = part('back', (0, 0, -HD + T / 2), (0, 0, -0.26), 0.15)
rbox(0.3, 0.34, T, 0.004, M('shell'), back)
box(0.26, 0.012, 0.008, M('alu'), back, (0, 0.02, 0.007))
for i in range(-2, 3):
    box(0.002, 0.04, 0.001, M('black'), back, (i * 0.03, -0.1, -0.0035))
for px in (-0.06, 0, 0.06):
    box(0.017, 0.014, 0.01, M('shield'), back, (px, -0.12, -0.008))          # RJ45, one per cell
cyl(0.007, 0.01, M('black'), back, (0.11, -0.13, -0.008), (math.pi / 2, 0, 0), 20)   # 12 V inlet

left, M = part('left', (-HW + T / 2, 0, 0), (-0.3, 0, 0), 0.1)
box(T, 0.34, 0.26, M('shell'), left)
for i in range(6):
    box(0.001, 0.004, 0.09, M('black'), left, (-0.0035, -0.12 + i * 0.012, 0))
right, M = part('right', (HW - T / 2, 0, 0), (0.3, 0, 0), 0.1)
box(T, 0.34, 0.26, M('shell'), right)
for i in range(6):
    box(0.001, 0.004, 0.09, M('black'), right, (0.0035, -0.12 + i * 0.012, 0))
top, M = part('top', (0, HH - T / 2, 0), (0, 0.34, 0), 0.05)
box(0.3, T, 0.26, M('shell'), top)
bottom, M = part('bottom', (0, -HH + T / 2, 0), (0, -0.26, 0), 0.1)
box(0.3, T, 0.26, M('shell'), bottom)
for sx in (-1, 1):
    for sz in (-1, 1):
        cyl(0.009, 0.006, M('gasket'), bottom, (sx * 0.12, -0.006, sz * 0.1))

door, M = part('door', (0, 0, HD + 0.006), (0, 0, 0.42), 0.0)
rbox(0.3, 0.34, 0.012, 0.004, M('door'), door)
rbox(0.07, 0.096, 0.004, 0.002, M('black'), door, (SX, SY, 0.0065))
screen_mat = material('screen', 0x000000, 0.3, 0.06)
screen_tex = screen_mat.node_tree.nodes.new('ShaderNodeTexImage')
screen_tex.image = IMG['qr']
screen_mat.node_tree.links.new(screen_tex.outputs['Color'], emission_input(bsdf(screen_mat)))
bsdf(screen_mat).inputs['Emission Strength'].default_value = 1.6
pmats['door'].all.append(screen_mat)
plane(0.0544, 0.0816, screen_mat, door, (SX, SY, 0.0088))
box(0.004, 0.1, 0.003, M('black'), door, (0.136, -0.02, 0.0046))           # finger slot
box(0.012, 0.03, 0.002, M('shield'), door, (0.134, -0.028, -0.007))         # U strike for the swivel latch
for dy in (-0.008, 0.008):
    cyl(0.0015, 0.008, M('shield'), door, (0.134, -0.028 + dy, -0.011), (math.pi / 2, 0, 0), 12)
cyl(0.0015, 0.017, M('shield'), door, (0.134, -0.028, -0.015), (0, 0, 0), 12)

disp, M = part('display', (SX, SY, HD - 0.012), (0, 0.01, 0.27), 0.05)
box(0.066, 0.09, 0.0016, M('pcb'), disp)
box(0.02, 0.03, 0.003, M('shield'), disp, (0.012, -0.02, -0.002))
box(0.012, 0.012, 0.002, M('chip'), disp, (-0.015, 0.025, -0.0015))
box(0.004, 0.02, 0.004, M('black'), disp, (-0.028, -0.02, -0.002))

ctrl, M = part('controller', (-0.035, -0.02, -HD + 0.022), (-0.17, 0.04, -0.05), 0.2)
box(0.12, 0.085, 0.0016, M('pcb'), ctrl)
box(0.026, 0.018, 0.0032, M('shield'), ctrl, (0.02, 0.016, 0.0024))
box(0.026, 0.006, 0.0012, M('black'), ctrl, (0.02, 0.029, 0.0014))
for i in range(3):
    box(0.008, 0.008, 0.0015, M('chip'), ctrl, (-0.04 + i * 0.013, 0.012, 0.0016))
for i in range(6):
    box(0.009, 0.01, 0.009, M('signal'), ctrl, (-0.048 + i * 0.0095, -0.034, 0.005))
for i in range(12):
    box(0.0012, 0.0012, 0.006, M('gold'), ctrl, (-0.03 + i * 0.0026, -0.012, 0.004))
cyl(0.004, 0.009, M('alu'), ctrl, (0.045, -0.015, 0.005), (math.pi / 2, 0, 0), 20)
for sx in (-1, 1):
    for sy in (-1, 1):
        cyl(0.0025, 0.01, M('alu'), ctrl, (sx * 0.054, sy * 0.036, -0.005), (math.pi / 2, 0, 0), 12)

rfid, M = part('rfid', (0, HH - T - 0.012, -0.005), (0, 0.2, 0.03), 0.1)
ant = rbox(0.105, 0.105, 0.009, 0.004, M('plastic'), rfid)
ant.rotation_euler = (math.pi / 2, 0, 0)
box(0.055, 0.008, 0.035, M('black'), rfid, (0, 0.0085, 0.01))
box(0.012, 0.004, 0.004, M('gold'), rfid, (0.03, 0.0085, -0.01))

latch, M = part('latch', (HW - T - 0.008, -0.02, HD - 0.033), (0.2, -0.02, 0.08), 0.15)
box(0.016, 0.05, 0.062, M('shield'), latch, bevel=0.0015)                   # stainless housing
for dy in (-0.017, 0.017):
    cyl(0.003, 0.001, M('black'), latch, (0.0082, dy, -0.015), (0, 0, math.pi / 2), 16)
box(0.009, 0.014, 0.004, M('black'), latch, (-0.002, -0.008, 0.0295))      # catch slot
catch = box(0.004, 0.01, 0.006, M('alu'), latch, (-0.002, -0.008, 0.028))
catch.rotation_euler = (0.4, 0, 0)
cyl(0.003, 0.03, M('black'), latch, (0, 0.038, -0.02), (0, 0, 0), 12)       # cable

power, M = part('power', (0.055, -HH + T + 0.012, -0.06), (0.12, -0.17, -0.1), 0.2)
box(0.05, 0.0016, 0.032, M('pcb'), power)
cyl(0.007, 0.007, M('black'), power, (-0.01, 0.004, 0))
for i in range(2):
    cyl(0.004, 0.01, M('alu'), power, (0.012 + i * 0.01, 0.006, 0.008), (0, 0, 0), 16)
box(0.012, 0.008, 0.008, M('signal'), power, (-0.02, 0.005, -0.01))
for i in range(2):
    box(0.017, 0.014, 0.021, M('shield'), power, (-0.035 + i * 0.022, 0.008, -0.055))
cyl(0.005, 0.03, M('black'), power, (0.04, 0.005, -0.02), (math.pi / 2, 0, 0), 20)
cyl(0.0052, 0.008, M('signal'), power, (0.04, 0.005, -0.02), (math.pi / 2, 0, 0), 20)

# ---------------------------------------------------------------- cells: hollow modules locked onto the hub
GAP = 0.004
SLOT = {'L': Vector((-0.3 - GAP, 0, 0)), 'R': Vector((0.3 + GAP, 0, 0)), 'T': Vector((0, 0.34 + GAP, 0))}
FINAL = [SLOT['L'], SLOT['T'], SLOT['R']]
cells = []
for ci in range(3):
    g = empty(f'cell{ci}', root)
    M = Mats(f'cell{ci}')
    box(0.3, 0.34, T, M('shell'), g, (0, 0, -HD + T / 2))
    for sx in (-1, 1):
        box(T, 0.34, 0.26, M('shell'), g, (sx * (HW - T / 2), 0, 0))
    for sy in (-1, 1):
        box(0.3, T, 0.26, M('shell'), g, (0, sy * (HH - T / 2), 0))
    box(0.3 - 2 * T, 0.34 - 2 * T, 0.001, M('liner'), g, (0, 0, -HD + T + 0.0005))
    pivot = empty(f'cell{ci}_hinge', g, (-HW, 0, HD + 0.006))
    rbox(0.3, 0.34, 0.012, 0.004, M('door'), pivot, (HW, 0, 0))
    box(0.004, 0.1, 0.003, M('black'), pivot, (HW + 0.136, -0.02, 0.0046))
    box(0.017, 0.014, 0.01, M('shield'), g, (0, -0.12, -HD - 0.002))
    cells.append((g, M))

# ---------------------------------------------------------------- cables: flat runs behind the panels, plus hub power
Z0, ZR = -HD - 0.008, -HD - 0.03
cable_mat = material('cable', 0xdfe5ee, 0.05, 0.45)
power_mat = material('power_cable', 0x0f1218, 0.1, 0.5)
glow_mat = material('port_glow', 0x000000, 0, 0.5, emit=0x64d8eb, strength=0.0)


def run(name, pts, r, mat):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = r
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    cu.bevel_factor_mapping_end = 'SPLINE'
    sp = cu.splines.new('BEZIER')
    sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
    ob = bpy.data.objects.new(name, cu)
    ob.data.materials.append(mat)
    return link(ob, root)


RUNS = [
    [(-0.06, -0.12, Z0), (-0.06, -0.12, ZR), (-0.2, -0.12, ZR), (SLOT['L'].x, -0.12, ZR), (SLOT['L'].x, -0.12, Z0)],
    [(0, -0.12, Z0), (0, -0.12, ZR), (0, 0.05, ZR), (0, SLOT['T'].y - 0.12, ZR), (0, SLOT['T'].y - 0.12, Z0)],
    [(0.06, -0.12, Z0), (0.06, -0.12, ZR), (0.2, -0.12, ZR), (SLOT['R'].x, -0.12, ZR), (SLOT['R'].x, -0.12, Z0)],
]
cables = []
for i, pts in enumerate(RUNS):
    ob = run(f'cat6_{i}', pts, 0.0032, cable_mat)
    glows = [box(0.012, 0.003, 0.002, glow_mat, root, Vector(p) + Vector((0, 0.01, 0.006))) for p in (pts[0], pts[-1])]
    cables.append((ob, glows))
power_cable = run('power', [(0.11, -0.13, Z0), (0.11, -0.13, ZR), (0.11, -0.2, -0.17), (0.16, -0.42, -0.24),
                            (0.42, -0.5, -0.38), (0.9, -0.5, -0.45)], 0.0038, power_mat)

# ---------------------------------------------------------------- studio
# Same studio as the page's makeStudio(): a dark room with four softboxes (the page bakes them into its
# environment map), a cool key that casts shadows, a hemisphere fill and a blue rim.
LIGHT = float(os.environ.get('AEGIS_LIGHT', '1.0'))      # overall multiplier, handy while tuning
world = bpy.data.worlds.new('studio')
scene.world = world
world.use_nodes = True
wn, wl = world.node_tree.nodes, world.node_tree.links
bg = wn['Background']
coord, sep = wn.new('ShaderNodeTexCoord'), wn.new('ShaderNodeSeparateXYZ')
up = wn.new('ShaderNodeMapRange')
up.inputs['From Min'].default_value, up.inputs['From Max'].default_value = -1.0, 1.0
hemi = wn.new('ShaderNodeMix')
hemi.data_type = 'RGBA'
hemi.inputs['A'].default_value = [c * 0.4 for c in raw(0x0b1220)[:3]] + [1]     # hemisphere ground
hemi.inputs['B'].default_value = [c * 0.4 for c in raw(0xdfe8ff)[:3]] + [1]     # hemisphere sky
wl.new(coord.outputs['Generated'], sep.inputs[0])
wl.new(sep.outputs['Z'], up.inputs['Value'])
wl.new(up.outputs['Result'], hemi.inputs['Factor'])
path = wn.new('ShaderNodeLightPath')
room = wn.new('ShaderNodeMix')                                                   # reflections see the dark room
room.data_type = 'RGBA'
room.inputs['B'].default_value = raw(0x0a0f18)
wl.new(hemi.outputs['Result'], room.inputs['A'])
wl.new(path.outputs['Is Glossy Ray'], room.inputs['Factor'])
wl.new(room.outputs['Result'], bg.inputs['Color'])
bg.inputs['Strength'].default_value = LIGHT


def softbox(name, w, h, hexc, k, pos):
    """Emissive panel facing the origin, seen in reflections and lighting the parts, never by the camera."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    em, out = nt.nodes.new('ShaderNodeEmission'), nt.nodes.new('ShaderNodeOutputMaterial')
    em.inputs['Color'].default_value = raw(hexc)
    em.inputs['Strength'].default_value = k * LIGHT
    nt.links.new(em.outputs[0], out.inputs[0])
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [], [(0, 1, 2, 3)])
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(m)
    coll.objects.link(ob)
    ob.location = B(*pos)
    look_at(ob, (0, 0, 0))
    ob.visible_camera = False
    ob.visible_shadow = False
    return ob


softbox('soft_top', 5, 5, 0xffffff, 2.6, (0, 5, 0))
softbox('soft_blue', 2, 6, 0x9bbcff, 4, (5, 1.5, 1.5))
softbox('soft_left', 1.4, 6, 0xffffff, 2.2, (-5, 1, 0.5))
softbox('soft_front', 4, 2, 0xffffff, 1, (0, 1, 5))


def sun(name, pos, strength, hexc, angle):
    """three.js r128 legacy lights: a directional light of intensity I equals a Blender sun of strength pi * I."""
    ld = bpy.data.lights.new(name, 'SUN')
    ld.energy, ld.color, ld.angle = math.pi * strength * LIGHT, raw(hexc)[:3], math.radians(angle)
    ob = bpy.data.objects.new(name, ld)
    coll.objects.link(ob)
    ob.location = B(*pos)
    look_at(ob, (0, 0, 0))
    return ob


sun('key', (2.2, 1.6, 1.4), 2.2, 0xf2f6ff, 2.0)
rim = sun('rim', (-1.8, 0.8, -1.6), 1.6, 0x4f7bff, 3.0)
rim.data.use_shadow = False                        # the page's rim light casts no shadow
floor = box(10, 0.001, 10, material('floor', 0x000000), root, (0, -0.5005, 0))
if hasattr(floor, 'is_shadow_catcher'):
    floor.is_shadow_catcher = True
# The page's floor only darkens where the key light is blocked. Keep the softboxes and the rim off the
# shadow catcher (light linking, Blender 4.0+), or they fill the shadows in and the floor shows nothing.
if hasattr(floor, 'light_linking'):
    no_floor = bpy.data.collections.new('no_floor')
    no_floor.objects.link(floor)
    no_floor.collection_objects[0].light_linking.link_state = 'EXCLUDE'
    for ob in list(coll.objects):
        if ob.name.startswith('soft_') or ob.name == 'rim':
            ob.light_linking.receiver_collection = no_floor

# camera: same vertical FOV as the page (30 deg) and the same sideways shift that leaves room for the copy
cam_data = bpy.data.cameras.new('cam')
cam_data.sensor_fit = 'VERTICAL'
cam_data.angle_y = math.radians(30)
cam_data.shift_x = -0.17 * RES_X / RES_Y          # with a vertical sensor fit, Blender's shift is in heights
cam_data.clip_start, cam_data.clip_end = 0.01, 20
cam = link(bpy.data.objects.new('cam', cam_data), root)
target = empty('cam_target', root)
tc = cam.constraints.new('TRACK_TO')
tc.target, tc.track_axis, tc.up_axis = target, 'TRACK_NEGATIVE_Z', 'UP_Y'
scene.camera = cam

# ---------------------------------------------------------------- timeline (same numbers as the page)
def clamp(v, a=0.0, b=1.0):
    return min(b, max(a, v))


def smooth(a, b, v):
    t = clamp((v - a) / (b - a))
    return t * t * (3 - 2 * t)


P = dict(heroEnd=0.04, connStart=0.045, cellsOut=0.16, doorOpen=0.21, exploded=0.36,
         chapStart=0.40, chapLen=0.09, rebuild=0.86, done=0.95)
CH = ['door', 'controller', 'rfid', 'latch', 'power']
CHAP_VIEW = [(0.4, 1.3, 1.05), (-0.6, 1.3, 0.72), (0.4, 0.9, 0.72), (1.1, 1.3, 0.66), (0.6, 1.45, 0.72)]


def exploded(n):
    g = parts[n]
    return Vector(g['base']) + Vector(g['off'])


WALL, REAR, O = Vector((-0.12, 0.12, 0)), Vector((0, 0.04, -0.14)), Vector((0, 0, 0))
KEYS = [(0, 0.4, 1.3, 2.7, WALL), (P['heroEnd'], 0.32, 1.3, 2.75, WALL), (0.1, 0.45, 1.25, 3.0, WALL),
        (0.12, 2.7, 1.2, 2.5, REAR), (P['cellsOut'], 2.85, 1.22, 2.4, REAR), (P['doorOpen'], 0.55, 1.28, 1.1, O),
        (0.27, 0.62, 1.3, 1.15, Vector((0.02, 0, 0.06))), (P['exploded'], 0.75, 1.18, 1.75, Vector((0, -0.02, 0))),
        (P['chapStart'] - 0.01, 0.62, 1.2, 1.7, Vector((0, -0.02, 0)))]
for i, n in enumerate(CH):
    s = P['chapStart'] + i * P['chapLen']
    th, ph, r = CHAP_VIEW[i]
    KEYS += [(s + 0.02, th, ph, r, exploded(n)), (s + P['chapLen'] - 0.02, th + 0.12, ph, r * 0.95, exploded(n))]
KEYS += [(P['rebuild'], 0.6, 1.2, 1.75, Vector((0, -0.02, 0))), (P['done'], -0.3, 1.3, 2.75, WALL), (1, -0.38, 1.32, 2.7, WALL)]


def cam_at(p):
    i = 0
    while i < len(KEYS) - 2 and p > KEYS[i + 1][0]:
        i += 1
    a, b = KEYS[i], KEYS[i + 1]
    t = smooth(a[0], b[0], p)
    lerp = lambda x, y: x + (y - x) * t
    return lerp(a[1], b[1]), lerp(a[2], b[2]), lerp(a[3], b[3]), a[4].lerp(b[4], t)


CALL = [('door', (0.15, 0.17, 0), 'H-01'), ('controller', (0.06, 0.04, 0), 'H-02'), ('rfid', (0.05, 0.01, 0), 'H-03'),
        ('latch', (0.008, 0.03, 0), 'H-04'), ('power', (0.025, 0.01, 0), 'H-05')]


def set_visible(ob, v):
    ob.hide_render = not v
    for c in ob.children_recursive:
        c.hide_render = not v


def update(p):
    E = smooth(0.27, P['exploded'], p) * (1 - smooth(P['rebuild'], 0.92, p))
    focus, w = -1, 0.0
    for i in range(len(CH)):
        s = P['chapStart'] + i * P['chapLen']
        k = smooth(s, s + 0.02, p) * (1 - smooth(s + P['chapLen'] - 0.02, s + P['chapLen'], p))
        if k > w:
            focus, w = i, k
    for name, g in parts.items():
        base, off = Vector(g['base']), Vector(g['off'])
        pos = base + off * smooth(g['delay'] * 0.5, 1, E)
        fi = CH.index(name) if name in CH else -1
        if fi == focus and w > 0:
            pos += off.normalized() * 0.035 * w
        g.location, g.rotation_euler = pos, (0, 0, 0)
        dim = 1 if (fi == focus or focus < 0) else 1 - 0.85 * w
        for m in pmats[name].all:
            set_alpha(m, dim)

    # door swings open on its left hinge; the display board rides on its back
    a = -1.85 * smooth(P['doorOpen'], 0.27, p) * (1 - smooth(0.29, P['exploded'], p))
    ca, sa = math.cos(a), math.sin(a)
    door.rotation_euler = (0, a, 0)
    door.location.x += -HW + HW * ca
    door.location.z += -HW * sa
    Lz = -0.018
    disp.rotation_euler = (0, a, 0)
    disp.location.x += -HW + HW * ca + SX * ca + Lz * sa - SX
    disp.location.z += -HW * sa - SX * sa + Lz * ca - Lz

    # cells: one comes off the right, the top one moves to the right, one snaps back on top
    vis = clamp(1 - smooth(P['cellsOut'], P['cellsOut'] + 0.045, p) + smooth(0.88, 0.94, p))
    off_, mv, back_ = smooth(0.045, 0.065, p), smooth(0.065, 0.09, p), smooth(0.09, 0.11, p)
    pos = [SLOT['L'].copy(), None, None]
    pos[1] = Vector((0, SLOT['T'].y + 0.5 * (1 - back_), 0)) if back_ > 0 else SLOT['R'] + Vector((0.45 * off_, 0, 0))
    lift, over = min(1.0, mv * 2), clamp(mv * 2 - 1)
    pos[2] = Vector((SLOT['R'].x * over, SLOT['T'].y + 0.16 * lift - (SLOT['T'].y + 0.16) * over, 0))
    alpha = [1, back_ if back_ > 0 else 1 - off_, 1]
    for i, (g, M) in enumerate(cells):
        away = FINAL[i].normalized() * 0.45 * (1 - vis)
        g.location = (FINAL[i] if p > P['cellsOut'] else pos[i]) + away
        o = min(vis, 1 if p > P['cellsOut'] else alpha[i])
        set_visible(g, o > 0.01)
        for m in M.all:
            set_alpha(m, o)

    lit = 0
    for i, (ob, glows) in enumerate(cables):
        f = max(smooth(0.12 + i * 0.012, 0.135 + i * 0.012, p), smooth(0.88, 0.94, p))
        ob.data.bevel_factor_end = f
        ob.hide_render = not (vis > 0.01 and f > 0.002)
        for gl in glows:
            gl.hide_render = vis <= 0.01
        lit += f > 0.999
    set_alpha(cable_mat, vis)
    bsdf(glow_mat).inputs['Emission Strength'].default_value = 3 * vis if lit else 0
    pf = max(smooth(0.105, 0.12, p), smooth(0.9, 0.95, p))
    power_cable.data.bevel_factor_end = pf
    power_cable.hide_render = not (E < 0.02 and pf > 0.002)

    screen_tex.image = IMG['ready'] if p > P['done'] - 0.02 else IMG['qr']

    th, ph, r, tg = cam_at(p)
    r *= max(1, 0.95 / (RES_X / RES_Y))
    cam.location = tg + Vector((r * math.sin(ph) * math.sin(th), r * math.cos(ph), r * math.sin(ph) * math.cos(th)))
    target.location = tg


# ---------------------------------------------------------------- render settings
r = scene.render
r.resolution_x, r.resolution_y, r.resolution_percentage = RES_X, RES_Y, 100
r.film_transparent = True
r.image_settings.file_format = 'PNG'
r.image_settings.color_mode = 'RGBA'
r.image_settings.compression = 60
try:
    scene.view_settings.view_transform = 'AgX'
except TypeError:
    scene.view_settings.view_transform = 'Filmic'
if args.engine == 'CYCLES':
    r.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    except TypeError:
        pass
else:
    engines = {e.identifier for e in r.bl_rna.properties['engine'].enum_items}
    r.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in engines else 'BLENDER_EEVEE'

# ---------------------------------------------------------------- go
N = args.frames
frames = [int(P['exploded'] * (N - 1))] if args.test else range(args.start, min(N, args.end or N))
call_path = os.path.join(args.out, 'callouts.json')
try:
    with open(call_path) as fh:
        calls = json.load(fh)
except (OSError, ValueError):
    calls = {'frames': N, 'codes': [c[2] for c in CALL], 'pos': {}}

t_all = time.time()
for fi in frames:
    p = fi / (N - 1)
    update(p)
    bpy.context.view_layer.update()
    calls['pos'][str(fi)] = [
        [round(v, 4) for v in world_to_camera_view(scene, cam, parts[n].matrix_world @ Vector(local))[:2]]
        for n, local, _ in CALL
    ]
    r.filepath = os.path.join(args.out, f'f_{fi:04d}.png')
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    print(f'frame {fi}/{N - 1}  p={p:.3f}  {time.time() - t0:.1f}s', flush=True)

with open(call_path, 'w') as fh:
    json.dump(calls, fh)
print(f'done: {len(frames)} frame(s) in {time.time() - t_all:.0f}s -> {args.out}', flush=True)
