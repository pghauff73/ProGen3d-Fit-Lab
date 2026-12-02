# Native screen-array calculation events

The included adapter runs on Python 3.9+ using the standard library. It serves the self-contained Fit Lab HTML and reads NDJSON from standard input. Open its URL on the same computer as the native executable. A normal native run supplies a frame audit after each flushed frame. The optional patch adds calculation events during a native frame.

## Apply and build

The patch targets the ProGen3d-Fit-Lab repository at commit `daf03e9ee3016e4a3661114748a406abbdee6f86`. Its original `screen-array/tools/sor_screen.cpp` Git blob is `217bc8c271fafcf47d3c916bf173aadd0f730000`. In a clean checkout of Fit Lab at that commit:

```sh
git apply --check /absolute/path/screen-array-calculation-trace.patch
git apply /absolute/path/screen-array-calculation-trace.patch
```

Use the repository's [overlay build instructions](https://github.com/pghauff73/ProGen3d-Fit-Lab/blob/daf03e9ee3016e4a3661114748a406abbdee6f86/screen-array/README.md) to place the patched sources into a compatible, disposable ProGen3D source checkout. Include the new sibling `tools/ScreenTrace.hpp` next to `tools/sor_screen.cpp`. Build there with `make -f ScreenArray.mk -j2 screen-array`.

## Monitor one native run

From the compatible ProGen3D checkout, supply a real reference image and replace the two absolute paths below. This example evaluates the repository's shipped walk grammar at frame zero.

```sh
PROGEN3D_SOR_MATTE_REGISTRY=examples/sor_screen_walk.tsv \
PROGEN3D_SCREEN_TRACE=stages \
./screen-array examples/sor_screen_walk.p3d /absolute/path/reference.png 1 2 1 forward \
  --scores-only --score-frame 0 | \
python3 /absolute/path/native_stream.py --html /absolute/path/ProGen3D_Fit_Lab_Animated.html --port 8765
```

Open `http://127.0.0.1:8765/?native=1`. The adapter listens on IPv4 loopback. It runs no commands. Point it at a saved native NDJSON recording using shell input redirection for replay. The bridge retains the latest 1,024 compact records for recent history and reconnection. It reports when earlier records fall outside that window. Use a shell tee before the adapter if the complete native audit must be retained on disk.

| PROGEN3D_SCREEN_TRACE value | Native output |
| --- | --- |
| Unset or empty | Original frame and superposition output. |
| `stages` | Grammar evaluation, camera parameters, generated/cached geometry summary, and frame completion. |
| `X,Y`, e.g. `120,160` | Stage events plus triangle projections intersecting that sample's bounding boxes, barycentric tests, depth competition, winning surfaces, shaded emitters, masking, and scored RGB residual at that image pixel where those calculations occur. Origin is top left; coordinates must be inside the supplied image. |
| `all` | Stage events, clipped-vertex counts, eligible projected triangles, and every instrumented sample. Very high output volume; choose a small test image and a single frame first. |

With tracing enabled, use `--scores-only` or `--score-frame`. Each new row has `type="calculation"`, a native frame index, a stage name, and named numeric operands/results. Infinite previous pixel depth and unavailable silhouette IoU are serialized as JSON null. The adapter emits them as `native.calculation` and preserves existing frame scores as `native.frame`. A `native.stream.end` record denotes input EOF. Existing clients that expect a pure list of score rows, including the unmodified Python multi-image ranker, should run without the trace environment variable.

The hook instruments named algorithm calculations in the CPU renderer. Skipped lights, invisible samples, cached raster work, and operations inside the underlying grammar parser do not produce fabricated numeric events. Wall-clock records in the bridge are receipt times. An unmodified native binary supplies its normal frame audits.

## Verification

- Checked patch application against the exact upstream renderer Git blob in a clean tree.
- Built the C++17 trace writer and mode-selection harness with `g++ -std=c++17 -O2 -Wall -Wextra -Werror`. Exercised disabled, stages, one-pixel, all-sample, invalid coordinate and missing scores-only modes. Its emitted NDJSON passed the bridge decoder with a non-finite previous depth represented as null.
- Tested loopback SSE using native-format fixture rows, live delivery before EOF, history replay, invalid and oversized line recovery, and field filtering.
- The full native application was not built or run here. The Fit Lab repository is an overlay and this environment lacked its parent build dependencies. Validate desktop renderer and CLI parity in a compatible checkout before relying on measured native results. Synthetic browser fit results are a separate demonstration.
