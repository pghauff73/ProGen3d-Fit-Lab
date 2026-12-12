# Chair contour and surface-noise mapper

This C++17 command-line program follows visible upholstery features along their centerlines, samples RGB and height on both sides, and fits variable-width cubic Bézier ribbons. It also estimates the local high-frequency variation of the fabric image and exports a signed map of surface residuals.

## Build and run

From the extracted project directory, using a C++17 compiler and CMake 3.15 or later, run

```sh
cmake -S . -B build
cmake --build build --config Release
```

For a Visual Studio build in Windows PowerShell, run

```powershell
.\build\Release\chairmap.exe examples\inputs\chair-seam-crop.png my-chair-map --tile 16 --reach 22
```

For a single-configuration Linux build, the executable is `./build/chairmap`. These commands run the supplied example with known height and run your own RGB image with calibrated orthographic height. Replace both calibration values with measured values for your setup.

```sh
./build/chairmap examples/inputs/phantom.png panel-run --height examples/inputs/height.png --z-scale 0.001
./build/chairmap chair.png chair-run --height chair-height.png --mask chair-mask.png --pitch 0.2 --z-scale 0.01
```

The output path must be new or empty. The program has a built-in PNG/JPEG decoder. The included examples have already been run. Open the PNGs or CSVs directly, or load the OBJ meshes into a 3D viewer.

| Option | Meaning |
|---|---|
| `--height` | Registered single-channel 8- or 16-bit grayscale height. Use an orthographic rectification with square pixels for physical units. |
| `--mask` | Same-size image. Bright pixels (luminance ≥128) are usable. Use it for the chair silhouette and missing depth. |
| `--pitch`, `--z-scale` | XY length per pixel and Z length per input count. Both default to 1. |
| `--target`, `--band` | Default 0.100 and 0.025 in working length units. Both RMS checks must pass the upper bound. |
| `--min-length` | Minimum linked XY trace length in pixels, default 7. |
| `--reach` | Maximum one-sided transverse scan in pixels, default 10. Samples are spaced by 0.5 projected pixel. |
| `--tile` | Side of each noise tile in pixels, default 32. Every estimate needs at least 12 eligible 2×2 blocks. |

## Orientation, fitting, and widths

1. Detect color edges from smoothed RGB derivatives and dark valley centers from the luminance Hessian at two scales. Local tangent agreement connects adjacent subpixel detections. A valley that recovers half its contrast within a median full width of 4 pixels is a seam candidate. Wider recoveries are crease candidates. Missing flanks produce uncertain labels. Texture, shadows and junctions can split traces or produce extra ones.
2. Lift each ordered trace onto the height field. Without registered height, compute the visual surface as `z_scale × sqrt(dot(dxRGB,dxRGB) + dot(dyRGB,dyRGB))` from centered RGB differences. RGB uses encoded 8-bit counts. In this mode distances, normals and curvatures describe the chosen graph of color change. Physical radius and physical roughness require calibrated geometry. X increases to the right and Y down in the image.
3. Fit a cubic Bézier with fixed ends and XY chord-length parameters to each candidate span by least squares. Measure its 3D error against the lifted trace and its vertical departure from the bilinear height surface at the curve’s own XY coordinates. Both RMS values use projected arc-length weighting and numerical probes at most 0.125 pixel apart, with at least two per input interval. Both must be ≤0.125 by default. A fit below 0.075 is accepted. The largest sampled vertical error is also reported.
4. Dynamic programming minimizes the number of feasible cubic spans per ordered trace. Ties favor the lowest integrated squared surface error, then the lowest integrated squared trace error, then the longest first span in a tie. The minimum applies to this candidate family, its knots and the chosen start of a closed contour. Neighboring spans share an endpoint. A sharp tangent change can remain at the join.
5. Recompute the local frame along each curve. For height H, the normal is the normalized vector (−Hx, −Hy, 1). Project the curve derivative onto its tangent plane to obtain T. The lateral surface direction is B = N × T. Transects follow the XY projection of B and sample the height surface on both sides. Their initial 3D direction is perpendicular to the trace in the surface tangent plane. For finite distances they follow straight paths in projection.
6. Locate the half-response width separately on each flank. Accumulate 3D distances on the measured surface. Position one pair of rails at those two flank crossings, and another pair along ±N through the fitted center using the same side widths. The second ribbon shows a normal cross-section. Width and area inherit the image scale, response definition and maximum reach. A censored width means that at least one flank ran out of usable support.
7. Identify enclosed areas separated by detected traces. Compare a local least-squares plane with a quadratic patch and report principal curvatures at its center. A quadratic RMS under 80% of the planar RMS flags a curved-panel candidate. Open regions touching the mask or frame are omitted. Local fitting is preferable on a panel with multiple inflections.

## Surface-noise model

The practical question is how much fine variation remains on a clear piece of fabric near a seam. Start with a mask of valid samples and exclude detected traces plus a two-pixel halo. This keeps a large feature response out of the texture estimate. A tile on an undetected crease can still contain structural signal.

For each non-overlapping 2×2 block, use the signed diagonal detail
`d = (v00 + v11 − v10 − v01) / 2`. The coefficients remove planar trends and have unit squared norm. Independent, equal-variance pixel noise therefore has the same variance in d. Apply this to each color channel. For height, multiply its detail by the local normal’s Z component to express vertical displacement along the normal.

Per tile, estimate each standard deviation with 1.4826 times the median absolute deviation. Estimate RGB correlations from details clipped at three robust standard deviations, then scale to the robust marginal variances. The model is a local zero-mean RGB Gaussian with covariance Σ and a separate normal-height Gaussian with standard deviation σn. The diagonal of Σ is the square of the three reported marginal standard deviations. Tile estimates track spatial changes. There is no fitted cross-tile covariance, RGB–height coupling, temporal process, or proof of a Gaussian distribution for cloth.

The signed surface-detail map uses `r = Nz × (Hcenter − mean(Hleft, Hright, Hup, Hdown)) / sqrt(1.25)`. It vanishes on a plane. The normalization gives unit noise gain for independent equal-variance height errors. On steep slopes this projection depends on the estimated normal. Both curvature at pixel scale and correlated weave can contribute to r. The PNG saturates at the 99th percentile of |r| for legibility. The numeric CSV retains the values. Missing values are blank in CSVs and gray in maps.

The model CSV also reports lag-one Pearson correlations of the signed detail field along image X and Y, with the number of eligible adjacent pairs in each tile. A coefficient requires at least 12 pairs and nonzero pair variance. The four-neighbor filter itself produces a lag-one correlation of −0.4 on a flat surface with independent equal-variance height noise. Compare the measurements with this reference when interpreting directional texture. An image axis tracks a seam only where their directions align.

To read a profile, choose a feature ID in `normal_profiles.csv`. Plot `arc_xy` horizontally and `offset_px` vertically. Zero offset follows the feature. Each row supplies measured RGB and height, the model’s σn, the local signed residual and its ratio to σn where available. Profile RGB and height use bilinear sampling. Signed detail uses the nearest eligible pixel. Compare positive and negative offsets separately to see whether variability differs on opposite sides. For a numerical baseline, estimate the expected residual energy on repeated registered photos of a stationary chair with fixed exposure and lighting. Compare it with within-frame texture and evaluate across held-out fabric patches before using the model to correct Y from X.

## Output files

| Files | Content |
|---|---|
| `features.png`, `panels.png`, `panels.csv` | Located contours, enclosed areas, fitted principal curvatures and RMS. Edge traces are cyan, seam candidates amber and other valley candidates magenta. |
| `beziers.csv`, `curves.obj` | Four 3D control points per cubic, segment extents, RMS and maximum sampled surface departure. The OBJ uses free-form curves. |
| `surface_ribbons.obj`, `normal_ribbons.obj`, `ribbon_areas.csv` | Meshes of measured flank widths and upright normal ribbons, triangle-summed areas and counts of censored stations. |
| `surface_frames.csv`, `normal_profiles.csv` | Along-trace positions, moving directions, two-sided widths, transverse RGB, Z and noise observations. |
| `noise_model.csv`, `noise_scale.csv` | Per-tile sample counts, validity, RGB covariance components, normal standard deviation and PNG display scales. |
| `noise_surface.png`, `noise_rgb.png` | Model standard deviation in the surface-normal direction and RGB root-sum-of-channel-variances. |
| `noise_surface_detail.png`, `noise_surface_detail.csv` | Signed local residual map in image coordinates. |
| `summary.txt` | Counts, scale settings and worst per-segment RMS. |

## Examples and interpretation

- **Chair seam crop** uses 70×81 displayed chair pixels from the uploaded 9:24 screenshot near the selection at (732, 683). The crop lies to its left. In the decoded 1225×1366 half-float screen capture, take X in [74,341) and Y in [500,811). Divide the linear channels by the measured white level of 2, apply the sRGB transfer curve, then round to 8-bit counts. The independent swatch at screen (423,855) recovers the displayed label (147,137,127). Take one value from each complete constant-color run in both dimensions and drop partial boundary runs. Each interior run was 3 or 4 screen pixels wide. The supplied input PNG preserves that result. The original full image and calibrated chair depth were unavailable. The PDF charts use crop-local coordinates.
- **Chair 9×9 patch** is from the actual signed −61° CSV at image center (852,622). Integrate the signed horizontal differences across the first row and signed vertical differences down each column, then check the remaining horizontal differences. A common RGB offset of (128,128,128) was assigned to the top-left sample before rounding to 8-bit. This preserves the relative input colors to quantization precision. This small feature-rich patch gives no valid noise tile.
- **Synthetic panel** has a narrow seam, a broad crease, visible boundaries and a known registered 16-bit height image. The bundled run finds 50 traces and fits 88 cubic spans. The 5 enclosed candidates include one small region. Individual traces and enclosed regions need visual review before assigning a manufacturing label.
- **Synthetic noise control** has known RGB standard deviations of 2 and 6 counts on the two halves, R/G correlation 0.65, and independent height noise σ = 0.100 units. Results are in the accompanying PDF.

For repeated use on real chairs, capture a chair mask and calibrated depth or registered views. Calibrate pitch and height units before selecting a geometric tolerance. Evaluate fit in held-out views, inspect the maximum error near corners, and check width-censor counts. Tight tolerances on noisy RGB relief can spend many short spans tracking texture. The quadratic number of candidate spans and their sampling cost can make very long, noisy contours expensive.

The bundled stb headers are from upstream commit f0569113c93ad095470c54bf34a17b36646bbbb5. Their license text is included in each header.
