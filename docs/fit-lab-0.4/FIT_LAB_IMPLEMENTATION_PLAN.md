# Fit Lab Android implementation plan

**Revision 2 · 2 December 2026 (Brisbane)**

Review scope includes the available Fit Lab conversation, uploaded patch experiments, research and redesign documents, generated images saved in this workspace, and the current Android source and APK. Other chats were inaccessible from this workspace. This revision records the 0.3 checkpoint and turns the texture and curvature proposals into explicit implementation and validation steps. [Prior recovery note](./FIT_LAB_PATHWAY_RECOVERY.md) · [Expanded specification](./FIT_LAB_EXPANDED_FEATURE_SPEC.md) · [UI research](./FIT_LAB_UI_DATA_AND_RESEARCH.md)

## Outcome and starting point

Deliver an offline Android workflow that imports chair photos, fits a four-legged chair, inspects the result and native diagnostic evidence, and exports the accepted OBJ, P3D, and JSON. Within that workflow, a user can match a surface patch across photos, extract its appearance, adjust its texture mapping, and validate it against a separate photo.

Fit Lab 0.3 already imports photos into the patch workspace, registers a planar region using four ordered landmarks, fits a Bézier footprint from independent outlines, and displays local photo-to-photo RGB residuals. The native Android sample fits lighting and vertical FOV for a supplied mesh. Those capabilities are the starting point. Real-photo chair-mesh generation, the redesigned workspace, texture extraction, and device qualification are open. Start by recording the working-tree source and toolchain used for the next APK so test evidence can be tied to a build. [0.3 screenshot](./Fit-Lab-patch-workspace.png) · [Current Android workflow](./ProGen3d-Fit-Lab/android/README.md)

## Evidence to carry forward

| Evidence | Consequence for implementation |
| --- | --- |
| **Android 0.3** · The arm64 debug APK checksum was reverified. The earlier build passed lint, signature and Chromium checks. Android instrumentation compiled and still needs execution on a physical handset. Version 0.3 shares the 0.2 signing key. | Reuse the working patch workspace, Android document picker and native bridge. Verify device import, resume and upgrade early. Pin the actual integration source for the next APK. The 0.2 GitHub artifact branch is a binary distribution point. [APK checksum](./ProGen3D-Fit-Lab-0.3-arm64-debug.apk.sha256) |
| **Three separate scoring paths** · Native screen-array fits a supplied mesh and returns whole-view RGB and silhouette evidence. The older synthetic demo has a part-ID leg IoU. The 0.3 patch tool compares rectified photo previews and fits a 2D outline. | Give each score its source and scope in the UI and export. The 0.3 photo-to-photo residual remains useful for registration review. Introduce rendered-to-photo patch RGB separately once the native material and local evidence feed exist. [Algorithm investigation](./FIT_LAB_SCREEN_ARRAY_RGB_PATCH_INVESTIGATION.md) |
| **Native holdout regression** · In the bundled fixture, changing only the holdout's colour raised its RGB mean from 0.00151 to 0.12545. It left the selected light, shared 34° FOV and 0.00355742795 fit loss unchanged. | Keep this fixture as a repeatable regression. Apply the same isolation to extraction, texture transform proposals, patch geometry and chair selection. A held-out photo may change its own diagnostics. |
| **Reported patch studies** · The sampled flat-plate search preferred zero texture strength. One square comparison reported 0.07960 for a shallow cap and 0.08171 for a flat square with model-projected masks. A separate cap search ended at its maximum tested rise. The four-view uniformity test had no passing starter, and only one view supplied consecutive strips for a second difference. | Keep flat and shallow variants. Trace independent masks, retain texture-off as the baseline, and treat sparse luminance trends as proposals for testing. The uploaded notes report these results. Their underlying experiment archives were unavailable here. |

## Screen map and design references

Use the paper-blue palette and viewport-first layout. Keep the portrait filmstrip visible below the viewport and use side-by-side comparison at wider window widths. The mockup numbers and warnings are illustrations. In the real UI, native candidate losses sort from lowest to highest, and warning labels come from the report.

| Screen or group | Implementation target |
| --- | --- |
| Projects and Add photos | Reopen saved projects, pick several photos, identify useful angles, retry individual import failures. |
| Review views | Full photo, fit/holdout role, camera preset and source, physical scale, outline, landmarks and occlusion controls. |
| Fitting | Measured progress, cancellation, and the last accepted result while a new job runs. |
| Result and wide comparison | Photo / Mesh / Overlay, orbit and wireframe, adjustable overlay opacity, photo-matched camera and per-view comparison. |
| Fit details | Exact warnings, Views, Candidates and Raw report. Selecting a warning opens the affected photo. |
| Camera Model | Shared vertical FOV, principal point and distortion assumptions. Per-view pose, its source and landmark reprojection when supplied. |
| Light Model | Shared selected rig and emitter parameters, ranked candidate losses, native emitter/shadow warnings and separate preview lighting controls. |
| Patches | Annotate one physical feature, link it across photos, inspect the shared footprint and RGB residual, and open **Texture**. |
| Texture | Source photos, extracted appearance, coverage/provenance, transform controls, and a held-out validation comparison. |
| Export | Save OBJ, P3D and native JSON for the same revision. Include patch evidence and texture assets when requested. |

[Ten UI screen references](./FIT_LAB_UI_IMAGEGEN_PROMPTS.md) · [Camera Model mockup](./generated_images/exec-12300300-31d7-4882-a459-8672e623e3a8.png) · [Light Model mockup](./generated_images/exec-a34d43a9-2f44-48e5-89dd-3257719cb196.png) · [Multi-image comparison](./generated_images/exec-41d5d177-b677-43e2-a91d-a68d2293b8da.png) · [Patch matching storyboard](./generated_images/exec-299a99cc-2399-453a-b00d-b2507ccbac59.png)

## Texture system

### Patch-local mapping

Store texture asset identity, patch and face ID, local axes and pivot, U/V offset, tile width and height, rotation in degrees, repeat or single placement, and scoring enablement. Use physical units when the project has a measured scale and normalized patch units otherwise. Apply the inverse placement transform when sampling the texture so increasing width makes the visible grain larger. Share the exact mapping convention between WebGL 2 and the native scorer. Keep texture rotation independent of Bézier footprint orientation.

In **Patches → Texture**, allow drag for offset, pinch for size, two-finger twist for rotation, and numeric equivalents. Show the axes and pivot, aspect lock, edge mode, Undo, Reset and Lock. Keep the previous accepted transform while an edit is pending. Show **Preview material** and **Scoring material** clearly. Unlocking a scoring transform creates a new input revision and invalidates dependent scores.

### Automatic extraction and review

1. Select registered fit photos of the same physical face. Record which views are eligible. Reserve an independent same-face holdout for validation. Use the existing homography for planar patches and mesh-based projection only when the surface geometry is available and verified.
2. Rectify each candidate source into patch-local texture coordinates. Use oriented higher-resolution source data when available. Keep the original pixel transform and filter texels for the projected pixel footprint.
3. Apply visible masks and occlusion exclusions. Weight agreement by alignment, view angle and available sharpness. Flag highlights, deep shadows and disagreement as uncertain. Keep low-support or unseen texels marked, and show which photos contributed to each accepted region.
4. Fuse the accepted samples in linear colour and save the candidate texture with confidence and source maps. Label the result **Extracted appearance**. Use **Albedo** only when the capture and lighting calibration support that interpretation. Keep any inpainted pixels marked as preview-only.
5. Suggest grain angle and scale or phase only when measurements support them. Repeating patterns can have multiple valid offsets. Show that ambiguity and let the user edit or leave a value unresolved.
6. On **Validation**, compare **Fixed albedo** and **Accepted texture** with identical geometry, lighting, pose and common scored pixels. Display RGB error, count and coverage, plus silhouette IoU and contour distance. Record fit and holdout results independently. Keep fixed albedo for scoring if a same-face holdout cannot support or validate the extracted texture.

Keep the original native whole-chair score mask and warning semantics. Add explicit native texture asset and mapping support through the multi-image manifest and evaluator. Report the texture hash, mapping, scoring mode, filter choice and excluded support. Preserve the original native JSON and identify local patch metrics separately. The Android JavaScript demo's part-ID patch IoU and photo-to-photo RGB comparison remain separately labelled evidence. [RGB and patch investigation](./FIT_LAB_SCREEN_ARRAY_RGB_PATCH_INVESTIGATION.md)

## Fit experiments and UI evidence

Use the same physical feature and masks across geometry and texture variants. Start with flat square, shallow cap, and flat four-arc Bézier candidates. First compare outline geometry with the rendered contour and allow corner controls to vary only where multiple views support them. Show fit and holdout roles alongside coverage. Keep normalized luminance strip data available as diagnostics with counts, widths and stop reasons. These curves can suggest a change to test. They do not establish a physical curvature angle.

After the outline comparison, run paired **fixed-albedo** tests with frozen cameras and light, then texture-off versus texture-on with geometry fixed, then flat versus curved with one locked accepted texture. Keep the front and rear material domains separate. Holdout evaluation uses a photo of the same face for appearance and may additionally use an opposite-face view for whole-chair silhouette and camera checks. Rank the paired RGB comparisons on identical valid overlap and report separate coverage and contour metrics so losing pixels cannot masquerade as improvement. A native zero-overlap fallback remains in the audit. The UI shows its zero sample count and explains that colour could not be assessed.

### Handoff contracts

- **Project → viewer:** accepted input revision, oriented original and preview transforms, camera metadata and exact viewport projection convention. A known mesh and calibrated cameras are required for the first overlay acceptance test.
- **Patch → texture:** stable patch and face IDs, ordered landmarks, independently traced outlines, occlusion/exclusion masks, local frame, scale source, candidate boundary parameters and eligible fit photo IDs.
- **Texture → scoring:** immutable source and asset hashes, fitting and holdout roles, transform and wrap convention, preserved coverage/confidence, colour-space and filtering conventions, and accepted preview/scoring role. Unsupported emitter and shadow warnings remain native.
- **Fit → export:** accepted revision with mesh, grammar, native audit, independently labelled patch metrics and any accepted texture assets. Keep the previous accepted output available when jobs fail or settings invalidate the newest score.

## Delivery order and acceptance gates

| Phase | Work | Evidence required before advancing |
| --- | --- | --- |
| **1. Project workspace and persistence** | Evolve the Android picker and the bundled workspace into the screen flow above. Store oriented originals, masks, landmarks and immutable accepted revisions. Put jobs off the UI thread. | A real set reopens after force-stop with intact photo identities, coordinate transforms and roles. Cancelled imports and interrupted saves leave the last accepted revision usable. |
| **2. WebGL 2 and native evidence** | Use one WebGL 2 renderer for every live 3D view. Add PBR, reflections, soft shadows, Auto/Maximum quality, native camera overlays, and Light/Camera Model screens. Keep static evidence usable after context loss. Replace electrical effects with flat event arrows and reduced-motion states. | Known native projected pixels align with Overlay within a tolerance declared before testing. Exact warning payloads round-trip. Arrows point only to evidence the event identifies. Check orbit, resize and shadows on a physical arm64 handset. |
| **3. Patch transforms and preview** | Extend 0.3 with patch and face identity, independent masks, texture import and U/V offset, width/height, rotation and edge mode. Add extraction review UI with fixture data so the interaction is testable early. | A directional checker or grain remains attached to the same feature across views. Texture edits leave cameras, anchors and silhouette unchanged. Save/reopen reproduces transforms and asset identity. |
| **4. Extraction and native scoring** | Implement masked multi-view fusion, source maps and validation. Wire the accepted mapped texture to native scoring. Keep albedo and textured comparisons paired and reproducible. | Known-texture fixture checks orientation, scale and sample coverage. A same-face holdout is excluded from extraction and winner selection. Rejected or inferred pixels do not enter the scored set. Export identifies exactly which colour source was scored. |
| **5. Chair geometry fitting** | Fit boundaries first on independently traced masks. Generate chair geometry and P3D from one parameterized definition. Evaluate flat and shallow curved patches with the same locked material before releasing further degrees of freedom. | Recover known dimensions on a synthetic fixture. Validate two supported real chairs with independent masks and holdouts. Retain ambiguous geometry candidates when the evidence cannot distinguish them. |
| **6. Export and APK qualification** | Persist accepted mesh, grammar, native audit, patch evidence and optional texture bundle together. Verify artifacts independently. Build, lint, sign, and validate the APK on a handset. | OBJ and P3D reproduce the accepted geometry. JSON and assets match the accepted revision. Test offline import, cancellation, rotation, low-memory recovery, clean install and a same-key upgrade. |

**First coded slice:** use a known chair mesh and real photos to implement the workspace, camera-matched comparison and texture placement controls with an imported reference texture. That establishes camera and mapping parity before automatic extraction or geometry search. Use the same fixture throughout. Add a same-face holdout before evaluating a texture for scoring. Publish acceptance tolerances with the fixture and record unsupported or unresolved conditions.

## Next verification checkpoint

The next milestone is still open. Obtain a multi-view real chair fixture, an independently known mesh, masks and landmarks, and a same-face holdout. Verify source and overlay projection parity before introducing extraction or fitting curvature. Record performance on a physical arm64 device. Numeric tolerances for projection, usable coverage and memory are to be declared for the fixture before results are judged. Use generated visuals as interface references and source-backed native outputs as test evidence.

This update is a source-linked plan revision. It does not advance the unavailable canonical Pathway ledger or imply testing of the proposed renderer and texture features.
