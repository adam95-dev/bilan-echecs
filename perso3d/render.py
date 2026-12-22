"""Rendus Cycles : planche face/profil/3-4/dos + silhouettes orthographiques (alpha)."""
import bpy, os, numpy as np, cv2
from math import radians, sin, cos
from mathutils import Vector
from common import S, CX, CD, Y0, ROOT
OUT = os.path.join(ROOT, 'renders'); os.makedirs(OUT, exist_ok=True)
AZ = {'face': 0, 'profil': 90, '34': 35, 'dos': 180}
BG = (228, 224, 226)

def look(o, t): o.rotation_euler = (Vector(t)-o.location).to_track_quat('-Z', 'Y').to_euler()

def setup():
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
    sc.cycles.use_denoising = True; sc.cycles.max_bounces = 5; sc.render.use_persistent_data = True
    w = sc.world or bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True
    b = next((n for n in w.node_tree.nodes if n.type == 'BACKGROUND'), None) or w.node_tree.nodes.new('ShaderNodeBackground')
    b.inputs[0].default_value = (.8, .78, .82, 1); b.inputs[1].default_value = .3
    rig = bpy.data.objects.new('Rig', None); sc.collection.objects.link(rig)
    cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera')); sc.collection.objects.link(cam); sc.camera = cam; cam.parent = rig
    cam.data.lens = 85
    def area(n, loc, tgt, e, size, col=(1, 1, 1)):
        l = bpy.data.lights.new(n, 'AREA'); l.energy = e; l.size = size; l.color = col; o = bpy.data.objects.new(n, l); sc.collection.objects.link(o); o.location = loc; look(o, tgt); o.parent = rig
    area('Key', (-1.6, -3.4, 2.7), (0, 0, 1.1), 120, .7); area('Fill', (2.4, -3., 1.2), (0, 0, .9), 14, 2.2, (.92, .93, 1))
    area('RimG', (-1.9, 2.1, 2.2), (0, 0, 1.1), 85, 1.3, (.95, .96, 1)); area('RimD', (1.9, 2.1, 1.7), (0, 0, 1.0), 85, 1.3, (.95, .96, 1))
    me = bpy.data.meshes.new('Sol'); k = 6; me.from_pydata([(-k, -k, 0), (k, -k, 0), (k, k, 0), (-k, k, 0)], [], [(0, 1, 2, 3)]); g = bpy.data.objects.new('Sol', me); sc.collection.objects.link(g); g.is_shadow_catcher = True
    return rig, cam, g

def shot(path, az, h=900, w=500, spp=32, target=(0, 0, .9), dist=5.4, lens=85):
    sc = bpy.context.scene; rig = bpy.data.objects['Rig']; cam = bpy.data.objects['Camera']; cam.data.type = 'PERSP'; cam.data.lens = lens
    rig.rotation_euler = (0, 0, radians(az)); t = Vector(target); rig.location = (0, 0, 0)
    # cible exprimee dans le repere du rig
    a = radians(-az); tl = Vector((t.x*cos(a)-t.y*sin(a), t.x*sin(a)+t.y*cos(a), t.z)); cam.location = tl+Vector((0, -dist, .0)); look(cam, tl)
    sc.render.resolution_x = w; sc.render.resolution_y = h; sc.render.resolution_percentage = 100; sc.cycles.samples = spp; sc.render.filepath = path; bpy.ops.render.render(write_still=True)
    im = cv2.imread(path, -1).astype(float); al = im[..., 3:]/255; o = im[..., :3]*al+np.array(BG[::-1])*(1-al); cv2.imwrite(path, o.astype('uint8'))
    return path

def sheet(name, h=900, spp=24, **k):
    w = int(h*.5); ims = [cv2.imread(shot(f'{OUT}/{name}_{v}.png', a, h, w, spp, **k)) for v, a in AZ.items()]; p = f'{OUT}/{name}_planche.png'; cv2.imwrite(p, np.hstack(ims)); return p

def silhouettes(tag):
    """Camera ortho cadree exactement comme la fiche : 1 px fiche = 2 px rendu."""
    sc = bpy.context.scene; rig = bpy.data.objects['Rig']; cam = bpy.data.objects['Camera']; g = bpy.data.objects['Sol']; g.hide_render = True
    cam.data.type = 'ORTHO'; H, W = 940, 400; sc.render.resolution_x = W*2; sc.render.resolution_y = H*2; cam.data.ortho_scale = H*S; sc.cycles.samples = 4; dn = sc.cycles.use_denoising; sc.cycles.use_denoising = False
    r = []
    for v, a in (('front', 0), ('side', 90), ('back', 180)):
        rig.rotation_euler = (0, 0, radians(a)); cam.location = (0, -5, (Y0-(10+H/2))*S); cam.rotation_euler = (radians(90), 0, 0); p = f'{OUT}/sil_{tag}_{v}.png'; sc.render.filepath = p; bpy.ops.render.render(write_still=True); r.append(p)
    g.hide_render = False; sc.cycles.use_denoising = dn; cam.data.type = 'PERSP'; return r
