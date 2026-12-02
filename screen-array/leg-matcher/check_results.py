"""Check archived photo, camera, scoring and geometry results; optionally verify fresh full replays."""
import argparse
import hashlib
import json
import math
from pathlib import Path

HERE=Path(__file__).resolve().parent


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def close(a,b):
    return math.isclose(a,b,rel_tol=3e-7,abs_tol=1e-7)


def require(condition,description):
    if not condition:raise ValueError(description)


def check_photo(photo,archive):
    summary=photo['original_resolution']
    require(summary['evaluations']==225 and summary['eligible_count']==16 and summary['selected_t']==102,'Original-resolution decision changed')
    require(summary['matched_pixels']==64395 and close(summary['raw_overlap_rgb_sum'],9921.158311382742),'Original-resolution evidence changed')
    require(photo['quarter_eligible_count']==17,'Quarter-resolution count changed')
    full=photo['higher_resolution']['1']
    require(full['tied_raw_min_count']==1,'Original-size minimum must be unique')
    win=full['selected']
    require(win['parameters']=={'splay_x':.16,'splay_z':.11,'foot_radius':.0325,'mount_radius':.035},'Selected geometry changed')
    rows=full.get('grid_scores')
    if rows is None:
        rows=[dict(t=i,eligible=v['eligible'],raw_sum=v['overlap_rgb_sum'],penalized_sum=v['penalized_sum']) for i,v in enumerate(full['candidates'])]
    require(len(rows)==225 and [r['t'] for r in rows]==list(range(225)),'All original-size candidates are required')
    passing=[v for v in rows if v['eligible']]
    require(len(passing)==16 and min(passing,key=lambda v:v['raw_sum'])['t']==102,'Raw eligible minimum changed')
    require(min(rows,key=lambda v:v['penalized_sum'])['t']==103,'Penalty minimum changed')
    for a,b in zip(rows,archive):
        require(a['eligible']==b['eligible'] and close(a['raw_sum'],b['raw_sum']) and close(a['penalized_sum'],b['penalized_sum']),f"Grid replay disagrees at t={a['t']}")


def check_demo(d):
    s=d['all_visited_canonical'];m=s['selection'];target=d['training']['selected']['parameters']
    require(s['distinct_candidates']==228 and len(m['eligible_indices'])==29,'Visited or eligible synthetic count changed')
    require(m['status']=='matched' and m['selected_t']==target and len(m['tied_indices'])==1,'Synthetic selection changed')
    require(target=={'t':.609375,'foot_radius':.04,'attachment_radius':.051},'Synthetic fitted parameters changed')
    require(close(d['new_view']['selected']['views']['held_out']['iou'],0.9844451091833682),'Held-out labelled IoU changed')
    require(d['new_view']['selected']['canonical_validation']['status']=='matched','Held-out gates failed')
    require(d['all_excluded_control']['canonical']['status']=='no_match' and d['wrong_start_only']['status']=='no_match','Empty/invalid inputs acquired a spurious match')


def run(replay):
    photo=read(HERE/'photofit_results.json')
    original=photo['higher_resolution']['1']['grid_scores']
    check_photo(photo,original);check_demo(read(HERE/'demo_results.json'))
    observations=read(HERE/'chair_tip_observations.json')
    cams=read(HERE/'photofit_inputs.json')['views']
    for view in observations['views']:
        raw=(HERE/'inputs'/view['source_photo']).read_bytes()
        digest=hashlib.sha256(raw).hexdigest()
        require(digest==view['sha256'],f"Changed photo {view['key']}")
        if view['key'] in cams:
            c=cams[view['key']];p=view['camera_initialization']
            require(c['orbit_az_el_distance_target_xyz']==[p['azimuth_rad'],p['elevation_rad'],p['distance_relative'],*p['target_xyz_relative']],'Archived orbit changed')
            require(c['vfov_deg']==observations['capture_calibration']['historical_model_vertical_fov_deg'] and photo['source_hashes'][view['key']]==digest,'FOV or fit-photo digest changed')
    if replay:
        check_photo(read(replay/'photofit_results.json'),original);check_demo(read(replay/'demo_results.json'))
    print('Verified four images, archived camera assumptions, all 225 photographic scores and synthetic controls.')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--replay',type=Path,help='Directory containing independently regenerated photofit_results.json and demo_results.json')
    run(parser.parse_args().replay)
