#!/usr/bin/env python3
"""Exercise a real host screen-array executable, its grammar rasterizer and the Python scorer.

python screen-array/tests/native_leg_frame_smoke.py /absolute/path/to/screen-array
Optional --selected-grammar FILE and --keep NEW_DIRECTORY. Requires NumPy.
"""
import argparse
from contextlib import nullcontext
import json
from pathlib import Path
import subprocess
import sys
import tempfile

import numpy as np

MATCHER=Path(__file__).resolve().parents[1]/'leg-matcher'
sys.path.insert(0,str(MATCHER))
from score import score_view,select_t

H,W=113,169
NAMES=('LegFL','LegFR','LegRL','LegRR')
ALBEDO=(.55,.37,.19)
CAMERA=(0,0,3, 0,0,0, 39)
# The posts share one material. A horizontal unlabelled object is in front of them.
POSTS=[(-.48,.13),(.48,.15),(-.18,-.20),(.18,-.24)]


def primitive(name,p0,p1,radius):
    sample=' '.join(f'{v:.5f}' for v in (*p0,radius,*p1,radius))
    return (f'{name} -> [ Object(id({name}) name({name}) class(FixturePart) taxonomy(Furniture Chair Part)) '
            f'[ !I(TaperedSweep(samples({sample}) up(0 0 1) segments(24) cap(all)) '
            'material(amberwarmwood) 1 1) ] ]')


def fixture(names):
    present=set(names)
    rules=[primitive(n,(x,-.44,z),(x,.47,z),.064) for n,(x,z) in zip(NAMES,POSTS) if n in present]
    if 'Seat' in present:
        rules.append(primitive('Seat',(-.82,.14,.65),(.82,.14,.65),.094))
    return ('Start -> [ Object(id(Chair) name(Chair) class(ChairAssembly) taxonomy(Furniture Chair)) [ '
            +' '.join(f'[ {n} ]' for n in names)+' ] ]\n'+'\n'.join(rules)+'\n')


def camera_pixel(pt):
    f=.5*H/np.tan(np.deg2rad(CAMERA[-1])/2)
    x,y,z=pt
    return int(W*.5+x*f/(3-z)),int(H*.5-y*f/(3-z))


def read_frame(path):
    meta=json.loads((path/'frame.json').read_text())
    assert meta['width']==W and meta['height']==H and meta['origin']=='top-left'
    assert meta['owner_ids']=={'other_or_background':0,'LegFL':1,'LegFR':2,'LegRL':3,'LegRR':4}
    assert meta['render']['rgb']['encoding']=='linear_npy'
    rgb=np.load(path/meta['render']['rgb']['path'],allow_pickle=False)
    ids=np.load(path/meta['render']['owner_id'],allow_pickle=False)
    assert ids.dtype==np.uint8 and ids.shape==(H,W)
    assert rgb.dtype.str=='<f4' and rgb.shape==(H,W,3) and rgb.flags.c_contiguous
    assert np.isfinite(rgb).all() and np.all((rgb>=0)&(rgb<=1))
    assert int(ids.max())<=4
    assert np.bincount(ids.ravel(),minlength=5).tolist()==meta['visible_pixel_counts_by_id']
    return rgb,ids,meta


def smoke(exe,folder,selected):
    reference=folder/'reference.ppm'
    reference.write_bytes(f'P6\n{W} {H}\n255\n'.encode()+bytes([109,111,113])*W*H)

    def launch(grammar,destination,camera=CAMERA,*,base=ALBEDO,sequence=1,frame=None,
               image=None,mesh=None,expected_error=False):
        argv=[str(exe),str(grammar),str(reference if image is None else image),'1','2','1','forward','--camera',*map(str,camera),
              '--sequence',str(sequence)]
        if base is not None:argv+=['--base-color',*map(str,base)]
        if frame is not None:argv+=['--score-frame',str(frame)]
        if mesh is not None:argv+=['--mesh',str(mesh),'amberwarmwood']
        argv+=['--export-leg-frame',str(destination)]
        run=subprocess.run(argv,cwd=folder,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        if expected_error:
            assert run.returncode!=0,(argv,run.stdout,run.stderr)
            return
        if run.returncode or not (destination/'frame.json').is_file():
            raise RuntimeError(f'Native export failed ({run.returncode})\n{run.stderr}\n{run.stdout[-2000:]}')
        return read_frame(destination)

    def synthesized(key,names):
        grammar=folder/f'{key}.p3d';grammar.write_text(fixture(names))
        return launch(grammar,folder/key)

    all_legs=list(NAMES)
    solo=[synthesized(f'solo-{i}',[n]) for i,n in enumerate(NAMES,1)]
    seat_rgb,seat_ids,_=synthesized('seat',['Seat'])
    exposed_rgb,exposed,exposed_meta=synthesized('unoccluded',all_legs)
    combined_rgb,combined,meta=synthesized('combined',all_legs+['Seat'])
    reversed_rgb,reversed_ids,_=synthesized('reordered',['Seat']+list(reversed(all_legs)))
    np.testing.assert_array_equal(combined,reversed_ids)
    np.testing.assert_array_equal(combined_rgb,reversed_rgb)

    # Independent comparison: solo RGB foregrounds provide geometric footprints
    # despite identical albedo. Build the expected multi-object image pixelwise.
    target=np.zeros((H,W),np.uint8);target_rgb=np.zeros((H,W,3),np.float32)
    for leg,(rgb,owner,solo_meta) in enumerate(solo,1):
        occupied=(rgb!=0).any(axis=2)
        assert occupied.sum()>25 and np.all(owner[occupied]==leg)
        assert np.all(owner[~occupied]==0) and np.all(target[occupied]==0)
        x,z=POSTS[leg-1]
        u,v=camera_pixel((x,-.18,z))
        assert owner[v,u]==leg,(leg,u,v)
        assert solo_meta['rasterized_primitive_counts_by_id'][leg]>0
        target[occupied]=leg;target_rgb[occupied]=rgb[occupied]
    np.testing.assert_array_equal(exposed,target)
    np.testing.assert_allclose(exposed_rgb,target_rgb,rtol=0,atol=1e-6)
    assert all(n>0 for n in exposed_meta['rasterized_primitive_counts_by_id'][1:])
    seat_footprint=(seat_rgb!=0).any(axis=2)
    assert seat_footprint.any() and not seat_ids.any()
    hidden=seat_footprint&(target!=0)
    assert set(np.unique(target[hidden]))==set(range(1,5))
    target[seat_footprint]=0;target_rgb[seat_footprint]=seat_rgb[seat_footprint]
    np.testing.assert_array_equal(combined,target)
    np.testing.assert_allclose(combined_rgb,target_rgb,rtol=0,atol=1e-6)
    assert all(n>0 for n in meta['rasterized_primitive_counts_by_id'])

    # Native RGB + owner arrays enter the same fixed-support Python objective.
    correct=score_view(target_rgb,combined_rgb,target,combined)
    unoccluded=score_view(target_rgb,exposed_rgb,target,exposed)
    assert correct['iou']==1 and correct['coverage']==1 and correct['total']<.002
    assert unoccluded['spill_pixels']==int(hidden.sum()) and unoccluded['missing_pixels']==0
    candidates=[{'t':'without-seat','views':{'front':unoccluded}},{'t':'full-chair','views':{'front':correct}}]
    selection=select_t(candidates,min_coverage=1,min_iou=1,max_absent_spill=0)
    assert selection['selected_t']=='full-chair' and selection['eligible_indices']==[1]

    g=folder/'combined.p3d'
    saved=(folder/'combined'/'frame.json').read_bytes()
    launch(g,folder/'combined',expected_error=True)
    assert (folder/'combined'/'frame.json').read_bytes()==saved
    launch(g,folder/'missing-base',base=None,expected_error=True)
    assert not (folder/'missing-base').exists()
    mesh=folder/'anonymous.obj'
    mesh.write_text('v 0 0 0\nv .1 0 0\nv 0 .1 0\nf 1 2 3\n')
    launch(g,folder/'no-semantic-mesh',mesh=mesh,expected_error=True)
    assert not (folder/'no-semantic-mesh').exists()
    alternate=folder/'alternate-reference.ppm'
    alternate.write_bytes(f'P6\n{W} {H}\n255\n'.encode()+bytes([10,219,92])*W*H)
    separate_rgb,separate_ids,_=launch(g,folder/'alternate-reference',image=alternate)
    np.testing.assert_array_equal(separate_ids,combined)
    np.testing.assert_array_equal(separate_rgb,combined_rgb)
    launch(g,folder/'ambiguous-frame',sequence=2,expected_error=True)
    assert not (folder/'ambiguous-frame').exists()
    _,indexed,index_meta=launch(g,folder/'exact-frame',sequence=2,frame=1)
    np.testing.assert_array_equal(indexed,combined)
    assert index_meta['frame_index']==1

    # Execute the actual selected physical sweeps from the four numeric parameter values.
    if not selected.is_file():
        raise ValueError(f'Missing selected P3D grammar: {selected}')
    selected_camera=(.95,.93,2.30, 0,.33,0, 42)
    selected_rgb,selected_ids,selected_meta=launch(selected,folder/'selected',selected_camera)
    assert set(np.unique(selected_ids))=={0,1,2,3,4}
    assert all(n>0 for n in selected_meta['rasterized_primitive_counts_by_id'])
    selected_score=score_view(selected_rgb,selected_rgb,selected_ids,selected_ids)
    assert selected_score['total']==0. and selected_score['iou']==1.
    return {'pixels_occluded_by_seat':int(hidden.sum()),
            'fixture_visible_pixels_by_id':meta['visible_pixel_counts_by_id'],
            'selected_grammar':selected.name,'selected_visible_pixels_by_id':selected_meta['visible_pixel_counts_by_id'],
            'raw_rgb_sum':correct['overlap_rgb_sum'],'winner':selection['selected_t']}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('executable',type=Path)
    p.add_argument('--selected-grammar',type=Path,default=MATCHER/'native'/'Photo_Fitted_Chair_Legs.p3d')
    p.add_argument('--keep',type=Path,help='Store generated fixtures and exports in this new directory')
    args=p.parse_args()
    if args.keep:args.keep.mkdir(parents=True,exist_ok=False)
    with (nullcontext(args.keep) if args.keep else tempfile.TemporaryDirectory()) as temp:
        result=smoke(args.executable.resolve(),Path(temp).resolve(),args.selected_grammar.resolve())
    print(json.dumps(result,indent=2))


if __name__=='__main__':main()
