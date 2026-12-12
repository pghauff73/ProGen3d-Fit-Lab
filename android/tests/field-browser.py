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
    page.click('#fieldHome')
    f=page.frame_locator('#fieldContent iframe')
    f.locator('#sample-count').get_by_text('64 / 64').wait_for(state='attached')
    print(f.locator('#noise-status').inner_text(),flush=True)
    assert '361 test pixels' in f.locator('#noise-status').inner_text()
    assert f.locator('#noise-forecast dd').count()==6
    assert f.locator('#noise-panel').evaluate('e=>e.scrollWidth<=e.clientWidth')
    for method in ['plain','adapt']:
        f.locator('#noise-predictor').select_option(method)
        assert '361 test pixels' in f.locator('#noise-status').inner_text()
    f.locator('#noise-channel').select_option('g')
    assert f.locator('#mat-rows tr').count()==3
    f.locator('#noise-metric').select_option('materialSigma')
    f.locator('#noise-map').click()
    assert 'σ' in f.locator('#noise-probe').inner_text()
    with page.expect_download() as event:
        f.locator('#mat-export').click()
    lines=event.value.path().read_text().splitlines()
    assert len(lines)==4 and 'piping,spatial,8,G' in lines[2]
    f.locator('#mat-name').select_option('fabric')
    f.locator('#mat-add').click()
    assert '1 patch ·' in f.locator('#mat-summary').inner_text()
    f.locator('#mat-add').click()
    assert 'overlaps' in f.locator('#mat-status').inner_text()
    f.locator('#mat-undo').click()
    f.locator('#mat-type').select_option('repeat')
    f.locator('#mat-capture').click()
    f.locator('#mat-add').click()
    assert 'identical' in f.locator('#mat-status').inner_text()
    f.locator('#mat-discard').click()
    f.locator('#mat-name').select_option('upholstery')
    assert '10 patches' in f.locator('#mat-summary').inner_text()
    f.locator('#noise-coverage').select_option('.95')
    f.locator('#noise-threshold').fill('7.5')
    f.locator('#noise-threshold').press('Tab')
    f.locator('#noise-metric').select_option('thresholdRisk')
    f.locator('#noise-map').click()
    assert 'Observed' in f.locator('#noise-probe').inner_text()
    assert '95.0%' in f.locator('#noise-forecast').inner_text()
    assert '7.5' in f.locator('#noise-forecast').inner_text()
    with page.expect_download() as event:
        f.locator('#noise-export').click()
    lines=event.value.path().read_text().splitlines()
    assert len(lines)==6242 and ',check,g,' in lines[3121] and ',7.5,' in lines[3121]
    f.locator('#noise-metric').select_option('grid-error')
    for n in [3,5,7,13,17,9]:
        f.locator('[data-size="'+str(n)+'"]').click()
        assert f.locator('#noise-seam-export').is_disabled()==(n==3)
        assert f.locator('#sample-count').text_content()==str((n-1)**2)+' / '+str((n-1)**2)
    f.locator('#direction').select_option('signed_x_median')
    f.locator('#curvature-adjustment').check()
    f.locator('#two-radii').check()
    f.locator('#arc-count').select_option('3')
    f.locator('#export-curved-rgb').wait_for(state='visible')
    with page.expect_download() as event:
        f.locator('#noise-seam-export').click()
    lines=event.value.path().read_text().splitlines()
    assert len(lines)==65 and 'raw_y_z' in lines[0] and all(len(line.split(','))==14 for line in lines)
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
