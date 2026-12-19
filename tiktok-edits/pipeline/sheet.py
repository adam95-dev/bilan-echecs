import sys, glob
from PIL import Image, ImageDraw
d=sys.argv[1]; out=sys.argv[2]; cols=int(sys.argv[3]) if len(sys.argv)>3 else 5; w=int(sys.argv[4]) if len(sys.argv)>4 else 360
fs=sorted(glob.glob(d+'/*.jpg'))
h=int(w*1920/1080); rows=(len(fs)+cols-1)//cols
S=Image.new('RGB',(cols*w,rows*h),(40,40,40))
for i,f in enumerate(fs):
    im=Image.open(f).resize((w,h)); S.paste(im,((i%cols)*w,(i//cols)*h))
    ImageDraw.Draw(S).text(((i%cols)*w+6,(i//cols)*h+6),f.split('/')[-1],fill=(255,255,0))
S.save(out)
