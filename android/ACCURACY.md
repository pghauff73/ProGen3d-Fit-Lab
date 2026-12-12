# Fit Lab 1.3 · Accuracy and verification

For the latest comparison, see [Fit Lab 1.4 field tests](FIELD-TESTS.md).

The largest gains came from correcting the subject and allowing the camera to point slightly away from the chair centre. A model can fit a selected patch very well while losing much of the object. Use the overlay and a photograph reserved for checking before approving a revision.

## Four views of the dining chair

Images 1, 3, 6 and 8 from the same kitchen series used in the 1.2 audit were evaluated against the same hand-drawn body and leg polygons. We used intersection over union (IoU), the area common to two silhouettes divided by their combined area. Each image has equal weight. The mask and projection comparisons use a 168 × 224 raster. The internal fitting score uses 78 × 104. These are four photographs of one object. All four views informed the geometry, and the annotations are approximate.

| Workflow | Mask vs hand trace | Model vs working mask | Model vs hand trace |
| --- | ---: | ---: | ---: |
| 1.2 original room, automatic | 24.5% | 36.4% | 32.6% |
| 1.3 original room, automatic | 24.5% | Paused | Paused |
| 1.3 subject taps only | 53.5% | 75.6% | 50.2% |
| 1.3 subject and background taps | 74.1% | 69.8% | 79.0% |
| 1.3 revised taps | 84.4% | 71.7% | 74.2% |
| 1.2 prepared cutouts | 91.5% | 74.1% | 73.0% |
| 1.3 same cutouts | 91.5% | 85.8% | 82.6% |

On identical prepared cutouts the mean two-way boundary distance fell from **5.72 to 2.74 working pixels**. Mean per-image 95th percentile distance fell from 19.23 to 8.10 pixels. We use the foreground pixels with a background neighbour in the four cardinal directions. For each boundary point find the nearest point on the other boundary. Average the two directional means for each photo, then average the four photos. The per-photo percentile uses both sets of distances pooled. The [boundary table](studies/1.3/boundary.csv) and [replay script](studies/1.3/boundary.mjs) include each run.

See [per-view data](studies/1.3/chair-scores.csv). The two tap passes used different point locations. Each pass used four to five initial positive taps per view followed by extra subject and background taps on the room photos. These were human choices. Their effect varies. On the revised pass the first view fell to 55.8% projected agreement even as the mean mask improved. Check the weakest projection after every change.

Unassisted room segmentation still has the same low overlap. Fit Lab now stops for foreground review instead of automatically producing the misleading chair. Prepared inputs isolate the camera and geometry changes. The revised search includes wider lens trials, optical-axis translation, vertical targeting, and alternating camera and shape refinement. The prepared run selected 58° vertical field of view. This is a model estimate, with no external camera calibration. Lowest projection agreement in the four prepared views was 79.4%. The earlier baseline used commit 18624e2.

## Controls and failure cases

- A box of width 0.6, height 1 and depth 0.2 scored 100% on its front view with inferred depth 0.405. A perpendicular fitting photo recovered 0.2. A separate 45° image gave 97.9% check overlap. A deliberately incompatible check lowered the score and blocked approval without changing geometry. A 500 mm height produced an OBJ 0.5 units tall and a P3D marked in metres.
- A width of 40 pixels in an 85° box view, with front width 96 and height 160, gives depth 0.25 if labelled 90°. Entering 85° yields approximately 0.1985. The rectangular correction uses D = (w − W |cos θ|) / |sin θ|. The orthographic method still depends on accurate orientation.
- Box and cylinder can match the same front and side outlines. Their 45° projected widths differ, giving only about 70.7% mutual overlap. The app suggests a diagonal check. A user-supplied check should be a genuinely new photo. Exact file duplicates can be detected by hash. Re-encoded or near-identical photos may pass this test.
- The optional square recovered a 55° vertical FOV from exact synthetic projections. The camera and volume tests exclude a third photograph, even when its mask is changed. A simulated camera test covered capture, cancellation, stream shutdown and permission denial. No real device calibration was available.
- In the clock and pedestal-table examples, automatic masks overlapped manual outlines by 65.7% and 15.9% despite respective fit scores of 97.3% and 100%. Both now request foreground verification and are excluded from general fit history while uncertain.
- In the ten-camera chair study, ordinary check-point error improved from 1.97 to 1.84 px. Leaving out each camera in turn increased mean error from 2.02 to 2.82 px, with deterioration in all ten. The original remains the safer default. A curve revision needs measured gains on separate cameras to enter a chair export. The 0.025 px guard band is a review policy. It carries no measured precision guarantee.
- Native screen-array rendered the standard chair export with all six expected part IDs. P3D and OBJ checks cover the base geometry. Optional surface trim and material maps have separate outputs. A matching silhouette cannot resolve all hidden geometry.

## Verification and remaining work

Run `bash tests/fit-lab.sh` with the documented Chromium, Playwright and native dependencies. Set `FITLAB_SCREEN_ARRAY_BIN` to include the CPU renderer checks. The evidence unit and browser tests cover calibration, changed check masks, duplicate exclusion, manual corrections, draft scoring, approval invalidation and scale. Run the Android build and lint tasks in the [Android guide](README.md). The native and reference builds need separate build directories.

See the [plan](ACCURACY-PLAN.md) for the remaining field trials. Real device permissions, interrupted capture, speech, sustained performance and thermal behaviour remain unverified. Live API calls were excluded. This study establishes neither a population accuracy rate nor a fabrication tolerance.
