import base64
import json
import pathlib
import subprocess
import sys
import tempfile
import os

binary = os.environ['FITLAB_SCREEN_ARRAY_BIN']
src = pathlib.Path(__file__).resolve().parents[1] / 'app/src/main/assets/native-screen-array/materials.tsv'

def audit(request):
    with tempfile.TemporaryDirectory(prefix='fitlab04-validation-') as tmp:
        root = pathlib.Path(tmp)
        (root / 'chair.obj').write_text(request['mesh'])
        (root / 'scene.p3d').write_text('Start -> Light(FitKey type(Directional) direction(.4 -.7 -1) lux(800) shadow(off))\n')
        (root / 'materials.tsv').write_bytes(src.read_bytes())
        views = []
        def image(name, data):
            (root / name).write_bytes(base64.b64decode(data.split(',', 1)[1]))
            return name
        for i, row in enumerate(request['views']):
            view = {'name': f'view-{i}', 'role': row['role'], 'camera': row['camera'],
                    'image': image(f'{i}.jpg', row['photo']), 'score_mask': image(f'{i}.png', row['target'])}
            for key, field in (('excluded','occlusion_mask'), ('patchMask','patch_mask')):
                if key in row: view[field] = image(f'{i}-{key}.png', row[key])
            if row.get('landmarks'): view['leg_landmarks'] = row['landmarks']
            views.append(view)
        fov = request['fov']
        manifest = {'scene': 'scene.p3d', 'leg_model': 'chair.obj', 'env_registry': 'materials.tsv',
                    'material': 'SOR_ChairFabric', 'base_color': [.35,.3,.25], 'output': 'fit-report.json',
                    'fov': {'min': fov, 'max': fov + .01, 'step': .02, 'fine_step': .02},
                    'light_search': {'light_id':'FitKey','intensities':[600,1000],'intensity_units':'lux'}, 'views': views}
        patch = request.get('texture')
        if patch:
            patch = dict(patch)
            patch['image'] = image('appearance.png', patch.pop('pixels'))
            patch['enabled'] = False
            manifest['patch_texture'] = patch
        def run():
            (root / 'manifest.json').write_text(json.dumps(manifest))
            run = subprocess.run([binary, '--multi-image', 'manifest.json'], cwd=root,
                                 capture_output=True, text=True)
            if run.returncode: raise ValueError(run.stderr)
            raw = (root / 'fit-report.json').read_text()
            return {'summary': json.loads(run.stdout), 'report': json.loads(raw), 'nativeRawReport': raw,
                    'grammar': (root / 'fit-report.selected-light.p3d').read_text()}
        baseline = run()
        result = dict(baseline, jobId=request['jobId'])
        if patch:
            (root / 'locked-light.p3d').write_text(baseline['grammar'])
            manifest['scene'] = 'locked-light.p3d'
            manifest.pop('light_search')
            fixed = run()
            patch['enabled'] = True
            textured = run()
            reports = [fixed, textured]
            eligibility = [i for i,v in enumerate(request['views']) if v.get('sameFaceHoldout')]
            def validates(i):
                a,b=[report['report']['views'][i]['rendered_patch'] for report in reports]
                return (a['compared_pixels'] >= 32 and a['compared_pixels'] == b['compared_pixels']
                        and a['compared_pixels'] / a['eligible_pixels'] >= .35
                        and b['mean_linear_rgb_error'] < a['mean_linear_rgb_error'])
            validated = bool(eligibility) and all(validates(i) for i in eligibility)
            scoring = 'texture' if validated and request.get('scoreTexture') else 'albedo'
            if scoring=='texture': result.update(textured)
            result.update(fixedRawReport=fixed['nativeRawReport'], textureRawReport=textured['nativeRawReport'],
                          searchRawReport=baseline['nativeRawReport'], scoringMode=scoring, textureValidated=validated)
            for a,b in zip(fixed['report']['views'], textured['report']['views']):
                assert a['rendered_patch']['compared_pixels']==b['rendered_patch']['compared_pixels']
                assert a['silhouette_iou']==b['silhouette_iou']
        return result

if __name__ == '__main__':
    json.dump(audit(json.load(sys.stdin)),sys.stdout)
