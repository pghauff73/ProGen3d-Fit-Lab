# Android milestone 1 · first installable Fit Lab

[Download the debug APK](ProGen3D-Fit-Lab-0.1-debug.apk?raw=1) · [SHA-256](SHA256SUMS) · [Gradle build log](build.txt) · [Android lint report](lint.txt)

Fit Lab 0.1 (build 1) fits one editable chair grammar against six bundled synthetic views. Each view uses its own camera pose with the shared projection and light model. The fitter updates the grammar editor and calculation monitor on the device. This milestone uses the bundled JavaScript screen-array reference. Photographic project import and the native C++ engine are scheduled for milestones 2 and 3.

## Build evidence

| Check | Result |
| --- | --- |
| Application | `au.com.progen3d.fitlab`, Android 8.0 / API 26 and later, target Android 15 / API 35 |
| Toolchain | JDK 17, Gradle 8.9 wrapper, Android Gradle Plugin 8.7.3, compile SDK 35 |
| Build | Debug app, instrumented test APK and lint completed in 68 Gradle tasks |
| Size and signature | 89,858 bytes, v2 signature verified, ZIP alignment verified |
| Debug certificate SHA-256 | `f5f41f371a5f4bb1e51c3936e877f7345b8a0f275a53712b3e011c815be743e1` |
| Packaged workspace | Extracted HTML matched the editable sources byte for byte. Changing one JS file caused the build to fail. Regenerating the asset restored a successful check. |
| Manifest | No requested Android permissions |
| Lint | Zero errors. Two warnings concern the bundled WebView's JavaScript and Android 12+ backup rules. |

This is a development build signed with an Android debug key. The build instructions and device test command are in the [Android project README](../../README.md). To verify the downloaded file, run `sha256sum -c SHA256SUMS` from this directory.
