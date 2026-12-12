(() => {
  'use strict';
  const $=id=>document.getElementById(id),fit=FitLabObject,host=FitLabObjectProject,project=FitLabProjectAI.current;
  let active=null,viewer=null;
  const pct=x=>(100*x).toFixed(1)+'%';
  function text(tag,value){
    const node=document.createElement(tag);node.textContent=value;return node;
  }
  for(const [id,name] of Object.entries(fit.types)){
    $('startType').add(new Option(name,id));
    if(id!=='chair')$('objectType').add(new Option(name,id));
  }
  $('startType').onchange=()=>$('photoHint').textContent=($('startType').value==='chair'?'2':'1')+'–8 views'+($('startAuto').checked?' · Auto fit':'');
  $('startAuto').onchange=$('startType').onchange;
  $('objectType').onchange=()=>{
    const p=project();p.category=$('objectType').value;
    $('objectDepth').value='';delete p.objectDepth;host.edit(p);
  };
  $('objectDepth').onchange=()=>{
    const input=$('objectDepth'),p=project();
    if(!input.validity.valid){input.dataset.level='error';fail('Enter depth divided by height between 0.01 and 5, or clear for automatic.');return}
    input.dataset.level='';p.objectDepth=input.value?Number(input.value):null;host.edit(p);
  };
  function state(index,words,level=''){
    const steps=$('objectSteps');
    steps.querySelector('i').style.transform='translateX('+index*100+'%)';
    [...steps.querySelectorAll('span')].forEach((node,i)=>node.setAttribute('aria-current',i===index?'step':'false'));
    $('objectState').textContent=words;$('objectState').dataset.level=level;
    window.FitCoach?.announce(words,level);
  }
  function fail(message,index=0){
    state(index,'Stopped · '+message,'error');
  }
  function busy(on){
    $('objectStop').hidden=!on;$('objectRun').hidden=on;
    for(const id of ['objectAdd','objectCapture','objectType','objectDepth','projectAuto','selectionMethod','projectName'])$(id).disabled=on;
    $('projectGallery').inert=on;
    $('referenceOptions').inert=on;
    $('changeRoute').disabled=$('addCheck').disabled=on;
    $('fieldGallery').disabled=on||!project()?.views.length;
    $('fitAvatar').classList.toggle('busy',on);
  }
  function dispose(){
    viewer?.dispose();viewer=null;
  }
  function leave(){
    if(active){active.cancelled=true;active=null;FitForeground.close()}
    busy(false);dispose();
  }
  const outline=v=>inspectSubject(v,'trace');
  function draw(canvas,image,v,projection){
    const {w,h}=v;canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,w,h);
    const rgb=ctx.getImageData(0,0,w,h);
    for(let k=0;k<w*h;k++){
      const a=v.mask[k],b=projection?.mask[k];
      if(!a&&!b)continue;
      const mix=b&&!a?[249,93,20]:a&&projection&&!b?[0,197,221]:[27,70,234];
      const edge=!v.mask[k-1]||!v.mask[k+1]||!v.mask[k-w]||!v.mask[k+w];
      const alpha=projection&&Boolean(a)!==Boolean(b) ? .85 : edge ? .9 : .22;
      for(let c=0;c<3;c++)rgb.data[4*k+c]=(1-alpha)*rgb.data[4*k+c]+alpha*mix[c];
    }
    ctx.putImageData(rgb,0,0);
  }
  function preview(pieces){
    dispose();
    const mesh=fit.mesh(pieces),extent=Math.max(1,...pieces.map(a=>Math.max(...a.polygon.flat().map(Math.abs))*2));
    const camera=FitLabChair.cameraFromOrbit({yaw:-32,pitch:16,target:.5,distance:2.4*extent});
    viewer=FitLabViewer.create($('solidCanvas'),s=>{if(s)host.notify(s)});
    viewer.setModel(mesh,{mode:'mesh',scale:extent,fov:38,quality:'auto',camera});
    $('solidReset').onclick=()=>viewer?.setCamera(camera,38);
  }
  function result(p){
    const r=p.solid;
    $('objectResult').hidden=false;
    card(p,r);
    FitDimensions.mount('solidMeasures',p,r,false,()=>card(p,r));
    $('objectTitle').textContent=fit.labels[r.method];
    $('objectScore').textContent=r.uncertain?.length?'Verify outline':pct(r.mean)+' overlap';
    $('objectWarnings').replaceChildren();
    for(const warning of r.warnings){
      const note=text('p','⚠ '+warning);note.dataset.level='warning';$('objectWarnings').append(note);
    }
    $('projectionStrip').replaceChildren();
    for(const [i,s] of r.scores.entries()){
      const figure=document.createElement('figure'),img=new Image();
      img.src=s.overlay;img.alt='Object projection compared with source view '+(i+1);
      figure.append(img,text('figcaption',(s.role==='holdout'?'Check ':'Fit ')+Number(s.angle.toFixed(1))+'° · '+(r.uncertain?.includes(s.id)?'Check':pct(s.iou))));
      if(s.iou<.75||r.uncertain?.includes(s.id))figure.dataset.level='warning';
      const action=text('button','Trace');action.onclick=()=>outline(p.views.find(v=>v.id===s.id));figure.append(action);
      $('projectionStrip').append(figure);
    }
    $('objectMethods').replaceChildren(text('p','Blue shows agreement, cyan missing volume and orange extra volume. Only Fit views determine the model. Check photos measure its projection separately.'));
    for(const row of r.attempts)$('objectMethods').append(text('p',fit.labels[row.method]+' · '+row.count+' levels · '+(row.error||pct(row.mean)+' · '+row.parts+' solids')));
    $('objectMethods').append(text('p',r.calibration?'Reference corners · '+r.scores.map(s=>s.pose.rms.toFixed(2)+' px RMS').join(' / '):
      'Parallel projection with a common height. Camera angles are supplied or assumed. Hidden cavities remain unknown.'));
    for(const [i,s] of r.scores.entries())if(s.selection)$('objectMethods').append(text('p','Photo '+(i+1)+' · '+s.selection));
    if(r.tip)$('objectMethods').append(text('p','Outline suggests trying '+fit.types[r.tip]+'. Verify the shape in another view.'));
    state(4,'Grammar ready · '+r.pieces.length+' solids · '+r.scores.length+(r.scores.length===1?' view':' views')+(r.warnings.length?' · Check warnings below.':''),r.warnings.length?'warning':'');
    try{preview(r.pieces)}catch{fail('WebGL 2 preview unavailable. Grammar and OBJ are still available.',4)}
  }
  function render(p){
    if(active)return;
    dispose();busy(false);$('objectType').value=p.category;$('objectDepth').value=p.objectDepth??'';
    $('objectDepth').disabled=p.category==='round'||!!p.square;
    $('objectType').disabled=!!p.square;
    $('useSquare').checked=!!p.square;$('squareControls').hidden=!p.square;
    $('sizeMM').value=p.sizeMM??'';$('sideRatio').value=p.sideRatio??1;$('manualLens').value=p.manualLens??'';
    recovery(p);
    $('objectAdd').disabled=$('objectCapture').disabled=p.views.length>=8;
    $('objectDepth').dataset.level='';
    $('objectLive').hidden=$('objectResult').hidden=true;
    if(p.fitIssue)fail(p.fitIssue,p.stopStep);
    else if(p.solid&&p.solid.revision===p.inputRevision)result(p);
    else state(0,p.views.length?'Ready to fit. Check the angle under each photo.':'Take a front photo first, then a side view for depth.');
  }
  const E=FitEvidence,Ref=FitReference;
  function button(label,fn){
    const b=text('button',label);b.onclick=fn;return b;
  }
  function recovery(p){
    const v=p.views.find(v=>v.id===p.badView),bar=$('fixActions');
    bar.hidden=!v;bar.replaceChildren();
    if(!v)return;
    if(p.square)bar.append(button('Mark square',()=>inspectSubject(v,'corners')));
    bar.append(button('Check subject',()=>inspectSubject(v)),button('Trace',()=>outline(v)),
      button('Retake',()=>host.retake(v)),button('Remove',()=>{
        const card=[...$('projectGallery').children].find(a=>a.dataset.id===v.id);
        card?.querySelector('.project-actions button:last-child')?.click();
      }));
  }
  function card(p,r){
    const el=$('evidenceCard'),s=r.evidence;
    el.replaceChildren();
    if(!s){el.append(text('p','Run again for separate check scores.'));return}
    const ready=FitDimensions.eligible(r);
    const lead=text('strong',r.dimensions?.status==='review'?'Draft · Check measurements':r.approved?'Approved fit':s.eligible?'Ready for review':'Draft · '+s.reason);
    el.append(lead,text('p',r.uncertain.length?'Overlap pending foreground review.':E.rows(s)),text('p',s.camera+' · '+s.depth+' · '+s.scale));
    const worst=p.views.find(v=>v.id===s.weakestID);
    const bad=p.views.find(v=>r.uncertain.includes(v.id));
    const line=text('div','');line.className='object-row';
    if(bad)line.append(button('Check '+bad.name,()=>inspectSubject(bad)));
    if(worst)line.append(button('Inspect pixels',()=>host.pixels(worst)));
    if(!r.approved&&ready)line.append(button('Approve fit',async()=>{
      if(p!==project()||r!==p.solid||p.inputRevision!==r.revision)return;
      const solid={...r,approved:true};
      if(await host.save({...p,solid})){p.solid=solid;card(p,solid);FitDimensions.mount('solidMeasures',p,solid,false,()=>card(p,solid))}
    }));
    if(!bad&&!r.approved&&!s.eligible&&p.views.length<8){
      const needsSide=s.fitCount<2||s.depth!=='Multiple directions';
      line.prepend(button(needsSide?'Add fit photo':'Add check photo',needsSide?()=>$('objectAdd').click():host.addCheck));
    }
    el.append(text('p',r.dimensions?.status==='review'?'Verify the physical scale and check the largest error before approval.':r.next),line);
    if(r.tip==='chair'&&!p.square)el.append(button('Try chair specialist',()=>$('changeRoute').click()));
  }
  function proposal(p,r){
    const g=r.suggestion;
    if(r.uncertain.length)return 'Review the yellow views before interpreting overlap.';
    if(r.evidence.eligible)return 'Compare the lowest-scoring overlay with your object before approval.';
    if(r.evidence.weakest<.75)return 'Inspect the weakest view. Confirm the subject and camera angle before adding photos.';
    if(p.views.length>=8)return 'Review the view roles or replace a redundant angle.';
    if(g.separation<10)return 'Reserve a different camera direction. Use a custom yaw between the current angles.';
    return (r.evidence.depth!=='Multiple directions'?'Next fit':'Next check')+' · '+g.angle+'°'+
      (g.disagreement>.02?' · competing shapes differ by '+pct(g.disagreement)+' here.':' · adds a different viewing direction.');
  }
  async function measure(v,p){
    const im=await host.loadImage(v.url),mask=await FitForeground.select(im,v,true,p.selectionMethod);
    if(!mask)throw Error('Cannot isolate '+v.name+'. Trace or retake this photo.');
    return {image:im,found:mask,...fit.measure(mask,v.angle??fit.angles[p.views.indexOf(v)],v.id),
      role:v.role,corners:v.corners,name:v.name};
  }
  function score(pieces,v){return v.pose?Ref.score(pieces,v):fit.project(pieces,v)}
  async function run(signal){
    const p=project();
    if(!p||active||FitLabProjectAI.busy())return;
    if(!validSettings())return;
    const token=active={cancelled:false},rev=p.inputRevision;
    const check=()=>{
      if(token.cancelled||signal?.aborted||active!==token||project()!==p||p.inputRevision!==rev)throw Error('Cancelled.');
    };
    let step=0,bad;
    const move=async(i,message)=>{
      check();step=i;state(i,message);
      await new Promise(resolve=>setTimeout(resolve,matchMedia('(prefers-reduced-motion: reduce)').matches?0:145));check();
    };
    busy(true);dispose();
    $('objectLog').replaceChildren();
    $('objectResult').hidden=$('fixActions').hidden=true;$('objectLive').hidden=false;
    $('objectScan').getContext('2d').clearRect(0,0,$('objectScan').width,$('objectScan').height);
    $('projectContent').scrollTop=0;
    delete p.fitIssue;delete p.badView;
    try{
      await move(0,'Checking photos and view angles…');
      const sources=p.views.filter(v=>v.origin!=='ai').sort((a,b)=>Number(a.role==='holdout')-Number(b.role==='holdout'));
      if(!sources.some(v=>v.role==='fit'))throw Error('Take or add a real fitting photo first.');
      const views=[],warnings=[],attempts=[],uncertain=[],trials=[],seen=new Set();
      for(const [i,source] of sources.entries()){
        bad=source.id;
        const hash=source.originalHash||source.url;
        if(seen.has(hash)){warnings.push('Duplicate '+source.name+' excluded.');bad=null;continue}
        seen.add(hash);
        await move(1,'Detecting outline '+(i+1)+' of '+sources.length+' · '+source.name);
        const v=await measure(source,p);check();
        if(!views.length&&v.angle!==0&&!p.square)throw Error('Set the first fitting photo to Front as the angle reference.');
        if(p.square&&!v.corners)throw Error('Mark the four square corners on '+v.name+'.');
        const f=v.found;
        if(f.cropped||f.suspect||(!source.approvedMask&&f.quality.hints.length)){
          uncertain.push(source.id);
          warnings.push(source.name+' · '+f.reasons.join(' ')+' Verify the blue area. Excluded from rating.');
        }else if(f.reasons.length)warnings.push(source.name+' · '+f.reasons.join(' '));
        draw($('objectScan'),v.image,v);
        views.push(v);bad=null;
      }
      const train=views.filter(v=>v.role==='fit');
      let calibration=null;
      if(p.square){
        calibration=Ref.calibrate(train,p.sideRatio,p.manualLens);
        for(const v of views){bad=v.id;v.pose=Ref.pose(v,calibration);bad=null}
        warnings.push('Square fit uses convex layers. Check gaps and hollow parts.');
      }else{
        if(!train.some(v=>Math.abs(v.s)>.99))warnings.push('No perpendicular fitting view. Depth is '+(p.objectDepth?'entered manually':'approximate')+'.');
        if(sources.length>1&&sources.some(v=>v.angle==null))warnings.push('Some angles follow photo order. Check the labels below.');
      }
      if(sources.length<p.views.length)warnings.push('AI concepts excluded.');
      const options=p.square?[['square',32],['square',64]]:fit.candidates(p.category,train);
      for(const [method,count] of options){
        if(method==='round'&&p.objectDepth)continue;
        await move(2,'Testing '+fit.labels[method].toLowerCase()+' · '+count+(count===1?' level…':' levels…'));
        try{
          let trial;
          if(p.square){
            const pieces=Ref.carve(train,calibration.side,count),mean=E.avg(train.map(v=>score(pieces,v).iou));
            trial={method,count,pieces,mean,merit:mean-.00008*pieces.length};
          }else trial=fit.fit(train,method,count,p.objectDepth);
          fit.parse(fit.grammar(trial.pieces));
          attempts.push({method,count,mean:trial.mean,parts:trial.pieces.length});
          trials.push(trial);
          $('objectLog').append(text('li',fit.labels[method]+' · '+pct(trial.mean)));
        }catch(error){attempts.push({method,count,error:error.message})}
      }
      const best=fit.choose(trials);
      if(!best)throw Error(attempts[0]?.error||'No usable geometry. Check outlines and angles.');
      await move(3,'Checking the exported geometry on fit and reserved photos…');
      if(best.mean<.38)throw Error('Overlap is below 38%. Check view order and retake cropped photos.');
      if(attempts.some(a=>a.error))warnings.push('Some approaches were unusable. See Methods and evidence.');
      const pieces=fit.parse(fit.grammar(best.pieces));
      const scores=views.map(v=>{
        const row=score(pieces,v);
        draw($('objectScan'),v.image,v,row);
        return {id:v.id,role:v.role,iou:row.iou,angle:row.angle,quality:v.found.quality,selection:v.found.method||'Contrast / manual',pose:v.pose,overlay:$('objectScan').toDataURL('image/png')};
      });
      const evidence=E.summary(scores,uncertain,p.square,p.sizeMM,p.objectDepth);
      if(calibration)evidence.camera=(p.manualLens?'Manual ':'Estimated ')+calibration.fov.toFixed(1)+'° vertical FOV';
      if(evidence.weakest<.75)warnings.push('Weak overlap. Check the cyan and orange differences.');
      if(!evidence.checkCount)warnings.push('No independent check. Reserve a separate view before approval.');
      else if(evidence.novel==null)warnings.push('The check direction repeats a fitting view.');
      await move(4,'Validating and saving the P3D object grammar…');
      const suggestion=E.suggest(views,[best,...trials.filter(t=>t!==best)]);
      if(suggestion.disagreement>.15&&!p.square)
        warnings.push('Different shapes match these photos. Take a '+suggestion.angle+'° check photo before trusting the shape.');
      const solid={...best,pieces,uncertain,id:crypto.randomUUID(),revision:rev,scores,warnings,attempts,evidence,
        suggestion,calibration,tip:E.hint(train[0]),manualDepth:!!p.objectDepth,heightMM:p.sizeMM||null};
      solid.next=proposal(p,solid);
      check();
      if(!await host.save({...p,solid}))throw Error('Storage full. Free space, then retry.');
      p.solid=solid;
      if(!p.sample&&!uncertain.length)FitCoach.record(p,scores,fit.labels[best.method],solid.id);
      return solid;
    }catch(error){
      if(project()===p&&active===token){
        p.fitIssue=error.message;p.badView=bad;p.stopStep=step;
        await host.save(p);
      }
    }finally{
      if(active===token){active=null;busy(false);if(project()===p)host.refresh()}
    }
  }
  function validSettings(){
    for(const id of ['objectDepth','sizeMM','sideRatio','manualLens']){
      const input=$(id);
      if(input.disabled||input.closest('[hidden]'))continue;
      if(!input.validity.valid||(id==='sideRatio'&&!input.value)){
        input.dataset.level='error';$('referenceOptions').open=true;fail('Correct the highlighted measurement.');return false;
      }
      input.dataset.level='';
    }
    return true;
  }
  for(const id of ['sizeMM','sideRatio','manualLens','useSquare'])$(id).onchange=()=>{
    const p=project();
    $('squareControls').hidden=!$('useSquare').checked;
    if(!validSettings())return;
    p.square=$('useSquare').checked;p.sideRatio=Number($('sideRatio').value)||1;
    p.manualLens=Number($('manualLens').value)||null;p.sizeMM=Number($('sizeMM').value)||null;
    host.edit(p);
  };


  $('objectRun').onclick=()=>run();
  $('objectStop').onclick=()=>{if(active){active.cancelled=true;FitForeground.close()}};
  const solid=()=>project().solid;
  function studio(pieces,motion=false){
    const p=project();
    FitLabStudio({name:p.name,mesh:fit.mesh(pieces),views:[],...host.motionOptions(p),openMotion:motion});
  }
  $('solidStudio').onclick=()=>studio(solid().pieces);
  $('solidMotion').onclick=()=>studio(solid().pieces,true);
  function save(ext,data){
    host.exportArtifact({name:'fitlab-'+(solid().approved?'approved':'draft')+'-r'+solid().revision+'.'+ext,data,type:ext==='json'?'application/json':'text/plain'});
  }
  function scaled(pieces){
    const k=(solid().heightMM||1000)/1000;
    return pieces.map(({low,high,polygon})=>({low:low*k,high:high*k,polygon:polygon.map(p=>p.map(x=>x*k))}));
  }
  function checked(pieces){
    const source=fit.grammar(scaled(pieces),solid().heightMM?'metres':'normalized height 1');
    const roundtrip=fit.parse(source);
    const obj=fit.obj(roundtrip),mesh=fit.mesh(roundtrip);
    const verts=obj.split('\n').filter(l=>l.startsWith('v ')),faces=obj.split('\n').filter(l=>l.startsWith('f '));
    if(verts.length!==mesh.vertices.length||faces.length!==mesh.triangles.length||
      verts.some((l,i)=>l.slice(2).split(' ').some((v,j)=>!Number.isFinite(+v)||Math.abs(+v-mesh.vertices[i][j])>1e-6))||
      faces.some(l=>l.slice(2).split(' ').some(k=>!Number.isInteger(+k)||k<1||k>verts.length)))throw Error('Invalid OBJ round trip.');
    return {source,obj};
  }
  function deliver(ext){
    try{const {source,obj}=checked(solid().pieces);save(ext,ext==='obj'?obj:source)}
    catch(e){host.notify('Export stopped. Check the object size. '+e.message)}
  }
  $('objectP3D').onclick=()=>deliver('p3d');
  $('objectOBJ').onclick=()=>deliver('obj');
  $('objectReport').onclick=()=>{
    const {scores,pieces,...rest}=solid();
    const inputs=project().views.map(({id,name,originalHash,angle,role,corners,outline,seeds,approvedMask})=>
      ({id,name,originalHash,angle,role,corners,outline,seeds,approvedMask}));
    save('json',JSON.stringify({...rest,inputs,approved:!!rest.approved,units:rest.heightMM?'metres':'relative height',solidCount:pieces.length,scores:scores.map(({overlay,...s})=>s)},null,2));
  };
  $('solidEdit').onclick=()=>{
    const p=project(),r=solid();
    $('solidText').value=p.objectDraft?.id===r.id?p.objectDraft.source:fit.grammar(r.pieces);
    $('solidError').textContent='';$('objectEditor').showModal();auditDraft();
  };
  let draftTimer,sequence=0;
  async function auditDraft(){
    const seq=++sequence,p=project(),source=$('solidText').value;
    try{
      const pieces=fit.parse(source),scores=[];
      for(const s of p.solid.scores){
        const v=await measure(p.views.find(x=>x.id===s.id),p);
        if(sequence!==seq)return;
        v.pose=s.pose;scores.push({...s,iou:score(pieces,v).iou});
      }
      if(seq===sequence)$('draftScore').textContent='Edited projection · '+E.rows(E.summary(scores))+' · normalized coordinates';
    }catch{if(seq===sequence)$('draftScore').textContent='Draft unverified. Check grammar.'}
  }
  $('solidText').oninput=()=>{++sequence;clearTimeout(draftTimer);draftTimer=setTimeout(auditDraft,250)};
  $('solidClose').onclick=()=>$('objectEditor').close();
  $('solidRestore').onclick=()=>{$('solidText').value=fit.grammar(solid().pieces);$('solidError').textContent='';auditDraft()};
  for(const id of ['solidSave','solidShow','solidExport'])$(id).onclick=async()=>{
    const p=project(),source=$('solidText').value,issue=$('solidError');
    try{
      const pieces=fit.parse(source);
      issue.dataset.level='';issue.textContent='';
      if(id==='solidExport')host.exportArtifact({name:'fitlab-edited-draft.p3d',data:checked(pieces).source,type:'text/plain'});
      else if(id==='solidShow')studio(pieces);
      else{
        const objectDraft={id:p.solid.id,source};
        if(!await host.save({...p,objectDraft}))throw Error('Draft could not be saved.');
        p.objectDraft=objectDraft;issue.textContent='Saved separately from the fitted result.';
      }
    }catch(e){issue.dataset.level='error';issue.textContent=e.message}
  };
  window.ObjectFlow={outline,run,render,leave,fail,busy:()=>!!active};
})();
