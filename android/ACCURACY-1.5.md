# ProGen3D Fit Lab 1.5.0 accuracy report

**Decision** — Prefer the revised chair search for a complete, upright dining chair. Reserve a separate camera before accepting any fit. For an object with ambiguous depth, a third oblique fitting view helped more than adding sections. The evidence supports improved image agreement on the cases below. Physical distances, unseen surfaces and performance across arbitrary object categories remain open.

The reference revision is `1392c13` (1.4). This is a development evaluation on one real dining chair, a separate Winthrop image atlas, synthetic shapes, a ten-camera curve study and simulated lights. These are different experiments. Do not pool their scores. The implementation, regression cases and numeric results are in [studies/1.5](studies/1.5).

## What changed in automatic fitting

1. Fit Lab keeps the fast foreground estimate for plain images and uses the bundled offline segmenter for difficult ones. In chair mode, an extra crop can recover a missing seat or attach a cast shadow. Reject large lower extensions when fewer than 15% of the added pixels reach above 58% image height, unless the initial mask ends early. Then track narrow, persistent colour bands attached to the chair, with paired edges and a continuity penalty. Other object categories do not get this chair prior. Existing user outlines and landmarks take precedence.
2. The original five strategies supply the initial chair. At 224 rows, sample visible foreground boundaries and match in both directions by outward raster normal. Interpolate each rendered sample on a projected mesh edge. Use damped least squares, robust distance weighting and a limit on each update. Fit the shared shape and vertical FOV jointly with separate fitting cameras. Fix seat width to remove the scale ambiguity. Give sparse visible leg samples up to 2.5 times the weight. Exclude marked occlusions.
3. Score a frozen proposal by 80% mean fitting overlap plus 20% weakest fitting overlap. Below 0.915, retry the current, tall and standard proportions over 24 azimuths, four inclinations and two finer angle steps. Re-estimate translation and distance for each start. Refine for up to 18 iterations. Keep the same six chair parts. Never move a check camera during this search.
4. Require a gain above 0.001 on the high-resolution score and the original 104-row mean. Allow up to two percentage points of per-view training loss. Allow up to three only when the weakest view improves by over five points and the average improves by over three. A reserved-view mean gain below 0.002 or any loss over 0.005 restores the first candidate. A proposal without a check remains unverified. A check used to veto a proposal is validation data. Use another untouched camera for an independent performance estimate.
5. General objects now also test one layer per measured image row up to 224. Merge identical neighbouring sections. Rank on fitted silhouettes with a penalty of 0.00008 per part. Prefer fewer parts within 0.0005 merit of the best. A calibrated square uses the existing 32 and 64 layer passes. All general-object checks remain outside ranking. Save and re-parse the grammar before scoring. A mesh can fit silhouettes and still fill an unseen hole.

## Photograph results

Use intersection over union (IoU) of the projected mask and manual visible polygon. Measure at 168 × 224 pixels. Raster depth assigns a pixel to the nearest visible part. Remove body overlap from labelled legs. Edge miss averages the two directional means of nearest boundary distances. P95 pools both directions within a view. All summaries weight photographs equally. A single evaluation pixel spans about 5.7 source pixels. The image grid limits interpretation of small changes.

| Metric over eight fitting photographs | 1.4 | 1.5 |
|---|---:|---:|
| Automatic mask IoU | 88.62% | 90.44% |
| Whole projected chair IoU | 79.31% | 89.08% |
| Weakest projected chair | 74.03% | 82.31% |
| Seat and back together | 82.80% | 91.55% |
| Visible legs together | 14.72% | 47.77% |
| Weakest visible legs | 3.11% | 22.72% |
| Mean edge miss | 3.62 px | 1.47 px |
| Largest per-view P95 | 17.00 px | 7.28 px |

Two four-photo runs used views 1, 3, 6, 8 and 2, 4, 5, 7 respectively. All eight images informed development. Their hand traces were used for evaluation. The original four alone progressed from 81.16% to 88.64% whole IoU and 17.90% to 46.26% visible-leg IoU. The second group went from 77.46% to 89.52% and 11.54% to 49.28%. The mean, worst and edge targets set for the first group were met. View 5 still recovers just 22.72% leg IoU. The new masks lost overlap in views 2, 5 and 8. Inspect each lower contour.

**Component experiment.** Holding the first group's 1.4 masks fixed gave whole IoU of 81.16% at the start, 81.33% with shape only, 84.50% with camera only, 87.80% with a joint fit and 87.71% with the leg weighting. Weighting raised leg overlap from 44.49% to 46.35% with a small whole-object tradeoff. On the second group's old masks, the retry reached 90.65% whole and 54.40% leg overlap, above the new default's 89.52% and 49.28%. Try **Automatic · 1.4 masks** if leg recovery follows shadows. Avoid choosing the best per-photo method from the evaluation labels.

**Uncertainty.** Translate all the manual regions together by each of the nine offsets in a 3 × 3 pixel window, including zero. Every view improved in every position. The smallest paired gains were 4.58 percentage points for the whole, 0.93 for the body and 6.78 for legs. This stress test probes registration sensitivity only. It cannot establish repeatability across annotators, subjects or lighting. Use a second trace and cluster future confidence intervals by physical object.

## Checks outside the fitting images

Both frozen four-view models were applied to cropped rear photographs 9 and 10. Each transfer retained its estimated lens and dimensions. Fit only five camera variables to eight and five annotated foot and mount locations respectively. Do not fit to the rear masks. On the four transfers, average overlap rose from 48.96% to 66.99% overall, 49.84% to 66.77% on the body and 17.61% to 46.18% on the legs. Body overlap is the cleaner transfer check because leg annotations guided registration. These are two photos of one chair, with correlated results.

| Frozen model | View 9 whole | View 10 whole | Landmark RMS, view 9 / 10 in source px |
|---|---:|---:|---:|
| First four, 1.4 | 56.78% | 56.17% | 39.5 / 33.4 |
| First four, 1.5 | 69.54% | 61.31% | 28.6 / 40.1 |
| Second four, 1.4 | 42.22% | 40.66% | 69.7 / 22.9 |
| Second four, 1.5 | 71.25% | 65.87% | 24.1 / 29.2 |

Landmark error rose for both models on view 10. Neither rear photograph reaches 75% whole overlap. Cropping, camera roll, lens distortion, seat construction and offsets between visible fabric and the estimated leg centres remain plausible sources. New lenses of 71.21° and 70.31° are fitted parameters. Their agreement cannot certify the actual camera FOV.

In a separate controlled trial, six synthetic chairs had four fitting cameras and two withheld poses each. Start with the default chair, perturbed fitting poses and the correct initial lens. Mean withheld IoU went from 77.39% to 96.97%, with all 12 checks improving and a minimum of 92.52%. The generator and fitter share the same shape family. Changing check pixels in the unit test leaves the fitted parameters unchanged and an adverse check restores the seed.

## General objects and camera calibration

Ten analytic silhouettes exercise a carton, can, bottle, lamp, timber frame, taper, hourglass, thin shelves, handle and offset assembly. Use 0° and 90° for fitting, then repeat with 45° added. Evaluate the exported and parsed geometry against the same untouched 30° and 60° projections, normalized by each target's silhouette height and horizontal centre. This tests shape given known angles. Real camera registration and surface detail are separate problems.

| Method | Two fit views, novel mean | Three fit views, novel mean | Mean parts |
|---|---:|---:|---:|
| Original pass | 95.42% | 98.57% | 14.7 |
| Additional native rows | 95.98% | 99.14% | 17.0 |

With only two equal-width rectangular silhouettes, the can and a box tie. The simpler box gives 72.88% novel IoU on the can. Adding 45° identifies the round profile and raises it to 100%. With three fitting views the weakest case was the handle at 94.60%. Extra sections cost complexity. The bottle increased from 11 to 23 for a 0.27 point gain. Prefer the shorter description when real annotation uncertainty exceeds that difference. These results do not establish manufacturing tolerances.

For reference-square capture, the shared lens solution now limits one camera's influence by weighting its joint orthogonality and equal-length residuals, starting from a median per-view solution. At least four fitting squares are needed for the robust pass. A manual lens remains fixed. The seeded experiment uses 200 six-view scenes per condition with independent Gaussian corner errors in a 224 px image. Errors are absolute vertical FOV in degrees.

| Normal / first view jitter | 1.4 mean / P95 | 1.5 mean / P95 |
|---|---:|---:|
| 0.2 / 0.2 px | 0.40 / 0.94 | 0.40 / 0.97 |
| 0.5 / 0.5 px | 0.92 / 2.57 | 0.91 / 2.33 |
| 0.2 / 2.0 px | 2.50 / 8.10 | 0.41 / 1.14 |
| 0.5 / 3.0 px | 4.74 / 15.36 | 1.10 / 3.06 |

The last original mean excludes three failed estimates. The revised pass had no failures. The slight clean-case P95 increase rules out claiming uniform improvement.

## Pixel Field, materials and lighting

The adaptive stencil learns two constrained weights per activity band. Combine the eight-neighbour average with the directional and axial departures from that average. The training, interval calibration and central check regions have two-pixel gaps. No centre value enters its prediction. Spatial dependence persists across neighbouring sites. **Directional · 1.4** restores the earlier predictor. The signed X correction and raw ridges remain separately accessible.

* Across 149 Winthrop sites, mean per-site luma RMS fell from 2.2515 to 2.0198 encoded levels. Every site improved. Brier error for absolute error over five fell from 0.0481 to 0.0376. Coverage rose from 87.13% to 87.35% for nominal 90% intervals. Use those intervals as estimates. The patches share source photographs and contain texture.
* On 24 generated straight edges with a fixed seven-level jitter amplitude, increasing the patch from 5 × 5 to 17 × 17 reduced normal RMS from 0.077 to 0.029 px and angle RMS from 3.21° to 0.45°. No misses occurred. Use smaller windows near corners and curved intersections. The test has a known smooth transition.
* The optional material fit compares constrained variance lines with solutions that omit one patch per channel. It uses a trimmed error in predicted linear RGB standard deviation. Across two reserved sites per material, piping RMS improved from 0.002405 to 0.001787. Upholstery moved from 0.000690 to 0.000702 and timber from 0.000434 to 0.000643. Leave it off by default. These figures describe spatial residuals, including texture.
* Studio accepts repeated neutral-card readings. Five channel medians versus one reading reduced linear RGB RMS from 0.02985 to 0.00379 with one contaminated reading, and from 0.00553 to 0.00379 in the clean trial. Each condition simulates 200 five-reading sets and four separate swatches. The reference is the ideal card response for a fixed known cast. Real reflectance, roughness, illumination and camera response remain entangled.

## Multi-camera Bézier decision

The curve solver holds end points and locked curves fixed. Require three distinct camera centres, then test a proposed internal handle displacement against each omitted fitting camera. The conservative pass requires at least 0.005 px improvement per fold and more than 0.025 px in the mean. Separate check cameras still gate promotion. A failed proposal remains a draft and the original or previously verified geometry remains available.

The synthetic withheld curve RMS went from 1.331 to 0.035 px. On the ten real camera folds, the untouched seed averaged 2.023 px, unrestricted editing 2.819 px, previous consensus 2.038 px and tighter consensus 2.029 px. The conservative rule reduced the damage. It still failed to beat the original. **Retain the original curves** for this example. A lower residual on individual sampled points did not predict transfer to a different camera.

## Reproduction and rollback

Use Node 24, Python 3 with Pillow, NumPy, SciPy, Playwright and Chromium. Run from the checkout root. Set `CHROMIUM` to the Chromium binary. The supplied measurement archive contains masks, cameras, hand traces and the study files. The original kitchen photo ZIP remains private. The JSON suffices to replay scoring without the photographs.

```bash
d=android/studies/1.5
ev=/path/to/extracted/study/evidence
node "$d/parts.cjs" "$ev" room control refined extra
node "$d/sensitivity.cjs" "$ev"
python3 "$d/rear.py" "$ev"
node android/tests/precision.test.mjs --measure
python3 "$d/objects.py"
node "$d/lens.mjs"
node "$d/photometry.mjs"
node pixel-field/study-noise.mjs --adaptive
node pixel-field/study-material.mjs --robust
node screen-array/tests/consensus.mjs
bash tests/fit-lab.sh
```

To rebuild the photo inputs, use `python3 android/studies/1.5/chair.py Chairphotos.zip NEW_EVIDENCE refined` and repeat with `extra`. For the original runs use labels `room` and `control` followed by the 1.4 workspace HTML as the fourth argument. Keep the original ZIP ordering. For the older consensus column, run the original consensus test at revision `1392c13`. See [Android build instructions](README.md) for the native dependencies, reference-only switch and device tests. The fitting workflow works offline after activation. Optional AI features require a connection.

Export the project before upgrading. Keep approved results separate from candidates. To reproduce old chair behaviour, choose **Automatic · 1.4 masks** and clear **Refine visible chair edges and cameras** before refitting. For a complete rollback use the archived 1.4 HTML and backup, or build a separate checkout with `git worktree add ../FitLab-1.4 1392c13`. Android can block a downgrade or a different signing certificate. Do not remove an installation containing unexported work. Keep the previous APK and keys separately.

## Evidence needed next

1. Capture two additional chairs of different construction, an asymmetric handled object, a reflective object and a transparent one. Include a real scale reference and reserve separate width, depth and foot-spacing measurements. Repeat with a second operator for uncertainty.
2. Use fixed intrinsics, a square in each full view and independent check cameras. Separate camera roll and radial distortion from backrest curvature. Repeat leg and body scoring with independent traces and compare errors per object.
3. Record registered exposures, a grey and colour chart, a chrome sphere and a bracketed light probe. Test on a changed lighting direction. Estimate repeat-frame noise separately from fabric texture. Recalibrate interval coverage on separate images.
4. Exercise signed upgrade, project restoration, camera return, offline voice, heat, memory, latency and GPU fallback on target Android hardware. A successful build alone cannot validate those paths.

Stop tuning on this small set. New evidence is needed to choose between close alternatives, determine actual physical error and test whether extra geometry generalizes.
