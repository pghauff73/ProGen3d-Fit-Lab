"""Exercise the actual offline worker, safe fallback and resource stop."""
import base64
from pathlib import Path
import os
from playwright.sync_api import sync_playwright
from activation_fixture import activated_workspace

repo=Path(__file__).resolve().parents[2]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),
                         args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    p=b.new_page(viewport={'width':390,'height':844},has_touch=True)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    html=activated_workspace(p,repo/'android/app/src/main/assets/workspace.html')
    p.route('http://localhost/workspace',lambda r:r.fulfill(content_type='text/html',body=html))
    p.goto('http://localhost/workspace')
    p.wait_for_selector('#quickCamera')
    source=repo/'screen-array/examples/automatic-chair/views/01.webp'
    uri='data:image/webp;base64,'+base64.b64encode(source.read_bytes()).decode()
    test=p.evaluate("""async url=>{
      const im=new Image();im.src=url;await im.decode();
      const v={url,id:'test'};
      const a=await FitForeground.select(im,v,false,'neural');
      FitForeground.close();
      const worker=window.Worker;
      window.Worker=class{constructor(){throw Error('forced error')}};
      const c=await FitForeground.select(im,{...v,originalHash:'fail'},false,'neural');
      window.Worker=worker;
      const m=await FitForeground.select(im,{...v,manualOutline:[[.1,.1],[.6,.1],[.6,.7],[.1,.7]]},true,'neural');
      return [a.method,a.coverage,c?.suspect,c?.reasons,m.manual,m.coverage];
    }""",uri)
    print('Worker / fallback / manual selection',test,flush=True)
    assert test[0]=='U²-Net P' and .04<test[1]<.85 and test[2] and 'forced error' in str(test[3])
    assert test[4] and abs(test[5]-.3)<.01
    p.locator('[data-settings]:visible').first.click()
    p.click('#deviceCheck summary')
    p.wait_for_function('document.querySelector("#checkStats").textContent.includes("unavailable")')
    if os.environ.get('PRODUCTION_OUTPUT'):
        p.locator('#deviceCheck').scroll_into_view_if_needed()
        p.screenshot(path=Path(os.environ['PRODUCTION_OUTPUT'])/'checks.png')
    p.click('#runCheck')
    p.wait_for_function('document.getElementById("checkState").textContent.match(/[1-9][0-9]* frames/)')
    p.evaluate("""window.FitLabDevice={sample:()=>JSON.stringify({api:33,heapBytes:50,maxHeapBytes:500,availableBytes:2500,thermal:3})}""")
    p.wait_for_function('document.querySelector("#checkState").textContent.includes("Paused")')
    assert p.inner_text('#runCheck')=='Start load test'
    assert not errors,errors
    b.close()
