from pathlib import Path
import base64
import re
from zipfile import ZIP_DEFLATED, ZipFile

source = Path(__file__).resolve().parent
workspace = source.parent
html = (source / 'index.html').read_text()
css = (source / 'style.css').read_text()

def inline_module(name):
    js = (source / name).read_text()
    js = re.sub(r'^import .*?;\n', '', js, flags=re.MULTILINE)
    return re.sub(r'^export (?=(?:const|function|class)\b)', '', js, flags=re.MULTILINE)

def replace_once(value, old, new):
    assert value.count(old) == 1, old
    return value.replace(old, new)

curvature = inline_module('curvature.js')
ridge = inline_module('ridge.js')
bottom = inline_module('bottom.js')
distance = inline_module('distance.js')
viewer = inline_module('viewer.js')
noise = '\n'.join(inline_module(f) for f in ('chair-profiles.js','material.js','material-ui.js','noise.js')) + '\n' + inline_module('noise-ui.js')
app = inline_module('app.js')
photo = base64.b64encode((source / 'alpine-lake.jpg').read_bytes()).decode()
app = replace_once(app, "'./alpine-lake.jpg'", "'data:image/jpeg;base64," + photo + "'")
chair = base64.b64encode((source / 'winthrop.webp').read_bytes()).decode()
app = replace_once(app, "'./winthrop.webp'", "'data:image/webp;base64," + chair + "'")
script = f'''"use strict";
(() => {{
  const {{ curvatureArc, curvatureSections, curvatureWarp, curvedStrips, curvedOutline }} = (() => {{
{curvature}
    return {{ curvatureArc, curvatureSections, curvatureWarp, curvedStrips, curvedOutline }};
  }})();
  const distance = (() => {{
{distance}
    return {{ makeCurvedRGBExport, makeDistanceCSV, maximumDistance, neighborhoodPatchExtent, sampleNeighborhood }};
  }})();
  const {{makeCurvedRGBExport, makeDistanceCSV, maximumDistance, neighborhoodPatchExtent, sampleNeighborhood}} = distance;
  const {{detectRidge, followRidge}} = (() => {{
{ridge}
    return {{detectRidge, followRidge}};
  }})();
  const {{fitBottom, bottomCSV}} = (() => {{
{bottom}
    return {{fitBottom, bottomCSV}};
  }})();
  const {{ SurfaceViewer, drawAxes }} = (() => {{
{viewer}
    return {{ SurfaceViewer, drawAxes }};
  }})();
  const noisePanel = (() => {{
{noise}
    return noisePanel;
  }})();
{app}
}})();
'''
assert '</script' not in script.lower() and '</style' not in css.lower()
html = replace_once(html, '<link rel="stylesheet" href="./style.css">', '<style>\n' + css + '</style>')
html = replace_once(html, '<script type="module" src="./app.js"></script>', '<script>\n' + script + '</script>')
html = replace_once(html, '<a class="brand" href="./"', '<a class="brand" href="#"')
html = replace_once(html, '<script src="./activation.js"></script>', '<script>\n' + (source/'activation.js').read_text() + '</script>')
if __name__ == '__main__':
    (workspace / 'Pixel-Field-for-Microsoft-Edge.html').write_text(html)
    files = ('index.html','activation.js','material.js','material-ui.js','chair-profiles.js','noise.js','noise-ui.js','style.css','app.js','distance.js','curvature.js','viewer.js','build.py','ridge.test.mjs','ridge.js','bottom.js','alpine-lake.jpg','winthrop.webp')
    with ZipFile(workspace/'pixel-field-source.zip','w',ZIP_DEFLATED) as z:
        for name in files:
            z.write(source/name,'pixel-field/'+name)
    with ZipFile(workspace/'pixel-field-source.zip') as z:
        assert z.testzip() is None
