# Fit Lab 1.4 field results

The automatic chair run finished on the four original kitchen views without taps or cutouts. The worst side view picked up a floor shadow. Check that overlay before making any decisions about the legs.

## Foreground and projection

The automatic route first tests contrast and background noise. When this is inconclusive it runs the packaged U²-Net P model on a 320 × 320 image. The chair route retries the upper or lower region when the response has a short vertical span. It adds only connected responses that touch the first selection. The general route avoids these chair-specific assumptions. An unavailable model leaves a visible fallback warning where contrast selection is possible. Confirming a selection preserves its mask. Reset to automatic to replace a confirmed mask.

The four chair views use the same hand polygons as the [earlier evaluation](ACCURACY.md). Intersection over union (IoU) is the intersection area divided by the union area. The mask column compares the automatic selection to the trace. The projection column compares the fitted mesh to the trace. The final column averages the mean closest-boundary distance in each direction. The comparisons use 168 × 224 pixels. The fitting routine uses 78 × 104. Each camera receives equal weight.

| Kitchen photo | Mask IoU | Projection IoU | Mean boundary distance |
| --- | ---: | ---: | ---: |
| 1 | 95.5% | 87.0% | 1.79 px |
| 3 | 90.4% | 83.2% | 2.26 px |
| 6 | 65.3% | 74.0% | 3.63 px |
| 8 | 92.7% | 80.4% | 4.08 px |
| Mean | 86.0% | 81.2% | 2.94 px |

Version 1.3 paused for correction on these inputs. Prepared cutouts reached 82.6% mean projection IoU in both versions. This comparison uses one chair and all four images informed fitting. The crop retry was developed using this series. The 58° vertical FOV is a solver estimate. A new chair photographed in a new room is needed to test generalisation.

For one clock frame the mask IoU rose from 65.7% to 95.5%. For one pedestal table frame it rose from 15.9% to 90.4%. These are single-image comparisons to manually drawn contours. The table touches the frame and stays flagged. Both models lack an independent check view.

[Chair scores](studies/1.4/chair-scores.csv) · [Boundaries](studies/1.4/boundary.csv) · [Additional objects](studies/1.4/foreground.csv)

## Dimensions and material controls

Enter measured height for a general object or seat width for a chair before fitting. In the result, open **Physical measurements**. Enter separate lengths you held back. The app compares the axis-aligned bounds of the generated model with those readings. For seat depth it uses the seat mesh only. A positive error means the model is too large. For each available dimension, the error is model length minus measured length. Relative error divides by measured length. The app reports the mean and maximum absolute errors and flags any value beyond the selected tolerance. The initial ±5 mm is an editable example.

The app excludes the scale reference, manually constrained depth and scale-related chair width from checks. Measurements live on the specific result. A new fit needs a new comparison. A failed comparison keeps the export in draft. Passing the supplied checks does not replace the required view checks. The chair project manifest and general object report include the readings. Use the base fit for this comparison. Later grammar edits and added trim need their own measurements.

The [control script](studies/1.4/objects.py) renders five synthetic targets with two orthographic fit views and a third view at 45°. Height is 320 mm by construction. The script uses the raster widths at two millimetres per pixel as references, fits the photos, then parses the emitted P3D and checks its geometry. Highlights and wood patterns are simulated. No tape measurements or real material trials are implied.

| Fixture | Chosen family | 45° IoU | Width / depth error |
| --- | --- | ---: | ---: |
| Carton | Box | 100.0% | 0 / 0 mm |
| Can with highlight | Box | 70.5% | 0 / 0 mm |
| Bottle | Turned | 99.7% | 0 / 0 mm |
| Thin lamp | Turned | 98.0% | −4 / −4 mm |
| Open timber frame | Hull | 99.8% | 0 / 0 mm |

The can and a square column share front and side outlines. Both lengths can be correct while the shape is wrong. A warning now highlights competing models whose predicted projections differ by over 15% at a suggested angle. Take that photo, inspect it, then reserve another check if the first one influences your choice. [Results](studies/1.4/objects.csv)

## Shared 3D Bézier handles

The cross-check option starts enabled for projects with at least three fitting views. Each edge needs eight observations in each of three or more distinct camera centres. Hold out one fitting camera at a time, solve the remaining views, and test handle displacements of 1/8, 1/4, 1/2, 3/4 and full size. Endpoints and locked curves stay fixed. A step needs a gain on at least two thirds of the cameras, a mean improvement over 0.02 px and no loss above 0.12 px. The final solve uses the distinct fitting centres. The controls JSON records each proposal and rejection. Separate check cameras still decide whether the update is eligible for a verified revision.

On a synthetic unseen view, RMS error fell from 1.331 to 0.035 px. On the ten-view chair study, an outer loop omitted a complete camera before the internal test. Mean errors were 2.023 px for the original, 2.819 px for unrestricted edits and 2.038 px with cross-checks. Two cameras improved against the original, two regressed and six tied. **Keep the original for that study.** Reduced overfitting does not establish a further gain over the original. The study uses fixed poses and traced points. [Per-camera results](studies/1.4/cameras.csv)

## Android field protocol

1. Install and activate the ARM64 test build. Use Camera, cancel once, then capture a photograph. Confirm the preview, run a fit, and reopen the saved project. Repeat with camera access denied or unavailable. Check the last import state and decoded count under **Settings → Device checks**.
2. Use **Test Android voice** with an installed English offline voice. Record audible playback separately from engine completion. Test with media volume muted and the voice missing. No audio is recorded.
3. Run the 30-second projection test before attempting a longer run. Export the JSON. Record elapsed time, frames, available memory and thermal status. The load stops when the panel closes, the page becomes hidden, Android reports low memory, Java heap exceeds 88% of its maximum or thermal status reaches severe. Thermal status needs API 29 and a working vendor service. Java heap excludes GPU and WebView renderer allocations. This workload measures repeated mesh generation and software rasterisation. Separately time actual photo fitting.
4. Repeat on a second device and a different room. Use front, side and diagonal views. Compare against independent ruler measurements. Keep the originals, worst overlay, signed errors, fit time and failed trials. Confirm the activation gate and retest project recovery after a real interruption.

No phone was connected for these builds. Browser simulations exercise the stop path. Actual camera returns, audible speech, thermal behaviour and physical dimensions remain field tests.

## Reproduction

From the repository root, use Node 24, Python with Pillow and Playwright, and Chromium. Set CHROMIUM to the browser executable. The photo evidence bundle supplies the manual traces and the replay scripts. Original private camera files are excluded.

```sh
bash tests/fit-lab.sh
python3 android/studies/1.4/objects.py
node screen-array/tests/consensus.mjs
```

The [offline worker notice](tools/foreground/README.txt) lists the packaged model, runtime and licences. The browser and Android workspace use the same generated HTML.
