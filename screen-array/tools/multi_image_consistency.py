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


def run_multiview_fov_sweep(screen_array, hypotheses, leg_model, material, views,
                            view_paths, fov_min, fov_max, fov_step, env,
                            candidate_ranges=None, silhouette_weight=1.0,
                            complexity_weight=0.01, pose_rgb_weight=0.01,
                            fine_step=None):
    batch_views = []
    expected = {}
    for view in views:
        image, score_mask, occlusion_mask = view_paths[view['name']]
        use_pose_search = view.get('camera_search') and view.get('role', 'fit') == 'fit'
        search = view.get('camera_search', {}) if use_pose_search else {}
        batch_view = {
            'name': view['name'], 'role': view.get('role', 'fit'), 'image': str(image),
            'camera': view['camera'], 'score_mask': str(score_mask) if score_mask else '',
            'occlusion_mask': str(occlusion_mask) if occlusion_mask else '',
            'leg_landmarks': view.get('leg_landmarks', []),
        }
        if use_pose_search:
            batch_view['camera_search'] = search
        batch_views.append(batch_view)
        pose_count = int(search.get('pose_count', 0)) if use_pose_search else 1
        for hypothesis in hypotheses:
            expected[(hypothesis['name'], view['name'])] = pose_count
    with tempfile.TemporaryDirectory(prefix='screen-array-batch-') as temporary_directory:
        manifest_path = Path(temporary_directory) / 'batch.json'
        batch_document = {
            'mesh': str(leg_model), 'material': material, 'dt': 1, 'dimensions': 2,
            'seed': 1, 'threshold': 0,
            'fov': {'min': fov_min, 'max': fov_max, 'step': fov_step},
            'score_policy': {'silhouette_weight': silhouette_weight,
                             'complexity_weight': complexity_weight,
                             'pose_rgb_weight': pose_rgb_weight},
            'search_schedule': ({'minimum_fov': fov_min, 'maximum_fov': fov_max,
                                 'coarse_step': fov_step, 'fine_step': fine_step}
                                if fine_step is not None else None),
            'candidates': [], 'views': batch_views,
        }
        for hypothesis in hypotheses:
            candidate_min, candidate_max, candidate_step = (
                candidate_ranges[hypothesis['name']] if candidate_ranges else
                (fov_min, fov_max, fov_step))
            batch_document['candidates'].append({
                'name': hypothesis['name'], 'scene': str(hypothesis['scene']),
                'complexity': hypothesis['complexity'] if hypothesis['complexity'] is not None else -1,
                'fov': {'min': candidate_min, 'max': candidate_max, 'step': candidate_step},
            })
        manifest_path.write_text(json.dumps(batch_document, indent=2))
        command = [str(screen_array), '--batch-manifest', str(manifest_path)]
        process = subprocess.run(command, text=True, capture_output=True, check=True, env=env)
    results = {}
    native_selection = None
    current_candidate = None
    current_view = None
    for line in process.stdout.splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if row.get('type') == 'batchSelection':
            native_selection = row.get('ranked', [])
            continue
        if 'batchCandidate' in row and 'batchView' in row:
            current_candidate = row['batchCandidate']
            current_view = row['batchView']
            continue
        if (current_candidate, current_view) not in expected:
            raise RuntimeError('screen-array batch returned a result before candidate/view markers')
        fov = round(float(row['cameraModel']['verticalFovDegrees']), 5)
        pose_index = int(row.get('cameraPoseIndex', 0))
        results[(current_candidate, current_view, fov, pose_index)] = row
    if fine_step is None:
        for hypothesis in hypotheses:
            candidate_min, candidate_max, candidate_step = (
                candidate_ranges[hypothesis['name']] if candidate_ranges else
                (fov_min, fov_max, fov_step))
            fov_count = int(math.floor((candidate_max - candidate_min) / candidate_step + 1e-10)) + 1
            for view in views:
                pose_count = expected[(hypothesis['name'], view['name'])]
                count = sum(key[0] == hypothesis['name'] and key[1] == view['name'] for key in results)
                if count != fov_count * pose_count:
                    raise RuntimeError(f'Expected {fov_count * pose_count} rows for {hypothesis["name"]}/{view["name"]}; got {count}')
    if not native_selection:
        raise RuntimeError('screen-array did not return a native candidate ranking')
    return results, native_selection


def camera_landmark_reprojection(camera_eye, camera_lookat, width, height, fov, landmarks):
    eye = [float(x) for x in camera_eye]
    look = [float(x) for x in camera_lookat]
    forward = [look[i] - eye[i] for i in range(3)]
    length = math.sqrt(sum(value * value for value in forward))
    if length <= 1e-12:
        return {'status': 'degenerate-camera-pose', 'used': 0, 'ignored': len(landmarks)}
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
    focal = height / (2 * math.tan(math.radians(fov) / 2))
    residuals, ignored = [], 0
    for landmark in landmarks:
        if landmark.get('occluded', False) or not landmark.get('visible', True):
            ignored += 1
            continue
        relative = [float(landmark['world'][i]) - eye[i] for i in range(3)]
        depth = sum(relative[i] * forward[i] for i in range(3))
        if depth <= 1e-6:
            ignored += 1
            continue
        x = width / 2 + focal * sum(relative[i] * right[i] for i in range(3)) / depth
        y = height / 2 - focal * sum(relative[i] * up[i] for i in range(3)) / depth
        target = landmark['pixel']
        residuals.append(math.hypot(x - float(target[0]), y - float(target[1])))
    if not residuals:
        return {'status': 'no-visible-landmarks', 'used': 0, 'ignored': ignored}
    return {'status': 'measured', 'used': len(residuals), 'ignored': ignored,
            'reprojectionRmsPixels': math.sqrt(sum(x * x for x in residuals) / len(residuals)),
            'reprojectionMedianPixels': statistics.median(residuals)}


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
    parser.add_argument('--pose-rgb-weight', type=float, default=0.05,
                        help='Small RGB tie-break weight when selecting a per-view camera-helix pose')
    parser.add_argument('--max-view-rgb-error', type=float, default=0.35,
                        help='Flag a shared-light fit when any fit view exceeds this mean linear-RGB distance')
    parser.add_argument('--complexity-weight', type=float, default=0.002,
                        help='Penalty per active emitter in the shared light model')
    parser.add_argument('--env-registry', type=Path,
                        help='Optional SOR material registry path')
    args = parser.parse_args()
    if (args.camera_tolerance <= 0 or args.model_score_spread <= 0 or
            not 0 <= args.minimum_model_iou <= 1 or args.fov_min <= 0 or
            args.fov_max <= args.fov_min or args.fov_step <= 0 or
            args.silhouette_weight < 0 or args.complexity_weight < 0 or args.pose_rgb_weight < 0 or
            args.max_view_rgb_error <= 0):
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
        search = view.get('camera_search')
        if search:
            if int(search.get('pose_count', 0)) < 1 or float(search.get('camera_radius_start', 0)) <= 0:
                parser.error(f"view {view['name']} camera_search needs pose_count >= 1 and camera_radius_start > 0")
            if float(search.get('theta_step_degrees', 0)) == 0:
                parser.error(f"view {view['name']} camera_search theta_step_degrees must be nonzero")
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
    seen_names = set()
    for hypothesis in prepared_hypotheses:
        if hypothesis['name'] in seen_names:
            hypothesis['name'] = f"{hypothesis['name']}-{hypothesis['sha256'][:8]}"
        seen_names.add(hypothesis['name'])
    if not prepared_hypotheses:
        parser.error('no shared-light hypotheses were supplied or generated')
    view_paths = {}
    for view in views:
        image = manifest_path(view['image'])
        score_mask = manifest_path(view['score_mask']) if view.get('score_mask') else None
        occlusion_mask = manifest_path(view['occlusion_mask']) if view.get('occlusion_mask') else None
        view_paths[view['name']] = (image, score_mask, occlusion_mask)

    rendered = {}
    native_candidate_scores = {}
    latest_native_ranking = []
    def render_hypothesis_sweep(hypotheses_to_render, minimum, maximum, step,
                                candidate_ranges=None, fine_step=None):
        batch_rows, native_ranking = run_multiview_fov_sweep(args.screen_array.resolve(), hypotheses_to_render,
            args.leg_model.resolve(), args.material, views, view_paths,
            minimum, maximum, step, command_env, candidate_ranges,
            args.silhouette_weight, args.complexity_weight, args.pose_rgb_weight,
            fine_step)
        latest_native_ranking.clear()
        latest_native_ranking.extend(native_ranking)
        by_name = {hypothesis['name']: hypothesis for hypothesis in hypotheses_to_render}
        by_view = {view['name']: view for view in views}
        for native_candidate in native_ranking:
            candidate_name = native_candidate['candidate']
            candidate_fov = round(float(native_candidate['fovDegrees']), 5)
            hypothesis = by_name[candidate_name]
            native_candidate_scores[(hypothesis['sha256'], candidate_fov)] = native_candidate
            for native_view in native_candidate['views']:
                view_name = native_view['name']
                row = native_view['metrics']
                pose_index = int(row.get('cameraPoseIndex', 0))
                view = by_view[view_name]
                _, score_mask, occlusion_mask = view_paths[view_name]
                row.update({'name': view_name, 'role': view.get('role', 'fit'),
                            'meanRgbError': row['mean_linear_rgb_error'],
                            'rgbPixelCoverage': row['rgb_pixel_coverage'],
                            'legLandmarkCount': len(view.get('leg_landmarks', [])),
                            'cameraPoseSource': 'camera_helix_search' if view.get('camera_search') and view.get('role', 'fit') == 'fit' else 'manifest_initial',
                            'occlusionMaskSource': str(occlusion_mask) if occlusion_mask else None,
                            'scoreMaskSource': str(score_mask) if score_mask else None})
                row['cameraPoseFitScore'] = native_view['poseScore']
                row['legPerspective'] = leg_perspective_measure(
                    {'eye': row['cameraEye'], 'lookat': row['cameraLookAt']},
                    *row['cameraModel']['imageSize'], view.get('leg_landmarks', []))
                rendered[(hypothesis['sha256'], view_name, candidate_fov, pose_index)] = row

    def evaluate_candidate(hypothesis, candidate_fov):
        rows = []
        for view in views:
            options = [row for (scene_hash, view_name, rendered_fov, _), row in rendered.items()
                       if scene_hash == hypothesis['sha256'] and view_name == view['name'] and
                       abs(rendered_fov - candidate_fov) < 1e-6]
            if not options:
                raise RuntimeError(f"Missing rendered candidate {candidate_fov} for view {view['name']}")
            rows.append(options[-1])
        active_lights = rows[0]['lightModel']['activeCount'] if rows else 0
        complexity = hypothesis['complexity']
        if complexity is None:
            complexity = active_lights
        native_score = native_candidate_scores.get((hypothesis['sha256'], round(candidate_fov, 5)))
        if native_score is None:
            raise RuntimeError(f"Missing native score for {hypothesis['name']} at FOV {candidate_fov}")
        score = {'score': native_score['score'],
                 'meanRgbError': native_score['meanRgbError'],
                 'meanFitSilhouetteIoU': native_score['meanFitSilhouetteIoU'],
                 'silhouetteLoss': native_score['silhouetteLoss'],
                 'complexityPenalty': native_score['complexityPenalty'],
                 'fitViewNames': [row['name'] for row in rows if row['role'] == 'fit'],
                 'nativeRank': native_score['rank']}
        return {'lightModelName': hypothesis['name'],
                'lightModelSha256': hypothesis['sha256'], 'scene': str(hypothesis['scene']),
                'fovDegrees': candidate_fov, 'complexity': complexity,
                'activeEmitterCount': active_lights, 'score': score, 'views': rows}

    candidates = []
    fine_step = min(1.0, args.fov_step / 2.0)
    render_hypothesis_sweep(prepared_hypotheses, args.fov_min, args.fov_max,
                            args.fov_step, fine_step=fine_step)
    hypotheses_by_name = {item['name']: item for item in prepared_hypotheses}
    for native_candidate in latest_native_ranking:
        hypothesis = hypotheses_by_name[native_candidate['candidate']]
        candidates.append(evaluate_candidate(
            hypothesis, round(float(native_candidate['fovDegrees']), 5)))

    if not latest_native_ranking:
        raise RuntimeError('screen-array did not provide a final native ranking')
    best_native = latest_native_ranking[0]
    best_candidate = next((item for item in candidates
        if item['lightModelName'] == best_native['candidate'] and
        abs(item['fovDegrees'] - round(float(best_native['fovDegrees']), 5)) < 1e-6), None)
    if best_candidate is None:
        raise RuntimeError('Native best candidate/FOV is missing from the refined score table')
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
        if row['role'] == 'fit' and row['cameraPoseSource'] == 'manifest_initial':
            warnings.append({
                'code': 'CAMERA_POSE_ASSUMED', 'view': row['name'],
                'message': 'This fit view uses its supplied camera pose without camera-helix search.',
            })
        if (row['role'] == 'fit' and row['cameraPoseSource'] == 'camera_helix_search' and
                row['scoreMaskSource'] is None and not row.get('legLandmarkCount')):
            warnings.append({
                'code': 'CAMERA_POSE_WEAKLY_CONSTRAINED', 'view': row['name'],
                'message': 'Camera-helix candidates were selected without a target silhouette mask or visible landmarks; appearance alone may confound pose with lighting/material.',
            })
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
                'code': 'TARGET_SILHOUETTE_MASK_MISSING', 'view': row['name'],
                'message': 'No complete target silhouette score mask was supplied; silhouette fit quality cannot be assessed for this view.',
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

    high_rgb_error = [row for row in results
                      if row['role'] == 'fit' and row['meanRgbError'] > args.max_view_rgb_error]
    if high_rgb_error:
        warnings.append({
            'code': 'SHARED_LIGHT_MODEL_POOR_FIT',
            'message': 'At least one fit view has high linear-RGB residual under the selected shared light/material model; this may indicate mixed capture lighting, camera/material mismatch, or unsupported emitter geometry.',
            'maximumAllowedMeanLinearRgbError': args.max_view_rgb_error,
            'perViewMeanRgbError': {row['name']: row['meanRgbError'] for row in results if row['role'] == 'fit'},
        })

    global_focal = statistics.median(camera_values)
    ranked = []
    for native_item in latest_native_ranking:
        match = next((item for item in candidates
            if item['lightModelName'] == native_item['candidate'] and
            abs(item['fovDegrees'] - round(float(native_item['fovDegrees']), 5)) < 1e-6), None)
        if match is not None:
            ranked.append(match)
    if not ranked:
        raise RuntimeError('Native candidate ranking did not match any refined candidates')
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
            'cameraPolicy': 'one shared vertical FOV, centered principal point, zero lens distortion; per-image extrinsics supplied or searched on a manifest camera helix',
            'occlusionPolicy': 'exclude annotated occluded target pixels; screen-array depth buffer hides modeled rear geometry',
            'silhouettePolicy': 'score_mask denotes the silhouette of the complete rendered target geometry; it is not a leg-only mask',
        },
        'globalPerspective': {
            'verticalFovDegrees': best_candidate['fovDegrees'],
            'normalizedFocalLength': global_focal,
            'source': 'shared coarse-to-fine multi-view silhouette/RGB search',
            'perViewPoses': {row['name']: {
                'source': row['cameraPoseSource'], 'eye': row['cameraEye'],
                'lookAt': row['cameraLookAt'], 'selectedHelixIndex': row.get('cameraPoseIndex', 0),
                'poseFitScore': row.get('cameraPoseFitScore'),
                'landmarkReprojection': row.get('cameraLandmarkReprojection'),
            } for row in results},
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
