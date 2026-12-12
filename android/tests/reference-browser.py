"""Exercise the embedded Three.js renderer, its controls and local exports."""
import json
import os
from pathlib import Path
from activation_fixture import activated_workspace

from PIL import Image
from playwright.sync_api import sync_playwright

asset = Path(__file__).resolve().parents[1]/'app/src/main/assets/workspace.html'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),
        args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width':1152,'height':780},has_touch=True)
    page.set_default_timeout(50000)
    errors = []
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda m: errors.append(m.text[:1200]) if m.type=='error' or 'GL_INVALID' in m.text else None)
    response=activated_workspace(page,asset)
    page.route('http://localhost/workspace',lambda route:route.fulfill(content_type='text/html',body=response))
    page.goto('http://localhost/workspace')
    page.on('pageerror',lambda e:print('Error',str(e)[:300],flush=True))
    page.click('#studioHome')
    page.wait_for_selector('#stPNG:enabled')
    page.select_option('#stenv','photo')
    print(page.inner_text('#stMeasure'),flush=True)
    page.fill('#stCard0','130')
    page.click('#stCalibrate')
    assert 'unclipped' in page.inner_text('#stCalStatus')
    page.fill('#stCard0','')
    page.get_by_text('Repeated grey card readings',exact=True).click()
    page.fill('#stCardRows','120 122 115\n232 224 241\n120 122 115')
    page.click('#stUseMedian')
    assert [page.input_value('#stCard'+str(i)) for i in range(3)]==['120','122','115']
    for i in range(3):page.fill('#stCard'+str(i),'')
    page.get_by_text('Repeated grey card readings',exact=True).click()
    page.get_by_text('Direction from a chrome sphere',exact=True).click()
    page.fill('#stSphereX','0.5')
    page.fill('#stSphereY','0')
    page.click('#stUseHighlight')
    assert abs(float(page.input_value('#stBearing'))-60)<1e-6
    assert '24.79°' in page.inner_text('#stElevation')
    page.fill('#stLux','500')
    page.click('#stCalibrate')
    assert '500 lx' in page.inner_text('#stCalStatus')
    assert page.input_value('#stNumberkey')=='0'
    page.click('#stUncalibrate')
    assert page.input_value('#stNumberkey')=='2.55'
    page.fill('#stLux','')
    page.click('#stCalibrate')
    print(page.inner_text('#stCalStatus'),flush=True)
    out=os.getenv('REFERENCE_OUTPUT')
    def export(selector,name):
        with page.expect_download() as d:page.click(selector)
        if out:d.value.save_as(Path(out)/name)
        return d.value.path()
    base=Image.open(export('#stPNG','raster.png')).convert('RGB')
    page.click('#stTabtrace')
    page.select_option('#stMode','depth')
    assert page.is_disabled('#stTraceStart')
    page.select_option('#stMode','beauty')
    assert page.is_enabled('#stTraceStart')
    page.select_option('#stTraceSize',os.getenv('TRACE_SIZE','128'))
    page.select_option('#stTraceBounces',os.getenv('TRACE_BOUNCES','2'))
    page.select_option('#stTraceSamples',os.getenv('TRACE_SAMPLES','4'))
    page.click('#stTraceStart')
    page.wait_for_function("document.querySelector('#stTraceStart').disabled===false",timeout=420000)
    print(page.inner_text('#stTraceInfo'),errors,flush=True)
    assert not errors,errors
    assert 'triangles' in page.inner_text('#stTraceInfo')
    result=Image.open(export('#stPNG','trace.png')).convert('RGB')
    assert result.size==base.size and result.tobytes()!=base.tobytes()
    lo,hi=result.convert('L').getextrema()
    assert hi-lo>50,(lo,hi)
    settings=json.loads(export('#stJSON','trace.json').read_text())
    assert settings['trace']['pass']==int(os.getenv('TRACE_SAMPLES','4'))
    assert abs(settings['settings']['calibration']['goal']-3.14159)<.00001
    assert export('#stEXR','trace.exr').read_bytes().startswith(bytes([118,47,49,1]))
    page.locator('#stTraceWipe').evaluate("e=>{e.value=50;e.dispatchEvent(new Event('input'))}")
    split=Image.open(export('#stPNG','wipe.png')).convert('RGB')
    w,h=split.size
    for img,box in [(result,(0,0,w//2-1,h)),(base,(w//2+1,0,w,h))]:
        assert img.crop(box).tobytes()==split.crop(box).tobytes()
    if out:page.screenshot(path=Path(out)/'trace-ui.png')
    page.select_option('#stView','side')
    assert page.is_hidden('#stTraceBadge')
    page.select_option('#stTraceSamples','128')
    page.click('#stTraceStart')
    page.click('#stTraceStop')
    assert page.is_enabled('#stTraceStart')
    page.click('#stClose')
    assert not errors,errors
    browser.close()
