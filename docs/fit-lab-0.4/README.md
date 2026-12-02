# Fit Lab 0.4 design and implementation record

The documents here record the chair-only redesign, the screen-array evidence and the end-to-end Android build plan. The 0.4 plan describes the target acceptance gates; the [Android README](../../android/README.md) and verification report describe what the current build actually passed.

## Plans and research

- [End-to-end 0.4 APK plan](FIT_LAB_0.4_END_TO_END_APK_PLAN.md)
- [Implementation plan](FIT_LAB_IMPLEMENTATION_PLAN.md)
- [Expanded feature specification](FIT_LAB_EXPANDED_FEATURE_SPEC.md)
- [Redesign report](FIT_LAB_ANDROID_REDESIGN_REPORT.md)
- [UI data and research](FIT_LAB_UI_DATA_AND_RESEARCH.md)
- [Ten UI image prompts](FIT_LAB_UI_IMAGEGEN_PROMPTS.md)
- [Screen-array RGB patch investigation](FIT_LAB_SCREEN_ARRAY_RGB_PATCH_INVESTIGATION.md)
- [Complete screen-array algorithm guide](../../screen-array/docs/SCREEN_ARRAY_ALGORITHM_0.4.md)
- [Pathway recovery](FIT_LAB_PATHWAY_RECOVERY.md)
- [Original Android app plan](ANDROID_APP_PLAN.md)
- [User-supplied patch-fitting note](source-notes/RGB_visual_distance_patch_fitting.txt). The two uploaded copies had identical SHA-256 digests, so one copy is retained.

## Images

The four `exec-*.png` files below are generated design concepts. They show proposed layouts and example numbers, not measured results from the APK. The other images are browser workspace captures.

| Image | Content |
| --- | --- |
| [Camera model concept](images/exec-12300300-31d7-4882-a459-8672e623e3a8.png) | Camera controls, reprojection and per-view roles |
| [Patch matching concept](images/exec-299a99cc-2399-453a-b00d-b2507ccbac59.png) | Four-step linked feature workflow |
| [Light model concept](images/exec-a34d43a9-2f44-48e5-89dd-3257719cb196.png) | Selected light, hypotheses and warnings |
| [Multi-image comparison concept](images/exec-41d5d177-b677-43e2-a91d-a68d2293b8da.png) | Full silhouette and linked-feature comparison |
| [Earlier patch workspace](images/Fit-Lab-patch-workspace.png) | Browser capture of the 0.3 patch UI |
| [0.4 chair result](images/Fit-Lab-0.4-result.png) | Browser capture of the 0.4 WebGL result using a synthetic chair fixture |
| [Adjacent-pixel distance map](images/Fit-Lab-0.4-adjacent-pixel-map.png) | Browser capture of the registered patch’s eight-neighbor graph with one connected region selected |

Only four generated concepts were present in the workspace. The ten-prompt document is retained in full.
