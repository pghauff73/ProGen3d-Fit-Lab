# ProGen3D chair-leg matching by minimum visual distance sum

## The decision

Fit **one four-leg grammar to all fit views**. Each leg has a persistent physical ID. For each candidate grammar value `t`, render the full chair from each fixed camera. Count colour error only at image pixels where the annotated and rendered frontmost surfaces are the **same leg**. Disqualify candidates that fail the predeclared leg coverage or silhouette criteria. The winner is the qualifying visited state with the smallest **sum of Euclidean linear-RGB distances**. Return *no match* when no state qualifies or when the fit views supply no usable leg pixels.

The output is the selected grammar state, its four 3D legs in chair coordinates, all indistinguishable visited minima, per-view/per-leg evidence and a separate check-view evaluation. Keep the geometry of a rejected proposal for diagnosis. It must never be reported as an accepted reconstruction.

## 1. Define the shared grammar and physical references

Use Y up and +Z toward the front. Fix the origin on the floor on the chair's centre plane. For this model, IDs 1–4 are FL (−X,+Z), FR (+X,+Z), RL (−X,−Z) and RR (+X,−Z). These signs identify sides of the model, so a rear photograph reverses screen-left and screen-right. For the archived chair the physical scale is relative to the front-foot spacing. A measured length or calibrated rig is needed to convert to millimetres.

For each leg define its mount centre **A**, foot-cap centre **F**, mount and foot radii, and a material ID. Begin with a tapered circular leg. At axial coordinate u from foot to mount its centre is F + u(A − F), radius (1 − u)rFoot + u rMount, for 0 ≤ u ≤ 1. Render the end caps. A representative symmetric family has mounts at (sx·a, h, sz·b) and foot XZ coordinates (sx·(a+dx), sz·(b+dz)); sx and sz are the signs in the ID table. If front and rear legs differ, use separate front/rear depths, widths, radii or splay. Bilateral symmetry mirrors X about the ZY plane. Only impose a square stance, common length, or front/rear symmetry when supported by evidence.

Require positive radii, feasible splay, contact with the floor, and a mount inside the underside/socket of the base. Keep the occluding base in the render even during a leg-only fit. With a sloped, perpendicular foot cap the lowest point is generally on the rim. Constrain that rim to the floor, or explicitly model a horizontal foot pad when indicated. The mount hidden behind the seat is latent: the first visible wood pixel gives an occlusion constraint and a shaft direction, not an exact 3D junction.

The scalar `t` can drive a grammar rule such as dx(t) and dz(t), or index a declared table of full parameter vectors. Record the actual values. In a multidimensional search, one coordinate walk changes one parameter or a declared coupled group at a time. Every view receives the same resulting vertices and leg IDs.

## 2. Build fixed observations from each photograph

1. Save original width, height, orientation, crop and any resampling transform. Store coordinates in full-image pixels, x right and y down. Choose fit and check views in advance. On this chair the front and oblique views expose four labelled feet; the side and back annotations each identify two.
2. Record the visible bottom tip, an upper visible shaft point, and several positions on each outer leg edge. Record whether a landmark is the cap centre, a rim extremum, a centreline sample, or a seat–shaft intersection. Use the same definition on the rendered leg. The contact shadow is a separate feature.
3. If a mask must be estimated, seed the shaft between its tip and emergence from the base. Collect original 4-neighbour RGB comparisons. Smoothly connected failed comparisons along the sides suggest boundaries; the boundary marks may touch diagonally. Fit thick side curves to measured marks and limit the shaft to the space between them. Use local wood colour, continuity, bilateral priors and changing width as cues. A bright streak within the wood or a shadow beside it can otherwise become a false outer edge. Keep competing traces or allow a manual correction.
4. Produce a fixed integer target-ID map T and a fixed validity mask V for every view. Label visible leg pixels by physical ID. Keep known nonleg pixels valid as negative evidence. Exclude uncertain boundaries, indistinguishable ownership, unannotated image regions and unusable pixels from both target and render scoring. If an occluding chair surface is identifiable, its visible surface is known nonleg for this score. A leg rendered through that known surface should incur spill. A leg hidden behind another leg contributes no target pixels at that location.
5. Freeze T, V, the original photo and each view's weight before walking the grammar. Four unlabelled leg/view pairs in the archived annotations remain unknown; they do not establish that a leg is absent. A valid all-background region supplies negative evidence when the rendered model puts a leg there. A view excluded altogether supplies neither positive nor negative evidence.

### Observation landmarks from this chair

| Physical leg | Front (x, y) | 35° view (x, y) | Back (x, y) | Left side (x, y) |
|---|---:|---:|---:|---:|
| FL | (146, 1088) | (448, 1086) | — | (1076, 1261) |
| FR | (847, 1080) | (1013, 990) | — | — |
| RL | (253, 894) | (201, 898) | (856, 1143) | (350, 1250) |
| RR | (748, 891) | (645, 840) | (235, 1133) | — |

These are the distal endpoints of manually marked, visible leg polylines. A dash means that the archive has no labelled tip for that leg/view pair. The physical-ID convention and the source digests are recorded in `chair_tip_observations.json`.

## 3. Initialize cameras and tip identity

Preserve original aspect and camera principal point. A vertical field of view gives fy = H / [2 tan(FOVy/2)] for a pinhole image of height H. For square pixels fx = fy in source-pixel units. Apply the recorded crop and resize to the intrinsics. A chair's fraction of the frame helps initialize distance; it cannot identify focal length and distance separately.

Use front/oblique/back/side labels to initialize several azimuth hypotheses. Use foot spacing, triangle orientation of noncollinear foot tips, the apparent base width, shaft directions and silhouette area to refine elevation, radius and framing. For a calibrated camera with centre C and known floor, a true floor-contact landmark backprojects along world ray d to C − (Cy/dy)d at Y=0. Use this only for a positive ray distance and a ray sufficiently far from parallel to the floor. An apparent rim extremum or an occluded tip may not be a valid floor observation.

For unordered tips, enumerate plausible *one-to-one* assignments between observed tips and visible physical IDs. Permit missing feet and spurious observations. Prune using projected tip uncertainty, projected shaft direction and the base end of the leg. Retain nearly tied front/rear assignments until another view or a labelled appearance boundary separates them. Avoid assigning legs by horizontal screen order. Never allow every pixel to choose whichever wood-coloured leg minimizes its error. Freeze an identity hypothesis for a whole walk and report unresolved alternatives.

Fix the scale and camera gauge. Fit a small set of camera hypotheses using landmarks and at least one elevated, off-floor feature when available. Freeze the selected cameras for each grammar walk. If camera refinement is essential, use an outer loop with the current geometry fixed, start a new logged walk, and retain held-out landmarks. In the prior two-view, eight-tip experiment the best FOV on a six-point test grid moved from 27° to 35° when footprint depth was freed. Treat 27° as an initialization assumption for these photos.

## 4. Render what is actually visible

Evaluate `G(t)` once. For each view produce aligned linear RGB R, depth Z and integer frontmost surface ID P. Rasterize the seat, base, arms, other legs and any known occluders into the same depth test. Update ID, colour and depth on the same winning fragment. A rear leg covered by a front leg must disappear behind it. All legs may share one wood material and still require four distinct owner IDs.

Keep lighting, material parameters, response curve, exposure, sampling and cameras fixed during the geometry walk. Transform 8-bit sRGB channels c to x = c/255, then x/12.92 for x ≤ 0.04045 and ((x+0.055)/1.055)^2.4 otherwise. Do not decode a buffer that is already linear a second time. For an antialiased production renderer either score colour and ownership per sub-sample and accumulate, or compare fixed interior pixels with a separate edge pass. Averaging surface ID numbers during downsampling destroys identity. Use nearest labels for single-sample comparisons.

## 5. Score each candidate

For view v and leg ℓ on its valid pixels, define M = {T = ℓ}, Q(t) = {P(t) = ℓ}, and A = M ∩ Q. Define the **visual distance sum**:

$$
S(t)=\sum_{v\in\mathrm{fit}} w_v\sum_{\ell=1}^4
\sum_{p\in A_{v\ell}(t)}
\sqrt{(I_{v,R}(p)-R_{v,R}(p;t))^2+(I_{v,G}(p)-R_{v,G}(p;t))^2+(I_{v,B}(p)-R_{v,B}(p;t))^2}.
$$

The default is w = 1 for every view. If view balancing is required, declare fixed positive weights, for example inverse original annotated area per view, and report the raw unweighted numbers too. When comparing different sample resolutions, report each result at its own resolution. Dividing each candidate's sum by its matched-pixel count changes the optimization criterion.

For every physical leg record matches m = |A|, misses n = |M − Q| and spill s = |Q − M|. Compute coverage m/(m+n) and intersection-over-union m/(m+n+s) when their denominators are positive. A target labelled FL rendered as RL contributes one FL miss and one RL spill, even if both appear the same colour. Compute per-view labelled totals and also report the leg-union silhouette IoU; the latter alone cannot detect an ID swap.

**Canonical selection.** Declare per-view and per-visible-leg minimum coverage and IoU before fitting. For an ID with zero target pixels on a fully annotated valid domain, enforce the declared maximum unexpected spill. Skip undefined ratios, preserve the negative evidence and require some matched RGB evidence across the fit set. A visible target with zero matches fails. Among feasible visited candidates take the minimum S(t). Return all exact ties and use the first visited tied candidate as the deterministic representative. Optionally report a separate set of near ties within a declared tolerance. The canonical selector uses exact equality of the accumulated scores. If none qualifies, retain the best diagnostic projection and the failed criteria alongside a `no_match` decision.

**Search guidance.** A useful exploration cost is J(t) = S(t) + Σv wv [λm n + λs s], summed over legs. For bounded linear RGB, √3 is the maximum Euclidean pixel distance and is a convenient example value for each penalty. It guides search through infeasible states and exposes shrinkage. It is a different objective from the final qualifying minimum.

| Example for one leg with 100 target pixels | Coverage | Raw RGB sum | Decision at coverage ≥0.95 and IoU ≥0.95 |
|---|---:|---:|---|
| 4 exact-colour matches, 96 misses, no spill | 0.04 | 0.00 | Rejected |
| 96 matches, each at distance 0.030, 4 misses, no spill | 0.96 | 2.88 | Eligible |
| 100 matches, each at distance 0.032, no misses or spill | 1.00 | 3.20 | Eligible |

The second row wins the specified RGB minimum. The third wins J with λm = √3. This difference is why the algorithm retains both numbers. Thresholds still allow a limited trade between lost area and raw colour error; report support alongside every winner.

## 6. Walk the grammar

```text
prepare immutable fit views, check views, IDs, cameras and lighting
declare feasible parameter bounds, hard gates, near-tie tolerance and budget
for each plausible leg/camera initialization:
    for each proposed state in a coarse grid or a multistart walk:
        evaluate the shared grammar once
        for each fit view:
            render the entire model to RGB, depth and frontmost ID
            score RGB where valid and targetID == renderID in {1,2,3,4}
            count matched, missing and spill for every leg
        cache the state, per-view measurements and proposal score
    keep distinct promising states and rescore finer neighbours
apply the declared gates to the complete final evaluated set at one resolution
choose the eligible state with the lowest raw RGB distance sum
if no state qualifies: return no_match, failed gates and diagnostic candidates
evaluate the chosen frozen state in check views and export results
```

For a scalar `t` with a small finite domain, evaluate every permitted value. This gives the global minimum on that grid. When the parameter space is larger, use a bounded multistart walk. Test ± steps in splay, length, mount location and taper, retaining multiple basins, including candidates near feasibility. Shrink steps when neither direction improves guidance. Around a finalist, estimate the projected foot motion caused by the next step; choose a fine step that moves the tip or side edge by roughly a pixel or less. Verify neighbouring states explicitly at the original resolution. A coarse grid can miss a narrow feasible basin; a local walk certifies only the best feasible state it evaluated.

For large photos, score the complete known leg region, including surrounding valid negative space where spill could occur. Reuse depth-independent camera rays and fit-view observations. A box cropped from the current render alone changes the scoring domain and can erase misses or spill. For multiresolution search freeze a mask pyramid, transform intrinsics consistently, and keep an explicit shortlist for final-resolution verification. Label the resolution and whether the final pass covered the whole grid or a shortlist.

## 7. Return a result the next grammar stage can use

Export each leg's ID, cap centres, endpoint radii, length, splay, material and coordinate units. Also export selected `t`, parameter bounds and search resolution, the assumed camera intrinsics and extrinsics, visibility, raw RGB sum, missed and spilled areas, per-leg IoU/coverage, tip reprojection residuals where defined, and near-tied alternatives. Store diagnostic reasons for failure. A limb may be observed through only a short shaft segment; flag its hidden mount and length as weakly constrained. Use an independently posed view or known dimensions to verify the geometry before using it as a camera calibration or metric measurement.

Report candidates that tie because of raster quantization, repeated wood colour, bilateral symmetry or occlusion. If colour and silhouette are insufficient to choose between two geometries, another visible tip, a top-of-shaft sample, independently calibrated camera, or observed width along the shaft supplies targeted evidence.

## 8. Results on the supplied photographs

The reference implementation evaluated **all 225** combinations of two horizontal splay offsets, foot radius and mount radius at the original front and oblique image resolutions. For this test, `t` is the zero-based row in that parameter grid. The feet were fixed at X = ±0.500, Z = ±0.709, with the floor at Y = 0 and mount height fixed at 0.550. The splay parameters displaced the mounts inward from that fixed footprint. Both cameras used the archived 27° vertical FOV assumption. One matte wood colour and a fixed light were used for every candidate.

The fixed scoring band begins at original y = 770 in both views. Its weak labels use wood/background colour separation and manually chosen ownership boundaries; a narrow uncertain region at the front/rear overlap is excluded. The mount and seat are above this band. Both photos contributed to fitting. The preset gate required each view to reach 75% coverage and 0.65 labelled IoU, and each visible leg to reach 40% coverage and 0.35 IoU.

| Candidate | Raw RGB sum | Front coverage / IoU | Oblique coverage / IoU | Decision |
|---|---:|---:|---:|---|
| Initial state 0 | 7,391.55 | 0.472 / 0.361 | 0.494 / 0.419 | Failed coverage |
| Selected state 102 | **9,921.16** | **0.888 / 0.867** | **0.751 / 0.723** | Lowest eligible sum |
| Penalty-minimizing state 103 | 11,385.48 | 0.939 / 0.899 | 0.819 / 0.780 | Eligible; higher raw sum |

Sixteen states qualified. State 102 uniquely minimized the raw sum over the grid, with 36,054 matched front pixels and 28,341 oblique pixels. The oblique rear-left leg was the weakest, with 0.453 coverage and 0.393 IoU. The oblique aggregate just clears the 0.75 coverage gate. As a sensitivity check on the already scored grid, requiring 0.80 aggregate coverage instead chooses state 103. The original gates and primary result remain recorded.

State 102 gives dx = 0.160, dz = 0.110, rFoot = 0.0325 and rMount = 0.0350 in units of front-foot spacing. Its cap centres are (±0.500, 0.0110, ±0.709), its mounts are (±0.340, 0.550, ±0.599), and its modelled axis length is 0.5729. The front IDs take positive Z; the left IDs take negative X. The end radii and splay values were searched; the absolute footprint and mount height were fixed assumptions. The score measures visible wood in the annotated band, so the inferred hidden mounts have no independent photographic verification.

![Observed and rendered leg outlines at the fitted state on the original chair.](Chair_Leg_Photo_Fit.png)

### Controlled recovery and failure checks

In a separate synthetic recovery test, a continuous splay parameter of 0.613 and two tapered radii generated the chair. The search evaluated 228 distinct parameter combinations; 29 passed every gate. Its minimum was t = 0.609375 with foot radius 0.040 and mount radius 0.051. A third camera, excluded from fitting, improved from 0.512 to 0.984 labelled leg IoU. The sample renders and targets used the same reference renderer. The synthetic `t` scale and the photographic grid row `t=102` belong to different grammars.

The tests cover swapped identical-colour legs, a shrinking perfect-colour region, hidden legs, exclusion pixels, a wrong wood colour under identical geometry, an empty set of eligible states, unordered and spurious tips, tied assignments, and slanted cap/seat depth ordering. The correspondence replay associated ten shuffled observations with the archived front, oblique and side poses. Those poses were fitted using the labelled observations; the replay verifies consistency.

## 9. Run the reference and native paths

From this directory, install the dependencies, verify the recorded results and generate a small three-view example stack.

```sh
python -m pip install -r requirements.txt
python -m unittest discover -s . -p 'test*.py'
python check_results.py
python make_stack_example.py
python score_render_stack.py _generated/example_stack/manifest.json --out _generated/leg_scores.json
python demo.py
python photofit.py
python check_results.py --replay _generated
```

The [photographic inputs](photofit_inputs.json) specify the camera assumptions, relative units, masks, grid and gates. The [archived results](photofit_results.json) record all 225 original-resolution candidate decisions and costs. The full replay exports the per-leg measurements for each candidate. The [tip observations](chair_tip_observations.json) preserve the physical IDs, original-resolution coordinates, missing observations, image digests and camera provenance. The [correspondence algorithm](correspondence.py) ranks one-to-one assignments and allows both missing and spurious feet.

For another scene, start from the manifest generated in `_generated/example_stack/`. Each fit or check view supplies a photograph, a fixed integer target-ID raster and an optional validity mask. Each visited state supplies a rendered colour image and owner-ID raster for that camera. The scorer accepts 8-bit sRGB photos, linear floating-point NPY colour arrays, and integer PNG or NPY IDs. It evaluates check views only after choosing the fit state.

The [native frame exporter](native/README.md) writes the stable owner of the depth-winning fragment beside its linear RGB value. The [photo P3D](native/Photo_Fitted_Chair_Legs.p3d) and [separate synthetic P3D](native/Fitted_Chair_Legs.p3d) use spatial object names LegFL, LegFR, LegRL and LegRR for IDs 1 through 4. Other scene objects still occlude these legs. The [material sidecar](native/Photo_Fitted_Chair_Legs.material.json) records the exact numerical appearance parameters. The photographic and synthetic tables above use the Python reference renderer. Evaluate any native colour/shading differences against exported native frames before comparing scores.
