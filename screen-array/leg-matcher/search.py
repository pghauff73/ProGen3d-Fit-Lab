"""Bounded direct search over a single shared grammar in calibrated views.

Coordinates and length units are the responsibility of the grammar builder.
The search may use the visible-pixel RGB, missing and spill sum to propose
trials. Canonical selection calls score.select_t on accepted visited states
using coverage/IoU gates and the raw overlap RGB sum.
"""
from dataclasses import dataclass
from decimal import Decimal
from math import isfinite, sqrt


@dataclass(frozen=True)
class Parameter:
    name: str
    lower: float
    upper: float
    step: float

    def __post_init__(self):
        if (not isinstance(self.name, str) or not self.name or
                not all(isfinite(x) for x in (self.lower,self.upper,self.step)) or
                self.lower>=self.upper or self.step<=0):
            raise ValueError('A parameter needs a name, increasing finite bounds, and a positive step.')


@dataclass(frozen=True)
class Observation:
    name: str
    camera: object
    rgb: object
    ids: object
    valid: object = None
    weight: float = 1.


def evaluate_grammar(parameters,builder,views,*,missing_cost=sqrt(3.),spill_cost=sqrt(3.),render_options=None):
    """Return total, per-view scores and the count of rendered training views.

    builder(params) returns (legs, seat) in the same world frame for every
    view. Positive weights default to 1; unweighted shots contribute their raw
    pixel sums, so an image with more labelled pixels has more influence.
    Input and rendered colour must share the same linear RGB/LDR convention.
    """
    if __package__:
        from .render import render
        from .score import score_view
    else:
        from render import render
        from score import score_view
    views=tuple(views)
    if not views or len({v.name for v in views})!=len(views):
        raise ValueError('Supply at least one observation, with unique names.')
    legs,seat=builder(dict(parameters))
    options={} if render_options is None else render_options
    total=0.; scores={}
    for view in views:
        if not isfinite(view.weight) or view.weight<=0:
            raise ValueError('Each observation weight must be finite and positive.')
        rgb,ids,_=render(view.camera,legs,seat,**options)
        result=score_view(view.rgb,rgb,view.ids,ids,view.valid,missing_cost=missing_cost,spill_cost=spill_cost)
        scores[view.name]=result
        total+=view.weight*result['total']
    return {'total':float(total),'views':scores,'rendered_views':len(views)}


def _value(objective,point):
    cost=float(objective(dict(point)))
    if not isfinite(cost):
        raise ValueError('The objective returned a nonfinite cost.')
    return cost


def _validate_atol(atol):
    if not isfinite(atol) or atol<0:
        raise ValueError('The absolute tie tolerance must be finite and nonnegative.')


def exhaustive_1d(objective,name,values,fixed=None,atol=1e-10):
    """Return all winners on the entire supplied finite grid, conditional on fixed.

    The grid need not be uniformly spaced. Duplicate parameter values are
    evaluated once. The reported score is the exact lowest observed float.
    """
    _validate_atol(atol)
    values=sorted(set(map(float,values)))
    if not values or not all(map(isfinite,values)):
        raise ValueError('The exhaustive grid needs at least one finite value and no nonfinite values.')
    fixed=dict(fixed or {})
    samples=[]
    for x in values:
        point={**fixed,name:x}
        samples.append({'value':x,'score':_value(objective,point)})
    best=min(row['score'] for row in samples)
    exact=next(row for row in samples if row['score']==best)
    ties=[{**fixed,name:row['value']} for row in samples if row['score']<=best+atol]
    return {'parameters':{**fixed,name:exact['value']},'score':best,'evaluations':len(samples),
            'ties':ties,'samples':samples}


def bounded_walk(objective,parameters,starts,levels=(1.,.5,.25,.125),max_passes=64,atol=1e-10):
    """Search plus/minus every coordinate from each start, coarse to fine.

    Every evaluated vector and score is returned under visited, in evaluation order.
    Each pass evaluates all bounded axial neighbours of the incumbent. Move to
    the lowest one only for a cost decrease larger than atol; the incumbent wins
    a tie. The same vector is evaluated once across all starts and scales. The
    result lists minimum-cost points among *sampled* points, not all possible
    vectors. A pass cap is exposed on each stage if reached before stationarity.
    """
    _validate_atol(atol)
    pars=tuple(parameters);starts=list(starts);levels=tuple(map(float,levels))
    names=tuple(p.name for p in pars)
    if not names or len(set(names))!=len(names) or not starts:
        raise ValueError('Supply distinct parameters and one or more starts.')
    if not levels or any(not isfinite(x) or x<=0 for x in levels) or any(b>=a for a,b in zip(levels,levels[1:])):
        raise ValueError('Scale multipliers must be finite, positive and strictly decreasing.')
    if not isinstance(max_passes,int) or max_passes<1:raise ValueError('max_passes must be a positive integer.')

    # Add decimal lattice increments before conversion to binary floats.
    # This avoids cumulative drift without rounding away closely spaced
    # but representable parameter values near the initial point.
    increments=[[Decimal(str(p.step))*Decimal(str(v)) for p in pars] for v in levels]
    def initial(s):
        if set(s)!=set(names):
            raise ValueError('Every start must supply exactly the named grammar parameters.')
        v=tuple(float(s[k]) for k in names)
        if any(not isfinite(x) or not p.lower<=x<=p.upper for p,x in zip(pars,v)):
            raise ValueError('Every starting coordinate must lie within its bounds.')
        return v
    starts=[initial(s) for s in starts]
    cache={}
    def score(v):
        if v not in cache:cache[v]=_value(objective,dict(zip(names,v)))
        return cache[v]

    runs=[]
    for start in starts:
        point=start
        first=score(point)
        stages=[]
        for level,steps in zip(levels,increments):
            moves=0; stationarity=False
            for _ in range(max_passes):
                current=score(point)
                neighbours=set()
                for j,p in enumerate(pars):
                    for sign in (-1,1):
                        proposed=min(p.upper,max(p.lower,float(Decimal(str(point[j]))+sign*steps[j])))
                        if proposed!=point[j]:neighbours.add(point[:j]+(proposed,)+point[j+1:])
                if not neighbours:
                    stationarity=True;break
                choice=min(sorted(neighbours),key=lambda v:(score(v),v))
                if score(choice)>=current-atol:
                    stationarity=True;break
                point=choice;moves+=1
            stages.append({'scale':level,'moves':moves,'stationary':stationarity,'score':score(point)})
        runs.append({'start':dict(zip(names,start)),'start_score':first,'parameters':dict(zip(names,point)),
                     'score':score(point),'stages':stages})
    best=min(cache.values())
    exact=min(v for v,c in cache.items() if c==best)
    ties=[dict(zip(names,v)) for v,c in sorted(cache.items()) if c<=best+atol]
    return {'parameters':dict(zip(names,exact)),'score':best,'evaluations':len(cache),'ties':ties,'runs':runs,
            'visited':[{'parameters':dict(zip(names,v)),'score':c} for v,c in cache.items()]}
