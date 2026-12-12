# Fit Lab 1.4 · From a photograph to a P3D model

Start with **Camera** or **Add photos**. **Any object** is the default. Switch to the chair specialist from Project photos to reuse the originals. Automatic fitting starts after a successful import. The moving blue arrow follows the actual operation. You can stop a run, change the method or correct an outline and try again. The specialist chair workflow is still available.

## Capture a useful set

1. Frame the entire object. Use a matte, plain background with a contrasting colour. Keep shadows off the backdrop. Under **Subject selection**, leave **Automatic** on to use contrast for clean shots and an offline model for clutter. Choose **Cluttered scene** or **Plain background** to force one method. A confirmed mask takes priority until you reset it.
2. Start in front, keep the camera level and step around the object. The default order is front, right, rear, left, front right, rear right, rear left, front left. Use up to eight views. Check the angle under each photo, especially when the gallery sorted the photos for you. These are assumed angles. The app does not calibrate arbitrary camera poses.
3. Take the perpendicular side view early. A single image gives a profile with an assumed depth. Set **Depth / height** if a relative depth is known. For example, enter 0.4 for a 20 cm deep object 50 cm high. The hull intersects that limit with observed side constraints. The turned profile uses its measured radius.
4. A red border indicates a stopped run. Fix the named problem, remove the photo, or use **Trace outline** to tap the boundary in order. Use at least three points. **Apply outline** restarts automatic fitting when enabled. Yellow marks a caution that permits completion. Confirm the blue area covers the intended object. Cyan marks missed pixels and orange marks excess projected coverage.

## Review and check

Use **Check subject** on the photo. Blue shows the proposed mask. Tap **Subject +** inside each missing part and **Background −** on unwanted floor, wall and shadow. Undo mistakes, then confirm. Each tap recomputes the foreground on a working copy up to 224 pixels long. Use a trace for a continuous outer boundary. Tracing replaces tap selection and cannot describe internal holes. A crop needs a new photograph.

For a general object, place the front first, then enter each other camera yaw under its photo. Right is +90°. A second fitting view should be substantially different. Use **Add check view** for a new direction, typically 45° after a front and side pair. Confirm the suggested angle against the real photograph. Repeating a fitting view at 180° does not establish new depth under parallel projection. **Check only** views are scored after model selection. They cannot change the winning geometry. A photo used to tune the result should be replaced with a fresh check for final validation.

The app keeps one-view results as drafts. The general approval button requires two fitting angles over 25° apart modulo 180°, a check direction more than 12° from every fitting direction, no flagged masks and at least 75% overlap on every scored photo. These are review thresholds. They do not certify dimensions. Confirming a chair revision without enough evidence leaves it provisional. For chair curves, the mean across all reserved cameras must improve by more than 0.025 image pixels, with no camera worsening by more than 0.025 pixels. Otherwise a saved change remains a candidate and the previous verified curves or base model are retained.

## Scale and camera reference

For general objects, optional **Object height in mm** scales P3D and OBJ outputs to metres. Without a supplied height, the unit of length is one object height. The chair specialist uses seat width for scale. Enter the measured length for the relevant route.

For perspective, turn off automatic fitting during setup. Place the object upright at the centre of a level square that encloses its footprint. Keep the same lens, aspect ratio and photo orientation. Use at least two fitting views. Enable **Fit using a ground square** and enter square side divided by object height. Tap the same physical corners in every image, including check photos, in this order — front left, front right, rear right, rear left. Keep all corners in frame and mark them by physical identity even when viewed from behind. Supply vertical FOV if known. Use **Run auto fit**.

Only fitting images contribute to the shared lens estimate. Each camera pose uses its own four corners. The pinhole model assumes a centred principal point and negligible distortion. Inspect corner reprojection RMS in working-image pixels. The volume search compares 32 and 64 height layers on a 64 × 64 footprint. A convex cross-section can bridge separated legs, through-holes or handles. Prefer the specialist for chairs. Use a separate photo to inspect any such approximation.

## Categories

| Selection | How the fit is made |
| --- | --- |
| Any object | Scores the applicable general methods below. Use this when the shape is unfamiliar. |
| Irregular / multi-part | Intersects silhouette strips into a visual hull. Preserves separate horizontal runs such as the gap under a bridge. |
| Round / turned | Uses the mean silhouette radius at each height to build 24-sided sections about the vertical axis. Try bottles, vases or spindles. |
| Box / cabinet | Fits the extent of a rectangular solid. Best for planar sides. |
| Flat / relief | Gives the front silhouette a shallow extrusion. Try badges, signs or flat cut-outs. |
| Chair · specialist | Uses the existing six-part grammar and five camera and dimension strategies. Add at least two Fit views, inspect the candidate, then accept it for native auditing on ARM64. |

### Model and scores

In the default parallel projection, each outline is centered on its bounding box and normalized to height one. At a given height a visible interval [a,b] in a view with yaw θ constrains the solid to a ≤ x cos θ − z sin θ ≤ b. The general hull clips polygons against each strip, unions runs from the same view and intersects different views. A 24- and 72-level search compares these shapes, except for the single box. Matching neighbouring bands merge. Tiny enclosed gaps can be filled to reduce false holes caused by printed details. Check narrow slots and handles carefully.

The model is projected back to each input silhouette. Overlap is the pixel count in the intersection divided by the count in the union. Selection uses mean overlap minus 0.00008 per solid to break near ties in favour of simpler models. The main overlap is the unpenalized fitting mean. The evidence card separates fit, check and lowest overlap. Low overlap below 38% stops production. A view below 75% triggers a warning. Unreliable automatic foreground estimates are marked for verification.

**Fit overlap measures agreement with the outlines used for fitting. Check overlap measures agreement with reserved silhouettes.** A partial foreground can yield high agreement while omitting part of the object. One view cannot establish depth, and silhouettes cannot establish hidden cavities or absolute scale. This is an approximation for isolated upright objects. Reflective surfaces, disconnected components, articulated forms, diagonal perspective, clutter and very fine features need care. P3D and OBJ describe a collection of capped solids. Shared internal faces can remain. Check and join solids before fabrication.

**3D Studio** opens the fitted mesh. **Motion** uses the saved project timeline. **Grammar** opens the restricted slice editor. Keep paired convex polygon sections identical and adjust their bounds or coordinates with up to six decimal places. Draft projections are recomputed against the original views and kept separate from the scored mesh. Export the edited draft from its editor. Saving P3D from the result exports the fitted geometry. Pixel Field is available from each photograph.

## Measuring the result

Set the known height or seat width before fitting. Open **Physical measurements** on a scaled result. Enter an independently measured width, depth or height where available and set the allowed error in mm. Reference lengths do not contribute to the score. A positive error means the model is larger. A failed check downgrades the export to a draft. The measurements apply to this specific base fit. Check again after editing.

For the chair specialist, use **Cross-check curves across fit cameras** to test a proposal by leaving out each fitting camera in turn. Use at least three fit cameras plus a separate check camera. Inspect **Controls JSON** for support and rejection reasons.

Use **Settings → Device checks** on Android to check the latest camera decode, try an offline voice, run the projection load and export a local record. See the [field protocol and results](FIELD-TESTS.md) for limits.

## Coach and camera privacy

- Drag the floating robot to reposition it. Tap it for advice, voice controls, notes, ideas and rating history. The on-device coach works without an API key. **Ask AI** prepares a request in the optional [OpenAI assistant](../docs/design/README.md). Review and send it explicitly. Fitting never sends a prompt automatically.
- The coach compares up to ten recent productions using the latest method and fitting view count. Fit and check averages are separate. A refit at the same project input revision replaces that entry. Uncertain automatic foregrounds and bundled samples are excluded. Chair scores enter on acceptance. This metric cannot assess personal ability or certify dimensional accuracy. Compare similar objects and view counts.
- Local storage holds notes, ideas, speech preference and up to 60 history entries independently of photo projects. Removing a project leaves that history intact. Remove entries and clear history in the coach. Sharing history with AI is off by default and resets on reload. If enabled, a chat can include the eight latest entries, ten recent scores and the coach's advice. Sharing photo previews is a separate switch. API usage may incur charges.
- Speech uses an installed offline English voice for guidance and assistant replies. Availability varies by device. The camera never requests microphone input. Android launches the system camera with a temporary grant for a single JPEG. Mobile browsers request rear camera capture through the image picker. A supported secure desktop browser can show live video and stops the stream after capture, cancel or hiding the page. The local photo picker remains available.
