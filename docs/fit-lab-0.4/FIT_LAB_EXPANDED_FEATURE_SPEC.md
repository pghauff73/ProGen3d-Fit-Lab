# ProGen3D Fit Lab · Expanded Android feature specification

## 1. Product scope

Build an offline Android workflow that converts a set of photographs of a supported chair into an inspectable mesh, an editable ProGen3D grammar and a native screen-array audit. The first chair family covers four-legged chairs with a visible seat and back. It fits a parameterized model with bounded dimensions. Ornament, complex upholstery, unusual frames and arbitrary-object reconstruction remain outside that family. Results should identify assumptions and let the user correct inputs, adjust supported dimensions and refit.

The existing 0.2 APK demonstrates a bundled JavaScript chair and runs a native screen-array sample that scores an existing mesh. This specification proposes the photo project, geometry search, viewport and data-driven interface required for the complete workflow. [Existing Android project](./ProGen3d-Fit-Lab/android/README.md) · [Redesign report](./FIT_LAB_ANDROID_REDESIGN_REPORT.md)

## 2. Navigation and screen inventory

| Screen | Main content | Primary action | Recovery |
| --- | --- | --- | --- |
| Projects | Name, hero thumbnail, photo count and last accepted result | New chair project | Open a recovered draft or the last accepted revision |
| Add photos | Native Android multi-select, thumbnails and capture guidance | Review views | Retry individual imports, replace or remove photos |
| Review views | Full-size photo, outline, pose, landmarks and fit/holdout role | Fit chair | Undo an edit, reset a view or leave it out |
| Fitting | Current stage, measured progress and prior accepted result when available | Cancel fit | Return to project or retry the failed stage |
| Result | Large viewport, photo strip, comparison controls, warning count | Inspect or export | Reopen the accepted revision or return to inputs |
| Fit details | Warnings, view measurements, ranked candidates and raw report | Open affected photo | Display native evidence even if a preview cannot render |
| Export | Selected revision, resources, scale and save status | Save selected files | Retry or change the destination for failed files |

Use a portrait-first viewport above a filmstrip and a persistent, collapsible details panel. At larger window widths, place the selected photo and mesh side by side with a supporting pane. Keep the current photo, compare mode, panel position and draft edits across resize and rotation. Use Android Back to close temporary UI before leaving the project. Use a single prominent per-screen action, visible text labels, generous touch targets and no floating window management in the main flow.

## 3. Projects, import and capture

- **Create and reopen.** Start a project with a name and photos, allow renaming, and show a useful thumbnail and state on each project card. Example states include Draft, Fit running, Ready, and Inputs changed. Archive or delete through an explicit project action with confirmation for deletion.
- **Pick images.** Use Android’s native photo picker with a compatible document-picker path where needed. Import selected originals to app-private storage, retaining image identity, a content hash, dimensions and EXIF orientation. Generate responsive previews. Show per-file loading, completion and error states. Cancelling the picker preserves selections.
- **Guide capture.** Prompt for front, side and rear or opposite three-quarter angles with the chair occupying enough of the frame and its feet, seat and back visible. Use one extra distinct view for holdout when available. Flag obvious duplicates and missing viewpoints as project guidance rather than inventing camera confidence.
- **Keep edits reversible.** Reorder, replace and remove photos. Annotations attach to the original photo identity and pixel coordinate system. Replacing a photo requires reviewing its pose and annotations again. Existing accepted revisions remain inspectable.
- **Keep data local.** The project works offline and exposes photos or outputs through user-directed picker actions. Show a recoverable storage error if import or export cannot complete.

## 4. Review and calibrate each view

The workspace opens the selected photo large enough to edit. The filmstrip shows role, annotation state and any warning. Keep overlays optional and editable at any zoom.

| Tool | Interaction | Stored data |
| --- | --- | --- |
| Outline | Trace or adjust the complete chair silhouette. Add or move points and undo recent changes. A suggested outline can seed the editor if reliable. | Full silhouette mask, original image coordinates and provenance |
| Occlusion | Paint or erase regions where the chair is hidden. Preview exclusions separately from the silhouette. | Occlusion mask and original-pixel transform |
| Landmarks | Mark named features such as seat corners and feet and pair corresponding landmarks across views. Mark obscured or uncertain points. | Stable feature ID, 2D position, visibility and corresponding model landmark when known |
| Camera | Start from a pose preset, inspect an initial projection, adjust framing and refine with supported landmark data. | Eye/look-at or equivalent basis, pose source, projection and refinement status |
| Scale | Optionally enter a measured feature such as seat width and units. | Feature ID, measurement, unit and whether export uses physical or relative scale |
| Role | Assign the image to Fit or Holdout. | Role and any holdout camera setting used to evaluate the result |

Use the inverse photo display transform for edits. EXIF orientation, preview downsampling, crop, letterboxing and zoom must resolve consistently to original image pixels. An outline test should confirm that a tap lands on the same source location after rotation and resize. Show explicit unavailable states for evidence that was never supplied. Let the fitter apply its native warnings for weak or unavailable masks and poses.

## 5. Chair generation and fitting

Use one versioned chair model to generate mesh geometry and P3D. Start with seat width, depth, height and thickness, back height and tilt, and leg placement and taper. Keep physical constraints such as positive dimensions, leg and back attachment, and a common floor plane. Consistent vertex coordinates, geometry IDs and landmarks support camera alignment and export parity.

1. Freeze an input revision containing image IDs, roles, masks, landmarks, pose settings, initial chair parameters, units and engine versions. Record deterministic seeds and search settings where applicable.
2. Generate a candidate chair and score fitting views with the native screen-array engine. Search bounded geometry parameters from coarse to fine. Use complete silhouette overlap and boundary distance for geometric comparison and use native appearance metrics to help judge camera and light agreement.
3. Refine the shared vertical FOV, light hypotheses and eligible per-view poses under recorded limits. Keep app geometry search scores distinguishable from the native joint score. Holdout images stay outside winner selection for geometry, lighting and shared projection.
4. Run the full native audit for the winning mesh and compare the held-out photo using its independent or supplied pose. Publish a candidate with OBJ, P3D, camera data and the complete native report.
5. Let the user accept, edit inputs, adjust supported chair parameters or rerun. Preserve the last accepted result through failure, cancellation, or a new fit. Display the reason for an incomplete fit and link to the relevant input or warning.

Run computation off the UI thread. Use measurable progress counts when the engine has a denominator and named stages otherwise. Support cancellation at bounded worker checkpoints. Limit candidate counts, concurrent work and decoded image memory. Do not present a full outline or one good score as proof that all shapes or dimensions were recovered.

## 6. WebGL 2 viewer

Use one locally bundled WebGL 2 renderer for all live 3D surfaces. The interactive renderer and the CPU screen-array audit share geometry and camera conventions.

- **Photo.** Show the original oriented image. Annotation layers can show outlines, paired landmarks and exclusions. Preserve image aspect ratio and selection while zooming.
- **Mesh.** Render the accepted chair with physically based metallic-roughness materials, linear-light shading and tone mapping. Support environment lighting and reflections, soft contact and cast shadows, a studio floor, neutral material defaults, and supplied material maps. Offer solid and wireframe, orbit, pinch zoom, pan, fit to view, and reset with accessible controls.
- **Overlay.** Use the selected photo’s native projection and full framing. Keep shaded comparison optional. Provide opacity, silhouette contours, missing and extra regions, and excluded occlusion with labels and patterns. Hide studio floor and preview shadows in alignment overlays. A photo switch presents image and mesh together when both are ready.
- **Wide comparison.** Keep the photo and camera-matched mesh synchronized. Selecting a photo updates both panes. Provide an explicit lock to the photo camera and a way back to free orbit.
- **Quality.** Auto prioritizes responsive interaction and raises render scale, antialiasing and shadows when the camera settles. Maximum uses the best sustainable settings the device supports. Reuse GPU resources, restore the accepted view after context loss, and keep photos, static comparisons, evidence and export usable if WebGL 2 cannot start.
- **Evidence versus presentation.** PBR finishes and studio lighting improve how the mesh is seen. The native masks, metrics and warning payloads remain authoritative for fit accuracy. A glossy material or a sharp studio shadow is not evidence of a better fit.

## 7. Screen-array report and directed motion

Collapsed **Fit details** shows the active view role, key metric and warning count. Expanded details offers **Warnings**, **Views**, **Candidates** and **Raw report**. Preserve the entire native output, including unrecognized fields, exact warning codes and messages, original values, nulls and thresholds. An absent metric appears as **Unavailable**, distinct from zero. A run that produced no report is distinct from a report with zero warnings.

| Evidence | Presentation |
| --- | --- |
| Native warnings | Original code and message, affected photo or scope, all available measurements and thresholds. App guidance appears as a separate action. |
| Per-view data | Fit or holdout role, camera pose and source, landmarks, silhouette IoU, boundary distance, mean linear RGB error, pixel coverage/counts, masks and emitter data |
| Shared data | Projection policy, vertical FOV, selected lighting, candidate ranking, native joint score and its terms, and scene/mesh identifiers |
| Raw audit | Full native JSON and export action from the same accepted revision |

Replace glowing electrical effects with short, readable, flat directional arrows. They animate only for meaningful changes and user-selected events.

- **Photo selected:** the thumbnail selection moves. In free mesh view the camera can ease to the chosen viewpoint. In Overlay, switch image and projection together and use a short fade.
- **View scored:** a cyan arrow draws from the affected photo toward its metric or silhouette. It settles or fades after the event.
- **Warning opened:** an amber arrow points to the affected thumbnail or comparison row. Point at a specific mesh region only if the underlying evidence locates it. Cross-view warnings identify affected views.
- **Export completed:** show a short completion state next to the saved item. Use no looping animation.
- **Reduced motion:** skip arrow drawing and camera animation and show the final state immediately. Preserve icons, labels, focus order and status announcements. Avoid flooding screen-reader announcements with per-candidate events.

## 8. Persistence, revisions and exports

The project record stores a schema version, stable photo references, content hashes, transforms, annotations, roles, camera and lighting settings, fit runs, candidates and accepted revisions. Save a completed candidate and its artifacts together through staging and atomic promotion. After process death, recover the last durable revision and mark an interrupted job as retryable. If inputs change, show which revision the user is viewing and exporting.

| Export | Must contain or document |
| --- | --- |
| OBJ | Accepted triangle geometry, normals when available, coordinate axes, scale and units |
| P3D | Editable parameterized chair and selected lighting associated with the accepted result |
| Native JSON | Full screen-array report, preserving raw values, thresholds, warnings and future fields |
| Optional project bundle | Revision identifier, engine versions, artifact hashes, settings and input identifiers, with photos included only by explicit choice |

Use Android’s document picker. Permit saving individual files and retrying individual failures. Never show a bundle as saved if an item is incomplete. Use revision-consistent filenames. Verify the OBJ with an independent viewer and reopen the P3D in desktop ProGen3D to compare geometry. Exports should remain available even when live 3D rendering is unavailable.

## 9. Implementation sequence and acceptance gates

| Phase | Deliverable | Acceptance gate |
| --- | --- | --- |
| 1. Workspace and schema | Viewport and photo strip, project store, photo import, screen-array report viewer driven by fixture data | A real photo set persists through force-stop. Tapping a native warning opens the corresponding photo. |
| 2. Viewer and review | WebGL 2 PBR renderer, photo overlays, camera alignment and annotation tools | Overlay matches native fixture projections. Rotate, resize, zoom and edit without changing source coordinates. Validate on a physical arm64 phone. |
| 3. Geometry fitting | Parameterized chair, native scoring orchestration, worker jobs and held-out evaluation | Recover declared ground truth on a synthetic fixture and inspect results for at least two supported real chairs. Changing only a holdout image leaves the winner unchanged. Record failure cases and per-view evidence. |
| 4. Evidence and motion | Full warning payloads, candidate and view details, arrow animations and accessibility | Desktop and Android agree on native results within recorded tolerances. Missing values and unknown diagnostic fields survive display and export. Reduced motion and large text remain usable. |
| 5. Export and release | OBJ, P3D and JSON, interruption recovery, signed APK | Independently reopen artifacts from the same revision and verify offline use, low-memory recovery, clean install and a same-key upgrade on a physical phone. |

The first vertical slice is **import a real chair photo set, reopen it, compare it with a known mesh, and open native evidence from the result**. The stock mesh in this slice tests camera, project and UI behaviour. Photo-to-mesh completion requires the geometry fitting phase. Before release, choose measurable limits for fitting time, memory, supported photo sizes, alignment error and real-photo fit quality using the pilot fixtures. [UI data and research](./FIT_LAB_UI_DATA_AND_RESEARCH.md) · [Ten visual prompts](./FIT_LAB_UI_IMAGEGEN_PROMPTS.md)
