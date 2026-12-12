"""Recreate upright RGB inputs from the four versioned Fit Lab photos."""
from pathlib import Path
from hashlib import sha256
import json
from PIL import Image
base = Path(__file__).resolve().parent
for view in json.loads((base/'inputs/data/sources.json').read_text())['photos']:
    path = base.parents[1]/'leg-matcher/inputs'/view['photo']
    if sha256(path.read_bytes()).hexdigest() != view['sha256']:
        raise ValueError(f'Check the original image for {view["view"]}')
    with Image.open(path) as im:
        im.convert('RGB').save(base/'inputs/maps'/(view['view']+'-native')/'rgb.png')
