# Native P3D leg geometry and visible ownership

The [photographic grammar](Photo_Fitted_Chair_Legs.p3d) describes four capped tapered sweeps and an occluding seat at photographic grid state 102. The [synthetic grammar](Fitted_Chair_Legs.p3d) uses splay parameter 0.609375. Both place the floor at Y = 0, with +Z forward. Each P3D leg has 32 circumferential segments. The upstream tapered-sweep parser, validator and mesher produce 128 triangles per leg.

## Export a native frame

Build the [screen-array overlay](../../README.md) in a compatible ProGen3D checkout with `make -f ScreenArray.mk -j2 screen-array`. Set `PROGEN_ROOT` to that checkout and start the commands below in `screen-array/leg-matcher/` of Fit Lab. The reference PNG preserves the original photograph's dimensions. The eye and target below reproduce the archived front-camera convention at the assumed 27° vertical FOV.

```sh
LEG_MATCH="$(pwd)"
mkdir -p _generated
python -c "from PIL import Image; Image.open('inputs/Screenshot_20261129_082631_Chrome~2.webp').convert('RGB').save('_generated/front_reference.png')"
(
  cd "$PROGEN_ROOT"
  ./screen-array "$LEG_MATCH/native/Photo_Fitted_Chair_Legs.p3d" "$LEG_MATCH/_generated/front_reference.png" 1 1 1 forward \
    --camera 0.0150910674 0.9368270321 4.0357953668 -0.0073139659 0.7082675501 0.0334544585 27 \
    --sequence 1 --base-color 0.55876291 0.37462631 0.19049011 \
    --export-leg-frame "$LEG_MATCH/_generated/native-front"
)
```

Choose a **fresh output directory** on each run. For a schedule with several frames, pass `--score-frame INDEX` to choose one. The input grammar must preserve spatial object IDs for the four legs. An unlabelled OBJ cannot supply the required mapping.

| Spatial object at the depth-winning fragment | Owner code |
|---|---:|
| LegFL | 1 |
| LegFR | 2 |
| LegRL | 3 |
| LegRR | 4 |
| Other scene geometry or background | 0 |

The seat and other unlabelled objects still participate in depth testing. `rgb.npy` is a height × width × 3 clipped linear RGB float32 array. `owner_id.npy` is a height × width uint8 image. `frame.json` records the export and describes the two buffers for a render-stack manifest. For a manifest outside the export directory, use its relative prefix for both paths in frame.json's `render` record. Keep each geometry's camera, resolution and image orientation aligned with its fixed photo target. The [Python scorer](../score_render_stack.py) reads these two NPY formats directly. Its [example generator](../make_stack_example.py) creates a complete three-view manifest.

The fixed wood albedo comes from the [photographic appearance sidecar](Photo_Fitted_Chair_Legs.material.json). Pass its three `base_color` numbers explicitly. The native positional export uses its existing shading and a global base colour. The archived reference fit uses distinct leg and seat albedos; the published photographic scores are the reference-renderer measurements.

The command above was replayed with the native host executable and the actual photographic grammar. It rendered the seat plus four leg primitives. The original-size front frame contained 17,163 FL, 17,242 FR, 5,641 RL and 5,377 RR pixels. The colour array was 1133 × 988 × 3 and the ID array 1133 × 988. This command supplies no scene light, so its dark RGB frame demonstrates export and ownership. Reproducing photographic RGB costs also requires matching the illumination and shading.

## Regenerate the geometry

From the matcher directory:

```sh
mkdir -p _generated
python native/export_grammar.py --source photo --out _generated/Photo_Fitted_Chair_Legs.p3d
python native/export_grammar.py --source synthetic --out _generated/Fitted_Chair_Legs.p3d
```

The exporter defaults to the checked-in result for its selected source. Pass `--results _generated/photofit_results.json` or `--results _generated/demo_results.json` after an independent replay. The [descriptor check](verify_sweeps.cpp) exercises the upstream ProGen3D grammar parser, validator and mesher for these sweeps. The original descriptor check used ProGen3D revision `56fa6c9e2e959e7a2b73a27c0ed0b85d9cdd3410` and GLM 1.0.1.
