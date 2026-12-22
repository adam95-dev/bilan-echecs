"""Extrait les silhouettes face / profil / dos de la fiche -> ref/mask_*.png"""
import cv2, numpy as np, os
from scipy import ndimage as ndi
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'ref')
BOX={'front':(17,30,357,925),'side':(17,392,612,925),'back':(17,598,917,925)}  # y0,x0,x1,y1
im=cv2.imread(f'{D}/fiche.png')
bg=np.median(im[30:60,30:120].reshape(-1,3),0)
for k,(y0,x0,x1,y1) in BOX.items():
    c=im[y0:y1,x0:x1].astype(float)
    lum=c.mean(2); d=np.abs(c-bg).max(2); sat=c.max(2)-c.min(2)
    H=y1-y0; yy=np.arange(H)[:,None]+y0
    m=(d>45)|((sat>28)&(d>20))
    low=yy>868                      # semelle claire / ombre au sol
    m=np.where(low,(d>52),m)
    if k!='side':                   # bande d'ombre entre les pieds
        a,b=(142,257) if k=='front' else (708,820); m[868-y0:,a-x0:b-x0]=False
    m=ndi.binary_closing(m,iterations=2)
    # trous fermes : on ne bouche que les petits (vrais jours entre bras et corps conserves)
    lab,n=ndi.label(~m)
    for i,s in enumerate(ndi.find_objects(lab),1):
        r=lab[s]==i
        big=r.sum()>(1200 if s[0].start+y0<840 else 1e5)
        if not big and s[0].start>0 and s[1].start>0 and s[0].stop<H and s[1].stop<x1-x0: m[s]|=r
    m=ndi.binary_opening(m,iterations=2)
    lab,n=ndi.label(m); 
    sz=ndi.sum(m,lab,range(1,n+1)); keep=[i+1 for i,v in enumerate(sz) if v>1500]
    m=np.isin(lab,keep)
    cv2.imwrite(f'{D}/mask_{k}.png',(m*255).astype('uint8'))
    ys,xs=np.where(m); print(k,m.shape,ys.min()+y0,ys.max()+y0,xs.min()+x0,xs.max()+x0,sorted(sz)[-4:])
