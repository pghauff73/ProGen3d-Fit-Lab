(()=> {
  'use strict';
  const $=id=>document.getElementById(id), dialog=$('curveDialog'), store=FitLabFieldProject;
  const canvas=$('curveCanvas'),g=canvas.getContext('2d'),fix=v=>v==null?'—':v.toFixed(2);
  let model,project,photos=[],active=true,view=0,worker,epoch=0,serial=0,queryId=0,stamp;
  let orbit=false,yaw=-.61,pitch=.36,zoom=1,drag,locked=[];
  const status=s=>{$('curveMessage').textContent=s};
  const identity=p=>JSON.stringify([p.inputRevision,p.scaleMM,p.accepted?.id,p.views.map(v=>[v.id,v.originalHash,v.pixelField?.revision])]);
  const mean=rows=>{const valid=rows.filter(p=>p.n);return valid.length?valid.reduce((s,p)=>s+p.mean,0)/valid.length:null};
  function toggle(busy){
    for(const el of $('curveLocks').querySelectorAll('input'))el.disabled=busy;
    $('curveConsensus').disabled=busy;
    $('curveRun').disabled=busy;$('curveStop').disabled=!busy;
    $('curveKeep').disabled=busy||!model||!active;
    $('curveUndo').disabled=busy||!project?.curveAccepted;
    $('studioCurves').disabled=busy||!model;
    $('curveCompare').disabled=busy||!model;
    $('curveCompare').textContent=active?'Show original':'Show fitted';
    $('curveDownload').disabled=busy||!model;
    $('curveControls').disabled=busy||!model;
    $('curveWire').disabled=busy||!model?.wire;
    $('curveWire').hidden=Boolean(project);
  }
  function stop(){
    ++epoch;
    worker?.terminate();worker=null;queryId=0;toggle(false);
  }
  $('curveStop').onclick=()=>{stop();status('Stopped. Kept the previous fit.')};
  function line(points,color,width=2){
    g.strokeStyle=color;g.lineWidth=width;g.beginPath();points.forEach(([x,y])=>g.lineTo(x,y));g.stroke();
  }
  // The mesh provides orientation context. Curves stay visible through the hull.
  function faces(r){
    if(r.kind==='project'){
      const mesh=FitLabChair.geometry(r.params,r.scale);
      return mesh.triangles.map(t=>[t.part,t.v.map(i=>mesh.vertices[i])]);
    }
    const out=[];
    Object.values(FitLabAssets.chair.rings).forEach((rings,id)=>{
      out.push([id,rings[0]],[id,rings.at(-1)]);
      for(let j=1;j<rings.length;j++){
        const prev=rings[j-1],row=rings[j];
        row.forEach((pt,i)=>{
          const k=(i+1)%row.length;
          out.push([id,[prev[i],prev[k],row[k],pt]]);
        });
      }
    });
    return out;
  }
  let surface=[];
  function spatial(){
    const paths=active?model.paths:model.original;
    const all=Object.values(paths).flat();
    const bounds=[0,1,2].map(i=>[Math.min(...all.map(p=>p[i])),Math.max(...all.map(p=>p[i]))]);
    const factor=canvas.height*.78*zoom/Math.max(...bounds.map(([a,b])=>b-a));
    function rotate(p){
      const [x,y,z]=p.map((v,i)=>v-(bounds[i][0]+bounds[i][1])/2);
      const a=x*Math.cos(yaw)-z*Math.sin(yaw),b=x*Math.sin(yaw)+z*Math.cos(yaw);
      return [canvas.width/2+factor*a,canvas.height/2-factor*(y*Math.cos(pitch)-b*Math.sin(pitch)),
              y*Math.sin(pitch)+b*Math.cos(pitch)];
    }
    if($('curveSolid').checked){
      const sorted=surface.map(([id,pts])=>{
        const q=pts.map(rotate);
        return {id,q,z:q.reduce((a,p)=>a+p[2],0)/q.length};
      }).sort((a,b)=>a.z-b.z);
      for(const {q,id} of sorted){
        const [a,b,c]=q;
        const shade=Math.max(0,Math.min(1,Math.abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]))/
          Math.max(1,Math.hypot(b[0]-a[0],b[1]-a[1],factor*(b[2]-a[2]))*Math.hypot(c[0]-a[0],c[1]-a[1],factor*(c[2]-a[2])))));
        g.fillStyle=g.strokeStyle='hsl('+(id<2?'38 26% ':'26 34% ')+((id<2?69:54)+shade*18)+'%)';
        g.lineWidth=.85;g.beginPath();q.forEach(([x,y])=>g.lineTo(x,y));g.closePath();g.fill();g.stroke();
      }
    }
    for(const [key,ctrl] of Object.entries(paths)){
      const points=ctrl.map(p=>rotate(p).slice(0,2)),changed=model.changed.includes(key);
      if(changed && $('curveHandles').checked){
        line(points,'#c47235',1.3);
        g.fillStyle='#9c4215';
        for(const [x,y] of points)g.fillRect(x-3,y-3,6,6);
      }
      g.beginPath();g.moveTo(...points[0]);g.bezierCurveTo(...points.slice(1).flat());
      g.strokeStyle=changed?'#007972':'#6b8094';g.lineWidth=changed?3:1.4;g.stroke();
    }
  }
  function draw(){
    if(!model)return;
    const w=canvas.width,h=canvas.height;
    g.fillStyle='#edf3f5';g.fillRect(0,0,w,h);
    if(orbit){spatial();return}
    const v=model.views[view],c=v.cam,im=photos[view];
    const sc=Math.min(w/c.width,h/c.height)*zoom;
    g.save();g.translate(w/2,h/2);g.scale(sc,sc);g.translate(-c.width/2,-c.height/2);
    if(im?.naturalWidth)g.drawImage(im,0,0,c.width,c.height);
    for(const [k,pts] of Object.entries(v.projected)){
      if(!active||$('curveOverlay').checked)line(pts,'#d32b68',4/sc);
      if(active)line(model.adjusted[view][k],'#00c7bc',2.6/sc);
    }
    if($('curveDots').checked)for(const p of v.points){
      g.fillStyle=p.linked?'#783cd5':p.role==='check'?'#ff9e19':'#193b66';
      const size=(p.role==='check'?5:3)/sc;g.fillRect(p.x-size/2,p.y-size/2,size,size);
    }
    g.restore();
  }
  function review(){
    if(!model)return;
    const {changed,scores,views}=model,v=views[view],s=scores.check;
    $('curvePick').value=String(view);
    const pair=[s.before[view],s.after[view]];
    const rows=[['Check mean · px',...pair.map(p=>fix(p.mean))],['Check RMS · px',...pair.map(p=>fix(p.rms))],
      ['Fit mean · px',fix(scores.fit.before[view].mean),fix(scores.fit.after[view].mean)]];
    if(v.iou&&!model.validation&&!model.locked.length)rows.push(['Mask IoU · %',...v.iou.map(n=>fix(n*100))]);
    if(v.withheld&&!model.validation&&!model.locked.length)rows.push(['Withheld view · px',...v.withheld.map(fix)]);
    if(v.mask)rows.push(['Base mask IoU · %',fix(v.mask.iou*100),'—']);
    const body=$('curveScores');body.replaceChildren();
    for(const row of rows){
      const tr=document.createElement('tr');
      row.forEach(x=>{const td=document.createElement('td');td.textContent=x;tr.append(td)});
      body.append(tr);
    }
    const worse=views.map((v,i)=>s.after[i].mean>s.before[i].mean?i+1:null).filter(Boolean);
    $('curveSummary').textContent=(active?'Fitted':'Original')+' · '+changed.length+' / '+Object.keys(model.paths).length+
      ' curves adjusted · '+fix(mean(s.before))+' → '+fix(mean(s.after))+' px across check views';
    const held=views.map((v,i)=>v.role==='holdout'?i:-1).filter(i=>i>=0);
    if(project&&held.length){
      const avg=group=>fix(mean(held.map(i=>group[i])));
      $('curveSummary').textContent+=' · Holdout cameras '+avg(s.before)+' → '+avg(s.after)+' px';
    }
    $('curveInfo').textContent=pair[0].n+' check points · '+v.cam.width+' × '+v.cam.height+' · FOV '+fix(v.cam.vfov_deg)+'°'+
      (project?' · '+v.hidden+' hidden samples · '+v.linked+' linked trace points':'')+
      (worse.length?' · Higher error in views '+worse.join(', '):'');
    $('curveNote').textContent=project?model.initialization+'. '+(model.native?'Native screen-array':'Browser')+
      ' depth checks. Project edges come from working previews and linked original-resolution trace points. Base IoU excludes added sweeps. Verify camera alignment before saving.':
      model.validation?'The ten fixed cameras test edge handles. With all curves unlocked, leaving out one camera at a time scored 2.03 px against 2.02 px for the original. Keep the original for new views.':
      'The ten views use fixed cameras and nominal scale. With all curves unlocked, withholding each camera in turn raised mean error from 2.02 to 2.82 px. Keep the original for new views. Mask IoU and withheld scores apply only to the unlocked fit.';
    if(project){
      const gate=FitEvidence.curveDecision(model);
      $('curveNote').textContent=gate.reason+(gate.passed?' · Can be used in the chair export. ':' · Draft only. The last verified curves or original chair remain active. ')+$('curveNote').textContent;
    }
    draw();
  }
  function show(r){
    model=r;active=true;surface=faces(r);
    $('curveConsensus').checked=!!r.validation;
    $('curveEvidence').textContent=r.validation?
      (r.changed.length?'Supported '+r.changed.length+' of '+Object.keys(r.validation).length+' proposed curves. ':'No proposed curves passed. Original retained. ')+
      'Each curve needs at least three fitting cameras and a gain on every omitted camera. Controls JSON includes the tests.':
      'Exploratory fit. Enable cross-checking to test each curve with one fitting camera left out.';
    const decision=FitEvidence.curveDecision(r);
    $('curveKeep').textContent=decision.passed?'Save verified curves':'Save as draft';
    $('curveDownload').title=decision.passed?'Verified on check cameras':'Candidate for inspection only';
    $('curvePick').replaceChildren(...r.views.map((v,j)=>new Option((j+1)+' · '+v.label+' · '+v.role,j)));
    $('curveLocks').replaceChildren();
    for(const key of Object.keys(r.original)){
      const label=document.createElement('label'),box=document.createElement('input');
      box.type='checkbox';box.checked=locked.includes(key);
      box.onchange=()=>{locked=box.checked?[...locked,key]:locked.filter(k=>k!==key);status('Run Auto fit to apply these locks.')};
      label.append(box,document.createTextNode(key));$('curveLocks').append(label);
    }
    toggle(false);review();
  }
  async function input(v,i){
    const photo=photos[i];await photo.decode();
    const h=360,w=Math.round(h*photo.naturalWidth/photo.naturalHeight);
    if(w<30||w>1024)throw Error('Use a chair portrait or landscape photo.');
    const cv=document.createElement('canvas');cv.width=w;cv.height=h;
    const ctx=cv.getContext('2d');ctx.drawImage(photo,0,0,w,h);
    const rgba=ctx.getImageData(0,0,w,h).data;
    const mask=poly=>poly?.length>=3?FitLabChair.mask(poly,w,h):null;
    let target=mask(v.outline);
    const accepted=project.accepted;
    const autoMask=accepted?.inputRevision===project.inputRevision&&accepted.views.find(view=>view.id===v.id)?.autoMask;
    if(!target && (v.fixtureMask||autoMask)){
      const bitmap=new Image();bitmap.src=v.fixtureMask||autoMask;await bitmap.decode();
      ctx.imageSmoothingEnabled=false;ctx.drawImage(bitmap,0,0,w,h);
      const a=ctx.getImageData(0,0,w,h).data;
      target=Uint8Array.from({length:w*h},(_,j)=>a[j*4]>127?1:0);
    }
    const field=v.pixelField;
    const trace=(field?.trace||[]).map(p=>({x:(p.x+.5)*w/field.source.width,
      y:(p.y+.5)*h/field.source.height,tx:p.tx,ty:p.ty}));
    return {id:v.id,label:v.name,width:w,height:h,role:v.role,orbit:v.orbit,marks:v.landmarks,
      target,exclude:mask(v.occlusion),rgba,trace};
  }
  window.FitLabCurveOwners=(id,payload)=>{
    if(worker&&queryId===id){queryId=0;worker.postMessage({owners:payload.hits||null})}
  };
  async function run(){
    stop();const ticket=epoch;
    toggle(true);status('Preparing fit views…');
    try{
      let data;
      if(project){
        if(project.views.length<2)throw Error('Add at least two views first.');
        if(project.views.some(v=>v.origin==='ai'))throw Error('Remove generated references before verifying chair curves.');
        const keys=project.views.map(v=>v.originalHash||v.url);
        if(project.views.some((v,j)=>v.role==='holdout'&&keys.some((k,i)=>i!==j&&k===keys[j])))
          throw Error('Replace duplicate check images with independent views before fitting curves.');
        stamp=identity(project);
        const r=project.accepted?.inputRevision===project.inputRevision?project.accepted:null;
        const params=r?.params||project.params,scale=r?.scale||(project.scaleMM?project.scaleMM/1000/params.width:1);
        data={locked,views:await Promise.all(project.views.map(input)),native:!!window.FitLabNative?.queryCurves,
          params,poses:r?.poses,scale,scaleMM:project.scaleMM,fov:r?.fov||project.fov,refine:project.refine};
      }else data={study:FitLabAssets.chair,locked};
      if(ticket!==epoch)return;
      const url=URL.createObjectURL(new Blob([FitLabAssets.solver],{type:'text/javascript'}));
      worker=new Worker(url);URL.revokeObjectURL(url);
      worker.onerror=e=>{if(ticket===epoch){stop();status('Fit failed. '+e.message)}};
      worker.onmessage=({data})=>{
        if(ticket!==epoch)return;
        if(data.query){
          queryId=++serial;
          const id=queryId;
          const fallback=()=>{
            if(worker&&ticket===epoch&&id===queryId){queryId=0;worker.postMessage({owners:null})}
          };
          try{
            if(!FitLabNative.queryCurves(id,JSON.stringify({version:1,...data.query})))fallback();
            else setTimeout(fallback,10000);
          }catch{fallback()}
          return;
        }
        if(data.progress){status(data.progress);return}
        stop();
        if(data.error){status(data.error);return}
        if(project&&identity(project)!==stamp){status('Inputs changed. Run again.');return}
        data.result.locked=[...locked];show(data.result);status(project?'Review the projected curves before saving.':'Select a camera to compare the edges.');
      };
      data.robust=$('curveConsensus').checked;
      worker.postMessage(data);
    }catch(e){if(ticket===epoch){stop();status(e.message)}}
  }
  function open(p){
    project=p;model=null;active=true;locked=[];orbit=false;zoom=1;view=p?0:6;
    $('curveConsensus').checked=!!p&&p.views.filter(v=>v.role==='fit').length>=3;
    $('curveEvidence').textContent='';
    $('curveAngles').hidden=true;
    $('curveOrbit').textContent='Orbit 3D';$('curveKeep').hidden=$('curveUndo').hidden=!p;
    $('curvePick').replaceChildren();
    for(const k of ['curveScores','curveLocks','curveSummary','curveInfo','curveNote'])$(k).replaceChildren();
    g.clearRect(0,0,canvas.width,canvas.height);dialog.showModal();
    photos=(p?.views||FitLabAssets.chair.views).map(v=>{
      const im=new Image();im.onload=draw;im.src=v.url||v.photo;return im;
    });
    if(p && p.curveAccepted?.stamp===identity(p)){stamp=p.curveAccepted.stamp;locked=p.curveAccepted.locked;show(p.curveAccepted.result);status('Saved fit. Run Auto fit to try another candidate.')}
    else run();
  }
  $('curveKeep').onclick=async()=>{
    if(!model||!active||!project)return;
    if(stamp!==identity(project)){status('Inputs changed. Run again.');return}
    const decision=FitEvidence.curveDecision(model);
    const accepted={result:model,stamp,locked:[...model.locked],decision};
    const fallback=project.curveVerified?.stamp===stamp?project.curveVerified:null;
    if(await store.edit(project,{curveAccepted:accepted,curvePrevious:project.curveAccepted||null,curvePreviousVerified:fallback,curveVerified:decision.passed?accepted:fallback})){
      status('Saved as a separate '+(decision.passed?'verified curve revision.':'draft. Using the previous verified shape or the original.'));toggle(false);
    }else status('Storage unavailable. Export the candidate instead.');
  };
  $('curveUndo').onclick=async()=>{
    const prev=project.curvePrevious;
    if(!prev || prev.stamp!==identity(project)){
      if(await store.edit(project,{curveAccepted:null,curvePrevious:null,curvePreviousVerified:null,curveVerified:null})){
        active=false;toggle(false);review();status('Restored the original chair.');
      }
      return;
    }
    if(await store.edit(project,{curveAccepted:prev,curvePrevious:null,curveVerified:project.curvePreviousVerified||null,curvePreviousVerified:null})){locked=prev.locked;show(prev.result);status('Restored the previous curve revision.')}
  };
  function save(file,data){
    if(window.FitLabAndroid){status(FitLabAndroid.saveText(file,data)?'Choose a destination.':'Finish the pending save first.');return}
    const a=document.createElement('a');a.download=file;a.href=URL.createObjectURL(new Blob([data]));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }
  $('curveDownload').onclick=()=>save('chair-'+(active?(FitEvidence.curveDecision(model).passed?'fitted':'candidate'):'original')+'.p3d',active?model.after:model.grammar);
  $('curveWire').onclick=()=>save('curves.p3d',active?model.wireAfter:model.wire);
  $('curveControls').onclick=()=>save('curve-controls.json',JSON.stringify({version:1,units:model.units,controls:active?model.paths:model.original,
    validation:model.validation,scores:model.scores,changed:model.changed,cameras:model.views.map(v=>v.cam)},null,2));
  $('studioCurves').onclick=()=>{
    if(!model)return;
    const paths=active?model.paths:model.original;
    const data=project?{mesh:FitLabChair.geometry(model.params,model.scale),
      paths:active?Object.fromEntries(model.changed.map(k=>[k,paths[k]])):null}:
      {rings:FitLabAssets.chair.rings,paths};
    const owner=project;
    const timeline=owner?{motion:owner.motion,saveMotion:motion=>store.edit(owner,{motion})}:{};
    window.FitLabStudio({...data,...timeline,name:(project?.name||'Dining chair')+(active?' · fitted':' · original'),
      views:model.views.map((v,i)=>({label:v.label,cam:v.cam,photo:photos[i].src}))},view);
  };
  $('curveRun').onclick=run;
  $('curveCompare').onclick=()=>{active=!active;toggle(false);review()};
  $('curvePick').onchange=e=>{view=Number(e.target.value);review()};
  $('curveOrbit').onclick=()=>{orbit=!orbit;zoom=1;$('curveAngles').hidden=!orbit;$('curveOrbit').textContent=orbit?'Photo':'Orbit 3D';draw()};
  for(const id of ['curveDots','curveOverlay','curveHandles','curveSolid'])$(id).onchange=draw;
  function angleValues(){
    $('curveYaw').value=Math.round(yaw*180/Math.PI);
    $('curvePitch').value=Math.round(pitch*180/Math.PI);
  }
  $('curveYaw').onchange=$('curvePitch').onchange=()=>{
    yaw=Number($('curveYaw').value)%360*Math.PI/180;
    pitch=Math.max(-90,Math.min(90,Number($('curvePitch').value)))*Math.PI/180;
    angleValues();draw();
  };
  canvas.onpointerdown=e=>{if(!orbit)return;drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)};
  canvas.onpointermove=e=>{if(!drag)return;yaw+=(e.clientX-drag[0])*.012;pitch=Math.min(Math.PI/2,Math.max(-Math.PI/2,pitch+(e.clientY-drag[1])*.012));angleValues();drag=[e.clientX,e.clientY];draw()};
  canvas.onlostpointercapture=()=>drag=null;
  function magnify(s){zoom=Math.max(.6,Math.min(6,zoom*s));draw()}
  canvas.onwheel=e=>{e.preventDefault();magnify(Math.exp(-e.deltaY*.001))};
  $('curveIn').onclick=()=>magnify(1.25);$('curveOut').onclick=()=>magnify(.8);
  $('curveClose').onclick=()=>dialog.close();
  dialog.onclose=()=>{stop();surface=[];photos=[];model=null;project=null};
  window.FitLabSavedCurves=p=>{
    const saved=p.curveVerified||p.curveAccepted;
    return saved?.stamp===identity(p)&&FitEvidence.curveDecision(saved.result).passed?saved.result:null;
  };
  window.FitLabCloseCurves=()=>{if(!dialog.open)return false;dialog.close();return true};
  $('curveHome').onclick=()=>open(null);
  for(const id of ['curveProject','curveResult'])$(id).onclick=()=>open(store.current());
})();
