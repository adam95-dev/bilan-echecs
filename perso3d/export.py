"""Exporte .blend (compresse, camera + lumieres), .glb et .obj (maillages seuls)."""
import bpy, os, shutil, zipfile
from common import ROOT
def run():
    o = os.path.join(ROOT, 'export'); os.makedirs(o, exist_ok=True); f = lambda e: os.path.join(o, 'personnage.'+e)
    for x in bpy.data.objects: x.select_set(x.type == 'MESH' and x.name != 'Sol')
    bpy.ops.export_scene.gltf(filepath=f('glb'), export_format='GLB', use_selection=True, export_yup=True)
    bpy.ops.wm.obj_export(filepath=f('obj'), export_selected_objects=True, export_materials=True, path_mode='COPY')
    for t in ('visage.png', 'weave_n.png'): shutil.copy(os.path.join(ROOT, 'tex', t), o)      # textures a cote du .mtl
    with zipfile.ZipFile(os.path.join(o, 'personnage_obj.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
        for t in ('personnage.obj', 'personnage.mtl', 'visage.png', 'weave_n.png'): z.write(os.path.join(o, t), t)
    bpy.ops.wm.save_as_mainfile(filepath=f('blend'), compress=True)
    for n in sorted(os.listdir(o)): print('total', n, round(os.path.getsize(os.path.join(o, n))/1e6, 1), 'Mo')
