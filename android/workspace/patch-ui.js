(() => {
 'use strict';
 const by=id=>document.getElementById(id),fit=window.FitLabPatchFit,dialog=by('patchWorkspace'),photo=by('patchPhoto');
 const views=[],tools={anchors:'A · B · C · D',outline:'Outline',occlusion:'Occlusion'};
 let active=null,reference=null,tool='anchors',result=null,frame=null,loading=false,cursor=null;
 const status=(message,event=false)=>{
  const node=by('patchStatus');
  node.textContent='';
  if(event){const arrow=document.createElement('span');arrow.className='patch-event';arrow.setAttribute('aria-hidden','true');arrow.textContent='→ ';node.append(arrow);}
  node.append(message);
 };
 function invalidate(){
  result=null;by('patchResults').hidden=by('patchExport').hidden=true;
 }
 function select(view){
  active=view;cursor=null;
  refresh();
 }
 function refresh(){
  by('patchEditor').hidden=!active;
  const filmstrip=by('patchFilmstrip');
  const focused=filmstrip.contains(document.activeElement);
  filmstrip.replaceChildren(...views.map(view=>{
   const button=document.createElement('button'),thumb=document.createElement('img');
   button.type='button';button.setAttribute('aria-pressed',String(active===view));
   const role=reference===view?'Reference':view.role==='holdout'?'Holdout':'Fit';
   const name=document.createElement('span'),caption=document.createElement('small');
   name.textContent=view.name;caption.textContent=role;
   button.title=view.name+' · '+role;thumb.alt='';thumb.src=view.url;
   button.append(thumb,name,caption);button.onclick=()=>select(view);
   return button;
  }));
  if(focused&&active)filmstrip.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  if(!active)return;
  by('patchRole').value=active.role;by('patchRole').disabled=reference===active;
  by('patchReference').disabled=active===reference||active.role==='holdout';
  for(const button of dialog.querySelectorAll('[data-patch-tool]'))button.setAttribute('aria-pressed',String(tool===button.dataset.patchTool));
  const remaining=4-active.anchors.length;
  by('patchInstruction').textContent=tool==='anchors'
   ? remaining?'Add landmark '+tools.anchors.split(' · ')[4-remaining]+' in the same order in every photo.':'Four landmarks set. Use Undo point to replace the last one.'
   : tool==='outline'?'Trace the visible patch perimeter. Add at least three points.':'Trace an excluded region such as a foreground obstruction.';
  by('patchUndo').disabled=!active[tool].length;
  draw();
  if(result)showResult();
 }
 function draw(){
  if(!active||!dialog.open||!photo.clientWidth)return;
  const w=photo.clientWidth,h=photo.clientHeight,dpr=Math.min(2,devicePixelRatio||1);
  photo.width=Math.round(w*dpr);photo.height=Math.round(h*dpr);
  const ctx=photo.getContext('2d');ctx.scale(dpr,dpr);
  const s=Math.min(w/active.image.width,h/active.image.height),dw=active.image.width*s,dh=active.image.height*s;
  const left=(w-dw)/2,top=(h-dh)/2;
  frame={left,top,width:dw,height:dh};
  const x=p=>left+p.x*dw,y=p=>top+p.y*dh;
  ctx.drawImage(active.image,left,top,dw,dh);
  function path(points,colour,fill,dash=[]){
   if(!points.length)return;
   ctx.beginPath();ctx.moveTo(x(points[0]),y(points[0]));
   for(const p of points.slice(1))ctx.lineTo(x(p),y(p));
   if(points.length>=3)ctx.closePath();
   if(fill&&points.length>=3){ctx.fillStyle=fill;ctx.fill();}
   ctx.setLineDash(dash);ctx.lineWidth=2;ctx.strokeStyle=colour;ctx.stroke();ctx.setLineDash([]);
  }
  path(active.anchors,'#5ce3ff',null,[4,4]);
  path(active.outline,'#65f4d1','#0abd9120');
  path(active.occlusion,'#ffbc62','#efa33565');
  if(result?.footprint){
   const project=result.normalized.get(active).project;
   path(result.footprint.points.map(p=>project(p.x,p.y)),'#fff6a0',null,[6,4]);
  }
  active.anchors.forEach((p,i)=>{
   ctx.beginPath();ctx.arc(x(p),y(p),9,0,Math.PI*2);ctx.fillStyle='#073d62';ctx.fill();
   ctx.font='bold 11px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='white';ctx.fillText('ABCD'[i],x(p),y(p));
  });
  if(cursor){ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.strokeRect(x(cursor)-5,y(cursor)-5,10,10);}
 }
 function addPoint(point){
  if(!active)return;
  const points=active[tool],limit=tool==='anchors'?4:64;
  if(points.length>=limit){status('Use Undo point before adding another point.');return;}
  invalidate();points.push(point);
  status(tool==='anchors'?'Landmark '+ 'ABCD'[points.length-1]+' added.':tools[tool]+' point added.',true);
  refresh();
 }
 async function addImage(name,url,annotations={}){
  if(views.length>=8)return false;
  const img=new Image();img.src=url;
  try{await img.decode();}catch{return false;}
  if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>100000000||views.length>=8)return false;
  // Own the preview and sample the same oriented image used in the editor.
  const canvas=document.createElement('canvas'),s=Math.min(1,1200/Math.max(img.naturalWidth,img.naturalHeight));
  canvas.width=Math.max(1,Math.round(img.naturalWidth*s));canvas.height=Math.max(1,Math.round(img.naturalHeight*s));
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const view={name,image:canvas,url:canvas.toDataURL('image/jpeg',.82),
   pixels:ctx.getImageData(0,0,canvas.width,canvas.height),role:'fit',anchors:[],outline:[],occlusion:[],...annotations};
  views.push(view);reference??=view;invalidate();select(view);
  return true;
 }
 let pending=[],failures=0;
 function queueImage(name,url,annotations){
  const previous=pending.at(-1)||Promise.resolve();
  const next=previous.then(()=>addImage(name,url,annotations)).catch(()=>false);
  pending.push(next);
  return next;
 }
 function finishImport(message,failed){
  const expected=pending;pending=[];
  Promise.all(expected).then(imported=>{
   loading=false;by('patchImport').disabled=by('patchSample').disabled=false;
   failures+=(failed||0)+imported.filter(value=>!value).length;
   status(message||(views.length+' photos loaded'+(failures?' · '+failures+' skipped (eight-photo limit or invalid image)':'')+'.'));
   failures=0;
  });
 }
 window.FitLabPatchPhoto=entry=>{if(loading)queueImage(entry.name,entry.url);};
 window.FitLabPatchImportDone=finishImport;
 function loadSample(){
  if(loading)return;
  if(views.length){status('Remove the current photos to load the sample.');return;}
  loading=true;by('patchImport').disabled=by('patchSample').disabled=true;
  const sample=document.createElement('canvas');sample.width=sample.height=360;
  const ctx=sample.getContext('2d');
  const base=document.createElement('canvas');base.width=base.height=256;
  const wood=base.getContext('2d');wood.fillStyle='#b88351';wood.fillRect(0,0,256,256);
  for(let i=0;i<256;i+=3){
   const intensity=4+Math.round(13*Math.abs(Math.sin(i*1.31)));
   wood.strokeStyle='rgba(87,49,28,'+(intensity/100)+')';
   wood.beginPath();wood.moveTo(i,0);wood.bezierCurveTo(i+13,70,i-9,145,i+6,256);wood.stroke();
  }
  const fixtures=[
   ['Front sample',[245,12,-12,229,60,54],'fit',1],
   ['Side sample',[210,44,-43,220,96,46],'fit',.96],
   ['Holdout sample',[207,-29,48,222,51,70],'holdout',.89]
  ];
  fixtures.forEach(([name,m,role,light])=>{
   ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#23394c';ctx.fillRect(0,0,360,360);
   ctx.setTransform(...m);
   ctx.save();ctx.beginPath();ctx.roundRect(.015,.015,.97,.97,.28);ctx.clip();
   ctx.drawImage(base,0,0,1,1);ctx.fillStyle='rgba(0,0,0,'+(1-light)+')';ctx.fillRect(0,0,1,1);ctx.restore();
   const project=(u,v)=>({x:(m[0]*u+m[2]*v+m[4])/360,y:(m[1]*u+m[3]*v+m[5])/360});
   const anchors=[[0,0],[1,0],[1,1],[0,1]].map(p=>project(...p));
   const outline=[[.29,.03],[.71,.03],[.9,.1],[.97,.29],[.97,.71],[.9,.9],[.71,.97],[.29,.97],[.1,.90],[.03,.71],[.03,.29],[.1,.1]].map(p=>project(...p));
   queueImage(name,sample.toDataURL('image/png'),{anchors,outline,role});
  });
  finishImport('Sample loaded. Compare patches or edit its landmarks and masks.',0);
 }
 function calculate(){
  const normalized=new Map(views.map(view=>[view,fit.readPixels(view)]));
  if(loading){status('Wait for the photos to finish loading.');return;}
  if(views.length<2){status('Add at least two photos of the same patch.');return;}
  const invalid=views.find(view=>!normalized.get(view));
  if(invalid){select(invalid);status('Add four distinct perimeter landmarks in matching order in '+invalid.name+'.');return;}
  const fitViews=views.filter(view=>view.role==='fit'&&view.outline.length>=3).map(view=>normalized.get(view));
  const footprint=fit.fitFootprint(fitViews), rows=new Map();
  for(const view of views){
   const data=normalized.get(view);
   rows.set(view,{
    rgb:view===reference?null:fit.compare(normalized.get(reference),data,footprint?.mask),
    iou:footprint&&view.outline.length>=3?fit.overlap(footprint.mask,data.mask):null
   });
  }
  result={normalized,footprint,rows};
  if(active===reference)select(views.find(view=>view!==reference));
  else{draw();showResult();}
  status(footprint?'Photos matched. Shared Bézier footprint fitted from fit outlines.':'Photos matched. Trace outlines in two fit photos to fit a Bézier footprint.',true);
 }
 const fixed=(value,digits)=>value===null?'Unavailable':value.toFixed(digits);
 function renderPixels(canvas,source,residual){
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(fit.size,fit.size);
  const srgb=v=>255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055);
  for(let i=0;i<fit.size**2;i++){
   const offset=i*4,j=i*3,stripe=((i%fit.size+Math.floor(i/fit.size))%6)<2;
   const v=residual?.[i];
   let rgb;
   if(residual?v===undefined||v<0:!source||source.mask[i]!==1)rgb=stripe?[61,86,108]:[22,43,65];
   else if(residual){const t=Math.min(1,v*4);rgb=[26+229*t,47+123*t,68+12*t];}
   else rgb=[srgb(source.rgb[j]),srgb(source.rgb[j+1]),srgb(source.rgb[j+2])];
   image.data.set([...rgb,255],offset);
  }
  ctx.putImageData(image,0,0);
 }
 function showResult(){
  by('patchResults').hidden=by('patchExport').hidden=false;
  const chosen=result.rows.get(active);
  renderPixels(by('patchRefImage'),result.normalized.get(reference),null);
  renderPixels(by('patchViewImage'),result.normalized.get(active),null);
  renderPixels(by('patchResidual'),null,chosen?.rgb?.residual||[]);
  const summary=by('patchSummary');
  summary.textContent=result.footprint?'Fit outline IoU '+fixed(result.footprint.meanIoU,3)+' · Yellow dashes show the fitted Bézier outline.'
   :'Bézier fit unavailable. Add outlines to two or more fit photos.';
  by('patchRows').replaceChildren(...views.map(view=>{
   const row=document.createElement('p'),score=result.rows.get(view), rgb=score.rgb;
   const name=view.name+' · '+(view===reference?'Reference':view.role==='holdout'?'Holdout':'Fit');
   const heading=document.createElement('strong');heading.textContent=name;row.className='patch-row';
   row.append(heading,document.createElement('br'),'Outline IoU '+fixed(score.iou,3));
   if(rgb)row.append(' · Mean linear RGB '+fixed(rgb.meanRgb,4)+' · '+rgb.count+' samples · Coverage '+(rgb.coverage===null?'Unavailable':(100*rgb.coverage).toFixed(1)+'%'));
   return row;
  }));
 }
 function exportReport(){
  if(!result)return;
  const report={format:'fitlab-local-patch/v1',method:'Planar landmark registration; RGB comparison against independently selected reference photo',
   samplingGrid:fit.size,inputColourSource:'Oriented photo previews',referenceIndex:views.indexOf(reference),
   footprint:result.footprint?{cornerHandleRatios:result.footprint.ratios,armLengths:result.footprint.lengths,orientationRadians:result.footprint.angle,meanFitIoU:result.footprint.meanIoU}:null,
   views:views.map(view=>{
    const {iou,rgb}=result.rows.get(view);
    return {name:view.name,role:view.role,previewSize:[view.pixels.width,view.pixels.height],anchors:view.anchors,
     outline:view.outline,occlusion:view.occlusion,outlineIoU:iou,meanLinearRgb:rgb?.meanRgb??null,
     comparedSamples:rgb?.count??null,coverage:rgb?.coverage??null};
   })};
  const text=JSON.stringify(report,null,2);
  try{
   if(window.FitLabAndroid){if(!window.FitLabAndroid.saveText('FitLab-patch-match.json',text))status('Finish the pending save, then retry.');return;}
   const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),a=document.createElement('a');
   a.href=url;a.download='FitLab-patch-match.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch{status('Could not open the save dialog.');}
 }
 by('patchOpen').onclick=()=>{dialog.showModal();refresh();};
 by('patchClose').onclick=()=>dialog.close();
 by('patchImport').onclick=()=>{
  if(loading)return;
  if(views.length>=8){status('Remove a photo before adding another.');return;}
  if(!window.FitLabPatchPhotos){by('patchFiles').click();return;}
  loading=true;by('patchImport').disabled=by('patchSample').disabled=true;
  if(!window.FitLabPatchPhotos.pick())finishImport('Photo selection unavailable.',0);
 };
 by('patchFiles').onchange=event=>{
  const files=Array.from(event.target.files);event.target.value='';
  loading=true;by('patchImport').disabled=by('patchSample').disabled=true;
  for(const file of files.slice(0,8)){
   const url=URL.createObjectURL(file);
   queueImage(file.name,url).finally(()=>URL.revokeObjectURL(url));
  }
  finishImport('',Math.max(0,files.length-8));
 };
 by('patchSample').onclick=loadSample;
 by('patchRole').onchange=event=>{if(active===reference)return;active.role=event.target.value;invalidate();refresh();};
 by('patchReference').onclick=()=>{reference=active;invalidate();status(active.name+' is the RGB reference.');refresh();};
 by('patchRemove').onclick=()=>{
  views.splice(views.indexOf(active),1);if(reference===active)reference=views.find(view=>view.role==='fit')||null;
  invalidate();select(views[0]||null);
  if(!reference&&active){active.role='fit';reference=active;refresh();}
 };
 for(const button of dialog.querySelectorAll('[data-patch-tool]'))button.onclick=()=>{tool=button.dataset.patchTool;refresh();};
 by('patchUndo').onclick=()=>{invalidate();active[tool].pop();refresh();};
 by('patchCalculate').onclick=calculate;
 by('patchExport').onclick=exportReport;
 photo.onclick=event=>{
  if(!frame)return;
  const rect=photo.getBoundingClientRect();
  const point={x:(event.clientX-rect.left-frame.left)/frame.width,y:(event.clientY-rect.top-frame.top)/frame.height};
  if(point.x>=0&&point.x<=1&&point.y>=0&&point.y<=1)addPoint(point);
 };
 photo.onkeydown=event=>{
  const moves={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
  if(event.key==='Enter'){event.preventDefault();addPoint(cursor||{x:.5,y:.5});return;}
  const move=moves[event.key];if(!move)return;
  event.preventDefault();cursor??={x:.5,y:.5};
  const clamp=value=>Math.max(0,Math.min(1,value)),step=event.shiftKey?.05:.01;
  cursor={x:clamp(cursor.x+step*move[0]),y:clamp(cursor.y+step*move[1])};draw();
 };
 new ResizeObserver(draw).observe(photo);
})();
