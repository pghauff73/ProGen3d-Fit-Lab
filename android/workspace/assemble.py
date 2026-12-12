"""Assemble the offline Fit Lab workspace or refresh its packaged copy."""
import argparse
import re
import csv
import base64
import json
import runpy
from pathlib import Path

workspace = Path(__file__).resolve().parent
project = workspace.parent
includes = re.compile(r"/\* @include ([a-zA-Z0-9_-]+\.(?:js|css)) \*/")


def assets():
    field = runpy.run_path(str(project.parent/'pixel-field/build.py'))['html']
    data = {'field':field.replace('<html lang="en">','<html class="embedded" lang="en">')}
    data['blueprint']='data:image/png;base64,'+base64.b64encode((workspace/'blueprint-chair.png').read_bytes()).decode()
    panorama = project / 'tools/viewer-vendor/studio_small_08_1k.hdr'
    data['probe'] = base64.b64encode(panorama.read_bytes()).decode('ascii')
    model = project / 'tools/foreground'
    data['foreground'] = {
        'worker': (workspace/'foreground-worker.js').read_text(encoding='utf8'),
        'files': {p.stem:base64.b64encode(p.read_bytes()).decode('ascii') for p in sorted(model.glob('*.gz'))},
        'notices': '\n'.join(p.read_text(encoding='utf8') for p in sorted(model.glob('*.txt')))
    }
    engine = project.parent / 'screen-array'
    for key, folder in [('clock','orange-clock'), ('table','pedestal-table')]:
        viewer = (engine / 'examples' / folder / (key+'.html')).read_text(encoding='utf8')
        if 'window.fitLabExport' not in viewer:
            raise ValueError('Missing mobile export in '+folder)
        data[key] = viewer
    example = engine / 'examples/automatic-chair'
    source = json.loads((example / 'study.json').read_text(encoding='utf8'))
    chair = {k: source[k] for k in ('paths','wire','grammar','rings')}
    with (example / 'silhouettes.csv').open() as scores:
        iou = list(csv.DictReader(scores))
    with (example / 'held-out-views.csv').open() as checks:
        held = list(csv.DictReader(checks))
    chair['views'] = []
    for i,v in enumerate(source['views']):
        photo = base64.b64encode((example / f'views/{i+1:02}.webp').read_bytes()).decode()
        chair['views'].append(dict(cam=v['cam'], label=v['label'], points=v['points'],
            keys=list(v['edges']), role='fit + check', photo='data:image/webp;base64,'+photo,
            withheld=[float(held[i][k]) for k in ('original_mean_px','fitted_mean_px')],
            iou=[float(iou[i][k]) for k in ('iou_original','iou_refit')]))
    data['chair'] = chair
    def shared(name):
        source = (engine / 'bezier' / name).read_text(encoding='utf8')
        return re.sub(r'^import .*?$|^export ', '', source, flags=re.M)
    data['solver'] = '\n'.join([(workspace / 'chair-model.js').read_text(encoding='utf8'),
        shared('fit3d.mjs'), shared('consensus.mjs'), shared('match.mjs'), (workspace / 'curve-worker.js').read_text(encoding='utf8')])
    # User inputs are never added here. Only build-time, trusted local content is included.
    return ('window.FitLabAssets='+json.dumps(data, ensure_ascii=False, separators=(',',':')).replace('<','\\u003c')+';\n').encode()

def assemble():
    template = (workspace / "index.tpl").read_bytes().decode("utf-8")
    return includes.sub(
        lambda marker: ((project.parent / 'pixel-field' if marker[1]=='activation.js' else workspace) / marker[1]).read_bytes().decode("utf-8"), template
    ).encode("utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sync", action="store_true", help="also refresh the Android asset")
    args = parser.parse_args()
    (workspace/'lab-assets.js').write_bytes(assets())
    content = assemble()
    (project / "ProGen3D_Fit_Lab_Animated.html").write_bytes(content)
    if args.sync:
        (project / "app/src/main/assets/workspace.html").write_bytes(content)
