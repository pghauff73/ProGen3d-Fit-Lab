# screen-array CPU fitting tools

This folder contains the screen-array-specific implementation and examples. It is an overlay for a compatible ProGen3D checkout, not a standalone build: the C++ program uses ProGen3D grammar generation, lighting, mesh, image, and material code from the application.

## Contents

- `tools/sor_screen.cpp`: CPU perspective rasterizer, z-buffer, shading, mask and RGB scoring, FOV sweep, and JSON audit output.
- `tools/ScreenArrayMultiImage.cpp` and `tools/ScreenArrayBatch.h`: native multi-image search, light candidates, diagnostics, and report output.
- `tools/multi_image_consistency.py`: Python reference for comparison.
- `ScreenArray.mk`: Make target included by the ProGen3D root Makefile.
- `include/sor/MatteRegistry.h`: optional SOR material registry adapter.
- `examples/`: manifest template, grammar walk, and sample material registry.
- `docs/`: implementation notes, usage, and known constraints.

The [20,000-word screen-array algorithm guide](docs/SCREEN_ARRAY_ALGORITHM_0.4.md) traces the implemented renderer, native multi-image search, warnings, patch texture scoring, and Fit Lab 0.4 Android integration.

## Leg fitting

The [four-leg matcher](leg-matcher/README.md) includes a runnable photo fit, synthetic recovery test, native grammar exports, and a file-based scorer for rendered candidate states. Each grammar state is shared across the fit cameras. A held-out camera is evaluated only after selection.

To reproduce the two-view photo fit from this directory:

```sh
cd leg-matcher
python -m pip install -r requirements.txt
python photofit.py
```

For native renders, the `--export-leg-frame` option writes aligned linear RGB and frontmost semantic leg IDs. See [native frame export and scoring](leg-matcher/native/README.md) for the mapping, command and file formats.

## Build in ProGen3D

Copy these paths into the matching paths of a ProGen3D checkout, then build from the project root:

```sh
make -f ScreenArray.mk -j2 screen-array
```

Depending on the machine's jsoncpp pkg-config setup, pass `JSONCPP_LIBS` explicitly. For example:

```sh
make -f ScreenArray.mk -j2 screen-array JSONCPP_LIBS=/usr/lib/x86_64-linux-gnu/libjsoncpp.so.26
```

## Fit eight named chair surfaces

The [two-photo chair surface fit](examples/chair-surface-fit/README.md) runs a single P3D grammar at different integer times, exports depth-tested part IDs and fixed-material linear RGB, applies per-view and per-surface gates, then ranks eligible times by the summed same-owner RGB distance. It accepts the original-image polygons exported by the Android pixel inspector and lossless ID/validity rasters.

## Multi-image fitting

Run from the ProGen3D root, using the example manifest as a starting point:

```sh
./screen-array --multi-image path/to/manifest.json
```

The native command fits shared vertical FOV and lighting across the fit views, evaluates holdouts at their supplied poses, and writes the report and winning grammar. See the [native run guide](examples/SCREEN_ARRAY_MULTI_IMAGE.md) for the manifest fields, verification results, and renderer limits.
