# Fit one camera and light model across images

Build and run from the ProGen3D checkout.

```sh
make -f ScreenArray.mk -j2 screen-array
./screen-array --multi-image path/to/manifest.json
```

On Linux installations with only the versioned JsonCpp runtime library, set
`JSONCPP_LIBS` to its path when building.

Start with [multi_image_consistency_manifest.example.json](multi_image_consistency_manifest.example.json).
Set the following manifest fields. Relative paths are resolved from the manifest directory.

| Field | Use |
|---|---|
| `scene`, `leg_model` | Base ProGen3D grammar and one shared triangle OBJ containing the geometry to render, including the chair legs. |
| `material`, `env_registry` | SOR material alias and optional registry override. The default alias is `SOR_ChairFabric`. If the manifest omits the registry, the command uses `PROGEN3D_SOR_MATTE_REGISTRY`. |
| `views` | At least two named views with one or more `fit` views. Each supplies an image and camera `eye` and `lookat`. A `holdout` uses its supplied pose and cannot affect selection. |
| `score_mask`, `occlusion_mask` | Optional per-view masks sized to the image. Values of 128 or above mark included target silhouette pixels and excluded occluded pixels, respectively. Use a complete target mask for the shared geometry comparison. |
| `leg_landmarks`, `camera_search` | Optional per-view 3D world and 2D pixel correspondences and a fit-view camera helix. Set `visible: false` or `occluded: true` on hidden landmarks. |
| `fov` | Shared vertical field of view in degrees. Defaults are `min: 20`, `max: 80`, `step: 5`, and `fine_step: min(1, step / 2)`. |
| `light_candidates` | Optional complete scene entries with `name`, `scene` and optional `complexity`. Use these for comparisons of point, directional, or combined rigs. Omitting the array or giving an empty array includes the base scene as the starting hypothesis. |
| `light_search` | Optional grid object or array of grid objects. Each uses a `light_id` from its `scene` or from the base scene. Grid axes are `types`, `positions`, `directions`, `intensities`, `intensity_units`, `colors`, and `ranges`. `lumens` is an alias for `intensities`. The default grid limit is 256 combinations per specification. Use explicit complete scenes to vary multiple emitters together. |
| `base_color` | Optional known constant albedo given as three linear RGB values from 0 to 1. Without this option, the renderer uses the input image as its base color, matching the legacy screen-array workflow. |
| `score_policy`, `warning_policy` | Optional score weights and warning thresholds. The defaults match the reference workflow. |
| `output` | Report path. Defaults to `<manifest-stem>.report.json`. The winning grammar is written beside it as `<report-stem>.selected-light.p3d`. |

The report records ranked light and FOV candidates, visible leg landmark
diagnostics, per-view silhouette IoU and boundary distance, linear RGB error
and pixel coverage, SHA-256 hashes, and consistency warnings. The coarse
and fine passes reuse one set of decoded images and masks, with a 512 MiB
decoded input limit. A valid fit can still have weak camera or light evidence.
Use the per-view data and warnings to assess the result.

The CPU scorer evaluates point and directional contributions, including
multiple emitters. It reports unscored emitter types and requested light
cast shadows. The camera depth buffer models occlusion from the camera.
A shared fitted FOV assumes a centered principal point and zero lens distortion.

The legacy JSON and TSV `--batch-manifest` interfaces still emit newline
delimited audit rows. The Python driver remains available for comparisons
with the previous workflow. Production fitting uses the native command.

## Migration verification

The native command ran with an empty environment apart from a `PATH` that
contained no executables. On synthetic and four-view chair fixtures, it matched
the corrected reference for candidate order, scene hashes, winning grammar
bytes, compared pixel counts, and warning codes. Compared floating-point
metrics agreed within relative tolerance `1e-7` or absolute tolerance `1e-8`.
The reference needed two corrections before comparison. The Python driver now
serializes paths as strings, and the renderer writes a single separator before
the light audit.

A synthetic capture made with a known directional light and 32° vertical FOV
recovered both and had a mean linear RGB fit error of 0.00370. Changing only the
holdout image left the winner, candidate order, FOV, and fit-view poses
unchanged. Identical inputs produced identical reports. Invalid mask dimensions
and output paths that overlapped input files failed without writing a new
report. Both legacy batch formats ran successfully.

The chair fixture searched 29–33° with three fit views and rear view 1308 as
the holdout. The selected 29° was at the low end of that search window, and the
fixture supplied no leg landmarks for an independent focal estimate.

| Image | Role | Silhouette IoU | Mean linear RGB error |
|---|---|---:|---:|
| 1285 | Fit | 0.800 | 0.170 |
| 1297 | Fit | 0.760 | 0.182 |
| 1307 | Fit | 0.799 | 0.232 |
| 1308 | Rear holdout | 0.542 | 0.066 |

The report flagged inconsistent silhouette fit across the views. A low RGB
error on the rear view did not resolve the weaker silhouette overlap.
