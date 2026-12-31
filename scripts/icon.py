"""
Ikona aplikacji: scena 3D (Blender Cycles) i komplet plików do public/icons.

Uruchomienie (Blender instaluje się jako biblioteka, ok. 2 min liczenia na 4 rdzeniach):
  uv run --python 3.13 --with bpy==5.3.1 --with pillow --with numpy python scripts/icon.py granatowa

Wersje: granatowa (używana w aplikacji), ciemna, jasna, litera. Drugi argument to katalog wynikowy, trzeci to bok obrazu (np. 300 = podgląd w 5 s).

Zasady, których pilnuje układ:
- obraz jest pełnym kwadratem bez zaokrągleń i przezroczystości, bo rogi przycina system (zaokrąglony plik
  dostaje na iPhonie białe rogi); zaokrąglone są tylko icon-192/512 dla przeglądarek na komputerze,
- cały znak mieści się w kole o średnicy 80% boku, więc ten sam plik (icon-full-512) jest ikoną na iPhonie, ikoną
  „maskable” na Androidzie i obrazkiem w odtwarzaczu na ekranie blokady,
- iPhone zapamiętuje ikonę przy dodawaniu do ekranu początkowego; po zmianie wyglądu warto zmienić też nazwę pliku.
"""
import math, os, sys, time
import bpy, bmesh  # kolejność ma znaczenie: bmesh istnieje dopiero po wczytaniu bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw

SCALE = .92  # wielkość znaku w kadrze

# warstwy znaku: materiał (0 = duży talerz, 1 = mały, 2 = gryf), szer., wys., promień rogu, x, y, z, grubość, zaokrąglenie krawędzi
SHAPES = {
    'hantel': (40, [(2, 1.50, .22, .11, 0, 0, .13, .18, .085)]
               + [(1, .28, .68, .117, s * .645, 0, .30, .16, .068) for s in (-1, 1)]
               + [(0, .34, 1.06, .13, s * .37, 0, .50, .20, .08) for s in (-1, 1)]),
    # litera F: gryf na sztorc i dwa talerze
    'litera': (0, [(2, .27, 1.36, .135, -.31, -.04, .13, .18, .085), (1, .86, .338, .123, -.10, -.10, .32, .18, .076), (0, 1.13, .36, .13, .035, .37, .50, .20, .08)]),
}
LIME = [(0, '#93e31c'), (.55, '#c4fa42'), (1, '#f2ffb8')]
# plates/bar: gradient, przezroczystość, własne światło, kolor cienia, [szorstkość, połysk, współczynnik załamania]
LOOKS = {
    'ciemna': dict(
        shape='hantel', bg=[(0, '#1a1d28'), (1, '#3b4163')], glow=[(1.05, 1.1, 1.6, '#8478ff', .45), (0, -.1, 1.0, '#4d6b1f', .20)],
        world=('#a8b2d2', .5), exposure=0, light=dict(key=10, rim=5, rimcol='#c9c2ff', fill=150),
        mats=[(LIME, .58, .32, '#5d8a1c'), ([(0, '#74cc18'), (1, '#b9f44c')], .62, .20, '#5d8a1c'), ([(0, '#eef2fb'), (1, '#ffffff')], 0, .45, '#707a90')]),
    'jasna': dict(
        shape='hantel', bg=[(0, '#e6f8e2'), (1, '#ffffff')], glow=[(1.05, 1.05, 1.5, '#e3deff', .75), (-1.05, -1.05, 1.8, '#cbf890', .8)],
        world=('#ffffff', 1.0), exposure=.14, light=dict(key=9, rim=6, fill=190, low=2),
        mats=[([(0, '#008f3c'), (.55, '#1cbb2f'), (1, '#93e52c')], .50, .06, '#2f8f42', .30, .3, 1.28), ([(0, '#0a9c48'), (1, '#4fce35')], .55, .05, '#3f9a50', .30, .3, 1.28), ([(0, '#04351a'), (1, '#0a5c2a')], 0, .02, '#3f8f54', .28, .12, 1.25)]),
    'granatowa': dict(
        shape='hantel', bg=[(0, '#e6f8e2'), (1, '#ffffff')], glow=[(1.05, 1.05, 1.5, '#e3deff', .75), (-1.05, -1.05, 1.8, '#cbf890', .8)],
        world=('#ffffff', 1.0), exposure=.14, light=dict(key=12, rim=8, fill=190, low=3), clear=True,
        mats=[([(0, '#081238'), (.55, '#0e1e58'), (1, '#18327a')], .50, .10, '#52639a', .24), ([(0, '#11225a'), (1, '#1f3c86')], .62, .09, '#7483b4', .24), ([(0, '#050b22'), (1, '#0c1840')], 0, .02, '#5a6a9c', .28, .6)]),
    'litera': dict(
        shape='litera', bg=[(0, '#3a2ec0'), (1, '#8577ff')], glow=[(1.0, 1.05, 1.5, '#d3c6ff', .55), (-1.0, -1.0, 1.4, '#1c1470', .55)],
        world=('#cfd2ff', .7), exposure=0, light=dict(key=10, rim=6, fill=170),
        mats=[(LIME, .45, .34, '#4a4a90'), ([(0, '#86d822'), (1, '#c6fa5a')], .60, .20, '#4a4a90'), ([(0, '#ffffff'), (1, '#ffffff')], 0, .45, '#4a46a0')]),
}

# ───────── scena ─────────
def rgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c], 1)

def add(name, data, loc=(0, 0, 0)):
    o = bpy.data.objects.new(name, data); o.location = loc; bpy.context.scene.collection.objects.link(o); return o

def aim(o, target, axis): o.rotation_euler = (Vector(target) - o.location).to_track_quat(axis, 'Y').to_euler()

def rrect(w, h, r, cx, cy, seg=24):
    pts = []
    for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg); p = (cx + sx * (w / 2 - r) + r * math.cos(a), cy + sy * (h / 2 - r) + r * math.sin(a))
            if not pts or math.dist(p, pts[-1]) > 1e-6: pts.append(p)
    return pts if math.dist(pts[0], pts[-1]) > 1e-6 else pts[:-1]

def slab(outline, z, thick, bevel, mat, rot):
    """Bryła z obrysu 2D z zaokrąglonymi krawędziami i idealnie płaskim wierzchem."""
    cu = bpy.data.curves.new('o', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    cu.extrude = max(1e-4, thick / 2 - bevel); cu.bevel_depth = bevel; cu.bevel_resolution = 14; cu.offset = -bevel
    sp = cu.splines.new('POLY'); sp.points.add(len(outline) - 1); sp.use_cyclic_u = True
    for p, (x, y) in zip(sp.points, outline): p.co = (x, y, 0, 1)
    tmp = add('tmp', cu); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(tmp)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    assert all(e.is_manifold for e in bm.edges), 'bryła ma dziury, szkło wyjdzie z błędami'
    for f in bm.faces: f.smooth = True
    bm.to_mesh(me); bm.free(); me.materials.clear(); me.materials.append(mat)
    o = add('slab', me, (0, 0, z)); o.rotation_euler.z = math.radians(rot)
    m = o.modifiers.new('wn', 'WEIGHTED_NORMAL'); m.weight = 100

class Nodes:
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name); self.mat.use_nodes = True; self.t = self.mat.node_tree; self.t.nodes.clear(); self.out = self.new('OutputMaterial')
    def new(self, kind, **props):
        n = self.t.nodes.new('ShaderNode' + kind)
        for k, v in props.items(): setattr(n, k, v)
        return n
    def link(self, a, b): self.t.links.new(a, b)
    def ramp(self, stops, angle, span):
        """Gradient liniowy po położeniu w kadrze."""
        a = math.radians(angle); geo = self.new('NewGeometry'); dot = self.new('VectorMath', operation='DOT_PRODUCT'); dot.inputs[1].default_value = (math.cos(a), math.sin(a), 0)
        mr = self.new('MapRange'); mr.inputs[1].default_value = -span; mr.inputs[2].default_value = span; cr = self.new('ValToRGB'); cr.color_ramp.interpolation = 'EASE'; el = cr.color_ramp.elements
        for i, (pos, col) in enumerate(stops): e = el[i] if i < 2 else el.new(pos); e.position = pos; e.color = rgb(col)
        self.link(geo.outputs['Position'], dot.inputs[0]); self.link(dot.outputs['Value'], mr.inputs[0]); self.link(mr.outputs[0], cr.inputs[0]); return cr.outputs[0], geo, mr

def glass(stops, trans, emit, shadow, rough=.30, coat=1.0, ior=1.42):
    """Matowe szkło: gradient koloru, prześwitywanie i ostry połysk na krawędziach. Cień jest barwiony, a nie czarny."""
    n = Nodes('glass'); col, _, _ = n.ramp(stops, 60, .9); p = n.new('BsdfPrincipled'); i = p.inputs
    for k, v in {'Roughness': rough, 'IOR': ior, 'Transmission Weight': trans, 'Coat Weight': coat, 'Coat Roughness': 0, 'Emission Strength': emit}.items(): i[k].default_value = v
    n.link(col, i['Base Color']); n.link(col, i['Emission Color'])
    ray = n.new('LightPath'); tr = n.new('BsdfTransparent'); tr.inputs[0].default_value = rgb(shadow); mx = n.new('MixShader')
    n.link(ray.outputs['Is Shadow Ray'], mx.inputs[0]); n.link(p.outputs[0], mx.inputs[1]); n.link(tr.outputs[0], mx.inputs[2]); n.link(mx.outputs[0], n.out.inputs[0]); return n.mat

def backdrop(stops, glows):
    n = Nodes('bg'); col, geo, mr = n.ramp(stops, 75, 1.15); mr.interpolation_type = 'SMOOTHSTEP'
    for x, y, r, c, s in glows:
        d = n.new('VectorMath', operation='DISTANCE'); d.inputs[1].default_value = (x, y, 0); n.link(geo.outputs['Position'], d.inputs[0])
        g = n.new('MapRange', interpolation_type='SMOOTHERSTEP'); g.inputs[2].default_value = r; g.inputs[3].default_value = s; g.inputs[4].default_value = 0; n.link(d.outputs['Value'], g.inputs[0])
        mx = n.new('Mix', data_type='RGBA'); a, b = [k for k in mx.inputs if k.type == 'RGBA']; n.link(g.outputs[0], mx.inputs['Factor']); n.link(col, a); b.default_value = rgb(c); col = next(k for k in mx.outputs if k.type == 'RGBA')
    em = n.new('Emission'); df = n.new('BsdfDiffuse'); mx = n.new('MixShader'); mx.inputs[0].default_value = .4
    n.link(col, em.inputs[0]); n.link(col, df.inputs[0]); n.link(em.outputs[0], mx.inputs[1]); n.link(df.outputs[0], mx.inputs[2]); n.link(mx.outputs[0], n.out.inputs[0])
    me = bpy.data.meshes.new('bg'); me.from_pydata([(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)], [], [(0, 1, 2, 3)]); me.materials.append(n.mat); add('bg', me)

def softbox(loc, w, h, power, color='#ffffff'):
    """Świecąca plansza o miękkich brzegach, widoczna tylko w odbiciach: rysuje gładkie błyski na krawędziach szkła."""
    n = Nodes('softbox'); tc = n.new('TexCoord'); sep = n.new('SeparateXYZ'); n.link(tc.outputs['UV'], sep.inputs[0]); mul = n.new('Math', operation='MULTIPLY')
    for k in (0, 1):
        sub = n.new('Math', operation='SUBTRACT'); sub.inputs[1].default_value = .5; ab = n.new('Math', operation='ABSOLUTE'); mr = n.new('MapRange', interpolation_type='SMOOTHERSTEP')
        mr.inputs[1].default_value = .5; mr.inputs[2].default_value = 0; n.link(sep.outputs[k], sub.inputs[0]); n.link(sub.outputs[0], ab.inputs[0]); n.link(ab.outputs[0], mr.inputs[0]); n.link(mr.outputs[0], mul.inputs[k])
    st = n.new('Math', operation='MULTIPLY'); st.inputs[1].default_value = power; em = n.new('Emission'); em.inputs[0].default_value = rgb(color); tr = n.new('BsdfTransparent'); ad = n.new('AddShader')
    n.link(mul.outputs[0], st.inputs[0]); n.link(st.outputs[0], em.inputs[1]); n.link(em.outputs[0], ad.inputs[0]); n.link(tr.outputs[0], ad.inputs[1]); n.link(ad.outputs[0], n.out.inputs[0])
    me = bpy.data.meshes.new('sb'); me.from_pydata([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [], [(0, 1, 2, 3)]); uv = me.uv_layers.new(name='uv')
    for k, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]): uv.data[k].uv = c
    me.materials.append(n.mat); o = add('sb', me, loc); aim(o, (0, 0, .3), 'Z'); o.visible_camera = o.visible_shadow = o.visible_diffuse = False

def lamp(loc, size, power, clear):
    l = bpy.data.lights.new('l', 'AREA'); l.energy = power; l.size = size; o = add('l', l, loc); aim(o, (0, 0, 0), '-Z'); o.visible_camera = False; o.visible_glossy = not clear

def lights(letter, clear, key, rim, fill, rimcol='#ffffff', low=2.5):
    at = lambda az, h: (4.2 * math.cos(math.radians(az)), 4.2 * math.sin(math.radians(az)), h)
    softbox(at(108 if letter else 128, 1.7), 6, 1.3, key); softbox(at(40, 1.25), 6.5, 1, rim, rimcol); softbox(at(250 if letter else 220, .9), 6, .7, low); softbox((-.6, 3, 4.4), 4.2, 1.7, 1.4)
    lamp((-1.3, 3, 4.4), 1.7, fill, clear); lamp((0, 0, 7), 6, fill * .6, clear)

def render(name, size, path):
    k = LOOKS[name]; bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; s.render.engine = 'CYCLES'; c = s.cycles
    c.device = 'CPU'; c.samples = 160 if size >= 1000 else 40; c.use_adaptive_sampling = True; c.adaptive_threshold = .01; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'
    c.max_bounces = 24; c.transmission_bounces = 20; c.glossy_bounces = 8; c.transparent_max_bounces = 24; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 6; c.blur_glossy = .3
    r = s.render; r.resolution_x = r.resolution_y = size; r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGB'; r.image_settings.color_depth = '16'; r.filepath = path
    s.view_settings.view_transform = 'Khronos PBR Neutral'; s.view_settings.exposure = k['exposure']
    w = s.world = bpy.data.worlds.new('w'); w.use_nodes = True; t = w.node_tree; t.nodes.clear(); b = t.nodes.new('ShaderNodeBackground'); b.inputs[0].default_value = rgb(k['world'][0]); t.links.new(b.outputs[0], t.nodes.new('ShaderNodeOutputWorld').inputs[0])
    clear = k.get('clear', False)  # ciemne szkło nie odbija nieba ani lampy nad sceną, bo wyglądałoby na zamglone
    ray = t.nodes.new('ShaderNodeLightPath'); mr = t.nodes.new('ShaderNodeMapRange'); mr.inputs[3].default_value = k['world'][1]; mr.inputs[4].default_value = 0 if clear else k['world'][1]
    t.links.new(ray.outputs['Is Glossy Ray'], mr.inputs[0]); t.links.new(mr.outputs[0], b.inputs[1])
    backdrop(k['bg'], k['glow']); mats = [glass(*m) for m in k['mats']]; rot, layers = SHAPES[k['shape']]
    for m, w_, h, rad, x, y, z, th, bev in layers: slab(rrect(w_, h, rad, x, y), z, th, bev, mats[m], rot)
    lights(k['shape'] == 'litera', clear, **k['light'])
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 2 / SCALE; s.camera = add('c', cam, (0, 0, 10)); bpy.ops.render.render(write_still=True)

# ───────── pliki ─────────
def corners(n, ss=4):
    """Maska z ciągłym narożnikiem iOS (promień 22,37% boku) dla ikon pokazywanych bez przycinania, np. na komputerze."""
    N = n * ss; r = .2237 * N; curve = lambda a, b, c, d: [tuple((1 - t) ** 3 * p + 3 * t * (1 - t) ** 2 * q + 3 * t * t * (1 - t) * u + t ** 3 * v for p, q, u, v in zip(a, b, c, d)) for t in np.linspace(0, 1, 24)]
    c = curve((1.528665, 0), (1.088493, 0), (.868407, 0), (.669934, .065496)) + curve((.631494, .074911), (.372824, .169059), (.169059, .372824), (.074911, .631494)) + curve((.065496, .669934), (0, .868407), (0, 1.088493), (0, 1.528665))
    pts = [(N - x * r, y * r) for x, y in c] + [(N - x * r, N - y * r) for x, y in reversed(c)] + [(x * r, N - y * r) for x, y in c] + [(x * r, y * r) for x, y in reversed(c)]
    m = Image.new('L', (N, N)); ImageDraw.Draw(m).polygon(pts, fill=255); return m.resize((n, n), Image.LANCZOS)

def export(path, out):
    img = bpy.data.images.load(path); img.colorspace_settings.name = 'Non-Color'; n = img.size[0]; px = np.empty(n * n * 4, 'float32'); img.pixels.foreach_get(px); px = px.reshape(n, n, 4)[::-1, :, :3]
    noise = np.random.default_rng(1)
    def scaled(size):  # drobny szum zapobiega schodkom w gradiencie tła
        a = np.stack([np.asarray(Image.fromarray(px[..., c].copy()).resize((size, size), Image.LANCZOS)) for c in range(3)], -1) * 255
        return Image.fromarray(np.clip(np.round(a + noise.uniform(-.5, .5, a.shape)), 0, 255).astype('uint8'))
    os.makedirs(out, exist_ok=True); full = scaled(min(512, n)); save = lambda im, f: im.save(os.path.join(out, f), optimize=True)
    save(full, 'icon-full-512.png')
    for s in (512, 192): im = scaled(s); im.putalpha(corners(s)); save(im, f'icon-{s}.png')

def favicon(name):
    """Płaska wersja wektorowa z tych samych kształtów: czytelna w karcie przeglądarki (16-32 px)."""
    k = LOOKS[name]; rot, layers = SHAPES[k['shape']]; n = lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')
    grad = lambda i, stops: f'<linearGradient id="{i}" x1="0" y1="1" x2="0" y2="0">' + ''.join(f'<stop offset="{p}" stop-color="{c}"/>' for p, c in stops) + '</linearGradient>'
    x, y, r, c, a = k['glow'][0]; defs = grad('b', k['bg']) + ''.join(grad(f'm{i}', m[0]) for i, m in enumerate(k['mats'])) + f'<radialGradient id="g" cx="{(x + 1) / 2:.2f}" cy="{(1 - y) / 2:.2f}" r="{r / 2:.2f}"><stop stop-color="{c}" stop-opacity="{a}"/><stop offset="1" stop-color="{c}" stop-opacity="0"/></radialGradient>'
    body = ''.join(f'<rect x="{n(256 * (1 + x - w / 2))}" y="{n(256 * (1 - y - h / 2))}" width="{n(256 * w)}" height="{n(256 * h)}" rx="{n(256 * r)}" fill="url(#m{m})"/>' for m, w, h, r, x, y, *_ in layers)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs>{defs}</defs><rect width="512" height="512" rx="116" fill="url(#b)"/><rect width="512" height="512" rx="116" fill="url(#g)"/><g transform="rotate({-rot} 256 256)">{body}</g></svg>\n'

if __name__ == '__main__':
    name = sys.argv[1] if len(sys.argv) > 1 else 'granatowa'; out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', 'public', 'icons'); size = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
    t = time.time(); master = os.path.join('/tmp', f'ikona-{name}-{size}.png'); render(name, size, master); export(master, out); open(os.path.join(out, 'favicon.svg'), 'w').write(favicon(name)); print('gotowe:', name, f'{time.time() - t:.0f} s', master, '→', out)
