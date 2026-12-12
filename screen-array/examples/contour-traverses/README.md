# Winthrop chair contour atlas

Open **Chair-Contour-Atlas.html** in Edge. Select a start on one of the four photographs. The detail view overlays the measured path, frozen C++ contour, withheld stations and the two- and three-radius predictions. Switch between Geometry only and RGB-guided continuation. The Along contour slider selects a station and displays its normal traverse in both directions with the raw and signed-median-X-corrected RGB distance. The separate PDF contains the method and all denominators. Winthrop-Chair-Fit-and-Contour-Report.pdf combines the earlier seven-page fit study with these five pages.

## Measurements

The input PNGs reproduce the decoded RGB samples of the four archived Fit Lab WebP images exactly. Pixel centres have integer coordinates with X increasing right and image Y down. The positive local tangent T follows the chosen contour travel direction. Local N = (−Ty, Tx) is a clockwise quarter turn in image coordinates. X differences follow T and Y differences follow N. Radius signs use this orientation. Reversing the direction of trace travel reverses curvature signs. All reported distances concern paths in the source image.

- **results/seeds.csv** records all 149 starts, hints, measured angles, 9×9 coherence and gradient strength, reference identifiers and stop reasons. Includes five exact user centres on the front photo.
- **results/samples.csv** records every accepted tangent and normal station plus attempted weak seeds. Fields include view, source position, signed cross distance, oriented tangent, unit normal, raw and corrected central Z, confidence and the maximum footprint area residual. Z at a patch centre is the bilinear interpolation of the central four cell magnitudes. An outward branch stopping early means that the requested distance had insufficient support.
- **results/arc-fits.csv** contains all four model families on each of the 131 scored sites. Signed R is 1/κ. Blank R indicates zero or near-zero curvature. An unresolved finite value may be very large. The report uses an approximate 0.25 px sagitta screen and a bound-hit flag. This test measures spatial resolution, without estimating a statistical confidence interval.
- **results/withheld-errors.csv** gives the Euclidean distance to the arc-length-corresponding reference point at every withheld station. A seed score is the square root of the mean of those eight squared Euclidean errors. Main tables report medians across sites.
- **results/guided-fits.csv** contains the completed and stopped image-guided trials, their errors, and the no-angle-update control restarted from the same measured centre and tangent. A missing guided RMS means that the route stopped before all withheld stations. The paper keeps separate denominators for scored starts and common completions.
- **results/paths.csv** and **results/guided-paths.csv** contain subpixel path coordinates. Geometry-only scoring fits 0–24 px and measures 33–40 px. Stations 25–32 form the gap. The frozen reference is an image-derived C++ curve with no calibrated depth or independent human labels.
- **results/overlaps.csv** compares two distinct stations at the identical integer source position. Within each seed, each station uses the nearest supported patch centre to evaluate the 8×8 field there. Compare the two closest stations once per source point. Overlap errors are interpolation and orientation consistency diagnostics.
- **results/curved-patch-matches.csv** compares square and curved footprints at station 36. At that location the full 9×9 footprint lies in the continued final arc. Raw and corrected grid errors use the respective square reference grid at the C++ path, in its reference tangent frame. Areas are in px². Each source RGB is multiplied by its overlap area before normalization by total supported curved area.
- **results/checks.json** includes analytic-area, uniform-field, zero-curvature, synthetic two-/three-radius recovery, and exact-polygon versus supersampling checks.

## Sampling and validation

Reference paths are reparameterized in projected XY arc length. The detector's edge, seam-candidate and crease-candidate classes are used as strata. Within a class starts are chosen by spatial separation, without consulting the model scores. A quoted patch needs a nearby reference within 3 px and 40° of its requested travel hint and enough remaining reference length. Reference geometry is used to establish travel direction, and withheld coordinates are excluded from radius fitting. X and Y are contemporary measurements from the same photograph. Repeat captures would be needed for physical accuracy and sensor-noise validation.

Area-rebinned X and Y are calculated as signed RGB vectors. For each channel the raw-Y correction is Y − g(X − row median X). The frozen per-channel gains from the earlier front calibration use upward Y; the new downward-oriented patch Y reverses their sign. Both raw and corrected norms are retained. The correction does not select patch orientations or rank radius fits.

## Reproduce

The inputs include the XY controls from the earlier native Bézier traces, source hashes and gain records. The preparation script decodes the four WebPs already in the leg matcher. Requires Python with NumPy, pandas, SciPy, Pillow, matplotlib, reportlab, PyMuPDF, a C++17 compiler, and DejaVu fonts. The shared sampler builds in a temporary directory. Set CXX to override the compiler and CHAIR_STUDY to use another compatible study input directory.

```sh
python prepare.py
python mapping.py
python compare.py
python checks.py
python atlas.py
```

The experiment fits the signs freely on equal-length arc spans. Its geometry-only forecast continues the final fitted curvature after the training segment. For the image-guided variant the final curvature is an angular prior, and the new RGB tensor steers each accepted tangent step. A normal traverse always remeasures the local axis. No sign pattern or radius is inferred on unsupported starts.

[ProGen3D Fit Lab archived inputs](https://github.com/pghauff73/ProGen3d-Fit-Lab/tree/1976413667f300de7b5416ac4854cd1548c32197/screen-array/leg-matcher) · [Winthrop chair product listing](https://www.templeandwebster.com.au/Winthrop-Rubberwood-Armchair-OIKT1065.html)
