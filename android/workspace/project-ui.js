(() => {
  'use strict';
  const $=id=>document.getElementById(id),app=$('projectApp'),chair=window.FitLabChair,store=window.FitLabStore;
  const session={project:null,items:[],page:'projects',view:null,mode:'photo',marker:'outline',cursor:null,evidence:'warnings',textureTab:'sources',neighborSelection:null};
  const images=new Map(), jobs={preparing:null,worker:null,audit:null,extraction:null};
  let viewer=null,meshKey='',drawCounter=0,openImport=null,noticeTimer=0,comparison=null,pendingTextureUndo=null;
  const general=p=>!!p?.category&&p.category!=='chair';
  const newPhotoProject=()=>{
    const category=$('startType').value,project=createProject(category==='chair'?'Untitled chair':'Untitled object');
    return Object.assign(project,{category,automatic:$('startAuto').checked});
  };
  const names=['Front','Front left','Left','Rear left','Rear','Front right'];
  const defaultOrbit=index=>({yaw:chair.presetYaw[index%6],pitch:14,distance:1.72,target:.46});
  const transformDefault=()=>({u:0,v:0,width:1,height:1,angle:0,repeat:false});
  const fieldNames={width:'Seat width',depth:'Seat depth',seatHeight:'Seat height',thickness:'Seat thickness',
    backWidth:'Back width',backHeight:'Back height',backTilt:'Back tilt (°)',legWidth:'Leg width',
    insetX:'Leg inset X',insetZ:'Leg inset Z',rake:'Leg rake',taper:'Foot taper'};
  const e=(tag,content,klass)=>{
    const element=document.createElement(tag);
    if(content!=null)element.textContent=content;
    if(klass)element.className=klass;
    return element;
  };
  function button(label,action,klass){
    const node=e('button',label,klass);node.type='button';node.onclick=action;return node;
  }
  const hidden=(id,condition)=>$(id).hidden=Boolean(condition);
  const viewPhoto=()=>session.project?.views.find(view=>view.id===session.view);
  const patchView=photo=>session.project.patch.views[photo.id]||
    (session.project.patch.views[photo.id]={anchors:[],outline:[],occlusion:[],included:false});
  const units=p=>p.scaleMM?'metres':'relative units';
  const modelScale=(p,params=p.params)=>p.scaleMM?p.scaleMM/1000/params.width:1;
  const modelLength=(p,param)=>chair.geometry(param,modelScale(p,param));
  const acceptedMesh=()=>{
    const p=session.project,r=p.accepted,mesh=chair.geometry(r.params,r.scale);
    mesh.backTilt=r.params.backTilt;
    return mesh;
  };
  const currentGeometry=()=>{
    const p=session.project,mesh=modelLength(p,p.params);
    mesh.backTilt=p.params.backTilt;return mesh;
  };
  const format=(value,digits=3)=>Number.isFinite(value)?value.toFixed(digits):'Unavailable';
  const percent=value=>Number.isFinite(value)?(value*100).toFixed(1)+'%':'Unavailable';
  const roleText=role=>role==='holdout'?'Holdout':'Fit';
  const stale=p=>p.accepted&&p.accepted.inputRevision!==p.inputRevision;
  function notify(text){
    const node=$('projectStatus');node.textContent=text;node.hidden=false;
    clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>node.hidden=true,4900);
  }
  function event(message,amber=false){
    const arrow=e('span','➜',amber?'arrow amber':'arrow');arrow.setAttribute('aria-hidden','true');
    $('projectEvent').replaceChildren(arrow,document.createTextNode(message));
  }
  function loadImage(url){
    if(!images.has(url)){
      const image=new Image();
      image.src=url;
      const ready=image.decode().then(()=>image).catch(error=>{images.delete(url);throw error;});
      images.set(url,ready);
    }
    return images.get(url);
  }
  function imageNode(view){
    const img=e('img');img.alt=view.name;img.src=view.url;return img;
  }
  function remember(project=session.project){
    if(!project)return Promise.resolve(false);
    project.updated=Date.now();
    return store.put(project).then(()=>true).catch(()=>{
      notify('Project storage is unavailable or full. This edit was not saved.');
      return false;
    });
  }
  function changed(){
    session.project.inputRevision++;delete session.project.fitIssue;
    if(jobs.preparing||jobs.worker||jobs.audit||jobs.extraction)cancelJob('Input changed. The previous accepted result is kept.');
    return remember();
  }
  function photoItem(entry,index,extra={}){
    return {id:crypto.randomUUID(),name:entry.name||names[index%6],url:entry.url,
      originalFile:entry.originalFile||null,originalHash:entry.originalHash||null,originalBytes:entry.originalBytes||null,
      orientation:entry.orientation||1,sourceWidth:entry.sourceWidth||null,sourceHeight:entry.sourceHeight||null,
      previewWidth:entry.previewWidth||null,previewHeight:entry.previewHeight||null,
      role:'fit',orbit:defaultOrbit(index),outline:[],occlusion:[],landmarks:[],...extra};
  }
  function createProject(name='Untitled chair'){
    return {id:crypto.randomUUID(),schema:1,name,updated:Date.now(),inputRevision:0,fov:40,scaleMM:null,
      refine:false,params:chair.parameters(),views:[],accepted:null,
      patch:{id:crypto.randomUUID(),face:'back-front',referenceId:null,views:{},fit:null,texture:null,locked:false,
        adjacencyThreshold:.005,transform:transformDefault()}};
  }
  function closeViewer(){
    viewer?.dispose();viewer=null;meshKey='';drawCounter++;
  }
  async function loadProjects(){
    try{session.items=(await store.list()).sort((a,b)=>b.updated-a.updated);}
    catch{session.items=[];notify('Saved projects are unavailable.');}
    renderProjects();
  }
  function library(active){
    for(const id of ['startPane','homeTools','homeMore'])hidden(id,active);
    $('projectListScreen').classList.toggle('library-only',active);
    $('dockHome').setAttribute('aria-pressed',String(!active));
    $('dockProjects').setAttribute('aria-pressed',String(active));
    $('projectContent').scrollTop=0;
  }
  $('dockHome').onclick=()=>library(false);
  $('dockProjects').onclick=()=>library(true);
  function renderProjects(){
    app.dataset.object='no';window.ObjectFlow?.leave();window.FitCoach?.clearStatus();
    app.dataset.screen='home';hidden('mainDock',false);hidden('resultDock',true);
    if(!$('sampleThumb').hasAttribute('src'))$('sampleThumb').src=previewFixture().views[1].url;
    library(false);
    $('projectTitle').textContent='Projects';hidden('projectHome',true);
    hidden('projectListScreen',false);hidden('projectEditorScreen',true);
    const cards=$('projectCards');cards.replaceChildren();
    if(!session.items.length){cards.append(e('p','Start a new project or open the bundled sample.','project-micro'));return;}
    for(const project of session.items){
      const card=e('article',null,'project-card'),thumbnail=project.views[0];
      if(thumbnail)card.append(imageNode(thumbnail));
      const description=e('div');description.append(e('h2',project.name),e('p',project.views.length+' photos · '+(
        general(project)?(project.solid?.revision===project.inputRevision?FitLabObject.labels[project.solid.method]+' · '+(project.solid.uncertain?.length?'Review outline':project.solid.approved?'Approved':'Draft'):'Object draft'):project.accepted?(stale(project)?'Inputs changed':'Revision '+project.accepted.number):'Draft')));card.append(description);
      const actions=e('div',null,'project-actions');
      actions.append(button('Open',()=>openProject(project)),button('Delete',async()=>{
        if(!confirm('Delete '+project.name+' from this device?'))return;
        try{await store.remove(project.id);await loadProjects();}catch{notify('Project could not be deleted.');}
      }));
      card.append(actions);cards.append(card);
    }
  }
  function openProject(project){
    closeViewer();images.clear();comparison=null;
    session.project=project;session.view=project.views[0]?.id??null;session.evidence='warnings';
    $('productionReport').open=false;
    showPage(displayedResult(project)?'result':'photos');
  }
  function showPage(page){
    if(!session.project)return;
    app.dataset.object=general(session.project)?'yes':'no';
    if(general(session.project))page='photos';
    hidden('objectFlow',!general(session.project));
    session.page=page;app.dataset.screen=page;
    hidden('mainDock',true);hidden('resultDock',page!=='result');
    session.mode=page==='result'?'mesh':page==='review'?'overlay':'photo';
    session.marker=page==='patch'?'anchors':'outline';session.cursor=null;
    hidden('projectListScreen',true);hidden('projectEditorScreen',false);hidden('projectHome',false);
    hidden('projectPhotos',page!=='photos');hidden('projectWork',page==='photos');
    hidden('projectReviewTools',page!=='review');hidden('projectResultTools',page!=='result');hidden('projectPatchTools',page!=='patch');
    hidden('projectViewTools',page==='patch');
    for(const node of app.querySelectorAll('[data-page]'))node.setAttribute('aria-pressed',String(node.dataset.page===page));
    const p=session.project;
    $('projectTitle').textContent=p.name;
    $('projectContent').scrollTop=0;
    if(page==='photos'){closeViewer();renderGallery();}
    else renderWork();
  }
  function renderGallery(){
    const p=session.project;
    guide();$('projectName').value=p.name;
    $('projectAuto').checked=!!p.automatic;
    $('selectionMethod').value=p.selectionMethod||'auto';
    $('precisionRow').hidden=general(p);
    $('usePrecision').checked=p.precision!==false;
    $('viewsHint').textContent=general(p)?'Keep the object upright. Use front, right, rear, left, then diagonals. Change the angles below if needed.':'Keep the seat, back and feet visible.';
    if(general(p))window.ObjectFlow?.render(p);
    $('projectAdd').disabled=p.views.length>=8||Boolean(openImport);
    $('curveProject').disabled=p.views.filter(v=>v.role==='fit').length<2;
    $('fieldGallery').disabled=$('projectReview').disabled=!p.views.length;
    $('changeRoute').hidden=!!p.sample;
    $('changeRoute').textContent=general(p)?'Use chair specialist':'Use general fitter';
    $('addCheck').disabled=!!openImport||p.views.length>=8||!p.views.length||ObjectFlow.busy();
    $('changeRoute').disabled=!!openImport||ObjectFlow.busy();
    const cards=$('projectGallery');
    cards.replaceChildren();
    for(const [index,view] of p.views.entries()){
      const card=e('article',null,'project-card');
      card.dataset.id=view.id;
      card.append(imageNode(view),e('strong',view.name),e('p',roleText(view.role)+(view.origin==='ai'?' · AI-generated':view.originalHash?' · Original retained':' · Preview source')));
      const actions=e('div',null,'project-actions');
      if(general(p)){
        const angle=e('select');angle.setAttribute('aria-label','View '+(index+1)+' orientation');
        const labels=['Front','Right','Rear','Left','Front right','Rear right','Rear left','Front left'];
        FitLabObject.angles.forEach((a,i)=>angle.add(new Option(labels[i]+' · '+a+'°',a)));
        angle.value=view.angle??FitLabObject.angles[index];
        angle.onchange=()=>{view.angle=Number(angle.value);objectChange(p)};
        const yaw=e('input');yaw.type='number';yaw.step='any';yaw.min=-180;yaw.max=180;
        yaw.setAttribute('aria-label','View '+(index+1)+' yaw in degrees');
        yaw.value=view.angle??FitLabObject.angles[index];yaw.disabled=index===0;
        yaw.onchange=()=>{
          if(yaw.value===''||!yaw.validity.valid){yaw.value=view.angle??FitLabObject.angles[index];return}
          view.angle=Number(yaw.value);objectChange(p);
        };
        angle.disabled=!!p.square;
        if(!p.square)card.append(angle,yaw);
        if(p.square)card.append(button(view.corners?'Edit square':'Mark square',()=>inspectSubject(view,'corners')));
        if(p.solid?.revision===p.inputRevision&&p.solid?.uncertain?.includes(view.id))card.dataset.level='warning';
      }
      if(!p.sample&&view.origin!=='ai'){
        const role=e('select');
        role.setAttribute('aria-label','View '+(index+1)+' role');
        role.add(new Option('Fit model','fit'));role.add(new Option('Check only','holdout'));
        role.value=view.role;role.disabled=general(p)&&index===0&&view.role==='fit';
        role.onchange=()=>{view.role=role.value;revise(p,view)};
        card.append(role,button('Check subject',()=>inspectSubject(view)),button('Trace outline',()=>inspectSubject(view,'trace')));
      }
      const review=button(general(p)?'Pixels':'Review',()=>{session.view=view.id;if(general(p))$('fieldGallery').click();else showPage('review')});
      const up=button('↑',()=>{if(general(p)&&index===1&&view.role!=='fit'){notify('Use a Fit photo as the front view.');return}p.views.splice(index,1);p.views.splice(index-1,0,view);if(general(p))objectChange(p);else{remember();renderGallery()}});
      up.setAttribute('aria-label','Move '+view.name+' earlier');up.disabled=index===0;
      actions.append(review,up,button('Remove',()=>{
        p.views=p.views.filter(item=>item.id!==view.id);
        if(session.view===view.id)session.view=p.views[0]?.id??null;
        invalidatePatch(view.id,true);if(session.view===view.id)session.view=p.views[0]?.id??null;
        if(general(p))objectChange(p);else{changed();renderGallery()}
      }));
      if(p.badView===view.id){card.dataset.level='error';card.append(e('p','Trace, retake or remove this view.'))}
      card.append(actions);cards.append(card);
    }
  }
  function invalidatePatch(id,remove=false){
    const patch=session.project.patch;
    if(remove){delete patch.views[id];if(patch.referenceId===id)patch.referenceId=null;}
    patch.fit=null;comparison=null;
    if(patch.texture&&!patch.texture.imported){patch.texture=null;patch.locked=false;patch.acceptedTransform=null;}
  }
  async function objectChange(p){
    window.ObjectFlow.leave();delete p.badView;delete p.fitIssue;
    const ok=await changed();
    if(session.project!==p)return;
    renderGallery();
    if(!ok)ObjectFlow.fail('Project storage full. Free space before retrying.');
    else if(p.automatic&&p.views.length)ObjectFlow.run();
  }
  function addPhoto(entry,importer){
    const p=importer.project;
    if(p.views.length>=8&&!importer.replace){importer.skipped++;return;}
    const old=importer.replace;
    if(old){
      const idx=p.views.indexOf(old);
      if(idx<0||importer.added){importer.skipped++;return}
      const item=photoItem(entry,idx,{role:old.role,orbit:old.orbit,angle:old.angle});
      invalidatePatch(old.id,true);p.views[idx]=item;session.view=item.id;
    }else{
      const view=photoItem(entry,p.views.length);
      if(importer.check){
        if(importer.added){importer.skipped++;return}
        view.role='holdout';
        if(general(p))view.angle=importer.angle??45;
        else view.orbit.yaw=importer.angle??45;
      }
      p.views.push(view);
    }
    session.view??=p.views[0].id;
    importer.added++;
  }
  window.FitLabProjectPhoto=entry=>{
    if(openImport?.kind==='photos')addPhoto(entry,openImport);
    else if(openImport?.kind==='texture'&&!openImport.entry)openImport.entry=entry;
  };
  window.FitLabProjectImportDone=async (message,failed)=>{
    const importer=openImport;openImport=null;
    if(!importer||session.project!==importer.project)return;
    const skipped=(failed||0)+importer.skipped;
    if(importer.kind==='photos'){
      const p=importer.project;
      if(importer.added)delete p.badView;
      const saved=!importer.added||await changed();
      if(session.project!==p)return;
      renderGallery();
      if(!saved||skipped){
        const issue=!saved?'Project storage full. Free space before retrying.':message||skipped+' images skipped. Check file type, size and the eight-view limit, then retry.';
        if(general(p))ObjectFlow.fail(issue);else failFit(issue);
        return;
      }
      if(importer.added&&p.automatic){
        if(general(p))ObjectFlow.run();
        else if(p.views.filter(v=>v.role==='fit').length>=2)runFit(true);
        else window.FitCoach?.announce('Add a side view to start the chair fit.','warning');
      }else notify(message||importer.added+' photos added');
    }else{
      if(!importer.entry){
        const text=message||'Could not import the texture.';
        $('projectTextureStatus').textContent=text;return;
      }
      try{
        const image=await loadImage(importer.entry.url),texture=FitLabTexture.importTexture(image);
        if(session.project!==importer.project)return;
        Object.assign(texture,{originalHash:importer.entry.originalHash||null,originalName:importer.entry.name});
        setNewTexture(texture);
      }catch{$('projectTextureStatus').textContent='Could not decode the texture.';}
    }
  };
  function startImport(kind,camera=false,extra={}){
    if(openImport)return;
    if(kind==='photos'&&!extra.replace&&session.project.views.length>=8){notify('Remove a view before adding another.');return}
    if(general(session.project))ObjectFlow.leave();
    openImport={kind,...extra,project:session.project,added:0,skipped:0,entry:null};
    if(window.FitLabPatchPhotos?.pickProject){
      if(!(camera?window.FitLabPatchPhotos.camera():window.FitLabPatchPhotos.pickProject()))window.FitLabProjectImportDone('Picker already open.',0);
    }else{
      if(camera&&navigator.mediaDevices?.getUserMedia&&!navigator.maxTouchPoints){
        FitLabBrowserCamera();
        return;
      }
      const field=$('projectFiles');field.multiple=!camera&&!extra.check&&kind==='photos';
      if(camera)field.setAttribute('capture','environment');else field.removeAttribute('capture');
      if(kind==='photos')$('projectPhotos').append(field);
      // Open the chooser while the user activation is still current.
      if(kind==='texture')$('projectTextureDialog').append(field);
      field.click();
    }
    if(kind==='photos')renderGallery();
  }
  $('projectFiles').addEventListener('cancel',()=>window.FitLabProjectImportDone('Photo selection cancelled.',0));
  $('projectFiles').onchange=async eventObject=>{
    const items=Array.from(eventObject.target.files),importer=openImport;
    eventObject.target.value='';
    if(!importer)return;
    let failed=0;
    for(const file of items.slice(0,importer.kind==='photos'?8:1)){
      if(openImport!==importer)break;
      if(file.size>40_000_000){failed++;continue;}
      const objectURL=URL.createObjectURL(file);
      try{
        const image=new Image();image.src=objectURL;await image.decode();
        const canvas=document.createElement('canvas'),ratio=Math.min(1,1200/Math.max(image.naturalHeight,image.naturalWidth));
        canvas.width=Math.round(image.naturalWidth*ratio);canvas.height=Math.round(image.naturalHeight*ratio);
        const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
        const originalHash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
        window.FitLabProjectPhoto({name:file.name,originalHash,originalFile:file,url:canvas.toDataURL('image/jpeg',.86),sourceWidth:image.naturalWidth,sourceHeight:image.naturalHeight,
          previewWidth:canvas.width,previewHeight:canvas.height});
      }catch{failed++;}finally{URL.revokeObjectURL(objectURL);}
    }
    await window.FitLabProjectImportDone('',failed+Math.max(0,items.length-(importer.kind==='photos'?8:1)));
  };
  function setJob(text,total=null){
    $('projectJobText').textContent=text;hidden('projectJob',false);
    const progress=$('projectProgress');
    if(total){progress.max=total;progress.value=0;}else progress.removeAttribute('value');
  }
  function cancelJob(reason='Cancelled. The previous accepted result is kept.'){
    if(jobs.preparing)FitForeground.close();
    jobs.preparing=null;jobs.worker?.terminate();jobs.worker=null;
    jobs.audit=null;
    if(jobs.extraction)jobs.extraction.cancelled=true;
    jobs.extraction=null;
    hidden('projectJob',true);notify(reason);guide();
    hidden('projectValidateTexture',false);
  }
  async function toProjects(){
    if(jobs.preparing||jobs.worker||jobs.audit||jobs.extraction)cancelJob();
    window.ObjectFlow?.leave();openImport=null;session.project=null;session.page='projects';session.view=null;comparison=null;
    closeViewer();images.clear();await loadProjects();
  }
  function poseFor(view,accepted=false){
    const p=session.project;
    if(accepted&&p.accepted.poses[view.id])return p.accepted.poses[view.id];
    return chair.cameraFromOrbit(view.orbit,modelScale(p));
  }
  function previewFixture(){
    const p=createProject('Oak dining chair · sample');p.sample=true;
    const truth={...chair.defaults,width:.54,depth:.51,seatHeight:.48,backWidth:.47,backHeight:.44,legWidth:.05,rake:.038};
    const mesh=chair.geometry(truth),fov=40;
    for(const [index,label] of ['Front','Front left','Side','Front right holdout','Rear holdout'].entries()){
      const orbit={...defaultOrbit(index),yaw:[0,-44,-87,35,151][index]},camera=chair.cameraFromOrbit(orbit);
      const w=256,h=300,{ids,normals}=chair.raster(mesh,camera,fov,w,h,true);
      const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d'),image=ctx.createImageData(w,h);
      for(let i=0;i<ids.length;i++){
        const x=i%w,y=Math.floor(i/w),base=i*4;
        const cos=Math.max(0,normals[i*3]*-.32+normals[i*3+1]*.59+normals[i*3+2]*.72);
        const grain=(Math.sin(x*.51+Math.sin(y*.058)*3)+Math.cos(x*.16))*4;
        const value=.55+.45*cos;
        const colour=ids[i]?[(196+grain)*value,(136+grain)*value,(86+grain)*value]
          :[211-y*.13,224-y*.12,235-y*.11];
        image.data.set([...colour,255],base);
      }
      ctx.putImageData(image,0,0);
      const photoURL=canvas.toDataURL('image/jpeg',.86);
      for(let i=0;i<ids.length;i++){const v=ids[i]?255:0;image.data.set([v,v,v,255],i*4);}
      ctx.putImageData(image,0,0);
      p.views.push(photoItem({name:label,url:photoURL},index,{
        orbit,role:index>=3?'holdout':'fit',fixtureMask:canvas.toDataURL('image/png'),
        sourceWidth:w,sourceHeight:h,previewWidth:w,previewHeight:h,origin:'generated'
      }));
    }
    // Project one physical backrest region into two fit photos and a separate
    // same-face holdout. These annotations exercise the texture workflow.
    mesh.backTilt=truth.backTilt;
    const frame=FitLabTexture.placement(mesh,{face:'back-front',texture:{png:''},transform:transformDefault()},1,null);
    for(const index of [0,1,3]){
      const view=p.views[index],project=chair.makeProjector(chair.cameraFromOrbit(view.orbit),fov,256,300);
      const corners=[[-.3,-.3],[.3,-.3],[.3,.3],[-.3,.3]].map(([u,v])=>{
        const point=frame.origin.map((value,axis)=>value+u*frame.patch_width*frame.axis_u[axis]
          +v*frame.patch_height*frame.axis_v[axis]);
        const pixel=project(point);
        return {x:pixel.x/256,y:pixel.y/300};
      });
      p.patch.views[view.id]={anchors:corners,outline:corners.map(point=>({...point})),occlusion:[],included:true};
    }
    p.patch.referenceId=p.views[0].id;
    p.measuredFixture={params:truth,fov};
    return p;
  }
  $('projectHome').onclick=toProjects;
  $('projectStudies').onclick=()=>{
    closeViewer();app.hidden=true;$('projectReturn').hidden=false;
  };
  $('projectReturn').onclick=()=>{
    app.hidden=false;$('projectReturn').hidden=true;
    if(session.project&&session.page!=='photos')renderWork();
  };
  $('quickPhotos').onclick=()=>{openProject(newPhotoProject());startImport('photos')};
  $('quickCamera').onclick=()=>{openProject(newPhotoProject());startImport('photos',true)};
  $('objectCapture').onclick=$('projectCamera').onclick=()=>startImport('photos',true);
  $('objectAdd').onclick=()=>startImport('photos');
  $('modelNotices').onclick=()=>exportArtifact({name:'Fit-Lab-offline-licences.txt',data:FitLabAssets.foreground.notices,type:'text/plain'});
  $('usePrecision').onchange=()=>{
    const p=session.project;p.precision=$('usePrecision').checked;revise(p);
  };
  $('selectionMethod').onchange=()=>{
    const p=session.project;p.selectionMethod=$('selectionMethod').value;revise(p);
  };
  $('projectAuto').onchange=()=>{session.project.automatic=$('projectAuto').checked;remember()};
  async function revise(p,v){
    if(p!==session.project)return;
    delete p.badView;
    if(v)invalidatePatch(v.id);
    if(general(p))return objectChange(p);
    const ok=await changed();
    if(session.project!==p)return;
    showPage('photos');
    if(ok&&p.automatic&&p.views.filter(a=>a.role==='fit').length>=2)runFit(true);
  }
  $('changeRoute').onclick=async()=>{
    const p=session.project;
    if(!p||FitLabProjectAI.busy())return;
    const was=general(p);
    ObjectFlow.leave();
    p.category=was?'chair':'auto';
    if(!was&&p.views.length&&p.views[0].role!=='fit'){
      const first=p.views.find(v=>v.role==='fit'&&v.origin!=='ai');
      if(first)p.views=[first,...p.views.filter(v=>v!==first)];
    }
    await changed();
    if(session.project!==p)return;
    showPage('photos');
    if(p.automatic){
      if(!was&&p.views.length)ObjectFlow.run();
      else if(was&&p.views.filter(v=>v.role==='fit').length>=2)runFit(true);
    }
  };
  function addCheck(){
    const p=session.project;
    const angle=general(p)?p.solid?.suggestion?.angle:FitEvidence.suggest(p.views.map(v=>({angle:v.orbit.yaw}))).angle;
    startImport('photos',false,{check:true,angle});
  }
  $('addCheck').onclick=addCheck;
  window.FitLabObjectProject={mask:rasterForView,revise,addCheck,retake:v=>startImport('photos',true,{replace:v}),
    pixels:v=>{session.view=v.id;$('fieldGallery').click()},save:remember,edit:objectChange,exportArtifact,motionOptions,refresh:renderGallery,loadImage,notify};
  $('projectAdd').onclick=()=>startImport('photos');
  $('projectTextureImport').onclick=()=>startImport('texture');
  $('projectNew').onclick=()=>{const project=newPhotoProject();openProject(project);remember();};
  $('projectSample').onclick=()=>{const project=previewFixture();openProject(project);remember();};
  $('projectName').onchange=eventObject=>{
    const value=eventObject.target.value.trim();
    if(value)session.project.name=value;
    $('projectTitle').textContent=session.project.name;
    eventObject.target.value=session.project.name;remember();
  };
  $('projectReview').onclick=()=>showPage('review');
  $('projectRefit').onclick=()=>showPage('review');
  for(const node of app.querySelectorAll('[data-page]'))node.onclick=()=>showPage(node.dataset.page);
  for(const node of app.querySelectorAll('[data-close]'))node.onclick=()=>$(node.dataset.close).close();
  $('projectCancel').onclick=()=>cancelJob();
  function displayedResult(p=session.project){
    return p.candidate?.inputRevision===p.inputRevision?p.candidate:p.accepted;
  }
  function fitScale(p,params){return p.scaleMM?p.scaleMM/1000/params.width:1;}
  function selectedModel(){
    if(session.page!=='result')return {mesh:currentGeometry(),scale:modelScale(session.project),fov:session.project.fov,result:null};
    const result=displayedResult();
    if(!result)return {mesh:currentGeometry(),scale:modelScale(session.project),fov:session.project.fov,result:null};
    const mesh=chair.geometry(result.params,result.scale);mesh.backTilt=result.params.backTilt;
    return {mesh,scale:result.scale,fov:result.fov,result};
  }
  function currentViews(){
    const result=session.page==='result'?displayedResult():null;
    return result?.views??session.project.views;
  }
  function activeView(){
    return currentViews().find(view=>view.id===session.view)||currentViews()[0];
  }
  function currentPatchState(photo){
    return patchView(photo);
  }
  function renderWork(){
    guide();
    const p=session.project,view=activeView(),result=displayedResult();
    if(view)session.view=view.id;
    const score=result?.scores?.find(s=>s.id===view?.id);
    hidden('overlapCard',session.page!=='result'||!Number.isFinite(score?.iou));
    if(!$('overlapCard').hidden){
      const ring=$('overlapRing'),note=$('fitCheck');
      ring.style.setProperty('--rate',score.iou*100+'%');
      ring.querySelector('b').textContent=percent(score.iou);
      note.querySelector('strong').textContent=view.name+' · '+roleText(view.role);
      const warning=view.origin==='ai'?'Synthetic concept. Verify with photos.':view.autoMask?'Check the estimated mask.':
        score.iou<.65?'Weak overlap. Review the outline.':stale(p)&&result===p.accepted?'Inputs have changed.':result.auditError;
      note.dataset.warn=String(!!warning);
      note.querySelector('p').textContent=warning||'Mismatch '+percent(1-score.iou)+' · '+format(result.fov,1)+'° FOV';
    }
    const editing=session.page==='review'||session.page==='patch';
    const noPhoto=!view;
    const buttons=$('projectFilmstrip');buttons.replaceChildren();
    for(const entry of currentViews()){
      const select=button(null,()=>{
        session.view=entry.id;session.cursor=null;renderWork();
        event(entry.name+' · '+roleText(entry.role));
      });
      select.setAttribute('aria-pressed',String(entry===view));
      select.append(imageNode(entry),e('span',entry.name),e('small',roleText(entry.role)));
      buttons.append(select);
    }
    for(const node of app.querySelectorAll('[data-view-mode]')){
      node.setAttribute('aria-pressed',String(node.dataset.viewMode===session.mode));
      node.disabled=node.dataset.viewMode==='photo'&&!view;
    }
    hidden('projectMeshTools',session.mode==='photo');
    hidden('projectOverlayControls',session.mode!=='overlay');
    hidden('projectMaskLegend',session.mode!=='overlay'||!$('projectResidual').checked);
    $('projectMarks').tabIndex=editing?0:-1;
    $('projectMarks').style.pointerEvents=editing?'auto':'none';
    if(session.page==='review'){
      $('projectReviewHint').textContent=noPhoto?'Add photos to start.':view.fixtureMask&&!view.outline.length
        ?'Sample includes a known mask. Select Outline to replace it.'
        :'Trace the full chair perimeter. Mark occlusions separately.';
      $('projectRole').disabled=noPhoto;
      $('projectFit').disabled=p.views.filter(photo=>photo.role==='fit').length<2;
      if(view){
        $('projectRole').value=view.role;
        for(const [id,key] of [['projectYaw','yaw'],['projectPitch','pitch'],['projectDistance','distance'],['projectTarget','target']]){
          $(id).value=view.orbit[key];
        }
      }
      $('projectFov').value=p.fov;$('projectScale').value=p.scaleMM??'';$('projectRefine').checked=p.refine;
      for(const input of $('projectChairFields').querySelectorAll('input'))input.value=p.params[input.dataset.parameter];
    }
    if(session.page==='patch'){
      const annotation=view?currentPatchState(view):null;
      $('projectFace').value=p.patch.face;
      $('projectPatchInclude').checked=annotation?.included??false;
      $('projectPatchInclude').disabled=noPhoto;
      $('projectPatchReference').disabled=noPhoto||view.role!=='fit'||!annotation?.included;
      $('projectPatchHint').textContent=annotation
        ?session.marker==='anchors'?'Mark the same four points in order around the patch. '+annotation.anchors.length+' of 4.'
          :session.marker==='patchOcclusion'?'Trace the area to exclude from this face.':'Trace the visible patch separately in each photo.'
        :'Add photos of the same face first.';
      $('projectPatchCompare').disabled=noPhoto;
      renderPatchComparison();
    }
    for(const node of app.querySelectorAll('[data-mark]'))node.setAttribute('aria-pressed',String(node.dataset.mark===session.marker));
    hidden('projectLandmarkManual',session.page!=='review'||session.marker!=='landmarks');
    if(session.page==='result'){
      const candidate=result&&result===p.candidate;
      FitDimensions.mount('chairMeasures',p,result,true);
      $('projectResultTitle').textContent=candidate?'Fit candidate':p.accepted?'Accepted revision '+p.accepted.number:'Chair preview';
      $('projectResultText').textContent=candidate?'Review this geometry before accepting.'
        :p.accepted?(stale(p)?'Inputs changed. Showing the previously accepted fit.':p.accepted.units):'Fit the chair from at least two traced photos.';
      if(result?.evidence){
        const check=result.evidence;
        $('projectResultText').textContent+=' '+FitEvidence.rows(check)+' · '+check.reason+' · '+check.camera+' · '+check.scale+
          (check.eligible?'':' · Suggested angle '+result.suggestion.angle+'°.');
        $('projectResultText').dataset.level=check.eligible?'':'warning';
      }else $('projectResultText').dataset.level='';
      hidden('projectAccept',!candidate);hidden('followCurveLabel',!candidate);
      hidden('projectExportOpen',candidate);
      $('projectExportOpen').disabled=!p.accepted||candidate;
      $('projectAudit').disabled=!p.accepted||candidate||Boolean(jobs.audit);
      renderEvidence();
    }
    renderStage();
  }
  function frameSize(photoMode,view,image){
    const stage=$('projectStage');
    const w=stage.clientWidth,h=stage.clientHeight;
    const aspect=photoMode&&view&&image?image.naturalWidth/image.naturalHeight:w/(h||1);
    if(!w||!h)return {w:0,h:0};
    return {w:Math.min(w,h*aspect),h:Math.min(h,w/aspect)};
  }
  function rasterForView(view,image,width,height){
    let target=null;
    if(view.outline.length>=3)target=chair.mask(view.outline,width,height);
    if(view.outline.length>0&&view.outline.length<3)return Promise.resolve({target:null,excluded:null});
    const excluded=view.occlusion.length>=3?chair.mask(view.occlusion,width,height):null;
    if(target||!(view.fixtureMask||view.autoMask))return Promise.resolve({target,excluded});
    return loadImage(view.fixtureMask||view.autoMask).then(maskImage=>{
      const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.imageSmoothingEnabled=false;ctx.drawImage(maskImage,0,0,width,height);
      const data=ctx.getImageData(0,0,width,height).data;
      return {target:Uint8Array.from({length:width*height},(_,i)=>data[i*4]>=128?1:0),excluded};
    });
  }
  function resultPose(view,model){
    return model.result?.poses[view.id]||chair.cameraFromOrbit(view.orbit,model.scale);
  }
  function textureReference(p,result,patch=p.patch){
    const view=result.views.find(item=>item.id===patch.referenceId);
    const annotation=view&&patch.views[view.id];
    return view&&annotation?{anchors:annotation.anchors,width:view.previewWidth||view.sourceWidth||1,
      height:view.previewHeight||view.sourceHeight||1,camera:result.poses[view.id],fov:result.fov}:null;
  }
  async function projectPlacement(p,model,patch){
    const placement=FitLabTexture.placement(model.mesh,
      {...patch,transform:patch.acceptedTransform||patch.transform},model.scale,
      model.result?textureReference(p,model.result,patch):null);
    placement.image=await loadImage(patch.texture.png);
    return placement;
  }
  async function renderStage(){
    if(app.hidden||$('projectWork').hidden||!session.project)return;
    const ticket=++drawCounter,view=activeView(),wantsPhoto=session.mode!=='mesh',model=selectedModel();
    let image=null;
    if(view)try{image=await loadImage(view.url);}catch{/* Display the model when the image is unavailable. */}
    if(drawCounter!==ticket)return;
    const stage=$('projectStage'),canvas=$('projectGL'),frame=$('projectFrame');
    const showImage=wantsPhoto&&Boolean(image);
    hidden('projectImage',!showImage);
    if(showImage&&$('projectImage').src!==view.url)$('projectImage').src=view.url;
    let split=Boolean(view&&image&&session.page==='result'&&$('projectSplit').checked&&$('projectCanvasGroup').clientWidth>=740&&session.mode==='overlay');
    hidden('projectAsidePhoto',!split);
    if(split&&$('projectSideImage').src!==view.url)$('projectSideImage').src=view.url;
    const {w,h}=frameSize(showImage,view,image);
    frame.style.width=w+'px';frame.style.height=h+'px';
    hidden('projectStageNote',true);
    if(!w||!h)return;
    const wantsModel=session.mode!=='photo';
    hidden('projectGL',!wantsModel);
    const isOverlay=session.mode==='overlay'&&Boolean(image);
    if(wantsModel){
      try{
        if(!viewer)viewer=FitLabViewer.create(canvas,message=>{
          $('projectStageNote').textContent=message;hidden('projectStageNote',!message);
        });
        const p=session.project;
        const patch=model.result?.patch??p.patch;
        const textured=session.mode==='mesh'&&patch.texture&&patch.locked;
        let placement=null;
        if(textured){
          try{
            placement=await projectPlacement(p,model,patch);
          }catch{placement=null;}
        }
        if(drawCounter!==ticket)return;
        const key=[p.id,p.inputRevision,model.result?.id,session.mode,view?.id,$('projectQuality').value,
          $('projectWire').getAttribute('aria-pressed'),$('projectOpacity').value,
          textured?JSON.stringify(patch.acceptedTransform):''].join('|');
        if(meshKey!==key){
          const angle=view?resultPose(view,model):chair.cameraFromOrbit({yaw:32,pitch:17,distance:1.76,target:.45},model.scale);
          viewer.setModel(model.mesh,{camera:angle,fov:model.fov,scale:model.scale,
            mode:isOverlay?'overlay':'mesh',opacity:Number($('projectOpacity').value)/100,
            wireframe:$('projectWire').getAttribute('aria-pressed')==='true',
            quality:$('projectQuality').value,placement});
          meshKey=key;
        }
      }catch(error){
        hidden('projectGL',true);
        $('projectStageNote').textContent='WebGL 2 is unavailable. Photo, contour evidence and exports are still available.';
        hidden('projectStageNote',false);
      }
    }
    if(drawCounter!==ticket)return;
    hidden('projectMarks',!showImage);
    if(showImage)await drawMarks(view,image,w,h,model,isOverlay,ticket);
    if(!showImage&&!wantsModel){$('projectStageNote').textContent='Add project photos to start.';hidden('projectStageNote',false);}
  }
  async function drawMarks(view,image,w,h,model,isOverlay,ticket){
    const canvas=$('projectMarks'),ratio=Math.min(2,devicePixelRatio||1);
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
    const ctx=canvas.getContext('2d');ctx.scale(ratio,ratio);
    function polygon(points,stroke,fill,dashes=[]){
      if(!points?.length)return;
      ctx.beginPath();ctx.moveTo(points[0].x*w,points[0].y*h);
      for(const p of points.slice(1))ctx.lineTo(p.x*w,p.y*h);
      if(points.length>=3)ctx.closePath();
      if(fill&&points.length>=3){ctx.fillStyle=fill;ctx.fill();}
      ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.setLineDash(dashes);ctx.stroke();ctx.setLineDash([]);
    }
    function marker(x,y,text,colour='#075a78'){
      ctx.fillStyle=colour;ctx.beginPath();ctx.arc(x,y,9,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#fff';ctx.font='bold 11px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,x,y);
    }
    if(session.page==='patch'){
      const p=currentPatchState(view);
      polygon(p.anchors,'#41e8f2',null,[5,4]);polygon(p.outline,'#67e2a5','#36b98225');polygon(p.occlusion,'#fcb952','#fcb95261');
      p.anchors.forEach((point,i)=>marker(point.x*w,point.y*h,'ABCD'[i]));
      const selection=comparison?.footprint, aligned=comparison?.aligned.get(view.id);
      if(selection&&aligned)polygon(selection.points.map(point=>aligned.project(point.x,point.y)),'#ffef81',null,[4,4]);
    }else if(session.page==='review'){
      polygon(view.outline,'#44e6f2','#23bac51c');
      polygon(view.occlusion,'#fcb952','#fcb95261',[3,4]);
      const points=chair.landmarks(model.mesh);
      const project=chair.makeProjector(resultPose(view,model),model.fov,w,h);
      for(const [i,mark] of view.landmarks.entries()){
        const x=mark.x*w,y=mark.y*h,p=project(points[mark.key]);
        marker(x,y,String(i+1));
        if(p.depth>0){
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(p.x,p.y);
          ctx.strokeStyle='#ffb857';ctx.lineWidth=1.5;ctx.stroke();
          marker(p.x,p.y,'+','#805216');
        }
      }
    }
    if(session.cursor&&(session.page==='review'||session.page==='patch')){
      ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.strokeRect(session.cursor.x*w-5,session.cursor.y*h-5,10,10);
    }
    if(!isOverlay||!$('projectResidual').checked)return;
    const rw=192,rh=Math.max(32,Math.round(rw*h/w));
    const {target,excluded}=await rasterForView(view,image,rw,rh);
    if(drawCounter!==ticket||!target)return;
    const ids=chair.raster(model.mesh,resultPose(view,model),model.fov,rw,rh).ids;
    const layer=document.createElement('canvas');layer.width=rw;layer.height=rh;
    const c=layer.getContext('2d'),out=c.createImageData(rw,rh);
    for(let i=0;i<ids.length;i++){
      const stripe=((i%rw+Math.floor(i/rw))%7)<3;
      const colour=excluded?.[i]?(stripe?[232,212,250,130]:null)
        :target[i]&&!ids[i]?[64,220,238,150]:ids[i]&&!target[i]?(stripe?[255,172,70,172]:null):null;
      if(colour)out.data.set(colour,i*4);
    }
    c.putImageData(out,0,0);ctx.imageSmoothingEnabled=false;ctx.drawImage(layer,0,0,w,h);
  }
  function addMark(point){
    const photo=viewPhoto();
    if(!photo||(session.page!=='review'&&session.page!=='patch'))return;
    if(session.page==='patch'){
      const annotation=patchView(photo),key={anchors:'anchors',patchOutline:'outline',patchOcclusion:'occlusion'}[session.marker];
      const list=annotation[key];
      if(list.length>=(key==='anchors'?4:128)){notify(key==='anchors'?'Use Undo point to replace a landmark.':'Point limit reached.');return;}
      list.push(point);annotation.included=true;
      if(!session.project.patch.referenceId&&photo.role==='fit')session.project.patch.referenceId=photo.id;
      invalidatePatch(photo.id);
      event(key==='anchors'?'Landmark '+'ABCD'[list.length-1]+' marked.':'Patch mask point added.');
    }else if(session.marker==='landmarks'){
      const key=$('projectLandmark').value;
      photo.landmarks=photo.landmarks.filter(mark=>mark.key!==key).concat({...point,key});
      event(key+' marked.');
    }else{
      const list=photo[session.marker];
      if(list.length>=128){notify('Point limit reached.');return;}
      list.push(point);
    }
    changed();renderWork();
  }
  function undoPoint(){
    const photo=viewPhoto();
    if(!photo)return;
    if(session.page==='patch'){
      const annotation=patchView(photo),key={anchors:'anchors',patchOutline:'outline',patchOcclusion:'occlusion'}[session.marker];
      annotation[key].pop();invalidatePatch(photo.id);
    }else photo[session.marker].pop();
    changed();renderWork();
  }
  $('projectMarks').onclick=eventObject=>{
    const rect=$('projectMarks').getBoundingClientRect();
    if(rect.width&&rect.height)addMark({x:(eventObject.clientX-rect.left)/rect.width,y:(eventObject.clientY-rect.top)/rect.height});
  };
  $('projectMarks').onkeydown=eventObject=>{
    const moves={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if(eventObject.key==='Enter'){eventObject.preventDefault();addMark(session.cursor||{x:.5,y:.5});return;}
    const move=moves[eventObject.key];if(!move)return;
    eventObject.preventDefault();
    const last=session.cursor||{x:.5,y:.5},step=eventObject.shiftKey?.05:.01,clamp=x=>Math.max(0,Math.min(1,x));
    session.cursor={x:clamp(last.x+step*move[0]),y:clamp(last.y+step*move[1])};renderStage();
  };
  $('projectUndoPoint').onclick=$('projectPatchUndo').onclick=undoPoint;
  for(const node of app.querySelectorAll('[data-mark]'))node.onclick=()=>{session.marker=node.dataset.mark;renderWork();};
  for(const node of app.querySelectorAll('[data-view-mode]'))node.onclick=()=>{session.mode=node.dataset.viewMode;renderWork();};
  $('projectResetView').onclick=()=>{meshKey='';renderStage();};
  $('studioProject').onclick=async(e)=>{
    const openMotion=e===true;
    const p=session.project,model=selectedModel(),patch=model.result?.patch??p.patch;
    let placement=null;
    if(patch.texture&&patch.locked){
      try{
        placement=await projectPlacement(p,model,patch);
      }catch{notify('Texture unavailable. Opening base materials.');placement=null}
    }
    if(session.project!==p)return;
    const curves=window.FitLabSavedCurves(p);
    const matching=curves && model.result===p.accepted && model.result?.inputRevision===p.inputRevision;
    const views=currentViews().map(v=>({label:v.name,photo:v.url,
      cam:{...resultPose(v,model),vfov_deg:model.fov,width:v.previewWidth||v.sourceWidth,height:v.previewHeight||v.sourceHeight}}));
    if(openMotion)point(4);
    window.FitLabStudio({name:p.name,mesh:model.mesh,views,placement,...motionOptions(p),openMotion,onExit:guide,
      paths:matching?Object.fromEntries(curves.changed.map(k=>[k,curves.paths[k]])):null});
  };
  $('projectZoomIn').onclick=()=>viewer?.zoom(.84);
  $('projectZoomOut').onclick=()=>viewer?.zoom(1.18);
  $('projectWire').onclick=()=>{
    const button=$('projectWire');button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));renderStage();
  };
  $('projectQuality').onchange=()=>renderStage();
  $('projectOpacity').oninput=()=>renderStage();
  $('projectSplit').onchange=$('projectResidual').onchange=renderWork;
  new ResizeObserver(()=>{if(session.project&&session.page!=='photos')renderStage();}).observe($('projectStage'));
  const option=(key,label)=>{const node=e('option',label);node.value=key;return node;};
  for(const [index,name] of names.entries())$('projectPreset').append(option(index,name));
  for(const name of Object.keys(chair.landmarks(chair.geometry(chair.defaults))))$('projectLandmark').append(option(name,name));
  $('projectPreset').onchange=eventObject=>{
    const view=viewPhoto();if(!view)return;
    view.orbit=defaultOrbit(Number(eventObject.target.value));changed();renderWork();
  };
  for(const [id,key,min,max] of [['projectYaw','yaw',-180,180],['projectPitch','pitch',-15,80],
    ['projectDistance','distance',.65,6],['projectTarget','target',.1,1.3]]){
    $(id).onchange=()=>{
      const value=$(id).valueAsNumber,view=viewPhoto();
      if(view&&Number.isFinite(value)){view.orbit[key]=Math.max(min,Math.min(max,value));changed();}
      renderWork();
    };
  }
  $('projectRole').onchange=eventObject=>{
    const photo=viewPhoto();if(!photo)return;
    photo.role=eventObject.target.value;
    if(photo.role==='holdout'&&session.project.patch.referenceId===photo.id)session.project.patch.referenceId=null;
    invalidatePatch(photo.id);changed();renderWork();
  };
  $('projectFov').onchange=()=>{
    const value=$('projectFov').valueAsNumber;
    if(Number.isFinite(value)){session.project.fov=Math.max(20,Math.min(75,value));changed();}
    renderWork();
  };
  $('projectScale').onchange=()=>{
    const input=$('projectScale'),value=input.valueAsNumber;
    session.project.scaleMM=Number.isFinite(value)?Math.max(200,Math.min(1600,value)):null;
    changed();renderWork();
  };
  $('projectRefine').onchange=eventObject=>{session.project.refine=eventObject.target.checked;changed();};
  for(const [key,[low,high]] of Object.entries(chair.ranges)){
    const label=e('label',fieldNames[key]),input=e('input');
    input.type='number';input.min=low;input.max=high;input.step='any';input.dataset.parameter=key;
    input.onchange=()=>{
      const p=session.project,value=input.valueAsNumber;
      if(Number.isFinite(value)){p.params=chair.parameters({...p.params,[key]:value});changed();}
      renderWork();
    };
    label.append(input);$('projectChairFields').append(label);
  }
  function point(step){
    const track=$('productionTrack');
    track.querySelector('i').style.transform='translateX('+step*100+'%)';
    [...track.querySelectorAll('button')].forEach((el,i)=>el.classList.toggle('current',i===step));
  }
  function status(text,warn=false){
    $('productionState').textContent=text;
    const error=!!session.project?.fitIssue&&!jobs.preparing&&!jobs.worker;
    $('productionReport').classList.toggle('warn',warn&&!error);
    $('productionReport').dataset.level=error?'error':warn?'warning':'';
    window.FitCoach?.announce(text,$('productionReport').dataset.level);
  }
  function guide(){
    const p=session.project;
    if(!p)return;
    if(general(p)){$('chairRecovery').replaceChildren();return}
    const n=p.views.filter(v=>v.role==='fit').length,r=displayedResult();
    const log=$('productionLog');
    log.replaceChildren();
    $('produceChair').disabled=$('produceReview').disabled=n<2||!!openImport;
    $('stepGrammar').disabled=$('stepMotion').disabled=!!jobs.worker||!!jobs.preparing;
    $('productionCount').textContent=n<2?'Choose at least two Fit photos.':n+' fit · '+(p.views.length-n)+' held out';
    $('fieldReview').disabled=$('fieldResult').disabled=!p.views.length;
    point(jobs.worker||jobs.preparing?1:session.page==='photos'?0:session.page==='review'?1:2);
    $('chairRecovery').replaceChildren();
    const issue=p.views.find(v=>v.id===p.badView);
    if(issue&&p.fitIssue){
      $('chairRecovery').append(button('Check subject',()=>inspectSubject(issue)),button('Retake',()=>startImport('photos',true,{replace:issue})),
        button('Remove',()=>{p.views.splice(p.views.indexOf(issue),1);session.view=p.views[0]?.id;invalidatePatch(issue.id,true);revise(p)}));
    }
    const warning=[];
    if(r?.edgeWarning)warning.push(r.edgeWarning);
    if(r?.precision){
      const a=r.precision;
      log.append(e('p','Outline score at 224 px · '+percent(a.qualityBefore)+' → '+percent(a.qualityAfter)+' · '+a.tested+' starts'));
      if(a.verdict!=='improved')warning.push(a.verdict==='retained'?'Kept the first fit. Reserved views did not confirm the improvement.':'Edge refinement needs a fresh check view.');
    }
    if(r?.attempts){
      log.append(e('strong','Search results · lower loss is better'));
      r.attempts.forEach(({label,loss,error,tested,fov},i)=>{
        log.append(e('p',(r.bestIndex===i?'✓ ':'')+label+' · '+(error?'Skipped · '+error:format(loss,4)+' · '+tested+' tests · '+format(fov,1)+'° FOV')));
      });
      if(r.attempts.some(t=>t.error))warning.push('A search failed. The best valid attempt was kept.');
    }
    if(r){
      if(r.evidence&&!r.evidence.eligible)warning.push(r.evidence.reason+'. Accepting keeps a provisional revision.');
      for(const v of r.views)if(v.segmentation?.method)log.append(e('p',v.name+' · '+v.segmentation.method));
      for(const v of r.views)if(v.segmentation?.reasons?.length)warning.push(v.name+' · '+v.segmentation.reasons.join(' '));
      if(r.views.some(v=>v.origin==='ai'))warning.push('Includes generated references. Check results against real photographs.');
      for(const v of r.views)if(v.ignored)warning.push(v.ignored+' excluded · '+v.name);
      const skipped=r.views.filter(v=>v.maskSkipped&&!v.ignored);
      if(skipped.length)warning.push('No usable mask for '+skipped.map(v=>v.name).join(', ')+'. These photos were excluded from scoring. Trace them and retry.');
      if(stale(p)&&r===p.accepted)warning.push('Inputs changed since acceptance.');
      if(!r.scores.some(s=>s.role==='holdout'))warning.push('No scored holdout. Reserve a separate view to test the fit.');
      if(r.views.some(v=>v.autoMask))warning.push('Check estimated masks in Overlay with Silhouette mismatch on.');
      if(r.scores.some(s=>s.iou<.65))warning.push('Weak overlap. Check photo angle, outline and occlusions.');
      if(r.auditError)warning.push(r.auditError);
      if(r.nativeReport?.warnings?.length)warning.push(r.nativeReport.warnings.length+' screen-array warnings in Fit details.');
      log.append(e('strong','Photo overlap · intersection over union'));
      for(const v of r.views){
        const score=r.scores.find(s=>s.id===v.id);
        log.append(button(v.name+' · '+roleText(v.role)+' · '+percent(score?.iou)+(v.autoMask?' · estimated':''),()=>{
          session.view=v.id;showPage('result');session.mode='overlay';$('projectResidual').checked=true;
          $('productionReport').open=false;renderWork();
        }));
      }
      for(const w of warning)log.append(e('p','⚠ '+w));
    }
    const count=p.views.filter(v=>v.pixelField).length;
    log.append(e('strong','Project tools'));
    log.append(e('p','Pixel Field · '+count+' saved views · '+p.views.reduce((n,v)=>n+(v.pixelField?.trace?.length||0),0)+' ridge points'));
    const curves=window.FitLabSavedCurves?.(p);
    log.append(e('p',curves?curves.changed.length+' fitted 3D curves saved':'No current curve revision'));
    log.append(e('p','Screen-array · '+(window.FitLabNative?.auditProject?(r?.nativeReport?'native report available':'native audit after auto fit acceptance'):'local geometry checks only · full audit requires the ARM64 app')));
    log.append(e('p','Auto fit tries five searches on Fit views. Trace difficult outlines in Review. Use Pixel Field to inspect ridges, RGB differences and noise. Accept to audit the geometry and export evidence.'));
    if(p.fitIssue)log.prepend(e('p',p.fitIssue));
    if(jobs.worker||jobs.preparing)return;
    if(p.fitIssue)status(p.fitIssue,true);
    else if(session.page==='result'&&r)status((r.attempts?.[r.bestIndex]?.label||'Geometry')+' · loss '+format(r.loss,4)+(warning.length?' · ⚠ '+warning[0]:''),!!warning.length);
    else status(({photos:n<2?'Add photos from two angles':'Ready to generate a chair grammar',review:'Check masks and camera angles',patch:'Compare the same surface across views',result:'Fit or edit the chair grammar'})[session.page]);
  }
  function failFit(message){
    const p=session.project;
    p.fitIssue=message;
    const bad=p.views.find(v=>v.id===p.badView);
    if(bad)showPage('photos');
    notify(message);guide();remember(p);
    $('projectContent').scrollTop=0;
  }
  function highlight(id){
    if(!id||session.view===id)return;
    session.view=id;
    if(session.page==='review'){
      renderWork();
      const strip=$('projectFilmstrip'),active=strip.querySelector('[aria-pressed=true]');
      if(active)strip.scrollLeft+=active.getBoundingClientRect().left-strip.getBoundingClientRect().left;
    }
  }
  async function fitInputs(project,automatic,token){
    const views=[],snapshots=structuredClone(project.views);
    const key=v=>v.originalHash||v.url;
    const used=new Set(snapshots.filter(v=>v.role==='fit'&&v.origin!=='ai').map(key));
    for(const [index,view] of snapshots.entries()){
      if(view.origin==='ai'||(view.role==='holdout'&&used.has(key(view)))){
        view.maskSkipped=true;
        view.ignored=view.origin==='ai'?'Generated image':'Duplicate check';
        continue;
      }
      used.add(key(view));
      if(jobs.preparing!==token)return;
      if(automatic){
        highlight(view.id);
        $('projectJobText').textContent='Checking '+(index+1)+' / '+snapshots.length+' · '+view.name;
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      if(!view.fixtureMask&&!view.outline.length&&!view.seeds?.length&&!automatic){
        if(view.role==='fit')throw Error('Trace the complete chair in '+view.name+' or set it to Holdout.');
        continue;
      }
      const image=await loadImage(view.url),h=104,w=Math.max(32,Math.min(176,Math.round(h*image.naturalWidth/image.naturalHeight)));
      if((automatic||view.seeds?.length)&&!view.fixtureMask&&!view.outline.length){
        const estimate=await FitForeground.select(image,view,false,project.selectionMethod);
        if(jobs.preparing!==token)return;
        if(estimate?.suspect&&!view.approvedMask){
          project.badView=view.id;
          throw Error('Check the subject in '+view.name+' before fitting. Background detail may hide the chair.');
        }
        if(!estimate){
          view.maskSkipped=true;continue;
        }
        view.autoMask=maskPNG(estimate.mask,estimate.w,estimate.h);
        view.segmentation={method:estimate.method||'Contrast / manual',ambiguity:estimate.ambiguity,tracks:estimate.tracks?.length||0,threshold:estimate.threshold,coverage:estimate.coverage,reasons:estimate.reasons,cropped:estimate.cropped};
      }
      const {target,excluded}=await rasterForView(view,image,w,h);
      if(!target)throw Error('The outline for '+view.name+' is incomplete. Add at least three points.');
      let detail;
      if(automatic&&project.precision!==false&&!view.fixtureMask&&view.role==='fit'){
        const dw=Math.max(32,Math.min(380,Math.round(224*image.naturalWidth/image.naturalHeight)));
        detail={w:dw,h:224,...await rasterForView(view,image,dw,224)};
      }
      views.push({id:view.id,role:view.role,detail,orbit:view.orbit,camera:chair.cameraFromOrbit(view.orbit),
        width:w,height:h,target,excluded,marks:view.landmarks});
    }
    const failed=snapshots.find(v=>v.maskSkipped&&v.role==='fit');
    if(failed&&views.filter(v=>v.role==='fit').length<2){
      project.badView=failed.id;highlight(failed.id);
      throw Error('Cannot isolate '+failed.name+'. Trace its outline in Review, then retry Auto fit.');
    }
    if(views.filter(v=>v.role==='fit').length<2)throw Error('Add at least two real fitting photos.');
    return {views,snapshots};
  }
  async function runFit(automatic){
    const p=session.project,inputRevision=p.inputRevision;
    if(jobs.worker||jobs.audit||jobs.extraction||jobs.preparing||openImport)return;
    const token=jobs.preparing={};
    delete p.fitIssue;delete p.badView;
    if(automatic){$('productionReport').open=false;showPage('review');status('Checking photo outlines…')}
    setJob('Preparing photo masks');
    try{
      const prepared=await fitInputs(p,automatic,token);
      if(jobs.preparing!==token||!prepared)return;
      const {views,snapshots}=prepared;
      const url=URL.createObjectURL(new Blob([$('projectWorkerSource').textContent],{type:'text/javascript'}));
      let worker;
      try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
      jobs.worker=worker;jobs.preparing=null;
      setJob('Scoring chair candidates',1);
      worker.onerror=()=>{if(jobs.worker===worker){cancelJob();failFit('Geometry worker failed. Retry with fewer photos.')}};
      worker.onmessage=async ({data})=>{
        if(jobs.worker!==worker||p.inputRevision!==inputRevision)return;
        if(data.total){
          $('projectProgress').max=data.total;$('projectProgress').value=data.done;
          $('projectJobText').textContent=data.label?data.label+(data.best!=null?' · best '+format(data.best,4):''):'Scoring candidates · '+data.done+' / '+data.total;
          if(data.label)status('➜ '+data.label+' · '+Math.round(100*data.done/data.total)+'%');
          highlight(data.viewId);
          return;
        }
        worker.terminate();jobs.worker=null;hidden('projectJob',true);
        if(data.error){failFit(data.error);return}
        const {params,fov,poses,scores,loss,completed,attempts,bestIndex}=data.result,scale=fitScale(p,params);
        const candidate=p.candidate={id:crypto.randomUUID(),inputRevision,params,fov,scale,scores,loss,completed,
          attempts,bestIndex,precision:data.result.precision,edgeWarning:data.result.edgeWarning,refined:automatic?bestIndex!==0:p.refine,views:snapshots,units:units(p),patch:structuredClone(p.patch),
          poses:Object.fromEntries(Object.entries(poses).map(([id,pose])=>[id,
            {eye:pose.eye.map(x=>x*scale),lookat:pose.lookat.map(x=>x*scale)}]))};
        const measured=scores.map(s=>{
          const c=candidate.poses[s.id],angle=Math.atan2(c.eye[0]-c.lookat[0],c.eye[2]-c.lookat[2])*180/Math.PI;
          return {...s,angle};
        });
        candidate.evidence=FitEvidence.summary(measured,snapshots.filter(v=>!v.ignored&&(v.maskSkipped||v.segmentation?.cropped)),true);
        candidate.suggestion=FitEvidence.suggest(measured);
        candidate.evidence.camera='Estimated FOV '+format(fov,1)+'°';
        candidate.evidence.scale=p.scaleMM?p.scaleMM+' mm seat':'Relative units';
        for(const v of snapshots)candidate.poses[v.id]??=chair.cameraFromOrbit(v.orbit,scale);
        await remember(p);
        if(session.project===p&&p.candidate===candidate&&p.inputRevision===inputRevision){
          if(automatic)session.view=scores.reduce((a,b)=>a.iou<b.iou?a:b).id;
          showPage('result');
          if(automatic){session.mode='overlay';$('projectResidual').checked=true;renderWork()}
          event('Candidate ready for review.');
        }
      };
      worker.postMessage({automatic,views,scale:1,fov:p.fov,parameters:p.params,refine:p.refine});
    }catch(error){
      if(jobs.preparing!==token&&!jobs.worker)return;
      cancelJob();failFit(error.message);
    }
  }
  $('projectFit').onclick=()=>runFit(false);
  $('produceChair').onclick=$('produceReview').onclick=()=>runFit(true);
  $('projectAccept').onclick=async ()=>{
    const p=session.project,r=p.candidate;
    if(!r||r.inputRevision!==p.inputRevision)return;
    const old=p.accepted;
    p.accepted={...r,number:(old?.number||0)+1};
    p.candidate=null;p.params={...r.params};
    p.accepted.geometryIdentity=geometryIdentity(p);
    if(!await remember(p)){p.accepted=old;p.candidate=r;if(session.project===p)renderWork();return;}
    if(session.project!==p)return;
    if(!p.sample)window.FitCoach?.record(p,r.scores,'Chair',r.id);
    renderWork();event('Accepted chair revision.');
    if(r.attempts&&window.FitLabNative?.auditProject)startAudit(false);
    if($('followCurves').checked)$('curveResult').click();
  };
  const addDetail=(parent,label,value)=>{
    const row=e('p');row.append(e('strong',label+' '),document.createTextNode(String(value)));parent.append(row);
  };
  const nativeView=(view,result,report=result?.nativeReport)=>{
    const mapped=result?.nativeViews?.findIndex(id=>id===view?.id)??-1;
    return mapped<0?null:report?.views?.find(row=>row.name==='view-'+mapped)??null;
  };
  function selectEvidenceView(view){
    session.view=view.id;session.mode='overlay';renderWork();event('Inspect '+view.name+' in the overlay.',true);
  }
  function warningEvidence(container,result){
    if(!result.nativeReport){container.append(e('p','Native audit is unavailable. Run screen-array to review its warnings.'));return;}
    const warnings=result.nativeReport.warnings;
    if(!warnings?.length){container.append(e('p','The native audit reported no warnings.'));return;}
    for(const warning of warnings){
      const row=e('article',null,'project-evidence-row project-warn');
      row.append(e('strong',warning.code),e('p',warning.message));
      const affected=new Set(warning.view?[warning.view]:[]);
      for(const field of ['perViewIoU','perViewMeanRgbError','perViewFovDegrees'])
        Object.keys(warning[field]||{}).forEach(name=>affected.add(name));
      const targets=e('div',null,'project-actions');
      for(const key of affected){
        const index=Number(/^view-(\d+)$/.exec(key)?.[1]);
        const view=result.views.find(photo=>photo.id===result.nativeViews?.[index]);
        if(view)targets.append(button('Inspect '+view.name,()=>selectEvidenceView(view)));
      }
      if(targets.childElementCount)row.append(targets);
      const details=e('details');details.append(e('summary','Native payload'),e('pre',JSON.stringify(warning,null,2)));
      row.append(details);container.append(row);
    }
  }
  function viewEvidence(container,result){
    for(const photo of result.views){
      const row=e('article',null,'project-evidence-row');
      const metric=nativeView(photo,result),geometry=result.scores.find(score=>score.id===photo.id);
      row.append(e('strong',photo.name+' · '+roleText(photo.role)));
      if(metric){
        addDetail(row,'Silhouette IoU',format(metric.silhouette_iou));
        addDetail(row,'Boundary distance',Number.isFinite(metric.silhouette_boundary_distance_px)?format(metric.silhouette_boundary_distance_px,2)+' px':'Unavailable');
        addDetail(row,'Mean linear RGB',metric.visual_distance_pixels?format(metric.meanRgbError,5):'Unavailable');
        addDetail(row,'Compared pixels',metric.visual_distance_pixels??'Unavailable');
        addDetail(row,'RGB coverage',percent(metric.rgbPixelCoverage));
        const details=e('details');
        details.append(e('summary','Native view evidence'),e('pre',JSON.stringify(metric,null,2)));
        row.append(details);
      }else addDetail(row,'Geometry search IoU',format(geometry?.iou));
      row.append(button('Inspect '+photo.name,()=>selectEvidenceView(photo)));
      container.append(row);
    }
  }
  function candidateEvidence(container,result){
    addDetail(container,'Geometry search loss',format(result.loss,5)+' · '+result.completed+' evaluations');
    const entries=result.searchReport?.candidateSummary??result.nativeReport?.candidateSummary;
    if(!entries){container.append(e('p','Run screen-array to rank light candidates.'));return;}
    addDetail(container,'Native joint loss',format(result.nativeReport.jointFitScore?.score,5)+' · lower is better');
    for(const [index,candidate] of entries.entries()){
      const row=e('article',null,'project-evidence-row');
      row.append(e('strong',(index===0?'Selected · ':'')+candidate.lightModelName));
      addDetail(row,'Joint loss',format(candidate.score?.score,5));
      addDetail(row,'Vertical FOV',format(candidate.fovDegrees,1)+'°');
      const details=e('details');details.append(e('summary','Candidate terms'),e('pre',JSON.stringify(candidate.score,null,2)));
      row.append(details);container.append(row);
    }
  }
  function cameraMap(result,selected){
    const canvas=e('canvas',null,'project-camera-map');canvas.width=320;canvas.height=178;
    canvas.setAttribute('aria-label','Top view of camera locations relative to the chair');
    const ctx=canvas.getContext('2d'),cx=160,cy=86;
    const scale=65/Math.max(.1,...Object.values(result.poses).map(pose=>Math.hypot(pose.eye[0],pose.eye[2])));
    ctx.strokeStyle='#88a5bf';ctx.beginPath();ctx.rect(cx-13,cy-13,26,26);ctx.stroke();
    for(const [index,photo] of result.views.entries()){
      const pose=result.poses[photo.id],x=cx+pose.eye[0]*scale,y=cy-pose.eye[2]*scale;
      const angle=Math.atan2(cy-y,cx-x);
      ctx.strokeStyle=photo.id===selected?.id?'#006389':'#9ab0c5';ctx.fillStyle=ctx.strokeStyle;
      ctx.lineWidth=photo.id===selected?.id?2.5:1.25;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(cx,cy);ctx.stroke();
      ctx.beginPath();ctx.moveTo(cx,cy);
      for(const delta of [-.42,.42])ctx.lineTo(cx-Math.cos(angle+delta)*10,cy-Math.sin(angle+delta)*10);
      ctx.closePath();ctx.fill();
      ctx.font='12px system-ui';ctx.fillText(String(index+1),x+4,y-3);
    }
    return canvas;
  }
  function cameraEvidence(container,result){
    const view=activeView(),metric=nativeView(view,result),native=result.nativeReport?.globalPerspective;
    addDetail(container,'Shared vertical FOV',format(native?.verticalFovDegrees??result.fov,2)+'°');
    addDetail(container,'Normalized focal length',format(native?.normalizedFocalLength??1/(2*Math.tan(result.fov*Math.PI/360)),3));
    addDetail(container,'Projection','Perspective · centred principal point · zero assumed distortion');
    container.append(cameraMap(result,view));
    for(const [index,photo] of result.views.entries()){
      const row=e('article',null,'project-evidence-row'),pose=result.poses[photo.id];
      row.append(e('strong',(index+1)+'. '+photo.name+' · '+roleText(photo.role)));
      addDetail(row,'Pose source',photo.role==='fit'&&result.refined?'Fit camera refinement':'Supplied orbit');
      addDetail(row,'Eye',pose.eye.map(value=>format(value)).join(', '));
      addDetail(row,'Look at',pose.lookat.map(value=>format(value)).join(', '));
      row.append(button('Inspect '+photo.name,()=>selectEvidenceView(photo)));
      container.append(row);
    }
    if(metric){
      const extra=e('details');extra.append(e('summary','Selected view landmark diagnostics'),
        e('pre',JSON.stringify(metric.cameraLandmarkReprojection??{},null,2)));
      container.append(extra);
    }
  }
  function lightEvidence(container,result){
    const row=activeView(),metric=nativeView(row,result)||result.nativeReport?.views?.[0],policy=result.nativeReport?.modelPolicy;
    if(!metric){container.append(e('p','Run screen-array to inspect the shared lighting model.'));return;}
    addDetail(container,'Selected rig',policy?.selectedLightHypothesis||'Shared');
    addDetail(container,'Native scoring','Matte response with supported emitters');
    addDetail(container,'Preview shadows','WebGL 2 PBR presentation');
    for(const emitter of metric.lights??[]){
      const card=e('article',null,'project-evidence-row');
      card.append(e('strong',emitter.name+' · '+emitter.type));
      addDetail(card,'Intensity',emitter.intensity+' '+emitter.intensityUnit);
      addDetail(card,'Linear RGB',emitter.linearRgb?.map(value=>format(value,2)).join(', ')||'Unavailable');
      if(emitter.type==='directional')addDetail(card,'Ray direction',emitter.rayDirection?.map(value=>format(value,2)).join(', ')||'Unavailable');
      else addDetail(card,'Position',emitter.position?.map(value=>format(value,2)).join(', ')||'Unavailable');
      container.append(card);
    }
    for(const warning of result.nativeReport.warnings??[])
      if(warning.code.includes('LIGHT')||warning.code.includes('SHADOW')){
        const text=e('p',warning.code+' · '+warning.message,'project-evidence-row project-warn');container.append(text);
      }
  }
  function renderEvidence(){
    const result=displayedResult(),container=$('projectEvidenceContent');
    container.replaceChildren();
    for(const node of app.querySelectorAll('[data-evidence]'))node.setAttribute('aria-pressed',String(node.dataset.evidence===session.evidence));
    $('projectWarningCount').textContent=result?.nativeReport?'· '+(result.nativeReport.warnings?.length??0)+' warnings':'· audit unavailable';
    if(!result){container.append(e('p','Fit a chair to see its measurements.'));return;}
    if(session.evidence==='warnings')warningEvidence(container,result);
    if(session.evidence==='views')viewEvidence(container,result);
    if(session.evidence==='candidates')candidateEvidence(container,result);
    if(session.evidence==='camera')cameraEvidence(container,result);
    if(session.evidence==='light')lightEvidence(container,result);
    if(session.evidence==='raw'){
      if(result.nativeRawReport)container.append(e('pre',result.nativeRawReport));
      else container.append(e('p','No native report was produced for this revision.'));
    }
  }
  for(const node of app.querySelectorAll('[data-evidence]'))node.onclick=()=>{session.evidence=node.dataset.evidence;renderEvidence();};
  function maskPNG(pixels,w,h){
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d'),image=ctx.createImageData(w,h);
    for(let i=0;i<pixels.length;i++){
      const value=pixels[i]?255:0;image.data.set([value,value,value,255],i*4);
    }
    ctx.putImageData(image,0,0);return canvas.toDataURL('image/png');
  }
  function geometryIdentity(project) {
    return JSON.stringify({scale:project.scaleMM,fov:project.fov,params:project.params,refine:project.refine,
      photos:project.views.map(({id,role,orbit,outline,occlusion,landmarks})=>({id,role,orbit,outline,occlusion,landmarks}))
        .sort((a,b)=>a.id.localeCompare(b.id))});
  }
  async function nativeRequest(project,result,withTexture){
    const mesh=chair.geometry(result.params,result.scale);mesh.backTilt=result.params.backTilt;
    const views=[],ids=[],points=chair.landmarks(mesh);
    for(const view of result.views){
      const image=await loadImage(view.url),ratio=Math.min(1,360/Math.max(image.naturalWidth,image.naturalHeight)),
        w=Math.max(1,Math.round(image.naturalWidth*ratio)),h=Math.max(1,Math.round(image.naturalHeight*ratio));
      const {target,excluded}=await rasterForView(view,image,w,h);
      if(!target)continue;
      const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,w,h);
      const item={role:view.role,camera:result.poses[view.id],photo:canvas.toDataURL('image/jpeg',.88),
        target:maskPNG(target,w,h),landmarks:view.landmarks.map(mark=>({world:points[mark.key],pixel:[mark.x*w,mark.y*h]})),
        sameFaceHoldout:false};
      if(excluded)item.excluded=maskPNG(excluded,w,h);
      const local=result.patch.views[view.id];
      if(withTexture&&local?.included&&local.outline.length>=3){
        const supported=chair.mask(local.outline,w,h);
        if(local.occlusion.length>=3){
          const holes=chair.mask(local.occlusion,w,h);
          for(let i=0;i<supported.length;i++)if(holes[i])supported[i]=0;
        }
        item.patchMask=maskPNG(supported,w,h);
        item.sameFaceHoldout=view.role==='holdout';
      }
      views.push(item);ids.push(view.id);
    }
    if(views.filter(view=>view.role==='fit').length<2)throw new Error('Native scoring needs two Fit views with full-chair masks.');
    const request={mesh:chair.obj(mesh),fov:result.fov,views,scoreTexture:withTexture&&$('projectScoreTexture').checked};
    if(withTexture&&result.patch.texture&&result.patch.locked){
      const patch=result.patch;
      request.texture=FitLabTexture.placement(mesh,{...patch,transform:patch.acceptedTransform||patch.transform},
        result.scale,textureReference(project,result,patch));
    }
    return {request,ids};
  }
  async function startAudit(withTexture){
    const p=session.project,result=p?.accepted;
    if(!result||jobs.audit||jobs.worker)return;
    if(!window.FitLabNative?.auditProject){notify('Native screen-array is available in the arm64 APK.');return;}
    if(withTexture&&!result.patch.locked){notify('Accept the texture before validation.');return;}
    const pending={id:crypto.randomUUID(),project:p,result,ids:null,withTexture};
    setJob(withTexture?'Comparing fixed albedo and texture':'Running native screen-array');
    jobs.audit=pending;
    if(withTexture)$('projectTextureStatus').textContent='Running paired native scores…';
    try{
      const prepared=await nativeRequest(p,result,withTexture);
      if(jobs.audit!==pending)return;
      pending.ids=prepared.ids;prepared.request.jobId=pending.id;
      const body=JSON.stringify(prepared.request);
      for(let attempt=0;attempt<3;attempt++){
        if(jobs.audit!==pending)return;
        if(window.FitLabNative.auditProject(body))return;
        setJob('Screen-array busy · retrying '+(attempt+1)+' / 3');
        await new Promise(resolve=>setTimeout(resolve,350*(attempt+1)));
      }
      throw Error('Native audit busy or input too large. Geometry retained. Retry the audit.');
    }catch(error){
      if(jobs.audit!==pending)return;
      jobs.audit=null;hidden('projectJob',true);result.auditError=error.message;remember(p);notify(error.message);
      if(withTexture)$('projectTextureStatus').textContent=error.message;
      renderWork();
    }
  }
  window.FitLabProjectAudit=async data=>{
    const pending=jobs.audit;
    if(!pending||data.jobId!==pending.id)return;
    jobs.audit=null;hidden('projectJob',true);
    const {project,result,withTexture,ids}=pending;
    if(project!==session.project||result!==project.accepted)return;
    if(data.error){
      result.auditError=data.error;remember(project);notify(data.error);
      if(withTexture)$('projectTextureStatus').textContent=data.error;
      renderWork();return;
    }
    delete result.auditError;result.nativeViews=ids;result.nativeReport=data.report;result.nativeRawReport=data.nativeRawReport;
    result.nativeGrammar=data.grammar;
    if(data.searchRawReport)result.searchReport=JSON.parse(data.searchRawReport);
    if(withTexture){
      result.textureValidation={fixed:JSON.parse(data.fixedRawReport),texture:JSON.parse(data.textureRawReport),
        fixedRawReport:data.fixedRawReport,textureRawReport:data.textureRawReport,
        passed:data.textureValidated,mode:data.scoringMode};
      $('projectTextureStatus').textContent=data.textureValidated?'Same-face holdout improved with texture.':'Fixed albedo retained. Holdout evidence did not qualify.';
      renderTextureValidation();
    }
    await remember(project);renderWork();event('Screen-array audit ready.');
  };
  $('projectAudit').onclick=()=>startAudit(Boolean(session.project.accepted?.patch.locked));
  $('projectValidateTexture').onclick=()=>startAudit(true);
  $('projectPatchInclude').onchange=eventObject=>{
    const photo=viewPhoto();if(!photo)return;
    patchView(photo).included=eventObject.target.checked;
    if(!eventObject.target.checked&&session.project.patch.referenceId===photo.id)session.project.patch.referenceId=null;
    invalidatePatch(photo.id);changed();renderWork();
  };
  $('projectPatchReference').onclick=()=>{
    const photo=viewPhoto();if(!photo||photo.role!=='fit')return;
    session.project.patch.referenceId=photo.id;invalidatePatch(photo.id);changed();
    event(photo.name+' is the local RGB reference.');renderWork();
  };
  $('projectFace').onchange=eventObject=>{
    const p=session.project;
    if(Object.keys(p.patch.views).length&&!confirm('Change the patch face and clear its local annotations?')){
      eventObject.target.value=p.patch.face;return;
    }
    p.patch={id:crypto.randomUUID(),face:eventObject.target.value,referenceId:null,views:{},fit:null,texture:null,
      locked:false,adjacencyThreshold:p.patch.adjacencyThreshold??.005,transform:transformDefault()};
    comparison=null;changed();renderWork();
  };
  function patchSources(p){
    return p.views.map(photo=>({id:photo.id,role:photo.role,name:photo.name,
      ...(p.patch.views[photo.id]||{anchors:[],outline:[],occlusion:[],included:false})}));
  }
  function decodePatch(image){
    const canvas=document.createElement('canvas');
    canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);
    return ctx.getImageData(0,0,canvas.width,canvas.height);
  }
  function buildNeighborMaps(aligned,threshold){
    const maps=new Map(),views=[];
    for(const [id,source] of aligned){
      const graph=FitLabPixelNeighbors.map(source.rgb,source.mask,FitLabPatchFit.size,FitLabPatchFit.size,threshold);
      maps.set(id,graph);
      views.push({id,role:session.project.views.find(view=>view.id===id)?.role,
        validPixels:graph.validPixels,edges:graph.edges,regions:graph.components.length,
        largestRegion:Math.max(0,...graph.components.map(region=>region.size))});
    }
    return {maps,summary:{threshold,metric:'Euclidean linear RGB',connectivity:8,views}};
  }
  async function comparePatches(quiet=false){
    const p=session.project,inputRevision=p.inputRevision,ref=p.patch.referenceId;
    try{
      const eligible=patchSources(p).filter(view=>view.included);
      if(eligible.length<2||!eligible.some(view=>view.id===ref&&view.role==='fit'))
        throw new Error('Select a Fit reference and mark the same face in a second photo.');
      const aligned=new Map();
      for(const source of eligible){
        const view=p.views.find(photo=>photo.id===source.id),image=await loadImage(view.url);
        const result=FitLabPatchFit.readPixels({...source,pixels:decodePatch(image)});
        if(!result)throw new Error('Mark four valid, ordered landmarks in '+view.name+'.');
        aligned.set(source.id,result);
      }
      const used=eligible.filter(view=>view.role==='fit'&&view.outline.length>=3);
      const footprint=FitLabPatchFit.fitFootprint(used.map(view=>aligned.get(view.id)));
      const rows=new Map();
      for(const view of eligible){
        const data=aligned.get(view.id);
        rows.set(view.id,{rgb:view.id===ref?null:FitLabPatchFit.compare(aligned.get(ref),data,footprint?.mask),
          iou:footprint&&view.outline.length>=3?FitLabPatchFit.overlap(footprint.mask,data.mask):null});
      }
      if(p!==session.project||p.inputRevision!==inputRevision)return;
      const adjacency=buildNeighborMaps(aligned,p.patch.adjacencyThreshold??.005);
      comparison={aligned,footprint,rows,reference:ref,neighbors:adjacency.maps};
      session.neighborSelection=null;
      p.patch.fit={
        footprint:footprint?{cornerHandleRatios:footprint.ratios,armLengths:footprint.lengths,orientationRadians:footprint.angle,meanFitIoU:footprint.meanIoU}:null,
        adjacency:adjacency.summary,
        evidence:eligible.map(view=>{
          const row=rows.get(view.id);
          return {id:view.id,role:view.role,outlineIoU:row.iou,meanLinearRgb:row.rgb?.meanRgb??null,
            comparedSamples:row.rgb?.count??null,coverage:row.rgb?.coverage??null};
        })
      };
      await remember(p);
      if(session.page==='patch')renderWork();
      if(!quiet)event(footprint?'Linked views compared and Bézier footprint fitted.'
        :'Views linked. Trace outlines in two Fit photos to fit the footprint.');
    }catch(error){if(!quiet)notify(error.message);}
  }
  $('projectPatchCompare').onclick=()=>comparePatches();
  function patchCrop(canvas,source,residual){
    const ctx=canvas.getContext('2d'),n=FitLabPatchFit.size,out=ctx.createImageData(n,n);
    const toSRGB=x=>Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055));
    for(let i=0;i<n*n;i++){
      const offset=i*4,p=i*3;
      let rgb=[34,53,74];
      if(residual?.[i]>=0){
        const t=Math.min(1,5*residual[i]);rgb=[36+195*t,54+112*t,74-18*t];
      }else if(source?.mask[i]===1)rgb=[source.rgb[p],source.rgb[p+1],source.rgb[p+2]].map(toSRGB);
      else if((i%n+Math.floor(i/n))%6<2)rgb=[61,85,106];
      out.data.set([...rgb,255],offset);
    }
    ctx.putImageData(out,0,0);
  }
  function drawNeighborMap(){
    if(!comparison)return;
    const p=session.project,view=activeView();
    const id=comparison.neighbors.has(view?.id)?view.id:comparison.reference;
    const photo=p.views.find(item=>item.id===id),graph=comparison.neighbors.get(id);
    const rgb=comparison.aligned.get(id).rgb;
    const canvas=$('projectNeighborCanvas'),ctx=canvas.getContext('2d'),step=canvas.width/graph.width;
    const selected=session.neighborSelection?.viewId===id?session.neighborSelection:null;
    const colour=label=>'hsl('+((label*137.508+181)%360)+' 84% 68%)';
    ctx.fillStyle='#182d43';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.lineCap='round';
    for(let y=0;y<graph.height;y++)for(let x=0;x<graph.width;x++){
      const index=y*graph.width+x,label=graph.labels[index];
      if(label<0)continue;
      const active=!selected||selected.label===label;
      ctx.strokeStyle=active?colour(label):'#38516a';
      ctx.lineWidth=active?1.55:.8;
      for(const {dx,dy,bit} of FitLabPixelNeighbors.forward){
        if(!(graph.links[index]&(1<<bit)))continue;
        if(active){
          const neighbor=((y+dy)*graph.width+x+dx)*3,here=index*3;
          const distance=Math.hypot(rgb[here]-rgb[neighbor],rgb[here+1]-rgb[neighbor+1],rgb[here+2]-rgb[neighbor+2]);
          const hue=195-160*Math.min(1,distance/Math.max(graph.threshold,1e-9));
          ctx.strokeStyle='hsl('+hue+' 96% 72%)';
        }
        ctx.beginPath();ctx.moveTo((x+.5)*step,(y+.5)*step);
        ctx.lineTo((x+dx+.5)*step,(y+dy+.5)*step);ctx.stroke();
      }
      ctx.fillStyle=active?colour(label):'#38516a';
      ctx.fillRect((x+.5)*step-1.6,(y+.5)*step-1.6,3.2,3.2);
    }
    const largest=Math.max(0,...graph.components.map(region=>region.size));
    $('projectNeighborSummary').textContent=photo.name+' · '+graph.validPixels+' valid pixels · '+
      graph.edges+' neighbor connections · '+graph.components.length+' connected regions · largest '+largest+' pixels.';
    if(!selected)$('projectNeighborInspect').textContent='Tap a pixel to inspect its connected region. Excluded and outside pixels have no links.';
  }
  $('projectNeighborCanvas').onclick=eventObject=>{
    if(!comparison)return;
    const active=activeView(),id=comparison.neighbors.has(active?.id)?active.id:comparison.reference;
    const graph=comparison.neighbors.get(id),rect=eventObject.currentTarget.getBoundingClientRect();
    const x=Math.floor((eventObject.clientX-rect.left)*graph.width/rect.width);
    const y=Math.floor((eventObject.clientY-rect.top)*graph.height/rect.height);
    if(x<0||y<0||x>=graph.width||y>=graph.height)return;
    const label=graph.labels[y*graph.width+x];
    if(label<0){
      session.neighborSelection=null;
      $('projectNeighborInspect').textContent='Pixel '+(x+1)+', '+(y+1)+' is outside the included patch or excluded.';
    }else{
      const region=graph.components[label],neighbors=FitLabPixelNeighbors.neighbors(graph,x,y);
      session.neighborSelection={viewId:id,label};
      $('projectNeighborInspect').textContent='Pixel '+(x+1)+', '+(y+1)+' · region '+(label+1)+
        ' has '+region.size+' pixels and '+region.edges+' connections · direct links: '+
        (neighbors.length?neighbors.join(', '):'none')+'.';
    }
    drawNeighborMap();
  };
  $('projectNeighborThreshold').onchange=eventObject=>{
    if(!comparison)return;
    const value=eventObject.target.valueAsNumber,p=session.project;
    if(!Number.isFinite(value)||value<0||value>Math.sqrt(3)){
      eventObject.target.value=p.patch.adjacencyThreshold??.005;
      notify('Enter a linear RGB threshold from 0 to 1.732.');return;
    }
    p.patch.adjacencyThreshold=value;
    const adjacency=buildNeighborMaps(comparison.aligned,value);
    comparison.neighbors=adjacency.maps;
    p.patch.fit.adjacency=adjacency.summary;
    session.neighborSelection=null;
    remember(p);drawNeighborMap();
  };
  function renderPatchComparison(){
    hidden('projectPatchEvidence',!comparison);
    if(!comparison)return;
    const {reference,aligned,rows,footprint}=comparison,view=activeView();
    patchCrop($('projectPatchReferenceImage'),aligned.get(reference));
    patchCrop($('projectPatchCurrentImage'),aligned.get(view?.id));
    patchCrop($('projectPatchResidual'),null,rows.get(view?.id)?.rgb?.residual);
    $('projectNeighborThreshold').value=session.project.patch.adjacencyThreshold??.005;
    drawNeighborMap();
    const list=$('projectPatchRows');list.replaceChildren();
    list.append(e('p',footprint?'Fit mean outline IoU '+format(footprint.meanIoU)+' · dotted yellow boundary'
      :'Trace independent outlines in two Fit photos for a shared footprint.'));
    for(const photo of session.project.views){
      const details=rows.get(photo.id);
      if(!details)continue;
      const row=e('section',null,'project-evidence-row');
      row.append(e('strong',photo.name+' · '+(photo.id===reference?'Reference':roleText(photo.role))));
      addDetail(row,'Patch outline IoU',format(details.iou));
      if(details.rgb){
        addDetail(row,'Photo-to-photo RGB error',format(details.rgb.meanRgb,5));
        addDetail(row,'Coverage',percent(details.rgb.coverage)+' · '+details.rgb.count+' samples');
      }
      list.append(row);
    }
  }
  $('projectTextureOpen').onclick=()=>{
    $('projectTextureStatus').textContent='';
    session.textureTab=session.project.patch.texture?'map':'sources';
    $('projectTextureDialog').showModal();renderTexture();
  };
  for(const node of app.querySelectorAll('[data-texture]'))node.onclick=()=>{session.textureTab=node.dataset.texture;renderTexture();};
  function textureScale(){
    const p=session.project;
    if(!p.scaleMM||!p.accepted||!p.patch.texture)return {u:1,v:1,units:'patch units'};
    try{
      const result=p.accepted,mesh=acceptedMesh();
      const frame=FitLabTexture.placement(mesh,{...p.patch,transform:transformDefault()},result.scale,
        textureReference(p,result));
      return {u:1000*frame.patch_width,v:1000*frame.patch_height,units:'mm'};
    }catch{return {u:1,v:1,units:'patch units'};}
  }
  function renderTexture(){
    const p=session.project,patch=p.patch,texture=patch.texture;
    for(const node of app.querySelectorAll('[data-texture]'))node.setAttribute('aria-pressed',String(node.dataset.texture===session.textureTab));
    hidden('projectTextureSources',session.textureTab!=='sources');hidden('projectTextureMap',session.textureTab!=='map');
    hidden('projectTextureValidation',session.textureTab!=='validation');
    $('projectTextureState').textContent=patch.locked?'Accepted preview material · locked':'Choose and position a patch material';
    const choices=$('projectTextureSourceList');choices.replaceChildren();
    for(const view of patchSources(p)){
      const row=e('div',null,'project-evidence-row');
      row.append(e('strong',view.name+' · '+roleText(view.role)));
      if(view.role==='holdout'){row.append(e('p','Reserved for validation.'));choices.append(row);continue;}
      if(!view.included||view.anchors.length!==4||view.outline.length<3){
        row.append(e('p','Mark this face, four landmarks and its outline first.'));choices.append(row);continue;
      }
      const label=e('label',null,'project-check'),input=e('input');input.type='checkbox';input.checked=view.extract!==false;
      input.onchange=()=>{patch.views[view.id].extract=input.checked;remember();};
      label.append(input,document.createTextNode('Use for next extraction'));row.append(label);choices.append(row);
    }
    $('projectExtract').disabled=Boolean(jobs.extraction)||!patchSources(p).some(view=>view.role==='fit');
    const scale=textureScale();
    $('projectTextureOrigin').textContent=scale.units+' · pivot at patch centre';
    for(const [key,id,unit] of [['u','projectTextureU',scale.u],['v','projectTextureV',scale.v],
      ['width','projectTextureWidth',scale.u],['height','projectTextureHeight',scale.v],['angle','projectTextureAngle',1]]){
      const input=$(id),value=patch.transform[key];
      input.value=Number((value*unit).toFixed(3));input.disabled=!texture||patch.locked;
      const range=key==='width'||key==='height'?[.03*unit,8*unit]:key==='angle'?[-360,360]:[-4*unit,4*unit];
      input.min=range[0];input.max=range[1];input.step='any';
    }
    $('projectTextureEdge').value=patch.transform.repeat?'repeat':'single';
    $('projectTextureEdge').disabled=!texture||patch.locked;
    $('projectTextureCoverage').disabled=!texture?.coveragePNG;
    if(!texture?.coveragePNG)$('projectTextureCoverage').checked=false;
    $('projectTextureReset').disabled=!texture||patch.locked;
    $('projectTextureUndo').disabled=!pendingTextureUndo||!texture||patch.locked;
    $('projectTextureAccept').disabled=!texture||patch.locked;
    hidden('projectTextureUnlock',!patch.locked);
    $('projectValidateTexture').disabled=!p.accepted?.patch.locked||Boolean(jobs.audit);
    if(session.textureTab==='map')drawTextureMap();
    renderTextureValidation();
  }
  let textureDraw=0;
  async function drawTextureMap(){
    const sequence=++textureDraw,patch=session.project.patch,canvas=$('projectTextureCanvas');
    const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    ctx.clearRect(0,0,w,h);ctx.fillStyle='#d9e6ef';ctx.fillRect(0,0,w,h);
    for(let y=0;y<h;y+=16)for(let x=0;x<w;x+=16)if((x/16+y/16)%2===0){
      ctx.fillStyle='#edf4fa';ctx.fillRect(x,y,16,16);
    }
    if(patch.texture){
      const url=$('projectTextureCoverage').checked?patch.texture.coveragePNG:patch.texture.png;
      try{
        const image=await loadImage(url);
        if(sequence!==textureDraw)return;
        const t=patch.transform;
        ctx.save();ctx.translate(w*(.5+t.u),h*(.5+t.v));ctx.rotate(t.angle*Math.PI/180);
        const dw=t.width*w,dh=t.height*h;
        if(t.repeat){
          const tile=document.createElement('canvas');tile.width=Math.max(1,Math.round(dw));tile.height=Math.max(1,Math.round(dh));
          tile.getContext('2d').drawImage(image,0,0,tile.width,tile.height);
          ctx.translate(-dw/2,-dh/2);
          const pattern=ctx.createPattern(tile,'repeat');
          ctx.fillStyle=pattern;ctx.fillRect(-32*w,-32*h,64*w,64*h);
        }else ctx.drawImage(image,-dw/2,-dh/2,dw,dh);
        ctx.restore();
      }catch{/* A stored asset can be reimported if its preview cannot be decoded. */}
    }
    if(sequence!==textureDraw)return;
    ctx.strokeStyle='#056b90';ctx.lineWidth=1;ctx.setLineDash([4,4]);ctx.beginPath();
    ctx.moveTo(w/2,0);ctx.lineTo(w/2,h);ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();ctx.setLineDash([]);
    ctx.fillStyle='#113b54';ctx.font='bold 13px system-ui';ctx.fillText('U →',w-27,h/2-6);ctx.fillText('V ↓',w/2+5,h-7);
    ctx.fillRect(w/2-2,h/2-2,4,4);
  }
  function renderTextureValidation(){
    const rows=$('projectValidationRows');rows.replaceChildren();
    const accepted=session.project?.accepted,validation=accepted?.textureValidation;
    if(!validation){
      rows.append(e('p','Accept a chair and texture, then run the paired native audit.'));return;
    }
    rows.append(e('p',validation.passed?'Independent same-face holdout improved.':'Fixed albedo retained. Independent evidence did not qualify.'));
    for(const view of accepted.views){
      const fixed=nativeView(view,accepted,validation.fixed),texture=nativeView(view,accepted,validation.texture);
      if(!fixed?.rendered_patch||!texture?.rendered_patch)continue;
      const row=e('article',null,'project-evidence-row'),a=fixed.rendered_patch,b=texture.rendered_patch;
      row.append(e('strong',view.name+' · '+roleText(view.role)));
      addDetail(row,'Fixed albedo',format(a.mean_linear_rgb_error,5));
      addDetail(row,'Textured',format(b.mean_linear_rgb_error,5));
      addDetail(row,'Common samples',a.compared_pixels+' / '+a.eligible_pixels);
      addDetail(row,'Silhouette IoU',format(fixed.silhouette_iou));
      addDetail(row,'Contour distance',format(fixed.silhouette_boundary_distance_px,2)+' px');
      rows.append(row);
    }
  }
  function setNewTexture(texture){
    const patch=session.project.patch;
    patch.texture=texture;patch.locked=false;patch.transform=transformDefault();patch.acceptedTransform=null;
    pendingTextureUndo=null;
    session.textureTab='map';
    changed();renderTexture();
    $('projectTextureStatus').textContent=texture.imported?'Imported appearance. Adjust placement before accepting.'
      :percent(texture.accepted/(texture.size**2))+' of the texture grid supported. '
       +(texture.grainAngle==null?'Grain direction unresolved.':'Estimated grain angle '+texture.grainAngle+'°. Tile scale and phase are unverified.');
  }
  $('projectExtract').onclick=async ()=>{
    if(jobs.extraction)return;
    const p=session.project,inputRevision=p.inputRevision,job={cancelled:false};
    jobs.extraction=job;renderTexture();
    $('projectTextureStatus').textContent='Preparing registered source photos…';
    try{
      const views=patchSources(p).filter(view=>view.extract!==false&&view.included&&view.role==='fit');
      const photos=new Map();
      for(const view of views){
        const item=p.views.find(photo=>photo.id===view.id);
        photos.set(view.id,await loadImage(item.url));
      }
      const texture=await FitLabTexture.extract(views,photos,(row,total)=>{
        if(!job.cancelled)$('projectTextureStatus').textContent='Extracting appearance · '+row+' / '+total+' rows';
      });
      if(job.cancelled||p!==session.project||p.inputRevision!==inputRevision)return;
      texture.sources=views.filter(view=>texture.sourceIDs.includes(view.id)).map(view=>{
        const photo=p.views.find(item=>item.id===view.id);
        return {id:view.id,originalHash:photo.originalHash};
      });
      jobs.extraction=null;setNewTexture(texture);
    }catch(error){if(!job.cancelled)$('projectTextureStatus').textContent=error.message;}
    finally{if(jobs.extraction===job){jobs.extraction=null;renderTexture();}}
  };
  $('projectTextureDialog').addEventListener('close',()=>{
    if(jobs.extraction){jobs.extraction.cancelled=true;jobs.extraction=null;}
    if(session.page==='patch')renderWork();
  });
  $('projectTextureCoverage').onchange=drawTextureMap;
  const textureFields={projectTextureU:'u',projectTextureV:'v',projectTextureWidth:'width',projectTextureHeight:'height',projectTextureAngle:'angle'};
  function editTexture(next){
    const patch=session.project.patch;
    if(patch.locked||!patch.texture)return;
    pendingTextureUndo={...patch.transform};
    patch.transform=next;changed();renderTexture();
  }
  for(const [id,key] of Object.entries(textureFields)){
    $(id).onchange=()=>{
      const p=session.project,scale=textureScale(),
        unit=key==='width'||key==='u'?scale.u:key==='height'||key==='v'?scale.v:1;
      const input=$(id);
      const value=input.valueAsNumber/unit;
      if(!Number.isFinite(value)||value*unit<Number(input.min)||value*unit>Number(input.max)){
        $('projectTextureStatus').textContent='Enter a value within the supported placement range.';renderTexture();return;
      }
      const current=p.patch.transform,next={...current,[key]:value};
      if($('projectAspect').checked&&(key==='width'||key==='height')){
        const other=key==='width'?'height':'width';next[other]=current[other]*value/current[key];
        if(next[other]<.03||next[other]>8){renderTexture();return;}
      }
      editTexture(next);
    };
  }
  $('projectTextureEdge').onchange=()=>editTexture({...session.project.patch.transform,repeat:$('projectTextureEdge').value==='repeat'});
  $('projectTextureReset').onclick=()=>editTexture(transformDefault());
  $('projectTextureUndo').onclick=()=>{
    if(!pendingTextureUndo||session.project.patch.locked)return;
    session.project.patch.transform=pendingTextureUndo;pendingTextureUndo=null;changed();renderTexture();
  };
  $('projectTextureUnlock').onclick=()=>{
    session.project.patch.locked=false;changed();renderTexture();
    $('projectTextureStatus').textContent='Unlocked. The prior accepted revision remains available.';
  };
  $('projectTextureAccept').onclick=async ()=>{
    const p=session.project,patch=p.patch,previous=p.accepted;
    if(!patch.texture)return;
    const bytes=Uint8Array.from(atob(patch.texture.png.split(',')[1]),c=>c.charCodeAt(0));
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    patch.texture.sha256=Array.from(new Uint8Array(hash),value=>value.toString(16).padStart(2,'0')).join('');
    patch.locked=true;patch.acceptedTransform={...patch.transform};p.inputRevision++;
    if(previous&&previous.geometryIdentity===geometryIdentity(p)){
      p.accepted={...previous,id:crypto.randomUUID(),number:previous.number+1,inputRevision:p.inputRevision,patch:structuredClone(patch)};
      for(const field of ['nativeReport','nativeRawReport','nativeGrammar','nativeViews','searchReport','textureValidation'])delete p.accepted[field];
      $('projectTextureStatus').textContent='Texture accepted for preview. Validate before enabling it for scoring.';
    }else $('projectTextureStatus').textContent='Texture saved. Fit or refit the chair before native validation.';
    if(!await remember(p))p.accepted=previous;
    renderTexture();
  };
  const textureCanvas=$('projectTextureCanvas'),pointers=new Map();
  let textureGesture=null;
  function mapPointer(eventObject){
    const rect=textureCanvas.getBoundingClientRect();
    return [(eventObject.clientX-rect.left)/rect.width,(eventObject.clientY-rect.top)/rect.height];
  }
  function pairInfo(points){
    const [a,b]=points,dx=b[0]-a[0],dy=b[1]-a[1];
    return {centre:[(a[0]+b[0])/2,(a[1]+b[1])/2],separation:Math.hypot(dx,dy),angle:Math.atan2(dy,dx)};
  }
  function finishGesture(){
    if(!textureGesture)return;
    const p=session.project,history=textureGesture.transform;
    if(textureGesture.moved&&p&&p.patch===textureGesture.patch){
      pendingTextureUndo=history;changed();renderTexture();
    }
    textureGesture=null;
  }
  textureCanvas.onpointerdown=eventObject=>{
    const patch=session.project.patch;
    if(patch.locked||!patch.texture||pointers.size>=2)return;
    eventObject.preventDefault();textureCanvas.setPointerCapture(eventObject.pointerId);
    pointers.set(eventObject.pointerId,mapPointer(eventObject));
    if(!textureGesture)textureGesture={patch,transform:{...patch.transform},start:{...patch.transform},moved:false};
    textureGesture.anchor=pointers.size===1?[...pointers.values()][0]:pairInfo([...pointers.values()]);
    textureGesture.start={...patch.transform};
  };
  textureCanvas.onpointermove=eventObject=>{
    if(!textureGesture||!pointers.has(eventObject.pointerId))return;
    pointers.set(eventObject.pointerId,mapPointer(eventObject));
    const {anchor,start,patch}=textureGesture,next={...start};
    if(pointers.size===2){
      const pair=pairInfo([...pointers.values()]),scale=pair.separation/Math.max(.015,anchor.separation);
      next.u+=pair.centre[0]-anchor.centre[0];next.v+=pair.centre[1]-anchor.centre[1];
      next.width=Math.max(.03,Math.min(8,next.width*scale));
      next.height=Math.max(.03,Math.min(8,next.height*scale));
      next.angle=((next.angle+(pair.angle-anchor.angle)*180/Math.PI+540)%360)-180;
    }else{
      const point=[...pointers.values()][0];next.u+=point[0]-anchor[0];next.v+=point[1]-anchor[1];
    }
    next.u=Math.max(-4,Math.min(4,next.u));next.v=Math.max(-4,Math.min(4,next.v));
    if(Math.abs(next.u-start.u)+Math.abs(next.v-start.v)+Math.abs(next.width-start.width)+Math.abs(next.angle-start.angle)>.003)
      textureGesture.moved=true;
    patch.transform=next;drawTextureMap();
  };
  function pointerEnd(eventObject){
    if(!pointers.delete(eventObject.pointerId)||!textureGesture)return;
    if(!pointers.size){finishGesture();return;}
    textureGesture.start={...textureGesture.patch.transform};textureGesture.anchor=[...pointers.values()][0];
  }
  textureCanvas.onpointerup=pointerEnd;
  textureCanvas.onpointercancel=pointerEnd;
  textureCanvas.onclick=eventObject=>{
    const patch=session.project.patch,texture=patch.texture;
    if(!$('projectTextureCoverage').checked||!texture?.sourceMasks)return;
    let [u,v]=FitLabTexture.uv(...mapPointer(eventObject),patch.transform);
    if(patch.transform.repeat){u-=Math.floor(u);v-=Math.floor(v);}
    const i=Math.floor(v*texture.size)*texture.size+Math.floor(u*texture.size);
    const mask=u>=0&&u<1&&v>=0&&v<1?texture.sourceMasks[i]:0;
    const photos=texture.sourceIDs.filter((_,index)=>mask&(1<<index))
      .map(id=>session.project.views.find(view=>view.id===id)?.name||id);
    $('projectTextureStatus').textContent=photos.length?'This texel is supported by '+photos.join(', ')+'.':'No accepted source at this texel.';
  };
  function safeFilename(p,result){
    return (p.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'chair').slice(0,60)+(FitDimensions.eligible(result)?'-approved-r':'-draft-r')+result.number;
  }
  function artifactContents(p,result){
    const stem=safeFilename(p,result),mesh=chair.geometry(result.params,result.scale);
    const sourceLight=chair.auditLight(result);
    const text=(name,data,type='text/plain')=>({name:stem+name,data,type});
    const obj=text('.obj',chair.obj(mesh)),grammar=text('.p3d',chair.grammar(result.params,result.scale,sourceLight));
    // Confirm the editable P3D and the OBJ contain the same scaled chair.
    const parsed=FitLabGrammar.parse(grammar.data).mesh;
    const records=obj.data.split('\n'),vertices=records.filter(l=>l.startsWith('v ')),faces=records.filter(l=>l.startsWith('f '));
    if(vertices.length!==parsed.vertices.length||faces.length!==parsed.triangles.length||
      vertices.some((l,i)=>l.slice(2).split(' ').some((v,j)=>!Number.isFinite(+v)||Math.abs(+v-parsed.vertices[i][j])>1e-6))||
      faces.some((l,i)=>l.slice(2).split(' ').some((v,j)=>+v!==parsed.triangles[i].v[j]+1)))
      throw Error('P3D and OBJ differ. Verify scale and retry the fit.');
    const items=[['OBJ mesh',obj],['P3D grammar',grammar]];
    if(result.attempts)items.push(['Fit attempts',text('-search.json',JSON.stringify({attempts:result.attempts,bestIndex:result.bestIndex,precision:result.precision,edgeWarning:result.edgeWarning}),'application/json')]);
    if(p.motion)items.push(['Motion keyframes',text('-motion.json',JSON.stringify(p.motion),'application/json')]);
    if(p.grammarDraft?.base===result.id)items.push(['Edited draft',text('-draft.p3d',p.grammarDraft.text)]);
    const curves=window.FitLabSavedCurves?.(p);
    if(curves && result===p.accepted){
      items.push(['Curve grammar',text('-curves.p3d',chair.applyLight(curves.after,sourceLight))]);
      items.push(['Curve controls',text('-controls.json',JSON.stringify({version:1,units:curves.units,controls:curves.paths,
        scores:curves.scores,changed:curves.changed,cameras:curves.views.map(v=>v.cam)}),'application/json')]);
    }
    const fields=FitLabFields.pack(p);
    if(fields.views.length)items.push(['Pixel Field records',text('-fields.json',JSON.stringify(fields),'application/json')]);
    if(result.nativeRawReport)items.push(['Native screen-array JSON',text('-native.json',result.nativeRawReport,'application/json')]);
    if(result.textureValidation){
      items.push(['Native fixed-albedo comparison',text('-fixed-albedo.json',result.textureValidation.fixedRawReport,'application/json')]);
      items.push(['Native textured comparison',text('-textured.json',result.textureValidation.textureRawReport,'application/json')]);
    }
    const patch=result.patch,asset=patch.locked?patch.texture:null;
    const appearance=asset&&{name:stem+'-appearance.png',data:asset.png.split(',')[1],type:'image/png',binary:true};
    if(appearance)items.push(['Accepted texture PNG',appearance]);
    const manifest={
      format:'fitlab-project-artifacts/v1',revision:result.number,project:p.name,
      dimensions:result.dimensions||null,approval:FitDimensions.eligible(result)?'approved':'draft',evidence:result.evidence||null,
      inputRevision:result.inputRevision,units:result.units,axes:'Y up, front +Z',
      fields:result.params,fov:result.fov,fitLoss:result.loss,geometryScores:result.scores,
      nativeAudit:result.nativeRawReport?stem+'-native.json':null,
      scoringMaterial:result.textureValidation?.mode==='texture'?'Accepted appearance':'Fixed albedo',
      views:result.views.map(({id,name,role,originalHash,orientation,sourceWidth,sourceHeight,origin,outline,occlusion,landmarks,autoMask,segmentation,seeds,ignored})=>({
        id,name,role,originalHash,orientation,sourceWidth,sourceHeight,origin,outline,occlusion,landmarks,autoMask,segmentation,seeds,ignored,camera:result.poses[id],
        nativeView:(result.nativeViews??[]).includes(id)?'view-'+result.nativeViews.indexOf(id):null
      })),
      patch:{
        id:patch.id,face:patch.face,referenceId:patch.referenceId,views:patch.views,
        localPhotoComparison:patch.fit,acceptedTransform:patch.acceptedTransform||null,
        texture:asset?{file:appearance.name,sha256:asset.sha256,source:asset.imported?'Imported appearance':'Extracted appearance',
          sources:asset.sources||null,grainAngle:asset.grainAngle??null,sourceIDs:asset.sourceIDs??null,
          filter:'Bilinear · supported taps only',coordinateConvention:'Top-left image origin, U right, V down',
          support:asset.support??null,sourceMasks:asset.sourceMasks??null,gridSize:asset.size??null}:null
      }
    };
    if(asset){
      mesh.backTilt=result.params.backTilt;
      const placement=FitLabTexture.placement(mesh,{...patch,transform:patch.acceptedTransform||patch.transform},
        result.scale,textureReference(p,result,patch));
      delete placement.pixels;
      manifest.patch.texture.worldPlacement=placement;
    }
    items.push(['Revision and patch evidence',text('-project.json',JSON.stringify(manifest,null,2)+'\n','application/json')]);
    return items;
  }
  // Deterministic ZIP with stored entries keeps native report bytes unchanged.
  function zipArtifacts(items){
    const encoder=new TextEncoder(),entries=[],central=[];
    const crc32=bytes=>{
      let crc=0xffffffff;
      for(const element of bytes){
        crc^=element;
        for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
      }
      return (crc^0xffffffff)>>>0;
    };
    let offset=0,centralSize=0;
    for(const item of items){
      const name=encoder.encode(item.name),data=item.binary?Uint8Array.from(atob(item.data),s=>s.charCodeAt(0)):encoder.encode(item.data);
      const local=new Uint8Array(30+name.length),ref=new DataView(local.buffer),checksum=crc32(data);
      ref.setUint32(0,0x04034b50,true);ref.setUint16(4,20,true);
      ref.setUint16(12,33,true);ref.setUint32(14,checksum,true);ref.setUint32(18,data.length,true);
      ref.setUint32(22,data.length,true);ref.setUint16(26,name.length,true);local.set(name,30);
      const record=new Uint8Array(46+name.length),meta=new DataView(record.buffer);
      meta.setUint32(0,0x02014b50,true);meta.setUint16(4,20,true);meta.setUint16(6,20,true);meta.setUint16(14,33,true);
      meta.setUint32(16,checksum,true);meta.setUint32(20,data.length,true);meta.setUint32(24,data.length,true);
      meta.setUint16(28,name.length,true);meta.setUint32(42,offset,true);record.set(name,46);
      entries.push(local,data);central.push(record);offset+=local.length+data.length;centralSize+=record.length;
    }
    const end=new Uint8Array(22),directory=new DataView(end.buffer);
    directory.setUint32(0,0x06054b50,true);directory.setUint16(8,items.length,true);directory.setUint16(10,items.length,true);
    directory.setUint32(12,centralSize,true);directory.setUint32(16,offset,true);
    return new Blob([...entries,...central,end],{type:'application/zip'});
  }
  function downloadBlob(blob,name){
    const url=URL.createObjectURL(blob),link=e('a');
    link.href=url;link.download=name;document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function exportArtifact(item){
    if(window.FitLabAndroid){
      const saved=item.binary?window.FitLabAndroid.saveBinary?.(item.name,item.data):window.FitLabAndroid.saveText(item.name,item.data);
      if(!saved)notify('Finish the pending save or choose a smaller file.');
      return;
    }
    downloadBlob(new Blob([item.binary?Uint8Array.from(atob(item.data),c=>c.charCodeAt(0)):item.data],{type:item.type}),item.name);
  }
  function exportBundle(files,name){
    const zip=zipArtifacts(files);
    if(!window.FitLabAndroid){downloadBlob(zip,name);return;}
    const reader=new FileReader();
    reader.onload=()=>exportArtifact({name,data:String(reader.result).split(',')[1],binary:true,type:'application/zip'});
    reader.onerror=()=>notify('Could not prepare the export bundle.');
    reader.readAsDataURL(zip);
  }
  $('projectExportOpen').onclick=()=>{
    const p=session.project,r=p.accepted;
    if(!r)return;
    let files;
    try{files=artifactContents(p,r)}catch(error){notify('Export stopped. '+error.message);return}
    const list=$('projectExportItems');
    $('projectExportSummary').textContent=(FitDimensions.eligible(r)?'Approved revision ':'Draft revision ')+r.number+' · '+r.units+(r.nativeRawReport?' · Native audit included':' · Native audit unavailable');
    list.replaceChildren(button('Save revision bundle',()=>exportBundle(files.map(([,item])=>item),safeFilename(p,r)+'.zip'),'project-primary'));
    for(const [label,item] of files)list.append(button(label,()=>exportArtifact(item)));
    $('projectExportDialog').showModal();
  };
  // The source inspector stores evidence on the original view and publishes
  // explicitly accepted outlines through the normal project invalidation path.
  window.FitLabFieldProject={
    current:()=>session.project,
    selected:()=>session.view,
    save:remember,
    async edit(project,changes){
      if(!project||project!==session.project)return false;
      const next={...project,...changes};
      if(!await remember(next))return false;
      Object.assign(project,next);guide();
      return true;
    }
  };
  window.FitLabFlowProject={
    context(){
      const project=session.project;
      if(!project || session.page!=='patch')return null;
      return {projectId:project.id,selected:session.view,face:project.patch.face,
        views:project.views.map(photo=>({id:photo.id,name:photo.name,hash:photo.originalHash,role:photo.role,
          mask:project.patch.views[photo.id]?.outline||[],exclusions:[photo.occlusion,
            project.patch.views[photo.id]?.occlusion].filter(poly=>poly?.length>=3),
          saved:photo.flowEvidence||null}))};
    },
    async save(projectId,viewId,hash,evidence){
      const p=session.project,photo=p?.views.find(row=>row.id===viewId);
      if(p?.id!==projectId || !photo || photo.originalHash!==hash)return false;
      photo.flowEvidence=evidence;
      return remember(p);
    },
    async apply(projectId,viewId,hash,record){
      const p=session.project,photo=p?.views.find(row=>row.id===viewId);
      if(p?.id!==projectId || !photo || photo.originalHash!==hash || !record.owner)return false;
      if((p.patch.face==='back-front'&&record.owner!==6)||(p.patch.face==='seat-top'&&record.owner!==5)){
        notify('The surface must match the named project face.');return false;
      }
      const annotation=patchView(photo);
      if((annotation.anchors.length||annotation.outline.length)&&!confirm('Replace the landmarks and outline for this view with the reviewed surface?'))return false;
      const normalized=([x,y])=>({x:x/record.width,y:y/record.height});
      annotation.anchors=record.anchors.map(normalized);
      annotation.outline=record.points.map(normalized);
      annotation.included=true;
      annotation.flowRecordId=record.id;
      annotation.flowRevision=record.revision;
      if(!p.patch.referenceId && photo.role==='fit')p.patch.referenceId=photo.id;
      invalidatePatch(photo.id);
      const ok=await changed();
      if(p===session.project){renderWork();event('Reviewed source pixels applied to '+photo.name+'.');}
      return ok;
    }
  };
  function motionOptions(p){
    return {motion:p.motion,saveMotion:motion=>{p.motion=motion;return remember(p)}};
  }
  function editGrammar(){
    const p=session.project,r=displayedResult();
    point(3);
    FitLabGrammar.open({project:p,result:r,save:()=>remember(p),exportArtifact,motionOptions:()=>motionOptions(p),
      point,done:guide});
  }
  $('grammarHome').onclick=()=>{openProject(createProject('Chair design'));editGrammar()};
  $('stepGrammar').onclick=$('editGrammar').onclick=editGrammar;
  $('stepMotion').onclick=()=>{
    const p=session.project,r=displayedResult();
    if(p.grammarDraft?.base===(r?.id??null)){
      try{
        const data=FitLabGrammar.parse(p.grammarDraft.text);
        point(4);
        FitLabStudio({name:p.name+' · saved draft',...data,views:[],...motionOptions(p),openMotion:true,onExit:guide});
        return;
      }catch(error){notify(error.message);editGrammar();return}
    }
    if(session.page!=='result')showPage('result');
    $('editMotion').click();
  };
  $('editMotion').onclick=()=>$('studioProject').onclick(true);
  // Narrow project boundary. AI tools never receive store handles or native bridge objects.
  window.FitLabProjectAI={
    current:()=>session.project,
    result:()=>session.project?displayedResult():null,
    selected:()=>session.view,
    busy:()=>!!(window.ObjectFlow?.busy()||jobs.worker||jobs.preparing||jobs.audit||jobs.extraction||openImport),
    async update(p,changes,input=false){
      if(!p||session.project!==p||this.busy())throw Error('Reopen the project after the current job finishes.');
      const next={...p,...changes};
      if(input){next.inputRevision++;delete next.fitIssue}
      if(!await remember(next))throw Error('Storage full. No changes saved.');
      Object.assign(p,next);
      if(session.project===p)showPage(input&&p.views.length?'review':session.page);
    },
    async fit(p,signal){
      if(!p||session.project!==p||this.busy())throw Error('Finish any active job before fitting.');
      if(p.views.filter(v=>v.role==='fit').length<2)throw Error('Add at least two Fit views.');
      const old=p.candidate;
      await runFit(true);
      const worker=jobs.worker;
      while(worker&&jobs.worker===worker){
        if(signal.aborted){cancelJob();throw Error('Fit stopped.')}
        await new Promise(resolve=>setTimeout(resolve,80));
      }
      if(!p.candidate||old===p.candidate)throw Error(p.fitIssue||'Fit cancelled.');
    },
    async audit(p,signal){
      if(!p||session.project!==p||this.busy()||!p.accepted||p.candidate||stale(p))
        throw Error('Accept the current fit and finish any pending job first.');
      if(!window.FitLabNative?.auditProject)throw Error('Native screen-array requires the ARM64 build.');
      await startAudit(false);
      const audit=jobs.audit;
      while(audit&&jobs.audit===audit){
        if(signal.aborted){cancelJob();throw Error('Audit stopped.')}
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      if(p.accepted.auditError||!p.accepted.nativeReport)throw Error(p.accepted.auditError||'Audit unavailable.');
      return p.accepted.nativeReport.warnings||[];
    },
    async addReference(url,file,width,height){
      const current=session.project,p=current||Object.assign(newPhotoProject(),{name:'AI concept',automatic:false});
      if(this.busy()||p.views.length>=8)throw Error('Choose a project with a free photo slot.');
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),
        n=>n.toString(16).padStart(2,'0')).join('');
      const view=photoItem({originalHash:hash,originalBytes:file.size,name:'AI concept '+(p.views.length+1),url,originalFile:file,
        sourceWidth:width,sourceHeight:height,previewWidth:width,previewHeight:height},p.views.length,{origin:'ai',role:'holdout'});
      const next={...p,inputRevision:p.inputRevision+1,views:[...p.views,view]};
      delete next.fitIssue;
      if(!await remember(next))throw Error('Project storage full. Use Save PNG.');
      if(session.project!==current)return;
      Object.assign(p,next);
      if(!current)openProject(p);
      session.view=view.id;showPage('photos');
    },
    savePNG:data=>exportArtifact({name:'fitlab-concept.png',binary:true,data,type:'image/png'})
  };
  window.FitLabProjectBack=()=>{
    for(const id of ['outlineDialog','coachSheet','objectEditor'])if($(id).open){$(id).close();return true}
    if($('grammarDialog').open){$('grammarClose').click();return true}
    if(window.FitLabCloseField?.() || window.FitLabCloseCurves?.())return true;
    if(window.FitLabFlowClose?.())return true;
    if(app.hidden){$('projectReturn').click();return true;}
    for(const id of ['projectTextureDialog','projectExportDialog'])if($(id).open){$(id).close();return true;}
    if(session.project){toProjects();return true;}return false;
  };
  if(new URLSearchParams(location.search).get('native')==='1'){
    app.hidden=true;
  }else loadProjects();
})();
