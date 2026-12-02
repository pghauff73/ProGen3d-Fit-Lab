"""Decode fixed test inputs and check the native-resolution Java search against its reference."""
import argparse
import hashlib
import json
import math
import re
from pathlib import Path


def decode(ref, input_dir, scratch):
    from PIL import Image
    for view, meta in ref["images"].items():
        image_path = input_dir / meta["file"]
        if not image_path.is_file():
            raise ValueError(f"Missing original {view} photo at {image_path}. Pass its directory to run-chair-leg-photo.sh")
        if hashlib.sha256(image_path.read_bytes()).hexdigest() != meta["sha256"]:
            raise ValueError(f"{view} file SHA-256 does not match the original photograph")
        with Image.open(image_path) as image:
            if list(image.size) != meta["size"]:
                raise ValueError(f"{view} photo has different source dimensions")
            rgb = image.convert("RGB").tobytes()
        if hashlib.sha256(rgb).hexdigest() != meta["decoded_rgb_sha256"]:
            raise ValueError(f"{view} decoded RGB differs from the reference. Check the installed WebP decoder.")
        (scratch / (view + ".rgb")).write_bytes(rgb)


def equal(value, expected, key):
    if value != expected:
        raise AssertionError(f"{key}: expected {expected!r}, got {value!r}")


def close(value, expected, tolerance, key):
    if not math.isclose(value, expected, rel_tol=0., abs_tol=tolerance):
        raise AssertionError(f"{key}: difference {abs(value-expected)} exceeds {tolerance}")


def check_export(scratch, winner_t):
    native = Path(__file__).resolve().parents[3] / "screen-array/leg-matcher/native/Photo_Fitted_Chair_Legs.p3d"
    # Native geometry/directives must match exactly. The standalone Android export
    # records its measured light in a comment instead of asking for a sidecar.
    def rules(text):
        return [line for line in text.splitlines() if line.strip() and not line.startswith("#")]

    winning = (scratch / "selected.p3d").read_text()
    equal(rules(winning), rules(native.read_text()), "native P3D hierarchy, names, classes, surfaces and cap samples")
    equal(f"t={winner_t} is a finite table index" in winning, True, "selected-state header")
    for t, sx, sz, foot, mount in [(0,.08,.04,.025,.035), (224,.24,.32,.04,.055)]:
        grammar = (scratch / f"state-{t}.p3d").read_text()
        sweeps = re.findall(r"TaperedSweep\(samples\(([^)]+)\)", grammar)
        equal(len(sweeps),4,f"state {t} tapered legs")
        for text, (sign_x,sign_z) in zip(sweeps,[(-1,1),(1,1),(-1,-1),(1,-1)]):
            x,y,z,r,X,Y,Z,R=map(float,text.split())
            for actual,expected in [(x,sign_x*.5),(z,sign_z*.709),(X,sign_x*(.5-sx)),
                                    (Y,.55),(Z,sign_z*(.709-sz)),(r,foot),(R,mount)]:
                close(actual,expected,6e-11,f"state {t} cap geometry")
            horizontal = math.hypot(X-x,Z-z)
            close(y-foot*horizontal/math.hypot(horizontal,Y-y),0.,6e-11,f"state {t} rim on floor")
    print("P3D: selected geometry matches native reference; both extremes of the grid export grounded cap centres")


def check(ref, result):
    total = len(ref["scores_by_t_raw_then_penalized"])
    tolerance = ref["provenance"]["sum_absolute_tolerance"]
    equal(result["selected_t"], ref["selected_t"], "winner")
    equal(result["tied_t"], [ref["selected_t"]], "raw minimum ties")
    equal(result["diagnostic_t"], ref["diagnostic_t"], "penalty minimum")
    equal(result["evaluated_count"], total, "evaluated states")
    equal(len(result["states"]), total, "reported states")
    equal(result["eligible_count"], len(ref["eligible"]), "eligible count")
    equal([r["t"] for r in result["states"] if r["eligible"]], ref["eligible"], "eligible states")
    max_error = 0.
    for i, (row, sums) in enumerate(zip(result["states"], ref["scores_by_t_raw_then_penalized"])):
        equal(row["t"], i, "state order")
        for key, expected in zip(("overlap_rgb_sum", "penalized_sum"), sums):
            close(row[key], expected, tolerance, f"t={i} {key}")
            max_error = max(max_error, abs(row[key]-expected))
    winner = result["selected"]
    equal(winner["parameters"], ref["selected_parameters"], "selected grammar")
    close(winner["overlap_rgb_sum"], ref["selected_overlap_rgb_sum"], tolerance, "selected raw sum")
    print(f"winner t={result['selected_t']}, eligible {len(ref['eligible'])}/{total}, diagnostic t={result['diagnostic_t']}")
    print(f"all {total} raw and penalized scores pass; max absolute difference {max_error:.6f} (limit {tolerance})")
    for view, truth in ref["per_view"].items():
        actual = winner["views"][view]
        components = [("all",truth,actual)] + [
            (leg,expected,actual["per_id"][leg]) for leg,expected in truth["per_id"].items()
        ]
        for label, expected, measured in components:
            for k, val in expected.items():
                key=f"{view} / {label} / {k}"
                if k.endswith("_pixels"):
                    equal(measured[k], val, key)
                elif k in ("coverage","iou"):
                    close(measured[k], val, 1e-12, key)
                elif k in ("overlap_rgb_sum","total"):
                    close(measured[k], val, tolerance, key)
        print(f"{view}: matched={actual['matched_pixels']}, missing={actual['missing_pixels']}, "
              f"spill={actual['spill_pixels']}, IoU={actual['iou']:.6f}")


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["decode","check"])
    parser.add_argument("input_dir",type=Path)
    parser.add_argument("scratch",type=Path)
    args=parser.parse_args()
    ref=json.loads(Path(__file__).with_name("real-chair-photo-reference.json").read_text())
    if args.action=="decode":
        decode(ref,args.input_dir,args.scratch)
    else:
        measured=json.loads((args.scratch/"result.json").read_text())
        check(ref,measured)
        check_export(args.scratch,measured["selected_t"])
