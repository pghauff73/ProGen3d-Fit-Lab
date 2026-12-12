# Fit Lab implementation plan

## Version 1.4 progress

| Priority | Implementation | Evidence and remaining work |
| --- | --- | --- |
| Clutter | Automatic offline selection and a second chair pass | Four kitchen views ran unattended. Verify shadows and thin supports on other scenes. |
| Dimensions | Compare lengths against the fitted mesh, with tolerance and signed error | Synthetic controls passed the 5 mm example. Independent tape readings still needed. |
| Shared curves | Camera folds, smaller handle steps and rollback | Ten-camera evaluation favours the original. Collect new poses. |
| Android performance | Camera and speech state, memory and thermal sampling, bounded projection load | Both variants build. Run on a physical device. |
| Coverage | Clock, table and chair plus five controlled fixtures | Add real reflective, transparent and low-contrast objects. |

See the [1.4 results and test procedure](FIELD-TESTS.md).

## Version 1.3 implementation plan

Goal — make a useful first model quickly, then show what the photographs actually establish. Preserve existing projects, signed activation, offline execution and source images. Work in this order so a bad input cannot masquerade as a better solver.

| Phase | Change | Evidence required before shipping |
| --- | --- | --- |
| 1. Capture | Keep Camera and Add photos first. Offer a method suggestion after capture, switch routes with the same photos, check clipping, sharpness, light, duplicates and background. Offer foreground and background taps, tracing, retake and removal. | Compare segmentation to the four original chair traces and the clock and table traces. Exercise denial, cancellation, a blank image and a clipped subject. |
| 2. Geometry | Keep the rapid normalized preview. Record angles per view, support a known scale and a common lens estimate with an optional square reference. Improve the chair search with a second lens range and repeated shape passes. | A perpendicular box view must restore depth. Check a known camera on synthetic views. Keep pose, dimension and shape evidence separate. Test the camera model with held-out observations excluded. |
| 3. Decisions | Reserve check views, compare competing projections to request the most informative next angle, expose mean, worst and held-out errors. Route warnings to the relevant tool. Keep the original when curve handles regress. | Changing reserved silhouettes must leave training geometry unchanged. Test a tie, a failed curve update, rollback, one-view drafts, and the ten-camera study. |
| 4. Delivery | Keep appearance, motion, voice and history secondary. Recheck edited geometry. Add stable six-part names to every generated chair. Validate P3D and OBJ exports. | Reopen emitted files, test all six native owner IDs, check preview parity, rerun the workspace suite and both Android builds. Record unresolved risks in the release notes. |

## Implementation status

All four software phases are implemented in 1.3. [The study](ACCURACY.md) records the measured outcomes and controls. The foreground path requires intervention on the kitchen series. The application asks for confirmation or correction and leaves a draft available when independent checks are missing.

## Remaining field validation

Use known-size objects with independently measured camera positions and a fresh unseen view. Keep a second capture series out of parameter tuning. Check camera permission denial, returning from the system camera under memory pressure, local speech, saving and reopening, and thermal performance on physical ARM64 devices. Repeat on matte, glossy, thin and disconnected objects. Record worst-view IoU, boundary error, physical dimension error and time to a usable grammar separately. Do not infer millimetre accuracy from mask agreement.
