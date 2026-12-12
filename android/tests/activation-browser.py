"""Exercise the real offline gate. Only in-memory responses use an ephemeral test issuer."""
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from activation_fixture import fixture,test_copy

root=Path(__file__).resolve().parents[2]
lab=root/'android/app/src/main/assets/workspace.html'
field=root/'Pixel-Field-for-Microsoft-Edge.html'
keys=fixture()

def enter(page, key):
    page.fill('#flKey',key)
    page.click('#flSubmit')

def serve(page,url,html):
    page.route(url,lambda r:r.fulfill(content_type='text/html',body=html))
    page.goto(url)

with sync_playwright() as pw, TemporaryDirectory() as tmp:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),
        args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    errors=[]
    for source in [lab,field]:
        page=browser.new_page(viewport={'width':355,'height':730})
        page.on('pageerror',lambda err:errors.append(str(err)[:160]))
        page.set_default_timeout(30000)
        url='http://localhost/document'
        # Verify the real pin rejects a well-formed key from another issuer.
        serve(page,url,source.read_bytes())
        enter(page,keys['valid'])
        page.get_by_text('Invalid key.',exact=False).wait_for()
        page.keyboard.press('Escape')
        assert page.is_visible('#flKey')
        assert not page.locator('#projectApp,#file-input').count()
        assert page.evaluate('!window.FitLabAssets && !window.FitLabStore')
        testurl='http://localhost/fixture'
        serve(page,testurl,test_copy(source,keys))
        enter(page,keys['expired'])
        page.get_by_text('has expired',exact=False).wait_for()
        enter(page,keys['future'].split('.')[0]+'.'+keys['future'].split('.')[1]+'.0.'+keys['future'].split('.')[3])
        page.get_by_text('Invalid key.',exact=False).wait_for()
        enter(page,'\n'+keys['future']+'\n')
        page.wait_for_selector('#manageActivation')
        page.reload()
        page.click('#manageActivation')
        assert 'Expires' in page.inner_text('#flInfo')
        page.click('#flCancel')
        page.evaluate('''() => {const orig=Date.now; Date.now=()=>orig()+7200000;
                         document.dispatchEvent(new Event('visibilitychange'))}''')
        page.get_by_text('Activation expired.',exact=False).wait_for()
        enter(page,keys['valid'])
        page.click('#manageActivation')
        assert 'No expiry' in page.inner_text('#flInfo')
        page.evaluate("localStorage.setItem('unrelated','preserved')")
        page.click('#flRemove')
        page.click('#flRemove')
        page.reload()
        page.wait_for_selector('#flKey')
        assert page.evaluate("localStorage.getItem('unrelated')==='preserved'")
        assert not page.locator('#manageActivation').count()
        page.close()
    # A fresh issuer tests the owner tool without a real signing key in CI.
    init=subprocess.check_output(['node',root/'licensing/issue.mjs','init',tmp],text=True).strip()
    keys['pub']=init
    page=browser.new_page()
    page.on('pageerror',lambda err:errors.append(str(err)[:160]))
    html=(root/'licensing/issuer.tpl').read_text().replace('__PUBLIC_SPKI__',init)
    serve(page,'http://localhost/issuer',html)
    page.set_input_files('#pem',{'name':'signing-key.pem','mimeType':'text/plain','buffer':(Path(tmp)/'signing-key.pem').read_bytes()})
    page.click('#generate')
    page.wait_for_selector('#token')
    with page.expect_download() as d: page.click('#download')
    token=d.value.path().read_text().strip()
    assert token==page.input_value('#token') and '.0.' in token
    serve(page,'http://localhost/unlock',test_copy(lab,keys))
    enter(page,token)
    page.click('#fieldHome')
    page.frame_locator('#fieldContent iframe').locator('#sample-count').get_by_text('64 / 64').wait_for(state='attached')
    assert not errors,errors
    browser.close()
    print('Activation passed issuer, signature, expiry, replacement, removal, persistence and embedded Pixel Field checks.')
