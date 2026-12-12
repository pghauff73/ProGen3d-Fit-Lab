"""Run from the checkout root with Playwright, Chromium and Pillow."""
from pathlib import Path
import os,sys,base64,math,io
from PIL import Image
from playwright.sync_api import sync_playwright
sys.path.insert(0,'android/tests')
from activation_fixture import activated_workspace

# Known-size analytic silhouettes, with 1 px = 2 mm in these test images.
def fixture(case,angle):
    im=Image.new('RGB',(224,224),'white')
    mask=Image.new('L',im.size)
    a=math.radians(angle)
    for j in range(160):
        # List of parallel rectangular pieces, or one radius-of-revolution profile.
        if case=='taper':
            r=10+int(.25*j)
            rects=[(0,r,r)]
        if case=='hourglass':
            r=10+int(.38*abs(j-80))
            rects=[(0,r,r)]
        if case=='handle':rects=[(-15,38,25)]+([(34,23,8)] if 25<=j<39 or 103<=j<119 else [(50,7,8)] if 39<=j<103 else [])
        if case=='offset':rects=[(-18,27,12)] if j<56 else [(12,33,19)] if j<137 else [(0,54,27)]
        if case=='shelves':rects=[(0,52,18)] if j in [0,2,46,90,133,159] else [(-46,6,18),(46,6,18)]
        if case=='carton':rects=[(0,54,32)]
        if case=='glossy-can':rects=[(0,43,43)]
        if case=='bottle':
            radius=15 if j<30 else min(42,15+(j-30)*1.25)
            rects=[(0,radius,radius)]
        if case=='thin-lamp':
            radius=34+j*.36 if j<45 else 4 if j<151 else 36
            rects=[(0,radius,radius)]
        if case=='timber-frame':rects=[(0,53,24)] if j<19 else [(-46,7,24),(46,7,24)]
        for x in range(224):
            dx=x-111.5
            if not any(abs(dx-c*math.cos(a))<(w if w==d else w*math.cos(a)+d*math.sin(a)) for c,w,d in rects):continue
            mask.putpixel((x,32+j),255)
            v=0
            if case in ('glossy-can','bottle'):v=int(145*math.exp(-((dx+12)/6)**2)+18*math.cos(dx/12))
            if case=='timber-frame':v=int(30*math.sin(.12*j+.74*x))
            im.putpixel((x,32+j),(88+v,74+v,62+v))
    def url(p):
        buf=io.BytesIO()
        p.save(buf,'PNG')
        return 'data:image/png;base64,'+base64.b64encode(buf.getvalue()).decode()
    return [url(im),url(mask),angle]

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),
                        args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    p=b.new_page()
    html=activated_workspace(p,Path('android/app/src/main/assets/workspace.html'))
    p.route('http://localhost/workspace',lambda r:r.fulfill(content_type='text/html',body=html))
    p.goto('http://localhost/workspace')
    p.wait_for_selector('#quickCamera')
    print('pass,views,fixture,parts,method,mask_iou_min,mean_fit_iou,novel_30_60_iou,width_mm,depth_mm,delta_width_mm,delta_depth_mm')
    for case in ['carton','glossy-can','bottle','thin-lamp','timber-frame','taper','hourglass','shelves','handle','offset']:
      for n in (2,3):
       for variant in ('original','adaptive'):
        data=[fixture(case,a) for a in [0,90,45][:n]+[30,60]]
        row=p.evaluate("""async ([data,n,variant])=>{
          const F=FitLabObject,views=[],truth=[],masks=[];
          for(const [url,ref,angle] of data){
            const im=new Image();im.src=ref;await im.decode();
            const {rgb,w,h}=FitSelection.pixels(im);
            const mask=Uint8Array.from({length:w*h},(_,i)=>rgb[4*i]>127);
            truth.push(F.measure({mask,w,h},angle,String(angle)));
            if(views.length===n)continue;
            im.src=url;await im.decode();
            const m=await FitForeground.select(im,{id:angle,url});
            masks.push(FitLabChair.score(m.mask,mask).iou);
            views.push(F.measure(m,angle,String(angle)));
          }
          const best=variant==='adaptive'?F.choose(F.candidates('auto',views).map(([method,n])=>F.fit(views,method,n))):F.candidates('auto').map(([method,n])=>F.fit(views,method,n)).sort((a,b)=>b.merit-a.merit)[0];
          const pieces=F.parse(F.grammar(best.pieces));
          const m=FitDimensions.size({pieces,heightMM:320},false);
          const actual=truth.slice(0,2).map(t=>(t.right-t.left+1)*2);
          const check=FitDimensions.compare(m,['height'],{width:actual[0],depth:actual[1]},5);
          return [pieces.length,best.method,Math.min(...masks),best.mean,(F.project(pieces,truth[n]).iou+F.project(pieces,truth[n+1]).iou)/2,
            m.width,m.depth,...check.rows.filter(r=>r.role==='check').map(r=>r.error)];
        }""",[data,n,variant])
        print(','.join([variant,str(n),case]+[str(round(x,6)) if type(x)==float else str(x) for x in row]),flush=True)
    b.close()
