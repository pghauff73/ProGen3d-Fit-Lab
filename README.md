# ProGen3D Fit Lab

Fit Lab 1.5 refines visible chair edges, retries uncertain cameras, preserves thin sections and adds adaptive noise forecasts. Read the [accuracy report and replay instructions](android/ACCURACY-1.5.md) for component scores, validation and rollback.

Fit Lab 1.4 adds offline foreground selection for cluttered scenes, physical dimension checks, camera cross-checks for Bézier handles and Android device diagnostics. See [the measurements and limitations](android/FIELD-TESTS.md).

Fit Lab 1.3 adds subject correction, separate check photos, reference-square calibration and safer chair exports. Read the [capture guide](android/OBJECTS.md), [implementation plan](android/ACCURACY-PLAN.md) and [test results](android/ACCURACY.md).

Fit Lab 1.2 adds automatic object fitting, camera capture and a floating fit coach with voice, notes and production history. See the [object guide](android/OBJECTS.md) for the categories, capture angles, score and limits.

Fit Lab 1.1 adds a blue and white photo workspace, optional OpenAI project tools and prompt-to-PNG generation. Read the [connection guide and design prompts](docs/design/README.md) before sharing project data. Local fitting still works offline.

Fit Lab 1.0 adds a guided Android photo workflow, five fitting strategies, per-view diagnostics, an editable P3D chair grammar and keyframed Studio playback. Follow the [photo-to-motion guide](android/PHOTO-TO-GRAMMAR.md) for controls, results, export formats and limits. The existing offline activation key still works.

Fit Lab 0.9 requires a signed offline activation key on Android, in the browser and in standalone Pixel Field. Read the [activation and issuer guide](licensing/README.md).

Fit Lab 0.8 adds progressive path tracing, measured HDR calibration and material-specific RGB noise models. Open the [guide](docs/pixel-field/reference.md) and [two-page experiment report](docs/pixel-field/reference.pdf).

Fit Lab 0.7 adds a local noise predictor with held-out probability checks and a WebGL 2 studio for fitted chairs. Read the [study and rendering guide](docs/pixel-field/studio.md) or the [two-page results](docs/pixel-field/noise-study.pdf).

## Pixel Field and automatic chair fitting

Fit Lab 0.6.0 adds original-pixel measurements, signed multi-radius grids, ridge history and automatic 3D Bézier candidates to the Android and browser workspace. Open the [quick start, experiments and build instructions](docs/pixel-field/README.md) for the dining chair, clock and pedestal table. The ten-view chair improves on reserved points but loses accuracy when whole cameras are withheld. Review each proposal before saving.

This repository collects the `screen-array` CPU renderer and multi-image fitting tools from ProGen3D Fit Lab.

- Source and build instructions: [`screen-array/README.md`](screen-array/README.md)
- Implementation files, examples, and manifest: [`screen-array/`](screen-array/)
- Detailed algorithm: [screen-array CPU fitting and Fit Lab 0.4 integration](screen-array/docs/SCREEN_ARRAY_ALGORITHM_0.4.md)

The C++ target is built inside a compatible ProGen3D source checkout because it links ProGen3D grammar, lighting, image, and material infrastructure. This repository contains the screen-array-specific files, not a duplicate of the full application source tree.

## Connected pixels and boundary flow

In Android, open **Projects → Inspect connected pixels** to inspect original-resolution RGB links, walk a square one step, advance flow time, follow a seam or review a four-sided surface. The front-chair map reproduces 110,950 accepted 3×3 tiles and 226 regions. The desktop screen-array fitter can consume reviewed surface polygons from several views and score one shared P3D grammar. See the [walkthrough and validation](docs/connected-pixels/README.md).

## Match chair legs across views

In the Android app, choose **Match bundled chair legs** from Projects or Review. The Java matcher renders and scores 225 variations against the front and oblique photographs. Inspect the coloured overlays and the score for each view, then choose **Save fitted grammar (.p3d)** to export the unique winner. See the [Android instructions](android/README.md#match-the-bundled-chair-legs).

The [leg matcher](screen-array/leg-matcher/README.md) fits one four-leg grammar to multiple camera views. It scores linear-RGB distance only where the photograph and the depth-tested render identify the same physical leg. It rejects candidates that fail the declared coverage and silhouette gates, then selects the smallest remaining RGB sum.

The [algorithm and photographic results](screen-array/leg-matcher/ProGen3D_Leg_Matching.md) include the original front and oblique chair fit, a separate synthetic check from a new camera, and the [fitted ProGen3D grammar](screen-array/leg-matcher/native/Photo_Fitted_Chair_Legs.p3d).

## Android app

The [Android project](android/README.md) includes the paper-blue workspace, six-view chair fitting demonstration, and live calculation monitor. Open the `android/` directory in Android Studio for the build described in its README.

The [Android APK implementation plan](docs/ProGen3D_Fit_Lab_Android_APK_Implementation_Plan.pdf) covers the first device build, photographic project import, the native screen-array port, and iterative grammar writing.

The [Fit Lab 0.4 design record](docs/fit-lab-0.4/README.md) includes the later redesign, feature specification, screen-array patch research, end-to-end APK plan and available UI images.
