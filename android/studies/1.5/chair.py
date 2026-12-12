from pathlib import Path
import zipfile, json,sys,os,base64
from playwright.sync_api import sync_playwright
sys.path.insert(0,'android/tests')
from activation_fixture import activated_workspace
ev=Path(sys.argv[2])
ev.mkdir(parents=True,exist_ok=True)
raw=zipfile.ZipFile(sys.argv[1])
ids=[2,4,5,7] if sys.argv[3] in ['extra','control'] else [1,3,6,8]
def photo(i):
    k=sorted(raw.namelist())[i-1]
    return dict(name='chair-%02d.jpg'%i,mimeType='image/jpeg',buffer=raw.read(k))
with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
  for name,files in [(sys.argv[3],[photo(i) for i in ids])]:
    p=b.new_page(viewport={'width':390,'height':844},has_touch=True)
    p.set_default_timeout(120000)
    html=activated_workspace(p,Path(sys.argv[4] if len(sys.argv)>4 else 'android/app/src/main/assets/workspace.html'))
    p.route('http://localhost/workspace',lambda r:r.fulfill(content_type='text/html',body=html))
    p.goto('http://localhost/workspace')
    p.select_option('#startType','chair')
    with p.expect_file_chooser() as fc:p.click('#quickPhotos')
    fc.value.set_files(files)
    try:
      p.wait_for_function("FitLabProjectAI.current()?.candidate || FitLabProjectAI.current()?.fitIssue")
    except Exception:
      print(p.inner_text('#productionState')[:300])
      p.screenshot(path=ev/(name+'-issue.png'))
      raise
    r=p.evaluate("""async()=>{let p=FitLabProjectAI.current(),c=p.candidate;
      return {issue:p.fitIssue,precision:c?.precision,edgeWarning:c?.edgeWarning,params:c?.params,scale:c?.scale,cameras:c?.views.map(v=>c.poses[v.id]),attempts:c?.attempts,bestIndex:c?.bestIndex,loss:c?.loss,fov:c?.fov,scores:c?.scores.map(s=>({name:c.views.find(v=>v.id===s.id).name,role:s.role,iou:s.iou})),masks:await Promise.all(p.views.map(async v=>{let im=new Image();im.src=v.url;await im.decode();const m=await FitForeground.select(im,v,false);if(!m)return null;let cv=document.createElement('canvas');cv.width=m.w;cv.height=m.h;let g=cv.getContext('2d');g.drawImage(im,0,0,m.w,m.h);g.fillStyle='rgba(0,180,230,.5)';for(let i=0;i<m.mask.length;i++)if(m.mask[i])g.fillRect(i%m.w,Math.floor(i/m.w),1,1);return {overlay:cv.toDataURL(),area:m.coverage,tracks:m.tracks,mask:Array.from(m.mask),w:m.w,h:m.h};}))}}""")
    for i,m in zip(ids,r['masks']):
      if m:(ev/(name+'-'+str(i)+'.png')).write_bytes(base64.b64decode(m.pop('overlay').split(',')[1]))
    (ev/(name+'.json')).write_text(json.dumps(r))
    r.pop('masks')
    print(name,r.get('precision'),r.get('edgeWarning'),r['loss'],flush=True)
    p.screenshot(path=ev/(name+'.png'));p.close()
  b.close()
