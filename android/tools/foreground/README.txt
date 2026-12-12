Offline foreground model and inference libraries

U²-Net P by Xuebin Qin and co-authors. U²-Net: Going Deeper with Nested U-Structure
for Salient Object Detection, Pattern Recognition, 2020. Apache License 2.0.
https://github.com/xuebinqin/U-2-Net
ONNX conversion distributed with rembg
https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx
SHA-256 of uncompressed u2netp.onnx
309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8

ONNX Runtime Web 1.20.1, Microsoft, MIT license, with bundled third-party notices.
https://www.npmjs.com/package/onnxruntime-web/v/1.20.1
The JS, MJS and WASM files are from the package's dist directory.
All four artifacts are compressed without modification with gzip -9 -nc.
No external service receives an image. A dedicated local worker runs one WASM
thread and releases the session after the current batch. Use a current WebView
with WASM SIMD and DecompressionStream. Contrast selection remains available
if the worker cannot run. Full license texts follow in the offline application.
