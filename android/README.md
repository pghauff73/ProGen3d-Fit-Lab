# ProGen3D Fit Lab for Android

This Android Studio project opens the bundled Fit Lab workspace in a local WebView. The chair, its six synthetic references, the perspective renderer, movable panels, keyboard and live event monitor run on device. Android’s document picker grants access to the chosen export file. The screen-array calculation in the workspace is a JavaScript reference implementation for the chair study.

Get the first debug APK, its SHA-256 and verification results in the [milestone 1 build folder](dist/m1/).

## Build and run

Use JDK 17, Android SDK Platform 35, Build Tools 34.0.0 and Platform Tools. Set `ANDROID_HOME` to your SDK installation or configure the SDK path in Android Studio. Open `android/` as the project. The checked-in wrapper downloads Gradle 8.9 and checks its SHA-256. The first build also downloads Android Gradle Plugin 8.7.3 and the test dependencies.

From `android/`, run the following commands. Windows users can substitute `.\gradlew.bat` for `./gradlew`.

```sh
./gradlew :app:assembleDebug :app:lintDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n au.com.progen3d.fitlab/.FitLabActivity
```

The app supports Android 8.0 (API 26) and later with an up-to-date Android System WebView. Its manifest requests no permissions. The bundled fitting workspace runs offline.

## Device regression test

Connect an Android device or start an emulator, then run `./gradlew :app:connectedDebugAndroidTest`. The test opens the installed activity and waits for the six-view chair fit. It checks 144 view evaluations, a leg position of −0.28, a taper of 0.60 and silhouette IoU of 1.0. It changes the leg position to −0.27, checks the six recalculated views and compares the exported grammar with the text shown in the editor. A second test pauses the fit, steps by one view, inspects a pixel, docks the inspector at 55% opacity and enters a new parameter with the floating keyboard. On Android 10 and later, a third test terminates the renderer, checks that the activity offers a retry and opens a fresh workspace. On Android 15 and later, the suite also checks that the workspace stays inside the visible system bars. The export test supplies a destination to the Android Save document request. Use the system picker on a phone to check the provider, cancel and retry gestures separately.

## Contents and exports

- `app/src/main/assets/workspace.html` contains the complete interface, render engine and event instrumentation. It also runs directly in a browser.
- `app/src/main/java/au/com/progen3d/fitlab/FitLabActivity.java` creates the offline WebView and connects JSON or P3D export requests to the Android Save document picker. The app writes only to the document selected by the user.
- Drag the panel title to move, release it near the workspace perimeter to dock, and open the panel menu to change transparency. Select a parameter to type with the floating keyboard. Tap a screen-array pixel or a monitor event for its calculated values.

## Work on the interface

Edit the JavaScript, CSS and template under `workspace/`, including the paper theme in `paper.css` and the live event renderer in `electro.js`. From `android/`, run `python workspace/assemble.py --sync` to refresh the packaged asset and the standalone HTML preview. Every Android build checks the asset byte for byte against the editable sources. Running the assembler without `--sync` writes only the standalone preview.

## Optional desktop screen-array stream

On a desktop with a compatible C++ build, pipe the standard output of your existing `screen-array --scores-only` command into the following reader. Run the reader from the Android project root after assembling the workspace HTML:

```sh
python tools/native_stream.py --html ProGen3D_Fit_Lab_Animated.html --port 8765
```

The reader accepts one JSON record per input line and serves the UI at [http://127.0.0.1:8765/?native=1](http://127.0.0.1:8765/?native=1). It forwards compact camera, light and scoring data after each completed native row is flushed. The bundled JavaScript renderer supplies detailed traces in standalone mode.

For inside-the-loop native events, use a Fit Lab checkout at commit `daf03e9ee3016e4a3661114748a406abbdee6f86`. From its root, run `git apply --check /path/to/tools/screen-array-calculation-trace.patch` and then `git apply /path/to/tools/screen-array-calculation-trace.patch`. Overlay the patched `screen-array/` sources into a compatible parent ProGen3D checkout and rebuild using the Fit Lab [screen-array build instructions](https://github.com/pghauff73/ProGen3d-Fit-Lab/blob/daf03e9ee3016e4a3661114748a406abbdee6f86/screen-array/README.md). In the original renderer's shell environment, set `PROGEN3D_SCREEN_TRACE=stages` for stage events, `PROGEN3D_SCREEN_TRACE=X,Y` for an image pixel (such as `82,83` when in bounds), or `PROGEN3D_SCREEN_TRACE=all` for all instrumented samples. Use `--scores-only` or `--score-frame` and pipe the renderer's stdout into the reader above. Full-sample mode produces a large event stream. The bridge keeps a bounded recent history for interactive display. Build the original C++ engine separately in a compatible desktop ProGen3D checkout. Use `python tools/native_stream.py --help` for the reader's input and connection options.

See [native trace options and verification](tools/NATIVE_TRACE.md) for the exact Git blob, input examples, record fields and tests.
