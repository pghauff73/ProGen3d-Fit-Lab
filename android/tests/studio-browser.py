"""Exercise the embedded Three.js renderer, its controls and local exports."""
import json
import os
import struct
import zlib
from pathlib import Path
from activation_fixture import activated_workspace

from PIL import Image
from playwright.sync_api import sync_playwright

asset = Path(__file__).resolve().parents[1]/'app/src/main/assets/workspace.html'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),
        args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width':1152,'height':780},has_touch=True)
    page.set_default_timeout(50000)
    errors = []
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda m: errors.append(m.text[:1200]) if m.type=='error' or 'GL_INVALID' in m.text else None)
    response=activated_workspace(page,asset)
    page.route('http://localhost/workspace',lambda route:route.fulfill(content_type='text/html',body=response))
    page.goto('http://localhost/workspace')

    def ready():
        page.wait_for_selector('#stPNG:enabled')
        assert not errors, errors
        assert 'RGBA16F' in page.inner_text('#stGPU')
        assert page.locator('#stCanvas').evaluate('e=>e.width>100 && e.height>100')

    def png(name):
        with page.expect_download() as event:
            page.click('#stPNG')
        with Image.open(event.value.path()) as img:
            assert img.width>100 and img.height>100
            lo,hi=img.convert('L').getextrema()
            assert hi-lo>30,(name,lo,hi)
            if os.environ.get('STUDIO_OUTPUT'):
                event.value.save_as(Path(os.environ['STUDIO_OUTPUT'])/(name+'.png'))
            return img.resize((48,48)).tobytes()

    page.click('#studioHome')
    ready()
    a=png('studio')
    if os.environ.get('STUDIO_OUTPUT'):
        page.screenshot(path=Path(os.environ['STUDIO_OUTPUT'])/'viewer.png')
    page.fill('#stNumberkey','10')
    page.press('#stNumberkey','Tab')
    with page.expect_download() as event:
        page.click('#stEXR')
    exr=event.value.path().read_bytes()
    assert exr[:4]==bytes([118,47,49,1]) and len(exr)>20000
    # Validate every scanline independently, including the last partial block.
    w,h=page.locator('#stCanvas').evaluate('c=>[c.width,c.height]')
    offset=8
    for _ in range(64):
        if not exr[offset]:break
        offset=exr.index(0,exr.index(0,offset)+1)+1
        offset+=4+struct.unpack_from('<I',exr,offset)[0]
    for y,addr in enumerate(struct.unpack_from('<'+str(h)+'Q',exr,offset+1)):
        row,count=struct.unpack_from('<II',exr,addr)
        assert row==y and len(zlib.decompress(exr[addr+8:addr+8+count]))==w*8
    if os.environ.get('STUDIO_OUTPUT'):
        event.value.save_as(Path(os.environ['STUDIO_OUTPUT'])/'studio.exr')
    page.click('#stClear')
    page.select_option('#stenv','dusk')
    page.check('#stsky')
    page.select_option('#stshadow','fine')
    page.click('#stTabfinish')
    page.select_option('#stm_id','hide')
    page.click('#stPartframe')
    page.select_option('#stm_id','brass')
    assert a!=png('leather')
    page.click('#stTablens')
    page.select_option('#stprojection','ortho')
    page.fill('#stNumberaperture','8')
    page.press('#stNumberaperture','Tab')
    page.click('#stTabfilm')
    page.select_option('#sttone','agx')
    page.click('#stSave')
    page.click('#stClear')
    page.click('#stRestore')
    with page.expect_download() as event:
        page.click('#stJSON')
    c=json.loads(event.value.path().read_text())['settings']
    assert (c['tone'],c['aperture'],c['projection'],c['frame']['id'],c['cloth']['id'])==('agx',8,'ortho','brass','hide')
    page.select_option('#stMode','normals')
    b=png('normals')
    page.select_option('#stMode','depth')
    assert b!=png('depth')
    page.select_option('#stMode','beauty')
    page.select_option('#stView','1')
    page.check('#stThirds')
    assert page.is_visible('#stMixBox') and page.is_visible('#stPhoto')
    page.click('#stTablit')
    for data,ok in [(b'test',False),(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 4 +X 8\n'+bytes([112,165,154,130])*32,True)]:
        with page.expect_file_chooser() as picker:
            page.click('#stHDR')
        picker.value.set_files(dict(name='example.hdr',mimeType='image/vnd.radiance',buffer=data))
        page.wait_for_function("document.getElementById('stMessage').innerText.includes('"+('Local HDR' if ok else '2:1')+"')")
    assert page.input_value('#stenv')=='custom'
    png('reference')
    page.click('#stClose')
    page.click('#curveHome')
    page.wait_for_selector('#studioCurves:enabled')
    page.click('#studioCurves')
    ready()
    assert page.is_visible('#stMixBox') and page.input_value('#stView')==page.input_value('#curvePick')
    page.click('#stClose')
    page.click('#curveClose')
    page.set_viewport_size({'width':390,'height':844})
    page.click('#studioHome')
    ready()
    if os.environ.get('STUDIO_OUTPUT'):
        page.screenshot(path=Path(os.environ['STUDIO_OUTPUT'])/'mobile.png')
    assert page.locator('#studioDialog').evaluate('e=>e.scrollWidth<=e.clientWidth')
    page.click('#stClose')
    page.click('#projectSample')
    page.click('#projectReview')
    page.click('[data-view-mode=mesh]')
    page.click('#studioProject')
    ready()
    page.select_option('#stView','0')
    assert page.is_visible('#stMixBox')
    png('project')
    page.click('#stClose')
    assert not errors,errors
    print('Studio passed HDR, PBR finishes, camera, look recall, PNG, phone layout and project views.')
    browser.close()
