"""Verify the user-visible boundary between fitting, checking, and approving."""
from pathlib import Path
import os,io,json
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
from activation_fixture import activated_workspace

def target(w,ident):
    im=Image.new('RGB',(224,224),'white')
    ImageDraw.Draw(im).rectangle([112-w//2,32,111+w//2,191],fill=(76+ident,62,40))
    f=io.BytesIO();im.save(f,'PNG')
    return dict(name='target'+str(ident)+'.png',mimeType='image/png',buffer=f.getvalue())

def import_images(button,images):
    n=p.evaluate('FitLabProjectAI.current()?.views.length||0')
    with p.expect_file_chooser() as fc:p.click('#'+button)
    assert fc.value.is_multiple()==(button!='addCheck')
    fc.value.set_files(images)
    p.wait_for_function('n=>FitLabProjectAI.current()?.views.length===n',arg=n+len(images))
    return done()
def done():
    p.wait_for_function("""()=>{let a=FitLabProjectAI.current();return a?.solid?.revision===a?.inputRevision&&a?.solid&&!ObjectFlow.busy()}""")
    p.wait_for_selector('#objectResult')
    return p.evaluate("FitLabProjectAI.current().solid")
def shot(name,selector):
    if 'PRODUCTION_OUTPUT' in os.environ:
        p.eval_on_selector(selector,'n=>n.scrollIntoView({block:"center"})')
        p.screenshot(path=Path(os.environ['PRODUCTION_OUTPUT'])/(name+'.png'))
def download(name):
    with p.expect_download() as d:p.click('#'+name)
    return d.value.path().read_text()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),
                         args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    p=b.new_page(viewport={'width':390,'height':844},has_touch=True)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(25000)
    html=activated_workspace(p,Path(__file__).resolve().parents[1]/'app/src/main/assets/workspace.html')
    p.route('http://localhost/workspace',lambda r:r.fulfill(content_type='text/html',body=html))
    p.goto('http://localhost/workspace')
    a=import_images('quickPhotos',[target(96,1),target(32,2)])
    assert not a['evidence']['eligible'] and a['evidence']['held'] is None
    assert abs(a['suggestion']['angle'])==45
    c=import_images('addCheck',[target(90,3)])
    assert a['pieces']==c['pieces'] and c['evidence']['eligible'] and c['evidence']['held']>.96,c['evidence']
    shot('review','#evidenceCard')
    p.get_by_role('button',name='Approve fit',exact=True).click()
    p.wait_for_function("FitLabProjectAI.current().solid.approved")
    report=json.loads(download('objectReport'))
    assert report['approved'] and report['evidence']['checkCount']==1
    p.eval_on_selector('#referenceOptions','e=>e.open=true')
    p.fill('#sizeMM','500')
    p.press('#sizeMM','Tab')
    updated=done()
    assert not updated.get('approved') and updated['heightMM']==500
    vertices=[list(map(float,l.split()[1:])) for l in download('objectOBJ').splitlines() if l.startswith('v ')]
    assert max(v[1] for v in vertices)==.5
    assert 'metres' in download('objectP3D')
    p.click('#solidMeasures summary')
    for width,state in [(410,'review'),(300,'pass')]:
        field=p.locator('#solidMeasures [data-measure="width"]')
        field.fill(str(width))
        field.press('Tab')
        d=json.loads(download('objectReport'))['dimensions']
        assert d['status']==state and d['count']==1,d
        if state=='pass':shot('lengths','#solidMeasures')
    p.click('#solidMeasures summary')
    p.click('#solidEdit')
    p.wait_for_function('document.querySelector("#draftScore").textContent.includes("Edited projection")')
    p.fill('#solidText','invalid')
    p.wait_for_function('document.querySelector("#draftScore").textContent.includes("unverified")')
    p.click('#solidClose')
    p.locator('#projectGallery article').first.get_by_text('Check subject',exact=True).click()
    p.wait_for_selector('#outlineCanvas')
    p.click('#outlineCanvas')
    p.locator('#selectionModes button').nth(1).click()
    p.locator('#outlineCanvas').click(position={'x':10,'y':10})
    shot('selection','#outlineCanvas')
    p.click('#outlineUse')
    done()
    assert p.evaluate('FitLabProjectAI.current().views[0].seeds.map(p=>p.inside)')==[True,False]
    duplicate=import_images('addCheck',[target(96,1)])
    assert duplicate['evidence']['checkCount']==1 and any('Duplicate' in w for w in duplicate['warnings']), duplicate['warnings']
    # A second, incompatible check must be reported, never absorbed into the geometry.
    bad=import_images('addCheck',[target(18,4)])
    assert bad['pieces']==duplicate['pieces'] and not bad['evidence']['eligible']
    assert bad['evidence']['weakest']<.4
    # Mark the same floor square from two different viewpoints.
    p.goto('http://localhost/workspace')
    p.uncheck('#startAuto')
    with p.expect_file_chooser() as fc:p.click('#quickPhotos')
    fc.value.set_files([target(96,1),target(32,2)])
    p.wait_for_function('FitLabProjectAI.current()?.views.length===2')
    p.eval_on_selector('#referenceOptions','e=>e.open=true')
    p.check('#useSquare')
    p.fill('#sideRatio','1.2');p.press('#sideRatio','Tab')
    p.wait_for_timeout(200)
    p.click('#objectRun')
    p.wait_for_selector('#fixActions button')
    assert 'four square corners' in p.inner_text('#objectState')
    for i,angle in enumerate([0,90]):
        import math
        # Independent pinhole projection of each corner, at 30 degrees elevation.
        yaw=math.radians(angle)
        points=[]
        for x,z in [(-.6,.6),(.6,.6),(.6,-.6),(-.6,-.6)]:
            dx=x*math.cos(yaw)-z*math.sin(yaw)
            along=x*math.sin(yaw)+z*math.cos(yaw)
            k=.5/math.tan(math.radians(27.5))/(2.2-math.cos(math.pi/6)*along)
            points.append([.5+k*dx,.5+k*(.44+.5*along)])
        p.locator('#projectGallery article').nth(i).get_by_text('Mark square',exact=True).click()
        p.wait_for_selector('#outlineCanvas')
        for xy in points:
            assert all(0<a<1 for a in xy)
            p.eval_on_selector('#outlineCanvas','(c,[x,y])=>{let a=c.getBoundingClientRect();c.onclick({clientX:a.left+a.width*x,clientY:a.top+a.height*y})}',xy)
        if i==0:shot('corners','#outlineCanvas')
        p.click('#outlineUse')
        p.wait_for_timeout(150)
    p.click('#objectRun')
    p.wait_for_function("!ObjectFlow.busy()")
    assert p.is_visible('#objectResult'),p.inner_text('#objectState')
    # The drawn rectangles exercise the interface. Physically consistent projection
    # and mask agreement are tested separately on a perspective box in the unit suite.
    square=p.evaluate("FitLabProjectAI.current().solid")
    assert square['method']=='square' and abs(square['calibration']['fov']-55)<.01
    assert not errors,errors
    print('Independent checks, approval, rescale, draft audit, selection and duplicate rejection passed.')
    b.close()
