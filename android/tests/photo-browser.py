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
    # The single red pixel is lost at preview resolution. Check it before and
    # after an IndexedDB round trip to distinguish tile reads from preview reads.
    page.click('#projectNew')
    page.evaluate("""async()=>{
      const c=document.createElement('canvas');c.width=4000;c.height=3000;
      const g=c.getContext('2d');g.fillStyle='rgb(26,66,95)';g.fillRect(0,0,4000,3000);
      g.fillStyle='rgb(238,45,76)';g.fillRect(3700,2525,1,1);
      const file=await new Promise(resolve=>c.toBlob(resolve,'image/png'));
      const dt=new DataTransfer();dt.items.add(new File([file],'original.png',{type:'image/png'}));
      const input=document.getElementById('projectFiles');
      input.click=()=>{};document.getElementById('projectAdd').click();
      input.files=dt.files;input.dispatchEvent(new Event('change'));
    }""")
    page.wait_for_selector('#projectGallery article')
    page.click('#fieldGallery')
    f=page.frame_locator('#fieldContent iframe')
    f.locator('#sample-count').get_by_text('64 / 64').wait_for(state='attached')
    for axis,n in [('x','3700'),('y','2525')]:
        field=f.locator('#center-'+axis)
        field.fill(n)
        field.press('Enter')
    f.locator('#pixel-color').get_by_text('RGB 238, 45, 76').wait_for(state='attached')
    page.set_viewport_size({'width':844,'height':390})
    assert f.locator('#center-x').input_value()=='3700'
    page.click('#fieldSave')
    page.get_by_text('Saved grid and',exact=False).wait_for()
    page.reload()
    page.locator('#projectCards article').get_by_role('button',name='Open').click()
    page.click('#fieldGallery')
    f.locator('#pixel-color').get_by_text('RGB 238, 45, 76').wait_for(state='attached')
    assert not errors,errors
    print('12 MP import, isolated source RGB pixel, orientation resize and IndexedDB reload passed.')
    browser.close()
