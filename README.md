# ProGen3D Fit Lab

This repository collects the `screen-array` CPU renderer and multi-image fitting tools from ProGen3D Fit Lab.

- Source and build instructions: [`screen-array/README.md`](screen-array/README.md)
- Implementation files, examples, and manifest: [`screen-array/`](screen-array/)
- Detailed algorithm: [screen-array CPU fitting and Fit Lab 0.4 integration](screen-array/docs/SCREEN_ARRAY_ALGORITHM_0.4.md)

The C++ target is built inside a compatible ProGen3D source checkout because it links ProGen3D grammar, lighting, image, and material infrastructure. This repository contains the screen-array-specific files, not a duplicate of the full application source tree.

## Android app

The [Android project](android/README.md) includes the paper-blue workspace, six-view chair fitting demonstration, and live calculation monitor. Open the `android/` directory in Android Studio for the build described in its README.

The [Android APK implementation plan](docs/ProGen3D_Fit_Lab_Android_APK_Implementation_Plan.pdf) covers the first device build, photographic project import, the native screen-array port, and iterative grammar writing.

The [Fit Lab 0.4 design record](docs/fit-lab-0.4/README.md) includes the later redesign, feature specification, screen-array patch research, end-to-end APK plan and available UI images.
