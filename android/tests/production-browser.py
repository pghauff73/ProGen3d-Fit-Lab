"""Exercise photo intake, fit recovery, the chair editor and real motion controls."""
import io
import json
import os
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
from activation_fixture import activated_workspace

asset=Path(__file__).resolve().parents[1]/'app/src/main/assets/workspace.html'
def photo(index,blank=False):
    image=Image.new('RGB',(240,300),'white')
    if not blank:
        draw=ImageDraw.Draw(image)
        draw.rectangle((63,31,177,154),'brown')
        draw.rectangle((45,150,194,177),'brown')
        for x in (56,168):
            draw.rectangle((x,175,x+12,273),'brown')
    buffer=io.BytesIO()
    image.save(buffer,'PNG')
    return dict(name=f'view{index}.png',mimeType='image/png',buffer=buffer.getvalue())

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),
        args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':390,'height':844},has_touch=True)
    page.set_default_timeout(25000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    response=activated_workspace(page,asset)
    page.route('http://localhost/workspace',lambda route:route.fulfill(content_type='text/html',body=response))
    page.goto('http://localhost/workspace')
    def click(name):
        page.click('#'+name)
    def shot(name):
        if 'PRODUCTION_OUTPUT' in os.environ:
            page.screenshot(path=Path(os.environ['PRODUCTION_OUTPUT'])/(name+'.png'))
    def files(button,images):
        with page.expect_file_chooser() as picker:click(button)
        picker.value.set_files(images)
        page.wait_for_selector('#produceChair:enabled')
    page.wait_for_selector('#quickPhotos')
    shot('home')
    page.select_option('#startType','chair')
    page.uncheck('#startAuto')
    files('quickPhotos',[photo(0),photo(1,True)])
    click('produceChair')
    page.wait_for_function("document.querySelector('#productionState').textContent.includes('Cannot isolate')")
    assert 'view1.png' in page.inner_text('#productionState')
    page.click('[data-page=photos]')
    page.locator('#projectGallery article').last.locator('button').last.click()
    files('projectAdd',[photo(2)])
    click('produceChair')
    page.wait_for_selector('#projectAccept')
    assert page.evaluate('FitLabFieldProject.current().candidate.views.every(v=>v.autoMask)')
    click('projectHome')
    click('projectSample')
    click('produceChair')
    page.wait_for_selector('#projectAccept')
    values=page.evaluate("""() => {const r=FitLabFieldProject.current().candidate;
        return [r.attempts,r.bestIndex,r.scores,r.loss]}""")
    attempts,winner,scores,loss=values
    print('Sample searches',attempts,flush=True)
    assert len(attempts)==5 and loss==attempts[winner]['loss']==min(a['loss'] for a in attempts)
    assert sum(s['role']=='holdout' for s in scores)==2
    shot('fit')
    click('projectAccept')
    page.wait_for_selector('#projectAccept',state='hidden')
    click('projectExportOpen')
    with page.expect_download() as exported:
        page.get_by_role('button',name='P3D grammar',exact=True).click()
    chair=exported.value.path().read_text()
    assert chair.count('class(ChairPart)')==6
    if 'BASE_CHAIR_OUTPUT' in os.environ:Path(os.environ['BASE_CHAIR_OUTPUT']).write_text(chair)
    page.click('[data-close=projectExportDialog]')
    click('editGrammar')
    source=page.input_value('#grammarText')
    page.fill('#grammarText',source+'<script>')
    assert 'Line' in page.inner_text('#grammarStatus')
    page.fill('#grammarText',source.replace('A(-90 0)','A(-87 0)',1))
    click('grammarSave')
    page.wait_for_function("document.querySelector('#grammarStatus').textContent.includes('saved on')")
    shot('editor')
    click('grammarAnimate')
    page.wait_for_selector('#stPNG:enabled')
    shot('motion')
    click('stKey1')
    assert page.input_value('#stNumberturn')=='120'
    page.fill('#stSeconds','1')
    page.press('#stSeconds','Tab')
    click('stCapture')
    click('stPlay')
    page.wait_for_function("Number(document.getElementById('stSeconds').value)>1.01")
    click('stPlay')
    click('stKey1')
    assert page.input_value('#stSeconds')=='1.00'
    click('stDeleteKey')
    page.select_option('#stEase','smooth')
    with page.expect_download() as export:click('stMotionFile')
    clip=json.loads(export.value.path().read_text())
    assert len(clip['frames'])==4 and clip['easing']=='smooth'
    click('stClose')
    click('grammarClose')
    page.reload()
    page.locator('#projectCards article button').first.click()
    click('editGrammar')
    assert 'A(-87 0)' in page.input_value('#grammarText')
    click('grammarClose')
    click('editMotion')
    assert page.input_value('#stEase')=='smooth'
    assert not errors,errors
    print('Passed photo recovery, best search, P3D validation, motion playback and reload.')
    browser.close()
