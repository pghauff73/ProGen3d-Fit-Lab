# Connected pixels, flow and chair surfaces

## Try the source-pixel workflow

1. Open **Projects → Inspect connected pixels** in the Android app. Select **Front** and **Whole image**. For the original connected-square study, use 3×3, RGB distance 12, 10% internal links and two contacts. Choose **Group squares**. Tap the backrest to inspect the four source-pixel comparisons and the tile decision. The older registered eight-neighbour inspector remains accessible from the patch comparison.
2. For a single-step reproduction use a 7×7 square, stride 3, random seed 73, source centre (320,320), a 50% minimum blockade length, 25% maximum width and 50% minimum measured coverage. Reset and advance. The first 29 moves go right. At step 30 the rectangle centred at (410,320) is refused, preserving the 658 pixels accumulated so far.
3. **Route flow** computes cardinal shortest routes on the measured field. **Advance flow time** moves simultaneous fronts, tracks passage demand for each connection type, and releases capacity as fronts leave. Several connected-area fronts can exhaust their allowance while a boundary front continues through the same place. The converse also holds. A point crossing adds zero load, even at a shallow angle. The boundary tracer follows the incoming bend first and can only jump to a compatible observed continuation. Inspect a junction to see the pairing and its uncertainty. **Negotiate circulation** adjusts source-supported paths to reduce rapid turning and same-type shared travel. Compare calm motion with forward-and-reverse travel in the [clock experiment](oscillating-flow.md).
4. **Colour and lines** measures the exact RGB frequency distribution and closest/farthest distinct colour pairs in the seed neighbourhood. Palette-group density cells propose thick segments. The original colour residual, flank contrast and supported length determine which segment is displayed for each colour. The 24 radial probes compare each square with the running median.
5. On the oblique photo, choose **Use supplied tuft corners → Fit sides to corners**. Review all four sides before **Accept surface**. On the front photo inspect the competing right seam. For new photos use **Mark four corners**, or **Find boundaries** to start from measured links. These modes record the origin of their evidence. A user-adjusted outline is a manual revision.
6. In a project, open **Patches → Inspect original pixels**, review and name the physical surface, and choose **Use as project patch**. **Export annotations** writes source coordinates, reviewed ownership and validity for the multi-view screen-array fitter. The fitted grammar is shared across views. Colour is scored where the observed owner and frontmost rendered owner agree.

![Measured links across the lower tuft crease and the original walker stopping at the seam](front-pixel-verification.png)

## What the runs recovered

| Run | Result |
|---|---|
| Front connected-square reproduction | 110,950 accepted tiles, 226 regions and 211,327 joined sides. Complete tile and region signatures matched the original v11 JavaScript implementation. |
| Source walker and crossing | The Java port matched 99 successive photographic step decisions. Synthetic tests sample simultaneous and staggered arrivals, detours, blocked openings, shallow crossings and two-way independent travel. |
| Independent typed flow | The per-tick positions, speeds, arrival times, demand and capacity matched the isolated reference runs for each type across fourteen combined schedules. Crossings from 0.05° to 180° added zero delay in the synthetic fixtures. |
| Negotiated paths | A dented annular route reached a stable fit in 108 sweeps. Roundness rose from 0.823 to 0.998. A narrow measured ellipse and rounded rectangle remained distinguishable from a circle. |
| Same-type opposition | On the photographed front upholstery, two same-type fronts requested 1 px each in opposite directions on their shared route and transferred zero on tick 1. A separate two-against-one control produced signed transfers of +0.5, +0.5 and 0 px. The [photo experiment](oscillating-flow.md) includes both direction and source coordinates. |
| Independent source-pixel audit | Four tile joins leaked across the manually identified front crease. Holding out a source region before extraction made tile labels and boundary outputs invariant to changes in the withheld RGB. |
| Unseeded photo tracing | At raw RGB cutoff 12 the front and oblique tuft crops produced open traces. Neither crop supported a complete automatic tuft. |
| Guided photo tracing | Four supplied corners per tuft. Oblique passed 4/4 sides. Front passed 3/4 with competing evidence on the right. All five chair control patches were rejected. The side-view armrest seam passed with 549 distinct measured marks. |
| Independent chair silhouettes | Nine eligible chairs from nine COCO photographs with frozen square settings. The mean best single-region IoU, even with label-assisted selection, was 0.176. The dataset labels whole chair instances. These images provide no independent tuft-seam labels. |
| Shared 3D grammar | One parameterised chair with eight named surfaces was evaluated on two original views. See the native example for the supplied observations, camera assumptions and state scores. A separate synthetic held-out view exercises exact ownership and reprojection. |

The archived directional and curve guards were also run independently of the Android port. On the original synthetic holdout of 96 positives the directional method gave mean IoU 0.803 versus 0.709 for the 5% rule, with zero closures on 48 negatives for both. Repeating the 60-case bend-veto experiment reduced false closures from 3/30 to 0/30 and true closures from 27/30 to 26/30. Those measurements belong to the archived implementations.

[Full photographic component evidence and independent-chair results](source-pixel-evaluation.md) · [Java boundary-fit evidence](../../android/tests/java/BOUNDARY_PHOTO_RESULTS.md) · [Multi-view grammar, observations and native fit commands](../../screen-array/examples/chair-surface-fit/README.md).

## Android results

An Android 11 (API 30) x86-64 software emulator decoded the original 988×1133 front photograph and reproduced all 110,950 accepted squares and 226 regions. Grouping took 1.60 s after field preparation in this run, and the sampled Java-plus-native heap rose by 15.56 MiB. Interrupting the worker took 2.27 ms through thread exit. Android 14 (API 34) native-graphics simulator checks separately exercised the mixed-flow bridge, the photo circuit and all eight EXIF orientations. These timings describe the emulator.

The ARM64 0.5.0 debug APK has version code 6. Its APK SHA-256 is `8d51cd3e574e16df38efddf88813cff12bf1b8964c8bfed6ae102a303c53c3ce`. Signature verification and 16 KiB ZIP alignment passed. Its debug signer differs from the published 0.4.1 preview. Installing in place over that preview requires the original signing key. The native renderer was also exercised on the desktop. Physical ARM64 runtime and performance are unmeasured.

## Reproduce

From the repository root, with a JDK, Python and Pillow available, run the host checks below. The Android README lists build dependencies. The independent silhouette audit also needs NumPy and the original COCO128-Seg archive identified in its report.

```sh
android/tests/java/test-connected-squares.sh
android/tests/java/test-walker-flow.sh
android/tests/java/test-typed-flow.sh
android/tests/java/test-counterflow.sh
android/tests/java/test-photo-flow-parity.sh
android/tests/java/test-circular-clock.sh
android/tests/java/test-negotiated-flow.sh
android/tests/java/test-circulation-geometry.sh
android/tests/java/test-boundary-photo.sh
android/tests/java/test-pixel-proposals.sh
android/tests/java/run-chair-leg-photo.sh
```

The synthetic flow cases establish reproducible behaviour under the stated occupancy model. The chair examples establish single-source reproduction and guided recognition in those images. Automatic corner discovery and inference of depth ownership where photographed seams cross still require additional labelled views.
