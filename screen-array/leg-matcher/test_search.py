"""Exercise bounded search independently of rendering and photographic inputs."""
import unittest
if __package__:
    from .search import bounded_walk,exhaustive_1d,Parameter
else:
    from search import bounded_walk,exhaustive_1d,Parameter


class SearchTests(unittest.TestCase):
    def test_all_bounds_and_cache(self):
        seen=set()
        def objective(p):
            key=tuple(p.values())
            self.assertNotIn(key,seen);seen.add(key)
            self.assertTrue(0<=p['t']<=1 and -1<=p['r']<=1)
            return (p['t']-.75)**2+(p['r']+.5)**2
        pars=[Parameter('t',0,1,.25),Parameter('r',-1,1,.5)]
        starts=[{'t':.0,'r':1.},{'t':1.,'r':-1.}]
        result=bounded_walk(objective,pars,starts)
        self.assertEqual(len(seen),result['evaluations'])
        self.assertEqual({'t':.75,'r':-.5},result['parameters'])
        self.assertEqual(0,result['score'])
        again=bounded_walk(lambda p:(p['t']-.75)**2+(p['r']+.5)**2,pars,starts)
        self.assertEqual(result,again)

    def test_ties_and_conditional_exhaustion(self):
        out=exhaustive_1d(lambda p:min(abs(p['t']-2),abs(p['t']-4))+p['fixed'],
                          't',[4,1,2,4,0,3],fixed={'fixed':1})
        self.assertEqual(out['evaluations'],5)
        self.assertEqual(out['score'],1)
        self.assertEqual([x['t'] for x in out['ties']],[2.,4.])
        self.assertEqual(out['parameters']['t'],2)

    def test_cannot_prove_global_optimum_from_walk(self):
        pars=[Parameter('t',0.,1.,.25)]
        # Isolated distant exemplar separated by strictly worse neighbours.
        def cost(p):
            x=p['t']
            return 0 if x==.875 else (1 if x==0 else 2)
        local=bounded_walk(cost,pars,[{'t':0}])
        extra=bounded_walk(cost,pars,[{'t':0},{'t':.875}])
        full=exhaustive_1d(cost,'t',[k/8 for k in range(9)])
        self.assertEqual(local['score'],1)
        self.assertEqual(extra['score'],full['score'])

    def test_one_ulp_step_remains_distinct(self):
        lo=1.0;hi=1.0000000000000002
        result=bounded_walk(lambda q:0 if q['t']==hi else 1,[Parameter('t',lo,hi,2e-16)],
                            [{'t':lo}],levels=[1])
        self.assertEqual(result['parameters']['t'],hi)
        self.assertEqual(result['evaluations'],2)

    def test_invalid(self):
        p=[Parameter('t',0,1,.2)]
        for bad in [[{'t':2}],[{'other':0}],[]]:
            with self.assertRaises(ValueError):bounded_walk(lambda q:1,p,bad)
        with self.assertRaises(ValueError):exhaustive_1d(lambda q:1,'t',[])
        with self.assertRaises(ValueError):exhaustive_1d(lambda q:float('nan'),'t',[0])


if __name__=='__main__':unittest.main()
