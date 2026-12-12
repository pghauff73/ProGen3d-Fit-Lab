"""Compare original and automatic chair silhouettes against the same measured polygons.
Run after node check.mjs study.json. Requires the screen-array host plus NumPy and Pillow.
"""
from pathlib import Path
import csv, json, math, subprocess, sys, tempfile
import numpy as np
from PIL import Image,ImageDraw

folder=Path(__file__).resolve().parent
exe=Path(sys.argv[1]).resolve()
scene=json.loads((folder/'study.json').read_text())

def verify(view, original, temporary):
    cam=view['cam']
    a=-math.radians(cam['roll_clockwise_deg'])
    R=np.array([[math.cos(a),math.sin(a)],[-math.sin(a),math.cos(a)]])
    def mask(contours):
        img=Image.new('L',(960,1280))
        for contour in contours:
            xy=(np.array(contour)-[480,640])@R+[480,640]
            ImageDraw.Draw(img).polygon(list(map(tuple,xy)),fill=255)
        return img
    valid=np.asarray(mask([[[1,1],[959,1],[959,1279],[1,1279]]]))>0
    target=mask([view['body'],*view['legs'].values()])
    ref=temporary/'ref.png'
    target.convert('RGB').save(ref)
    expected=np.asarray(target)>0
    def owner(model):
        out=temporary/model.stem
        args=[exe,model,ref,'1','2','7','forward','--camera',*map(str,[*cam['eye'],*cam['lookat'],cam['vfov_deg']]),
              '--sequence','1','--score-frame','0','--base-color','.46','.28','.125',
              '--surface-palette',folder/'parts.tsv','--export-surface-frame',out]
        result=subprocess.run(args,cwd=temporary,capture_output=True,text=True)
        if result.returncode: raise RuntimeError(result.stderr[-800:]+result.stdout[-800:])
        return np.load(out/'owner_id.npy')
    b=owner(original)
    c=owner(folder/'grammar-auto.p3d')
    def iou(ids):
        pred=ids>0
        return float(np.sum(pred & expected & valid)/np.sum((pred|expected)&valid))
    return [iou(b),iou(c),int(np.sum((b!=c)&valid))]
with (folder/'silhouettes.csv').open('w',newline='') as f:
    writer=csv.writer(f,lineterminator='\n')
    writer.writerow(['view','iou_original','iou_refit','changed_owner_pixels'])
    for j,v in enumerate(scene['views'],1):
        with tempfile.TemporaryDirectory() as d:
            base=Path(d)/'original.p3d'
            base.write_text(scene['grammar'])
            row=verify(v,base,Path(d))
            print(j,*row,flush=True)
            writer.writerow([j,*row])
