# Personnage techwear 3D (Blender / bpy)

    pip install bpy opencv-python-headless scipy          # Python 3.13, bpy 5.3
    python ref_masks.py                                    # silhouettes de la fiche
    python build.py --tag final --export                   # modele + IoU + planche + export/
    ./zoom.sh essai head,jacket 12 35,0,0,1.33,1.7         # gros plan : azimut,x,y,z,distance

`common.py` helpers/materiaux · `head.py` · `jacket.py` · `pants.py` · `hands.py` (gants) · `shoes.py` · `render.py` · `compare.py` (IoU) · `export.py`

Tout est modelise en pixels de la fiche (1 px = 2,03 mm), voir `common.P`.
`export/personnage.obj` n'est pas versionne (66 Mo) : il est dans `personnage_obj.zip`.
