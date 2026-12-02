"""Export one selected reference scene to native ProGen3D grammar, Y up and +Z front."""
import argparse
import json
from pathlib import Path
import sys

BASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE))
from render import default_scene


def number(value):
    return f'{value:.10f}'.rstrip('0').rstrip('.') or '0'


def group(values):
    return ' '.join(number(value) for value in values)


def grammar(legs, seat, header):
    names = {1: 'LegFL', 2: 'LegFR', 3: 'LegRL', 4: 'LegRR'}
    rules = [*header, '# World Y up, +Z front. Mesh positions are in the reference scene units.',
             '# Full scene includes the seat so it can occlude a leg.',
             'Start -> [ Object(id(Chair) name(Chair) class(ChairAssembly) taxonomy(Furniture Chair))',
             '    [ [ SeatSupport ] [ LegFL ] [ LegFR ] [ LegRL ] [ LegRR ] ] ]', '']
    size = [u - l for l, u in zip(seat.lo, seat.hi)]
    origin = [(seat.lo[0] + seat.hi[0]) / 2, seat.lo[1], (seat.lo[2] + seat.hi[2]) / 2]
    rules.extend(['SeatSupport -> [ Object(id(SeatSupport) name(SeatSupport) class(ChairBase) taxonomy(Furniture Chair Base))',
                  f'    [ T({group(origin)}) S({group(size)}) !I(Cube material(oatmealbeigeroughcloth) 1 1) ] ]', ''])
    for leg in legs:
        name = names[leg.leg_id]
        samples = group([*leg.foot, leg.foot_radius, *leg.attachment, leg.attachment_radius])
        rules.extend([f'{name} -> [ Object(id({name}) name({name}) class(ChairLeg) taxonomy(Furniture Chair Leg))',
                      f'    [ !I(TaperedSweep(samples({samples}) up(0 0 1) segments(32) cap(all)) material(amberwarmwood) 1 1) ] ]', ''])
    return '\n'.join(rules)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', choices=('synthetic','photo'), default='synthetic')
    parser.add_argument('--results', type=Path)
    parser.add_argument('--out', type=Path)
    args = parser.parse_args()
    here = Path(__file__).resolve().parent
    if args.source == 'synthetic':
        result = json.loads((args.results or BASE/'demo_results.json').read_text())
        p = result['training']['selected']['parameters']
        legs, seat = default_scene(splay_x=.152*p['t'], splay_z=.136*p['t'],
                                   foot_radius=p['foot_radius'], attachment_radius=p['attachment_radius'])
        header = [f"# Synthetic validation fixture, selected continuous t={p['t']:.10g}."]
        path = args.out or here/'Fitted_Chair_Legs.p3d'
    else:
        from photofit import scene_for
        result = json.loads((args.results or BASE/'photofit_results.json').read_text())
        config = json.loads((BASE/'photofit_inputs.json').read_text())
        native_res = result['higher_resolution']['1']
        p = native_res['selected']['parameters']
        albedo = result['fixed_linear_albedo']
        legs, seat = scene_for(p,config,tuple(albedo))
        header = [f"# Original front and oblique photo fit; t={native_res['selected_t']} is a finite table index.",
                  "# Front foot spacing = one relative unit. Original-resolution selected state.",
                  "# Fixed leg albedo in linear RGB: " + " ".join(map(str,albedo)),
                  "# See adjacent .material.json for the fixed albedo and reference lighting parameters."]
        path = args.out or here/'Photo_Fitted_Chair_Legs.p3d'
        path.parent.mkdir(parents=True,exist_ok=True)
        material = {'source':'Original chair photo fit, original resolution',
                    'selected_grid_index':native_res['selected_t'], 'parameters':p,
                    'base_color':albedo, 'seat_linear_albedo':list(seat.albedo),
                    'reference_lighting':config['material'],
                    'scope':'base_color is the native multi-image manifest field for a fixed linear RGB triple. It is global. The IDs distinguish leg material from seat in the per-leg reference. Native light/shading parity was not measured.'}
        path.with_suffix('.material.json').write_text(json.dumps(material,indent=2)+'\n', encoding='utf-8')
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(grammar(legs,seat,header), encoding='utf-8')
    print(path)
