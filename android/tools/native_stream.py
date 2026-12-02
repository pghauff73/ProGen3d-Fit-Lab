#!/usr/bin/env python3
"""Serve a Fit Lab HTML workspace and a read-only screen-array NDJSON event stream.

Pipe the standard output of an existing screen-array --scores-only command into:
    python3 native_stream.py --html ProGen3D_Fit_Lab_Animated.html --port 8765
Then open http://127.0.0.1:8765/?native=1 on this same computer.

An unmodified binary supplies one audit per completed native output row. Apply the
optional screen-array-calculation-trace.patch and enable PROGEN3D_SCREEN_TRACE to
stream instrumented native stages/samples as they execute. Raw image grids
are omitted to bound display traffic. The source repository is
https://github.com/pghauff73/ProGen3d-Fit-Lab/blob/main/screen-array/tools/sor_screen.cpp
"""
from __future__ import annotations
import argparse
import json
import math
import sys
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


MAX_LINE_BYTES = 2 * 1024 * 1024
HISTORY_SIZE = 1024
MAX_LIGHTS = 128
CALC_STAGES = {
    "grammar.evaluate", "grammar.geometry", "raster.clip", "camera.project", "raster.barycentric",
    "raster.depth", "raster.surface", "light.emitter", "shade.sample", "score.occluded",
    "score.mask", "score.sample", "frame.complete",
}
CAMERA_KEYS = ("projection", "calibrationSource", "verticalFovDegrees",
               "horizontalFovDegrees", "focalLengthPixels", "normalizedFocalLength",
               "aspectRatio", "principalPointPixels", "imageSize")
LIGHT_KEYS = ("name", "type", "intensity", "intensityUnit", "linearRgb",
              "usesColorTemperature", "colorTemperatureKelvin", "exposureCompensation",
              "lightExposureCompensation", "position", "rayDirection", "castsShadow",
              "shadowSoftness", "range", "innerConeRadians", "outerConeRadians",
              "areaDimensions", "twoSided")
MODEL_KEYS = ("family", "activeCount", "pointCount", "directionalCount", "spotCount", "areaCount")
WALK_KEYS = ("xx", "xy", "yx", "yy", "u", "v")
FRAME_KEYS = ("index", "t", "coordinates", "cameraEye", "cameraLookAt", "cameraDistance",
              "cameraHelixTurn", "cameraHelixThetaDegrees", "surfaceSigma", "surfaceAmbient",
              "texturePeriod", "textureStrength", "baseColor", "visual_distance",
              "visual_distance_pixels", "geometry_pixels", "target_mask_pixels",
              "silhouette_intersection_pixels", "occlusion_mask_pixels", "silhouette_iou",
              "threshold")


def primitive(value):
    """Accept only compact scalars or finite numeric vectors from the native schema."""
    if value is None or isinstance(value, bool):
        return value
    if isinstance(value, int):
        return value if abs(value) <= 2**53 else None
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, str):
        return value[:160]
    if isinstance(value, list) and len(value) <= 4 and all(
        isinstance(n, (float, int)) and primitive(n) is not None for n in value
    ):
        return [primitive(n) for n in value]
    return None


def select_fields(obj, keys):
    if not isinstance(obj, dict):
        return {}
    return {k: primitive(obj[k]) for k in keys if k in obj}


def decode_row(line):
    row = json.loads(line)
    if not isinstance(row, dict):
        raise ValueError("Expected a JSON object.")
    if row.get("type") == "calculation":
        stage, index, values = row.get("stage"), row.get("index"), row.get("values")
        if (not isinstance(stage, str) or stage not in CALC_STAGES or type(index) is not int
                or index < 0 or not isinstance(values, dict) or len(values) > 32):
            raise ValueError("Invalid native calculation record.")
        fields = {}
        for key, val in values.items():
            if (not isinstance(key, str) or not key.isascii() or not key.isalnum() or len(key) > 32
                    or (val is not None and (type(val) not in (float, int) or primitive(val) is None))):
                raise ValueError("Invalid native calculation operands.")
            fields[key] = val
        suffix = f" · pixel ({fields['x']}, {fields['y']})" if 'x' in fields and 'y' in fields else ""
        return ("native.calculation", stage, f"Native frame {index}{suffix}",
                {"index": index, "stage": stage, "values": fields})
    if row.get("type") == "superposition":
        frames = row.get("frames")
        if type(frames) is not int or frames < 0:
            raise ValueError("Invalid superposition frame count.")
        return ("native.superposition", "Native superposition",
                f"{frames} frames accumulated by the native executable.", {"frames": frames})
    index = row.get("index")
    if (type(index) is not int or index < 0 or not isinstance(row.get("cameraModel"), dict)
            or row["cameraModel"].get("projection") != "perspective"
            or type(row.get("visual_distance_pixels")) is not int):
        raise ValueError("Expected a screen-array perspective frame with RGB sample count.")
    data = select_fields(row, FRAME_KEYS)
    data["cameraModel"] = select_fields(row["cameraModel"], CAMERA_KEYS)
    data["lightModel"] = select_fields(row.get("lightModel"), MODEL_KEYS)
    lights = row.get("lights", [])
    if isinstance(lights, list):
        data["lights"] = [select_fields(o, LIGHT_KEYS) for o in lights[:MAX_LIGHTS]]
        if len(lights) > MAX_LIGHTS:
            data["omittedLightAudits"] = len(lights) - MAX_LIGHTS
    data["walker"] = select_fields(row.get("walker"), WALK_KEYS)
    return ("native.frame", "Native frame", f"Frame {index} · {row['visual_distance_pixels']} RGB samples.", data)


class EventHistory:
    def __init__(self):
        self.cv = threading.Condition()
        self.history = deque(maxlen=HISTORY_SIZE)
        self.started = time.monotonic()
        self.sequence = self.frame_count = self.calculation_count = 0
        self.finished = False

    def append(self, kind, title, detail, data):
        with self.cv:
            self.sequence += 1
            self.frame_count += int(kind == "native.frame")
            self.calculation_count += int(kind == "native.calculation")
            event = dict(id=self.sequence, time=round((time.monotonic()-self.started)*1000, 3),
                         type=kind, source="native", phase="Native screen-array", view=None,
                         title=title, detail=detail, counts={"frames": self.frame_count, "calculations": self.calculation_count}, data=data)
            self.history.append(event)
            self.finished = kind == "native.stream.end"
            self.cv.notify_all()

    def receive(self, fp):
        line_no = skipped = 0
        try:
            while True:
                line = fp.readline(MAX_LINE_BYTES+1)
                if not line:
                    break
                line_no += 1
                if len(line) > MAX_LINE_BYTES:
                    while line and not line.endswith(b"\n"):
                        line = fp.readline(MAX_LINE_BYTES+1)
                    skipped += 1
                    self.append("native.stream.error", "Native row skipped",
                                "Row exceeded 2 MiB. Use --scores-only for compact frame output.",
                                {"line": line_no})
                    continue
                if not line.strip():
                    continue
                try:
                    report = decode_row(line)
                except (ValueError, RecursionError, OverflowError):
                    skipped += 1
                    self.append("native.stream.error", "Native row skipped",
                                "Input was outside the screen-array frame schema.", {"line": line_no})
                    continue
                self.append(*report)
        except OSError:
            self.append("native.stream.error", "Input stream error", "The input pipe became unreadable.", {})
        finally:
            self.append("native.stream.end", "Native input closed",
                        f"{self.frame_count} native-format frames received.",
                        {"frames": self.frame_count, "calculations": self.calculation_count, "lines": line_no, "skipped": skipped})


class LocalServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def handler_for(html, history):
    class Reader(BaseHTTPRequestHandler):
        def fail(self, code):
            self.send_response(code)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def authorized(self):
            authority = self.headers.get("Host")
            port = self.server.server_port
            allowed = {f"127.0.0.1:{port}", f"localhost:{port}"}
            if port == 80:
                allowed.update(("127.0.0.1", "localhost"))
            if authority not in allowed:
                return False
            origin = self.headers.get("Origin")
            if origin and origin != "http://"+authority:
                return False
            referer = self.headers.get("Referer")
            if referer:
                parsed = urlsplit(referer)
                if parsed.scheme != "http" or parsed.netloc != authority:
                    return False
            return self.headers.get("Sec-Fetch-Site", "none") in ("same-origin", "none")

        def do_GET(self):
            if not self.authorized():
                return self.fail(403)
            # Exact origin paths only. This adapter never reads a request-supplied file path.
            if self.path in ("/", "/?native=1"):
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(html)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("X-Frame-Options", "DENY")
                self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
                self.end_headers()
                self.wfile.write(html)
            elif self.path == "/events":
                self.send_events()
            else:
                self.fail(404)

        def send_events(self):
            try:
                cursor = int(self.headers.get("Last-Event-ID", "0"))
                if cursor < 0:
                    raise ValueError()
            except ValueError:
                return self.fail(400)
            with history.cv:
                if history.finished and cursor >= history.sequence:
                    return self.fail(204)
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            try:
                while True:
                    with history.cv:
                        history.cv.wait_for(lambda: history.sequence > cursor or history.finished, timeout=8)
                        records = [o for o in history.history if o["id"] > cursor]
                        done = history.finished
                    if not records:
                        if done:
                            return
                        self.wfile.write(b": waiting for screen-array output\n\n")
                    else:
                        first = records[0]["id"]
                        if cursor+1 < first:
                            lost = first-cursor-1
                            notice = dict(id=first-1, time=records[0]["time"], source="native", phase="Native screen-array",
                                          type="native.stream.gap", title="Earlier events expired",
                                          detail=f"{lost} events preceded the available replay window.",
                                          view=None, counts={}, data={"skipped": lost})
                            self.send_one(notice)
                        for item in records:
                            self.send_one(item)
                            cursor = item["id"]
                    self.wfile.flush()
                    if done:
                        return
            except (ConnectionError, OSError):
                return

        def send_one(self, item):
            encoded = json.dumps(item, separators=(",", ":"), allow_nan=False)
            self.wfile.write(f"id: {item['id']}\ndata: {encoded}\n\n".encode("utf-8"))

    return Reader


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--html", required=True, type=Path, help="Fit Lab's self-contained workspace HTML")
    parser.add_argument("--port", default=8765, type=int, help="loopback port (default 8765)")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")
    try:
        html = args.html.read_bytes()
        history = EventHistory()
        server = LocalServer(("127.0.0.1", args.port), handler_for(html, history))
    except OSError as error:
        parser.error(str(error))
    with server:
        threading.Thread(target=history.receive, args=(sys.stdin.buffer,), daemon=True).start()
        print(f"Open http://127.0.0.1:{args.port}/?native=1 · reading screen-array NDJSON from stdin", file=sys.stderr, flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
