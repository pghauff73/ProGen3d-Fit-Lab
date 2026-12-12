import assert from 'node:assert/strict';
import {fixture} from './activation-fixture.mjs';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {join,dirname} from 'node:path';

const androidDir=join(dirname(fileURLToPath(import.meta.url)),'..');
const asset=join(androidDir,'app/src/main/assets/workspace.html');
const nativeAdapter=join(androidDir,'tests/project-native-adapter.py');
const profile=await mkdtemp('/tmp/fitlab04-browser-');
const keys=fixture();
const original=await readFile(asset,'utf8');
const pin=original.match(/const publicKey = '([A-Za-z0-9+/=]+)'/)[1];
const body=original.replaceAll(pin,keys.pub);
const adapter=`<script>
localStorage.setItem('progen3d.fitlab.activation.v1',${JSON.stringify(keys.valid)});
window.browserErrors=[];
window.addEventListener('error',e=>browserErrors.push(e.message));
window.addEventListener('unhandledrejection',e=>browserErrors.push(String(e.reason)));
window.fitlabExports=[];
window.lastAudits=[];
window.FitLabAndroid={saveText(name,data){fitlabExports.push({name,data});return true;},saveBinary(name,data){fitlabExports.push({name,data,binary:true});return true;}};
window.FitLabNative={auditProject(request){
  fetch('/audit',{method:'POST',body:request}).then(r=>r.json()).then(result=>{
    lastAudits.push(result);window.FitLabProjectAudit(result);
  });return true;
}};
</script>`;
const html=body.replace('</head>',adapter+'</head>');
const server=createServer((req,res)=>{
  if(req.url==='/audit'){
    let input='';
    req.on('data',piece=>input+=piece);
    req.on('end',()=>{
      const child=spawn('python3',[nativeAdapter]);
      let output='',error='';
      child.stdout.on('data',data=>output+=data);
      child.stderr.on('data',data=>error+=data);
      child.on('close', async status=>{
        await writeFile('/tmp/fitlab04-last-native-request.json',input);
        if(status===0){res.writeHead(200,{'Content-Type':'application/json'});res.end(output);}
        else{console.error(error);res.end(JSON.stringify({jobId:JSON.parse(input).jobId,error}));}
      });
      child.stdin.end(input);
    });
    return;
  }
  res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end(html);
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port+'/workspace.html';
const chrome=spawn('chromium',['--headless','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,url],{stdio:'ignore'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,limit=150){
  for(let i=0;i<limit;i++){const value=await fn();if(value)return value;await delay(200);}
  throw Error('Timeout: '+label);
}
try{
  const port=await until(async()=>{try{return (await readFile(profile+'/DevToolsActivePort','utf8')).split('\n')[0];}catch{return null;}},'Chrome');
  const tab=await until(async()=>(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.url===url),'tab');
  const socket=new WebSocket(tab.webSocketDebuggerUrl);
  await once(socket,'open',{signal:AbortSignal.timeout(4000)});
  let id=0;
  function command(method,params={}){
    const number=++id;
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('CDP timeout: '+method)),10000);
      const listener=event=>{
        const payload=JSON.parse(event.data);
        if(payload.id!==number)return;
        clearTimeout(timeout);socket.removeEventListener('message',listener);
        payload.error?reject(Error(JSON.stringify(payload.error))):resolve(payload.result);
      };
      socket.addEventListener('message',listener);socket.send(JSON.stringify({id:number,method,params}));
    });
  }
  async function ev(expression){
    const response=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    assert.ok(!response.exceptionDetails,JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
  const click=id=>ev(`document.getElementById(${JSON.stringify(id)}).click()`);
  const seen=id=>ev(`!document.getElementById(${JSON.stringify(id)}).hidden`);
  const contents=id=>ev(`document.getElementById(${JSON.stringify(id)}).textContent`);
  await command('Emulation.setDeviceMetricsOverride',{width:460,height:980,deviceScaleFactor:1,mobile:false});
  await until(()=>ev("window.FitLabStore && document.querySelector('#projectCards p')?.textContent.includes('Start a new')"),'projects');
  // Exercise the browser picker handler with a file before the known-geometry fixture.
  await click('projectNew');
  await ev(`(() => {
    const c=document.createElement('canvas');c.width=c.height=40;
    c.getContext('2d').fillRect(0,0,40,40);
    const bytes=Uint8Array.from(atob(c.toDataURL().split(',')[1]),x=>x.charCodeAt(0));
    document.getElementById('projectAdd').click();
    const input=document.getElementById('projectFiles'),transfer=new DataTransfer();
    transfer.items.add(new File([bytes],'imported-photo.png',{type:'image/png'}));
    input.files=transfer.files;input.dispatchEvent(new Event('change'));
  })()`);
  await until(()=>ev("document.querySelectorAll('#projectGallery article').length===1"),'browser import');
  await click('projectHome');
  await until(()=>seen('projectListScreen'),'return to projects');
  await click('projectSample');
  await until(()=>ev("document.querySelectorAll('#projectGallery article').length===5"),'sample import');
  await click('projectReview');
  await until(()=>ev("document.getElementById('projectGL').width>4"),'WebGL overlay');
  await click('projectFit');
  await until(()=>seen('projectAccept'),'geometry candidate');
  await click('projectAccept');
  await until(()=>ev("document.getElementById('projectResultTitle').textContent.includes('Accepted revision')"),'accepted fit');
  const project=await ev("(async()=> (await FitLabStore.list()).find(p=>p.accepted))()");
  assert.ok(project.accepted.loss < .14,JSON.stringify(project.accepted.scores));
  assert.ok(project.accepted.scores.filter(v=>v.role==='fit').every(v=>v.iou>.8));
  assert.ok(project.accepted.scores.find(v=>v.role==='holdout').iou>.75);
  assert.equal(await seen('projectGL'),true);
  await click('projectAudit');
  await until(()=>ev("lastAudits.length && document.getElementById('projectWarningCount').textContent.includes('warnings')"),'C++ audit');
  const native=await ev('lastAudits[0]');
  assert.ok(native.report?.views.length>=5,JSON.stringify(native));
  assert.equal(native.report.globalPerspective.verticalFovDegrees,40);
  await click('editGrammar');
  assert.ok(await ev(`(()=>{const text=document.getElementById('grammarText').value;
    const result=FitLabFieldProject.current().accepted;
    return text.includes(FitLabChair.auditLight(result)) && FitLabGrammar.parse(text).mesh.vertices.length===160;
  })()`));
  await click('grammarClose');
  await ev("document.querySelector('[data-evidence=camera]').click()");
  assert.match(await contents('projectEvidenceContent'),/Shared vertical FOV.*Camera|Shared vertical FOV/s);
  await ev("document.querySelector('[data-evidence=light]').click()");
  assert.match(await contents('projectEvidenceContent'),/Selected rig/);
  const screen=await command('Page.captureScreenshot',{format:'png'});
  await writeFile(join(androidDir,'../docs/fit-lab-0.4/images/Fit-Lab-0.4-result.png'),Buffer.from(screen.data,'base64'));
  await click('projectExportOpen');
  await ev("[...document.querySelectorAll('#projectExportItems button')].find(b=>b.textContent==='Native screen-array JSON').click()");
  assert.equal(await ev('fitlabExports.at(-1).data'),native.nativeRawReport);
  await ev("document.querySelector('#projectExportItems button').click()");
  await until(()=>ev("fitlabExports.some(e=>e.name.endsWith('.zip'))"),'bundle export');
  const zip=await ev("fitlabExports.find(e=>e.name.endsWith('.zip')).data");
  await writeFile('/tmp/fitlab04-sample.zip',Buffer.from(zip,'base64'));
  await ev("document.querySelector('[data-close=projectExportDialog]').click()");
  await ev("document.querySelector('[data-page=patch]').click()");
  await click('projectPatchCompare');
  await until(()=>seen('projectPatchEvidence'),'local patch compare');
  assert.match(await contents('projectPatchRows'),/Front right holdout/);
  assert.match(await contents('projectNeighborSummary'),/neighbor connections.*connected regions/);
  await ev("document.getElementById('projectNeighborThreshold').value='0';document.getElementById('projectNeighborThreshold').dispatchEvent(new Event('change'))");
  assert.match(await contents('projectNeighborSummary'),/0 neighbor connections/);
  await ev("document.getElementById('projectNeighborThreshold').value='0.005';document.getElementById('projectNeighborThreshold').dispatchEvent(new Event('change'))");
  await ev("(()=>{const c=document.getElementById('projectNeighborCanvas'),r=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('click',{clientX:r.left+r.width/2,clientY:r.top+r.height/2}));c.scrollIntoView()})()");
  assert.match(await contents('projectNeighborInspect'),/region.*direct links/i);
  const neighborScreen=await command('Page.captureScreenshot',{format:'png'});
  await writeFile(join(androidDir,'../docs/fit-lab-0.4/images/Fit-Lab-0.4-adjacent-pixel-map.png'),Buffer.from(neighborScreen.data,'base64'));
  await click('projectTextureOpen');
  await click('projectExtract');
  await until(()=>seen('projectTextureMap'),'appearance extraction');
  const extracted=await ev("(async()=> (await FitLabStore.list()).find(p=>p.accepted).patch.texture)()");
  assert.ok(extracted.accepted>200,extracted.accepted);
  const roles=await ev("(async()=> {const p=(await FitLabStore.list()).find(p=>p.accepted);return p.views.filter(v=>p.patch.texture.sourceIDs.includes(v.id)).map(v=>v.role)})()");
  assert.deepEqual(roles,['fit','fit']);
  await ev("document.getElementById('projectTextureU').value='0.02';document.getElementById('projectTextureU').dispatchEvent(new Event('change'))");
  await click('projectTextureAccept');
  await until(()=>ev("(async()=> (await FitLabStore.list()).find(p=>p.accepted).accepted?.number===2)()"),'texture revision');
  await ev("document.querySelector('[data-texture=validation]').click()");
  await ev("document.getElementById('projectScoreTexture').checked=true");
  await click('projectValidateTexture');
  await until(()=>ev("(async()=> Boolean((await FitLabStore.list()).find(p=>p.accepted).accepted?.textureValidation))()"),'paired native texture audit',250);
  const pair=await ev("(async()=> (await FitLabStore.list()).find(p=>p.accepted).accepted.textureValidation)()");
  assert.ok(pair.fixed.views[0].rendered_patch);
  assert.ok(pair.texture.views[0].rendered_patch);
  assert.equal(pair.fixed.views[0].rendered_patch.compared_pixels,pair.texture.views[0].rendered_patch.compared_pixels);
  const adjacency=await ev("(async()=> (await FitLabStore.list()).find(p=>p.accepted).accepted.patch.fit.adjacency)()");
  assert.equal(adjacency.threshold,.005);
  assert.equal(adjacency.connectivity,8);
  assert.ok(adjacency.views.some(view=>view.edges>0&&view.regions>1));
  await ev("document.querySelector('[data-close=projectTextureDialog]').click()");
  await click('projectExportOpen');
  await ev("document.querySelector('#projectExportItems button').click()");
  await until(()=>ev("fitlabExports.some(e=>e.name.endsWith('r2.zip'))"),'textured bundle');
  await writeFile('/tmp/fitlab04-textured.zip',Buffer.from(await ev("fitlabExports.find(e=>e.name.endsWith('r2.zip')).data"),'base64'));
  await ev("document.querySelector('[data-close=projectExportDialog]').click()");
  await click('projectHome');
  await until(()=>ev("document.querySelectorAll('#projectCards article').length===2"),'saved projects');
  await command('Page.reload');
  await until(()=>ev("document.querySelectorAll('#projectCards article').length===2"),'force reload');
  await ev("document.querySelector('#projectCards article button').click()");
  await until(()=>ev("document.getElementById('projectResultTitle').textContent.includes('Accepted revision')"),'reopened accepted revision');
  assert.match(await contents('projectWarningCount'),/warnings/);
  assert.deepEqual(await ev('browserErrors'),[]);
  console.log('Passed imported photo, persisted projects, fit, adjacent-pixel map, accepted revision, WebGL 2, desktop native bridge, report, ZIP, reload.');
  socket.close();
}finally{
  if(chrome.exitCode===null){const exited=once(chrome,'exit');chrome.kill();await exited;}
  server.close();await rm(profile,{recursive:true,force:true});
}
