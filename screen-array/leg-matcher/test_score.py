"""Run python -m unittest discover -s leg_match -p test_score.py."""
import json
import math
import unittest
import numpy as np
if __package__:
    from .score import score_view,select_t
else:
    from score import score_view,select_t


class ScoreTest(unittest.TestCase):
    def setUp(self):
        self.target=np.array([[1,1,2,2],[0,3,0,4]],np.uint8)
        self.rgb=np.zeros((*self.target.shape,3),np.float32)
        self.weights={'missing_cost':2.,'spill_cost':5.}

    def score(self,owners,other=None,**opts):
        return score_view(self.rgb,self.rgb if other is None else other,self.target,owners,**opts)

    def test_same_legs_rgb_sum_and_area(self):
        other=self.rgb.copy()
        other[0,0]=[.3,.4,0]
        other[0,1]=[1,1,1]
        other[1,0]=1
        out=self.score(self.target,other)
        self.assertAlmostEqual(out['overlap_rgb_sum'],.5+math.sqrt(3))
        self.assertEqual(out['target_pixels'],6)
        self.assertEqual(out['coverage'],1.)
        self.assertEqual(out['iou'],1.)
        self.assertAlmostEqual(out['per_id']['1']['total'],out['total'])
        self.assertEqual(out['per_id']['3']['matched_pixels'],1)
        json.dumps(out,allow_nan=False)

    def test_shrinking_never_wins_for_equal_full_costs(self):
        whole=self.score(self.target)
        for n in [1,2,6]:
            o=self.target.copy()
            positive=np.flatnonzero(o.ravel())[:n]
            o.ravel()[positive]=0
            smaller=self.score(o)
            self.assertAlmostEqual(smaller['total'],n*math.sqrt(3))
            self.assertGreater(smaller['total'],whole['total'])
            self.assertEqual(smaller['overlap_rgb_sum'],0.)
            self.assertEqual(smaller['coverage'],(6-n)/6)
        empty=self.score(np.zeros_like(self.target))
        self.assertFalse(empty['union_empty'])
        self.assertEqual(empty['iou'],0.)

    def test_correct_identity_matters_and_positive_costs(self):
        o=self.target.copy();o[0,0]=2;o[0,2]=1
        out=self.score(o,**self.weights)
        self.assertEqual(out['identity_swaps'],2)
        self.assertEqual(out['matched_pixels'],4)
        self.assertEqual((out['missing_pixels'],out['spill_pixels']),(2,2))
        self.assertEqual(out['iou'],.5)
        self.assertEqual(out['spatial_iou'],1.)
        self.assertEqual(out['total'],14.)
        self.assertEqual(out['per_id']['1']['missing_to_different_leg'],1)
        self.assertEqual(out['per_id']['2']['spill_on_different_leg'],1)

    def test_occlusion_and_true_negative_background(self):
        # A leg occluded by a known seat in BOTH images supplies no leg penalty.
        target=np.array([[0,7,1,1],[0,2,5,0]],dtype=int)
        owner=np.array([[4,7,5,1],[0,2,3,0]],dtype=int)
        out=score_view(self.rgb,self.rgb,target,owner,**self.weights)
        self.assertEqual(out['total'],12.)
        self.assertEqual(out['per_id']['1']['missing_to_named_nonleg'],1)
        self.assertEqual(out['per_id']['3']['spill_on_named_nonleg'],1)
        self.assertEqual(out['per_id']['4']['spill_on_id0'],1)
        self.assertEqual(out['per_id']['4']['coverage'],None)
        self.assertEqual(out['per_id']['4']['iou'],0.)

    def test_exclusion_ignores_invalid_or_unknown_pixels(self):
        t=self.target.astype(int);owner=t.copy()
        t[0,0]=-3;owner[0,0]=-1
        photo=self.rgb.copy();photo[0,0]=np.nan
        valid=t>=0
        out=score_view(photo,self.rgb,t,owner,valid)
        self.assertEqual((out['total'],out['valid_pixels'],out['excluded_pixels']),(0.,7,1))
        with self.assertRaises(ValueError):score_view(self.rgb,self.rgb,t,owner)
        with self.assertRaises(ValueError):score_view(photo,self.rgb,self.target,self.target)

    def test_empty_views_are_explicit_and_spills_still_count(self):
        z=np.zeros_like(self.target)
        empty=score_view(self.rgb,self.rgb,z,z)
        self.assertTrue(empty['union_empty'] and empty['target_empty'])
        self.assertIsNone(empty['iou']);self.assertIsNone(empty['coverage'])
        with_spill=score_view(self.rgb,self.rgb,z,self.target,**self.weights)
        self.assertEqual(with_spill['total'],30.)
        self.assertEqual(with_spill['iou'],0.)
        self.assertIsNone(with_spill['coverage'])
        excluded=self.score(z,valid=np.zeros_like(z,bool))
        self.assertEqual(excluded['valid_pixels'],0)
        self.assertTrue(excluded['union_empty'])
        json.dumps(excluded,allow_nan=False)

    def test_multiview_fixed_sums_and_numeric_weights(self):
        o=self.target.copy();o[0,1]=0;o[1,0]=4
        r=self.score(o,missing_cost=0.,spill_cost=3.25)
        self.assertEqual(r['total'],3.25)
        tripled=score_view(np.tile(self.rgb,(3,1,1)),np.tile(self.rgb,(3,1,1)),
                           np.tile(self.target,(3,1)),np.tile(o,(3,1)),missing_cost=0.,spill_cost=3.25)
        self.assertEqual(tripled['total'],3*r['total'])
        for field in ('missing_pixels','spill_pixels','matched_pixels','missing_cost_sum','spill_cost_sum','total'):
            self.assertAlmostEqual(sum(v[field] for v in tripled['per_id'].values()),tripled[field])

    def test_validation_and_unsigned_ids(self):
        with self.assertRaises(ValueError):self.score(self.target.astype(float))
        with self.assertRaises(ValueError):self.score(self.target,valid=self.target)
        with self.assertRaises(ValueError):self.score(self.target,spill_cost=-1)
        with self.assertRaises(ValueError):self.score(self.target,missing_cost=np.inf)
        with self.assertRaises(ValueError):self.score(self.target,np.full_like(self.rgb,1.01))
        self.assertEqual(self.score(self.target.astype(np.uint64))['total'],0.)

    def test_random_scalar_reference(self):
        rng=np.random.default_rng(71)
        for _ in range(9):
            p=rng.random((13,11,3));q=rng.random((13,11,3))
            t=rng.integers(0,9,(13,11));o=rng.integers(0,9,t.shape)
            v=rng.random(t.shape)>.2
            expected=0.;match=missing=spill=0
            for y,x in np.argwhere(v):
                a,b=t[y,x],o[y,x]
                is_leg=1<=a<=4;visible=1<=b<=4
                if a==b and is_leg:
                    expected+=np.linalg.norm(p[y,x]-q[y,x]);match+=1
                else:
                    if is_leg:expected+=1.25;missing+=1
                    if visible:expected+=2.;spill+=1
            got=score_view(p,q,t,o,v,missing_cost=1.25,spill_cost=2)
            self.assertAlmostEqual(got['total'],expected)
            self.assertEqual((got['matched_pixels'],got['missing_pixels'],got['spill_pixels']),
                             (match,missing,spill))



class SelectorTest(unittest.TestCase):
    @staticmethod
    def view(target,owner,rgb=None,valid=None):
        t=np.array([target],dtype=int);o=np.array([owner],dtype=int)
        a=np.zeros((*t.shape,3),float);b=a.copy()
        if rgb is not None:b[0,:,0]=rgb
        return score_view(a,b,t,o,None if valid is None else np.array([valid],bool))

    @staticmethod
    def candidate(t,**views):return {'t':t,'views':views}

    def test_gated_raw_minimum_can_disagree_with_penalized_minimum(self):
        # Both admissible, raw sum .1 vs .4, but A incurs one charged miss.
        a=self.candidate('A',front=self.view([1,1],[1,0],[.1,0]))
        b=self.candidate('B',front=self.view([1,1],[1,1],[.2,.2]))
        result=select_t([a,b],min_coverage=.5,min_iou=.5,max_absent_spill=0)
        self.assertEqual(result['selected_t'],'A')
        self.assertEqual(result['penalized_diagnostic']['t'],'B')
        self.assertAlmostEqual(result['selected_raw_sum'],.1)
        self.assertEqual(result['eligible_indices'],[0,1])
        self.assertEqual(result['target_identity_check'],{'front':'fingerprint_and_counts'})
        stricter=select_t([a,b],min_coverage=.5001,min_iou=.5,max_absent_spill=0)
        self.assertEqual(stricter['selected_t'],'B')

    def test_no_eligible_candidate_no_match_without_fallback(self):
        c=self.candidate(1,front=self.view([1,1],[1,0]))
        out=select_t([c],min_coverage=.9,min_iou=.9,max_absent_spill=0)
        self.assertEqual(out['status'],'no_match')
        self.assertIsNone(out['selected_t'])
        self.assertIsNone(out['selected_raw_sum'])
        self.assertEqual(out['penalized_diagnostic']['index'],0)
        self.assertFalse(out['penalized_diagnostic']['eligible'])
        empty=select_t([],min_coverage=.9,min_iou=.9,max_absent_spill=0)
        self.assertEqual(empty['eligible_indices'],[])
        self.assertIsNone(empty['penalized_diagnostic'])
        no_views=select_t([{'t':1,'views':{}}],min_coverage=.9,min_iou=.9,max_absent_spill=0)
        self.assertEqual(no_views['status'],'no_match')
        self.assertIn({'reason':'no_rgb_evidence'},no_views['candidates'][0]['reasons'])
        json.dumps(out,allow_nan=False)

    def test_no_rgb_evidence_and_zero_gates(self):
        for t,o,v in [([0],[0],None),([1],[0],None),([1],[1],[False])]:
            c=self.candidate(1,front=self.view(t,o,valid=v))
            r=select_t([c],min_coverage=0,min_iou=0,max_absent_spill=3)
            self.assertEqual(r['status'],'no_match')
            self.assertIn('no_rgb_evidence',[x['reason'] for x in r['candidates'][0]['reasons']])

    def test_fully_hidden_leg_expected_negative_and_negative_only_view(self):
        front=self.view([1,0,0],[1,0,0])
        rear=self.view([6,0],[6,4])
        c=self.candidate(1,front=front,rear=rear)
        params=dict(min_coverage=1,min_iou=1,max_absent_spill=0)
        fail=select_t([c],**params)
        self.assertIn({'view':'rear','leg':4,'reason':'absent_leg_spill'},fail['candidates'][0]['reasons'])
        params['max_absent_spill']={'front':0,'rear':{'1':0,'2':0,'3':0,'4':1}}
        ok=select_t([c],**params)
        self.assertEqual(ok['selected_t'],1)
        self.assertEqual(ok['candidates'][0]['views']['rear']['matched_pixels'],0)
        self.assertIsNone(ok['candidates'][0]['views']['rear']['coverage'])

    def test_each_visible_leg_must_pass_and_unseen_leg_does_not_dilute(self):
        # Aggregate 80% would conceal the complete loss of leg 2.
        c=self.candidate(0,front=self.view([1,1,1,1,2],[1,1,1,1,0]))
        r=select_t([c],min_coverage=.75,min_iou=.75,max_absent_spill=0,min_leg_coverage=0,min_leg_iou=0)
        self.assertEqual(r['status'],'no_match')
        self.assertIn({'view':'front','leg':2,'reason':'visible_leg_without_overlap'},r['candidates'][0]['reasons'])
        c=self.candidate(0,front=self.view([1,1,2,2],[1,1,2,0]))
        a=select_t([c],min_coverage=.7,min_iou=.7,max_absent_spill=0,
                   min_leg_coverage={'front':{'1':1,'2':.5}},min_leg_iou={'front':{'1':1,'2':.5}})
        self.assertEqual(a['status'],'matched')
        with self.assertRaisesRegex(ValueError,'physical leg 2'):
            select_t([c],min_coverage=.7,min_iou=.7,max_absent_spill=0,min_leg_coverage={'front':{'1':1}})

    def test_individual_view_thresholds_and_holdout_exclusion(self):
        c=self.candidate(7,front=self.view([1],[1]),side=self.view([2,2],[2,0]),holdout=self.view([4],[0]))
        r=select_t([c],fit_views=['side','front'],min_coverage={'side':.5,'front':1},
                   min_iou={'side':.5,'front':1},max_absent_spill=0)
        self.assertEqual(r['selected_t'],7)
        self.assertNotIn('holdout',r['candidates'][0]['views'])
        r=select_t([c],fit_views=['front','side'],min_coverage={'side':1,'front':0},min_iou=.0,max_absent_spill=0)
        self.assertEqual(r['status'],'no_match')
        with self.assertRaisesRegex(ValueError,'side'):
            select_t([c],fit_views=['side'],min_coverage={'front':.5},min_iou=1,max_absent_spill=0)

    def test_true_ties_and_fixed_view_weights(self):
        mk=lambda x:self.view([1],[1],[x])
        a=self.candidate([1,2],front=mk(.1),side=mk(.5))
        b=self.candidate([7,2],front=mk(.5),side=mk(.1))
        opts=dict(min_coverage=1,min_iou=1,max_absent_spill=0)
        tied=select_t([a,b],**opts)
        self.assertEqual(tied['tied_indices'],[0,1])
        self.assertEqual(tied['selected_t'],[1,2])
        r=select_t([a,b],view_weights={'front':1,'side':2},**opts)
        self.assertEqual(r['selected_t'],[7,2])
        self.assertAlmostEqual(r['selected_raw_sum'],.6)
        self.assertAlmostEqual(r['selected_weighted_raw_sum'],.7)
        self.assertEqual(r['ranking_metric'],'weighted_raw_sum')

    def test_fixed_support_catches_relocated_masks_and_inconsistent_records(self):
        a=self.candidate(1,front=self.view([1,0],[1,0]))
        b=self.candidate(2,front=self.view([0,1],[0,1]))
        opts=dict(min_coverage=1,min_iou=1,max_absent_spill=0)
        with self.assertRaisesRegex(ValueError,'Target support'):
            select_t([a,b],**opts)
        b=self.candidate(2,front=self.view([1,0],[1,0]))
        b['views']['front']['missing_pixels']=3
        with self.assertRaisesRegex(ValueError,'missing_pixels'):select_t([a,b],**opts)
        for extra in [dict(min_iou=1.01),dict(max_absent_spill=-1),dict(max_absent_spill=.5),dict(view_weights={'front':0})]:
            with self.assertRaises(ValueError):select_t([a],**(opts|extra))


if __name__=='__main__':unittest.main()
