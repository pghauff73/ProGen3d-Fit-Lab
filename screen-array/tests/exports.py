"""Compile and render the project and offline viewer exports in the native CPU host."""
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import numpy as np
from PIL import Image

examples = Path(__file__).resolve().parents[1]/'examples'
models = [Path(p).resolve() for p in sys.argv[1:]]
for subdir in ['automatic-chair', 'pedestal-table', 'orange-clock']:
    models.extend(sorted((examples/subdir).glob('*.p3d')))
with TemporaryDirectory() as td:
    reference = Path(td)/'target.png'
    Image.new('RGB',(160,200)).save(reference)
    for index, model in enumerate(models):
        out = Path(td)/str(index)
        result = subprocess.run([os.environ['FITLAB_SCREEN_ARRAY_BIN'],model,reference,'1','2','7','forward',
            '--camera','0','1.5','4','0','0.65','0','46','--sequence','1','--score-frame','0',
            '--base-color','.46','.28','.125','--export-surface-frame',out],cwd=td,capture_output=True,text=True)
        assert result.returncode==0, result.stderr[-1200:]
        rgb = np.load(out/'rgb.npy')
        assert np.isfinite(rgb).all() and rgb.std()>.0001, model
        # Only named chair surfaces participate in the native chair ownership scheme.
        if model.name in ('chair.p3d','grammar-auto.p3d'):
            assert set(range(1,7))<=set(np.unique(np.load(out/'owner_id.npy'))), model
        print('Native export passed',model.name)
