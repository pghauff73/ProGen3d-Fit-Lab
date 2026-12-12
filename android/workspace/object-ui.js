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
    for(const id of ['objectAdd','objectCapture','objectType','objectDepth','projectAuto','projectName'])$(id).disabled=on;
    $('projectGallery').inert=on;
    $('fieldGallery').disabled=on||!project()?.views.length;
    $('fitAvatar').classList.toggle('busy',on);
  }
  function dispose(){
    viewer?.dispose();viewer=null;
  }
  function leave(){
    if(active){active.cancelled=true;active=null}
    busy(false);dispose();
  }
  function outlineMask(image,points){
    const scale=224/Math.max(image.naturalWidth,image.naturalHeight);
    const c=document.createElement('canvas');
    const w=c.width=Math.max(1,Math.round(image.naturalWidth*scale));
    const h=c.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const g=c.getContext('2d');
    g.beginPath();
    for(const [x,y] of points)g.lineTo(x*w,y*h);
    g.closePath();g.fill();
    const rgba=g.getImageData(0,0,w,h).data;
    const mask=Uint8Array.from({length:w*h},(_,i)=>rgba[i*4+3]>127?1:0);
    return {w,h,mask};
  }
  async function outline(v){
    const p=project(),dialog=$('outlineDialog'),canvas=$('outlineCanvas');
    let image;
    try{image=await host.loadImage(v.url)}catch{return fail('Image could not be decoded. Replace this view.',1)}
    if(project()!==p)return;
    const points=[...(v.manualOutline||[])];
    const ratio=Math.min(1,1000/Math.max(image.naturalWidth,image.naturalHeight));
    canvas.width=Math.round(image.naturalWidth*ratio);canvas.height=Math.round(image.naturalHeight*ratio);
    const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    function repaint(){
      ctx.drawImage(image,0,0,w,h);
      ctx.beginPath();
      for(const [x,y] of points)ctx.lineTo(x*w,y*h);
      if(points.length>=3)ctx.closePath();
      ctx.lineWidth=Math.max(w,h)/200;ctx.strokeStyle='#0237f4';ctx.fillStyle='#145fff42';ctx.fill();ctx.stroke();
      for(const [x,y] of points){
        ctx.fillStyle='white';ctx.beginPath();ctx.arc(x*w,y*h,ctx.lineWidth*1.5,0,2*Math.PI);ctx.fill();ctx.stroke();
      }
      $('outlineUse').disabled=points.length<3;
      $('outlineUndo').disabled=!points.length;
    }
    canvas.onclick=e=>{
      const r=canvas.getBoundingClientRect();
      points.push([(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]);repaint();
    };
    $('outlineUndo').onclick=()=>{points.pop();repaint()};
    $('outlineClear').onclick=()=>{points.length=0;repaint()};
    $('outlineUse').onclick=()=>{v.manualOutline=points;dialog.close();host.edit(p)};
    $('outlineAuto').onclick=()=>{delete v.manualOutline;dialog.close();host.edit(p)};
    $('outlineClose').onclick=()=>dialog.close();
    repaint();dialog.showModal();
  }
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
      figure.append(img,text('figcaption',s.angle+'° · '+(r.uncertain?.includes(s.id)?'Check':pct(s.iou))));
      if(s.iou<.75||r.uncertain?.includes(s.id))figure.dataset.level='warning';
      const action=text('button','Trace');action.onclick=()=>outline(p.views.find(v=>v.id===s.id));figure.append(action);
      $('projectionStrip').append(figure);
    }
    $('objectMethods').replaceChildren(text('p','Blue shows agreement, cyan missing volume and orange extra volume. Mean overlap uses the same outlines that built the model.'));
    for(const row of r.attempts)$('objectMethods').append(text('p',fit.labels[row.method]+' · '+row.count+' levels · '+(row.error||pct(row.mean)+' · '+row.parts+' solids')));
    $('objectMethods').append(text('p','Orthographic views are centered and scaled to a common height. Hidden cavities and absolute scale remain unknown.'));
    state(4,'Grammar ready · '+r.pieces.length+' solids · '+r.scores.length+(r.scores.length===1?' view':' views')+(r.warnings.length?' · Check warnings below.':''),r.warnings.length?'warning':'');
    try{preview(r.pieces)}catch{fail('WebGL 2 preview unavailable. Grammar and OBJ are still available.',4)}
  }
  function render(p){
    if(active)return;
    dispose();busy(false);$('objectType').value=p.category;$('objectDepth').value=p.objectDepth??'';
    $('objectDepth').disabled=p.category==='round';
    $('objectAdd').disabled=$('objectCapture').disabled=p.views.length>=8;
    $('objectDepth').dataset.level='';
    $('objectLive').hidden=$('objectResult').hidden=true;
    if(p.fitIssue)fail(p.fitIssue,p.stopStep);
    else if(p.solid&&p.solid.revision===p.inputRevision)result(p);
    else state(0,p.views.length?'Ready to fit. Check the angle under each photo.':'Take a front photo first, then a side view for depth.');
  }
  async function run(signal){
    const p=project();
    if(!p||active||FitLabProjectAI.busy())return;
    if(!$('objectDepth').validity.valid){fail('Clear or correct the depth ratio.');return}
    const token=active={cancelled:false},rev=p.inputRevision;
    const check=()=>{
      if(token.cancelled||signal?.aborted||active!==token||project()!==p||p.inputRevision!==rev)throw Error('Cancelled.');
    };
    let step=0,bad;
    const move=async(i,message)=>{
      check();step=i;state(i,message);
      await new Promise(resolve=>setTimeout(resolve,matchMedia('(prefers-reduced-motion: reduce)').matches?0:190));check();
    };
    busy(true);dispose();
    $('objectLog').replaceChildren();
    $('objectResult').hidden=true;$('objectLive').hidden=false;
    $('objectScan').getContext('2d').clearRect(0,0,$('objectScan').width,$('objectScan').height);
    $('projectContent').scrollTop=0;
    delete p.fitIssue;delete p.badView;
    try{
      await move(0,'Checking photos and view angles…');
      const sources=p.views.filter(v=>v.role==='fit'&&v.origin!=='ai');
      if(!sources.length)throw Error('Take or add a real object photo first.');
      const views=[],images=[],warnings=[],attempts=[],uncertain=[];
      const seen=new Set();
      for(const [i,source] of sources.entries()){
        bad=source.id;
        if(source.originalHash&&seen.has(source.originalHash)){
          warnings.push('Duplicate view '+(i+1)+' excluded.');continue;
        }
        seen.add(source.originalHash);
        await move(1,'Detecting outline '+(i+1)+' of '+sources.length+' · '+source.name);
        const image=await host.loadImage(source.url);check();
        const found=source.manualOutline?outlineMask(image,source.manualOutline):FitLabAutoMask(image,{general:true});
        if(!found)throw Error('Cannot isolate '+source.name+'. Trace the outline below or retake against a plain background.');
        const v=fit.measure(found,source.angle??fit.angles[p.views.indexOf(source)],source.id);
        if(!views.length&&v.angle!==0)throw Error('Set the first real photo to Front as the angle reference.');
        const cropped=v.left<2||v.top<2||v.bottom>=v.h-2||v.right>=v.w-2;
        if(!source.manualOutline&&(cropped||found.noise>44||found.coverage<.06)){
          uncertain.push(source.id);
          warnings.push('View '+(i+1)+' · '+(cropped?'Cropped outline.':'Uncertain foreground.')+' Check that the blue area covers the whole object. Use Trace below. Excluded from rating.');
        }
        if(found.filled>v.height*.25)warnings.push('Small enclosed gaps filled on view '+(i+1)+'. Check for real openings.');
        draw($('objectScan'),image,v);
        views.push(v);images.push(image);bad=null;
      }
      if(!views.some(v=>Math.abs(v.s)>.99))warnings.push('No side view. Depth is '+(p.objectDepth?'entered manually':'assumed')+'. Add a view at ±90°.');
      if(views.length>1&&sources.some(v=>v.angle==null))warnings.push('Angles follow photo order. Check the labels below.');
      if(sources.length<p.views.length)warnings.push('AI concepts and holdouts were excluded from this fit.');
      let best=null;
      for(const [method,count] of fit.candidates(p.category)){
        if(method==='round'&&p.objectDepth)continue;
        await move(2,'Testing '+fit.labels[method].toLowerCase()+' · '+count+(count===1?' level…':' levels…'));
        try{
          const trial=fit.fit(views,method,count,p.objectDepth);
          attempts.push({method,count,mean:trial.mean,parts:trial.pieces.length});
          if(!best||trial.merit>best.merit)best=trial;
          $('objectLog').append(text('li',fit.labels[method]+' · '+pct(trial.mean)));
        }catch(error){attempts.push({method,count,error:error.message})}
      }
      if(!best)throw Error(attempts[0]?.error||'No usable geometry. Check outlines and angles.');
      await move(3,'Checking the projected grammar against each outline…');
      if(best.mean<.38)throw Error('Overlap is below 38%. Check the view order and retake any cropped photos.');
      if(attempts.some(a=>a.error))warnings.push('Some approaches were unusable. See Methods and evidence.');
      if(best.scores.some(s=>s.iou<.75))warnings.push('Weak overlap. Review cyan and orange differences before export.');
      const scores=best.scores.map((row,i)=>{
        draw($('objectScan'),images[i],views[i],row);
        return {id:row.id,iou:row.iou,angle:row.angle,overlay:$('objectScan').toDataURL('image/png')};
      });
      await move(4,'Validating and saving the P3D object grammar…');
      fit.parse(fit.grammar(best.pieces));
      const solid={...best,uncertain,id:crypto.randomUUID(),revision:rev,scores,warnings,attempts};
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
  $('objectRun').onclick=()=>run();
  $('objectStop').onclick=()=>{if(active)active.cancelled=true};
  const solid=()=>project().solid;
  function studio(pieces,motion=false){
    const p=project();
    FitLabStudio({name:p.name,mesh:fit.mesh(pieces),views:[],...host.motionOptions(p),openMotion:motion});
  }
  $('solidStudio').onclick=()=>studio(solid().pieces);
  $('solidMotion').onclick=()=>studio(solid().pieces,true);
  function save(ext,data){
    host.exportArtifact({name:'fitlab-object.'+ext,data,type:ext==='json'?'application/json':'text/plain'});
  }
  $('objectP3D').onclick=()=>save('p3d',fit.grammar(solid().pieces));
  $('objectOBJ').onclick=()=>save('obj',fit.obj(solid().pieces));
  $('objectReport').onclick=()=>{
    const {scores,pieces,...rest}=solid();
    save('json',JSON.stringify({...rest,solidCount:pieces.length,scores:scores.map(({overlay,...s})=>s)},null,2));
  };
  $('solidEdit').onclick=()=>{
    const p=project(),r=solid();
    $('solidText').value=p.objectDraft?.id===r.id?p.objectDraft.source:fit.grammar(r.pieces);
    $('solidError').textContent='';$('objectEditor').showModal();
  };
  $('solidClose').onclick=()=>$('objectEditor').close();
  $('solidRestore').onclick=()=>{$('solidText').value=fit.grammar(solid().pieces);$('solidError').textContent=''};
  for(const id of ['solidSave','solidShow','solidExport'])$(id).onclick=async()=>{
    const p=project(),source=$('solidText').value,issue=$('solidError');
    try{
      const pieces=fit.parse(source);
      issue.dataset.level='';issue.textContent='';
      if(id==='solidExport')save('p3d',source);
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
