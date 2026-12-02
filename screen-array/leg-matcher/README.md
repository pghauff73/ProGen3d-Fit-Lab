# Match a four-leg chair grammar to photographs

Choose the grammar state that minimizes the **sum of linear RGB distances on pixels owned by the same visible leg** across the fitting views. Every candidate must pass the fixed per-view and per-leg coverage and IoU thresholds. The search reports `no_match` when all candidates fail. The [complete algorithm and measured results](ProGen3D_Leg_Matching.md) give the equations, correspondence procedure, camera assumptions and scoring rules.

![Observed and fitted front and oblique chair legs](Chair_Leg_Photo_Fit.png)

| Original-size photo grid | Result |
|---|---:|
| Candidates tested / eligible | 225 / 16 |
| Selected grid index | 102 |
| Matched front + oblique pixels | 36,054 + 28,341 |
| Summed linear RGB distance | 9,921.158311 |
| Front coverage / labelled IoU | 0.888 / 0.867 |
| Oblique coverage / labelled IoU | 0.751 / 0.723 |

The two photographs share one geometry and both contributed to the fit. Their archived cameras assume a 27° vertical field of view. The “35°” label describes the oblique view, not its measured FOV. Scale is relative to front-foot spacing. The rear photograph has no archived camera pose. See the [camera and tip provenance](chair_tip_observations.json), [fixed photographic inputs and gates](photofit_inputs.json), and [reviewed grid results](photofit_results.json).

## Run the reproductions

From this directory, with Python 3.12 and the listed dependencies installed:

```sh
python -m pip install -r requirements.txt
python -m unittest discover -s . -p 'test*.py'
python check_results.py
python photofit.py
python demo.py
python check_results.py --replay _generated
```

The two experiments write detailed JSON tables and PNG overlays under `_generated/`. The committed photo result retains every original-resolution candidate's gate decision and both costs, plus the winning per-leg and per-view measurements. The 17 eligible candidates at quarter resolution belong to a separate preview. The [synthetic demonstration](Leg_Grammar_Walk.png) fits two simulated views and reserves a third for evaluation. Its continuous splay parameter and the photographic grid index use different parameterizations.

## Score exported RGB and owner maps

```sh
python make_stack_example.py
python score_render_stack.py _generated/example_stack/manifest.json --out _generated/leg_scores.json
```

Use the generated manifest as a template for another scene. For every state, provide colour and integer owner images rendered from the same camera. IDs 1–4 identify front-left, front-right, rear-left and rear-right. Keep the photo, target IDs and optional valid mask fixed across states. Each view is marked `fit` or `check`. The scorer opens a check view after it selects a feasible fit state.

The native screen-array exporter writes a linear RGB buffer and a depth-tested integer owner buffer for the named legs of a P3D scene. The [native command and buffer contract](native/README.md) show how to supply the camera, material and output directory. The [photo-fitted P3D](native/Photo_Fitted_Chair_Legs.p3d) and its [appearance parameters](native/Photo_Fitted_Chair_Legs.material.json) reproduce the selected geometry. The numbers in the table above come from the analytic Python renderer.

## Inspect the observations

The [marked tip plate](Chair_Leg_Tip_Observations.png) shows the archived tip coordinates on four source photographs. Run `python audit_tip_correspondence.py` to compare the shuffled tips with fixed camera projections. The [audit](tip_correspondence_audit.json) identifies which views have a usable camera pose. The [synthetic results](demo_results.json) also show why higher photographic coverage can outweigh a lower ungated RGB score.
