"""Assemble the offline Fit Lab workspace or refresh its packaged copy."""
import argparse
import re
from pathlib import Path

workspace = Path(__file__).resolve().parent
project = workspace.parent
includes = re.compile(r"/\* @include ([a-zA-Z0-9_-]+\.(?:js|css)) \*/")


def assemble():
    template = (workspace / "index.tpl").read_bytes().decode("utf-8")
    return includes.sub(
        lambda marker: (workspace / marker[1]).read_bytes().decode("utf-8"), template
    ).encode("utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sync", action="store_true", help="also refresh the Android asset")
    args = parser.parse_args()
    content = assemble()
    (project / "ProGen3D_Fit_Lab_Animated.html").write_bytes(content)
    if args.sync:
        (project / "app/src/main/assets/workspace.html").write_bytes(content)
