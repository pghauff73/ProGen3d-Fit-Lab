"""Assemble the offline Fit Lab workspace or refresh its packaged copy."""
import argparse
import re
import json
import runpy
from pathlib import Path

workspace = Path(__file__).resolve().parent
project = workspace.parent
includes = re.compile(r"/\* @include ([a-zA-Z0-9_-]+\.(?:js|css)) \*/")


def assets():
    field = runpy.run_path(str(project.parent/'pixel-field/build.py'))['html']
    data = {'field':field.replace('<html lang="en">','<html class="embedded" lang="en">')}
    # User inputs are never added here. Only build-time, trusted local content is included.
    return ('window.FitLabAssets='+json.dumps(data, ensure_ascii=False, separators=(',',':')).replace('<','\\u003c')+';\n').encode()

def assemble():
    template = (workspace / "index.tpl").read_bytes().decode("utf-8")
    return includes.sub(
        lambda marker: (workspace / marker[1]).read_bytes().decode("utf-8"), template
    ).encode("utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sync", action="store_true", help="also refresh the Android asset")
    args = parser.parse_args()
    (workspace/'lab-assets.js').write_bytes(assets())
    content = assemble()
    (project / "ProGen3D_Fit_Lab_Animated.html").write_bytes(content)
    if args.sync:
        (project / "app/src/main/assets/workspace.html").write_bytes(content)
