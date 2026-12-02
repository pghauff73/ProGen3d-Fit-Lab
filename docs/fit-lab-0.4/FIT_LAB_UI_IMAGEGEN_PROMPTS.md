# ProGen3D Fit Lab · Android redesign and ImageGen prompts

## The redesign

Fit Lab becomes a single-project workflow with four main actions: **Add photos → Review views → Fit chair → Inspect and export**. The photograph or mesh occupies most of the screen. On a phone, the photo strip and collapsible Fit details sit below the viewport. On a wide screen, the reference photo and camera-matched mesh sit side by side. The workspace adapts to available width.

Every live 3D view uses the same WebGL 2 renderer. The presentation mode uses PBR materials, soft shadows, ambient reflections and adaptive render quality. Overlay and evidence modes keep the native camera framing and masks. The native screen-array report provides the exact warnings, measurements and candidate rankings. A transient event arrow points to the control, photo, region or diagnostic row identified by the event. A cross-view warning can point to affected photo thumbnails. A local mismatch arrow points to geometry only when per-pixel comparison or another recorded source locates it.

These ten prompts describe design concepts. The chair photographs, numerical results and progress values are illustrative.

## Shared direction

Use this block at the start of every prompt. If ImageGen supports reference images, use the approved concept board and the first generated mockup as design references for the rest of the set.

> Design an original, high-fidelity Android UI for **ProGen3D Fit Lab**, an offline photo-to-mesh app for four-legged chairs. Use a realistic, consistent test chair across the set: light oak, curved rectangular backrest, rounded seat, and four slightly tapered legs on a neutral grey studio backdrop. Use the same chair, crop, orientations and visual scale when comparing photos with its mesh. The project is called **Oak dining chair**. Use a paper-blue workspace, ink-navy text, cool cyan for selection and event arrows, restrained amber for warnings, and an Inter-like readable sans-serif. Make controls comfortably tappable and labels easy to read. Use a straight-on, full-screen Android screenshot composition with generous system-bar clearance, sharp typography, and no exterior marketing text, decorative badges, hand, glare or phone perspective. The app supports Photo / Mesh / Overlay, a photo thumbnail strip, and a collapsible Fit details panel. Every visible live 3D surface represents a WebGL 2 view with realistic PBR rendering appropriate to the mode. Use crisp flat arrows with clear arrowheads for event direction. No glow, electricity, sparks or decorative motion trails. Only show the text and actions relevant to the specified screen.

## 1. Projects and first import

> Show a portrait screen headed **Projects**. Place one existing project card titled **Oak dining chair**, with a large real thumbnail of the chair, a small **Fit ready** status, and a secondary line **4 photos · Revision 2**. Include one clearly dominant **New chair project** button at the bottom, and a smaller **Open project** action on the existing card. Make the chair thumbnail large enough to recognize quickly. Use realistic photography for the card, with a clean and compact layout that leaves room for additional projects.

## 2. Add photos and check coverage

> Show the portrait **Add photos** screen after returning from Android’s photo picker. Use a two-by-two gallery of real photos of the same oak chair, labelled **Front**, **Side**, **Rear ¾**, and **Opposite ¾**. Highlight the last thumbnail as newly added with a cyan selection border. Show **4 photos added** and one short instruction, **Keep the seat, back and feet visible**. Include **Add more** and a primary **Review views** button. Use a discreet thumbnail removal control. If showing an event arrow, point it from the latest photo to the updated photo count. Keep the photographic card hierarchy clear.

## 3. Review views and annotate the photo

> Show a nearly full-screen **Review views** photo of the side of the oak chair. Draw a thin, editable cyan silhouette around the entire chair. Mark two seat corners with small labelled handles. Show an amber hatched occlusion mask over a small region obscured by a foreground object. Provide three editing tools **Outline**, **Landmarks**, **Occlusion**, with **Outline** active and large enough for a thumb. Below the viewport, show a strip of angles, **Side · Fit**, and a compact **Fit / Holdout** control. Add a small **Camera pose supplied** note, plus **Undo** and a prominent **Fit chair** button. Use a short flat arrow from the selected tool to one active outline handle.

## 4. Fitting in progress and animated event arrows

> Create a small three-frame portrait storyboard of the same **Fitting chair** screen. Keep layout and framing consistent across all three adjacent frames. Frame one highlights **Align cameras** and draws a short cyan arrow from the selected side photo toward its viewport alignment marker. Frame two highlights **Score silhouette** and draws a cyan arrow to the silhouette boundary as the illustrative **IoU 0.968** appears. Frame three highlights **Compare views**, with the arrow settling cleanly on the comparison row. Show **8 of 24 candidates** only in the frame where a measured denominator is available. Keep **Cancel fit** visible and subordinate. Suggest motion through the arrow’s changing length and endpoint across frames. Use no sparks, electrical arcs, or flickering. Add a small reduced-motion inset with the final arrow appearing immediately.

## 5. Hero result with maximum-quality PBR mesh

> Design the main portrait **Oak dining chair** result screen with **Mesh** selected in **Photo / Mesh / Overlay**. Let a large 3D viewport dominate the screen. Render a convincing WebGL 2 PBR oak chair with fine wood grain, satin roughness, correct edge normals, ambient reflections, soft area-like key lighting, a directional cast shadow and a subtle contact shadow on a neutral studio floor. Preserve a clear silhouette and warm oak colour. Put compact **Solid / Wireframe**, **Reset view**, and **Quality · Maximum** controls over the viewport with readable backgrounds. Show matching photo thumbnails under the preview. Collapse the **Fit details** panel to one readable warning summary. Keep **Export** easy to reach. Use high visual quality without adding lens flare or heavy depth of field.

## 6. Camera-matched photo overlay and localized mismatch

> Show portrait **Overlay** mode. Use the real front photo as the background with the chair’s matching projected cyan outline. Align the seat, back, and three visible feet accurately. Highlight a small locally measured discrepancy at one rear leg with amber hatching. Draw a crisp amber arrow from a **Silhouette mismatch** callout to that exact region. Include **Opacity** as a labelled slider and compact legend labels **Missing** and **Extra**, using distinct patterns. Keep photo framing undistorted. Leave preview floor lighting and studio shadows out of the photo comparison. Below the viewport, show the selected front thumbnail and a **Rear ¾ · Holdout** thumbnail. Keep the exact warning message in the accessible details panel where applicable.

## 7. Landscape side-by-side comparison

> Show a wide Android landscape screenshot titled **Oak dining chair**. Use equal, uncropped comparison panes headed **Side photo** and **Aligned mesh**. Show the same chair in both, projected from matching cameras. The photo is realistic; the mesh pane uses neutral PBR oak shading, clean ambient reflections and soft studio shadows. Mark the same seat corner with a small cyan crosshair in both panes. Put the photo strip in a compact column or a single row below the panes so both images remain large. Include **Lock to photo camera**, **Fit details**, and a compact metric strip with **IoU 0.968**, **Boundary 1.4 px**, **Fit view**. Show one short directional arrow from the selected photo thumbnail to the matching marker. Avoid crossing the central divider with long overlay graphics.

## 8. Native warning inspection and affected photos

> Show the portrait Result view with **Fit details** expanded below a still-visible chair overlay. Include tabs **Warnings / Views / Candidates / Raw report** with **Warnings** selected. Show a native warning card with the code **SHARED_GEOMETRY_CROSS_VIEW_INCONSISTENCY** in wrapped monospace and the message **The shared rendered geometry does not explain all supplied target silhouette masks consistently.** Show illustrative measured values only as short per-view rows, with affected photo labels. Draw flat amber arrows from the warning card to the marked **Front** and **Rear ¾ · Holdout** thumbnails. Give each thumbnail a warning icon and text label so meaning does not depend on colour. For this cross-view warning use the thumbnails as arrow endpoints. Include **Inspect view** for opening the selected photo’s mismatch evidence.

## 9. Fit evidence, candidate ranking and renderer quality

> Show a portrait **Fit details** screen with **Candidates** selected and a thin live WebGL 2 chair preview at the top. Give the preview realistic PBR materials and soft contact shadows. Keep numerical information prominent. Include a **Shared camera** card with illustrative **Vertical FOV 34°**, a **Selected light** card with **Directional · 800 lux**, and three compact ranked candidate rows with joint score and FOV. Mark the top row **Selected** and show **2 fit views · 1 holdout** for this example. Add an unobtrusive **Auto / Maximum** choice for preview quality and a **View raw report** action. Use monospaced or tabular numerals and keep candidate ranking separate from the rendering quality control.

## 10. Export accepted mesh, grammar and evidence

> Show the portrait Result screen with a compact **Export revision 2** sheet. Leave the chair’s shaded PBR mesh clearly visible behind the sheet, with realistic wood, soft shadows and a clean studio backdrop. Include three selectable rows with controls and plain labels: **OBJ mesh**, **P3D grammar**, **Screen-array JSON report**. Show **Scale · metres** for the illustrated calibrated project and a compact **Includes native warnings** note alongside JSON. Use **Save files** as the single primary button and **Cancel** as a quiet secondary action. Add a small second state beside the main mockup where **Files saved** appears and a crisp short arrow settles on the JSON row. Keep this state visually distinct from errors and warnings.
