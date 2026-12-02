# Fit Lab · Pathway recovery note

**2 December 2026 · Source-linked recovery from this workspace and conversation**

The canonical Conversation Pathway database and executable scripts were unavailable in this environment. This note records what can be recovered for Fit Lab. It does not assign a ledger step or claim a recovered SQLite checkpoint.

## Goal and requirements

Let a user pick real photos of a four-legged chair on an Android phone, produce a mesh, compare that mesh with the photos, and export matching OBJ, P3D and native JSON. Use WebGL 2 and PBR for live 3D. Use the engine's camera for photo overlays. Keep native warning codes, messages and fields available. Use flat, directed arrows to connect events to affected evidence. Add Light Model, Camera Model and linked-feature comparison screens. [Expanded requirements](./FIT_LAB_EXPANDED_FEATURE_SPEC.md)

## Evidence and current boundary

| Item | Status | Evidence |
| --- | --- | --- |
| Native screen-array runs against a supplied mesh | Verified on desktop using the bundled fixture. The selected field of view was 34°. Inverting only the holdout photo raised its RGB mean from 0.00150722658 to 0.125446428, leaving the winner and fit-only joint score of 0.00355742795 unchanged. | [Fixture check and scorer sources](./FIT_LAB_SCREEN_ARRAY_RGB_PATCH_INVESTIGATION.md) |
| Android 0.2 APK | Signed arm64 debug APK built. Android instrumentation compiled. Physical handset execution remains open. Its native path uses bundled inputs. | [APK](./ProGen3D-Fit-Lab-0.2-arm64-debug.apk) · [Checksum](./ProGen3D-Fit-Lab-0.2-arm64-debug.apk.sha256) |
| Redesign layout and feature workflow | Design evidence. Generated images are illustrative. The Light Model mockup sorts its example scores incorrectly because the native ranking minimizes loss. Per-point graphics are a proposed display. | [Light Model](./generated_images/exec-a34d43a9-2f44-48e5-89dd-3257719cb196.png) · [Camera Model](./generated_images/exec-12300300-31d7-4882-a459-8672e623e3a8.png) · [Patch storyboard](./generated_images/exec-299a99cc-2399-453a-b00d-b2507ccbac59.png) |
| Real-photo patch matching | Open. Native multi-image reports whole-view RGB and silhouette metrics and optional landmark reprojection. The synthetic JavaScript demo scores a labelled leg region using part IDs. Its patch IoU is a separate calculation. | [Algorithm investigation](./FIT_LAB_SCREEN_ARRAY_RGB_PATCH_INVESTIGATION.md) |

Source context for the prior fixture is Fit Lab base `b645ff7` with local Android integration changes, and ProGen3D `56fa6c9`. The uploaded APK branch is an artifact branch. Treat the local integration source as a working tree until an exact source revision or content manifest is recorded.

## Next gate · Real-photo evidence slice

**Recommended approach.** Start with a known mesh and manually linked landmarks across photos. This isolates image orientation, shared camera projection, report fidelity and user interaction before adding geometry search or automatic correspondence. Direct native whole-view scoring remains useful for ranking the supplied mesh. An optional local region score needs a measured visible region, a pixel or part-ID feed, and its own provenance. Automatic correspondence remains an alternative to evaluate once a supported real-photo set can supply repeatable ground truth.

**Named inputs.** A real chair photo set with stable photo IDs and hashes, a known chair mesh, one or more camera-matched fit views and an independent holdout where available, full-chair silhouette and occlusion masks, and labelled 3D-to-2D landmark correspondences. Use the bundled fixture as a deterministic regression. Record the versions of the native executable and project format.

**Acceptance evidence.**

1. Reopen the photo project after a process restart and recover photo hashes, roles, original coordinates and camera settings.
2. Reproduce native projected landmarks in the WebGL 2 overlay within a tolerance declared for the fixture before judging the result. Account for EXIF orientation, photo fit and viewport resizing.
3. Show the exact native warning code and payload and open the correct photo from it. Keep example captions and UI-derived local evidence clearly identified.
4. Verify that a holdout-only colour change does not alter the winning shared fit. Demonstrate inspectable touch and rendering performance on a physical arm64 Android phone.

**Required handoff.** Geometry-search work receives the persisted project, coordinate convention, verified camera and mask inputs, immutable native report and mesh identifiers, a handset test result and an explicit account of any unavailable evidence. The real-photo and handset checks are open. No checkpoint advancement or Google Drive backup is claimed.
