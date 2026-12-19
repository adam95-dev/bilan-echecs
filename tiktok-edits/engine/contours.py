import numpy as np, json, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
from PIL import Image
from skimage import measure
from matplotlib.path import Path
out={}
def area(c): x,y=c[:,0],c[:,1]; return 0.5*np.sum(x*np.roll(y,-1)-np.roll(x,-1)*y)
for c in 'wb':
  for t in 'PNBRQK':
    a=np.array(Image.open(f'assets/pieces/{c}{t}_mask.png'))[:,:,3].astype(float)/255
    a=np.pad(a,2)
    N=a.shape[0]-4
    cs=measure.find_contours(a,0.5)
    polys=[]
    for k in cs:
        k=measure.approximate_polygon(k,tolerance=0.9)
        if len(k)<4: continue
        # (row,col) -> (x,y) normalisé, y vers le haut
        xy=np.stack([(k[:,1]-2)/N,1-(k[:,0]-2)/N],1)
        if abs(area(xy))<2e-4: continue
        polys.append(xy)
    # nesting
    shapes=[]
    for i,p in enumerate(polys):
        depth=sum(Path(q).contains_point(p[0]) for j,q in enumerate(polys) if j!=i)
        if depth%2==0:
            pts=p if area(p)>0 else p[::-1]
            holes=[]
            for j,q in enumerate(polys):
                if j==i: continue
                d2=sum(Path(r).contains_point(q[0]) for m,r in enumerate(polys) if m!=j)
                if d2==depth+1 and Path(p).contains_point(q[0]):
                    holes.append((q if area(q)<0 else q[::-1]).round(4).tolist())
            shapes.append({'outer':pts.round(4).tolist(),'holes':holes})
    allp=np.concatenate(polys)
    out[c+t]={'shapes':shapes,'bbox':[float(allp[:,0].min()),float(allp[:,1].min()),float(allp[:,0].max()),float(allp[:,1].max())]}
    print(c+t,len(shapes),[len(s['outer']) for s in shapes],[len(s['holes']) for s in shapes],np.round(out[c+t]['bbox'],3))
json.dump(out,open('assets/pieces/shapes.json','w'))
