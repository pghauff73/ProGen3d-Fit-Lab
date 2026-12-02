# Multi-image camera and light model: implementation

> Archived implementation notes. See the [native run guide](../examples/SCREEN_ARRAY_MULTI_IMAGE.md) for the current C++ command and verification.

## What is implemented

The `screen-array` fit driver now compares a single shared lighting grammar and one shared vertical field of view across a set of images. Each view supplies its own camera eye and look-at point, so camera position and orientation can change while projection intrinsics remain shared. The optimizer evaluates one FOV candidate jointly over all `role: "fit"` views. Rows marked `role: "holdout"` are rendered and reported but do not affect candidate selection.

The C++ `--fov-sweep MIN MAX STEP` option evaluates the full coarse FOV grid in one process for an image and light hypothesis. Each candidate uses the same grammar time (`t=0`), so a change in FOV cannot also move a time-dependent light, material, or object. The Python driver refines the best coarse FOV at a smaller step for each shared-light hypothesis, then chooses the combined fit with silhouette, RGB, and emitter-complexity terms.

The manifest may compare explicit scene grammars with `light_candidates`, or generate a bounded grid for one named light using `light_search`. A generated grid can vary light type, position, direction, intensity, photometric unit (`lumens`, `candela`, or `lux`), RGB color, and range. Candidate grammar audits report emitter family/count, positions/directions, intensity/unit, color, range, and shadow settings. One selected grammar is copied beside the JSON report as `*.selected-light.p3d` so a generated winner remains usable after the process exits.

The JSON report contains the selected shared FOV, focal length normalized by image height, per-view camera model, light inventory, RGB distance, silhouette IoU and pixel coverage, joint fit score, candidate ranking, holdout rows, hashes, and warnings. Visible leg landmarks can independently estimate focal length; points marked occluded or invisible are omitted. Camera conflicts are flagged when these independent estimates disagree with the shared FOV. Missing or degenerate landmark sets produce an explicit `CAMERA_INTRINSICS_UNVERIFIED` warning.

## Running it

Build from `work/progen3d`:

```sh
make -f ScreenArray.mk -j2 screen-array JSONCPP_LIBS=/usr/lib/x86_64-linux-gnu/libjsoncpp.so.26
```

Prepare a JSON manifest using `examples/multi_image_consistency_manifest.example.json`. For each view provide:

- a unique `name`, image path, camera `eye` and `lookat` positions;
- `role: "fit"` or `role: "holdout"`;
- an optional complete target `score_mask` and an optional mask of target pixels known to be occluded;
- optional visible chair/leg correspondences with world and image coordinates.

`score_mask` is the complete silhouette of the geometry passed to the renderer. It is not a leg-only mask. Occluded pixels in the mask are excluded from IoU and RGB scoring. Use holdout for a rear image that should check the solution without steering it.

To compare point and directional lighting while searching intensity and placement, add a bounded grid like this to the manifest (adjust `light_id` and ranges to the grammar):

```json
{
  "light_search": {
    "name": "key-light",
    "light_id": "ChairKey",
    "types": ["Point", "Directional"],
    "positions": [[-1.0, 1.2, 0.8], [0.0, 1.8, 1.2]],
    "directions": [[0.0, -1.0, 0.0]],
    "intensities": [700, 1100, 1500],
    "intensity_units": ["lumens"],
    "colors": [[1.0, 1.0, 1.0]],
    "ranges": [8, 12],
    "max_candidates": 100
  }
}
```

The Cartesian product is capped by `max_candidates` (default 256); keep grids small enough for a practical render. The grammar must contain the named `Light(...)`. For directional lights, provide directions that point along the emitted rays, consistent with ProGen3D grammar semantics.

Run the joint search with:

```sh
python3 tools/multi_image_consistency.py \
  --manifest path/to/views.json \
  --screen-array ./screen-array \
  --scene path/to/base.p3d \
  --leg-model path/to/shared-chair-and-legs.obj \
  --material SOR_ChairFabric \
  --fov-min 25 --fov-max 70 --fov-step 5 \
  --output path/to/multi-view-fit.json
```

The output is the JSON report plus `multi-view-fit.selected-light.p3d`. Paths inside the manifest resolve relative to the manifest file. `--env-registry` can supply a custom SOR material registry.

## Findings and constraints

- Shared FOV is actively optimized over the fit images; camera extrinsics are supplied by the caller and are not yet optimized automatically from image features. A wrong eye/look-at pose will therefore bias the selected FOV and lighting.
- The images are processed one view at a time. Each view's FOV sweep reuses the decoded image within its C++ process, but all images are not yet resident in a single C++ batch process. This is functionally joint scoring, not the planned fully in-memory multi-image renderer.
- The generated `light_search` varies one existing light declaration. It compares point/directional/spot/area hypotheses and intensity variants for that emitter. To test two or more simultaneous emitters, provide explicit `light_candidates` scene grammars containing each complete rig; the active emitter penalty discourages unnecessary sources.
- Shadow-enabled state and softness are audited from each grammar and the renderer's existing visibility/shadow path is used. The generator preserves those settings; it does not yet search shadow softness or solve per-emitter shadow parameters.
- Silhouette IoU is for the full rendered geometry against a complete target silhouette. A shared OBJ hash confirms the same leg mesh is used, but this pass does not yet isolate a leg-only silhouette score. Separate leg masks would require a distinct leg-visibility scoring channel.
- RGB distances use the renderer's current material and lighting implementation. Unknown camera response, tone mapping, white balance, compression, and changing studio illumination can make a physically correct light rig unidentifiable; near-equal alternatives are reported as ambiguous.
- Candidate scores are comparative, not calibrated probabilities. Use the holdout view and independent leg landmarks to detect overfit and inconsistent camera assumptions.

## Verification performed

- `screen-array` rebuilt successfully after the FOV sweep was changed to hold grammar time fixed.
- `multi_image_consistency.py` passed Python bytecode compilation and its CLI help rendered successfully.
- No image-set fitting run was performed in this implementation pass, so there are no measured chair camera or light results to report yet.
