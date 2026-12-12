"""Activated Fit Lab, simulated OpenAI requests only. No live credentials or charges."""
import base64
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from activation_fixture import activated_workspace

root = Path(__file__).resolve().parents[1]
asset = root / 'app/src/main/assets/workspace.html'
png = (root / 'workspace/blueprint-chair.png').read_bytes()
key = 'sk-' + 'example' * 4
calls = []
errors = []
message = {'output': [{'type': 'message', 'content': [{'type': 'output_text', 'text': 'Test response'}]}]}

def handle(route):
    request = route.request
    headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type'}
    if request.method == 'OPTIONS':
        route.fulfill(status=204, headers=headers)
        return
    assert request.method == 'POST' and request.headers['authorization'] == 'Bearer ' + key
    assert key not in request.post_data and 'P3D1.' not in request.post_data
    body = request.post_data_json
    calls.append(body)
    response = message
    if request.url.endswith('/images/generations'):
        assert set(body) == {'model', 'prompt', 'size', 'n', 'output_format'}
        response = {'data': [{'b64_json': base64.b64encode(png).decode()}]}
    else:
        assert request.url.endswith('/responses') and body['store'] is False
        if 'simulate rejection' in request.post_data:
            route.fulfill(headers=headers,status=401,json={'error': {'message': key}})
            return
        if 'tools' in body and body['input'][-1].get('role') == 'user':
            response = {'output': [{'type': 'function_call', 'name': 'turntable',
                                    'call_id': 'test', 'arguments': '{"seconds":9}'}]}
    route.fulfill(headers=headers, json=response)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),
                                 args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width':390, 'height':844}, has_touch=True)
    page.set_default_timeout(9000)
    page.on('pageerror',lambda e: errors.append(str(e)))
    html = activated_workspace(page,asset)
    page.route('http://localhost/workspace', lambda r:r.fulfill(content_type='text/html', body=html))
    page.route('https://api.openai.com/**', handle)
    page.goto('http://localhost/workspace')
    def shot(name):
        if os.environ.get('PRODUCTION_OUTPUT'):
            page.screenshot(path=Path(os.environ['PRODUCTION_OUTPUT'])/(name+'.png'))
    def click(name):
        page.click('#'+name)
    def send(prompt):
        page.fill('#aiPrompt',prompt)
        click('aiSend')
        page.wait_for_selector('#aiSend:visible')
    def connect():
        click('aiConnect')
        shot('settings')
        page.fill('#aiKey',key)
        click('keySave')
        page.wait_for_selector('#aiSettings',state='hidden')
        assert not page.input_value('#aiKey')

    click('projectSample')
    click('headAI')
    assert not page.is_checked('#aiFull') and not page.is_checked('#aiPhotos')
    connect()
    shot('assistant')
    send('Explain this fit.')
    assert 'Test response' in page.inner_text('#aiMessages'),page.inner_text('#aiStatus')
    assert len(calls)==1 and 'tools' not in calls[0] and 'data:image' not in json.dumps(calls[0])
    assert 'views' in calls[0]['input'][0]['content'][0]['text']
    click('aiFull')
    click('aiPhotos')
    send('Make a nine second turntable.')
    assert len(calls)==3 and len(calls[1]['tools'])==8
    assert len(calls[1]['input'][-1]['content'])==6
    assert calls[2]['input'][-1]['type']=='function_call_output'
    assert page.evaluate('FitLabProjectAI.current().motion.frames.at(-1).time')==9
    assert page.evaluate("""async () => {
      const p=FitLabProjectAI.current(), s=new AbortController().signal;
      for (const [name, args] of [['set_camera',{view:1, yaw:200}], ['accept',{}], ['set_geometry',{secret:2}]]){
        try{await FitLabAITools.execute(p,name,args,s); return false}catch{}
      }
      return true
    }""")
    assert page.evaluate("""async () => {
      const p=FitLabProjectAI.current(), s=new AbortController().signal;
      const run=(name,args={})=>FitLabAITools.execute(p,name,args,s);
      const g=await run('read_design',{section:'grammar'});
      const saved=await run('save_grammar',{source:g});
      await run('set_geometry',{width:.51,fov:41});
      await run('set_camera',{view:1,yaw:3});
      const view=await run('inspect_view',{view:1});
      const result=await run('auto_fit');
      return saved.savedDraft && view.orbit.yaw===3 && p.params.width===.51 &&
        result.fit.attempts.length===5 && !p.accepted
    }""")
    click('aiReset')
    send('simulate rejection')
    assert 'rejected' in page.inner_text('#aiStatus')
    assert key not in page.inner_text('body')
    click('aiImage')
    click('aiExample')
    click('aiSend')
    page.wait_for_selector('#aiPicture:visible')
    shot('image')
    with page.expect_download() as saved:
        click('aiDownload')
    assert saved.value.path().read_bytes()==png
    click('aiAdd')
    page.wait_for_selector('#aiDialog',state='hidden')
    assert page.evaluate("""() => {const v=FitLabProjectAI.current().views.at(-1);
        return v.origin==='ai' && v.role==='holdout'}""")
    assert page.evaluate("""async k=>![JSON.stringify(localStorage),JSON.stringify(sessionStorage),JSON.stringify(await FitLabStore.list()),
        JSON.stringify(FitLabProjectAI.current())].some(s=>s.includes(k))""",key)
    page.add_init_script("""window.FitLabOpenAI={
      configure(k){window.testConfigured=!!k;return true},
      send(id,type,body){const raw=btoa(JSON.stringify(%s));
        setTimeout(()=>{FitLabAIReply(id,200,raw.slice(0,16),false);
          FitLabAIReply(id,200,raw.slice(16),false);FitLabAIReply(id,200,'',true)},20);return true},
      cancel(){}
    }""" % json.dumps(message))
    page.reload()
    click('askHome')
    assert not page.is_visible('#aiFull')
    connect()
    send('Test Android transport')
    assert 'Test response' in page.inner_text('#aiMessages') and page.evaluate('window.testConfigured')
    page.click('#aiDialog [data-settings]')
    click('keyForget')
    assert not page.evaluate('window.testConfigured')
    assert not errors, errors
    browser.close()
    print('Passed session key, opt-in photos and tools, scoped edits, error privacy, PNG, project import and native transport.')
