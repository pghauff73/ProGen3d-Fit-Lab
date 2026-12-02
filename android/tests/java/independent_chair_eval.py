"""Evaluate Java's fixed connected-square preset on labelled chair instance polygons.

Usage from repository root:
  python android/tests/java/independent_chair_eval.py /path/to/coco128-seg.zip --out report.json
Requires Python 3, NumPy, Pillow and a JDK. No network access or writes outside --out and temp.
"""
import argparse
import hashlib
import io
import json
import math
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZipFile

import numpy as np
from PIL import Image

ARCHIVE_SHA256 = "8219f78b7d5ec2a164b2f8bca873918c34d275bc94e3bd87cf01b15d97fe1cad"
SOURCE_URL = "https://github.com/ultralytics/assets/releases/download/v0.0.0/coco128-seg.zip"
HERE = Path(__file__).resolve().parent
JAVA = HERE.parent.parent / "app/src/main/java/au/com/progen3d/fitlab"
COUNTS = ("foreground", "accepted_foreground", "interior_pairs", "raw_interior_pass",
          "group_interior_match", "boundary_pairs", "raw_boundary_pass", "group_boundary_match",
          "regions", "mixed_regions", "foreground_in_mixed", "accepted_tiles")


def polygon_mask(coords, w, h):
    """Even-odd rasterization at pixel centres (x+0.5,y+0.5) in edge coordinates."""
    pts = np.asarray(coords, dtype=float).reshape(-1, 2) * [w, h]
    x0, y0 = np.floor(np.min(pts, axis=0)).astype(int)
    x1, y1 = np.ceil(np.max(pts, axis=0)).astype(int)
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(w, x1), min(h, y1)
    mask = np.zeros((h, w), dtype=np.uint8)
    if x0 >= x1 or y0 >= y1:
        return mask
    xs = np.arange(x0, x1) + .5
    ys = (np.arange(y0, y1) + .5)[:, None]
    cropped = mask[y0:y1, x0:x1]
    for (ax, ay), (bx, by) in zip(pts, np.roll(pts, -1, axis=0)):
        if ay != by:
            cropped ^= ((ys > ay) != (ys > by)) & (xs < (bx - ax) * (ys - ay) / (by - ay) + ax)
    return mask


def rates(row):
    def divide(n, d):
        return row[n] / row[d] if row[d] else None
    return {"interior_raw_pass": divide("raw_interior_pass", "interior_pairs"),
            "boundary_raw_pass": divide("raw_boundary_pass", "boundary_pairs"),
            "interior_same_group": divide("group_interior_match", "interior_pairs"),
            "boundary_same_group": divide("group_boundary_match", "boundary_pairs"),
            "foreground_assigned": divide("accepted_foreground", "foreground"),
            "assigned_foreground_in_mixed": divide("foreground_in_mixed", "accepted_foreground")}


def evaluate(archive_path):
    digest = hashlib.sha256(archive_path.read_bytes()).hexdigest()
    if digest != ARCHIVE_SHA256:
        raise ValueError(f"Expected pinned archive SHA-256 {ARCHIVE_SHA256}, got {digest}")
    rows = []
    with tempfile.TemporaryDirectory() as tmp, ZipFile(archive_path) as archive:
        tmp = Path(tmp)
        compiler = [shutil.which("javac")] if shutil.which("javac") else ["java", "-m", "jdk.compiler/com.sun.tools.javac.Main"]
        subprocess.run(compiler + ["-d", str(tmp), str(JAVA/"PixelField.java"),
                       str(JAVA/"ConnectedSquares.java"), str(HERE/"IndependentChairEval.java")], check=True)
        labels = sorted(p for p in archive.namelist() if "/labels/train2017/" in p and p.endswith(".txt")
                        and Path(p).stem.isdigit())
        for label in labels:
            chairs = [(row, fields[1:]) for row, line in enumerate(archive.read(label).decode().splitlines(), 1)
                      if (fields := line.split()) and fields[0] == "56"]
            if not chairs:
                continue
            image_name = label.replace("/labels/", "/images/").replace(".txt", ".jpg")
            with Image.open(io.BytesIO(archive.read(image_name))) as image:
                w, h = image.size
                selected = None
                for row, fields in chairs:
                    mask = polygon_mask(list(map(float, fields)), w, h)
                    area = int(mask.sum())
                    if area >= 1024 and (selected is None or area > selected[0]):
                        selected = area, row, mask
                if selected is None:
                    continue
                area, row, mask = selected
                (tmp/"input.rgb").write_bytes(image.convert("RGB").tobytes())
            mask.tofile(tmp/"target-mask.u8")
            cmd = ["java", "-Xmx128m", "-cp", str(tmp), "au.com.progen3d.fitlab.IndependentChairEval",
                   str(w), str(h), str(tmp/"input.rgb"), str(tmp/"target-mask.u8")]
            result = subprocess.run(cmd, text=True, capture_output=True, check=True).stdout.split()
            counts = dict(zip(COUNTS, map(int, result[:-1])))
            if counts["foreground"] != area:
                raise AssertionError("source mask mismatch")
            scored = dict(image_id=Path(label).stem, annotation_row=row, width=w, height=h, **counts,
                          oracle_single_region_iou=float(result[-1]), **rates(counts))
            # All-foreground single-region IoU. Singleton-pixel fragments have IoU 1/area at best.
            scored["whole_image_iou"] = area / (w * h)
            scored["singleton_region_iou"] = 1 / area
            rows.append(scored)
            if len(rows) == 20:
                break
    if not rows:
        raise ValueError("No qualifying chair instances")
    metrics = (*rates(rows[0]), "oracle_single_region_iou", "whole_image_iou", "singleton_region_iou")
    macro = {}
    for m in metrics:
        values = [r[m] for r in rows if r[m] is not None]
        macro[m] = math.fsum(values)/len(values) if values else None
    return {"dataset":"Ultralytics COCO128-seg / train2017 subset", "download":SOURCE_URL,"archive_sha256":digest,
            "selection":"Image ID ascending. First 20 qualifying distinct images or all if fewer. Largest raster-area chair per image (YOLO class 56, area >=1024px), ties use earliest 1-based annotation row. Labels read by Java only after grouping.",
            "raster":"Normalised polygons in source image-edge coordinates. Odd-even fill at source pixel centres. The annotated instance is foreground. Other instances and background are negatives.",
            "settings":{"threshold_rgb8":12, "tile_px":3,"min_density":.1,"shared_contacts":2},
            "matching":"A group match means both pixels share the same nonzero component, including indirect paths. Oracle IoU is the best possible single returned component using labels after fitting.",
            "aggregation":"Each selected image gets equal weight. Null rates (zero denominator) omitted per metric.",
            "references":{"all_pairs_linked":{"interior_pass":1,"boundary_pass":1},
                          "no_pairs_linked":{"interior_pass":0,"boundary_pass":0}},
            "images":len(rows),"macro":macro,"per_image":rows}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    report = json.dumps(evaluate(args.archive), indent=2, allow_nan=False) + "\n"
    if args.out:
        args.out.write_text(report)
    else:
        print(report, end="")
