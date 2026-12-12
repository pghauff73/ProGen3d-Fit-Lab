# Fitting shared chair curves

The workspace worker uses the same projection, matching, visibility and solve routines as the desktop tests. Launch **Auto fit curves** in Photos or Result. Supply at least two Fit photos with distinct, approximately aligned camera orbits. Set the field of view, scale and outlines first. Holdout views are scored separately. A complete chair template and a visible edge in two views are required.

* The base is an accepted current pose and shape, the outline fit when at least two Fit masks exist, or the project camera and geometry settings. The worker keeps the original candidate intact.
* For project views, 24 named cubics start from seat and back shoulders and the four edges of each leg. Sample the projected normal at half-pixel intervals within six working pixels. Reject excluded pixels and probes hidden by the base mesh. The Android JNI routine returns the frontmost triangle owner and perspective-correct depth. Browser tests use the equivalent JS implementation. These internal owner numbers index mesh parts plus one. The exported P3D uses the renderer’s named chair IDs.
* RGB measurements use previews rescaled to 360 px high. An original-image Pixel Field trace can replace a nearby, unambiguous observation within 3 working pixels when tangents agree within 30°. Saved trace coordinates use upright integer pixel centres. Conversion to preview edge coordinates adds 0.5 before scaling.
* Every fifth probe and all Holdout points are reserved. At least eight fit samples from each of two distinct camera positions must support a cubic. The robust objective uses signed distances along projected normals. Eight damped steps update the two 3D handles with a 0.028 model-unit displacement bound. Endpoints, locked curves and the base loft remain fixed. Export adds thin named sweeps to the chair. This does not deform the underlying surfaces.
* Select the camera to see fit and check errors, rotate the cage, compare original and fitted states and inspect regressions. Saving stores a separate candidate and one rollback revision. Changing a photo, trace or pose invalidates the candidate. Only project data with the same input stamp can be bundled with an accepted base. Standalone control JSON includes the cameras and per-view measurements.

## Reproduce the ten-view example

From the repository root, run

```sh
node screen-array/tests/curve-check.mjs
c++ -std=c++17 screen-array/tests/curve-visibility.cpp -o /tmp/check-owners && /tmp/check-owners
cd screen-array/examples/automatic-chair
node check.mjs study.json
node leave-one-out.mjs
python3 native_check.py "$FITLAB_SCREEN_ARRAY_BIN"
```

The last command uses NumPy, Pillow and the compiled ProGen3D host. It regenerates the silhouette comparison. The study uses fixed poses, masked thumbnails and preselected edge measurements in 960 × 1280 coordinates. No camera calibration or edge search is performed on these thumbnails. Starting handles and correspondences already reflect the supplied imagery.

The 15 adjusted paths out of 35 lower mean per-view check error from 1.9653 to 1.8416 px on 1,589 reserved observations. Views 3, 6 and 10 worsen. Native mean silhouette overlap changes from 95.373% to 95.335%. In a second experiment, removing one camera's measurements at a time from handle fitting increases mean error over that view's full set of observations from 2.023 to 2.819 px. All ten folds worsen. This is a conditional test of the handle update with shared initialization. It is not an independent reconstruction. Retain the original for novel views and review any proposed change before saving. The synthetic experiment separately checks recovery from known geometry.
