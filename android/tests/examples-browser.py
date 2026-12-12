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
    page.click('#clockHome')
    f=page.frame_locator('#exampleContent iframe')
    f.locator('#set').click()
    f.locator('#start').fill('13:23:45')
    f.locator('#form [type=submit]').click()
    f.locator('#sweep').click()
    f.locator('#tick').click()
    f.locator('#sound').click()
    f.locator('#sound[aria-pressed="true"]').wait_for()
    f.locator('#sound').click()
    with page.expect_download() as event:
        f.locator('#download').click()
    clock=event.value.path().read_text()
    assert 'ClockAt(13 23 ' in clock
    if os.environ.get('CLOCK_OUTPUT'):
        event.value.save_as(os.environ['CLOCK_OUTPUT'])
    page.click('#exampleClose')
    page.click('#tableHome')
    f.locator('#film button').first.wait_for()
    assert f.locator('#film button').count()==18
    before=f.locator('#time').inner_text()
    f.locator('#next').click()
    assert f.locator('#time').inner_text()!=before
    f.locator('#outline').check()
    f.locator('#marks').check()
    with page.expect_download() as event:
        f.locator('#save').click()
    assert 'Table(1' in event.value.path().read_text()
    page.evaluate("window.FitLabAndroid={saveText:(name,body)=>{window.lastFile={name,body};return true}}")
    f.locator('#csv').click()
    assert page.evaluate("lastFile.name.endsWith('.csv') && lastFile.body.length>300")
    page.click('#exampleClose')
    page.wait_for_selector('#exampleContent iframe',state='detached')
    assert not errors,errors
    print('Clock time, motion, audio toggle, 18 table views, P3D and Android save hook passed.')
    browser.close()
