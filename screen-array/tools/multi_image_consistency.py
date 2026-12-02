#!/usr/bin/env python3
"""Fit shared perspective intrinsics and compare shared light grammars across views.

The screen-array C++ executable performs each perspective projection, z-buffer
visibility test, shading pass and per-view RGB/silhouette score. This driver
uses one grammar and one geometry file for every view, combines evidence, and
emits explicit perspective/light/leg consistency warnings.
"""
import argparse
import hashlib
import itertools
import json
import math
import re
import statistics
import subprocess
import tempfile
import shutil
from pathlib import Path


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def relative_spread(values):
    if not values:
        return 0.0
    center = statistics.median(values)
    return max(abs(value - center) for value in values) / max(abs(center), 1e-12)


def leg_perspective_measure(camera, width, height, landmarks):
    """Estimate normalized focal length from visible 3D-to-2D leg landmarks.

    Occluded landmarks are excluded. Camera orientation/translation and the
    shared chair-frame landmark positions are treated as fixed inputs; focal
    length is fitted by centered least squares, which removes principal point.
    """
    eye = [float(value) for value in camera['eye']]
    look = [float(value) for value in camera['lookat']]
    forward = [look[i] - eye[i] for i in range(3)]
    length = math.sqrt(sum(value * value for value in forward))
    forward = [value / length for value in forward]
    up_hint = [0.0, 0.0, 1.0] if abs(forward[1]) > 0.9999 else [0.0, 1.0, 0.0]
    right = [forward[1] * up_hint[2] - forward[2] * up_hint[1],
             forward[2] * up_hint[0] - forward[0] * up_hint[2],
             forward[0] * up_hint[1] - forward[1] * up_hint[0]]
    right_length = math.sqrt(sum(value * value for value in right))
    right = [value / right_length for value in right]
    up = [right[1] * forward[2] - right[2] * forward[1],
          right[2] * forward[0] - right[0] * forward[2],
          right[0] * forward[1] - right[1] * forward[0]]

    image_points, projected_rays, used, ignored = [], [], 0, 0
    for landmark in landmarks:
        if landmark.get('occluded', False) or not landmark.get('visible', True):
            ignored += 1
            continue
        point = landmark['world']
        relative = [float(point[i]) - eye[i] for i in range(3)]
        depth = sum(relative[i] * forward[i] for i in range(3))
        if depth <= 1e-6:
            ignored += 1
            continue
        ray_x = sum(relative[i] * right[i] for i in range(3)) / depth
        ray_y = -sum(relative[i] * up[i] for i in range(3)) / depth
        projected_rays.append([ray_x, ray_y])
        image_points.append([float(landmark['pixel'][0]), float(landmark['pixel'][1])])
        used += 1
    if used < 3:
        return {'status': 'insufficient-visible-leg-landmarks', 'used': used, 'ignored': ignored}

    mean_ray = [sum(row[axis] for row in projected_rays) / used for axis in range(2)]
    mean_pixel = [sum(row[axis] for row in image_points) / used for axis in range(2)]
    denominator = 0.0
    numerator = 0.0
    for ray, pixel in zip(projected_rays, image_points):
        for axis in range(2):
            centered_ray = ray[axis] - mean_ray[axis]
            centered_pixel = pixel[axis] - mean_pixel[axis]
            denominator += centered_ray * centered_ray
            numerator += centered_ray * centered_pixel
    if denominator <= 1e-14 or numerator <= 0:
        return {'status': 'degenerate-leg-landmark-configuration', 'used': used, 'ignored': ignored}
    focal_pixels = numerator / denominator
    residuals = []
    for ray, pixel in zip(projected_rays, image_points):
        predicted = [mean_pixel[axis] + focal_pixels * (ray[axis] - mean_ray[axis])
                     for axis in range(2)]
        residuals.append(math.hypot(predicted[0] - pixel[0], predicted[1] - pixel[1]))
    normalized_focal = focal_pixels / height
    return {
        'status': 'measured', 'used': used, 'ignored': ignored,
        'focalLengthPixels': focal_pixels, 'normalizedFocalLength': normalized_focal,
        'verticalFovDegrees': math.degrees(2 * math.atan(1 / (2 * normalized_focal))),
        'reprojectionRmsPixels': math.sqrt(sum(value * value for value in residuals) / len(residuals)),
    }


def run_view_fov_sweep(screen_array, scene, leg_model, material, view, image_path,
                       score_mask_path, occlusion_mask_path, fov_min, fov_max,
                       fov_step, env):
    camera = view['camera']
    command = [str(screen_array), str(scene), str(image_path), '1', '2', '1',
               'forward', '0', '--camera', *map(str, camera['eye']),
               *map(str, camera['lookat']), str(fov_min), '--mesh', str(leg_model),
               material]
    if score_mask_path:
        command.extend(['--score-mask', str(score_mask_path)])
    if occlusion_mask_path:
        command.extend(['--occlusion-mask', str(occlusion_mask_path)])
    command.extend(['--scores-only', '--fov-sweep', str(fov_min), str(fov_max), str(fov_step)])
    process = subprocess.run(command, text=True, capture_output=True, check=True, env=env)
    rows = [json.loads(line) for line in process.stdout.splitlines() if line.strip()]
    expected_count = int(math.floor((fov_max - fov_min) / fov_step + 1e-10)) + 1
    if len(rows) != expected_count:
        raise RuntimeError(f"Expected {expected_count} FOV rows for {view['name']}; got {len(rows)}")
    return {round(float(row['cameraModel']['verticalFovDegrees']), 5): row for row in rows}


def candidate_score(rows, complexity, silhouette_weight, complexity_weight):
    fit_rows = [row for row in rows if row['role'] == 'fit']
    if not fit_rows:
        raise ValueError('At least one view must have role=fit')
    rgb_pixels = sum(row['visual_distance_pixels'] for row in fit_rows)
    rgb_error = sum(row['visual_distance'] for row in fit_rows) / max(1, rgb_pixels)
    ious = [row['silhouette_iou'] for row in fit_rows if row['silhouette_iou'] is not None]
    mean_iou = statistics.mean(ious) if ious else None
    silhouette_loss = (1.0 - mean_iou) if mean_iou is not None else 0.0
    score = rgb_error + silhouette_weight * silhouette_loss + complexity_weight * complexity
    return {'score': score, 'meanRgbError': rgb_error,
            'meanFitSilhouetteIoU': mean_iou, 'silhouetteLoss': silhouette_loss,
            'complexityPenalty': complexity_weight * complexity,
            'fitViewNames': [row['name'] for row in fit_rows]}


def find_light_declaration(source, light_id):
    match = re.search(rf'\bLight\s*\(\s*{re.escape(light_id)}\b', source)
    if not match:
        raise ValueError(f'Could not find Light({light_id} ...) in candidate grammar')
    start = match.start()
    opening = source.find('(', start)
    depth = 0
    for index in range(opening, len(source)):
        if source[index] == '(':
            depth += 1
        elif source[index] == ')':
            depth -= 1
            if depth == 0:
                return start, index + 1
    raise ValueError(f'Unclosed Light({light_id} ...) declaration')


def replace_light_field(declaration, field_name, value):
    match = re.search(rf'\b{re.escape(field_name)}\s*\(', declaration)
    if not match:
        return declaration[:-1] + f' {field_name}({value}))'
    opening = declaration.find('(', match.start())
    depth = 0
    for end in range(opening, len(declaration)):
        if declaration[end] == '(':
            depth += 1
        elif declaration[end] == ')':
            depth -= 1
            if depth == 0:
                return declaration[:opening + 1] + str(value) + declaration[end:]
    raise ValueError(f'Could not parse Light field {field_name}')


def replace_light_intensity(declaration, unit, value):
    """Replace whichever photometric intensity field the light currently uses."""
    for existing_unit in ('lumens', 'candela', 'lux'):
        match = re.search(rf'\b{existing_unit}\s*\(', declaration)
        if match:
            opening = declaration.find('(', match.start())
            depth = 0
            for end in range(opening, len(declaration)):
                if declaration[end] == '(':
                    depth += 1
                elif declaration[end] == ')':
                    depth -= 1
                    if depth == 0:
                        declaration = declaration[:match.start()] + declaration[end + 1:]
                        break
            else:
                raise ValueError(f'Could not parse Light intensity field {existing_unit}')
    return replace_light_field(declaration, unit, value)


def generate_light_search_hypotheses(base_scene, specification, temporary_directory):
    """Expand bounded shared-light parameter grids into candidate grammars."""
    light_id = specification.get('light_id')
    if not light_id:
        raise ValueError('light_search requires light_id matching a Light declaration')
    intensity_units = specification.get('intensity_units', ['lumens'])
    if not isinstance(intensity_units, list):
        intensity_units = [intensity_units]
    if any(unit not in ('lumens', 'candela', 'lux') for unit in intensity_units):
        raise ValueError('light_search intensity_units must use lumens, candela, or lux')
    source = Path(base_scene).read_text()
    start, end = find_light_declaration(source, light_id)
    original_declaration = source[start:end]
    fields = {
        'type': specification.get('types', [None]),
        'position': specification.get('positions', [None]),
        'direction': specification.get('directions', [None]),
        'intensity': specification.get('intensities', specification.get('lumens', [None])),
        'intensity_unit': specification.get('intensity_units', ['lumens']),
        'color': specification.get('colors', [None]),
        'range': specification.get('ranges', [None]),
    }
    values = [fields[name] if isinstance(fields[name], list) else [fields[name]]
              for name in fields]
    candidate_count = math.prod(len(items) for items in values)
    limit = int(specification.get('max_candidates', 256))
    if limit < 1 or candidate_count < 1 or candidate_count > limit:
        raise ValueError(f'light_search expands to {candidate_count} candidates; configured limit is {limit}')

    result = []
    for combination in itertools.product(*values):
        declaration = original_declaration
        parameters = {}
        selected = dict(zip(fields, combination))
        for name, value in selected.items():
            if value is None:
                continue
            if isinstance(value, (list, tuple)):
                value_text = ' '.join(format(float(component), '.9g') for component in value)
            elif isinstance(value, (int, float)):
                value_text = format(float(value), '.9g')
            else:
                value_text = str(value)
            if name == 'intensity':
                continue
            if name == 'intensity_unit':
                intensity = selected.get('intensity')
                if intensity is not None:
                    declaration = replace_light_intensity(declaration, str(value), intensity)
                    parameters['intensityUnit'] = value
                    parameters['intensity'] = intensity
            else:
                declaration = replace_light_field(declaration, name, value_text)
                parameters[name] = value
        candidate_source = source[:start] + declaration + source[end:]
        digest = hashlib.sha256(candidate_source.encode()).hexdigest()
        candidate_path = Path(temporary_directory) / f'light-{digest[:16]}.p3d'
        candidate_path.write_text(candidate_source)
        result.append({'name': 'grid-' + digest[:12], 'scene': candidate_path,
                       'complexity': specification.get('complexity'),
                       'parameters': parameters, 'sha256': digest})
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', type=Path, required=True,
                        help='JSON with views and per-view perspective/camera observations')
    parser.add_argument('--screen-array', type=Path, required=True)
    parser.add_argument('--scene', type=Path, required=True,
                        help='Base scene grammar shared across every view')
    parser.add_argument('--leg-model', type=Path, required=True,
                        help='One shared triangle mesh containing the chair occluders and fitted legs')
    parser.add_argument('--material', default='SOR_ChairFabric')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--camera-tolerance', type=float, default=0.03,
                        help='Maximum relative normalized-focal disagreement before warning')
    parser.add_argument('--model-score-spread', '--leg-score-spread', dest='model_score_spread',
                        type=float, default=0.15,
                        help='Maximum per-view target-silhouette IoU range before warning')
    parser.add_argument('--minimum-model-iou', '--minimum-leg-iou', dest='minimum_model_iou',
                        type=float, default=0.50,
                        help='Minimum target-silhouette IoU in each fit/holdout view')
    parser.add_argument('--fov-min', type=float, default=20.0)
    parser.add_argument('--fov-max', type=float, default=80.0)
    parser.add_argument('--fov-step', type=float, default=5.0)
    parser.add_argument('--silhouette-weight', type=float, default=0.25)
    parser.add_argument('--complexity-weight', type=float, default=0.002,
                        help='Penalty per active emitter in the shared light model')
    parser.add_argument('--env-registry', type=Path,
                        help='Optional SOR material registry path')
    args = parser.parse_args()
    if (args.camera_tolerance <= 0 or args.model_score_spread <= 0 or
            not 0 <= args.minimum_model_iou <= 1 or args.fov_min <= 0 or
            args.fov_max <= args.fov_min or args.fov_step <= 0 or
            args.silhouette_weight < 0 or args.complexity_weight < 0):
        parser.error('camera and leg tolerances must be positive; minimum IoU must be in [0, 1]')

    manifest = json.loads(args.manifest.read_text())
    manifest_directory = args.manifest.resolve().parent

    def manifest_path(value):
        path = Path(value)
        return path.resolve() if path.is_absolute() else (manifest_directory / path).resolve()

    views = manifest.get('views', [])
    if len(views) < 2:
        parser.error('manifest must contain at least two views')
    names = [view.get('name') for view in views]
    if any(not name for name in names) or len(set(names)) != len(names):
        parser.error('every view must have a unique nonempty name')
    if not any(view.get('role', 'fit') == 'fit' for view in views):
        parser.error('manifest must include at least one view with role=fit')
    for view in views:
        camera = view.get('camera', {})
        if len(camera.get('eye', [])) != 3 or len(camera.get('lookat', [])) != 3:
            parser.error(f"view {view.get('name', '<unnamed>')} requires 3D camera eye and lookat positions")
        if any(not math.isfinite(float(value)) for value in camera['eye'] + camera['lookat']):
            parser.error(f"view {view['name']} camera coordinates must be finite")
        if math.dist(camera['eye'], camera['lookat']) <= 1e-9:
            parser.error(f"view {view['name']} camera eye and lookat must differ")
    leg_hash = sha256(args.leg_model)
    command_env = None
    if args.env_registry:
        import os
        command_env = dict(os.environ)
        command_env['PROGEN3D_SOR_MATTE_REGISTRY'] = str(args.env_registry.resolve())

    hypotheses = manifest.get('light_candidates', [])
    temporary_candidates = tempfile.TemporaryDirectory(prefix='progen3d-light-candidates-')
    if not hypotheses:
        hypotheses = [{'name': 'provided-shared-light-rig', 'scene': str(args.scene.resolve()), 'complexity': None}]
    search_specs = manifest.get('light_search', [])
    if isinstance(search_specs, dict):
        search_specs = [search_specs]
    for search_index, specification in enumerate(search_specs):
        base_scene = manifest_path(specification['scene']) if specification.get('scene') else args.scene.resolve()
        generated = generate_light_search_hypotheses(base_scene, specification,
                                                     temporary_candidates.name)
        for candidate in generated:
            candidate['name'] = f"{specification.get('name', f'light-grid-{search_index + 1}')}-{candidate['name']}"
            hypotheses.append(candidate)
    prepared_hypotheses = []
    for item in hypotheses:
        scene = manifest_path(item['scene']) if item.get('scene') else args.scene.resolve()
        prepared_hypotheses.append({
            'name': item.get('name', scene.stem), 'scene': scene,
            'complexity': item.get('complexity'), 'sha256': sha256(scene),
            'parameters': item.get('parameters', {}),
        })
    distinct_hypotheses = {}
    for hypothesis in prepared_hypotheses:
        distinct_hypotheses.setdefault(hypothesis['sha256'], hypothesis)
    prepared_hypotheses = list(distinct_hypotheses.values())
    if not prepared_hypotheses:
        parser.error('no shared-light hypotheses were supplied or generated')
    fov_candidates = []
    fov = args.fov_min
    while fov <= args.fov_max + 1e-9:
        fov_candidates.append(round(fov, 5))
        fov += args.fov_step
    fov_candidates = sorted(set(fov_candidates))

    view_paths = {}
    for view in views:
        image = manifest_path(view['image'])
        score_mask = manifest_path(view['score_mask']) if view.get('score_mask') else None
        occlusion_mask = manifest_path(view['occlusion_mask']) if view.get('occlusion_mask') else None
        view_paths[view['name']] = (image, score_mask, occlusion_mask)

    rendered = {}
    def render_hypothesis_sweep(hypothesis, minimum, maximum, step):
        for view in views:
            image, score_mask, occlusion_mask = view_paths[view['name']]
            sweep = run_view_fov_sweep(args.screen_array.resolve(), hypothesis['scene'],
                args.leg_model.resolve(), args.material, view, image, score_mask,
                occlusion_mask, minimum, maximum, step, command_env)
            for candidate_fov, row in sweep.items():
                row.update({'name': view['name'], 'role': view.get('role', 'fit'),
                            'meanRgbError': row['visual_distance'] / max(1, row['visual_distance_pixels']),
                            'legLandmarkCount': len(view.get('leg_landmarks', [])),
                            'occlusionMaskSource': str(occlusion_mask) if occlusion_mask else None,
                            'scoreMaskSource': str(score_mask) if score_mask else None})
                row['legPerspective'] = leg_perspective_measure(
                    view['camera'], *row['cameraModel']['imageSize'], view.get('leg_landmarks', []))
                rendered[(hypothesis['sha256'], view['name'], candidate_fov)] = row

    def evaluate_candidate(hypothesis, candidate_fov):
        rows = []
        for view in views:
            key = (hypothesis['sha256'], view['name'], candidate_fov)
            if key not in rendered:
                raise RuntimeError(f"Missing rendered candidate {candidate_fov} for view {view['name']}")
            rows.append(rendered[key])
        active_lights = rows[0]['lightModel']['activeCount'] if rows else 0
        complexity = hypothesis['complexity']
        if complexity is None:
            complexity = active_lights
        score = candidate_score(rows, complexity, args.silhouette_weight,
                                args.complexity_weight)
        return {'lightModelName': hypothesis['name'],
                'lightModelSha256': hypothesis['sha256'], 'scene': str(hypothesis['scene']),
                'fovDegrees': candidate_fov, 'complexity': complexity,
                'activeEmitterCount': active_lights, 'score': score, 'views': rows}

    candidates = []
    for hypothesis in prepared_hypotheses:
        render_hypothesis_sweep(hypothesis, args.fov_min, args.fov_max, args.fov_step)
        for candidate_fov in fov_candidates:
            candidates.append(evaluate_candidate(hypothesis, candidate_fov))

    # Refine the shared FOV around the best coarse estimate for each light family.
    fine_step = min(1.0, args.fov_step / 2.0)
    for hypothesis in prepared_hypotheses:
        family_candidates = [item for item in candidates if item['lightModelSha256'] == hypothesis['sha256']]
        family_best = min(family_candidates, key=lambda item: item['score']['score'])
        fine_min = max(args.fov_min, family_best['fovDegrees'] - args.fov_step)
        fine_max = min(args.fov_max, family_best['fovDegrees'] + args.fov_step)
        fine_count = int(math.floor((fine_max - fine_min) / fine_step + 1e-10)) + 1
        render_hypothesis_sweep(hypothesis, fine_min, fine_max, fine_step)
        fine_fovs = [round(fine_min + index * fine_step, 5) for index in range(fine_count)]
        for candidate_fov in fine_fovs:
            if args.fov_min <= candidate_fov <= args.fov_max and not any(
                    item['lightModelSha256'] == hypothesis['sha256'] and
                    abs(item['fovDegrees'] - candidate_fov) < 1e-8 for item in candidates):
                candidates.append(evaluate_candidate(hypothesis, candidate_fov))

    best_candidate = min(candidates, key=lambda item: item['score']['score'])
    selected_scene_hash = best_candidate['lightModelSha256']
    args.output.parent.mkdir(parents=True, exist_ok=True)
    selected_scene_path = args.output.with_name(args.output.stem + '.selected-light.p3d')
    shutil.copyfile(best_candidate['scene'], selected_scene_path)
    results = best_candidate['views']
    for row in results:
        row['sharedSceneGrammarSha256'] = selected_scene_hash
        row['sharedLegModelSha256'] = leg_hash

    warnings = []
    camera_values = [row['cameraModel']['normalizedFocalLength'] for row in results]

    leg_values = [row['legPerspective']['normalizedFocalLength'] for row in results
                  if row['legPerspective']['status'] == 'measured']
    if not leg_values:
        warnings.append({
            'code': 'CAMERA_INTRINSICS_UNVERIFIED',
            'message': 'No view provided enough visible, nondegenerate chair/leg landmarks to independently check the shared FOV; the reported FOV is selected by joint silhouette and RGB fit.',
        })
    for row in results:
        measure = row['legPerspective']
        if measure['status'] == 'measured':
            camera_focal = row['cameraModel']['normalizedFocalLength']
            disagreement = abs(measure['normalizedFocalLength'] - camera_focal) / camera_focal
            measure['cameraPerspectiveRelativeDisagreement'] = disagreement
            if disagreement > args.camera_tolerance:
                warnings.append({
                    'code': 'LEG_CAMERA_PERSPECTIVE_CONFLICT', 'view': row['name'],
                    'message': 'Visible leg correspondences imply a focal perspective inconsistent with this camera.',
                    'relativeDisagreement': disagreement,
                })
        elif row.get('legLandmarkCount', 0) > 0:
            warnings.append({
                'code': 'LEG_PERSPECTIVE_UNRESOLVED', 'view': row['name'],
                'message': 'Too few unoccluded leg landmarks or degenerate geometry to estimate perspective.',
                'measurement': measure,
            })
        if row['occlusionMaskSource'] is None:
            warnings.append({
                'code': 'OCCLUSION_ANNOTATION_MISSING', 'view': row['name'],
                'message': 'No target occlusion mask was supplied; only modeled depth-buffer occlusion was applied.',
            })
        if row['scoreMaskSource'] is None:
            warnings.append({
                'code': 'LEG_TARGET_MASK_MISSING', 'view': row['name'],
                'message': 'No annotated visible-leg score mask was supplied; leg fit quality cannot be assessed for this view.',
            })
    if leg_values and relative_spread(leg_values) > args.camera_tolerance:
        warnings.append({
            'code': 'CAMERA_INTRINSICS_CONFLICT',
            'message': 'Visible chair/leg landmarks do not support the shared FOV within tolerance.',
            'relativeNormalizedFocalSpread': relative_spread(leg_values),
            'globalNormalizedFocalLength': statistics.median(leg_values),
        })

    light_signatures = {json.dumps({'model': row['lightModel'], 'lights': row['lights']},
                                   sort_keys=True, separators=(',', ':')) for row in results}
    if len(light_signatures) != 1:
        warnings.append({
            'code': 'SHARED_LIGHT_MODEL_CONFLICT',
            'message': 'The per-view light definitions differ; a shared light model was not maintained.',
            'distinctDefinitions': len(light_signatures),
        })
    if len({row['sharedSceneGrammarSha256'] for row in results}) != 1:
        warnings.append({'code': 'SCENE_GRAMMAR_CONFLICT', 'message': 'Views were not scored with one scene grammar.'})
    if len({row['sharedLegModelSha256'] for row in results}) != 1:
        warnings.append({'code': 'LEG_MODEL_CONFLICT', 'message': 'Views were not scored with the same leg geometry model.'})

    silhouette_ious = [row['silhouette_iou'] for row in results if row['silhouette_iou'] is not None]
    if silhouette_ious:
        if min(silhouette_ious) < args.minimum_model_iou or max(silhouette_ious) - min(silhouette_ious) > args.model_score_spread:
            warnings.append({
                'code': 'SHARED_GEOMETRY_CROSS_VIEW_INCONSISTENCY',
                'message': 'The shared rendered geometry does not explain all supplied target silhouette masks consistently.',
                'perViewIoU': {row['name']: row['silhouette_iou'] for row in results},
                'minimumRequiredIoU': args.minimum_model_iou,
                'maximumAllowedIouRange': args.model_score_spread,
            })

    global_focal = statistics.median(camera_values)
    ranked = sorted(candidates, key=lambda item: item['score']['score'])
    near_best = [item for item in ranked if item['score']['score'] <=
                 ranked[0]['score']['score'] + max(1e-6, 0.02 * abs(ranked[0]['score']['score']))]
    if len(prepared_hypotheses) == 1:
        warnings.append({
            'code': 'LIGHT_MODEL_NOT_IDENTIFIED',
            'message': 'Only one shared light grammar was supplied; the light family was audited but not compared against alternatives.',
        })
    elif len({item['lightModelName'] for item in near_best}) > 1:
        near_best_types = {item['views'][0]['lightModel']['family'] for item in near_best}
        warnings.append({
            'code': 'LIGHT_TYPE_AMBIGUOUS' if len(near_best_types) > 1 else 'LIGHT_PARAMETERS_AMBIGUOUS',
            'message': 'Multiple shared light hypotheses score within the configured near-best band.',
            'nearBestModels': [{'name': item['lightModelName'], 'family': item['views'][0]['lightModel']['family'],
                                'score': item['score']['score'], 'fovDegrees': item['fovDegrees']}
                               for item in near_best],
        })
    report = {
        'status': 'measured multi-image screen-array consistency audit',
        'modelPolicy': {
            'sharedSceneGrammarSha256': selected_scene_hash,
            'sharedLegModelSha256': leg_hash,
            'sharedLightDefinition': next(iter(light_signatures)) if len(light_signatures) == 1 else None,
            'selectedLightHypothesis': best_candidate['lightModelName'],
            'selectedLightHypothesisSha256': selected_scene_hash,
            'selectedSceneGrammar': str(selected_scene_path.resolve()),
            'selectedLightParameters': next((item['parameters'] for item in prepared_hypotheses
                                             if item['name'] == best_candidate['lightModelName']), {}),
            'lightHypothesisCount': len(prepared_hypotheses),
            'cameraProjection': 'perspective',
            'cameraPolicy': 'one shared vertical FOV, centered principal point, zero lens distortion; per-image extrinsic pose',
            'occlusionPolicy': 'exclude annotated occluded target pixels; screen-array depth buffer hides modeled rear geometry',
            'silhouettePolicy': 'score_mask denotes the silhouette of the complete rendered target geometry; it is not a leg-only mask',
        },
        'globalPerspective': {
            'verticalFovDegrees': best_candidate['fovDegrees'],
            'normalizedFocalLength': global_focal,
            'source': 'shared coarse-to-fine multi-view silhouette/RGB search',
            'landmarkDerivedVerticalFovMedian': statistics.median(
                [math.degrees(2 * math.atan(1 / (2 * value))) for value in leg_values]) if leg_values else None,
            'landmarkViewCount': len(leg_values),
        },
        'jointFitScore': best_candidate['score'],
        'candidateSummary': [{key: item[key] for key in
                              ('lightModelName', 'lightModelSha256', 'fovDegrees', 'complexity',
                               'activeEmitterCount', 'score')} for item in ranked],
        'views': results,
        'warnings': warnings,
    }
    args.output.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'output': str(args.output), 'selectedLightHypothesis': best_candidate['lightModelName'],
                      'jointFitScore': best_candidate['score'], 'globalPerspective': report['globalPerspective'],
                      'warnings': warnings}, indent=2))


if __name__ == '__main__':
    main()
