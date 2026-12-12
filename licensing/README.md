# Fit Lab offline activation

## Activate a copy

1. Open Fit Lab or standalone Pixel Field. The browser supports downloaded HTML files in current Chrome or Edge, HTTPS and localhost. The Android APK verifies the same keys offline.
2. Open your text key file. Paste the entire line beginning with `P3D1.` and choose **Activate**.
3. Use **Activation** on the Projects screen or Pixel Field header to see the key ID and expiry, enter a replacement or remove the saved key. Save work before changing keys. Android reopens the workspace. Projects already saved on the device are preserved.

The app remembers a verified key in Android private preferences or browser local storage. Different files, devices, profiles and origins can require activation separately. When browser storage is blocked, activation lasts for the current tab. Reuse the same key in Fit Lab and Pixel Field. Embedded Pixel Field inherits the active session and verifies the same signature again. Clearing app or browser data can erase local projects too. Use **Remove key** for activation alone.

Expiry uses the device clock. Permanent keys have no end date. A dated key is valid through the selected day in UTC. The app locks when an expiry is detected, including on resume. Save work before the deadline. Enter a replacement key to continue.

## Issue keys as the owner

Keep the private issuer kit backed up separately. Never ship it with the application. Anyone with the private PEM file can issue keys. There is no remote recovery or revocation service.

1. Extract the private kit. Open **Issue-keys.html** locally in Chrome or Edge on a trusted computer.
2. Choose **signing-key.pem**. Leave the last valid day blank for a permanent key or select a date.
3. Choose **Generate key**, then **Download key file**. Send only that recipient's text file. Each key has a random ID. Keep a record of the ID, recipient and expiry. The generator does not maintain a customer database.

The issuer utility verifies each signature against the build's public key. It reads the private key locally and neither uploads nor saves it. Store the unencrypted PEM and its backups in encrypted storage. Do not paste it into a chat, issue or source file. The normal distribution contains only the public verification key.

## Build and test

The signing key is unnecessary for builds. Run from the repository root with the prerequisites described in the [Android guide](../android/README.md).

```sh
python3 pixel-field/build.py
python3 android/workspace/assemble.py --sync
bash tests/fit-lab.sh
cd android
./gradlew :app:assembleDebug :app:assembleRelease :app:assembleDebugAndroidTest
./gradlew -PfitLabReferenceOnly :app:assembleDebug :app:assembleRelease
```

The reference-only switch omits the native renderer. Both variants use the same APK output paths, so copy each build before switching. Use your normal Android release signing credentials before distributing a release APK. Android package signing and offline activation use independent keys. The activation check also covers the direct static entry at `pixel-field/index.html`. The browser app defers script execution and project access until the signature is verified. The native WebView initially exposes only the licence bridge. Java independently verifies the signature before attaching native tools, and rebuilds the WebView when a key is changed or expires.

Automated tests use ephemeral issuers with an in-memory copy of the web page. No development key or build-type exception is accepted by shipped clients. The production pin must reject a test key. Run device instrumentation on a clean installation to check the locked state, then activate it and run again to cover the workspace. The functional WebView tests require an activated install. Older distributions remain unchanged. Historical binaries and standalone source examples are outside the 0.9 app distribution.

## Signing details for developers

The wire format is `P3D1.<16 lowercase hex ID>.<exclusive Unix expiry in seconds or 0>.<signature>`. Sign the ASCII prefix through the expiry using ECDSA over P-256 with SHA-256. The signature is 64 bytes in IEEE P1363 format encoded as canonical unpadded base64url. Android converts that signature to DER for its platform verifier. The pinned public SPKI in `pixel-field/activation.js` is shared by the web pages and Gradle's generated BuildConfig.

To build the offline issuer UI or generate additional keys with the existing private file, replace the path below with a private directory outside this checkout. The output files must be new.

```sh
python3 licensing/build-issuer.py /private/location/Issue-keys.html
node licensing/issue.mjs issue /private/location
node licensing/issue.mjs issue /private/location 2030-12-31
```

For an independent fork, create a fresh private directory outside the repository and run `node licensing/issue.mjs init /private/location`. This creates signing-key.pem exclusively and prints the public SPKI. Replace only the publicKey constant in the verifier with that public value. Rebuild the issuer, regenerate the offline pages and rebuild every Android variant. Changing the pin invalidates all earlier keys for those builds. Back up the original issuer first.

### Limits

This is an offline entitlement check. Keys are transferable and the system does not count seats, bind hardware, read personal identifiers, call a server or prevent reuse after removal. Offline clients cannot reliably detect clock rollback, remotely revoke a key or prevent someone from modifying the client. Activation applies to these app builds. The [repository licence](../LICENSE) remains in force.
