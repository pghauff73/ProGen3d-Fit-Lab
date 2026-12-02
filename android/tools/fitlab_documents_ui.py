"""Check Fit Lab exports through real DocumentsUI on a fresh emulator."""
import json, os, re, subprocess, time, urllib.request
from pathlib import Path
from xml.etree import ElementTree
from websockets.sync.client import connect
pkg='au.com.progen3d.fitlab'
def adb(*args, binary=False, timeout=65):
    res=subprocess.run(['adb','-s',os.environ['ANDROID_SERIAL'],*args],capture_output=True,timeout=timeout)
    if res.returncode: raise RuntimeError((args,res.stderr[-900:]))
    return res.stdout if binary else res.stdout.decode(errors='replace').strip()
def until(action, what, limit=100):
    end=time.monotonic()+limit
    last=None
    while time.monotonic()<end:
        try:
            value=action()
            if value: return value
        except Exception as err:
            last=repr(err)
            if type(err).__name__.startswith('ConnectionClosed'): raise
        time.sleep(1)
    raise TimeoutError((what,last))
def shell(*args): return adb('shell',*args)
out=Path('evidence/documents')
out.mkdir(parents=True,exist_ok=True)
assert not any(name.startswith('Chair') for name in shell('ls','-1','/sdcard/Download').splitlines()), 'Expected fresh Downloads'
shell('am','force-stop',pkg)
print(shell('am','start','-n',pkg+'/.FitLabActivity'),flush=True)
def devtools():
    pid=shell('pidof',pkg).strip()
    if not pid: return False
    socket='webview_devtools_remote_'+pid
    if socket not in shell('cat','/proc/net/unix'): return False
    adb('forward','tcp:9222','localabstract:'+socket)
    with urllib.request.urlopen('http://127.0.0.1:9222/json/list',timeout=5) as resp:
        return json.load(resp)[0]['webSocketDebuggerUrl']
print('locating installed WebView',flush=True)
cdp=connect(until(devtools,'WebView debugging socket',100),max_size=32*1024*1024,open_timeout=15,ping_interval=None,proxy=None)
print('connected to live Android WebView debugger',flush=True)
seq=0
def evaluate(expr):
    global seq
    seq+=1
    cdp.send(json.dumps(dict(id=seq,method='Runtime.evaluate',params=dict(expression=expr,returnByValue=True))))
    while True:
        reply=json.loads(cdp.recv(timeout=100))
        if reply.get('id')!=seq: continue
        if 'exceptionDetails' in reply['result']: raise RuntimeError(reply['result']['exceptionDetails'])
        return reply['result']['result'].get('value')
def foreground():
    text=shell('dumpsys','activity','activities')
    return ' '.join(line for line in text.splitlines() if 'topResumedActivity' in line or 'mResumedActivity' in line)
def dump(tag):
    adb('shell','uiautomator','dump','/sdcard/picker-ui.xml',timeout=60)
    raw=adb('exec-out','cat','/sdcard/picker-ui.xml',binary=True)
    (out/(tag+'.xml')).write_bytes(raw)
    return ElementTree.fromstring(raw)
def screen(tag): (out/(tag+'.png')).write_bytes(adb('exec-out','screencap','-p',binary=True))
def picker_active(): return 'documentsui' in foreground().lower()
def wait_app(): return pkg in foreground()
def open_picker(panel,button):
    evaluate("FitLabWorkspace.openPanel("+json.dumps(panel)+"); document.getElementById("+json.dumps(button)+").click(); true")
    until(picker_active,'system document picker')
def save(tag):
    root=dump(tag)
    fields=[(n.get('resource-id'),n.get('text'),n.get('bounds')) for n in root.iter('node') if n.get('text') or n.get('resource-id','').endswith('save')]
    print(tag,'visible controls:',fields,flush=True)
    btn=next((n for n in root.iter('node') if n.get('resource-id','').endswith(':id/button1') or n.get('resource-id','').endswith(':id/save') or (n.get('text','').casefold()=='save' and n.get('enabled')=='true')),None)
    if btn is None: raise RuntimeError('Missing native Save button. '+str(fields))
    x1,y1,x2,y2=map(int,re.findall(r'\d+',btn.get('bounds')))
    shell('input','tap',str((x1+x2)//2),str((y1+y2)//2))
    until(wait_app,'picker returned to app',45)
def exported(prefix):
    listed=shell('ls','-1','/sdcard/Download').splitlines()
    return next((s for s in listed if s.startswith(prefix)),None)
def take(prefix, valid):
    name=until(lambda:exported(prefix),'document created in Downloads')
    path='/sdcard/Download/'+name
    def complete():
        data=adb('exec-out','cat',path,binary=True)
        return data if data and valid(data) else None
    payload=until(complete,'complete exported document')
    (out/name).write_bytes(payload)
    return name,payload
def run():
    def calc_complete():
        state=evaluate("({ready:document.readyState,visibility:document.visibilityState,state:window.FitLabWorkspace?.state.status,frames:window.FitLabWorkspace?.state.counts.frames})")
        print('calculation progress',state,flush=True)
        return state.get('state')=='complete'
    until(calc_complete,'six-view fit',300)
    print('completed fit',evaluate("JSON.stringify({status:FitLabWorkspace.state.status,score:FitLabWorkspace.state.score,frames:FitLabWorkspace.state.counts.frames})"),flush=True)
    screen('workspace')
    expected=evaluate('FitLabWorkspace.engine.grammar()').encode()
    open_picker('grammar','exportGrammar')
    shell('input','keyevent','KEYCODE_BACK')
    # A focused filename can cause the first Back to dismiss the keyboard.
    time.sleep(1)
    if picker_active(): shell('input','keyevent','KEYCODE_BACK')
    until(wait_app,'canceled document picker')
    assert not exported('Chair')
    print('cancel returned without a document',flush=True)
    open_picker('grammar','exportGrammar')
    save('p3d-picker')
    name,payload=take('Chair.p3d',lambda data: data==expected)
    print('grammar saved',name,len(payload),'bytes, exact match',payload==expected,flush=True)
    assert expected==payload
    open_picker('grammar','exportFit')
    save('fit-picker')
    fitname,fitdata=take('Chair-fit',json.loads)
    fit=json.loads(fitdata)
    print('fit saved',fitname,len(fitdata),'bytes, fixture',fit['fixture'],'views',len(fit['state']['viewScores']),flush=True)
    assert fit['project']=='Chair.p3d' and len(fit['state']['viewScores'])==6 and fit['state']['counts']['frames']==144
    assert fit['state']['params']=={'legX':-0.28,'taper':0.6} and fit['state']['score']['iou']==1
    open_picker('monitor','exportEvents')
    save('events-picker')
    evname,data=take('Chair-events',json.loads)
    ev=json.loads(data)
    print('events saved',evname,len(data),'bytes, total',ev['totalEvents'],'retained',ev['retained'],flush=True)
    assert ev['retained']==len(ev['events']) and ev['totalEvents']>=ev['retained']>0
    assert name=='Chair.p3d', 'Android changed suggested grammar filename: '+name
    assert fitname=='Chair-fit.json' and evname=='Chair-events.json'
try:
    run()
finally:
    screen('final-state')
    cdp.close()
