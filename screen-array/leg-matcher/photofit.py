"""Real photograph pilot, scored in a fixed original-image band below the chair base.

Run python photofit.py from any folder. photofit_inputs.json records camera
assumptions, the grid, the original-image mask rule, fixed gates and light model.
"""
import hashlib
from itertools import product
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import binary_erosion

if __package__:
    from .render import LEG_SIGNS, Leg, Seat, grounded_foot, orbit_camera, render
    from .score import score_view, select_t
else:
    from render import LEG_SIGNS, Leg, Seat, grounded_foot, orbit_camera, render
    from score import score_view, select_t

ROOT = Path(__file__).resolve().parent
COLOURS = ['#186b9e', '#ca5f11', '#723e9b', '#00836d']


def linear_rgb(image):
    values=image.astype(np.float32)/255
    return np.where(values<=.04045, values/12.92, ((values+.055)/1.055)**2.4)


def target_mask(image, view, m):
    """Assign photograph evidence once, independently of rendered geometry."""
    h,w=image.shape[:2]
    y,x=np.ogrid[:h,:w]
    valid=np.broadcast_to(y>=m['first_y'],(h,w)).copy()
    wood=image.min(axis=2)<m['srgb_min_below']
    if view=='front':
        left=x<m['front_half_split_x']
        overlap=y<=m['front_last_overlap_y']
        front=np.broadcast_to(np.where(left,1,2),(h,w))
        left_line=np.array(m['front_left_interface_xy'])
        right_line=np.array(m['front_right_interface_xy'])
        interp=lambda a:np.interp(y[:,0],a[:,1],a[:,0])[:,None]
        l,r=interp(left_line),interp(right_line)
        rear=np.where(left,np.where(x>l,3,1),np.where(x<r,4,2))
        ids=np.where(overlap,rear,front)
        seam=np.where(left,abs(x-l),abs(x-r))
        valid &= ~(overlap & (seam<=m['front_ignore_divider_halfwidth_px']))
    else:
        ids=np.array(m['oblique_order'])[np.digitize(x,m['oblique_x_breaks'])]
    return np.where(valid&wood,ids,0).astype(np.uint8),valid


def observations(config):
    records={}
    samples=[]
    for view,c in config['views'].items():
        path=ROOT/'inputs'/c['file']
        raw=np.array(Image.open(path).convert('RGB'))
        assert list(raw.shape[:2][::-1])==c['source_size_xy']
        labels,valid=target_mask(raw,view,config['mask'])
        rgb=linear_rgb(raw)
        samples.append(rgb[(labels!=0)&valid])
        records[view]={'rgb':rgb,'raw':raw,'ids':labels,'valid':valid,'camera':c,
                       'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
    albedo=np.clip(np.median(np.concatenate(samples),axis=0)/config['material']['scale'],0,1)
    return records,albedo


def samples_at(records,divisor):
    result={}
    for name,original in records.items():
        h,w=original['ids'].shape
        height=max(1,round(h/divisor)); width=max(1,round(w/divisor))
        # Nearest original pixel at the centre of each downsampled camera pixel.
        ys=np.floor((np.arange(height)+.5)*h/height).astype(int)
        xs=np.floor((np.arange(width)+.5)*w/width).astype(int)
        az,el,dist,*look=original['camera']['orbit_az_el_distance_target_xyz']
        camera=orbit_camera(width,height,np.rad2deg(az),np.rad2deg(el),dist,tuple(look),original['camera']['vfov_deg'])
        result[name]={k:original[k][ys[:,None],xs[None,:]] for k in ['rgb','ids','valid']}
        result[name]['camera']=camera
    return result


def scene_for(p,config,albedo):
    b=config['base']; legs=[]
    for leg_id,(x,z) in LEG_SIGNS.items():
        xz=(x*b['foot_halfwidth'],z*b['foot_halfdepth'])
        mount=(x*(b['foot_halfwidth']-p['splay_x']),b['mount_y'],z*(b['foot_halfdepth']-p['splay_z']))
        foot=grounded_foot(xz,mount,p['foot_radius'])
        legs.append(Leg(leg_id,foot,mount,p['foot_radius'],p['mount_radius'],albedo))
    return legs,Seat(b['seat_lo'],b['seat_hi'],(.55,.52,.45))


def measure(p,views,config,albedo):
    lights=config['material']; scene=scene_for(p,config,albedo); records={}
    for name,view in views.items():
        rgb,owner,_=render(view['camera'],*scene,light_dir=lights['light_dir'],ambient=lights['ambient'])
        records[name]=score_view(view['rgb'],rgb,view['ids'],owner,view['valid'])
    return dict(parameters=p,views=records)


def choose(rows,config):
    """Apply the same selection contract across every state of this resolution."""
    g=config['gate']
    result=select_t([{'t':row['parameters'],'views':row['views']} for row in rows],
                    min_coverage=g['view_coverage'],min_iou=g['view_iou'],
                    max_absent_spill=g['max_absent_spill'],min_leg_coverage=g['per_visible_id_coverage'],
                    min_leg_iou=g['per_visible_id_iou'],fit_views=tuple(config['views']))
    for row,audit in zip(rows,result['candidates']):
        row.update(eligible=audit['eligible'],reasons=audit['reasons'],overlap_rgb_sum=audit['raw_sum'],
                   penalized_sum=audit['penalized_total'])
    ordered=sorted((rows[i] for i in result['eligible_indices']),key=lambda r:r['overlap_rgb_sum'])
    selected=None if result['selected_index'] is None else rows[result['selected_index']]
    diagnostic=rows[result['penalized_diagnostic']['index']]
    return selected,diagnostic,ordered,len(result['tied_indices'])


def compact(row):
    summary={}
    for name,view in row['views'].items():
        summary[name]={key:view[key] for key in ('coverage','iou','matched_pixels','missing_pixels','spill_pixels')}
        summary[name]['per_id']={leg:{key:data[key] for key in ('matched_pixels','missing_pixels','spill_pixels')}
                                  for leg,data in view['per_id'].items()}
    return dict(parameters=row['parameters'],eligible=row['eligible'],overlap_rgb_sum=row['overlap_rgb_sum'],
                penalized_sum=row['penalized_sum'],reasons=row['reasons'],views=summary)


def overlay(records,config,selected,albedo,path):
    """Show fixed photo masks and actual native-resolution renders at the selected state."""
    scene=scene_for(selected['parameters'],config,albedo)
    plate=Image.new('RGB',(1080,568),'#f8f6f1')
    pen=ImageDraw.Draw(plate)
    def font(n,bold=False):
        try:return ImageFont.truetype('DejaVuSans'+('-Bold' if bold else '')+'.ttf',n)
        except OSError:return ImageFont.load_default()
    heading='Leg outlines at the selected grammar state' if selected['eligible'] else 'No native match: minimum-penalty diagnostic outlines'
    pen.text((20,9),heading,fill='#202f2c',font=font(25,True))
    pen.text((20,46),'Observed outlines in cyan   /   rendered outlines in red   /   darkened pixels outside the score',fill='#324741',font=font(15))
    views=samples_at(records,1)
    for j,(name,orig) in enumerate(records.items()):
        v=views[name]; r,owner,_=render(v['camera'],*scene,light_dir=config['material']['light_dir'],ambient=config['material']['ambient'])
        pic=orig['raw'].copy()
        pic[~orig['valid']]=(pic[~orig['valid']]*.55).astype(np.uint8)
        for value in range(1,5):
            target=orig['ids']==value
            pred=(owner==value)&orig['valid']
            ob=target&~binary_erosion(target,iterations=3)
            pr=pred&~binary_erosion(pred,iterations=3)
            pic[ob]=[8,184,207]
            pic[pr]=[225,63,48]
        y0=config['mask']['first_y']-25
        pic=Image.fromarray(pic[y0:])
        pic.thumbnail((1040,207),Image.Resampling.LANCZOS)
        ys=90+235*j
        pen.text((20,ys-16),name.capitalize()+' view',fill='#253d37',font=font(14,True))
        plate.paste(pic,((1080-pic.width)//2,ys+3))
    plate.save(path)


def original_summary(resolution):
    selected=resolution['selected']
    return {'evaluations':resolution['evaluations'],'eligible_count':resolution['eligible_count'],
            'selected_t':resolution['selected_t'],'raw_overlap_rgb_sum':selected['overlap_rgb_sum'] if selected else None,
            'matched_pixels':sum(v['matched_pixels'] for v in selected['views'].values()) if selected else 0}


def main(output_dir=ROOT/'_generated'):
    output_dir=Path(output_dir)
    output_dir.mkdir(parents=True,exist_ok=True)
    config=json.loads((ROOT/'photofit_inputs.json').read_text())
    original,albedo=observations(config)
    views=samples_at(original,4)
    grid=config['grid']
    rows=[measure(dict(zip(grid,items)),views,config,albedo) for items in product(*grid.values())]
    lowwinner,diagnostic,eligible,_=choose(rows,config)
    shortlist=(eligible if eligible else sorted(rows,key=lambda r:r['penalized_sum']))[:5]
    include=[rows[0],diagnostic,*shortlist]
    states={tuple(r['parameters'].values()):r['parameters'] for r in include}
    rescored={}
    for div in (2,1):
        v=samples_at(original,div)
        parameters=list(states.values()) if div==2 else [row['parameters'] for row in rows]
        scored=[measure(p,v,config,albedo) for p in parameters]
        dense_winner,dense_diagnostic,winning,tie_count=choose(scored,config)
        rescored[str(div)]={'evaluations':len(scored),'eligible_count':len(winning),'selected':dense_winner,
                            'selected_t':next((i for i,row in enumerate(rows) if dense_winner is not None and row['parameters']==dense_winner['parameters']),None),
                            'candidates':[compact(r) for r in scored],'baseline':scored[0],
                            'min_penalty':dense_diagnostic,'tied_raw_min_count':tie_count}
    output={'experiment':'Two-view photographic leg pilot, fixed weak target masks below y=770. Both photographs are in-sample.','grid_size':len(rows),
            'definition_of_t':'Integer lexicographic index of the four named parameters in photofit_inputs.json; zero-based, last parameter varies fastest.',
            'cutoffs':config['gate'],'quarter_eligible_count':len(eligible),'baseline_t':0,'baseline':rows[0],
            'score_resolutions':{str(div):{n:[v['camera'].width,v['camera'].height] for n,v in samples_at(original,div).items()} for div in (4,2,1)},
            'quarter_selected_t':rows.index(lowwinner) if lowwinner else None,'quarter_selected':lowwinner,
            'quarter_min_penalty_t':rows.index(diagnostic),'quarter_min_penalty':diagnostic,'all_quarter_states':[compact(r) for r in rows],
            'fixed_linear_albedo':albedo.tolist(),'source_hashes':{k:v['sha256'] for k,v in original.items()},
            'shortlist_rule':'At half resolution rescore the quarter baseline, minimum-penalty state and first five eligible quarter states ordered by raw overlap RGB sum (or five minimum-penalty diagnostics if no eligible quarter state). At original image resolution independently evaluate all 225 states. Gates, targets and camera assumptions remain fixed.',
            'higher_resolution':rescored,'limitations':['Uncalibrated archived fixed 27 degree cameras and fixed rectangular foot layout; uniform matte wood; seat occluder only.','The scored band omits mounts and seat. Shape outside the band is a grammar extrapolation. Shared mount height was fixed; fitted lengths are relative.','Wood masks are weak labels aided by background separation and fixed physical leg regions, not independent manual polygons or a held-out test.','Raw sums depend on matched area and pixel resolution; compare raw sums only within the same resolution and examine coverage, spill and the penalty-optimal alternative.']}
    output['original_resolution']=original_summary(rescored['1'])
    (output_dir/'photofit_results.json').write_text(json.dumps(output,indent=2,allow_nan=False)+'\n')
    best=rescored['1']['selected'] or rescored['1']['min_penalty']
    overlay(original,config,best,albedo,output_dir/'Chair_Leg_Photo_Fit.png')
    print('Quarter:',len(eligible),'/',len(rows), 'eligible;',output['quarter_selected_t'])
    for div,row in rescored.items():
        if row['selected']:
            top=row['selected']; print('divisor',div,'state',top['parameters'],'raw',top['overlap_rgb_sum'],'penalized',top['penalized_sum'],
                                       [(n,round(r['iou'],3),round(r['coverage'],3)) for n,r in top['views'].items()])
        else:print('divisor',div,'no eligible state at this resolution')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out-dir',type=Path,default=ROOT/'_generated')
    main(parser.parse_args().out_dir)
