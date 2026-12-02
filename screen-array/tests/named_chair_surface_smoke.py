"""Run the actual host renderer with a known grammar time, two fit views and a held-out view."""
import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

SCREEN = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(SCREEN/'tools'))
from fit_chair_surfaces import OWNER, annotation_labels, fit, read_observation


def annotation_check():
    overlapping = [[[1,1],[5,1],[5,5],[1,5]], [[4,1],[7,1],[7,4],[4,4]]]
    data = {'width':10,'height':7,'polygons':[{'owner':6,'points':overlapping[0]},
            {'owner':7,'points':overlapping[1]}], 'background':[[[8,0],[10,0],[10,7],[8,7]]],
            'exclusions':[[[1,1],[2,1],[2,2],[1,2]]]}
    ids, valid = annotation_labels(data,(7,10),'example')
    assert not valid[0,0] and not valid[1,1] and not valid[2,4]
    assert valid[3,2] and ids[3,2]==6 and valid[2,6] and ids[2,6]==7
    assert valid[1,9] and ids[1,9]==0
    try:
        annotation_labels(dict(data, sourceSha256='wrong'), (7,10), 'example')
        raise AssertionError('Mismatched photo digest accepted')
    except ValueError:
        pass


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('screen_array',type=Path)
    args=p.parse_args()
    exe=args.screen_array.resolve()
    annotation_check()
    grammar=SCREEN/'examples/chair-surface-fit/Chair_Surface_Grid.p3d'
    with tempfile.TemporaryDirectory() as name:
        tmp=Path(name)
        reserved=tmp/'reserved.json'
        reserved.write_text(json.dumps({'role':'holdout'}))
        try:
            read_observation(tmp,{'role':'fit','annotation':reserved.name,'image':'never-read.png'},tmp)
            raise AssertionError('A held-out annotation was allowed for fitting')
        except ValueError as error:
            assert 'held-out annotation' in str(error)
        blank=tmp/'reference.png'
        Image.new('RGB',(176,160)).save(blank)
        palette=tmp/'wood.tsv'
        palette.write_text('ArmLeft 0.3 0.4 0.5\nArmRight 0.3 0.4 0.5\n')
        spec={'grammar':str(grammar),'states':[0,1,2],'base_color':[.5,.42,.36],
              'surface_albedos':{'ArmLeft':[.3,.4,.5],'ArmRight':[.3,.4,.5]},
              'criteria':{'min_coverage':1,'min_iou':1,'max_absent_spill':0},'views':{}}
        for name,eye in [('front',[0,1.12,3.8]),('oblique',[-1.7,1.15,3.5]),('withheld',[2.5,1.3,-3.4])]:
            render=tmp/name
            look=[0,.83,0]
            subprocess.run([str(exe),str(grammar),str(blank),'1','2','1','forward','--camera',
                            *map(str,eye+look+[32]),'--sequence','3','--score-frame','1','--base-color',
                            *map(str,spec['base_color']),'--surface-palette',str(palette),'--export-surface-frame',
                            str(render)],check=True,capture_output=True)
            config=json.loads((render/'frame.json').read_text())
            assert config['owner_ids']==OWNER and config['schema']==2
            assert config['rasterized_primitive_counts_by_id'][1:]==[1]*8
            assert np.allclose(config['surface_albedos']['ArmLeft'],[.3,.4,.5])
            rid=np.load(render/'owner_id.npy')
            assert all(np.count_nonzero(rid==i)>0 for i in range(5,9))
            rgb=np.load(render/'rgb.npy')
            srgb=np.where(rgb<=.0031308,12.92*rgb,1.055*rgb**(1/2.4)-.055)
            photo=tmp/(name+'.png')
            Image.fromarray(np.uint8(np.rint(255*srgb))).save(photo)
            spec['views'][name]={'role':'check' if name=='withheld' else 'fit','image':photo.name,
                                 'target_id':name+'/owner_id.npy','camera':{'eye':eye,'look_at':look,
                                                                           'vertical_fov_degrees':32}}
        manifest=tmp/'manifest.json'
        manifest.write_text(json.dumps(spec))
        result=fit(manifest,exe)
        decision=result['decision']
        assert decision['eligible_indices']==[1] and decision['selected_t']==1
        holdout=result['held_out_at_selected_state']['withheld']
        assert holdout['coverage']==1 and holdout['iou']==1
        assert len(holdout['per_id'])==8
        # A rejected grid must not touch held-out source data.
        spec['states']=[0,2]
        spec['views']['withheld']['image']='never-read.png'
        manifest.write_text(json.dumps(spec))
        rejected=fit(manifest,exe)
        assert rejected['decision']['status']=='no_match' and not rejected['held_out_at_selected_state']
        spec['views']['oblique']['image']=spec['views']['front']['image']
        manifest.write_text(json.dumps(spec))
        try:
            fit(manifest,exe)
            raise AssertionError('A repeated source original counted as two cameras')
        except ValueError as error:
            assert 'distinct original' in str(error)
        print(f'Native surface fit recovered t=1 of 3; holdout IoU={holdout["iou"]}, '
              f'{holdout["matched_pixels"]} matching held-out pixels; no-match check passed.')


if __name__=='__main__':
    main()
