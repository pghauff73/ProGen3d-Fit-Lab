# Source-pixel boundary and patch regression

Run `android/tests/java/test-boundary-photo.sh` from the repository root with JDK 17+, Python and Pillow. The script checks the bundled photographs, decodes original-resolution RGB, and runs the same Java classes used by Android. The synthetic cases cover threshold-supported junctions, transparent crossing flows, measured overlap over eight marks, conservative single-gap bridging, excluded regions, cubic geometry and disjoint four-sided interiors.

With comparable neighbours defined by Euclidean byte-RGB distance below 12, the front tuft ROI at (387,185), 235×237, produces 218 edges and 16 supported one-pixel bridges. The oblique ROI at (320,153), 260×244, produces 935 edges and 14 bridges. Both scans return zero persistent four-arm crossings and zero fully supported quadrilaterals. At a crossing, the graph associates each incoming edge with its own forward continuation. Only shared observed travel along an edge contributes to the overlap budget.

| Photo and four-corner case | Supported sides | Fit |
|---|---:|---|
| Front central tuft | 3/4 | Open. A rival cubic explains the right side despite 99.46% station coverage. |
| Oblique central tuft | 4/4 | Eligible. Measured side coverages in boundary order were 94.94%, 100%, 97.40% and 94.59%. |
| Front and oblique inset cells and invented crossbars; plain rear fabric | 5 negative cases | All five were rejected. |
| Side armrest piping, two supplied endpoints | 1/1 | Eligible. The single seam had 99.11% station coverage and 549 distinct measured marks. |

The guided fitter gets measured source pixels and supplied cyclic corner positions. It estimates the two endpoint tangents from failed cardinal comparisons and a darker seam between two brighter flanks. Candidate cubics compete for evidence along the side. A rival offset by at least 3.5 pixels over at least a quarter of training stations can keep the side open. Its numerical settings follow the earlier chair endpoint experiment. Stations reserved for checking a side use the same photograph, the supplied corners fix both endpoints, and these photographs show one chair. The image tests establish repeatable behaviour for this study. Transfer to different chairs requires an independent dataset.

The unseeded detector and guided fitter use different evidence representations. The unseeded detector stores original pixel interfaces and connects one-to-one oriented fragments. The guided baseline marks both incident pixels of a failed comparison, evaluates radial support within 2 pixels, and uses a local two-flank luminance measurement. Labels and source transforms in the results identify which evidence produced each outline.

`BoundaryNetwork` accepts ROIs up to 512×512 and flags a partial scan at 1,800 supported edges. Partial scans expose their measured edges for review and suppress unsupported patch completion. Source-pixel edge IDs may be shared by adjacent patch interiors. `GuidedBoundaryFit` applies its four-side acceptance gates, checks the fitted outline for intersections, and checks image bounds and exclusions before allowing a patch.

## Negotiated circulation

`android/tests/java/test-negotiated-flow.sh` exercises a source-constrained shape fit before the timing simulation. Candidate routes come from the selected connected area or from ordered failed-link evidence. The solver tests whole-route and local changes to control positions, reducing turning, changes in turning and crowding along shared same-type runs. It checks every candidate segment against the original field. Independent routes that cross at a point retain their directions. Closed candidates retain winding and 82–118% of initial signed area. Open curves retain their endpoints, with a supported, tangent-compatible closing segment of up to two pixels allowed. The seed's initial closure, verified final closure, circular classification, reduction in energy and RMS movement are separate measurements.

The dented annulus converged after 108 sweeps in either winding direction. Compactness rose from 0.8227 to 0.9979, RMS turn fell from 26.613 to 9.001 degrees and controls moved 1.728 source pixels RMS. The observed rectangular boundary remained noncircular at compactness 0.709. Two equal-type paths with common fixed ends separated laterally, lowering the clearance-weighted shared fraction from 1 to 0. A faint near-parallel crossing of two straight paths incurred zero overlap. Failed RGB links, excluded intermediate pixels and absent boundary evidence blocked unsupported fits.

The local point updates have a finite sweep budget. The connected seed generator uses an eight-ray outline with a reachable-component fallback. It can abstain if its initial footprint cannot fit within the original image. Digitised boundary curves allow a 0.36-pixel positional tolerance to the observed dual edges and at most 1.2 pixels of motion per control. Straightness, tangent and clearance gates estimate sustained sharing, so an ambiguous shallow curved junction still requires review of the measured arms. A supported loop with a nonuniform bend can remain closed and noncircular.
