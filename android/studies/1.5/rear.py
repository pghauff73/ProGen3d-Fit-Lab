"""Lock each grammar and FOV. Register only from the annotated leg endpoints.
Run at repository root with the measurements directory as the first argument.
"""
import sys, json, math, subprocess
from pathlib import Path
import numpy as np
from scipy.optimize import least_squares
root=Path(sys.argv[1])
photos=json.loads((root/'rear-traces.json').read_text())
def register(p,fov,observations):
    xyz=[]
    for name,sx,sz in [('fl',-1,1),('fr',1,1),('rl',-1,-1),('rr',1,-1)]:
        for code in ['e','m']:
            if code+name not in observations:continue
            d=0 if code=='m' else p['rake']
            y=p['seatHeight']-p['thickness']*.32 if code=='m' else 0
            xyz.append([sx*(p['width']/2-p['insetX']+d),y,sz*(p['depth']/2-p['insetZ']+d),*observations[code+name]])
    x,y,z,u,v=np.array(xyz).T
    f=640/math.tan(math.radians(fov*.5))
    def residual(vec):
        yaw,pitch,dist,t,shift=vec
        a,b=np.radians([yaw,pitch])
        r=x*np.cos(a)-z*np.sin(a)-shift
        s=x*np.sin(a)+z*np.cos(a)
        up=(y-t)*np.cos(b)-s*np.sin(b)
        depth=dist-(y-t)*np.sin(b)-s*np.cos(b)
        return np.r_[480+f*r/depth-u,640-f*up/depth-v]
    def solve(a):
        return least_squares(residual,[a,15,1,.4,0],bounds=([90,-20,.64,-.2,-.65],[270,70,6,1.6,.65]))
    r=min([solve(a) for a in [140,180,220]],key=lambda q:q.cost)
    return [dict(zip(['yaw','pitch','distance','target','shift'],r.x)),float(np.linalg.norm(r.fun)/np.sqrt(len(x))),len(x)]
cases=[]
for group in ['room','refined','control','extra']:
    m=json.loads((root/(group+'.json')).read_text())
    for idx,photo in enumerate(photos,9):
        orbit,rms,n=register(m['params'],m['fov'],photo['anchors'])
        cases.append(dict(group=group,id=idx,orbit=orbit,mount_rms=rms,n=n,params=m['params'],fov=m['fov'],ref=photo))
js="""
require('./android/workspace/chair-model.js');
const C=FitLabChair,w=168,h=224;
console.log('group,photo,landmarks,rms_source_px,body_iou,visible_leg_iou,whole_iou');
for(const t of JSON.parse(require('fs').readFileSync(0))){
 const mask=p=>C.mask(p.map(([x,y])=>({x:x/960,y:y/1280})),w,h);
 const body=mask(t.ref.body),leg=body.map(()=>0);
 for(const p of Object.values(t.ref.legs))mask(p).forEach((x,i)=>leg[i]|=x&&!body[i]);
 const ids=C.raster(C.geometry(t.params),C.cameraFromOrbit(t.orbit),t.fov,w,h,true).ids;
 console.log([t.group,t.id,t.n,t.mount_rms,C.score(ids.map(x=>+(x>0&&x<=2)),body).iou,
  C.score(ids.map(x=>+(x>2)),leg).iou,C.score(ids,body.map((x,i)=>x|leg[i])).iou].join(','));
}"""
subprocess.run(['node','-e',js],input=json.dumps(cases),text=True,check=True)
