# screen-array CPU fitting tools

This folder contains the screen-array-specific implementation and examples. It is an overlay for a compatible ProGen3D checkout, not a standalone build: the C++ program uses ProGen3D grammar generation, lighting, mesh, image, and material code from the application.

## Contents

- `tools/sor_screen.cpp`: CPU perspective rasterizer, z-buffer, shading, mask and RGB scoring, FOV sweep, and JSON audit output.
- `tools/multi_image_consistency.py`: joint scoring across fit and holdout images, shared-FOV search, candidate light grammar evaluation, and consistency warnings.
- `ScreenArray.mk`: Make target included by the ProGen3D root Makefile.
- `include/sor/MatteRegistry.h`: optional SOR material registry adapter.
- `examples/`: manifest template, grammar walk, and sample material registry.
- `docs/`: implementation notes, usage, and known constraints.

## Build in ProGen3D

Copy these paths into the matching paths of a ProGen3D checkout, then build from the project root:

```sh
make -f ScreenArray.mk -j2 screen-array
```

Depending on the machine's jsoncpp pkg-config setup, pass `JSONCPP_LIBS` explicitly. For example:

```sh
make -f ScreenArray.mk -j2 screen-array JSONCPP_LIBS=/usr/lib/x86_64-linux-gnu/libjsoncpp.so.26
```

## Multi-image fitting

From the ProGen3D root, use the example manifest as a schema reference:

```sh
python3 tools/multi_image_consistency.py \
  --manifest path/to/views.json \
  --screen-array ./screen-array \
  --scene path/to/chair.p3d \
  --leg-model path/to/shared-chair-and-legs.obj \
  --output path/to/multi-view-fit.json
```

The driver searches one shared vertical FOV across the fit views. Each view keeps its supplied camera eye/look-at pose. Holdout views are reported but excluded from candidate selection. Optional light grids are described in `docs/MULTI_IMAGE_CAMERA_LIGHT_IMPLEMENTATION.md`.

The renderer currently uses one image per process run; the driver combines the per-view metrics. Camera poses are supplied rather than automatically recovered, and the supplied score mask represents the complete target geometry rather than a leg-only silhouette. See the implementation note for other scope limits.
