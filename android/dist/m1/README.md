# Android milestone 1 · first installable Fit Lab

[Download the debug APK](ProGen3D-Fit-Lab-0.1-debug.apk?raw=1) · [SHA-256](SHA256SUMS) · [Gradle build log](build.txt) · [Android lint report](lint.txt)

Fit Lab 0.1 (build 1) fits one editable chair grammar against six bundled synthetic views. Each view uses its own camera pose with the shared projection and light model. The fitter updates the grammar editor and calculation monitor on the device. This milestone uses the bundled JavaScript screen-array reference. Photographic project import and the native C++ engine are scheduled for milestones 2 and 3.

## Android 15 device results

The hardware-accelerated Android 15 emulator ran the bundled fixture in airplane mode using Android System WebView 124.0.6367.219. Each of the four instrumented tests passed. A separate test installed the exact APK in this folder, cancelled and retried a save in Android Files, then read the exported files back from Downloads. [GitHub Actions run](https://github.com/pghauff73/ProGen3d-Fit-Lab/actions/runs/46798212355)

| Check | Observed result |
| --- | --- |
| Shared grammar fit | 144 evaluations across six synthetic chair images recovered leg position −0.28 m and taper 0.60. Both silhouette and patch intersection over union reached 1.000. The reported RGB error was zero for this fixture. |
| Edited geometry | Entering −0.27 with the floating keyboard updated the shared grammar and recalculated all six views. |
| Calculation monitor and panels | Pause and single-step advanced by one view. The inspector displayed a sampled surface's depth and RGB. Docking and setting opacity to 55% produced the corresponding UI events. |
| System bars and recovery | The measured workspace fit inside the visible Android bars. Terminating its renderer showed the native retry screen. Reopening it created a fresh working workspace. |
| Grammar export | Cancelling created no chair document in Downloads. Retrying produced `Chair.p3d` with the exact 4,644 UTF-8 bytes shown by the grammar writer. |
| JSON exports | `Chair-fit.json` contained all six view scores, and `Chair-events.json` retained all 812 events in this run. |

[See the device screenshot](android-15-workspace.png) · [Read the exported grammar](Chair.p3d) · [Download the test results and exported files](Android-15-device-evidence.zip?raw=1)

Physical handset verification remains open. Local software-only emulator runs encountered native System WebView crashes on Android 15 and 16. The Android 15 stock WebView tester reproduced the failure on a simple arithmetic page. The final acceptance run above used hardware acceleration. Android 16 compatibility still needs a successful run.

## Build evidence

| Check | Result |
| --- | --- |
| Application | `au.com.progen3d.fitlab`, Android 8.0 / API 26 and later, target Android 15 / API 35 |
| Toolchain | JDK 17, Gradle 8.9 wrapper, Android Gradle Plugin 8.7.3, compile SDK 35 |
| Build | Debug app, instrumented test APK and lint completed in 69 Gradle tasks |
| Size and signature | 92,881 bytes, v2 signature verified, ZIP alignment verified |
| Debug certificate SHA-256 | `f5f41f371a5f4bb1e51c3936e877f7345b8a0f275a53712b3e011c815be743e1` |
| Packaged workspace | Extracted HTML matched the editable sources byte for byte. Changing one JS file caused the build to fail. Regenerating the asset restored a successful check. |
| Manifest | No requested Android permissions |
| Lint | Zero errors. Two warnings concern the bundled WebView's JavaScript and Android 12+ backup rules. |

This is a development build signed with an Android debug key. The build instructions and device test command are in the [Android project README](../../README.md). To verify the downloaded file, run `sha256sum -c SHA256SUMS` from this directory.
