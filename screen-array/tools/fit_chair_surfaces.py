"""Fit one P3D grammar at integer evaluation times to calibrated, source-sized chair views."""
import argparse
import hashlib
import json
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'leg-matcher'))
from score import score_view, select_t
from score_render_stack import read_labels

OWNER = {name: i for i, name in enumerate(
    ('other_or_background', 'LegFL', 'LegFR', 'LegRL', 'LegRR', 'SeatSupport', 'Backrest', 'ArmLeft', 'ArmRight'))}


def polygon_pixels(shape, points):
    """Even/odd scan conversion at pixel centres in the oriented image-edge coordinate frame."""
    vertices = np.asarray(points, dtype=float)
    if vertices.ndim != 2 or vertices.shape[1] != 2 or len(vertices) < 3 or not np.isfinite(vertices).all():
        raise ValueError('Each contour needs at least three finite x,y vertices')
    h, w = shape
    xmin, ymin = vertices.min(axis=0)
    xmax, ymax = vertices.max(axis=0)
    if xmin < 0 or xmax > w or ymin < 0 or ymax > h:
        raise ValueError('Contour outside oriented source dimensions')
    x0, y0 = max(0, math.floor(xmin)), max(0, math.floor(ymin))
    x1, y1 = min(w, math.ceil(xmax)), min(h, math.ceil(ymax))
    yy, xx = np.ogrid[y0:y1, x0:x1]
    x, y = xx + .5, yy + .5
    inside = np.zeros((y1-y0, x1-x0), bool)
    for (ax, ay), (bx, by) in zip(vertices, np.roll(vertices, -1, axis=0)):
        if ay != by:
            inside ^= ((ay > y) != (by > y)) & (x < ax + (y - ay) * ((bx-ax)/(by-ay)))
    return (slice(y0, y1), slice(x0, x1)), inside


def annotation_labels(data, shape, digest):
    h, w = shape
    if data.get('coordinateSpace','oriented_source_pixels') not in ('oriented_source_pixels','oriented-source-image-edges'):
        raise ValueError('Annotation must use oriented source pixel coordinates')
    if [data['width'], data['height']] != [w, h]:
        raise ValueError('Annotation dimensions differ from oriented original')
    if data.get('sourceSha256') and data['sourceSha256'].lower() != digest:
        raise ValueError('Annotation belongs to a different original (SHA-256 mismatch)')
    ids = np.zeros(shape, dtype=np.uint8)
    assigned = np.zeros(shape, dtype=bool)
    conflict = np.zeros(shape, dtype=bool)
    regions = [(0, points) for points in data.get('background', [])]
    regions += [(p['owner'], p['points']) for p in data['polygons']]
    for owner, points in regions:
        if type(owner) is not int or not 0 <= owner < len(OWNER):
            raise ValueError(f'Invalid named surface ID {owner}')
        rect, mask = polygon_pixels(shape, points)
        conflict[rect] |= mask & assigned[rect] & (ids[rect] != owner)
        ids[rect][mask] = owner
        assigned[rect] |= mask
    for points in data.get('exclusions', []):
        rect, mask = polygon_pixels(shape, points)
        assigned[rect] &= ~mask
    return ids, assigned & ~conflict


def read_observation(root, view, folder):
    if bool(view.get('annotation')) == bool(view.get('target_id')):
        raise ValueError('Each view needs one source annotation or target_id raster')
    ann = None
    if view.get('annotation'):
        ann = json.loads((root/view['annotation']).read_text())
        if view['role'] == 'fit' and ann.get('role') in ('holdout', 'check'):
            raise ValueError('A held-out annotation cannot be used to select the grammar state')
    path = root/view['image']
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if view.get('sourceSha256') and view['sourceSha256'].lower() != digest:
        raise ValueError(f'{path}: original SHA-256 does not match')
    with Image.open(path) as source:
        image = ImageOps.exif_transpose(source).convert('RGB')
    srgb = np.asarray(image, dtype=np.float32) / 255
    photo = np.where(srgb <= .04045, srgb/12.92, ((srgb+.055)/1.055)**2.4)
    reference = folder/'oriented.png'
    image.save(reference)
    shape = photo.shape[:2]
    if ann is not None:
        ids, valid = annotation_labels(ann, shape, digest)
    else:
        ids = read_labels(root, view['target_id'])
        valid = np.ones(shape, dtype=bool)
    if view.get('valid'):
        v = read_labels(root, view['valid'])
        if v.shape != shape:
            raise ValueError('valid mask shape differs from source')
        valid &= v != 0
    if ids.shape != shape or np.any((ids[valid] < 0) | (ids[valid] >= len(OWNER))):
        raise ValueError('ID raster must match source dimensions and contain known valid IDs 0..8')
    if not valid.any():
        raise ValueError('View has no reviewed valid pixels')
    return photo, ids, valid, reference, digest


def numbers(value, length, label):
    if not isinstance(value, list) or len(value) != length or any(
            type(v) not in (int, float) or not math.isfinite(v) for v in value):
        raise ValueError(f'{label} needs {length} finite numbers')
    return value


def fit(manifest, executable):
    manifest = Path(manifest).resolve()
    root = manifest.parent
    spec = json.loads(manifest.read_text())
    grammar = (root/spec['grammar']).resolve(strict=True)
    executable = shutil.which(str(executable))
    if not executable:
        raise ValueError('Cannot locate screen-array executable')
    executable = str(Path(executable).resolve())
    views, states = spec['views'], spec['states']
    if not states or any(type(t) is not int or t < 0 or t >= 1000000 for t in states) or len(states) != len(set(states)):
        raise ValueError('states must be distinct P3D evaluation times (integers 0..999999)')
    if not isinstance(views, dict) or not all(isinstance(v, dict) and v.get('role') in ('fit','check') for v in views.values()):
        raise ValueError('Each named view needs a fit or check role')
    fit_names = [k for k,v in views.items() if v['role']=='fit']
    if len(fit_names) < 2:
        raise ValueError('Supply at least two calibrated fit views')
    sources = [(root/v['image']).resolve() for v in views.values()]
    if len(set(sources)) != len(sources):
        raise ValueError('Each camera view must use a distinct original photo')
    base = numbers(spec['base_color'], 3, 'base_color')
    if not all(0 <= c <= 1 for c in base):
        raise ValueError('base_color must be linear RGB in [0,1]')
    criteria = dict(spec['criteria'])
    for field in ('coverage', 'iou'):
        key = 'min_surface_'+field
        if key in criteria:
            criteria['min_leg_'+field] = criteria.pop(key)
    seed = spec.get('seed', 1)
    if type(seed) is not int or not 0 <= seed < 2**64:
        raise ValueError('seed must be an unsigned 64-bit integer')
    observations, provenance = {}, {}
    with tempfile.TemporaryDirectory(prefix='fitlab-surfaces-') as tmp:
        temp = Path(tmp)
        palette = temp/'palette.txt'
        rows = []
        for name, value in spec.get('surface_albedos', {}).items():
            if name not in OWNER or not OWNER[name] or not all(0 <= c <= 1 for c in numbers(value, 3, name)):
                raise ValueError(f'Invalid fixed surface albedo for {name}')
            rows.append(' '.join([name, *map(str, value)]))
        palette.write_text('\n'.join(rows))
        def evaluate(t, name):
            if name not in observations:
                folder = temp/str(len(observations))
                folder.mkdir()
                observations[name] = read_observation(root, views[name], folder)
            photo, ids, valid, reference, digest = observations[name]
            c = views[name]['camera']
            position = numbers(c['eye'], 3, 'eye') + numbers(c['look_at'], 3, 'look_at')
            vfov = numbers([c['vertical_fov_degrees']], 1, 'vertical_fov_degrees')[0]
            if not 0 < vfov < 179:
                raise ValueError('Expected vertical FOV in (0,179) degrees')
            dest = reference.parent/'render'
            argv = [executable, str(grammar), str(reference), '1','2',str(seed),'forward',
                    '--camera', *map(str,position + [vfov]), '--sequence', str(max(states)+1),
                    '--score-frame', str(t), '--base-color', *map(str,base),
                    '--surface-palette', str(palette), '--export-surface-frame', str(dest)]
            run = subprocess.run(argv, cwd=grammar.parent, capture_output=True, text=True)
            if run.returncode:
                raise ValueError(f'Native render failed at {name}, t={t}: {run.stderr[-1200:]}')
            meta = json.loads((dest/'frame.json').read_text())
            if meta['owner_ids'] != OWNER or meta['grammar_time'] != t:
                raise ValueError('Renderer returned unexpected ownership table or grammar time')
            rgb = np.load(dest/'rgb.npy', allow_pickle=False)
            owners = np.load(dest/'owner_id.npy', allow_pickle=False)
            score = score_view(photo, rgb, ids, owners, valid, surface_count=8)
            provenance[name] = {'role':views[name]['role'], 'camera':c, 'source_sha256':digest,
                                'size':[photo.shape[1],photo.shape[0]], 'valid_pixels':int(valid.sum()),
                                'known_background':int(np.count_nonzero(valid & (ids==0))),
                                'target_fingerprint':score['target_fingerprint']}
            shutil.rmtree(dest)
            return score
        candidates = [{'t':t,'views':{k:evaluate(t,k) for k in fit_names}} for t in states]
        decision = select_t(candidates, **criteria, fit_views=fit_names, surface_count=8)
        chosen = decision['selected_t']
        checks = {k:evaluate(chosen,k) for k,v in views.items() if v['role']=='check' and chosen is not None}
    return {'schema':1, 'grammar':spec['grammar'], 'grammar_sha256':hashlib.sha256(grammar.read_bytes()).hexdigest(),
            'owner_ids':OWNER, 'seed':seed, 'base_color':base, 'surface_albedos':spec.get('surface_albedos',{}),
            'criteria':spec['criteria'], 'observations':provenance, 'decision':decision,
            'held_out_at_selected_state':checks}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('manifest', type=Path)
    p.add_argument('--screen-array', required=True)
    p.add_argument('--out', required=True, type=Path, help='New JSON output path')
    args = p.parse_args()
    try:
        report = fit(args.manifest, args.screen_array)
        payload = json.dumps(report, indent=2, allow_nan=False)+'\n'
        with args.out.open('x', encoding='utf-8') as stream:
            stream.write(payload)
    except (OSError, KeyError, ValueError, TypeError) as err:
        p.exit(2, f'Cannot fit chair surfaces: {err}\n')
    print(report['decision']['status'], report['decision']['selected_t'])


if __name__ == '__main__':
    main()
