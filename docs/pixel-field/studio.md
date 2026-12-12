# Fit Lab 0.7 · Surface prediction and rendering studio

The follow-up [Fit Lab 0.8 experiments](reference.md) cover calibrated HDR, path-traced reference renders and material-specific noise models.

## Check a photograph

In **Projects → Offline examples → Pixel Field**, the Winthrop chair opens at (732, 683). The standalone Pixel Field page has a **Chair seam** shortcut. A photo project opens its own upright source in the same inspector. Scroll to **Surface noise & prediction**. Choose luma or a colour channel, an absolute error in 8-bit levels and a nominal 80%, 90% or 95% interval. Tap the map for a reading. **Source CSV** includes the split, input RGB, baseline, prediction, error, group, coverage and probabilities. **Grid CSV** exports the oriented Y-contrast experiment separately.

- [Statistical study with plots and a sampling diagram](noise-study.pdf)
- [Results at 149 Winthrop sites and four controls](noise-study.csv)
- [Study runner](../../pixel-field/study-noise.mjs) and [model](../../pixel-field/noise.js)

At the 149 existing contour starts the mean of the site RMS errors fell from 3.325 to 2.251 levels relative to the eight-neighbour mean. These are 53,789 checks from four photographs. Sites can overlap. The selected locations favour contours, and the same images supplied the original start points. A separate chair and repeat exposures are needed to establish transfer and sensor noise. Do not infer physical depth, fabric roughness or a fraction of noise removed from interpolation accuracy.

The nominal 90% interval covered 87.1% of test readings. Predicted risk of errors over five levels averaged 3.51% against an observed rate of 5.21%. The mean Brier score was 0.0481. At front-08 only 68.4% were covered. Look at the activity table and the number of test pixels in a band before interpreting a tail probability. Consider the white-box test results when choosing between the two predictors. On the simulated independent Gaussian field the mean won, with 5.09 RMS against 5.25.

### What is predicted

Use 8-bit encoded RGB or luma with coefficients (0.2126, 0.7152, 0.0722). The centre of the source map rounds to an integer. The eight surrounding pixels form horizontal, vertical and two diagonal pairs. For each pair with RGB endpoints A and B, compute

    d² = ||A − B||² / 3
    w = 1 / (9 + d²)
    prediction = sum(w × (A + B) / 2) / sum(w)
    activity = sqrt(mean(d²))

A pair crossing an edge has less influence. This fixed weight uses a three-level contrast scale. Apply the selected channel or luma operator, add the training group's median residual and clip to [0,255]. Error is observed minus predicted. Maps show residuals, the calibration mean absolute error, the probability of exceeding a threshold or the empirical tail at the observed error.

The map contains up to 79 × 79 valid opaque centres and needs an 81 × 81 source crop. A two-pixel gap between splits keeps all 3 × 3 input stencils disjoint across roles. Within each split residuals can still be correlated.

| Role | Centre offsets in source pixels | Use |
|---|---|---|
| Train | abs(x) ≥ 25 | Learn activity quartiles and median bias |
| Calibrate | abs(x) ≤ 22 and abs(y) ≥ 13 | Measure absolute errors |
| Check | abs(x) ≤ 9 and abs(y) ≤ 9 | Evaluate frozen predictions |
| Gap | Remaining offsets | Display only |

For a calibration group with n errors, sort their magnitudes. Use the one-based rank ceil((n+1)q) as the interval half-width for nominal coverage q. Clip to the intensity range. The risk estimate is count(|e| > threshold)/n. The observed tail is (1+count(|e| ≥ |e₀|))/(n+1), with ties included. The Brier score averages (risk − event)² on the check box. Bands with fewer than 32 training or calibration samples use the pooled model. With fewer than 80 training samples, 40 calibration samples or one test centre, the display retains uncalibrated estimates and omits probabilities. No coverage guarantee applies to correlated, spatially changing material. Only check pixels support out-of-sample interpretation.

### Test whether a profile repeats along local X

Select a 9 × 9 grid and **signed median X**. Point X along a seam. The grid predictor uses the norm of each blended signed RGB Y vector before transverse correction. It predicts a cell from the median of other cells in that row, excluding itself and its two nearest neighbours to avoid shared corners. It needs two remaining cells. A 3 × 3 grid is therefore too small. The area-weighted curved grid can still reuse source pixels. The three grid maps show measured Z, predicted Z and residual. Judge an apparent ridge against both the source residuals and this row test. The source map stays in original image coordinates as the grid turns.

The [frozen site list](noise-sites.csv) records the first three identifier fields, seed coordinates and hint angle from the [contour atlas](../../screen-array/examples/contour-traverses/) output `results/seeds.csv`, including weak traces. Only the grid measure uses the fractional position and angle. The four deterministic controls are a constant, an isolated impulse, independent rounded grey noise with standard deviation five, and a sharp step. Both the impulse and the noise-free step produce small tails. A rare observation alone cannot identify damage.

## Render the fitted geometry

Open **Rendering studio** under **Offline examples**, **Studio** inside the dining chair curve comparison, or **Review / Result → Mesh → Studio** in a chair project. Drag to orbit, use the right button to pan and scroll to zoom. Touch supports one-finger orbit and two-finger pan and zoom. Pick a photo camera, then raise **Reference** to compare the projected chair. Adjust the lens with the guide grid visible. **Reset view** restores that camera. **Studio camera** returns to the free frame. Inspection settings leave the stored fit, camera solver, P3D output and screen-array ranking unchanged.

| Panel | What to try |
|---|---|
| Light | Rotate a softbox, daylight, golden hour or night environment. Load a local Radiance RGBE .hdr panorama with 2:1 dimensions, −Y +X orientation, up to 2048 × 1024 and 8 MB. The renderer builds a 256-pixel-per-face cubemap and prefilters it by roughness. Balance directional, area, hemisphere and rim lights. The directional key casts filtered 1K or 2K shadows. |
| Material | Set upholstery and legs separately. Try woven linen, wool, leather, oak, walnut, lacquer, brass and steel. Adjust metalness, roughness, dielectric IOR, sheen, clear coat and procedural bump. A locked project patch applies where its placement is valid. The independent trim toggle shows model seam sweeps. |
| Camera | Change perspective or orthographic framing, vertical field of view, yaw, pitch, roll, lens shifts, target distance and focus. Distances use model height. The focal length readout assumes a 24 mm high sensor. A photo preset loads the stored camera and matching aspect ratio. |
| Image | Adjust exposure, tone mapping, contact shading, glow, vignette and resolution. Normals reveal shading seams. The depth view uses light for near, dark for far and middle grey at focus. Use wireframe to inspect tessellation. |

The scene uses WebGL 2 and a linear half-float target when supported. The SDR fallback uses direct lighting. Screen-space contact shading, defocus and glow are approximations. A PNG contains the displayed colour transform without reference imagery or guides. **Export EXR** in PBR mode saves a linear, half-float, single-scanline ZIP render before display effects. An HDR-capable monitor is unnecessary. PNG and the interactive canvas use display-referred colour. The automatic budget is 1.3 megapixels, with 3.5 megapixels optional on high-density screens. On Android, reduce resolution if an export exceeds the bridge limit. **Save look** keeps one preset locally. Load the original HDR file again before recalling a custom environment. **Settings JSON** records numeric settings and the selected reference without the image bytes.

### Recommended next experiments

1. Capture a grey card, chrome sphere and bracketed panorama at a fixed chair pose. Compare recovered white balance, exposure and key direction against the studio settings on a reserved view.
2. Compare a path-traced reference with the raster shadows near the feet and rear frame. Estimate the benefit of soft area shadows and indirect bounce before investing in a mobile path tracer.
3. Collect fixed-camera repeats under an unchanged light and at multiple exposures. Model variance as a function of signal in linear RGB. Use a separate chair to test whether the probability bands need recalibration. Fabric detail should remain visible when noise is suppressed.

## Reproduce

Use Node 24, Python 3 with Pillow and the pinned viewer dependencies. Matplotlib builds the optional PDF. The [Android build guide](../../android/README.md) covers native dependencies. The generated bundle includes [Three.js](../../android/tools/viewer-vendor/THREE-LICENSE.txt) and [fflate](../../android/tools/viewer-vendor/FFLATE-LICENSE.txt) notices.

```sh
node pixel-field/study-noise.mjs > docs/pixel-field/noise-study.csv
python3 docs/pixel-field/noise-report.py
python3 pixel-field/build.py
bash android/tools/build-viewer.sh
python3 android/workspace/assemble.py --sync
bash tests/fit-lab.sh
```

The portable suite reproduces the CSV and exercises local HDR import, shader rendering, camera presets, project and curve entry points, settings, mobile layout and exports in Chromium. Set FITLAB_SCREEN_ARRAY_BIN to a compatible host binary for the native checks. Run the installed instrumentation suite on physical hardware to check the actual GPU, document picker and WebView.
