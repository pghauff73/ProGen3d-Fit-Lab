"""Controlled multiview recovery with a shared symmetric leg grammar.

Run python leg_match/demo.py from the project root. Writes demo_results.json
and Leg_Grammar_Walk.png to the output directory. Requires NumPy and Pillow.
"""
from dataclasses import asdict,replace
from pathlib import Path
import argparse
import json

import numpy as np
from PIL import Image, ImageDraw, ImageFont
if __package__:
    from .render import default_scene,orbit_camera,render
    from .search import Parameter,Observation,bounded_walk,exhaustive_1d,evaluate_grammar
    from .score import select_t
else:
    from render import default_scene,orbit_camera,render
    from search import Parameter,Observation,bounded_walk,exhaustive_1d,evaluate_grammar
    from score import select_t

HERE=Path(__file__).resolve().parent
PARAMETERS=[Parameter('t',0.,1.,.25),Parameter('foot_radius',.022,.054,.008),
            Parameter('attachment_radius',.032,.064,.008)]
# Chosen independently of the search lattice; every parameter is off its finest grid.
TRUTH={'t':.613,'foot_radius':.0384,'attachment_radius':.0513}
STARTS=[{'t':.125,'foot_radius':.026,'attachment_radius':.062},
        {'t':.875,'foot_radius':.046,'attachment_radius':.034},
        {'t':.50,'foot_radius':.034,'attachment_radius':.046}]
GATES={'min_coverage':.95,'min_iou':.90,'max_absent_spill':0}
TRAIN=[('front',0.,11.),('oblique',36.,14.)]
HELD=('held_out',-57.,7.)
KEYS=tuple(p.name for p in PARAMETERS)


def build(parameters):
    # One t moves four feet symmetrically outward in a fixed X:Z ratio.
    return default_scene(splay_x=.152*parameters['t'],splay_z=.136*parameters['t'],
        foot_radius=parameters['foot_radius'],attachment_radius=parameters['attachment_radius'])


def observation(spec):
    name,azimuth,elevation=spec
    camera=orbit_camera(144,136,azimuth,elevation,distance=2.05,target=(0.,.385,0.),vfov_deg=32.)
    legs,seat=build(TRUTH)
    rgb,ids,_=render(camera,legs,seat)
    return Observation(name,camera,rgb,ids)


def slim(selection):
    result={key:selection.get(key) for key in ('status','selected_t','selected_index','selected_raw_sum',
        'tied_indices','eligible_indices','penalized_diagnostic')}
    if selection['status']=='no_match':
        result['rejected']=[{'index':v['index'],'reasons':v['reasons']} for v in selection['candidates']]
    return result


def canonical(rows,names):
    return select_t(rows,fit_views=names,**GATES)


def nominal_errors(parameters):
    true,_=build(TRUTH);legs,_=build(parameters)
    differences=[np.linalg.norm(np.array(a.foot)-b.foot) for a,b in zip(legs,true)]
    return {'parameter_error':{k:parameters[k]-TRUTH[k] for k in KEYS},
        'foot_center_rms_world':float(np.sqrt(np.mean(np.square(differences)))),
        'foot_center_max_world':float(max(differences))}


def view_specs(observations):
    result={}
    for v in observations:
        legs,_=build(TRUTH);_,open_ids,_=render(v.camera,legs,None)
        occluded=(open_ids>0)&(v.ids==0)
        result[v.name]={'camera':asdict(v.camera),'truth_visible_per_leg':{
            str(i):int(np.sum(v.ids==i)) for i in range(1,5)},
            'seat_hides_leg_pixels':int(occluded.sum()),
            'seat_hides_by_id':{str(i):int(np.sum(occluded&(open_ids==i))) for i in range(1,5)}}
    return result


def matched_summary(selected,views,builder=build):
    score=evaluate_grammar(selected,builder,views)
    one=canonical([{'t':selected,'views':score['views']}],[v.name for v in views])
    return {'parameters':selected,'geometry_error':nominal_errors(selected),
            'penalized_total':score['total'],'canonical_validation':slim(one),'views':score['views']}


def overlay(views,best,path):
    # Display applies an sRGB transfer; scientific measurements use linear RGB.
    def to_pil(a):
        val=np.where(a<=.0031308,a*12.92,1.055*np.maximum(a,0)**(1/2.4)-.055)
        return Image.fromarray(np.uint8(np.clip(val,0,1)*255+.5))
    def font(n,bold=False):
        opts=[Path('/usr/share/fonts/truetype/dejavu')/('DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf'),
              Path('/usr/share/fonts/truetype/liberation2')/('LiberationSans-Bold.ttf' if bold else 'LiberationSans-Regular.ttf')]
        for f in opts:
            if f.exists():return ImageFont.truetype(str(f),n)
        return ImageFont.load_default()
    def disagreement(photo,target,guess):
        pixels=np.array(to_pil(photo).convert('RGB'))
        pixels=(pixels*.55+255*.45).astype(np.uint8)
        pixels[(target>0)&(target!=guess)]=[13,117,166]
        pixels[(guess>0)&(target!=guess)]=[197,75,17]
        pixels[(guess>0)&(target>0)&(target!=guess)]=[116,42,138]
        return Image.fromarray(pixels)
    width,height=1118,838
    canvas=Image.new('RGB',(width,height),'#f6f4ef');d=ImageDraw.Draw(canvas)
    d.text((25,13),'One leg grammar fitted to two camera views',font=font(29,True),fill='#1a3036')
    d.text((26,55),'Pixel differences: blue = missing leg  ·  orange = extra leg  ·  purple = incorrect leg identity',font=font(16),fill='#4f6065')
    columns=['Observation','Wrong starting geometry','Starting differences','Selected fit differences']
    for i,label in enumerate(columns):d.text((159+i*238,91),label,fill='#25383e',font=font(16,True))
    for j,v in enumerate(views):
        bad,nom,_=render(v.camera,*build(STARTS[0]))
        _,post,_=render(v.camera,*build(best))
        y0=132+j*228
        d.text((22,y0+8),{'front':'Front','oblique':'Oblique','held_out':'Held-out'}[v.name],font=font(18,True),fill='#143d42')
        d.text((22,y0+35),'Evaluation' if v.name=='held_out' else 'Fit view',font=font(14),fill='#425f62')
        ims=[to_pil(v.rgb),to_pil(bad),disagreement(v.rgb,v.ids,nom),disagreement(v.rgb,v.ids,post)]
        for k,image in enumerate(ims):
            img=image.resize((221,209),Image.Resampling.NEAREST)
            canvas.paste(img,(155+k*238,y0))
    canvas.save(path)


def run(output_dir=HERE/'_generated'):
    output_dir=Path(output_dir)
    output_dir.mkdir(parents=True,exist_ok=True)
    training=[observation(s) for s in TRAIN]
    names=[v.name for v in training]
    measured={}
    def scores(params):
        key=tuple(float(params[n]) for n in KEYS)
        if key not in measured:
            measured[key]=evaluate_grammar(params,build,training)
        return measured[key]
    def loss(params):return scores(params)['total']
    def row(params,t):return {'t':t,'views':scores(params)['views']}
    walk=bounded_walk(loss,PARAMETERS,STARTS,levels=(1.,.5,.25,.125))
    visited=[dict(zip(KEYS,k)) for k in measured]
    joint_rows=[row(params,params) for params in visited]
    joint=canonical(joint_rows,names)

    # Conditional finite sweep; the chosen radius parameters are fixed using
    # training evidence only. Enumerating this 1-D grid certifies its optimum.
    radii={n:walk['parameters'][n] for n in ('foot_radius','attachment_radius')}
    grid=[k/128 for k in range(129)]
    scalar=exhaustive_1d(loss,'t',grid,radii)
    sweep_rows=[row({**radii,'t':x},x) for x in grid]
    sweep=canonical(sweep_rows,names)
    failed=canonical([row(STARTS[0],STARTS[0])],names)
    all_visited=[dict(zip(KEYS,k)) for k in measured]
    combined=canonical([row(p,p) for p in all_visited],names)
    if combined['status']!='matched':
        raise RuntimeError('The fixed synthetic experiment has no feasible visited candidate.')
    best=combined['selected_t']

    # No camera in this block was used by any proposal, gate, or parameter selection above.
    held=[observation(HELD)]
    held_best=matched_summary(best,held)
    initial=matched_summary(STARTS[0],training)
    optimal=matched_summary(best,training)
    ideal=matched_summary(TRUTH,training)
    held_initial=matched_summary(STARTS[0],held)
    held_ideal=matched_summary(TRUTH,held)

    def blue_leg(params):
        legs,seat=build(params)
        return [replace(leg,albedo=(.12,.31,.70)) if leg.leg_id==2 else leg for leg in legs],seat
    recoloured=evaluate_grammar(TRUTH,blue_leg,training)
    compared=canonical([{'t':'recoloured_leg_2','views':recoloured['views']},
                          {'t':'observed_albedo','views':ideal['views']}],names)
    by_color={name:{'raw_rgb':v['overlap_rgb_sum'],'missing':v['missing_pixels'],'spill':v['spill_pixels'],
                    'wrong_id':v['identity_swaps'],'raw_rgb_leg_2':v['per_id']['2']['overlap_rgb_sum']}
              for name,v in recoloured['views'].items()}

    # Report a diagnostic flat case to distinguish an actual optimum tie from a
    # small numerical tolerance. Two t can be invisible when all score pixels
    # are excluded; the canonical selector then rejects both.
    blank=[replace(v,valid=np.zeros(v.ids.shape,dtype=bool)) for v in training]
    nil=[]
    for x in [0.,1.]:
        p={**radii,'t':x}
        nil.append({'t':x,'views':evaluate_grammar(p,build,blank)['views']})
    blank_select=canonical(nil,names)

    data={'settings': {'units':'Renderer world length units and linear RGB in [0,1]. (x,y,z), world +Y up.',
          'grammar':'t multiplies X and Z outward foot offsets of 0.152 and 0.136 world units respectively, shared across all four legs. Four tapered frusta share floor radius and attachment radius. Fixed joins, occluding seat, known albedo and lights.',
          'visibility':'Nearest surface wins. Seat and background use output owner 0; legs hidden behind the seat have no target pixels.',
          'search':'Coarse-to-fine multistart minimizes raw overlap RGB plus sqrt(3) per miss and spill to propose trials. Canonical selection applies coverage and IoU gates then ranks eligible visited candidates by raw overlap RGB sum; ties resolve in input order.',
          'grid_guarantee':'Every t=k/128, k=0..128, tested at the same two fitted radii. Guarantee applies only to this finite conditional grid.',
          'gate_scope':'Each fit view and each known-present leg uses these gates. A candidate over the limit on any originally absent leg fails. The third view is evaluated only after selection.',
          'gates':GATES,'per_view_weights':{name:1 for name in names},'parameters':[asdict(p) for p in PARAMETERS],
          'starts':STARTS,'levels':[1.,.5,.25,.125],'truth':TRUTH,'fit_azimuths':[0,36],'validation_azimuth':-57},
        'observations':view_specs(training+held),'joint_proposal_walk':walk,'visited_joint_canonical':slim(joint),
        'all_visited_canonical':{'distinct_candidates':len(all_visited),'selection':slim(combined)},
        'finite_t':{'fixed_radii':radii,'count':len(grid),'t_values':grid,'penalized_minimum':{
            'parameters':scalar['parameters'],'score':scalar['score'],'ties':scalar['ties']},
            'canonical':slim(sweep),'rows':[{'t':x,'feasible':i in sweep['eligible_indices'],
                'raw_overlap_rgb':sum(v['overlap_rgb_sum'] for v in sweep_rows[i]['views'].values()),
                'penalized_total':scalar['samples'][i]['score']} for i,x in enumerate(grid)]},
        'training':{'nominal':initial,'selected':optimal,'truth_oracle':ideal},
        'new_view':{'nominal':held_initial,'selected':held_best,'truth_oracle':held_ideal},
        'wrong_start_only':slim(failed),'albedo_control':{'same_geometry':True,'changed_leg_id':2,
            'changed_linear_albedo':[.12,.31,.70],'per_view':by_color,'canonical':slim(compared)},
        'all_excluded_control':{'penalized_scores':[sum(v['total'] for v in r['views'].values()) for r in nil],
            'canonical':slim(blank_select)},
        'limits':'Generated observations and predictions use the same renderer, true cameras, fixed lighting, visible physical IDs and grammar family. Truth parameters are off the search lattice. This measures controlled recovery and novel-view transfer; a tie-free finite grid does not imply uniqueness over continuous parameters, unobserved parts, unknown cameras or real photos.'}
    (output_dir/'demo_results.json').write_text(json.dumps(data,indent=2,allow_nan=False)+'\n')
    overlay(training+held,best,output_dir/'Leg_Grammar_Walk.png')
    return data


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out-dir',type=Path,default=HERE/'_generated')
    results=run(parser.parse_args().out_dir)
    print('Selected',results['training']['selected']['parameters'])
    print('Training penalty',results['training']['nominal']['penalized_total'],'to',results['training']['selected']['penalized_total'])
    print('Held-out penalty',results['new_view']['nominal']['penalized_total'],'to',results['new_view']['selected']['penalized_total'])
