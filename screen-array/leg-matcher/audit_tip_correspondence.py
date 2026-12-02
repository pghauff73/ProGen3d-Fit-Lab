"""Strip manual IDs, rank the shuffled 2D tips, then check them against the archive."""
import json
from math import cos, radians, sin, tan
from pathlib import Path
import random

if __package__:
    from .correspondence import shortlist_tip_assignments
else:
    from correspondence import shortlist_tip_assignments

HERE=Path(__file__).resolve().parent
GATE=30.
SEED=20261203


def project(world,cam,size,fov):
    az,el=cam['azimuth_rad'],cam['elevation_rad']
    ca,sa,ce,se=cos(az),sin(az),cos(el),sin(el)
    back=(sa*ce,se,ca*ce);right=(ca,0.,-sa);down=(sa*se,-ce,ca*se)
    eye=[v+cam['distance_relative']*b for v,b in zip(cam['target_xyz_relative'],back)]
    diff=[v-e for v,e in zip(world,eye)]
    dot=lambda v:sum(a*b for a,b in zip(diff,v))
    depth=-dot(back)
    if depth<=0:raise ValueError('Archived tip behind historical camera')
    w,h=size;f=h/(2*tan(radians(fov)/2))
    return [w/2+f*dot(right)/depth,h/2+f*dot(down)/depth]


def run():
    archive=json.loads((HERE/'chair_tip_observations.json').read_text())
    fov=archive['capture_calibration']['historical_model_vertical_fov_deg']
    geom=archive['geometry_prior']
    results=[]
    for num,view in enumerate(archive['views']):
        cam=view['camera_initialization']
        if cam is None:
            results.append(dict(view=view['name'],status='no_archived_camera_pose',count=0));continue
        by_id={i:project(xyz,cam,view['image_width_height'],fov)
               for i,xyz in zip(geom['ordered_leg_ids'],geom['old_foot_xyz_relative'])}
        shuffled=list(view['observations']);random.Random(SEED+num).shuffle(shuffled)
        observed=[row['xy'] for row in shuffled]
        result=shortlist_tip_assignments(by_id,observed,error_px=GATE)
        winner=result['hypotheses'][0]
        expected=[row['physical_id'] for row in shuffled]
        results.append(dict(view=view['name'],status=result['status'],count=len(shuffled),
           source_ids_after_shuffle=expected,projections_xy=by_id,unlabelled_xy=observed,
           near_best_count=result['near_best_count'],winner=winner,
           matched_correctly=sum(expected[p['observation_index']]==p['semantic_id'] for p in winner['pairs'])))
    out=dict(assumptions='In-sample correspondence replay using historical model foot centres and its fitted cameras at assumed vertical FOV 27°, all expressed in the original full photographs. Side-view unobserved projections use unknown visibility. All manual IDs dropped before ranking, then used only to score this replay. Historical poses were fitted using labelled legs. Success measures consistency, not independent detection, 3D accuracy or camera calibration.',
             error_gate_px=GATE,shuffle_seed=SEED,views=results)
    (HERE/'tip_correspondence_audit.json').write_text(json.dumps(out,ensure_ascii=False,allow_nan=False,indent=2)+'\n')
    return out


if __name__=='__main__':
    for row in run()['views']:
        print(row['view'],row['status'],row.get('matched_correctly'),row['count'])
