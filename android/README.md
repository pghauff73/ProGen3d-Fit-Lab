# ProGen3D Fit Lab for Android

This Android Studio project opens the bundled Fit Lab workspace in a local WebView. The chair, its six synthetic references, the perspective renderer, movable panels, keyboard and live event monitor run on device. Android’s document picker grants access to the chosen export file. The screen-array calculation in the workspace is a JavaScript reference implementation for the chair study.

## Build and run

1. Open the directory containing settings.gradle in Android Studio.
2. Use JDK 17, install Android SDK Platform 35 and choose Gradle 8.9. The project pins Android Gradle Plugin 8.7.3.
3. With a local Gradle 8.9 installation, run `gradle assembleDebug` from the project directory. The first Gradle sync downloads its build dependencies.
4. Install the result with Android Studio's Run action or `adb install -r app/build/outputs/apk/debug/app-debug.apk`. Use Android 8.0 (API 26) or later with an up-to-date Android System WebView.

In Android Studio, select your local Gradle 8.9 installation. If you prefer a wrapper, run `gradle wrapper --gradle-version 8.9` using Gradle 8.9 in this directory.

## Contents and exports

- `app/src/main/assets/workspace.html` contains the complete interface, render engine and event instrumentation. It also runs directly in a browser.
- `app/src/main/java/au/com/progen3d/fitlab/FitLabActivity.java` creates the offline WebView and connects JSON or P3D export requests to the Android Save document picker. The app writes only to the document selected by the user.
- Drag the panel title to move, release it near the workspace perimeter to dock, and open the panel menu to change transparency. Select a parameter to type with the floating keyboard. Tap a screen-array pixel or a monitor event for its calculated values.

## Work on the interface

Edit the JavaScript, CSS and template under `workspace/`, including the paper theme in `paper.css` and the live event renderer in `electro.js`, then run `python workspace/assemble.py` from the project root. Copy the resulting `ProGen3D_Fit_Lab_Animated.html` to `app/src/main/assets/workspace.html` and rebuild the Android project. The distributed HTML was checked byte for byte against a fresh assembly from these editable files.

## Optional desktop screen-array stream

On a desktop with a compatible C++ build, pipe the standard output of your existing `screen-array --scores-only` command into the following reader. Run the reader from the Android project root after assembling the workspace HTML:

```sh
python tools/native_stream.py --html ProGen3D_Fit_Lab_Animated.html --port 8765
```

The reader accepts one JSON record per input line and serves the UI at [http://127.0.0.1:8765/?native=1](http://127.0.0.1:8765/?native=1). It forwards compact camera, light and scoring data after each completed native row is flushed. The bundled JavaScript renderer supplies detailed traces in standalone mode.

For inside-the-loop native events, use a Fit Lab checkout at commit `daf03e9ee3016e4a3661114748a406abbdee6f86`. From its root, run `git apply --check /path/to/tools/screen-array-calculation-trace.patch` and then `git apply /path/to/tools/screen-array-calculation-trace.patch`. Overlay the patched `screen-array/` sources into a compatible parent ProGen3D checkout and rebuild using the Fit Lab [screen-array build instructions](https://github.com/pghauff73/ProGen3d-Fit-Lab/blob/daf03e9ee3016e4a3661114748a406abbdee6f86/screen-array/README.md). In the original renderer's shell environment, set `PROGEN3D_SCREEN_TRACE=stages` for stage events, `PROGEN3D_SCREEN_TRACE=X,Y` for an image pixel (such as `82,83` when in bounds), or `PROGEN3D_SCREEN_TRACE=all` for all instrumented samples. Use `--scores-only` or `--score-frame` and pipe the renderer's stdout into the reader above. Full-sample mode produces a large event stream. The bridge keeps a bounded recent history for interactive display. Build the original C++ engine separately in a compatible desktop ProGen3D checkout. Use `python tools/native_stream.py --help` for the reader's input and connection options.

See [native trace options and verification](tools/NATIVE_TRACE.md) for the exact Git blob, input examples, record fields and tests.

The activity source passed the JDK Java parser, and the manifest passed XML validation. A browser test double verified that the app sends the expected grammar, fit JSON and event JSON through the native saveText contract. This source distribution was prepared without an installed Android SDK or Gradle. Building an APK and running the native document picker on an Android device remain to be verified.
