# ProGen3D Fit Lab for Android

Fit Lab 1.5 refines visible chair edges, retries uncertain cameras, preserves thin sections and adds adaptive noise forecasts. Read the [accuracy report and replay instructions](ACCURACY-1.5.md) for component scores, validation and rollback.

Fit Lab 1.4 adds offline foreground selection for cluttered scenes, physical dimension checks, camera cross-checks for Bézier handles and Android device diagnostics. See [the measurements and limitations](FIELD-TESTS.md).

Fit Lab 1.3 adds subject correction, separate check photos, reference-square calibration and safer chair exports. Read the [capture guide](OBJECTS.md), [implementation plan](ACCURACY-PLAN.md) and [test results](ACCURACY.md).

Fit Lab 1.2 adds automatic object fitting, camera capture and a floating fit coach with voice, notes and production history. See the [object guide](OBJECTS.md) for the categories, capture angles, score and limits.

Fit Lab 1.1 adds a blue and white photo workspace, optional OpenAI project tools and prompt-to-PNG generation. Read the [connection guide and design prompts](../docs/design/README.md) before sharing project data. Local fitting still works offline.

Fit Lab 1.0 adds a guided Android photo workflow, five fitting strategies, per-view diagnostics, an editable P3D chair grammar and keyframed Studio playback. Follow the [photo-to-motion guide](PHOTO-TO-GRAMMAR.md) for controls, results, export formats and limits. The existing offline activation key still works.

## Version 0.9.0

All APK variants and the browser workspace require an offline activation key. On a clean device the activation test checks that native tools are unavailable. Activate the app before running the full workspace instrumentation suite. See the [activation guide](../licensing/README.md).

## Version 0.8.0

Use **Rendering studio → Light** for HDR calibration and **Trace** for a path-traced reference. Open **Pixel Field → Material noise models** to compare surfaces and registered photo pairs. See the [guide and validation](../docs/pixel-field/reference.md).

## Version 0.7.0

Open **Pixel Field** for the predictive noise maps or **Rendering studio** for camera matching, PBR materials, HDR cubemaps, shadows and OpenEXR export. See the [controls, study and build steps](../docs/pixel-field/studio.md).

## Version 0.6.0

Run `python3 android/workspace/assemble.py --sync` from the repository root to refresh the standalone page and packaged assets. In Projects, choose a bundled study or add chair photos. Open **Pixel Field** in Photos or Patches and **Auto fit curves** in Photos or Result. The [workflow and validation report](../docs/pixel-field/README.md) explains camera roles, original-pixel reads, candidate comparison, export and rollback.

## Version 0.5.0

Version 0.5.0 adds the source-pixel workflow. Open **Projects → Inspect connected pixels** for the bundled chair or **Patches → Inspect original pixels** in a photo project. The workflow includes original-resolution tile grouping, the step walker, timed flow, curve and surface review, and desktop annotation export. See the [walkthrough, reproduction settings and experimental results](../docs/connected-pixels/README.md). The earlier [0.4.1 preview](dist/0.4.1/README.md) introduced the registered adjacent-pixel map.

## Version 0.4 chair projects

Fit Lab 0.4 opens on a saved Projects list. Create a chair project, add photographs, review their roles and outlines, fit the shared chair, and accept a revision. The Result tab shows the fitted chair in a bundled WebGL 2 PBR viewer with shadows, a photo overlay, per-view fit measurements and the native screen-array camera, light and warning reports. Exports include OBJ, P3D, project JSON and native JSON. The earlier studies are available through **Studies**.

The Patches tab links one named chair surface across photos using four ordered landmarks, an outline and exclusion region. **Compare patches** reports the registered photo RGB residual and shared 2D footprint. **Texture** can extract supported texels from at least two fit photos or import a PNG. It exposes offset U/V, width, height, rotation and edge repeat, plus a coverage map and per-texel source inspection. Accepting a texture creates a new revision. **Validate in screen-array** runs fixed-albedo and textured passes under the same selected light, camera, geometry and patch mask; an independent holdout showing the same face must improve before the texture is eligible for scoring. The exported bundle includes the accepted PNG and both native reports.

**Compare patches** also draws an adjacent-pixel visual distance map for the selected registered photo. Every valid pixel can connect to its left, right, upper, lower and four diagonal neighbors when their Euclidean linear RGB distance is strictly below the adjustable threshold. Connected regions follow transitive links. Cyan lines show closer pairs, amber lines show pairs near the threshold, and tapping the map reports a region's size and direct links. Excluded or out-of-patch pixels cannot connect. The threshold and per-view region counts are saved with the local patch comparison and exported in project JSON. This photo-domain diagnostic does not change the native whole-chair ranking.

The bundled chair sample has five generated views: three fit views, a same-face holdout and a rear holdout. It includes patch annotations so the complete workflow can be tried offline. These generated views are a functional fixture and do not establish accuracy on real chair photos. Real-source fitting, handset interaction, upgrade from an installed 0.3 APK and 16 KB page-size behaviour require physical-device evidence. The native audit scores re-encoded previews while Android retains immutable originals with hashes in app-private storage. A pixel-accurate original-resolution scoring path is still needed. The chair face model uses planar placement; shallow 3D surface-curvature search from the end-to-end plan is still outstanding.

The editable workspace is under `workspace/`. After editing, run `python workspace/assemble.py --sync` from this directory. The three.js WebGL bundle is generated from pinned dependencies by `npm_config_cache=/tmp/fitlab-npm-cache bash tools/build-viewer.sh`. The full [design and implementation record](../docs/fit-lab-0.4/README.md) includes the plans and images.

For a repeatable desktop smoke test with actual WebGL 2 and the C++ renderer, build the host `screen-array` executable from this checkout, then run `FITLAB_SCREEN_ARRAY_BIN=/absolute/path/to/screen-array node tests/project-browser.mjs`. Run `node tests/pixel-neighbors.test.mjs` for the eight-neighbor graph rules. The browser test exercises photo import, a saved five-view project, geometry fitting, native camera/light audit, same-face patch matching, the adjacent-pixel map, two-photo texture extraction, paired native validation, ZIP export and reload. It writes synthetic fixture bundles to `/tmp` and updates the synthetic 0.4 screenshots in the design record. Run the bundled Android instrumentation suite on an arm64 handset to verify the native APK separately.

This Android Studio project opens the bundled Fit Lab workspace in a local WebView. The chair, its six synthetic references, the perspective renderer, movable panels, keyboard and live event monitor run on device. Android’s document picker grants access to the chosen export file. The screen-array calculation in the workspace is a JavaScript reference implementation for the chair study.

Get the first debug APK, its SHA-256 and verification results in the [milestone 1 build folder](dist/m1/).

Version 0.2 adds an on-device multi-image screen-array sample. In **Controls**, choose **Run native fit sample**. The native engine fits two bundled synthetic views, evaluates a third holdout, and displays each view’s silhouette overlap and RGB error. Export its JSON report or selected lighting grammar with Android’s document picker. The sample should recover a 34° vertical field of view, an 800 lux directional light, and silhouette IoU 1.0 in all three views. The native run uses these bundled inputs. The existing six-view chair workspace remains available.

## Multi-photo patch matching

Open **Patches** from the bottom bar. **Load sample** demonstrates the workflow with three generated views. **Add photos** accepts up to eight images of the same chair surface through Android’s document picker.

1. Select the RGB reference. In every view, mark the same four landmarks around the patch in order. Start at the same physical corner.
2. Optionally trace the visible outline and one exclusion polygon per view. Choose **Holdout** for an independent comparison view. The reference is a fit view.
3. Choose **Compare patches**. Registered reference and selected views share a 48 × 48 grid. The residual map shows Euclidean linear RGB distance over comparable cells. Check coverage and the sample count alongside the mean.
4. Trace an independent outline in at least two fit photos to fit a shared four-arc Bézier footprint. The fit varies arm lengths, orientation, and corner handle ratios in normalized patch coordinates. Holdout outlines are scored after selection. Export the local patch JSON to retain annotations, fitted parameters, roles and measurements.

The current matching model uses planar projective registration and scores the oriented photo previews. Android downsamples and re-encodes these previews before scoring. Exposure and lighting changes can increase the RGB distance. A curved surface can invalidate the planar alignment. This workspace fits a 2D footprint. Surface curvature, calibrated texture fitting, native mesh reconstruction and photo-session persistence are future work. The native whole-chair screen-array audit keeps its existing metrics, warnings and export.

## Build and run

Use JDK 17, Android SDK Platform 35, Build Tools 34.0.0, Platform Tools, NDK 28.2.13676358 and CMake 3.22.1. Set `ANDROID_HOME` to the SDK. The Gradle 8.9 wrapper verifies its distribution checksum.

The native APK targets **arm64-v8a**. Build on Linux x86-64 with `bash`, `curl`, `make`, `perl`, `tar`, and `sha256sum`. Use a sibling `progen3d` checkout (tested at `56fa6c9`) or set `PROGEN3D_SOURCE_DIR` to its path. Install the GLM, Eigen, JsonCpp and libxml2 development headers (Debian package names `libglm-dev libeigen3-dev libjsoncpp-dev libxml2-dev`). If they live outside `/usr/include`, set `FITLAB_NATIVE_HEADERS` to the directory containing `glm/`, `eigen3/`, `jsoncpp/` and `libxml2/`.

From `android/`:

```sh
bash tools/build-native-crypto.sh
./gradlew :app:assembleDebug :app:lintDebug :app:assembleDebugAndroidTest
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n au.com.progen3d.fitlab/.FitLabActivity
```

The crypto script verifies the upstream OpenSSL archive before building the arm64 static library. Set `FITLAB_OPENSSL_DIR` to an override containing an Android arm64 `libcrypto.a` and its `include/` if needed. To build the JavaScript reference workspace for other ABIs or on a host without native dependencies, add `-PfitLabReferenceOnly` to the Gradle command.

The app supports Android 8.0 (API 26) and later with an up-to-date Android System WebView. The manifest requests INTERNET for optional OpenAI requests. WebView network loads stay blocked. The native connection only posts to OpenAI’s Responses and image generation endpoints after activation and session setup. The bundled fitting workspace runs offline.

## Match the bundled chair legs

Tap **Match bundled chair legs** on the Projects screen or the Review tab. The Java study compares 225 shared leg configurations against the bundled front and oblique photographs at their original resolution. It runs offline in both Android build variants. Close the dialog to return to the same project, or choose **Cancel fit** to stop the calculation.

The result gives the selected candidate, eligible count and sum of linear-RGB distances across same-leg pixels. The table reports coverage, intersection over union, missing and extra pixels for each view and each leg. The coloured leg regions show the evidence for the selected candidate. For a unique eligible winner, tap **Save fitted grammar (.p3d)** and choose a destination in the Android document picker. The saved grammar contains the shared seat and four labelled tapered legs for the selected parameters. The standalone browser workspace exposes this action only when its Android Java bridge is present.

To reproduce the Java fit on a desktop, run these commands from the repository root with a JDK and Python with Pillow installed. The photo regression decodes the same bundled images, checks every candidate against the Python reference and reports the selected leg pixels and silhouette overlap in both views.

```sh
android/tests/java/test-leg-score.sh
android/tests/java/run-chair-leg-photo.sh
```

## Device regression test

Connect an Android device or start an emulator, then run `./gradlew :app:connectedDebugAndroidTest`. The test opens the installed activity and waits for the six-view chair fit. It checks 144 view evaluations, a leg position of −0.28, a taper of 0.60 and silhouette IoU of 1.0. It changes the leg position to −0.27, checks the six recalculated views and compares the exported grammar with the text shown in the editor. A second test pauses the fit, steps by one view, inspects a pixel, docks the inspector at 55% opacity and enters a new parameter with the floating keyboard. On Android 10 and later, a third test terminates the renderer, checks that the activity offers a retry and opens a fresh workspace. On Android 15 and later, the suite also checks that the workspace stays inside the visible system bars. The native build runs the bundled multi-image fit through the WebView bridge and checks the 34° result and all three per-view scores. The export test supplies a destination to the Android Save document request. Use the system picker on a phone to check the provider, cancel and retry gestures separately.

## Contents and exports

- `app/src/main/assets/workspace.html` contains the complete interface, render engine and event instrumentation. It also runs directly in a browser.
- `app/src/main/java/au/com/progen3d/fitlab/FitLabActivity.java` creates the offline WebView and connects JSON or P3D export requests to the Android Save document picker. The app writes only to the document selected by the user.
- Drag the panel title to move, release it near the workspace perimeter to dock, and open the panel menu to change transparency. Select a parameter to type with the floating keyboard. Tap a screen-array pixel or a monitor event for its calculated values.

## Work on the interface

Edit the JavaScript, CSS and template under `workspace/`, including the paper theme in `paper.css` and the live event renderer in `electro.js`. From `android/`, run `python workspace/assemble.py --sync` to refresh the packaged asset and the standalone HTML preview. Every Android build checks the asset byte for byte against the editable sources. Running the assembler without `--sync` writes only the standalone preview.

## Optional desktop screen-array stream

On a desktop with a compatible C++ build, pipe the standard output of your existing `screen-array --scores-only` command into the following reader. Run the reader from the Android project root after assembling the workspace HTML:

```sh
python tools/native_stream.py --html ProGen3D_Fit_Lab_Animated.html --port 8765
```

The reader accepts one JSON record per input line and serves the UI at [http://127.0.0.1:8765/?native=1](http://127.0.0.1:8765/?native=1). It forwards compact camera, light and scoring data after each completed native row is flushed. The bundled JavaScript renderer supplies detailed traces in standalone mode.

For inside-the-loop native events, use a Fit Lab checkout at commit `daf03e9ee3016e4a3661114748a406abbdee6f86`. From its root, run `git apply --check /path/to/tools/screen-array-calculation-trace.patch` and then `git apply /path/to/tools/screen-array-calculation-trace.patch`. Overlay the patched `screen-array/` sources into a compatible parent ProGen3D checkout and rebuild using the Fit Lab [screen-array build instructions](https://github.com/pghauff73/ProGen3d-Fit-Lab/blob/daf03e9ee3016e4a3661114748a406abbdee6f86/screen-array/README.md). In the original renderer's shell environment, set `PROGEN3D_SCREEN_TRACE=stages` for stage events, `PROGEN3D_SCREEN_TRACE=X,Y` for an image pixel (such as `82,83` when in bounds), or `PROGEN3D_SCREEN_TRACE=all` for all instrumented samples. Use `--scores-only` or `--score-frame` and pipe the renderer's stdout into the reader above. Full-sample mode produces a large event stream. The bridge keeps a bounded recent history for interactive display. Build the original C++ engine separately in a compatible desktop ProGen3D checkout. Use `python tools/native_stream.py --help` for the reader's input and connection options.

See [native trace options and verification](tools/NATIVE_TRACE.md) for the exact Git blob, input examples, record fields and tests.
