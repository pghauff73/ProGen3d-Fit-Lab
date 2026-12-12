(()=>{
  'use strict';
  const $=id=>document.getElementById('st'+id),dialog=document.getElementById('studioDialog'),host=$('Settings');
  const fabrics={
    linen:['Woven linen','#c6ab8a',.81,0,.04,.42,.56,1.4,.68],
    wool:['Teal wool','#24646a',.89,0,0,.46,.85,1.44,1],
    hide:['Cognac leather','#975131',.54,0,.32,.38,.17,1.49,.15],
    oak:['White oak','#ad7848',.55,0,.2,.38,0,1.47,.64],
    walnut:['Walnut','#613719',.48,0,.37,.32,0,1.45,.46],
    enamel:['Lacquer','#ba4327',.27,0,.95,.11,0,1.54,0],
    brass:['Polished brass','#e3b967',.22,1,.1,.18,0,1.55,0],
    chrome:['Brushed steel','#aec1ca',.36,1,0,.3,0,1.5,.06]
  };
  const looks={soft:'Softboxes',photo:'Studio 08 · HDR',sky:'Daylight',dusk:'Golden hour',dark:'Night studio'};
  const modes={lit:'Light',finish:'Material',lens:'Camera',film:'Image',trace:'Trace',motion:'Motion'};
  const labelMap=Object.fromEntries(Object.entries(fabrics).map(([k,v])=>[k,v[0]]));
  function material(id){
    const [,color,rough,metal,coat,coatRough,sheen,ior,relief]=fabrics[id];
    return {id,color,rough,metal,coat,coatRough,sheen,ior,relief,finish:['oak','walnut'].includes(id)?'wood':'fabric'};
  }
  const home=()=>({yaw:-34,pitch:16,roll:0,distance:2.25,pan:[0,0,0],fov:37,zoom:1,projection:'perspective',shiftX:0,shiftY:0});
  const defaults=()=>({...home(),turn:0,lift:0,env:'soft',mode:'beauty',tone:'aces',ev:-.35,ibl:.65,envAngle:20,sky:false,blur:.45,
    key:2.55,keyAz:-43,keyEl:49,keyColor:'#fff1dd',rim:5,rimColor:'#d3e7ff',fill:.42,panel:3.8,
    shadow:'soft',floor:true,ground:'#87979f',floorRough:.73,backdrop:'#aabcce',seams:true,
    cloth:material('wool'),frame:material('oak'),aperture:0,focus:2.25,glow:.045,ao:.5,vignette:.24,quality:'auto'});
  const storageKey='fitlab-studio/1';
  let motion,viewer,model,settings,tab='lit',part='cloth',aspect=null,selection='free',external=false,serial=0;
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n};
  const say=text=>$('Message').textContent=text;
  const group=key=>key.startsWith('m_')?settings[part]:settings;
  const prop=key=>key.replace(/^m_/,'');
  function crop(){
    if(!dialog.open)return;
    let w=$('Stage').clientWidth,h=$('Stage').clientHeight;
    if(aspect && w>0 && h>0){w=Math.min(w,h*aspect);h=w/aspect}
    $('Crop').style.width=w+'px';$('Crop').style.height=h+'px';
  }
  new ResizeObserver(crop).observe($('Stage'));
  function report(event){
    if(event.cleared){traceState={pass:0};syncTrace();return}
    if(event.trace){Object.assign(traceState,event,{busy:event.pass<event.samples});syncTrace();return}
    if(event.error){say(event.error);if($('TraceInfo'))$('TraceInfo').textContent=event.error;return}
    if(event.rendered){
      $('GPU').textContent=(event.hdr?'HDR · RGBA16F':'SDR fallback')+'  /  '+event.width+' × '+event.height;
      $('PNG').disabled=false;$('EXR').hidden=!event.hdr||settings.mode!=='beauty';
    }
    if(event.pose){
      motion?.pause();
      for(const key of ['yaw','pitch','distance','zoom'])updateValue(key);
      if(selection!=='free')$('View').value='free';
    }
  }
  function updateValue(k){
    const a=$('Number'+k),b=$('Range'+k);
    if(!a)return;
    const v=group(k)[prop(k)];
    const precision=Number(a.step.split('.')[1]?.length||0);
    a.value=Number(v.toFixed(precision));b.value=v;
  }
  function draw(move=false){
    try{viewer?.apply(settings,move)}catch(err){say(err.message)}
  }
  function option(k,label,type,args){
    const div=node('div');div.className='st-option';
    const title=node('span',label);title.id='stLabel'+k;div.append(title);
    const object=group(k),key=prop(k);
    function set(value){
      motion?.pause();
      if(k==='env')removeCalibration();
      object[key]=value;
      if(k==='env'){draw();panel();return}
      const moveCamera=['yaw','pitch','roll','projection','distance','fov','shiftX','shiftY','zoom'].includes(k);
      if(moveCamera)$('View').value='free';
      if(k==='projection'){settings.zoom=1;panel()}
      if(k==='m_id'){settings[part]=material(value);panel()}
      if(k==='fov'&&$('Focal'))$('Focal').textContent=focal();
      draw(moveCamera);
    }
    function mount(e,id){e.id='st'+id;e.setAttribute('aria-labelledby',title.id);div.append(e)}
    if(type==='range'){
      const [min,max,step]=args;
      const input=node('input'),range=node('input');
      for(const [i,e] of [input,range].entries())Object.assign(e,{type:i?'range':'number',step,min,max});
      mount(range,'Range'+k);mount(input,'Number'+k);
      range.oninput=()=>{set(range.valueAsNumber);updateValue(k)};
      input.onchange=()=>{
        if(Number.isFinite(input.valueAsNumber))set(Math.max(min,Math.min(max,input.valueAsNumber)));
        updateValue(k);
      };
    }else if(type==='select'){
      const sel=node('select');
      for(const [id,name] of Object.entries(args))sel.add(new Option(name,id));
      mount(sel,k);sel.value=object[key];sel.onchange=()=>set(sel.value);
    }else{
      const input=node('input');input.type=type;mount(input,k);
      if(type==='color'){input.value=object[key];input.oninput=()=>set(input.value)}
      else{input.checked=object[key];input.onchange=()=>set(input.checked)}
    }
    host.append(div);updateValue(k);
  }
  const range=(k,label,min,max,step=.01)=>option(k,label,'range',[min,max,step]);
  const choice=(k,label,options)=>option(k,label,'select',options);
  const check=(k,label)=>option(k,label,'checkbox');
  const color=(k,label)=>option(k,label,'color');
  const heading=t=>host.append(node('h3',t));
  const help=t=>host.append(node('p',t));
  const focal=()=>'Vertical field of view · '+(12/Math.tan(settings.fov*Math.PI/360)).toFixed(1)+' mm on a 24 mm high sensor. Distances use chair height as one unit.';
  let traceState={pass:0},traceOptions;
  function syncTrace(){
    const t=traceState;
    const label=t.pass?t.width+' × '+t.height+' · '+t.pass+' / '+t.samples+' spp':
      t.busy?'Tracing first sample…':'';
    $('TraceBadge').hidden=!label;
    $('TraceBadge').textContent=label?(t.split===0?'Raster':t.split<100?'Path | Raster':'Path')+'  ·  '+label:'';
    if(!$('TraceStart'))return;
    $('TraceStart').disabled=t.busy||settings.mode!=='beauty';
    $('TraceStop').disabled=!t.busy;
    $('TraceReset').disabled=!t.pass&&!t.busy;
    $('TraceWipe').disabled=!t.pass;
    $('TraceWipe').value=t.split??100;
    $('TraceProgress').value=t.pass||0;
    $('TraceProgress').max=t.samples||1;
    $('TraceInfo').textContent=settings.mode!=='beauty'?'Select PBR render above.':
      label?label+(t.triangles?' · '+t.triangles.toLocaleString()+' triangles':''):'Ready to trace this camera.';
  }
  function tracePanel(){
    heading('Path-traced reference');
    const pick=(id,title,key,values)=>{
      const label=node('label',title),e=node('select');e.id='st'+id;label.className='st-choice';
      for(const [n,name] of values)e.add(new Option(name,n));
      e.value=traceOptions[key];e.onchange=()=>traceOptions[key]=Number(e.value);
      label.append(e);host.append(label);
    };
    pick('TraceSize','Long edge','size',[128,256,384,512,768].map(n=>[n,n+' px']));
    pick('TraceSamples','Samples / pixel','samples',[1,4,8,16,32,64,128].map(n=>[n,n]));
    pick('TraceBounces','Indirect bounces','bounces',[[0,'Direct only'],[1,'1'],[2,'2'],[3,'3'],[5,'5']]);
    pick('TraceSoft','Key half-angle','softness',[0,.27,2,5,10,20].map(n=>[n,n+'°']));
    const wrap=node('div');wrap.className='st-actions';
    const button=(name,id,run)=>{
      const b=node('button',name);b.id='stTrace'+id;b.onclick=run;wrap.append(b);
    };
    button('Start trace','Start',()=>{
      try{
        viewer.traceReference(traceOptions);
        traceState={...traceOptions,busy:true,pass:0,split:100};syncTrace();
      }catch(e){say(e.message);$('TraceInfo').textContent=e.message}
    });
    button('Stop','Stop',()=>{viewer.stopTrace();traceState.busy=false;syncTrace()});
    button('Clear','Reset',()=>{viewer.resetTrace();traceState={pass:0};syncTrace()});
    const progress=node('progress');progress.id='stTraceProgress';
    const status=node('p');status.id='stTraceInfo';status.role='status';
    const wipe=node('input');wipe.id='stTraceWipe';wipe.type='range';wipe.min=0;wipe.max=100;
    wipe.setAttribute('aria-label','Path-traced fraction of image');
    wipe.oninput=()=>{traceState.split=Number(wipe.value);viewer.compare(traceState.split/100);syncTrace()};
    host.append(wrap,progress,status);
    heading('Compare');host.append(wipe);
    help('Drag left for the raster image and right for the path trace. Stop keeps the last complete sample. Changing the scene clears the reference.');
    help('The CPU reference follows diffuse and glossy bounces on the fitted geometry. It uses the base finish without procedural bump, locked photo decals or screen effects. More samples reduce grain.');
    help('PNG includes the current comparison. EXR saves the whole linear trace whenever it is visible.');
    syncTrace();
  }
  function probePanel(){
    const p=viewer.probe(),cal=settings.calibration;
    const box=node('details');box.id='stProbe';box.open=Boolean(cal)||settings.env==='photo';
    box.append(node('summary','Calibrate HDR lighting'));
    const num=v=>Number(v.toPrecision(4));
    const measure=node('p');measure.id='stMeasure';
    measure.textContent='Horizontal integral '+num(p.illuminance)+' · peak '+num(p.maximum)+
      ' · source bearing '+num(p.azimuth)+'°, elevation '+num(p.elevation)+'°.';
    box.append(measure);
    if(settings.env==='photo')box.append(node('p','Studio Small 08 · Sergej Majboroda / Poly Haven · CC0'));
    const input=(id,title,min,max,value,parent=box)=>{
      const line=node('label',title),n=node('input');
      Object.assign(n,{type:'number',id:'st'+id,min,max,step:'any',placeholder:'Optional',value:value??''});
      line.append(n);parent.append(line);return n;
    };
    const meter=input('Lux','Horizontal lux',1,200000,cal?.lux);
    const heading=input('Bearing','Peak bearing °',-180,180,cal?.heading);
    const sphere=node('details');box.append(sphere);
    sphere.append(node('summary','Direction from a chrome sphere'),
      node('p','Use a distant, level camera. Measure the highlight from the ball centre in radii. Right and down are positive. Camera bearing runs from +Z toward +X.'));
    let measured=cal?.sphere;
    const hx=input('SphereX','Horizontal',-1,1,measured?.x,sphere);
    const hy=input('SphereY','Vertical',-1,1,measured?.y,sphere);
    const cam=input('SphereView','Camera °',-180,180,measured?.bearing??0,sphere);
    const use=node('button','Use highlight'),check=node('p');
    use.id='stUseHighlight';check.id='stElevation';
    sphere.append(use,check);
    const reportHighlight=()=>{
      check.textContent=measured?'Elevation '+num(measured.elevation)+'° · '+num(Math.abs(measured.elevation-p.elevation))+'° from HDR peak. Only the bearing will rotate.':'';
    };
    reportHighlight();
    for(const field of [hx,hy,cam,heading])field.oninput=()=>{measured=null;reportHighlight()};
    use.onclick=()=>{
      try{
        measured=viewer.sphereDirection(hx.valueAsNumber,hy.valueAsNumber,cam.valueAsNumber);
        heading.value=measured.azimuth;reportHighlight();
      }catch(e){check.textContent=e.message}
    };
    box.append(node('p','Neutral card · enter all three sRGB levels or leave blank.'));
    const fields=['Red','Green','Blue'].map((s,i)=>input('Card'+i,s,5,250,cal?.card?.[i]));
    const repeat=node('details'),samples=node('textarea'),useMedian=node('button','Use median RGB'),message=node('p');
    repeat.append(node('summary','Repeated grey card readings'),
      node('p','Paste one RGB triplet per line from the same evenly lit card. Use 3–25 readings.'));
    samples.id='stCardRows';samples.placeholder='142 120 111';samples.rows=4;
    samples.setAttribute('aria-label','Neutral card readings');samples.style.cssText='width:100%;box-sizing:border-box';
    useMedian.id='stUseMedian';message.role='status';
    useMedian.onclick=()=>{
      try{
        const triple=FitNeutralCard(samples.value);
        fields.forEach((n,i)=>n.value=triple[i]);
        message.textContent='Median '+triple.join(' / ')+'. Choose Calibrate to apply.';
      }catch(e){message.textContent=e.message}
    };
    repeat.append(samples,useMedian,message);box.append(repeat);
    const run=node('button','Calibrate'),undo=node('button','Undo');
    run.id='stCalibrate';undo.id='stUncalibrate';undo.disabled=!cal;
    const status=node('p');status.id='stCalStatus';status.role='status';
    const actions=node('div');actions.className='st-actions';actions.append(run,undo);
    box.append(actions,status);
    status.textContent=cal?(cal.lux===null?'Relative calibration':cal.lux+' lx reference')+
      ' · '+num(cal.ev)+' EV · RGB gains '+cal.gains.map(num).join(' / '):
      'A blank meter sets a relative grey reference. Calibration isolates the environment and resets exposure. Use Undo to restore your lights.';
    run.onclick=()=>{
      try{
        for(const n of [meter,heading,...fields])if(!n.reportValidity())return;
        const read=n=>n.value===''?null:n.valueAsNumber;
        const result=viewer.calibrate({lux:read(meter),heading:read(heading),rotation:settings.envAngle,
          card:fields.some(n=>n.value!=='')?fields.map(read):null});
        const before=cal?.before||Object.fromEntries(['ibl','key','panel','rim','fill','ev','envAngle'].map(k=>[k,settings[k]]));
        settings.calibration={...result,before,sphere:measured};
        Object.assign(settings,{ibl:1,key:0,panel:0,rim:0,fill:0,ev:result.ev,envAngle:result.angle});
        draw();panel();$('Probe').open=true;
      }catch(e){status.textContent=e.message}
    };
    undo.onclick=()=>{removeCalibration();draw();panel();$('Probe').open=true};
    host.append(box);
  }
  function removeCalibration(){
    if(settings.calibration)Object.assign(settings,settings.calibration.before);
    delete settings.calibration;
  }
  function panel(){
    motion?.pause();
    host.replaceChildren();
    for(const e of $('Tabs').children)e.setAttribute('aria-pressed',String(e.dataset.tab===tab));
    if(tab==='motion')motion.show();
    else if(tab==='lit'){
      heading('Environment');
      if(viewer.hdr){
        choice('env','Cubemap',external?{...looks,custom:'Imported HDR'}:looks);
        range('ibl','Intensity',0,3,.05);range('envAngle','Rotation °',-180,180,1);
        check('sky','Show panorama');range('blur','Backdrop blur',0,1,.05);
        const pick=node('button','Load .hdr panorama');pick.id='stHDR';pick.onclick=pickHDR;host.append(pick);
        help('2:1 Radiance HDR · up to 2048 × 1024 and 8 MB.');probePanel();
      }else help('This device uses SDR with direct lights. Floating-point cubemaps are unavailable.');
      heading('Key light');
      color('keyColor','Colour');range('key','Power',0,10,.05);
      range('keyAz','Azimuth °',-180,180,1);range('keyEl','Elevation °',4,89,1);
      choice('shadow','Shadows',{off:'Off',soft:'Soft · 1K',fine:'Fine · 2K'});
      heading('Light shaping');
      range('panel','Area light',0,20,.1);range('fill','Sky fill',0,5,.05);
      range('rim','Rim spot',0,30,.1);color('rimColor','Rim colour');
    }else if(tab==='finish'){
      heading('Surface finish');
      const wrap=node('div');wrap.className='st-actions';
      for(const [k,v] of [['cloth','Seat & back'],['frame','Legs']]){
        const b=node('button',v);b.setAttribute('aria-pressed',String(part===k));
        b.id='stPart'+k;b.onclick=()=>{part=k;panel()};wrap.append(b);
      }
      host.append(wrap);
      choice('m_id','Preset',labelMap);
      color('m_color','Base colour');range('m_rough','Roughness',.04,1);
      range('m_metal','Metalness',0,1);range('m_ior','Refraction index',1,2.33);
      range('m_sheen','Sheen',0,1);range('m_coat','Clear coat',0,1);
      range('m_coatRough','Coat roughness',.03,1);range('m_relief','Bump strength',0,2,.02);
      if(model.placement)help('The locked project texture overrides the base colour inside its patch.');
      if(model.paths&&Object.keys(model.paths).length)check('seams','Bézier trim');
      heading('Set');check('floor','Ground plane');color('ground','Ground colour');
      range('floorRough','Ground roughness',.04,1);color('backdrop','Backdrop');
    }else if(tab==='lens'){
      heading('Lens & position');
      choice('projection','Projection',{perspective:'Perspective',ortho:'Orthographic'});
      range('fov',settings.projection==='ortho'?'Frame angle °':'Vertical FOV °',10,116,.1);
      const t=node('p',focal());t.id='stFocal';host.append(t);
      range('distance','Distance',.32,12,.01);
      if(settings.projection==='ortho')range('zoom','Magnification',.15,8,.01);
      range('yaw','Yaw °',-180,180,.1);range('pitch','Pitch °',-89.9,89.9,.1);
      range('roll','Roll °',-180,180,.1);range('shiftX','Lens shift X',-80,80,1);range('shiftY','Lens shift Y',-80,80,1);
      heading('Depth of field');
      range('focus','Focus distance',.1,12,.01);range('aperture','Defocus',0,38,.1);
      help('Use the depth view to place the focus plane. Mid-grey marks the selected distance.');
    }else if(tab==='trace'){tracePanel()}else{
      heading('Tone & exposure');
      choice('tone','Tone map',{aces:'ACES filmic',agx:'AgX',neutral:'Neutral',reinhard:'Reinhard',linear:'Linear'});
      range('ev','Exposure EV',-12,12,.05);range('glow','Highlight glow',0,1);
      range('ao','Contact shading',0,2,.02);range('vignette','Vignette',0,.8,.01);
      choice('quality','Pixel budget',{auto:'Auto · 1.3 MP',high:'High · 3.5 MP'});
      help('Depth-based shading and defocus approximate lens and light effects in screen space. PNG exports the current render without guides or reference photos.');
      if(viewer.hdr)help('Export EXR saves half-float, scene-linear RGB before exposure, tone mapping and screen effects. Available in PBR render mode.');
      help('Changes stay in the studio. Save a look to reuse lighting, camera and finishes on this device. A custom panorama must be selected again after closing.');
    }
    $('Settings').parentElement.scrollTop=0;
  }
  function view(id){
    selection=id;
    const v=model.views[Number(id)];
    const pose=home();
    aspect=null;
    if(id==='front'){pose.yaw=0;pose.pitch=0}
    if(id==='rear'){pose.yaw=180;pose.pitch=4}
    if(id==='side'){pose.yaw=90;pose.pitch=7}
    if(v){
      const c=v.cam;
      const [x,y,z]=c.eye.map((a,i)=>a-c.lookat[i]);
      pose.distance=Math.hypot(x,y,z)/viewer.unit;
      pose.yaw=Math.atan2(x,z)*180/Math.PI;
      pose.pitch=Math.atan2(y,Math.hypot(x,z))*180/Math.PI;
      pose.pan=c.lookat.map((a,i)=>(a-viewer.center[i])/viewer.unit);
      pose.roll=c.roll_clockwise_deg||0;pose.fov=c.vfov_deg;
      aspect=c.width/c.height;
    }
    Object.assign(settings,pose,{focus:pose.distance});
    $('View').value=id;$('MixBox').hidden=!v;
    $('Photo').hidden=!v;
    if(v)$('Photo').src=v.photo;else $('Photo').removeAttribute('src');
    $('Mix').value=0;mix();
    crop();draw(true);panel();
  }
  function mix(){
    $('Percent').value=$('Mix').value+'%';
    $('Photo').style.opacity=$('Mix').value/100;
  }
  function imported(bytes){
    if(!viewer)return;
    try{viewer.loadHDR(bytes);removeCalibration();settings.env='custom';external=true;draw();panel();say('Local HDR loaded.')}
    catch(err){say(err.message||'Unable to decode this panorama.')}
  }
  window.FitLabStudioHDR=data=>{
    if(!dialog.open)return;
    imported(Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer);
  };
  function pickHDR(){
    if(window.FitLabAndroid?.pickStudioHDR){FitLabAndroid.pickStudioHDR();return}
    const input=node('input');input.type='file';input.accept='.hdr';
    const ticket=serial;
    input.onchange=async()=>{
      const f=input.files[0];if(!f)return;
      try{if(f.size>8e6)throw Error('Maximum file size is 8 MB.');
        const data=await f.arrayBuffer();if(serial===ticket)imported(data);
      }catch(err){say(err.message)}
    };
    input.click();
  }
  function download(name,data,binary=false){
    if(window.FitLabAndroid){
      const ok=binary?FitLabAndroid.saveBinary(name,data.split(',')[1]):FitLabAndroid.saveText(name,data);
      say(ok?'Choose a destination.':'Finish the previous save or lower the resolution.');return;
    }
    const a=node('a');a.download=name;a.href=binary?data:URL.createObjectURL(new Blob([data]));
    a.click();if(!binary)setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  }
  function studio(data,camera=null){
    if(dialog.open)return;
    traceState={pass:0};traceOptions={size:256,samples:8,bounces:2,softness:5};
    $('TraceBadge').hidden=true;
    model=data;serial++;settings={...defaults(),...data.light};tab=data.openMotion?'motion':'lit';
    motion=FitLabMotion.create(data,{host,node,draw,heading,help,range,say,download,updateValue,current:()=>settings});
    part='cloth';external=false;
    $('View').replaceChildren(new Option('Studio camera','free'),new Option('Front','front'),new Option('Side','side'),new Option('Rear','rear'),
      ...model.views.map((v,i)=>new Option((i+1)+' · '+v.label,i)));
    $('EXR').hidden=true;$('EXR').disabled=false;
    $('Model').textContent=data.name;$('Mode').value=settings.mode;$('PNG').disabled=true;
    $('Guides').hidden=true;$('Thirds').checked=false;$('GPU').textContent='Preparing lights…';
    $('Settings').replaceChildren();say('Lighting and lens changes leave fit scores unchanged.');
    dialog.showModal();crop();
    try{
      viewer=FitLabViewer.studio($('Canvas'),data,report);
      view(camera==null?'free':String(camera));
    }catch(err){
      $('GPU').textContent='Rendering unavailable';say('WebGL 2 could not start. '+err.message);
    }
  }
  for(const [k,name] of Object.entries(modes)){
    const b=node('button',name);b.dataset.tab=k;b.id='stTab'+k;
    b.onclick=()=>{if(viewer){tab=k;panel()}};$('Tabs').append(b);
  }
  $('View').onchange=e=>{if(viewer)view(e.target.value)};
  $('Reset').onclick=()=>{if(viewer)view(selection)};
  $('Mode').onchange=e=>{settings.mode=e.target.value;draw();syncTrace()};
  $('Mix').oninput=mix;$('Thirds').onchange=e=>$('Guides').hidden=!e.target.checked;
  $('Clear').onclick=()=>{settings=defaults();$('Mode').value=settings.mode;if(viewer)view('free')};
  $('Save').onclick=()=>{
    try{localStorage.setItem(storageKey,JSON.stringify({settings,aspect}));say('Look saved on this device.')}
    catch{say('Storage unavailable. Use Settings JSON to keep a copy.')}
  };
  $('Restore').onclick=()=>{
    if(!viewer)return;
    try{
      const saved=JSON.parse(localStorage.getItem(storageKey));
      if(!saved){say('Save a look first.');return}
      if(saved.settings.env==='custom'&&!external){say('Load the original HDR panorama before recalling this look.');return}
      if(saved.settings.env==='custom'&&saved.settings.calibration&&saved.settings.calibration.source!==viewer.customId()){
        say('Select the same HDR file used for this calibration.');return;
      }
      view('free');settings=saved.settings;aspect=saved.aspect;crop();$('Mode').value=settings.mode;draw(true);panel();say('Saved look restored.');
    }catch{say('The saved look could not be restored.')}
  };
  $('JSON').onclick=()=>download('fitlab-studio.json',JSON.stringify({version:'studio/1',settings,aspect,reference:selection,trace:traceState.pass?traceState:traceOptions},null,2));
  $('PNG').onclick=()=>{try{download('fitlab-render.png',viewer.snapshot(),true)}catch(err){say(err.message)}};
  $('EXR').onclick=async()=>{
    const ticket=serial;
    $('EXR').disabled=true;say('Reading the HDR buffer…');
    try{
      const bytes=await viewer.linearEXR();
      if(ticket!==serial)return;
      if(window.FitLabAndroid){
        if(bytes.length>18e6)throw Error('Reduce the pixel budget before exporting.');
        const pieces=[];
        for(let i=0;i<bytes.length;i+=24576)pieces.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
        download('fitlab-linear.exr','data:image/x-exr;base64,'+pieces.join(''),true);
      }else{download('fitlab-linear.exr',bytes);say('Scene-linear EXR exported.')}
    }catch(err){if(ticket===serial)say(err.message)}
    finally{if(ticket===serial)$('EXR').disabled=false}
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden)motion?.pause()});
  $('Close').onclick=()=>dialog.close();
  dialog.onclose=()=>{
    motion?.pause();motion=null;model?.onExit?.();
    serial++;viewer?.dispose();viewer=null;model=null;
    $('Photo').removeAttribute('src');$('Settings').replaceChildren();
    // Reuse the canvas and context on the next visit.
  };
  window.FitLabCloseStudio=()=>{if(!dialog.open)return false;dialog.close();return true};
  window.FitLabStudio=studio;
  document.getElementById('studioHome').onclick=()=>studio({name:'Dining chair',...FitLabAssets.chair});
})();
