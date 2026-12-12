"""Run with python and Playwright plus Chromium. No server or photo upload required."""
import os
from pathlib import Path
from activation_fixture import activated_workspace
from playwright.sync_api import sync_playwright
from tempfile import TemporaryDirectory
asset=Path(__file__).resolve().parents[1]/'app/src/main/assets/workspace.html'
with sync_playwright() as pw, TemporaryDirectory() as tmp:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),
        args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':390,'height':844},has_touch=True)
    page.set_default_timeout(8500)
    errors=[]
    page.on('pageerror',lambda e: (errors.append(str(e)),print(e,flush=True)))
    response=activated_workspace(page,asset)
    page.route('http://localhost/workspace',lambda route:route.fulfill(content_type='text/html',body=response))
    page.goto('http://localhost/workspace')
    def ready():
        page.wait_for_selector('#curveRun:enabled',timeout=55000)
        summary=page.inner_text('#curveSummary')
        print(summary,page.inner_text('#curveMessage'),flush=True)
        assert page.is_enabled('#curveDownload'),page.inner_text('#curveMessage')
        return summary
    page.click('#curveHome')
    summary=ready()
    assert '15 / 35' in summary and '1.97 → 1.84' in summary
    assert page.locator('#curvePick option').count()==10
    page.select_option('#curvePick','5')
    page.check('#curveHandles')
    page.click('#curveOrbit')
    page.click('#curveCompare')
    page.click('#curveCompare')
    with page.expect_download() as event:
        page.click('#curveDownload')
    expected=asset.parents[5]/'screen-array/examples/automatic-chair/grammar-auto.p3d'
    assert event.value.path().read_text()==expected.read_text()
    page.check('#curveConsensus')
    page.click('#curveRun')
    ready()
    assert 'proposed curves' in page.inner_text('#curveEvidence')
    page.uncheck('#curveConsensus')
    page.click('#curveDialog summary')
    page.locator('#curveLocks input').first.check()
    page.click('#curveRun')
    ready()
    page.click('#curveClose')
    page.click('#curveHome')
    page.evaluate("document.getElementById('curveStop').click()")
    assert 'Stopped' in page.inner_text('#curveMessage')
    page.click('#curveClose')
    page.click('#projectSample')
    page.evaluate("FitLabFieldProject.current().scaleMM=505")
    page.click('#curveProject')
    ready()
    with page.expect_download() as event:
        page.click('#curveDownload')
    if 'SweepDisk(curve(bezier' not in event.value.path().read_text():
        assert 'Original retained' in page.inner_text('#curveEvidence')
        page.uncheck('#curveConsensus')
        page.click('#curveRun')
        ready()
        with page.expect_download() as event:page.click('#curveDownload')
    assert 'SweepDisk(curve(bezier' in event.value.path().read_text()
    assert '(bezier) ->' in event.value.path().read_text()
    assert page.evaluate('text => Object.keys(FitLabGrammar.parse(text).paths).length',event.value.path().read_text())>0
    if os.environ.get('CURVE_OUTPUT'):
        event.value.save_as(os.environ['CURVE_OUTPUT'])
    page.click('#curveKeep')
    page.get_by_text('Saved as a separate',exact=False).wait_for()
    assert page.evaluate('''()=>{
        const r=FitLabFieldProject.current().curveAccepted.result;
        return r.units==='metres' && Math.abs(r.scale*r.params.width-.505)<1e-9;
    }''')
    page.click('#curveClose')
    page.click('#curveProject')
    page.get_by_text('Saved fit.',exact=False).wait_for()
    page.click('#curveRun')
    ready()
    page.click('#curveKeep')
    page.get_by_text('Saved as a separate',exact=False).wait_for()
    page.click('#curveUndo')
    page.get_by_text('Restored the previous',exact=False).wait_for()
    page.click('#curveClose')
    assert not errors,errors
    browser.close()
