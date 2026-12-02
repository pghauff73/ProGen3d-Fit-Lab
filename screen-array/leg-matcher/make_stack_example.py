"""Produce a tiny RGB/owner export manifest for the standalone screen-array scorer."""
import argparse
import json
from pathlib import Path
import numpy as np
from PIL import Image
from render import default_scene, orbit_camera, render


def main(base):
    base=Path(base)
    base.mkdir(parents=True,exist_ok=True)
    views={}
    states=[{'t':t,'renders':{}} for t in (.025,.095,.18)]
    for name,azimuth,role in [('front',0,'fit'),('oblique',35,'fit'),('new_view',-50,'check')]:
        cam=orbit_camera(96,96,azimuth,12,2.4)
        rgb,ids,_=render(cam,*default_scene(splay_x=.095))
        encoded=np.where(rgb<=.0031308,12.92*rgb,1.055*rgb**(1/2.4)-.055)
        Image.fromarray(np.rint(255*encoded).astype('uint8')).save(base/f'{name}_photo.png')
        Image.fromarray(ids).save(base/f'{name}_target.png')
        views[name]={'role':role,'photo':{'path':f'{name}_photo.png','encoding':'srgb8'},'target_id':f'{name}_target.png'}
        for i,state in enumerate(states):
            rgb,ids,_=render(cam,*default_scene(splay_x=state['t']))
            stem=f'{name}_state{i}'
            np.save(base/(stem+'.npy'),rgb,allow_pickle=False)
            Image.fromarray(ids).save(base/(stem+'_id.png'))
            state['renders'][name]={'rgb':{'path':stem+'.npy','encoding':'linear_npy'},'owner_id':stem+'_id.png'}
    data={'criteria':{'min_coverage':.95,'min_iou':.9,'max_absent_spill':0},'views':views,'states':states}
    (base/'manifest.json').write_text(json.dumps(data,indent=2)+'\n',encoding='utf-8')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out-dir',type=Path,default=Path(__file__).resolve().parent/'_generated'/'example_stack')
    main(parser.parse_args().out_dir)
