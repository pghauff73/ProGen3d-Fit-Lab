"""Score visible, named chair legs against fixed photographic evidence.

The default uses four leg IDs. Request surface_count=8 to score a complete named chair.
Both RGB arrays use linear [0,1] values. Each ID raster holds only the nearest
visible surface. IDs 1 through 4 are corresponding physical legs. ID 0 is a
known nonleg or background. Optional IDs >=5 distinguish other labelled
nonleg surfaces; their individual identities are irrelevant to leg scoring.
A false valid-mask entry removes that pixel from every count and term.

A wrong leg identity incurs a miss and a spill. Colour is compared only on
valid pixels with the same leg ID. An object's hidden pixels never appear in
its visible ownership image. A background photo pixel is still valid negative
evidence and charges a spill if a rendered leg occupies it.

For several views, sum their independent scores with the same frozen masks
and chosen weights. Aggregate raw counts before computing pooled coverage or
IoU. A view with no target legs still supplies valid negative evidence for
spills. A view with neither target nor rendered legs has score 0 and null
coverage/IoU; it cannot establish a successful leg fit.
"""
import hashlib
import json
import math
from collections.abc import Mapping
import numpy as np


def _cost(value,name):
    if isinstance(value,(bool,np.bool_)) or not np.isscalar(value):
        raise ValueError(f'{name} must be a finite nonnegative scalar')
    try:
        number=float(value)
    except (TypeError,ValueError,OverflowError) as exc:
        raise ValueError(f'{name} must be a finite nonnegative scalar') from exc
    if not math.isfinite(number) or number<0:
        raise ValueError(f'{name} must be a finite nonnegative scalar')
    return number


def _colour_array(value,shape,name,valid):
    array=np.asarray(value)
    if array.shape!=(*shape,3) or not np.issubdtype(array.dtype,np.floating):
        raise ValueError(f'{name} must be a floating H×W×3 linear RGB array')
    pixels=array.reshape(-1,3)
    selected=pixels if valid is None else pixels[valid]
    # NaN and either infinity fail the same closed-interval test.
    if selected.size and not (selected.min()>=0 and selected.max()<=1):
        raise ValueError(f'{name} must be finite and within [0,1] at valid pixels')
    return pixels


def _counts(target,visible,matched,rgb,missing_cost,spill_cost):
    target,visible,matched=int(target),int(visible),int(matched)
    missing,spill=target-matched,visible-matched
    union=matched+missing+spill
    missed_value=missing*missing_cost
    spilled_value=spill*spill_cost
    return {'target_pixels':target,'visible_pixels':visible,'matched_pixels':matched,
            'missing_pixels':missing,'spill_pixels':spill,'union_pixels':union,
            'overlap_rgb_sum':float(rgb),'missing_cost_sum':missed_value,
            'spill_cost_sum':spilled_value,'total':math.fsum((float(rgb),missed_value,spilled_value)),
            'coverage':matched/target if target else None,'iou':matched/union if union else None,
            'target_empty':target==0,'union_empty':union==0}


def score_view(photo,render,target_id,owner_id,valid=None,*,missing_cost=math.sqrt(3.0),
               spill_cost=math.sqrt(3.0), surface_count=4):
    """Return JSON-compatible score components, counts, ratios, and per-leg data.

    total = sum(||photo-render||₂ on same-leg overlap) + weighted misses + weighted spills.
    No score term is divided by the rendered or intersected area.
    Set surface_count=8 for the full named-chair export. Aggregate
    IoU is label-sensitive micro-IoU: a swap contributes to both missing and
    spill counts. spatial_iou separately reports the four-leg silhouette IoU.
    """
    if type(surface_count) is not int or surface_count not in (4,8):
        raise ValueError('Expected four physical legs or eight chair surfaces')
    other=surface_count+1
    bins=other+1
    missing_cost=_cost(missing_cost,'missing_cost')
    spill_cost=_cost(spill_cost,'spill_cost')
    t=np.asarray(target_id);o=np.asarray(owner_id)
    if t.ndim!=2 or o.shape!=t.shape:
        raise ValueError('target_id and owner_id must be same-sized H×W rasters')
    if not np.issubdtype(t.dtype,np.integer) or not np.issubdtype(o.dtype,np.integer):
        raise ValueError('target_id and owner_id must contain integer surface IDs')
    shape=t.shape
    keep=None
    if valid is not None:
        v=np.asarray(valid)
        if v.shape!=shape or v.dtype!=np.bool_:
            raise ValueError('valid must be a same-sized H×W boolean raster')
        if not v.all():
            keep=v.reshape(-1)
    left=_colour_array(photo,shape,'photo',keep)
    right=_colour_array(render,shape,'render',keep)
    t=t.reshape(-1);o=o.reshape(-1)
    if keep is not None:
        t=t[keep];o=o[keep]
    if t.size and (t.min()<0 or o.min()<0):
        raise ValueError('Negative unknown IDs must be excluded through valid')
    # Compact cross-tabulation. ID zero and optional named non-targets (last group)
    # remain separate so spill/missing diagnostics can distinguish them.
    t=np.minimum(t,other).astype(np.uint8,copy=False)
    o=np.minimum(o,other).astype(np.uint8,copy=False)
    counts=np.bincount(bins*t+o,minlength=bins*bins).reshape(bins,bins)
    # The digest lets the selector verify fixed per-pixel target support and
    # target RGB between candidate renders, even when pixel counts coincide.
    ident=hashlib.blake2b(digest_size=16)
    ident.update(np.asarray(shape,dtype='<i8').tobytes())
    if keep is None:
        ident.update(b'all')
    else:
        ident.update(b'mask')
        ident.update(np.packbits(keep).tobytes())
    ident.update(t.tobytes())
    target_sites=np.flatnonzero((t>=1)&(t<=surface_count))
    if keep is not None:target_sites=np.flatnonzero(keep)[target_sites]
    ident.update(np.ascontiguousarray(left[target_sites],dtype='<f8').tobytes())
    overlap=(t==o)&(t>=1)&(t<=surface_count)
    indices=np.flatnonzero(overlap)
    source_indices=indices if keep is None else np.flatnonzero(keep)[indices]
    if indices.size:
        difference=np.subtract(left[source_indices],right[source_indices],dtype=np.float64)
        norm=np.sqrt(np.einsum('ij,ij->i',difference,difference))
        colour_sums=np.bincount(t[indices],weights=norm,minlength=other)
    else:
        colour_sums=np.zeros(other)
    target_n=counts.sum(axis=1);visible_n=counts.sum(axis=0);diagonal=counts.diagonal()
    per_id={}
    for leg in range(1,other):
        part=_counts(target_n[leg],visible_n[leg],diagonal[leg],colour_sums[leg],missing_cost,spill_cost)
        part.update(missing_to_id0=int(counts[leg,0]),missing_to_named_nonleg=int(counts[leg,other]),
                    missing_to_different_leg=int(counts[leg,1:other].sum()-diagonal[leg]),
                    spill_on_id0=int(counts[0,leg]),spill_on_named_nonleg=int(counts[other,leg]),
                    spill_on_different_leg=int(counts[1:other,leg].sum()-diagonal[leg]))
        per_id[str(leg)]=part
    target_total=int(target_n[1:other].sum());visible_total=int(visible_n[1:other].sum())
    matched=int(diagonal[1:other].sum());silhouette_inter=int(counts[1:other,1:other].sum())
    silhouette_union=target_total+visible_total-silhouette_inter
    result=_counts(target_total,visible_total,matched,math.fsum(colour_sums[1:other]),missing_cost,spill_cost)
    result.update(valid_pixels=int(t.size),excluded_pixels=int(np.prod(shape))-int(t.size),
                  identity_swaps=silhouette_inter-matched,spatial_intersection_pixels=silhouette_inter,
                  spatial_union_pixels=silhouette_union,spatial_iou=silhouette_inter/silhouette_union if silhouette_union else None,
                  missing_cost=missing_cost,spill_cost=spill_cost,per_id=per_id,
                  target_fingerprint=ident.hexdigest())
    return result


def _integer(value,description):
    if isinstance(value,(bool,np.bool_)) or not isinstance(value,(int,np.integer)) or value<0:
        raise ValueError(f'{description} must be a nonnegative integer')
    return int(value)


def _fraction(value,description):
    value=_cost(value,description)
    if value>1:raise ValueError(f'{description} must be in [0,1]')
    return value


def _at_view(policy,name,label):
    if isinstance(policy,Mapping):
        if name not in policy:raise ValueError(f'Missing {label} for view {name}')
        return policy[name]
    return policy


def _at_leg(policy,name,leg,label,parse):
    p=_at_view(policy,name,label)
    if isinstance(p,Mapping):
        if str(leg) in p:p=p[str(leg)]
        elif leg in p:p=p[leg]
        else:raise ValueError(f'Missing {label} for physical leg {leg} in {name}')
    return parse(p,label)


def _audited_view(s,name,surface_count):
    """Validate score fields and collect the candidate-independent view identity."""
    if not isinstance(s,Mapping) or not isinstance(s.get('per_id'),Mapping):
        raise ValueError(f'Invalid score_view record for {name}')
    try:
        source=_integer(s['valid_pixels'],'valid_pixels')
        parts=[]
        for leg in range(1,surface_count+1):
            row=s['per_id'][str(leg)]
            target,visible,matched=(_integer(row[k],k) for k in ('target_pixels','visible_pixels','matched_pixels'))
            if max(target,visible)>source or matched>min(target,visible):
                raise ValueError(f'Inconsistent leg counts for {name}, leg {leg}')
            if row['missing_pixels']!=target-matched or row['spill_pixels']!=visible-matched:
                raise ValueError(f'Inconsistent misses/spills for {name}, leg {leg}')
            raw=_cost(row['overlap_rgb_sum'],'raw colour sum')
            if raw>math.sqrt(3)*matched+1e-7*max(1,matched):
                raise ValueError(f'RGB error exceeds the range or exists without support for {name}')
            parts.append((target,visible,matched,raw))
        if set(s['per_id'])!={str(i) for i in range(1,surface_count+1)}:
            raise ValueError(f'Expected surface IDs 1 through {surface_count} in {name}')
        target=sum(p[0] for p in parts);visible=sum(p[1] for p in parts);matched=sum(p[2] for p in parts)
        if target>source or visible>source:raise ValueError(f'Overlapping physical ownership in {name}')
        for key,n in [('target_pixels',target),('visible_pixels',visible),('matched_pixels',matched),
                      ('missing_pixels',target-matched),('spill_pixels',visible-matched)]:
            if _integer(s[key],key)!=n:raise ValueError(f'Inconsistent aggregate {key} for {name}')
        raw=_cost(s['overlap_rgb_sum'],'overlap_rgb_sum');penalized=_cost(s['total'],'total')
        mc=_cost(s['missing_cost'],'missing_cost');sc=_cost(s['spill_cost'],'spill_cost')
        if not math.isclose(math.fsum(p[3] for p in parts),raw,rel_tol=1e-9,abs_tol=1e-9):
            raise ValueError(f'Inconsistent aggregate RGB sum for {name}')
        if not math.isclose(raw+mc*(target-matched)+sc*(visible-matched),penalized,rel_tol=1e-9,abs_tol=1e-9):
            raise ValueError(f'Inconsistent penalized total for {name}')
        comparable=(source,tuple(p[0] for p in parts),mc,sc,s.get('target_fingerprint'))
        return parts,raw,penalized,comparable
    except (KeyError,TypeError) as exc:
        raise ValueError(f'Incomplete score_view record for {name}') from exc


def select_t(candidates,*,min_coverage,min_iou,max_absent_spill,view_weights=None,fit_views=None,
             min_leg_coverage=None,min_leg_iou=None,surface_count=4):
    """Select the minimum raw-overlap RGB sum *after* all fixed eligibility gates.

    Each candidate is {'t': JSON-compatible parameter, 'views': {name: score_view(...)}}.
    min_coverage and min_iou are required numeric cutoffs or mappings by fit view.
    Optional min_leg_coverage/min_leg_iou inherit the corresponding supplied view
    cutoff. Per-leg policies permit view -> value or view -> {leg ID: value}.
    max_absent_spill is a required integer pixel allowance per target-absent leg,
    or a corresponding map. Zero enforces known absence exactly. A target-positive
    leg with zero matched pixels always fails, including at zero numeric cutoffs.

    A view without any target legs supplies only absence constraints and never
    counts as colour evidence. At least one matched RGB pixel is required across
    fit views. Pass fit_views explicitly when records also contain evaluation
    views. Only listed views enter gates, rankings and diagnostics. Target photo
    data, labels, exclusions and penalty weights must be fixed across t within
    each view. Older records without fingerprints can be verified only by counts.

    By default the ranking key is the unweighted sum of raw RGB distances.
    Optional positive fixed view_weights rank weighted raw sums; output always
    reports both. Exact ties use first candidate order and list every tied index.
    The separately reported penalized diagnostic is never considered a match.
    """
    if type(surface_count) is not int or surface_count not in (4,8):
        raise ValueError('Expected four physical legs or eight chair surfaces')
    items=list(candidates)
    for c in items:
        if not isinstance(c,Mapping) or 't' not in c or c['t'] is None or not isinstance(c.get('views'),Mapping):
            raise ValueError('Each candidate needs a parameter t and a views mapping')
    for label,policy,parse in [('min_coverage',min_coverage,_fraction),('min_iou',min_iou,_fraction),
                               ('max_absent_spill',max_absent_spill,_integer)]:
        if not isinstance(policy,Mapping):parse(policy,label)
    if fit_views is None:
        views=list(items[0].get('views',{})) if items else []
    else:
        if isinstance(fit_views,str):raise ValueError('fit_views must be a collection of view names')
        views=list(fit_views)
    if len(set(views))!=len(views) or any(not isinstance(v,str) or not v for v in views):
        raise ValueError('fit_views must contain distinct nonempty view names')
    if view_weights is not None and not isinstance(view_weights,Mapping):
        raise ValueError('view_weights must map fit view names to positive weights')
    weights={};gates={}
    for name in views:
        weights[name]=1. if view_weights is None else _cost(_at_view(view_weights,name,'weight'),'view weight')
        if weights[name]<=0:raise ValueError('All fit views must have positive weights')
        gates[name]=(_fraction(_at_view(min_coverage,name,'minimum coverage'),'minimum coverage'),
                     _fraction(_at_view(min_iou,name,'minimum IoU'),'minimum IoU'))
        for label,policy,parse in [('max_absent_spill',max_absent_spill,_integer),
                                    ('min_leg_coverage',min_leg_coverage,_fraction),
                                    ('min_leg_iou',min_leg_iou,_fraction)]:
            if policy is None and label!='max_absent_spill':continue
            entry=_at_view(policy,name,label)
            if isinstance(entry,Mapping):
                for leg,value in entry.items():
                    if str(leg) not in {str(i) for i in range(1,surface_count+1)}:raise ValueError(f'Unrecognized physical leg {leg}')
                    parse(value,label)
            else:parse(entry,label)
    rows=[];reference={}
    for index,candidate in enumerate(items):
        if fit_views is None and set(candidate['views'])!=set(views):
            raise ValueError('Candidates have differing view sets; supply a fixed fit_views set')
        try:
            t=json.loads(json.dumps(candidate['t'],allow_nan=False))
        except (TypeError,ValueError) as exc:
            raise ValueError('Candidate t must be finite and JSON-compatible') from exc
        reasons=[];records={};n_match=0;raw=[];weighted_raw=[];penalized=[];weighted_penalty=[]
        for name in views:
            if name not in candidate['views']:raise ValueError(f'Missing required fit view {name}')
            parts,colour,ptotal,source=_audited_view(candidate['views'][name],name,surface_count)
            if index==0:reference[name]=source
            elif reference[name]!=source:raise ValueError(f'Target support or comparison settings changed across t for {name}')
            target=sum(p[0] for p in parts);visible=sum(p[1] for p in parts);matched=sum(p[2] for p in parts)
            n_match+=matched;raw.append(colour);weighted_raw.append(weights[name]*colour)
            penalized.append(ptotal);weighted_penalty.append(weights[name]*ptotal)
            coverage=matched/target if target else None
            union=target+visible-matched;iou=matched/union if union else None
            minimum_coverage,minimum_iou=gates[name]
            if target:
                if not matched:reasons.append({'view':name,'reason':'no_rgb_overlap'})
                if coverage<minimum_coverage:reasons.append({'view':name,'reason':'view_coverage'})
                if iou<minimum_iou:reasons.append({'view':name,'reason':'view_iou'})
            legs={}
            for leg,(a,b,m,subtotal) in enumerate(parts,1):
                if a:
                    lc=minimum_coverage if min_leg_coverage is None else _at_leg(min_leg_coverage,name,leg,'min_leg_coverage',_fraction)
                    li=minimum_iou if min_leg_iou is None else _at_leg(min_leg_iou,name,leg,'min_leg_iou',_fraction)
                    cov=m/a;jacc=m/(a+b-m)
                    if not m:reasons.append({'view':name,'leg':leg,'reason':'visible_leg_without_overlap'})
                    if cov<lc:reasons.append({'view':name,'leg':leg,'reason':'leg_coverage'})
                    if jacc<li:reasons.append({'view':name,'leg':leg,'reason':'leg_iou'})
                    legs[str(leg)]={'target_pixels':a,'visible_pixels':b,'matched_pixels':m,'raw_sum':subtotal,
                                    'coverage':cov,'iou':jacc,'min_coverage':lc,'min_iou':li}
                else:
                    allowed=_at_leg(max_absent_spill,name,leg,'max_absent_spill',_integer)
                    if b>allowed:reasons.append({'view':name,'leg':leg,'reason':'absent_leg_spill'})
                    legs[str(leg)]={'target_pixels':0,'visible_pixels':b,'matched_pixels':0,'raw_sum':0.,
                                    'coverage':None,'iou':0. if b else None,'max_absent_spill':allowed}
            records[name]={'target_pixels':target,'matched_pixels':matched,'valid_pixels':source[0],
                           'coverage':coverage,'iou':iou,'min_coverage':minimum_coverage,'min_iou':minimum_iou,
                           'raw_sum':colour,'penalized_total':ptotal,'per_id':legs}
        if not n_match:reasons.append({'reason':'no_rgb_evidence'})
        rows.append({'index':index,'t':t,'eligible':not reasons,'reasons':reasons,'views':records,
                     'raw_sum':math.fsum(raw),'weighted_raw_sum':math.fsum(weighted_raw),
                     'penalized_total':math.fsum(penalized),'weighted_penalized_total':math.fsum(weighted_penalty)})
    eligible=[row for row in rows if row['eligible']]
    best=min(eligible,key=lambda r:r['weighted_raw_sum']) if eligible else None
    tie=[] if best is None else [r['index'] for r in eligible if r['weighted_raw_sum']==best['weighted_raw_sum']]
    diag=None
    if rows:
        p=min(rows,key=lambda r:r['weighted_penalized_total'])
        diag={'index':p['index'],'t':p['t'],'total':p['penalized_total'],'weighted_total':p['weighted_penalized_total'],
              'eligible':p['eligible'],'tied_indices':[r['index'] for r in rows if r['weighted_penalized_total']==p['weighted_penalized_total']]}
    return {'status':'matched' if best is not None else 'no_match','selected_index':None if best is None else best['index'],
            'selected_t':None if best is None else best['t'],'selected_raw_sum':None if best is None else best['raw_sum'],
            'selected_weighted_raw_sum':None if best is None else best['weighted_raw_sum'],
            'ranking_metric':'raw_sum' if all(w==1 for w in weights.values()) else 'weighted_raw_sum',
            'fit_views':views,'view_weights':weights,'eligible_indices':[r['index'] for r in eligible],'tied_indices':tie,
            'target_identity_check':{n:'fingerprint_and_counts' if s[-1] else 'counts_only' for n,s in reference.items()},
            'penalized_diagnostic':diag,'candidates':rows}
