# Fit Lab 0.6.0 · Pixel Field and shared 3D curves

See the [0.7 prediction study and HDR studio](studio.md) for the current workflow.

## Start with the chair

1. Open **Projects → Offline examples → Dining chair**. The ten camera poses and measured points are bundled. The first solve opens view 7. Use the selector to inspect view 6, where check error increases. **Show original** switches both the drawing and the P3D export.
2. Choose **Orbit 3D** to see the control cage over the chair. Drag or enter yaw and tilt. **3D handles** shows the two adjustable controls and fixed endpoints. Locks take effect on the next solve. **Stop** cancels work and preserves the previous candidate.
3. Select **Open sample** for a five-camera synthetic project with two holdouts, or **New chair project** to import up to eight images locally. Supply distinct camera orbits and set image roles in Review. Trace at least two fit outlines to estimate shape. Calibrate the base chair and check camera alignment before interpreting a small error.
4. Open **Pixel Field** from Photos or Patches. Select a view, then place a patch on an edge. Start with 9 × 9, detect a ridge and step along it. Save the trace to its source view. Repeat on other views. Keep uncertain and occluded measurements out of the calibration set.
5. Choose **Auto fit curves**. The worker proposes visible edge observations and associates nearby aligned traces with named chair edges. The original model and measurements remain intact. Review each camera, especially Holdout, before **Save candidate**. **Undo save** restores the preceding curve revision or the base model. Download the active grammar and control JSON at any time after a successful solve.

## Interpreting the scores

| Experiment | Original | Fitted | Evidence |
|---|---:|---:|---|
| Synthetic cubic, unseen fourth pose, RMS | 1.331 px | 0.035 px | Known controls and cameras |
| Dining chair, mean check distance | 1.965 px | 1.842 px | 1,589 reserved observations in ten familiar views |
| Dining chair, mean silhouette IoU | 95.373% | 95.335% | Native owner buffers under fixed poses |
| Dining chair, leave one camera out | 2.023 px | 2.819 px | Mean over ten withheld views, all observations in each view |

A camera contributes its own mean to each reported average. Nominal seat width sets the chair study's units. The initial geometry and correspondences were prepared using the supplied imagery. Withholding a camera from the handle update tests how well that update transfers, with those inputs fixed. Error increased for every withheld camera. Keep the original model for unfamiliar views while the transfer test remains weak. The tool never automatically accepts a revision.

The offline dining chair uses a curated 35-path model. User projects use 24 potential paths on a six-part chair template, with an initial projected search limited to ±6 working pixels. Correct the base camera or mask when alignment falls outside that range. The current export adds fitted sweeps and preserves the loft geometry. Joint lens calibration, variable-width surface deformation and arbitrary-object reconstruction remain separate problems. See [matching and depth checks](../../screen-array/bezier/README.md) for details.

## What stays with a photo

**Pixel Field** reads upright original pixels in small regions. A browser project retains its original File in IndexedDB. Android retrieves lossless tiles from the photo store through PixelStudyBridge. The preview locates a patch. Its resampled RGB does not drive the field. Project-wide automatic matching uses separate 360-pixel-high working images. Saved ridge points link that search to original coordinates.

The grid runs at 3, 5, 7, 9, 13 or 17 pixels per side. Choose area averaging, one to three signed radii, a local direction and a correction method. Each curved cell receives the sum of source colours multiplied by overlap area divided by total covered area. An N × N array yields (N−1)² aligned cells. Signed mean and median corrections operate on RGB before the distance norm. Local X points along the tangent. Upward local Y crosses it. Smooth corrected rows alone say little about signal recovery. Use separate test traverses to validate the correction. RGB contrast and the lower fitted surface use image units.

The optional fitlab-pixel-field/v1 record links grid settings and trace history to source identity, upright dimensions and revision. Import validates all records before mutation. Projects from 0.5 can open without this field. Older browser projects with only a preview require the original photo for new measurements. Original photos stay out of CSV, control JSON and P3D downloads. Export a measurement backup before clearing browser storage or uninstalling an app.

## Offline studies and sources

- [Dining chair](../../screen-array/examples/automatic-chair/) contains masked view thumbnails, annotated numerical inputs, two grammar outputs, check results, silhouettes and withheld-view scores.
- [Orange clock](../../screen-array/examples/orange-clock/) includes a local-time viewer, manual start time, optional alternating recorded ticks, case and lip scores, control points and an animated grammar. Audio starts with a user action and the frame closes on exit.
- [Pedestal table](../../screen-array/examples/pedestal-table/) contains the offline comparison viewer, 18 camera settings and scores, and an editable table grammar. The table and clock are prepared reconstruction examples. Project fitting currently assumes a chair.
- [C++ contour mapper](../../screen-array/examples/chair-contours/) includes variable-width ribbons, fabric residuals and calibrated synthetic fixtures. [Contour traverses](../../screen-array/examples/contour-traverses/) reconstructs the Winthrop tests from four existing WebPs. It exports 149 starts and compares two and three signed radii. The scripts document the additional Python dependencies.
- The chair thumbnails and clock and table studies derive from the supplied gallery material. Original room photos and videos are omitted. The source photographs and recordings retain their respective rights. See [Pixel Field sources](../../pixel-field/README.md), the bundled stb headers and the [Three.js license](../../screen-array/examples/LICENSE-three.txt).

## Build and test

Run from the repository root with Python 3.12, Node 24, JDK 17, CMake and a C++17 compiler.

```sh
python3 -m pip install pillow numpy playwright
python3 -m playwright install chromium
python3 android/workspace/assemble.py --sync
bash tests/fit-lab.sh
```

Open the generated **android/ProGen3D_Fit_Lab_Animated.html** in Chrome or Edge. The sync command also writes the Android asset and its dependencies. Commit both generated files after changes to shared JS or study data. The test script checks for stale tracked assets. Set CHROMIUM to use a system browser. Provide FITLAB_SCREEN_ARRAY_BIN as an absolute path to enable native image, exported grammar, silhouette and project tests. The host was built from ProGen3D commit 56fa6c9e2e959e7a2b73a27c0ed0b85d9cdd3410 using the [screen-array overlay](../../screen-array/README.md).

Use the [Android build instructions](../../android/README.md) for SDK, NDK, OpenSSL and arm64 prerequisites. Debug builds are for testing. Physical release checks include connected instrumentation, accessibility with TalkBack, orientation and process recovery, native image imports, large-photo memory, background audio focus and WebGL loss. Run the included device test against an arm64 target before distributing a signed release.
