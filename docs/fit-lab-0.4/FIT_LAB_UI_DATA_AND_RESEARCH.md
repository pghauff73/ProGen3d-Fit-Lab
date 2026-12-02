# Fit Lab UI data and interface research

This companion to the [Android redesign specification](./FIT_LAB_ANDROID_REDESIGN_REPORT.md) defines what the chair-fitting app should display, which data drives each view, and which Android and 3D UI patterns fit the workflow.

## Recommended interface

Use a **viewport-first project screen**. On a narrow phone screen, put the large photo or mesh viewport above a horizontal photo strip. Use a persistent, collapsible **Fit details** panel that leaves the viewport usable. On a wider window, display the selected photo and camera-matched mesh side by side, with details in a supporting pane. Adapt to available window width, including split-screen, instead of assuming every landscape device has room.

Use **Photo / Mesh / Overlay** as three mutually exclusive viewing modes. Include **Solid / Wireframe** inside the mesh controls. Offer explicit controls to reset, fit to screen, zoom, and use the selected photo’s camera. In Overlay, preserve photo framing, allow opacity adjustment, and distinguish missing silhouette, extra silhouette, and excluded occlusion with labels and patterns as well as colour.

## Display data by screen

| Surface | Display by default | Available on demand |
| --- | --- | --- |
| Projects | Project name and thumbnail, last accepted revision, next action, result status | Input count, last updated date, app-managed storage and project deletion |
| Add photos | Import status, oriented thumbnails, selected photo count, guidance for covering the front, side and rear of the chair | Per-file import failures, pixel dimensions and source orientation |
| Review views | Full photo, selected photo name, fit or holdout role, outline and camera status | Outline and occlusion mask editing, linked landmarks, camera preset and pose corrections, known dimension and units |
| Fitting | Current stage, progress measured by completed views or candidates when available, Cancel | Prior accepted result, elapsed time and the reason a job failed |
| Result | Accepted mesh, active photo strip, selected camera, fit revision, native warning count and export | Solid/wireframe, scale status, overlay opacity, mismatch and occlusion display |
| Per-photo details | Photo role, silhouette overlap, boundary distance, RGB error, coverage and view warnings | Pixel counts, focal length and pose source, landmark evidence, mask provenance, light parameters and all native view fields |
| Project fit details | Shared FOV, selected light, native joint score, fit-view names and warning list | Candidate ranking, policies and assumptions, source hashes, native score terms, raw report and optional calculation trace |
| Export | Accepted revision, available OBJ/P3D/JSON, physical or relative scale, destination status | Engine version, axis and unit convention, artifact hashes and project manifest |

### Data the viewer needs

- **Photos and annotations:** stable photo IDs, original dimensions and orientation, thumbnails and previews, crop and scale transform, silhouette and occlusion masks, landmarks in original pixel coordinates, and fit or holdout role.
- **Mesh and camera:** triangle vertices and indices, normals or material identifiers when available, mesh bounds, accepted revision, coordinate convention, scale and units, shared vertical FOV, image dimensions and principal point, and each view’s camera basis or pose and source. A mesh viewport can resize freely. A photo overlay needs the original aspect ratio and the exact photo-to-screen transform applied to both layers.
- **Revision and job state:** current input revision, active job and stage, known progress denominator, cancellation state, accepted revision and artifact availability. If inputs change, label the previous result as stale and show which revision an export uses.
- **Report and warning state:** retain the full native report, in addition to the fields selected for visible cards. Track whether a report is pending, present with zero warnings, or unavailable.

### How screen-array evidence appears

In **Fit details**, let users open **Warnings**, **Views**, **Candidates**, or **Raw report**. Show each native warning’s original message and code. Include its view, threshold, measurement, emitter or competing candidate data when supplied. Tapping a view-specific warning selects that photo and its overlay. Shared warnings open the relevant measurements. App guidance such as **Draw a chair outline** appears as a separate action alongside the engine message.

Use one per-view summary row on phones and a sortable detail table on wider screens. Keep the fit/holdout role visible in both. Use native names and units for the underlying metrics. For example, show **Silhouette overlap 83%** with **IoU 0.83** in details, report boundary distance in pixels, and label RGB error as **Mean linear RGB error**. A null measurement displays as **Unavailable** and stays null in the raw JSON. Preserve the native `modelPolicy`, `globalPerspective`, `jointFitScore`, `candidateSummary`, `views` and `warnings` fields with no rounding or field selection in export. [Screen-array report implementation](./ProGen3d-Fit-Lab/screen-array/tools/ScreenArrayMultiImage.cpp)

## Research findings and technology choice

| Reference reviewed | Finding | Application to Fit Lab |
| --- | --- | --- |
| [AndroidX activity result contracts](https://github.com/androidx/androidx/blob/androidx-main/activity/activity/src/main/java/androidx/activity/result/contract/ActivityResultContracts.kt) | The multiple visual media contract supports system photo selection and falls back to a document picker where needed. | Use the native picker with image-only multi-selection and copy selected originals into the project store. Keep storage and URI handling in Android. |
| [Google’s Now in Android sample](https://github.com/android/nowinandroid/blob/main/app/src/main/kotlin/com/google/samples/apps/nowinandroid/ui/NiaApp.kt) | The sample uses current adaptive window information for layout decisions. | Choose stacked or side-by-side layouts from available width. Reuse the same active photo and revision state across both layouts. |
| [AndroidX Material 3 modal bottom sheet](https://github.com/androidx/androidx/blob/androidx-main/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/ModalBottomSheet.kt) | A modal sheet blocks interaction with content behind it. | Use a persistent panel for inspecting warnings while manipulating the mesh. A modal sheet suits export or another short, focused action. |
| [AndroidX Material interactive component sizing](https://github.com/androidx/androidx/blob/androidx-main/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/InteractiveComponentSize.kt) | Material recommends a minimum 48 dp touch target. | Verify hit areas on-device, including thumbnail roles, overlay toggles, viewport controls and expandable warning rows. |
| [Three.js orbit controls](https://threejs.org/docs/pages/OrbitControls.html) · [Perspective camera](https://threejs.org/docs/pages/PerspectiveCamera.html) · [WebGL renderer](https://threejs.org/docs/pages/WebGLRenderer.html) | OrbitControls provides orbit, zoom and pan. PerspectiveCamera supports framing offsets. Current WebGLRenderer requires WebGL 2. | Bundle a pinned Three.js version locally in the existing WebView. Use orbit controls in Mesh mode and an engine-aligned camera in Overlay. Prototype projection parity and WebGL 2 support on physical phones. |
| [Google Filament](https://github.com/google/filament) · [Khronos glTF](https://github.com/KhronosGroup/glTF) | Filament is a native real-time Android renderer. glTF is a delivery format for runtime 3D assets. | Retain this as background research. WebGL 2 is the selected renderer for all live 3D surfaces. OBJ and P3D remain the specified exports. |

**Recommended first build:** retain the Android shell and bundled WebView, replace the floating workspace with an adaptive project layout, and add a locally bundled WebGL 2 viewer shared by every live 3D view. Use PBR materials, environment lighting, soft shadows and adaptive resolution for the shaded mesh, with a Maximum quality setting. Keep photo import, storage, export and native screen-array jobs in the Android layer. Use a Canvas 2D layer for outlines and interaction markers and use the native comparison result for silhouette evidence. Check the overlay against the engine’s projection before using it to judge a fit. If WebGL 2 is unavailable, keep photo review, static comparison images, fit diagnostics and exports usable. The native report remains the source for fit evidence, including any differences between preview lighting and the scorer’s supported lighting.

**Validate the UI with a real chair before committing to the viewer stack.** Test whether users can import photos, distinguish fit from holdout, find a warning, open the correct photo and diagnose a visible mismatch. On an arm64 handset, check orbit and pinch responsiveness, Android back behaviour, rotation, readable text at large font sizes, and memory with a multi-photo set. Use a fixture with known camera and landmarks to compare displayed overlay coordinates to native projected pixels. Then compare the accepted revision, warning payloads and exported report against the desktop run.
