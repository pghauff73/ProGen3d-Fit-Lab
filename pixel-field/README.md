# Pixel Field

The standalone and embedded editions use the same [signed offline activation](../licensing/README.md) as Fit Lab. For a static server use HTTPS or localhost.

Open **Material noise models** for separate RGB variance curves, fitted Winthrop examples and your own photo pairs. See the [method and held-out results](../docs/pixel-field/reference.md).

The [surface noise study](../docs/pixel-field/studio.md) describes the source-pixel predictor, empirical error intervals and uncorrected Y profile checks. Open **Chair seam** and scroll to **Surface noise & prediction**.

Serve this directory as static files or run `python3 pixel-field/build.py` from the repository root to create the offline desktop HTML and a source archive. Run `node --test pixel-field/ridge.test.mjs pixel-field/tests/*.test.mjs` with Node 24. The tests cover all six sizes, fractional centres, both travel directions, signed radii and preservation of constant RGB under curved integration.

The Winthrop example is byte-identical to the front photograph in the existing screen-array leg study. The landscape demo is from Unsplash and remains a separate photo asset. These photographs are outside the code license. Keep the photo credits and check distribution rights when publishing app-store media. Local analysis works without a server. No original user photos are transmitted.

In source coordinates X increases right and image rows increase down. Angles are clockwise. Signed correction uses local Y upward. Legacy distance modes keep their original Y convention. Z is colour change, independent of physical depth. Mean and median corrections intentionally share one corrected RGB vector across a row. Agreement within that row cannot establish noise removal.

Use the same measurement modules across desktop and Android. Keep the original screen-array tree and build it against ProGen3D 56fa6c9e2e959e7a2b73a27c0ed0b85d9cdd3410.
