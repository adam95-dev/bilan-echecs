"""python build.py [--parts head,jacket,pants,shoes] [--tag etape1] [--h 700] [--spp 24] [--band y0 y1]
   [--zoom az,x,y,z,dist] [--nosheet] [--export]"""
import sys, os, argparse, time; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, importlib
a = argparse.ArgumentParser(); a.add_argument('--parts', default='head,jacket,pants,hands,shoes'); a.add_argument('--tag', default='final'); a.add_argument('--h', type=int, default=700); a.add_argument('--spp', type=int, default=24)
a.add_argument('--band', nargs=2); a.add_argument('--zoom', action='append', default=[]); a.add_argument('--nosheet', action='store_true'); a.add_argument('--nosil', action='store_true'); a.add_argument('--export', action='store_true'); A = a.parse_args()
bpy.ops.wm.read_factory_settings(use_empty=True)
t = time.time(); import common, render, compare
for p in A.parts.split(','): importlib.import_module(p).build(); print(p, round(time.time()-t, 1), 's', flush=True)
render.setup(); print('tris', sum(len(m.loops)-2*len(m.polygons) for m in bpy.data.meshes))
if not A.nosil: render.silhouettes(A.tag); compare.run(A.tag, *(map(int, A.band) if A.band else ()))
if not A.nosheet: print(render.sheet(A.tag, A.h, A.spp))
for i, z in enumerate(A.zoom):
    az, x, y, zz, d = map(float, z.split(',')); print(render.shot(f'{render.OUT}/{A.tag}_zoom{i}.png', az, 800, 800, A.spp, (x, y, zz), d))
if A.export: import export; export.run()
print('total', round(time.time()-t, 1), 's')
