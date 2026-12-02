"""Select a visited grammar state from screen-array colour and owner-ID exports."""
import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image

if __package__:
    from .score import score_view, select_t
else:
    from score import score_view, select_t


def read_rgb(root, spec):
    """The manifest declares the colour encoding, independent of the filename."""
    p = root / spec['path']
    encoding = spec['encoding']
    if encoding == 'linear_npy':
        rgb = np.load(p, allow_pickle=False)
        if not np.issubdtype(rgb.dtype, np.floating):
            raise ValueError(f'{p} must contain floating-point linear RGB')
        return rgb
    if encoding != 'srgb8':
        raise ValueError('Colour encoding must be srgb8 or linear_npy')
    with Image.open(p) as image:
        if image.mode != 'RGB':
            raise ValueError(f'{p} must be an opaque 8-bit RGB image in sRGB working space')
        data = np.asarray(image, dtype=np.float64) / 255
    return np.where(data <= .04045, data / 12.92, ((data + .055) / 1.055) ** 2.4)


def read_labels(root, filename):
    p = root / filename
    if p.suffix.lower() == '.npy':
        data = np.load(p, allow_pickle=False)
    else:
        with Image.open(p) as image:
            if image.format != 'PNG':
                raise ValueError(f'Use lossless PNG or NPY for {p}')
            data = np.array(image)
    if data.ndim != 2 or not (np.issubdtype(data.dtype, np.integer) or data.dtype == bool):
        raise ValueError(f'{p} must contain a single channel of integer IDs')
    return data


def score_stack(manifest_path):
    path = Path(manifest_path)
    root = path.resolve().parent
    data = json.loads(path.read_text(encoding='utf-8'))
    views, states = data['views'], data['states']
    if not isinstance(views, dict) or not views or not states:
        raise ValueError('Manifest needs views and at least one evaluated state')
    for view in views.values():
        if view['role'] not in ('fit','check'):
            raise ValueError('Each view role must be fit or check')
    fit_names = [k for k,v in views.items() if v['role']=='fit']
    if not fit_names:
        raise ValueError('At least one fit view is required')
    ts = [s['t'] for s in states]
    if any(isinstance(t,bool) or not isinstance(t,(int,float)) or not math.isfinite(t) for t in ts) or len(set(ts))!=len(ts):
        raise ValueError('Supply distinct finite scalar grammar t values')
    obs = {}
    def score(state, key):
        view = views[key]
        if key not in obs:
            ids = read_labels(root,view['target_id'])
            valid = (read_labels(root,view['valid']) != 0) if view.get('valid') else None
            obs[key] = (read_rgb(root,view['photo']), ids, valid)
        photo, target, valid = obs[key]
        outputs = state['renders'][key]
        return score_view(photo, read_rgb(root,outputs['rgb']), target,
                          read_labels(root,outputs['owner_id']), valid)
    candidates = [{'t':s['t'],'views':{k:score(s,k) for k in fit_names}} for s in states]
    criteria = data['criteria']
    decision = select_t(candidates, fit_views=fit_names, **criteria)
    checked = {}
    if decision['selected_index'] is not None:
        chosen = states[decision['selected_index']]
        checked = {k:score(chosen,k) for k,v in views.items() if v['role']=='check'}
    return {'objective':'minimum summed linear RGB distance on correct visible leg IDs, subject to declared gates',
            'criteria':criteria,'fit_views':fit_names,'decision':decision,'visited':candidates,
            'held_out_at_selected_state':checked}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest',type=Path)
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args()
    if args.manifest.resolve()==args.out.resolve():
        parser.error('Use a separate output path')
    try:
        result=score_stack(args.manifest)
    except (OSError, ValueError, KeyError, TypeError) as err:
        parser.exit(2, f'Cannot score render stack: {err}\n')
    args.out.write_text(json.dumps(result,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    print(result['decision']['status'],result['decision']['selected_t'])


if __name__ == '__main__':
    main()
