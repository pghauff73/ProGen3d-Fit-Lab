# ProGen3D Fit Lab Android redesign

**Design specification · 2 December 2026**

## 1. Product goal and current baseline

Turn Fit Lab into a phone workflow that starts with photographs of a chair and ends with a mesh the user can inspect, validate, and export. The main screen gives the mesh and photographs room to be seen. The native screen-array report supplies the evidence behind the result.

The first version targets ordinary four-legged chairs with a visible seat and back. It fits a parameterized chair family, so it can recover only geometry the family can express. Cross-braces, ornate carvings, upholstery folds, and arbitrary object reconstruction are outside this first fitting model. The UI should identify unsupported geometry or unresolved features and preserve the photographic evidence.

Fit Lab 0.2 already has an offline Android WebView, a JavaScript six-view chair demonstration, a native arm64 screen-array sample, and document-picker export. Its native sample uses an existing OBJ and searches camera and light hypotheses. Photo import, chair geometry search, project persistence, and an orbitable exported-mesh viewer are proposed work. The current sample validates the renderer and bridge, while real-photo acceptance remains open. [Android baseline](./ProGen3d-Fit-Lab/android/README.md) · [Native fitting inputs and outputs](./ProGen3d-Fit-Lab/screen-array/examples/SCREEN_ARRAY_MULTI_IMAGE.md)

## 2. Screen flow

| Screen | Main content | Primary action |
| --- | --- | --- |
| Projects | Recent chair projects, thumbnail, last accepted fit, reopen or delete | New chair project |
| Add photos | Android photo picker, photo thumbnails, orientation preview, capture guidance | Review views |
| Review views | Full-size photo, outline and landmark tools, camera alignment, fitting or holdout role | Fit chair |
| Fitting | Current stage, completed work where measurable, cancel button | Cancel fit |
| Result | Large mesh viewport, photo strip, viewing modes, native warning count and fit revision | Export |
| Fit details | Native warnings and evidence, per-photo measurements, candidate ranking, raw JSON | Open affected view |
| Export | OBJ, P3D, and native report for the accepted revision | Save with Android’s document picker |

### Photo import and preparation

- Accept multiple photos from the Android picker and keep the project on the device. Copy originals into app-private storage, retain source hashes and EXIF orientation, and generate smaller previews. Report failures per file and preserve successfully imported images.
- Guide the user toward front, side, and rear or three-quarter views of the same chair. Show when a foot, the seat edge, or the back is obscured. A suggested starting set is three or more distinct angles. Reserve one extra view for holdout when enough views are available.
- Let the user add, remove, or reorder views and change their role. A held-out photo remains visible in the results and stays out of geometry, camera and light winner selection. Use its independently supplied or established camera for comparison and record that pose source.
- Start with adjustable camera pose presets. Let users add corresponding landmarks such as the outer seat corners and feet for refinement. Record the actual pose source and whether calibration remains unresolved.
- Provide editable silhouette outlines and an exclusion brush for occlusion. A proposed outline can be corrected before fitting. Store the complete chair silhouette and occlusion mask separately. Map taps and mask edits back to original image pixels through the same EXIF, crop, scale and viewport transforms.
- Accept one optional physical dimension, such as seat width. Store its unit and the feature it measures. Without a known dimension, show the result as relative scale and record that in the export metadata.

### Mesh viewer and photo comparison

- In portrait, use a large central viewport, a horizontal photo strip, and a collapsible details sheet. In landscape, place the active photo and mesh side by side when space allows. Keep the selected view, comparison mode and viewpoint across rotation.
- **Mesh** supports drag to orbit, pinch to zoom, pan, fit to screen, and reset. Offer solid shading and wireframe. Provide accessible controls for the essential gestures.
- **Photo** shows the selected reference at full size. **Overlay** renders the accepted mesh from that photo’s camera with adjustable opacity and a silhouette outline. Offer a mismatch view for missing and extra silhouette areas, with marks for pixels excluded by occlusion.
- Tapping a photo selects its camera and shows its role. Show when the camera was supplied, searched or weakly constrained. Keep controls readable over light and dark photos. Use labels or icons alongside colour for warnings and overlays.
- A fit revision shows a warning count, per-photo flags and progress or result state. Tap a view-specific warning to open that photo. A warning affecting multiple views opens the comparison or details for those views.
- Keep the native debug sample, calculation monitor, and grammar source available through **Fit details** or a diagnostic entry point. Leave the main workflow focused on the photographs and mesh.

### WebGL 2 rendering and quality

Use one locally bundled WebGL 2 renderer for every live 3D surface, including the orbitable result, camera-matched overlay, side-by-side comparison, and any live mesh preview. Reuse the accepted mesh, materials and camera data across modes. In Photo mode, display the original oriented image. On devices that cannot create a WebGL 2 context, keep photos, existing static comparison images, native evidence and exports available.

| View | Rendering requirements |
| --- | --- |
| **Mesh** | Physically based materials, studio environment lighting with reflections, directional key lighting, soft contact and cast shadows, and a neutral floor. Provide solid and wireframe viewing with accurate normals and consistent depth. |
| **Overlay** | Use the exact native projection and photo framing. Offer a shaded PBR comparison and a silhouette or wireframe comparison. The silhouette and mismatch display uses native masks where available. Keep preview floor and studio shadows out of the image comparison. |
| **Side by side and live previews** | Use the same mesh renderer, material pipeline and camera convention. Keep the active photo and mesh view synchronized when the selected photo changes. |

Use metallic-roughness PBR with linear-light shading, sRGB output, and tone mapping for the shaded views. Support base colour, roughness, metalness, normal and occlusion textures when supplied. Use a documented neutral material preset when the project lacks measured materials. Treat material presets and studio lighting as preview settings. The native screen-array report retains its own lighting model, mask measurements and renderer limitations, including warnings about unsupported shadows.

Provide **Auto** and **Maximum** quality settings. Auto selects the highest sustainable render scale, texture detail, antialiasing and shadow resolution for the device. During interaction, prioritize responsive orbit and pinch. Refine edges and shadows after the camera settles. Maximum raises quality within the device’s WebGL 2 limits. Cache materials and environment maps, reuse render targets, release resources when closing a project, and restore the accepted view after WebGL context loss. Keep event arrows in a crisp screen-space layer anchored to the selected event or its reported location so arrow labels remain readable through camera and quality changes.

Validate on physical arm64 phones. Check shadow stability and contact detail, colour consistency, silhouette alignment against native projected pixels, and sustained interaction after repeated project switches. Compare timings and memory with representative multi-photo projects before setting fixed quality thresholds. [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) · [Three.js MeshStandardMaterial](https://threejs.org/docs/pages/MeshStandardMaterial.html)

## 3. Chair geometry and fitting

Use a single chair specification to generate both the candidate mesh and editable grammar. Initial parameters cover seat width, depth, height and thickness, back height and angle, and leg placement and taper. Keep geometry constraints in that specification so candidates have positive dimensions, sensible attachment points, and a consistent floor plane. Store parameter limits and units with the family version.

1. Create a candidate from a documented default chair and initialize camera poses from the reviewed inputs. Record initial parameter values, fit settings and the random seed when used.
2. Run coarse-to-fine search over bounded chair parameters. Regenerate the mesh and score each candidate against fitting views using the screen-array rasterizer. Use silhouette overlap and boundary distance to assess shape, with the native linear RGB score and light evaluation as supporting evidence. Keep geometry-search scores distinguishable from the engine’s reported joint score.
3. Refine shared projection and lighting and eligible per-image poses within documented bounds. Constrain candidate count, image resolution and memory use. Report work in counts or named stages the engine can actually measure.
4. Re-evaluate the winning geometry using the native multi-image audit. Measure the holdout with the final mesh and shared settings. Show per-photo results even if they disagree. Publish the candidate, native report, camera transforms, mesh and grammar together when the user accepts it.
5. If alignment is weak, let the user edit poses, landmarks, photo roles or outlines and rerun. Keep the last accepted revision available during computation, cancellation and failure.

Use the native engine’s actual projection in the overlay, including its shared vertical FOV, centred principal point, zero-distortion assumption and per-view extrinsics where applicable. Preserve camera basis, image orientation and crop transformations end to end. Keep renderer masks, preview overlays and exported vertex coordinates tied to the same geometry revision.

## 4. Native screen-array evidence contract

Show the **same native report** the renderer supplies. The Android view may format numbers for readability. Preserve exact values and all keys in the JSON export, including future fields, native warning codes and messages, nulls, thresholds and supporting payloads. Native warnings are emitted by the renderer. The UI can display separate corrective guidance such as **Add a silhouette outline**. A missing value displays as **Unavailable** and remains null in the export.

| Native field | App presentation |
| --- | --- |
| `status`, `modelPolicy` | Audit status, camera and mask assumptions, shared scene and mesh hashes, selected lighting and parameters |
| `globalPerspective` | Vertical FOV, normalized focal length, pose and pose source by image, landmark-derived FOV and contributing-view count |
| `jointFitScore` | Fitting view names, joint score, silhouette and RGB contributions, complexity penalty and native rank |
| `candidateSummary` | Ranked native light and perspective candidates and their measures. Geometry candidate history can appear alongside it as app evidence. |
| `views` | Fit or holdout role, camera and landmark measurements, complete silhouette IoU and boundary distance, mean linear RGB error, pixel coverage and counts, occlusion evidence and lighting |
| `warnings` | Original code and text, affected view where available, measurements, thresholds, emitter names or competing candidates supplied by the engine |

Group warnings for navigation while preserving the engine’s entries and their original order in the full report:

- **Camera and landmarks** · `CAMERA_INTRINSICS_UNVERIFIED`, `CAMERA_INTRINSICS_CONFLICT`, `CAMERA_POSE_ASSUMED`, `CAMERA_POSE_WEAKLY_CONSTRAINED`, `LEG_CAMERA_PERSPECTIVE_CONFLICT`, `LEG_PERSPECTIVE_UNRESOLVED`.
- **Silhouette, occlusion and shared evidence** · `TARGET_SILHOUETTE_MASK_MISSING`, `OCCLUSION_ANNOTATION_MISSING`, `APPEARANCE_UNCONSTRAINED`, `SCENE_GRAMMAR_CONFLICT`, `LEG_MODEL_CONFLICT`, `SHARED_GEOMETRY_CROSS_VIEW_INCONSISTENCY`.
- **Lighting and renderer support** · `SHARED_LIGHT_MODEL_CONFLICT`, `SHARED_LIGHT_MODEL_POOR_FIT`, `LIGHT_MODEL_NOT_IDENTIFIED`, `LIGHT_TYPE_AMBIGUOUS`, `LIGHT_PARAMETERS_AMBIGUOUS`, `CPU_LIGHT_TYPE_UNSUPPORTED`, `CPU_SELF_SHADOW_UNSUPPORTED`, `CPU_ALTERNATIVE_LIGHT_FEATURE_UNSUPPORTED`.

Show unfamiliar warning codes using the original message and available payload. Treat an empty warnings array differently from a report that was never produced. Make project validation messages and native fit errors easy to distinguish from audit warnings. A successful computation can still leave the chair fit weakly constrained. [Native audit implementation](./ProGen3d-Fit-Lab/screen-array/tools/ScreenArrayMultiImage.cpp)

## 5. Storage, runtime and export

| Component | Responsibility |
| --- | --- |
| Android shell | Photo and document pickers, app-private files, background worker, lifecycle and user-visible errors |
| Project store | Versioned manifest, photo IDs and hashes, orientation and annotation records, settings, revisions and artifact references |
| Native fit service | Candidate scoring, camera and light search, native report, progress and cancellation at bounded work boundaries |
| Bundled workspace | Photo review, chair controls, viewer and evidence presentation through a typed bridge |

Use staging files and atomically publish a complete revision. Persist the project and last accepted result so process death, renderer restart, and interrupted writes recover a coherent state. A candidate produced from edited photos or settings has its own input revision ID. Mark an older result as stale when its inputs change and show which revision an export uses. Limit job progress traffic to batches and keep per-pixel traces opt-in so they do not slow input handling. Keep user photo data local and restrict the WebView bridge to the bundled workspace and app-controlled project IDs.

The export sheet offers **OBJ** with mesh geometry, **P3D** with editable chair rules and selected lighting, and **screen-array JSON** with the complete native audit. Use the same project/revision identifier in filenames and provide a manifest for bundled exports with scale, axes, input identifiers, engine revision and artifact hashes. Preserve native JSON values when the user saves it. Verify that the OBJ reopens independently and that rendering the P3D reproduces the accepted chair within a documented tolerance.

## 6. Delivery and acceptance

1. **Photo project and viewer.** Import and reopen a real photo set; verify rotated images and original-pixel annotation coordinates. Exercise the portrait and landscape viewer with a known mesh and a camera-matched overlay. Test picker cancellation and recovery.
2. **Chair fit.** Recover measurable parameters on a generated fixture with known ground truth. Fit real photographs of at least two supported chairs with different seat, leg and back geometry. Record fitting and holdout results, runtime, memory use and failure cases. Establish numerical targets using those fixtures before setting release thresholds.
3. **Native report parity.** Feed the same manifest, images, masks, mesh and settings to desktop and Android. Compare selected candidate and measurements within documented platform tolerances. Verify the UI and exported JSON preserve all emitted warnings and details. Include missing masks, ambiguous lights, conflicting views, and a null measurement in test fixtures. Change only the holdout image and confirm the winning fit stays the same.
4. **Android qualification.** Exercise import, fit, cancel, rotate, suspend, reopen, inspect and export on a physical arm64 handset, including interrupted fit and interrupted file writes. Cover system bars, touch targets, font scaling, screen reader labels, offline operation, and low-memory handling. Verify signed update compatibility, native ABI and alignment, and the published APK checksum.

The first release is ready when a user can import real chair photos, recover and inspect a coherent chair mesh, see the engine’s complete evidence, and export the three matching artifacts. Photo count guidance, parameter ranges, and performance thresholds should be confirmed with the real-photo pilot.
