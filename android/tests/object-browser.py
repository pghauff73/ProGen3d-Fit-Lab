"""Exercise automatic silhouette production, capture, guidance and error recovery."""
import io
import os
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
from activation_fixture import activated_workspace

root=Path(__file__).resolve().parents[1]
def photo(name,width=50):
    img=Image.new('RGB',(260,280),'#f8f9ff')
    if width:
        draw=ImageDraw.Draw(img)
        draw.rectangle((130-width,78,130+width,250),'#61353a')
        draw.rectangle((110,29,150,82),'#61353a')
    buf=io.BytesIO()
    img.save(buf,'PNG')
    return dict(name=name+'.png',mimeType='image/png',buffer=buf.getvalue())

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),
                         args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    p=b.new_page(viewport={'width':390,'height':844},has_touch=True)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(15000)
    p.add_init_script("""window.voices=[];window.FitLabVoice={speak:t=>voices.push(t)}""")
    html=activated_workspace(p,root/'app/src/main/assets/workspace.html')
    p.route('http://localhost/workspace',lambda r:r.fulfill(content_type='text/html',body=html))
    p.goto('http://localhost/workspace')
    def shot(name):
        if 'PRODUCTION_OUTPUT' in os.environ:
            p.screenshot(path=Path(os.environ['PRODUCTION_OUTPUT'])/(name+'.png'))
    def click(id):
        p.click('#'+id)
    def files(button,images,camera=False):
        with p.expect_file_chooser() as fc:click(button)
        assert fc.value.is_multiple()!=camera
        assert (fc.value.element.get_attribute('capture')=='environment')==camera
        fc.value.set_files(images)
    def done():
        p.wait_for_selector('#objectStop',state='hidden')
        p.wait_for_function("!ObjectFlow.busy() && !document.querySelector('#objectResult').hidden || document.querySelector('#objectState').dataset.level==='error'")
        shot('end')
        assert p.is_visible('#objectResult'), (p.inner_text('#objectState'),errors)

    p.wait_for_selector('#quickCamera')
    click('fitAvatar')
    p.check('#coachVoice')
    p.select_option('#noteKind','Idea')
    p.fill('#noteText','Compare the neck from the side.')
    click('noteForm button')
    assert p.evaluate('FitCoach.context()===undefined')
    click('coachClose')
    files('quickCamera',[photo('front')],True)
    p.wait_for_selector('#objectStop')
    done()
    assert p.get_attribute('#objectState','data-level')=='warning'
    assert p.locator('#objectWarnings [data-level=warning]').count()>=1
    assert p.evaluate("voices.some(x=>x.includes('Grammar ready'))")
    shot('single')
    files('objectAdd',[photo('side',29)])
    p.wait_for_selector('#objectStop')
    p.wait_for_function("document.querySelector('#objectSteps [aria-current=step]').textContent==='Fit'")
    shot('progress')
    done()
    p.wait_for_timeout(500)
    shot('solid')
    assert p.evaluate('FitLabProjectAI.current().solid.mean>.92')
    assert p.locator('#projectionStrip img').count()==2
    assert p.evaluate('FitLabProjectAI.current().solid.method')=='hull'
    with p.expect_download() as doc:click('objectP3D')
    raw=doc.value.path().read_text()
    assert 'Start -> ObjectModel' in raw and 'Chair' not in raw
    if os.environ.get('OBJECT_OUTPUT'):Path(os.environ['OBJECT_OUTPUT']).write_text(raw)
    click('solidEdit')
    p.fill('#solidText',raw+' invalid')
    click('solidSave')
    assert p.get_attribute('#solidError','data-level')=='error'
    click('solidRestore')
    click('solidSave')
    p.wait_for_function("!!FitLabProjectAI.current().objectDraft")
    click('solidClose')
    click('solidMotion')
    p.wait_for_selector('#stPNG:enabled')
    shot('object-motion')
    click('stClose')
    click('fitAvatar')
    assert '2 productions' in p.inner_text('#coachScore')
    assert 'Compare the neck' in p.inner_text('#coachAdvice')
    shot('coach')
    p.check('#coachShare')
    assert p.evaluate("FitCoach.context().notes[0].kind==='Idea'")
    click('coachAsk')
    assert 'history' in p.input_value('#aiPrompt')
    click('aiClose')
    files('objectAdd',[photo('blank',0)])
    p.wait_for_selector('#objectState[data-level=error]')
    assert 'blank' in p.inner_text('#objectState')
    assert p.is_visible('#projectGallery article[data-level=error]')
    assert not p.is_visible('#objectResult')
    shot('error')
    p.locator('#projectGallery article[data-level=error] button').last.click()
    p.wait_for_selector('#objectStop')
    done()
    click('objectRun')
    click('objectStop')
    p.wait_for_selector('#objectState[data-level=error]')
    assert 'Cancelled' in p.inner_text('#objectState')
    click('objectRun')
    done()
    p.reload()
    p.locator('#projectCards article button').first.click()
    done()
    click('fitAvatar')
    assert not p.is_checked('#coachShare') and 'neck' in p.inner_text('#coachNotes')
    click('coachClose')
    assert not errors,errors
    print('Passed object fitting, camera input, multiple methods, P3D, 3D, voice, history, stop, warning and recovery.')
    b.close()
