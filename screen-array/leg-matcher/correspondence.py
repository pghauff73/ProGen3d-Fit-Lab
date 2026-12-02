"""Rank 2-D assignments of unlabelled observations to projected semantic chair tips.

A projection and an observation must use the same original-image pixel frame and
the same tip definition, e.g. the distal leg-axis endpoint in both. At most 4
semantic legs and 8 unlabelled observations are enumerated exactly. At the
maximum there are 3,393 ungated partial matchings. No image-colour term is used.

CLI: python correspondence.py points.json --error-px 18
Input fields: projected, observed and optionally visibility. See the function.
"""
import argparse
from collections.abc import Mapping
from itertools import islice
import json
from math import hypot, isfinite
from pathlib import Path

MAX_OBSERVATIONS = 8
MAX_LEGS = 4


def _number(value, name, lower=0., upper=float('inf')):
    if isinstance(value, bool):
        raise ValueError(f'{name} must be a finite number')
    try:
        n = float(value)
    except (TypeError, ValueError):
        raise ValueError(f'{name} must be a finite number') from None
    if not isfinite(n) or not lower <= n <= upper:
        raise ValueError(f'{name} must be finite and between {lower} and {upper}')
    return n


def _xy(value):
    try:
        if isinstance(value, (str, bytes)) or len(value) != 2:
            raise ValueError
        x, y = value
        xy = float(x), float(y)
        if not all(isfinite(v) for v in xy):
            raise ValueError
        return xy
    except (TypeError, ValueError):
        raise ValueError('Tip xy must contain two finite original-image coordinates') from None


def _status(value):
    if value is None:
        return 'unknown'
    if isinstance(value, bool):
        return 'visible' if value else 'occluded'
    if value in ('visible', 'unknown', 'occluded'):
        return value
    raise ValueError('Visibility must be visible, unknown, occluded, True, or False')


def shortlist_tip_assignments(projected, observed, *, error_px, visibility=None,
                              tie_margin=.1, top_k=5, missing_cost=.85, spurious_cost=.65):
    """Enumerate all one-to-one pairings that pass the Euclidean pixel gate.

    projected is a mapping {semantic_id: [x,y]} or {id: {xy, visibility}}.
    visibility is an optional override {id: visible|occluded|unknown}.
    An occluded projection may use xy=None. An absent semantic ID is unproposed.
    observed is a sequence of xy pairs or {xy, confidence: [0,1], visibility}.
    Explicitly occluded or zero-confidence observations are ignored; indices in
    match records always refer to the original argument order.

    At distance d <= error_px, pair cost is (d/error_px)^2 + (1-q) + .5*(1-v)
    where q is observed confidence and v = 1 visible, .5 unknown. Occluded IDs
    are excluded. A missing projected tip costs missing_cost*v, and a spurious
    observation costs spurious_cost*q. These are unitless ranking preferences.
    All hypotheses within tie_margin of the minimum survive, even beyond top_k.
    """
    gate = _number(error_px, 'error_px')
    if gate <= 0:
        raise ValueError('error_px must be positive')
    margin = _number(tie_margin,'tie_margin')
    missing_cost = _number(missing_cost,'missing_cost')
    spurious_cost = _number(spurious_cost,'spurious_cost')
    if type(top_k) is not int or not 1 <= top_k <= 3393:
        raise ValueError('top_k must be an integer from 1 to 3393')
    if not isinstance(projected,Mapping) or len(projected)>MAX_LEGS:
        raise ValueError('Supply a mapping with at most four projected semantic IDs')
    override={} if visibility is None else visibility
    if not isinstance(override, Mapping) or any(k not in projected for k in override):
        raise ValueError('Each visibility override needs a matching projected semantic ID')
    legs=[]; occluded=[]
    for sid,p in projected.items():
        if type(sid) not in (str,int):
            raise ValueError('Semantic IDs must be strings or integers')
        attrs=p if isinstance(p,Mapping) else {'xy':p}
        status=_status(override.get(sid,attrs.get('visibility',attrs.get('visible'))))
        if status=='occluded':
            occluded.append(sid)
        else:
            legs.append((sid,_xy(attrs.get('xy')),1. if status=='visible' else .5))
    if isinstance(observed,(str,bytes,Mapping)):
        raise ValueError('Supply an ordered sequence of observed tips')
    observations=list(islice(iter(observed),MAX_OBSERVATIONS+1))
    if len(observations)>MAX_OBSERVATIONS:
        raise ValueError('At most 8 observed tips are allowed; preselect relevant tips explicitly')
    active=[];ignored=[]
    for i,o in enumerate(observations):
        attr=o if isinstance(o,Mapping) else {'xy':o}
        conf=_number(attr.get('confidence',1.),'confidence',0.,1.)
        status=_status(attr.get('visibility',attr.get('visible')))
        if conf==0. or status=='occluded':
            ignored.append(i)
        else:
            active.append((i,_xy(attr.get('xy')),conf))

    options=[]
    for sid,(x,y),weight in legs:
        candidates=[]
        for idx,(u,v),q in active:
            distance=hypot(x-u,y-v)
            if distance<=gate:
                candidates.append((idx,distance,(distance/gate)**2+(1-q)+.5*(1-weight)))
        options.append(candidates)
    hypotheses=[]
    def expand(depth,used,pairs,missing,cost):
        if depth==len(legs):
            extra=[(idx,q) for idx,_,q in active if idx not in used]
            hypotheses.append({'score':cost+spurious_cost*sum(q for _,q in extra),
                'pairs':list(pairs),'missing_ids':list(missing),'spurious_indices':[i for i,_ in extra]})
            return
        sid,_,weight=legs[depth]
        expand(depth+1,used,pairs,missing+[sid],cost+missing_cost*weight)
        for idx,d,penalty in options[depth]:
            if idx not in used:
                pair={'semantic_id':sid,'observation_index':idx,'residual_px':d}
                expand(depth+1,used|{idx},pairs+[pair],missing,cost+penalty)
    expand(0,set(),[],[],0.)
    hypotheses.sort(key=lambda h:h['score'])
    best=hypotheses[0]['score']
    near=sum(h['score']<=best+margin+1e-12 for h in hypotheses)
    keep=hypotheses[:max(near,top_k)]
    for i,hyp in enumerate(keep):
        hyp['near_best']=i<near
    supported=any(h['pairs'] for h in keep[:near])
    status='no_supported_match' if not supported else 'ambiguous' if near>1 else 'unique_geometric_shortlist_leader'
    return {'status':status,'best_score':best,'gate_px':gate,'tie_margin':margin,
            'hypotheses_evaluated':len(hypotheses),'near_best_count':near,'hypotheses':keep,
            'occluded_ids':occluded,'ignored_observation_indices':ignored}


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input',type=Path)
    parser.add_argument('--error-px',type=float,required=True)
    parser.add_argument('--tie-margin',type=float,default=.1)
    parser.add_argument('--top-k',type=int,default=5)
    args=parser.parse_args()
    payload=json.loads(args.input.read_text())
    result=shortlist_tip_assignments(payload['projected'],payload['observed'],visibility=payload.get('visibility'),
             error_px=args.error_px,tie_margin=args.tie_margin,top_k=args.top_k)
    print(json.dumps(result,indent=2,allow_nan=False))
