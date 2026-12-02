"""Regression cases for the ID shortlist; run python -m unittest test_correspondence."""
import unittest
if __package__:
    from .correspondence import shortlist_tip_assignments as rank
else:
    from correspondence import shortlist_tip_assignments as rank


def leader_map(result):
    return {p['semantic_id']:p['observation_index'] for p in result['hypotheses'][0]['pairs']}


class TipTests(unittest.TestCase):
    def test_shuffled(self):
        tips={'FL':[1,20],'FR':[30,20],'RL':[8,12],'RR':[24,12]}
        out=rank(tips,[(24,12),(1,21),(30,19),(9,12)],error_px=3)
        self.assertEqual(leader_map(out),{'FL':1,'FR':2,'RL':3,'RR':0})
        self.assertEqual(out['near_best_count'],1)

    def test_hidden_missing_and_spurious(self):
        projected={'FL':[2,2],'FR':{'xy':None,'visible':False},'RL':[8,2],'RR':[11,9]}
        observed=[{'xy':[10,9]}, {'xy':None,'visibility':'occluded'}, [2,3], [52,21]]
        out=rank(projected,observed,error_px=3,visibility={'RR':'visible'})
        best=out['hypotheses'][0]
        self.assertEqual(leader_map(out),{'RR':0,'FL':2})
        self.assertEqual(best['missing_ids'],['RL'])
        self.assertEqual(out['occluded_ids'],['FR'])
        self.assertEqual(best['spurious_indices'],[3])
        self.assertEqual(out['ignored_observation_indices'],[1])

    def test_low_confidence_false_candidate(self):
        observed=[{'xy':[33,23],'confidence':.015},{'xy':[34,23],'confidence':.99}]
        result=rank({'FL':[33,23]},observed,error_px=5,visibility={'FL':True})
        self.assertEqual(leader_map(result),{'FL':1})
        self.assertEqual(result['hypotheses'][0]['spurious_indices'],[0])

    def test_retain_near_tie_beyond_requested_k(self):
        out=rank({'FL':[40,80],'RL':[42,80]},[[40.8,80],[41.2,80]],error_px=10,top_k=1,tie_margin=.04)
        self.assertEqual(out['status'],'ambiguous')
        self.assertEqual(out['near_best_count'],2)
        self.assertEqual(len(out['hypotheses']),2)
        self.assertTrue(all(h['near_best'] for h in out['hypotheses']))
        self.assertNotEqual(out['hypotheses'][0]['pairs'],out['hypotheses'][1]['pairs'])

    def test_rear_uses_physical_id_without_x_sort(self):
        out=rank({'RL':[856,1143],'RR':[235,1133]},[[235,1133],[856,1143]],error_px=10)
        self.assertEqual(leader_map(out),{'RR':0,'RL':1})

    def test_exact_bound_and_invalid_geometry(self):
        out=rank({i:[1,1] for i in range(4)},[[1,1]]*8,error_px=3,top_k=1,tie_margin=0)
        self.assertEqual(out['hypotheses_evaluated'],3393)
        self.assertEqual(out['near_best_count'],1680)
        with self.assertRaises(ValueError):rank({},[[1,1]]*9,error_px=3)
        with self.assertRaises(ValueError):rank({'A':[float('nan'),1]},[],error_px=1)
        with self.assertRaises(ValueError):rank({},[],error_px=0)
        with self.assertRaises(ValueError):rank({1:[1,1]},[{'xy':[1,1],'confidence':-1}],error_px=3)
        self.assertEqual(rank({},[],error_px=1)['status'],'no_supported_match')


if __name__=='__main__':
    unittest.main()
