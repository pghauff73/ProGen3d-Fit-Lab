from copy import deepcopy
from pathlib import Path
import json
import tempfile
import unittest
import numpy as np
from PIL import Image
try:
    from .score_render_stack import score_stack
except ImportError:
    from score_render_stack import score_stack


class FileScorer(unittest.TestCase):
    def test_raw_minimum_check_view_and_no_match(self):
        with tempfile.TemporaryDirectory() as folder:
            base=Path(folder)
            colours=np.array([[[64,0,0],[0,128,0]]],dtype='uint8')
            Image.fromarray(colours).save(base/'photo.png')
            Image.fromarray(np.array([[1,2]],dtype='uint8')).save(base/'ids.png')
            Image.fromarray(np.array([[0,0]],dtype='uint8')).save(base/'empty.png')
            np.save(base/'black.npy',np.zeros((1,2,3),dtype='float32'))
            obs={'photo':{'path':'photo.png','encoding':'srgb8'},'target_id':'ids.png'}
            rendered={'owner_id':'ids.png','rgb':{'path':'black.npy','encoding':'linear_npy'}}
            data={'criteria':{'min_coverage':1.,'min_iou':1.,'max_absent_spill':0},
                  'views':{'train':dict(obs,role='fit'),'new':dict(obs,role='check')},
                  'states':[{'t':0,'renders':{'train':dict(rendered,owner_id='empty.png')}},
                            {'t':1,'renders':{'train':rendered,'new':rendered}}]}
            p=base/'m.json';p.write_text(json.dumps(data));r=score_stack(p)
            self.assertEqual(r['decision']['selected_t'],1)
            self.assertAlmostEqual(r['decision']['selected_raw_sum'],sum(((v/255+.055)/1.055)**2.4 for v in (64,128)),places=6)
            self.assertEqual(r['held_out_at_selected_state']['new']['matched_pixels'],2)
            data['states']=data['states'][:1];data['views']['new']['photo']['path']='unused.png'
            data['views']['train']['photo']=deepcopy(obs['photo']);data['views']['train']['photo']['path']='photo.png'
            p.write_text(json.dumps(data));r=score_stack(p)
            self.assertEqual(r['decision']['status'],'no_match')
            self.assertFalse(r['held_out_at_selected_state'])


if __name__=='__main__':
    unittest.main()
