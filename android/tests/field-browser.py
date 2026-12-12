"""Run with python and Playwright plus Chromium. No server or photo upload required."""
import os
from pathlib import Path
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
    page.route('http://localhost/workspace',lambda route:route.fulfill(content_type='text/html',body=asset.read_bytes()))
    page.goto('http://localhost/workspace')
    page.click('#fieldHome')
    f=page.frame_locator('#fieldContent iframe')
    f.locator('#sample-count').get_by_text('64 / 64').wait_for(state='attached')
    print('Home sample loaded',flush=True)
    for n in [3,5,7,13,17,9]:
        f.locator('[data-size="'+str(n)+'"]').click()
        assert f.locator('#sample-count').text_content()==str((n-1)**2)+' / '+str((n-1)**2)
    f.locator('#direction').select_option('signed_x_median')
    f.locator('#curvature-adjustment').check()
    f.locator('#two-radii').check()
    f.locator('#arc-count').select_option('3')
    f.locator('#export-curved-rgb').wait_for(state='visible')
    with page.expect_download() as event:
        f.locator('#export').click()
    assert len(event.value.path().read_text().splitlines())==65
    f.locator('[data-size="7"]').click()
    with page.expect_download(timeout=30000) as event:
        f.locator('#export-sweep').click()
    assert len(event.value.path().read_text().splitlines())==103*36+1
    page.click('#fieldClose')
    page.click('#projectSample')
    page.click('#fieldGallery')
    f.locator('#sample-count').get_by_text('64 / 64').wait_for(state='attached')
    f.locator('#direction').select_option('signed_x_mean')
    page.click('#fieldSave')
    page.get_by_text('Saved grid and',exact=False).wait_for()
    page.click('#fieldClose')
    page.click('#fieldGallery')
    f.locator('#sample-count').get_by_text('64 / 64').wait_for(state='attached')
    assert f.locator('#direction').input_value()=='signed_x_mean'
    print('Passed sizes, signed RGB, 3 arcs, 103-step sweep export, project save and recall.')
    assert not errors, errors
    browser.close()
