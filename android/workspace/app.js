(()=>{
'use strict';
const by=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
const icons={viewport:'<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8m-4-3v3"/>',monitor:'<path d="M2 12h5l3-7 4 14 3-7h5"/>',grammar:'<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-4-14-2 18"/>',views:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',details:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',controls:'<path d="M3 6h7m4 0h7M3 12h3m4 0h11M3 18h11m4 0h3"/><circle cx="12" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="18" r="2"/>',step:'<path d="m5 5 11 7-11 7zM19 5v14"/>',play:'<path d="m7 4 13 8-13 8z"/>',pause:'<path d="M8 5v14m8-14v14"/>'};
const svg=key=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[key]+'</svg>';
const labels={viewport:'Viewport',monitor:'Monitor',views:'Views',grammar:'Grammar',details:'Inspect',controls:'Controls'};
const titles={viewport:'Perspective viewport',monitor:'Live calculation monitor',views:'Image set',grammar:'Grammar editor',details:'Calculation inspector',controls:'Playback & workspace'};
const workspace=by('workspace'), summaries=[], viewRows=new Map(), perView=new Map(), maxEvents=7000;
const nativeMode=new URLSearchParams(location.search).get('native')==='1'&&(location.protocol==='http:'||location.protocol==='https:');
let fullTriangles=[], traceFrame=null, lastCamera=1, nativeLast=null, nativeEnded=false, latestRevision=null, lastPacket=null, ribbonSoon=0;const livePackets=new EventTarget();
const retainedTraces=new Map();let traceIndex=0,tracePacket=null,traceCount=0,totalEvents=0,engine=null,panels=null,state=null,
 currentView=1,currentLayer='overlay',queued=false,started=false,ready=false,logFrozen=false,sourceDirty=true,chartDirty=true,
 drawDirty=true,logDirty=true,detailDirty=true,detailItem=null,follow=true,inspectMode='event',detailSample=null,pin=null,
 toastTimer=0,viewVersion=-1,lastParams='',lastUpdated=0,compact=innerWidth<=680,tracePanelDirty=false;
function toast(t){by('brief').textContent=t;by('brief').classList.add('on');clearTimeout(toastTimer);toastTimer=setTimeout(()=>by('brief').classList.remove('on'),1800)}
const pct=v=>Number.isFinite(v)?(v*100).toFixed(1)+'%':'—';
function summaryValue(value){return JSON.stringify(value,(key,v)=>{if(typeof v==='number')return Number.isFinite(v)?Number(v.toFixed(5)):null;if(ArrayBuffer.isView(v))return {samples:v.length};return v},2)}
function flash(node,cls='pulsevalue'){if(!node)return;node.classList.remove(cls);void node.offsetWidth;node.classList.add(cls)}
function layoutOptions(id){
 const w=workspace.clientWidth,h=workspace.clientHeight,small=w<=680,pad=small?5:10,gap=small?5:10;
 const left=small?w-pad*2:Math.min(Math.round(w*.59),w-310),right=w-left-3*pad;
 const hero=small?Math.max(154,Math.round((h-3*pad)*.61)):h-2*pad,split=small?0:Math.round((h-3*pad)*.53);
 if(id==='viewport')return{x:pad,y:pad,w:left,h:hero};
 if(id==='monitor')return small?{x:pad,y:hero+gap+pad,w:left,h:h-hero-3*pad}:{x:left+2*pad,y:pad,w:right,h:split};
 if(id==='views'&&!small)return{x:left+2*pad,y:split+2*pad,w:right,h:Math.max(120,h-split-3*pad)};
 const wid=small?w-2*pad:Math.min(420,w*.52);
 return{x:small?pad:Math.max(pad,(w-wid)*.66),y:small?Math.min(26,h*.05):Math.min(55,h*.08),w:wid,h:Math.min(Math.max(215,h*(small?.56:.78)),h-2*pad)};
}
function openPanel(id){panels.show(id);updateNav();queue();}
function updateNav(){if(!panels)return;Object.keys(labels).forEach(id=>{const n=by('nav-'+id),r=panels.get(id);if(n&&r)n.setAttribute('aria-pressed',String(!r.el.hidden))})}
function addEvent(e,group){
 const n={...e,group,seq:++totalEvents,received:performance.now()};
 if(group==='calc'&&e.type==='camera.project'&&Number.isInteger(e.view))lastCamera=e.view;
 if(e.type==='grammar.revision'||e.type==='grammar.edit')latestRevision=e.data;
 if(e.type==='grammar.reset')latestRevision=null;
 if(ready){window.dispatchEvent(new CustomEvent('fitlab-event',{detail:n}));requestRibbon()}summaries.push(n);if(summaries.length>maxEvents)summaries.splice(0,summaries.length-maxEvents);
 if(group==='calc'){if(follow&&inspectMode==='event'){detailItem=n;detailDirty=true}
 if(e.type==='score.view'&&e.view!=null){perView.set(e.view,e.data);chartDirty=true;if(e.view===currentView)drawDirty=true}
 if(e.type==='grammar.edit'||e.type==='grammar.revision'||e.type==='grammar.reset'||e.type==='fit.complete'){sourceDirty=true;drawDirty=true;chartDirty=true;perView.clear();}
 if(e.type==='fit.start')perView.clear();}
 if(!logFrozen)logDirty=true;queue();return n;
}
function uiEvent(e){addEvent({type:e.type,title:e.type.replace(/^panel\./,'Panel ').replace(/^keyboard\./,'Keyboard ').replace(/[.]/g,' '),detail:e.panel||'',time:performance.now(),data:e},'ui');updateNav()}
function onState(s){state=s;if(s.status!=='running')drawDirty=true;if(inspectMode==='sample'&&pin)detailDirty=true;queue()}
function onTrace(p){
 traceCount++;livePackets.dispatchEvent(new CustomEvent('packet',{detail:p})); if(p.stage==='triangle') {fullTriangles.push(p)} else retainedTraces.set(p.stage,p);
 if(p.stage==='score'){traceFrame={triangles:fullTriangles,shading:retainedTraces.get('shading'),score:p};fullTriangles=[]}
 if(p.stage==='score'){traceIndex++;tracePanelDirty=true;queue()}
}
function queue(){if(!ready||queued)return;queued=true;requestAnimationFrame(flush)}
function flush(t){queued=false;if(!state||!engine)return;
 const s=state,playing=s.status==='running';
 by('status').classList.toggle('running',playing);by('status').lastElementChild.textContent=({running:'Fitting',complete:'Complete',paused:'Paused',idle:'Ready',stopped:'Stopped'})[s.status]||s.status;
 by('status').title=s.phase;by('play-icon').innerHTML=svg(playing?'pause':'play');
 by('play-label').textContent=playing?'Pause':s.status==='paused'?'Resume':s.status==='complete'?'Rerun':'Run fit';
 by('play').setAttribute('aria-label',by('play-label').textContent);
 by('ctrlStart').textContent=by('play-label').textContent;by('phaseText').textContent=s.phase;
 by('phaseText').parentElement.classList.toggle('active',playing);
 by('eventCount').textContent=totalEvents.toLocaleString()+' events';
 by('runprogress').style.width=(s.progress*100).toFixed(2)+'%';
 const canvas=by('viewportCanvas'),stage=by('stage'),ratio=Math.min(window.devicePixelRatio||1,2);
 const w=Math.max(2,Math.ceil(stage.clientWidth*ratio)),h=Math.max(2,Math.ceil(stage.clientHeight*ratio));
 if(!panels.get('viewport').el.hidden&&w>4&&h>4){if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;drawDirty=true}
 if(drawDirty){engine.draw(canvas,currentView,currentLayer);drawDirty=false}}
 if(chartDirty){for(const [i,row] of viewRows){const m=perView.get(i)||s.viewScores[i];row.score.textContent=pct(m?.iou);row.bar.style.width=pct(m?.iou)==='—'?'0%':pct(m.iou);row.button.setAttribute('aria-current',i===currentView?'true':'false')}
 by('meanIou').textContent=pct(s.score?.iou);by('meanRgb').textContent=Number.isFinite(s.score?.rgbError)?s.score.rgbError.toFixed(4):'—';chartDirty=false}
 const fk=JSON.stringify(s.params);if(sourceDirty||lastParams!==fk){lastParams=fk;sourceDirty=false;const active=document.activeElement;
 if(active!==by('paramX'))by('paramX').value=s.params.legX.toFixed(2);if(active!==by('paramT'))by('paramT').value=s.params.taper.toFixed(2);
 by('sourceCode').textContent=typeof engine.grammar==='function'?engine.grammar():JSON.stringify(s.params,null,2);
 by('revText').textContent='Revision '+s.revision;flash(by('revText'));}
 if(logDirty&&!logFrozen){drawLog();logDirty=false}
 if(detailDirty){if(inspectMode==='sample'&&pin&&(!playing||t-lastUpdated>150)){
 lastUpdated=t;const m=engine.peekCanvas?.(canvas,currentView,pin.u,pin.v);if(m)detailSample=m;}
 drawDetail();detailDirty=false;}
 if(tracePanelDirty){by('saveTrace').disabled=retainedTraces.size===0;by('saveTrace').textContent='Save latest trace · '+traceIndex+' views';tracePanelDirty=false}
 const cv=state.lastEvaluation?.view??lastCamera;
 const camera=engine.cameras[cv];if(!panels.get('camera').el.hidden){by('cameraName').textContent=engine.views[cv];by('cameraData').textContent=summaryValue({eye:camera.eye,lookAt:camera.look,verticalFov:camera.verticalFov});drawMap(cv)}
 if(!panels.get('lighting').el.hidden){engine.draw(by('gainPreview'),cv,'gain');by('lightData').textContent=summaryValue({view:engine.views[cv],position:engine.light,shadedSamples:state.lastEvaluation?.counts?.shaded??null})}
 if(latestRevision){const from=latestRevision.before,to=latestRevision.after;by('revisionDiff').textContent=['legX','taper'].filter(k=>from&&to&&from[k]!==to[k]).map(k=>k+'   '+from[k].toFixed(3)+'  →  '+to[k].toFixed(3)).join('   ')}else by('revisionDiff').textContent='';
 if(nativeMode){by('status').lastElementChild.textContent=nativeEnded?'Stream ended':'Native stream';by('phaseText').textContent='Native screen-array';by('status').classList.toggle('running',!nativeEnded);by('eventFilter').value='all';}
 by('pipeline').textContent=['View evaluations    '+(s.counts.frames||0).toLocaleString(),'Triangles           '+(s.counts.triangles||0).toLocaleString(),'Raster tests        '+(s.counts.bboxTests||0).toLocaleString(),'Depth writes        '+(s.counts.depthWrites||0).toLocaleString(),'Shaded samples      '+(s.counts.shaded||0).toLocaleString(),'Mask tests          '+(s.counts.maskTests||0).toLocaleString()].join('\n');
}
function drawLog(){
 const type=by('eventFilter').value,n=by('eventLog'),sc=n.scrollTop,fragment=document.createDocumentFragment();
 let rows=0;for(let i=summaries.length-1;i>=0&&rows<60;i--){const item=summaries[i];if(type!=='all'&&item.group!==type)continue;
 const b=el('button',null,'eventrow');b.type='button';b.dataset.seq=item.seq;b.dataset.group=item.group;if(!rows)b.dataset.new='true';
 b.append(el('span',null,'evdot'),el('b',item.title),el('span',(item.view!=null?engine.views[item.view]+' · ':'')+'#'+item.seq,'evtime'));fragment.append(b);rows++}
 if(!rows)fragment.append(el('p','Waiting for calculation events.','empty'));n.replaceChildren(fragment);if(sc>5)n.scrollTop=sc;
}
function drawDetail(){if(inspectMode==='sample'&&detailSample){const v=detailSample;
 by('detailTitle').textContent=v.part+' · pixel '+v.x+', '+v.y;by('detailTag').textContent=v.viewName;by('detailDesc').textContent='Nearest visible surface and linear RGB values at the selected screen position.';
 by('detailData').textContent=summaryValue({grammar:v.params,depth:v.depth,world:v.world,normal:v.normal,gain:v.gain,rgb:v.rgb,referenceRGB:v.referenceRGB,residual:v.residual,observedPart:v.observedPart,coverage:v.coverage});return}
 if(!detailItem)return;by('detailTitle').textContent=detailItem.title;by('detailTag').textContent=follow?'Live':'Event '+detailItem.seq;
 by('detailDesc').textContent=detailItem.detail||detailItem.type;by('detailData').textContent=summaryValue(detailItem.data||detailItem.counts||{});}
function changeView(i){currentView=Math.max(0,Math.min(5,Number(i)));by('viewSel').value=String(currentView);
 by('stageBadge').textContent=engine.views[currentView];by('reticle').style.display='none';pin=null;if(inspectMode==='sample'){inspectMode='event';follow=true;detailDirty=true}drawDirty=chartDirty=true;
 flash(by('stage'),'refresh');uiEvent({type:'view.select',panel:engine.views[currentView]});queue()}
function download(name,content,mime='application/json'){
 try{if(window.FitLabAndroid&&typeof window.FitLabAndroid.saveText==='function'){if(window.FitLabAndroid.saveText(name,content)===false){toast('A save is pending, or the file is too large.');return;}return;}}catch(e){toast('Could not open the system save dialog.');return}
 const url=URL.createObjectURL(new Blob([content],{type:mime})),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),8000);
}
function applyParams(){const a=by('paramX').value.trim(),b=by('paramT').value.trim(),x=Number(a),v=Number(b),bounds=window.FitEngine.bounds;
 if(!a||!b||!Number.isFinite(x)||!Number.isFinite(v)||x<bounds.legX[0]||x>bounds.legX[1]||v<bounds.taper[0]||v>bounds.taper[1]){toast('Leg X '+bounds.legX.join(' to ')+' · taper '+bounds.taper.join(' to '));return;}
 panels.hideKeyboard();document.activeElement?.blur();engine.setParams({legX:x,taper:v});toast('Recalculated six views');}
function run(){if(state.status==='running')engine.pause();else engine.start()}
function inspectPoint(u,v){
 detailSample=engine.sampleCanvas(by('viewportCanvas'),currentView,u,v);pin={u,v};inspectMode='sample';follow=false;detailDirty=true;
 const r=by('reticle');r.style.display='block';r.style.left=(u*100)+'%';r.style.top=(v*100)+'%';
 openPanel('details');queue();
}
panels=new FitPanels(workspace,{onEvent:uiEvent,onEnter:t=>{if(t===by('paramX')||t===by('paramT'))applyParams()}});
for(const id of Object.keys(labels)){const content=by('tpl-'+id).content.firstElementChild.cloneNode(true);panels.add(id,titles[id],content,{...layoutOptions(id),opacity:.89,hidden:!['viewport','monitor',...(compact?[]:['views'])].includes(id)});
 const b=el('button',null,'navbutton');b.id='nav-'+id;b.dataset.panel=id;b.title='Show '+titles[id];b.setAttribute('aria-label','Show '+titles[id]);b.innerHTML=svg(id);b.append(el('span',labels[id]));b.onclick=()=>openPanel(id);by('toolnav').append(b);}
for(const [id,title] of [['camera','Camera model'],['lighting','Light model'],['native','Native source']]){
 const content=by('tpl-'+id).content.firstElementChild.cloneNode(true);panels.add(id,title,content,{...layoutOptions(id),opacity:.89,hidden:true});}
 document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>openPanel(b.dataset.open));
engine=FitEngine.create({onEvent:e=>addEvent(e,'calc'),onState,onTrace});
engine.views.forEach((name,index)=>{const op=el('option',name);op.value=index;by('viewSel').append(op);
 const b=el('button',null,'viewrow'),line=el('span',null,'scoretrack'),bar=el('i'),score=el('span','—','score');line.append(bar);b.append(el('span',name),line,score);
 b.onclick=()=>{changeView(index);openPanel('viewport')};by('viewList').append(b);viewRows.set(index,{button:b,bar,score});});
by('viewSel').value='1';by('viewSel').onchange=e=>changeView(e.target.value);
by('layerSel').onchange=e=>{currentLayer=e.target.value;drawDirty=true;flash(by('stage'),'refresh');uiEvent({type:'layer.select',panel:e.target.selectedOptions[0].textContent});queue()};
by('step').innerHTML=svg('step');by('play').onclick=run;by('step').onclick=()=>engine.step();
by('ctrlStart').onclick=run;by('ctrlStep').onclick=()=>engine.step();by('ctrlStop').onclick=()=>engine.stop();by('ctrlReset').onclick=()=>{pin=null;by('reticle').style.display='none';engine.reset()};
by('apply').onclick=applyParams;by('keyboardOpen').onclick=()=>panels.showKeyboard(by('paramX'));[by('paramX'),by('paramT')].forEach(n=>n.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.isTrusted){e.preventDefault();applyParams()}}));
by('eventFilter').onchange=()=>{drawLog();flash(by('eventLog'))};
by('freezeLog').onclick=e=>{logFrozen=!logFrozen;e.currentTarget.textContent=logFrozen?'Resume list':'Freeze list';if(!logFrozen){logDirty=true;queue()}};
by('eventLog').onclick=e=>{const id=e.target.closest('button')?.dataset.seq,item=summaries.find(z=>String(z.seq)===id);if(!item)return;
 detailItem=item;inspectMode='event';follow=false;detailDirty=true;openPanel('details')};
by('followLatest').onclick=()=>{follow=true;inspectMode='event';detailItem=summaries.slice().reverse().find(e=>e.group==='calc');detailDirty=true;queue()};
by('fullTrace').onchange=e=>{engine.setTrace(e.target.checked?'full':'summary');toast(e.target.checked?'Detailed capture enabled for subsequent views':'Detailed capture paused')};
by('saveTrace').onclick=()=>{if(!traceFrame)return;download('Chair-latest-trace.json',JSON.stringify({scope:'Latest completed view: every triangle packet plus full shading and scoring buffers',packetsReceived:traceCount,viewBatches:traceIndex,byteOrder:new Uint8Array(new Uint16Array([1]).buffer)[0]===1?'little-endian':'big-endian',schema:{statuses:'0 outside / 1 depth rejected / 2 depth written',values:'barycentric u,v,w, new depth, old depth'},packets:traceFrame},(k,v)=>{if(!ArrayBuffer.isView(v))return v;const bytes=new Uint8Array(v.buffer,v.byteOffset,v.byteLength),blocks=[];for(let j=0;j<bytes.length;j+=8192)blocks.push(String.fromCharCode(...bytes.subarray(j,j+8192)));return {type:v.constructor.name,length:v.length,base64:btoa(blocks.join(''))}}))};
by('exportEvents').onclick=()=>download('Chair-events.json',JSON.stringify({scope:'Retained logical events',totalEvents,retained:summaries.length,events:summaries}));
by('exportFit').onclick=()=>download('Chair-fit.json',JSON.stringify({project:'Chair.p3d',fixture:'synthetic-chair-v1',state:engine.snapshot(),camera:engine.cameras,light:engine.light,parameters:engine.grammarParameters?.()},null,2));
function setupDeviceNativeFit(){
 const bridge=window.FitLabNative;
 if(!bridge||typeof bridge.runSample!=='function')return;
 const run=by('runNativeSample'),status=by('deviceNativeStatus'),scores=by('deviceNativeScores');
 const reportButton=by('saveNativeReport'),grammarButton=by('saveNativeGrammar');
 by('deviceNativeFit').hidden=false;
 status.textContent='Three synthetic views: two for fitting and one held out.';
 run.onclick=()=>{
  if(!bridge.runSample()){status.textContent='A native fit is already running.';return}
  run.disabled=true;reportButton.hidden=grammarButton.hidden=scores.hidden=true;
  status.textContent='Fitting on this device…';
 };
 window.FitLabNativeResult=result=>{
  run.disabled=false;
  if(result.error){status.textContent=result.error;return}
  const {summary,report,grammar}=result;
  const fov=summary.globalPerspective.verticalFovDegrees;
  status.textContent='Native fit complete · vertical FOV '+fov.toFixed(1)+'°';
  scores.textContent=report.views.map(view=>view.name+' ('+view.role+'): IoU '+
   (view.silhouette_iou??0).toFixed(3)+', RGB error '+view.meanRgbError.toFixed(4)).join('\n');
  scores.hidden=reportButton.hidden=grammarButton.hidden=false;
  reportButton.onclick=()=>download('Screen-array-fit.json',JSON.stringify(report,null,2),'application/json');
  grammarButton.onclick=()=>download('Screen-array-selected-light.p3d',grammar,'text/plain');
 };
}
const exportGrammar=el('button','Export .p3d','primarysmall');exportGrammar.id='exportGrammar';by('exportFit').parentNode.insertBefore(exportGrammar,by('exportFit'));exportGrammar.onclick=()=>download('Chair.p3d',engine.grammar(),'text/plain');
const c=by('viewportCanvas');c.addEventListener('click',e=>{const r=c.getBoundingClientRect();inspectPoint((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height)});
c.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();inspectPoint(.5,.55)}};
new ResizeObserver(()=>{drawDirty=true;queue()}).observe(by('stage'));
let lastW=workspace.clientWidth,lastH=workspace.clientHeight,resizeTimer=0;
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{const w=workspace.clientWidth,h=workspace.clientHeight;
 if((w<=680)!==(lastW<=680)||Math.abs(w-lastW)>160||Math.abs(h-lastH)>160){for(const id of ['viewport','monitor','views']){const p=panels.get(id);if(p.dock==='float')panels.position(id,layoutOptions(id))}}
 lastW=w;lastH=h;drawDirty=true;queue()},100)});
function drawMap(selected){const can=by('cameraMap'),cx=can.getContext('2d'),w=can.width,h=can.height,mx=w*.5,my=h*.5,scale=h*.19;
 cx.clearRect(0,0,w,h);cx.strokeStyle='#657477';cx.strokeRect(mx-10,my-10,20,20);
 engine.cameras.forEach((c,i)=>{const x=mx+c.eye[0]*scale,y=my-c.eye[2]*scale,active=i===selected;cx.strokeStyle=active?'#4be4e2':'#546265';cx.lineWidth=active?2:1;cx.beginPath();cx.moveTo(mx,my);cx.lineTo(x,y);cx.stroke();cx.beginPath();cx.arc(x,y,active?5:3,0,Math.PI*2);cx.fillStyle=active?'#4be4e2':'#768589';cx.fill();cx.font='10px sans-serif';cx.fillText(engine.views[i],x+7,y+2)});}
const trackCols=['#6ae7e4','#5da4ed','#b293d6','#f2b668','#77cead','#d7e1e3','#a9a9b6'];
function lane(e){if(e.group==='ui')return 6;const t=e.type;return t.startsWith('camera')||t.startsWith('geometry')?0:t.startsWith('raster')?1:t.startsWith('light')?2:t.startsWith('patch')?3:t.startsWith('score')||t.startsWith('candidate')?4:5}
function requestRibbon(){if(!ribbonSoon)ribbonSoon=requestAnimationFrame(drawRibbon)}
function drawRibbon(t){ribbonSoon=0;const can=by('eventRibbon');if(!can||!can.clientWidth||panels?.get('monitor')?.el.hidden)return;
 const r=Math.min(devicePixelRatio||1,2),w=Math.round(can.clientWidth*r),h=Math.round(28*r);if(can.width!==w||can.height!==h){can.width=w;can.height=h}const ctx=can.getContext('2d');ctx.clearRect(0,0,w,h);
 const span=2000,move=!window.matchMedia('(prefers-reduced-motion: reduce)').matches,when=move?t:(summaries.at(-1)?.received||t);
 for(let i=0;i<7;i++){ctx.fillStyle='#253335';ctx.fillRect(0,i*h/7,w,Math.max(1,r*.4))}
 for(let i=summaries.length-1;i>=0;i--){const e=summaries[i],age=when-e.received;if(age>span)break;
 const l=lane(e),x=(w-3)*(1-Math.max(age,0)/span);ctx.fillStyle=trackCols[l];ctx.globalAlpha=.4+.6*(1-Math.max(age,0)/span);ctx.fillRect(x,l*h/7,Math.max(2,r*2.5),h/7);}ctx.globalAlpha=1;
 if(move&&summaries.length&&t-summaries[summaries.length-1].received<span)requestRibbon();}
function nativeConnect(){
 by('eventFilter').value='all';['viewport','grammar','views','controls'].forEach(k=>panels.hide(k));
 for(const b of document.querySelectorAll('.navbutton'))if(!['monitor','details'].includes(b.dataset.panel))b.hidden=true;
 by('play').hidden=by('step').hidden=true;openPanel('native');panels.position('native',layoutOptions('viewport'));panels.position('monitor',layoutOptions('monitor'));
 let conn;try{conn=new EventSource('/events')}catch(_){by('nativeStatus').textContent='Unavailable';return}
 conn.onmessage=m=>{let v;try{v=JSON.parse(m.data)}catch(_){return}if(!v||!String(v.type).startsWith('native.'))return;
 if(v.type==='native.calculation'){by('nativeData').textContent=summaryValue(v.data);by('nativeStatus').textContent=v.title;}
 if(v.type==='native.frame'){nativeLast=v.data;by('nativeData').textContent=summaryValue(v.data);by('nativeStatus').textContent='Frame '+(v.data.index??'');}
 if(v.type==='native.stream.end'||v.type==='native.stream.error'){nativeEnded=true;by('nativeStatus').textContent=v.title;conn.close()}
 addEvent({...v,time:performance.now()},'calc');queue()};
 conn.onerror=()=>{if(!nativeEnded)by('nativeStatus').textContent='Reconnecting…'};}
setupDeviceNativeFit();ready=true;updateNav();if(!nativeMode)engine.reset();state=engine.snapshot();queue();
window.FitLabWorkspace={engine,panels,tracePackets:livePackets,get state(){return engine.snapshot()},events:()=>summaries.slice(),selectView:changeView,openPanel,run,inspectPoint};
if(nativeMode)nativeConnect();else setTimeout(()=>{if(state.status==='idle'&&!document.hidden)engine.start()},850);
})();
