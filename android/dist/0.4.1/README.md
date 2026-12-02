# Fit Lab 0.4.1 arm64 debug preview

[Download the APK](ProGen3D-Fit-Lab-0.4.1-arm64-debug-preview.apk) and verify it with [SHA256SUMS](SHA256SUMS). This is a debug-signed APK for Android 8.0 or newer on an arm64 device. Its package is `au.com.progen3d.fitlab`, version code 5, version name 0.4.1. It uses the same debug certificate as the [0.4 preview](../0.4/README.md), so it can be installed over that build with `adb install -r ProGen3D-Fit-Lab-0.4.1-arm64-debug-preview.apk`.

The 0.4.1 update adds an eight-neighbor visual distance map to **Patches → Compare patches**. For each registered photo, valid pixels connect horizontally, vertically or diagonally when their Euclidean linear RGB distance is strictly below the chosen threshold. Connected regions follow all qualifying links. The map displays the links and region counts; tapping a pixel highlights its region and lists its direct neighbors. Excluded pixels never connect. The threshold and per-view summaries are saved and included in exported project JSON. The map is a photo-domain diagnostic and does not change native whole-chair scoring. The [design record](../../../docs/fit-lab-0.4/README.md) includes a [synthetic sample screenshot](../../../docs/fit-lab-0.4/images/Fit-Lab-0.4-adjacent-pixel-map.png).

## Verification recorded on 3 December 2026

- The eight-neighbor unit test passed diagonal, exclusion, strict-threshold, transitive-region and row-boundary cases.
- The Chromium workflow passed photo import, fit, local patch comparison, zero and nonzero map thresholds, texture extraction, native comparison, export and reload. The exported synthetic project JSON contains the eight-neighbor threshold and per-view region summaries.
- Gradle `verifyWorkspaceAsset`, `assembleDebug`, `lintDebug` and `assembleDebugAndroidTest` completed successfully. Lint reported zero errors and three warnings.
- Android `apksigner` verified the v2 signature. The debug certificate SHA-256 is `8f420328c42c85169e9d653e079cc780c0011e546a77c3bc62903c0ca39baaf5`. ZIP alignment verification passed.

No physical phone was connected. The Android instrumentation APK assembled, but its tests were not run on a device. Real-chair performance and installed upgrades require a handset check. The sample image and browser test use generated chair views.
