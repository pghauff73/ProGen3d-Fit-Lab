# Fit Lab 0.8 · Lighting references and material noise

[Two-page experiment report](reference.pdf) · [Render measurements](reference.csv) · [Per-patch RGB results](material-study.csv)

## Compare how the same fitted chair is lit

Open **Rendering studio → Light**, choose **Studio 08 · HDR** and press **Calibrate**. Leave the optional readings blank for a relative reference. This isolates the HDR environment by switching off the key, panel, rim and fill lights. **Undo** restores the earlier light intensities, environment angle and exposure. Adding lights or changing exposure afterwards changes the reference conditions. **Save look** stores numeric controls locally. For an imported HDR, load that same file before recall. A checksum helps catch accidental mismatches.

In **PBR render → Trace** press **Start trace**. Try 256 pixels and eight samples on a phone. For a final comparison use 512 pixels and 128 samples. The CPU worker jitters each camera ray, traverses a triangle hierarchy, samples the HDR by luminance and solid angle, and combines light and material samples by multiple importance sampling. The key half-angle changes direct shadow softness when the key is on. A larger source generally softens the penumbra. The trace supports area and spot lights, sky fill, a floor, diffuse and glossy interactions, metalness, sheen, clearcoat and fitted seam geometry.

**Stop** keeps the most recent complete pass. Drag **Compare** left for the raster render and right for the trace. Moving the camera or editing the scene discards the reference. **Export PNG** saves the displayed comparison. **Export EXR** saves the whole scene-linear path image while any of it is displayed, or the raster buffer with the slider fully left. The EXR is half-float and requires HDR support. **Settings JSON** records the camera, settings, calibration and sample count. No photo, fit metric, native visibility score or P3D grammar is changed by rendering.

The real-time renderer prefilters the cubemap and applies procedural finishes and screen effects. The path tracer uses base finishes, the unfiltered environment and an approximate layered reflection model. It omits image decals, bump, fog and screen effects. Expect visible sampling grain and brightness differences. The two renders answer different questions about shadows and reflections. Their difference alone cannot establish photographic accuracy.

### Lighting measurements

The offline panorama is [Studio Small 08](https://polyhaven.com/a/studio_small_08) by Sergej Majboroda, Poly Haven, [CC0](https://polyhaven.com/license). The [1K HDR](https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/studio_small_08_1k.hdr) has SHA-256 `f6a989f89432eb4eee3191364a9c1ceed195c4ec3544173a3c04fd96cb91d0ba`. To measure your own scene, photograph an unclipped bracketed panorama at chair position, stitch to a level linear 2:1 Radiance HDR and use **Load .hdr panorama**. The file limit is 8 MB and 2048 × 1024. Keep a separate camera view for checking.

For each channel, sum linear radiance times projected solid angle over the upper hemisphere. For a texel spanning latitude a to b and image width W the weight is

    π / W × (max(0, sin b)² − max(0, sin a)²).

The scalar integral E uses RGB weights (0.2126, 0.7152, 0.0722). A unit white sky gives π. The bundled panorama gave E = 2.1178, peak bearing 36.74° and elevation 24.79° before rotation. Normalization gave a gain of 1.4834. The experiment retained the 20° studio rotation.

- **Horizontal lux** accepts a real meter reading at the chair. The scene convention uses 100 lux per unit of irradiance. Leave it blank for target E = π. After white balancing, scale E to the target and set display EV to log₂(π / target). This places an ideal 18% Lambertian test card at 0.18 before the display transform. A 500 lux input checks the arithmetic. It was a simulated reading.
- **Neutral card** accepts the three 8-bit sRGB readings of a neutral target in the same light, using all channels or none. The tool decodes sRGB, multiplies each channel by card luminance divided by its linear reading and renormalizes E. Camera processing and clipping can bias these gains.
- **Direction from a chrome sphere** uses the highlight offset from the sphere centre divided by its image radius. For a level, distant camera, x positive right and y positive down, use N = (x, −y, √(1 − x² − y²)). Reflect the view vector V = (0,0,1) to get L = 2(N·V)N − V. Enter the camera position bearing measured from +Z towards +X. **Use highlight** fills the peak bearing and shows the elevation mismatch. **Calibrate** rotates the panorama around the vertical axis. A large elevation error merits a check of camera tilt, horizon and highlight identity. The brightest texel can be a reflection or a clipped pixel.

### What changed in the render

With the same pose and 5,004 triangles, two indirect bounces increased region-mean linear luminance by **5.35% near the front foot**, 4.04% at the rear foot and 0.26% on a clear floor patch relative to direct tracing. Both passes used 128 samples per pixel. The regions include the floor and parts of the legs. Finite-sample error remains. The [CSV](reference.csv) uses top-left PNG coordinates and scales the rectangle edges to the 512 × 382 EXR. PNG luma is on a display scale from 0 to 255. Only the EXR columns enter the percentage calculation.

## Measure material variation in Pixel Field

Open **Pixel Field → Surface noise & prediction → Material noise models**. Choose a Winthrop example or a personal profile. Select R, G or B and the material σ map. Dots on the chart show the current pixel's neighbourhood estimate. Dashed portions extrapolate the fit. Profiles are selected manually and shared within local browser or app storage. Model CSV exports coefficients, sample counts, signal ranges and centre estimates. Personal profiles keep aggregated statistics for up to 64 observations per material and mode. **Undo last** removes the most recent observation.

- **Spatial variation** uses the centre 19 × 19 test box. Use representative patches of one material over several brightness levels. Each residual subtracts the opposite-pair predictor described in the [original study](studio.md) before its learned bias adjustment. Both observed and estimated values are decoded to linear sRGB before subtraction. The patch statistic is the sample variance of the residual. It includes texture, edges and compression.
- **Repeat exposures** stores one RGB patch locally when you press **Remember A**. Select a second aligned photo at the same coordinates and press **Add frame B**. Use fixed focus, lighting, ISO and exposure within a pair. Repeat at other signal levels. The stored patch is removed when used or discarded. Repeat variance is half the sample variance of A − B under independent equal-variance exposures. The signal estimate uses the mean of the two frames. Fixed pattern effects can cancel and movement can inflate estimates. The app checks size, position, identical data, clipping and mean drift. It cannot establish registration automatically.

The separate channel fits minimize the valid-count-weighted squared error of variance = a × linear signal + b, with a,b ≥ 0. Signal spans below 0.025 use constant variance. σ is the square root of the prediction. At least 180 usable readings per channel are required. Avoid encoded levels ≤1 or ≥254. Keep source centres 21 pixels apart on one axis to avoid overlapping stencils on the same image. Selecting an example assumes that material at every pixel. Empirical probability bands remain independently calibrated by the existing predictor.

### Held-out results

The [site list and study](../../pixel-field/study-material.mjs) use 32 manually selected, disjoint patches of one Winthrop photograph. The last two in each group are reserved. These are averages of the six channel-level standard deviations per group in normalized linear RGB.

| Group | Fitted patches | Observed σ | Predicted σ | Mean absolute error |
|---|---:|---:|---:|---:|
| Upholstery | 10 | 0.00624 | 0.00665 | 0.00053 |
| Timber | 8 | 0.00591 | 0.00560 | 0.00032 |
| Seam piping | 8 | 0.01037 | 0.01270 | 0.00232 |

Two timber readings extrapolate. At (732, 683) the green prediction at the patch mean was 0.01269 versus observed 0.00977. The UI shows the centre-pixel estimate, which uses a different input. The piping fit overestimates variation by about 22% on average. Additional seam profiles and a separate chair are needed to assess transfer. The repeats test used simulated noise. Neither camera noise levels nor absolute room lighting have been measured on the photographed chair.

## Reproduce

Use the [build prerequisites](studio.md#reproduce). The report also needs FFmpeg, NumPy and Matplotlib. The browser runner uses the packaged workspace with a fixed viewport and Chromium. Raster results can vary by GPU.

```sh
node pixel-field/study-material.mjs --module > pixel-field/chair-profiles.js
node pixel-field/study-material.mjs > docs/pixel-field/material-study.csv
python3 pixel-field/build.py
bash android/tools/build-viewer.sh
python3 android/workspace/assemble.py --sync
bash tests/fit-lab.sh

mkdir -p /tmp/reference/{direct,high}
export TRACE_SIZE=512 TRACE_SAMPLES=128
REFERENCE_OUTPUT=/tmp/reference/direct TRACE_BOUNCES=0 python3 android/tests/reference-browser.py
REFERENCE_OUTPUT=/tmp/reference/high TRACE_BOUNCES=2 python3 android/tests/reference-browser.py
python3 docs/pixel-field/reference-report.py /tmp/reference
```
