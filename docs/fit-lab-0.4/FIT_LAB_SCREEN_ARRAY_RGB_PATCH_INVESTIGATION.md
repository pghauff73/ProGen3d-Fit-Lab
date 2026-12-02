# Screen-array multi-image RGB distance and patch matching

## Finding

Native `screen-array --multi-image` fits shared lighting and vertical field of view to one supplied mesh, using per-view cameras. It measures rendered-to-photo RGB distance at corresponding pixel coordinates **within each view** and reports whole-object silhouette fit and optional landmark diagnostics. In the inspected code there is no native local patch search or patch IoU output. The Android JavaScript demonstration has a separate, part-ID-based front-left leg patch scorer on generated reference images.

## Native pixel comparison

1. Project the shared scene and OBJ into the candidate camera. Rasterize triangles and keep the nearest surface in each pixel, including its depth, world position, normal, and material.
2. Select pixels with finite rendered depth. If a score mask was supplied, require the corresponding mask pixel to be at least 128. Exclude pixels whose occlusion mask is at least 128. This yields the overlap of the rendered surface and the annotated full-object silhouette, minus occlusions. With no score mask, score rendered surface pixels outside occlusions.
3. Decode photo channels to linear RGB using the sRGB transfer curve. Compute relative matte light response from active point and directional emitters. The scorer applies a distance-dependent attenuation to point emitters. Native lighting does not account for cast shadows or unsupported emitter types. The report carries the applicable warnings.
4. Multiply the surface gain by the base colour. A supplied `base_color` gives a fixed linear RGB albedo. Otherwise, the default samples the input image using the grammar’s UV transform. With default UV coordinates, the same photo pixel supplies base colour and target colour. The resulting error is useful for this model comparison but is not an independent estimate of material colour.
5. Compare shaded linear RGB against the original target pixel at the same screen position:

   `distance(p) = sqrt((renderR − photoR)^2 + (renderG − photoG)^2 + (renderB − photoB)^2)`

   `visual_distance` is the sum over selected pixels. `visual_distance_pixels` is the count, and `mean_linear_rgb_error` is sum divided by count. This is a mean of per-pixel Euclidean distances. With zero scored pixels the reported mean is a fallback of √3 and the audit can emit `APPEARANCE_UNCONSTRAINED`. Show the count and coverage alongside the mean. A low RGB mean from a small matching area is weak evidence about the rest of the geometry.

The native silhouette loss independently uses `1 − IoU + boundary_distance_px / image_diagonal_px`. The manifest score mask represents the complete target silhouette. Substituting a crop or a leg-only mask changes the meaning of that score. [Native RGB and silhouette scoring](./ProGen3d-Fit-Lab/screen-array/tools/sor_screen.cpp#L1174) · [Manifest](./ProGen3d-Fit-Lab/screen-array/examples/SCREEN_ARRAY_MULTI_IMAGE.md)

## Multi-image ranking

The batch evaluator tries shared light/FOV combinations and eligible fit-view camera poses. The pose score uses the mean of available geometric terms (silhouette loss and/or landmark RMS reprojection normalized by the image diagonal), plus a weighted RGB mean. By default in the multi-image manifest, the RGB pose weight is 0.05.

The joint score averages the RGB means equally across **fit views**, adds 0.25 times the mean available silhouette loss, and adds a 0.002 complexity weight by default. These weights are configurable. The ranking applies to the supplied mesh. Holdouts have supplied poses, contribute their own diagnostics, and do not enter winner selection. [Native pose and joint scoring](./ProGen3d-Fit-Lab/screen-array/tools/sor_screen.cpp#L1624) · [Multi-image audit](./ProGen3d-Fit-Lab/screen-array/tools/ScreenArrayMultiImage.cpp#L130)

## What the demo calls a patch

The JavaScript demo renders observations from known synthetic chair geometry and stores per-pixel part IDs. Part ID 3 is the front-left leg. It measures leg IoU from the overlap and union of pixels labelled part 3 in reference and candidate images. It computes RGB error separately over the full overlapping chair silhouette. Its joint RGB uses all overlapping pixels across views, whereas the native joint score averages the per-view means. The demo adds a patch loss of `0.12 × (1 − patchIoU)` when available. It has the part labels because it generates its own observations. [Android demo scorer](./ProGen3d-Fit-Lab/android/workspace/engine.js#L129)

## How to represent this in the UI

- **Camera Model** shows the shared FOV, per-view pose and pose source, and native landmark RMS and median reprojection where present.
- **Light Model** shows the selected shared emitters and parameters, candidate ranking, and any exact native warnings about shadow or emitter support. PBR preview shadows are studio presentation.
- **Patch comparison** lets a user mark the same feature in two photos and inspect its local crop and projected landmarks from each camera. Label the pictured per-point arrows as projection evidence. Native exports supply aggregate landmark diagnostics and whole-view scores. A live per-point residual or a local RGB residual heatmap needs an explicit per-pixel or per-point evidence feed.
- If a future release adds real-photo patch scoring, store a feature ID, its visible region per photo, exclusion masks and projected part IDs. Compute same-view region overlap and local RGB residuals with the pixel count and coverage. Keep these metrics in a separately identified app field, preserve the original native report, and prove that incorrect correspondences or occluded patches do not bias selection.

## Fixture check

I ran the bundled native fixture, then inverted RGB bytes in the holdout photo only while preserving its mask. The holdout mean linear RGB error increased from 0.00150722658 to 0.125446428. Its silhouette IoU, supplied pose, the winning light, shared 34° FOV, and fit-only joint score of 0.00355742795 stayed the same. The holdout pose **score** changed because its diagnostic includes an RGB term. All three baseline rows matched the sum/count formula within the report’s numeric precision. The native view rows contained no patch-named field.
