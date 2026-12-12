# Fit Lab 1.0 · From photos to motion

The Android app and the self-contained browser build share a local project workspace. The five steps are Photos, Fit, Result, Grammar and Motion. Tap a step to move there. The arrow follows the current step. Tap the message beneath it for results, warnings, per-photo overlap, ridge history counts and screen-array availability. Acceptance is always explicit.

## Make a model

1. Activate with your existing offline key. Choose **Add photos** for 2–8 views of the same chair. Use an even background, similar focal lengths, different viewpoints and a visible floor contact. Choose **Open sample** to try a five-view synthetic example.
2. Use **Fit** to check angles, set a measured width, reserve one or more holdouts, or mark outlines, landmarks and occlusions. Keep at least two fit views. Check the preset camera angles, especially for holdouts.
3. Choose **Generate grammar** on Photos or **Auto fit** on Fit. Manual outlines take priority. Automatic masks are proposals from three colour thresholds relative to the border of a preview with a 224-pixel long edge. The algorithm scores connected regions by area, centring and border contact. It can select a shadow or miss thin legs. A mixed or cropped background can require a manual trace.
4. Fit Lab skips a missing automatic mask with a warning if two usable fit views remain. Otherwise it selects a view that needs tracing. Finish any partial outline. Changing inputs cancels the search. The previous accepted revision is kept. **Fit chair** retains the manual single-search workflow.
5. **Result** opens on the lowest overlap among scored views. Compare Photo, Overlay and Mesh. Cyan indicates missing geometry, orange indicates extra geometry. Check the other cameras and the holdout before selecting **Accept fit**. The automatic searches rank candidates by mean fit-view loss, one minus silhouette intersection over union plus a normalized landmark error where available. The 0.65 overlap warning is a review heuristic. A low loss is evidence about the image projections only.
6. An accepted automatic run requests a native screen-array audit when available. A busy bridge is tried up to three times. If that fails, the geometry and local scores remain available. Inspect camera and light diagnostics, per-view scores, warnings and raw JSON in **Fit details**. Use **Patches** to register matching surfaces and compare fixed versus textured scoring.
7. Select **Fit Bézier edges after acceptance** or run **Auto fit curves** directly. The solver combines image edges with saved Pixel Field trace points, checks visibility and solves shared 3D cubic controls. A rejected or timed-out native visibility request falls back to the worker depth check. Compare original and proposed trim in each camera before saving. Base silhouette scores exclude the trim.

## Where the tools live

| Location | Available work |
| --- | --- |
| Photos, Fit, Result and Patches → Pixel Field | Original RGB where available, signed differences, grids and rotation, area-weighted curved sampling, ridge history, transverse correction, noise models and probability maps |
| Patches | Registered regions, neighbours, connected pixels, boundary proposals, appearance extraction and texture comparison |
| Result | Geometry, native screen-array audit, Bézier fit, camera and light models, evidence and revision exports |
| Studies and offline examples | Synthetic native sample, leg matching on supported devices, ten-view chair, table and clock studies |
| Studio | WebGL 2, PBR, lighting, shadows, camera matching, HDR panoramas, material controls, reference tracing, PNG and supported linear EXR |
| Grammar and Motion | Editable chair source, a separate saved draft, animated subject and camera, light keys and timeline JSON |

The ARM64 build includes native screen-array. The browser and reference APK keep local fitting and preview, without the C++ audit. The Android integrations use the mobile interfaces. Desktop build tools, command-line batch workflows and Python training scripts remain in the source distribution. A recent WebView with WebGL 2 is required for the studio. Hardware determines HDR support.

## Search and evidence

The worker tests fixed cameras, local orbit and field-of-view refinement, a wide yaw and pitch search using mask extent, a taller back with a wider lens and a final pass starting from the best parameters and poses. The score for a holdout never participates in ranking. The search is bounded and cannot establish a global optimum. Occluded surfaces, absolute scale without a measurement and true material response remain uncertain.

On the five-view generated sample, fixed-camera loss was 0.07694. The final pass won at 0.07286. The two holdout silhouette overlaps were 92.05% and 91.89%. A subsequent local edge fit changed 18 of 24 curves and reduced mean holdout reprojection error from 2.17 to 1.79 pixels on the 360-pixel-high working previews. These values are specific to the generated sample. The separate ten-view chair example has different control paths and camera geometry. The foreground heuristic proposed regions on eight of those ten bundled previews. Proposal counts do not measure segmentation accuracy.

## Edit and animate

**Grammar** reads the Fit Lab chair dialect, including the six loft parts, the FitKey directional light and grouped Bézier SweepDisk rules generated by the project curve solver. Text is parsed as data. The editor reports invalid lines and supports dimensions, direct source edits, a saved draft, P3D and base OBJ export. Rebuilding the base dimensions removes sweeps from the editor. Reset reloads the current generated source. Studio shows approximate lighting and presentation materials. The editor does not execute arbitrary ProGen3D programs. Studio trim uses open-ended tubes for preview. P3D retains the cap instructions.

Choose **Animate** for the current editor contents. The Motion step uses a matching saved draft when present. **Motion preview** in Result uses the current project geometry. Scrub to a time, adjust pose or lighting and tap **Set key**. Enter a later time in seconds to extend the animation. Rotate through intermediate keys for full turns. A project timeline supports 64 keys over 120 seconds with linear, eased or held interpolation. Playback stops on tab change, close or backgrounding. Export **Motion JSON** for the keys. The player previews rigid transforms, camera and light changes. Video encoding, audio and skeletal rigs are outside this editor.

**Export** packages an accepted revision with available native reports, search attempts, saved Pixel Field records, camera poses, geometry, separate curve revisions, matching edited draft and project motion. Keep originals and activation keys separately. Clearing app data deletes local projects.
