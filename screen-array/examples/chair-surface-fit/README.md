# Fit one chair grammar to labelled photo regions

The example evaluates one [symmetric chair grammar](Chair_Surface_Grid.p3d) at three integer times. The backrest width is `1.03 + 0.22*t` in units of front-foot spacing. The base, two 15° arms and four grounded leg sweeps share the same geometry across cameras. The fitted leg geometry comes from the earlier 225-state leg experiment. The time index in this smaller backrest grid is independent of that earlier index.

Run from the Fit Lab repository root with an updated host screen-array binary, NumPy and Pillow. The report path must be new.

```sh
python screen-array/tools/fit_chair_surfaces.py \
  screen-array/examples/chair-surface-fit/manifest.json \
  --screen-array /absolute/path/to/screen-array --out chair-surfaces.json
python screen-array/tests/named_chair_surface_smoke.py /absolute/path/to/screen-array
python screen-array/tests/native_leg_frame_smoke.py /absolute/path/to/screen-array
```

## Photographic result

We used the original front and oblique photos and their archived orbit poses with an assumed 27° vertical FOV. The [front annotations](front.json) and [oblique annotations](oblique.json) mark distinct visible interior areas of all eight parts and patches of known background. The cameras, colour palette and annotation coordinates are fixed for the grid. We adjusted the starting blockout against these same views. All photographic measurements here are in-sample. The back and side photographs have no role in selecting or verifying this result.

| Backrest state | Width | Summed linear RGB distance | Front matched / target | Oblique matched / target | Front / oblique labelled IoU |
|---:|---:|---:|---:|---:|---:|
| **0** | **1.03** | **4694.29** | **15092 / 17008** | **11193 / 12575** | **0.8873 / 0.8901** |
| 1 | 1.25 | 4919.49 | 15785 / 17008 | 12524 / 12575 | 0.9281 / 0.9959 |
| 2 | 1.47 | 5106.47 | 17008 / 17008 | 12575 / 12575 | 1.0000 / 1.0000 |

All three states passed the declared gates. State 0 minimized raw distance on the common visible surface pixels. State 2 covered all nominated positive samples. This distinction exposes a limitation of the raw minimum with sparse supervision: it can reward a narrower eligible surface. The annotations cover 80,743 front and 104,883 oblique pixels including known background. The unlabelled remainder, 1,038,661 front and 1,186,693 oblique pixels, is excluded. These IoUs measure the annotated domain only. Broader outlines, independently calibrated cameras and a new view of the same surface are required to evaluate whole-chair reconstruction accuracy.

## Supply your own camera set and patches

Follow the [input manifest](manifest.json). Provide two or more `fit` views, each with its own original photo. Supply additional `check` views to measure the selected state once its fit is complete. The driver reserves Android annotations with role `holdout` for checking. Each view uses the same P3D file, native grammar evaluation time, seed, albedos and grammar-defined lights. Provide the eye and look-at points in the grammar's 3D frame and the vertical field of view in degrees. The driver decodes and EXIF-orients original photos, reads their original-file SHA-256 and converts byte sRGB to linear RGB for comparison.

For each view give `annotation` pointing to the Android-exported polygon JSON, or `target_id` pointing to an integer PNG / NPY raster. A polygon file needs original oriented `width`, `height` and `polygons`, each with `owner` and a list of `[x,y]` points in source image-edge coordinates. Add `background` and `exclusions` as lists of polygons and `sourceSha256` to verify image identity. Sampling uses pixel centres. Unmarked, disputed and excluded pixels contribute no evidence. With a complete ID raster, ID 0 means known background or other geometry; supply a matching `valid` mask for unreviewed regions. When overlays share a physical part ID, their union is scored as that part. A seam or crossing within one part does not by itself introduce a second 3D owner.

| Code | P3D spatial object ID | Meaning |
|---:|---|---|
| 0 | Other/background | Known negative |
| 1–4 | LegFL, LegFR, LegRL, LegRR | Four physical legs |
| 5 | SeatSupport | Seat and base |
| 6 | Backrest | Backrest |
| 7 | ArmLeft | Arm on the X-negative side in this example |
| 8 | ArmRight | Arm on the X-positive side in this example |

The native option `--export-surface-frame NEW_DIR` uses the nearest rasterized fragment for both RGB and owner. Spatial object names are case-sensitive; other geometry still occludes named parts. `--base-color R G B` supplies a fixed linear fallback. Optional `--surface-palette FILE` provides lines of `ObjectID R G B` for per-part fixed colours. Reusing one material on multiple objects preserves their distinct IDs. The existing `--export-leg-frame` keeps its four-leg schema and treats all other objects as zero. External OBJ triangles have no spatial object bindings and are refused for labelled export.

The output contains the fixed target fingerprint and source digest for each view, per-part and per-view matched, missing and extra pixel counts, coverage, IoU, RGB sum, ties and failure reasons. A wrong-owner pixel is a miss for its target and a spill for its apparent owner. Tables may use the legacy diagnostic keys `leg` or `per_id`; IDs 1–8 use the mapping above. A `no_match` outcome leaves all check images unopened. Reproduction on a generated two-fit/one-check dataset recovered the planted grammar time uniquely and reached labelled IoU 1.0 on the separately rendered check pose.
