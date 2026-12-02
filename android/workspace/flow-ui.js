(() => {
  'use strict';
  const bridge=window.FitLabFlow;
  if(typeof bridge?.submit!=='function')return;
  const $=id=>document.getElementById(id);
  const dialog=$('flowDialog'),canvas=$('flowCanvas'),ctx=canvas.getContext('2d');
  const defaults=[
    ['threshold','RGB distance',12,0,442,.1],['size','Walking square (px)',7,2,51,1],
    ['stride','Step (px)',3,1,51,1],['seed','Tie-break seed',1,0,2147483647,1],
    ['tileSide','Tile side (px)',3,2,51,1],['minDensity','Internal links (%)',10,0,100,.1,true],
    ['minContacts','Shared-side contacts',2,2,51,1],['minLength','Blockade length (%)',50,0,100,1,true],
    ['maxWidth','Blockade width (%)',25,0,100,1,true],['minCoverage','Observed coverage (%)',50,0,100,1,true],
    ['minMarks','Observed marks',6,2,128,1],['clusterWeight','Continuation weight',2,0,100,.1],
    ['maxOverlapFraction','Curve overlap (%)',25,0,100,1,true],['departureSpacing','Flow launch interval (ticks)',0,0,1000,1],['pitch','Flow lane spacing (px)',3,1,51,1],
    ['radius','Flow and colour radius (px)',48,4,128,1],['paletteSize','Palette colours',4,1,8,1],
    ['medianLimit','Median distance limit',.10,0,1.732,.001],['riseLimit','Sudden rise limit',.020,0,1.732,.001]
  ];
  const typeLabels={connected:'Connected pixels',boundary:'Failed boundary'};
  const routeColors={connected:'#007989',boundary:'#853b9a'};
  const typeName=r=>String(r?.type||'connected').toLowerCase();
  const opposed=r=>r.status==='opposed'||r.phase==='opposed';
  const partialOpposition=r=>!opposed(r)&&r.opposingDemand>0&&r.cancelledFraction>0;
  const congested=r=>r.status==='overloaded'||(r.status==='blocked'&&
    (r.blockReason?.includes('capacity')||r.demand>r.capacity));
  function motionLabel(r){
    if(opposed(r))return 'Head-on cancellation';
    if(partialOpposition(r))return 'Partial head-on cancellation';
    if(congested(r))return 'Own capacity exceeded';
    if(r.phase==='turnaround')return 'Turnaround at rest';
    return r.status||'—';
  }
  const routeId=(route,index)=>Number.isInteger(route?.id)?route.id:index;
  const switches=[['barrier','Directional blockade',true],['weightedGate','5% weighted-failure veto',false],
    ['medianGate','Median-distance veto',false],['riseGate','Sudden-rise veto',false]];
  function element(tag,text){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;}
  function choice(text,value){return new Option(text,String(value));}
  for(const [key,label,value,min,max,step] of defaults){
    const wrapper=element('label',label),input=element('input');input.id='flow_'+key;
    Object.assign(input,{type:'number',value,min,max,step});wrapper.append(input);$('flowSettings').append(wrapper);
  }
  for(const [key,label,checked] of switches){
    const wrapper=element('label',label),input=element('input');input.id='flow_'+key;
    Object.assign(input,{type:'checkbox',checked});wrapper.append(input);$('flowSettings').append(wrapper);
  }
  const format=(n,places=3)=>Number.isFinite(n)?n.toLocaleString(undefined,{maximumFractionDigits:places}):'—';
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  const copy=value=>JSON.parse(JSON.stringify(value));
  const surfaces=Object.fromEntries(Array.from($('flowOwner').options,o=>[o.value,o.text]));
  let context,source,choices=[],photo,scope,sha,width=1,height=1,selected=[0,0],actualFootprint;
  let ticket=0,pending=null,epoch=0,walkStarted=false,events=[],tileLayer,cropLayer,stepTrail=[],routes=[],network,proposals,inspection;
  let draft=null,manual=null,accepted=[],saving=false,guided=null,tileStats=null,lastStep=null,wave=null,curveSelection=null,incomingId=null;
  let scale=1,ox=0,oy=0,baseScale=1,displayWidth=1,displayHeight=1,lineWidth=2;
  let playing=false,playTimer=0,trackSelection=-1;
  const reportedBlocks=new Set();
  const pointers=new Map();let gesture=null,didDrag=false,corner=-1;
  function status(text){$('flowStatus').textContent=text;}
  function log(text){
    events.push(text);if(events.length>30)events.shift();
    $('flowLog').replaceChildren(...events.slice().reverse().map(e=>element('li',e)));
  }
  function settings(){
    const out={flowMode:$('flowMode').value,flowPattern:$('flowPattern').value,
      opposedPair:$('flowPattern').value==='circular'&&$('flowOpposedPair').checked,
      motionMode:$('flowPattern').value==='circular'?$('flowMotion').value:'calm',
      periodTicks:clamp(Math.round($('flowPeriod').valueAsNumber)||32,4,240),laps:clamp(Math.round($('flowLaps').valueAsNumber)||2,1,20)};
    for(const [key,,fallback,min,max,,percent] of defaults){
      const value=$('flow_'+key).valueAsNumber;
      out[key]=clamp(Number.isFinite(value)?value:fallback,min,max)/(percent?100:1);
    }
    for(const [key] of switches)out[key]=$('flow_'+key).checked;
    return out;
  }
  function loadSettings(input={}){
    const mode=input.flowMode;
    $('flowPattern').value=input.flowPattern==='circular'?'circular':'outward';
    $('flowOpposedPair').checked=input.opposedPair===true;
    $('flowMotion').value=input.flowPattern==='circular'&&input.motionMode==='calm'?'calm':'oscillate';
    $('flowPeriod').value=clamp(Math.round(input.periodTicks)||32,4,240);
    $('flowLaps').value=clamp(Math.round(input.laps)||2,1,20);
    $('flowMode').value=['mixed','connected','boundary'].includes(mode)?mode:(Object.keys(input).length?'connected':'mixed');
    for(const [key,,fallback,,,step,percent] of defaults){
      const val=Number.isFinite(input[key])?input[key]*(percent?100:1):fallback;
      $('flow_'+key).value=Number(val.toFixed(step<1?3:0));
    }
    for(const [key,,fallback] of switches)$('flow_'+key).checked=input[key]??fallback;
  }
  function roi(n=Number($('flowRoi').value)){
    const side=clamp(Math.floor(n)||192,24,512),w=Math.min(side,width),h=Math.min(side,height);
    return {x:clamp(Math.floor(selected[0]-w/2),0,width-w),y:clamp(Math.floor(selected[1]-h/2),0,height-h),width:w,height:h};
  }
  function refresh(){
    const ready=!!photo&&!pending&&!saving,selectedRecord=$('flowRecords').value;
    for(const id of ['flowInspect','flowTiles','flowStep','flowReset','flowWave','flowNegotiate','flowCurves','flowProposals'])$(id).disabled=!ready;
    for(const id of ['flowMode','flowPattern','flowLaps','flowMotion','flowPeriod','flowOpposedPair'])$(id).disabled=!!pending||saving||!photo;
    const circular=$('flowPattern').value==='circular',oscillate=$('flowMotion').value==='oscillate';
    $('flowLapsLabel').hidden=$('flowMotionLabel').hidden=$('flowOpposedLabel').hidden=!circular;
    $('flowPeriodLabel').hidden=!circular||!oscillate;
    $('flowCyclesLabel').textContent=oscillate?'Cycles':'Laps';
    $('flowQuad').disabled=!ready||!network?.quads?.length;
    $('flowPlay').disabled=!playing&&(!ready||!!wave?.done);
    $('flowPlay').textContent=playing?'Pause flow':'Play flow';
    $('flowPlay').setAttribute('aria-pressed',String(playing));
    $('flowCancel').hidden=!pending;$('flowTick').disabled=!ready||!!wave?.done;
    $('flowSave').disabled=!ready||!draft||!!manual||draft.label==='Supplied corners'||(guided&&!guided.accepted);
    $('flowApply').disabled=!ready||!context||!draft||!draft.id||draft.dirty||(guided&&!guided.accepted)||
      !((context.face==='back-front'&&draft.owner===6)||(context.face==='seat-top'&&draft.owner===5));
    $('flowManual').disabled=!ready;$('flowRotate').disabled=$('flowReverse').disabled=!ready||!draft||!!manual;
    $('flowRecall').disabled=!ready||!selectedRecord;
    $('flowExport').disabled=!ready||!accepted.length;
    $('flowScope').querySelector('[value=patch]').disabled=!(source?.mask?.length>=3);
    $('flowSource').disabled=!!pending||saving;
    $('flowGuided').disabled=!ready||!draft||!!manual;
    $('flowTuft').hidden=!['front','oblique'].includes(source?.key);
    $('flowTuft').disabled=$('flowSaveSettings').disabled=!ready;
    $('flowDensityBar').hidden=!proposals;
    // The original graph accepts strides up to the walking square's side.
    const stride=$('flow_stride');stride.max=$('flow_size').value;
    if(stride.valueAsNumber>Number(stride.max))stride.value=stride.max;
    $('flowSettings').querySelectorAll('input').forEach(input=>input.disabled=!!pending||saving);
    $('flowPosition').textContent=photo?'Source pixel ('+selected.map(Math.floor).join(', ')+')':'';
    $('flowZoom').textContent=Math.round(scale/baseScale*100)+'%';
    $('flowReviewHint').textContent=manual?'Tap corner '+(manual.length+1)+' of 4 in boundary order.':
      draft?'Drag yellow corners to refine. A–D should identify the same corners in every view.':
      'Select a four-sided candidate or mark its corners on the photo.';
  }
  function pausePlayback(){playing=false;clearTimeout(playTimer);playTimer=0;}
  function cancel(){
    pausePlayback();
    if(pending){pending=null;epoch++;bridge.cancel?.();status('Analysis cancelled.');}
    refresh();
  }
  function submit(action,additional={}){
    if(!dialog.open||pending||saving||!source)return false;
    if(action!=='flowTick'&&action!=='flow')pausePlayback();
    const id='flow-'+(++ticket);
    const local=$('flowScope').value==='local';
    const query={id,action,source:source.key,settings:settings(),x:Math.floor(selected[0]),y:Math.floor(selected[1]),
      exclusions:source.exclusions||[],...additional};
    if($('flowScope').value==='patch')query.include=source.mask;
    if(local && action!=='open')query.crop=scope;
    pending={id,action,epoch};refresh();
    try{
      if(bridge.submit(JSON.stringify(query))){status('Running '+action+'…');return true;}
    }catch(error){status(String(error));}
    pending=null;refresh();status('Worker busy. Retry this action.');return false;
  }
  function clearAnalysis(){
    pausePlayback();reportedBlocks.clear();
    tileLayer=cropLayer=network=proposals=inspection=lastStep=tileStats=curveSelection=guided=actualFootprint=wave=null;stepTrail=[];routes=[];walkStarted=false;
    draft=manual=null;$('flowQuad').replaceChildren(choice('Select a candidate',''));
    $('flowReport').replaceChildren();refresh();draw();
  }
  function storageKey(){return 'fitlab.flow.v1.'+(source?.key||'');}
  function getStored(){
    if(context)return source.saved||{};
    try{return JSON.parse(localStorage.getItem(storageKey())||'{}');}catch{return {};}
  }
  function recordOptions(selectedId){
    $('flowRecords').replaceChildren(choice('Choose accepted surface',''),...accepted.map(r=>
      choice(surfaces[r.owner]+' · '+r.label+' · revision '+r.revision,r.id)));
    if(selectedId)$('flowRecords').value=selectedId;
    refresh();
  }
  async function chooseSource(){
    cancel();const generation=++epoch;source=choices.find(s=>s.id===$('flowSource').value);
    photo=null;sha=null;scope=null;selected=[0,0];width=height=1;events=[];$('flowLog').replaceChildren();
    const saved=getStored();loadSettings(saved.settings);accepted=saved.records||[];
    $('flowScope').value='whole';recordOptions();clearAnalysis();
    $('flowSourceDetails').textContent=source?.name||'';
    if(!source?.key){status('This view has no archived original. Import the original photo into the project.');return;}
    if(generation===epoch)submit('open');
  }
  function open(inProject){
    context=inProject?window.FitLabFlowProject?.context():null;
    if(inProject&&!context)return;
    choices=context?context.views.map(v=>({...v,key:v.hash})):
      ['front','oblique','back','side'].map((key,i)=>({key,id:key,name:['Front','35° oblique','Back','Left side'][i]}));
    $('flowSource').replaceChildren(...choices.map(v=>choice(v.name,v.id)));
    if(context?.selected)$('flowSource').value=context.selected;
    if(!dialog.open)dialog.showModal();
    if(choices.length)chooseSource();
    else{photo=null;source=null;clearAnalysis();status('Add an original photo to this project to inspect its pixels.');}
  }
  function image(src){return new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('Could not decode image evidence.'));im.src=src;});}
  // The canvas, project masks and exported polygons use image edges, [0,width] × [0,height].
  // The guided signal fitter samples a centre lattice whose first centre is (0,0).
  function shiftPoints(points,offset){return points?.map(([x,y])=>[x+offset,y+offset]);}
  function guidedToEdges(data){
    return {...data,nodes:shiftPoints(data.nodes,.5),polygon:shiftPoints(data.polygon,.5),
      sides:(data.sides||[]).map(s=>({...s,points:shiftPoints(s.points,.5),controls:shiftPoints(s.controls,.5),
        competitor:shiftPoints(s.competitor,.5)}))};
  }
  async function receive(id,kind,data){
    if(!pending||pending.id!==id||!dialog.open)return;
    const job=pending;
    if(kind==='progress' || kind==='notice'){status(typeof data==='string'?data:'Processing source pixels…');return;}
    if(kind!=='result'){pausePlayback();pending=null;if(job.action==='step'||job.action==='reset')resetWalk();status(kind==='cancelled'?'Cancelled.':String(data?.message||data||'Analysis failed.'));refresh();return;}
    try{
      if(data.footprint)actualFootprint=data.footprint;
      if(job.action==='open'){
        const im=await image(data.preview);if(job!==pending)return;
        width=data.width;height=data.height;photo=im;sha=data.sha256;
        const saved=getStored(),loc=saved.seed||(source.key==='front'?[320,320]:[Math.floor(width/2),Math.floor(height/2)]);
        selected=[clamp(loc[0],0,width-1),clamp(loc[1],0,height-1)];scope=roi();
        if(saved.extent && saved.scope==='local'){scope=saved.extent;$('flowRoi').value=Math.max(scope.width,scope.height);$('flowScope').value='local';}
        if(saved.scope==='patch'&&source.mask?.length>=3)$('flowScope').value='patch';
        $('flowSourceDetails').textContent=source.name+' · '+width+' × '+height+' source pixels · EXIF '+data.orientation;
        fitImage();log('Opened '+source.name+' at original resolution.');status('Tap the photo to choose a seed.');
      }else if(job.action==='tiles'){
        const im=await image(data.overlay);if(job!==pending)return;
        tileStats=data;tileLayer={image:im,x:data.footprint?.x||0,y:data.footprint?.y||0,w:data.cols*data.side,h:data.rows*data.side};
        status(format(data.acceptedTiles)+' accepted squares · '+format(data.groupCount)+' regions · '+format(data.joinedSides)+' / '+format(data.testedSides)+' joined sides.');
        reportTile();log($('flowStatus').textContent);
      }else if(job.action==='inspect'){
        inspection=data;reportPixel(data);status('Cardinal neighbours of the selected source pixel.');log('Pixel ('+data.x+', '+data.y+') inspected.');
      }else if(job.action==='crop'){
        const c=data.crop,im=await image(c.image);if(job!==pending)return;
        cropLayer={image:im,x:c.x,y:c.y,w:c.width,h:c.height};status('Original pixel detail loaded.');
      }else if(job.action==='reset'){
        walkStarted=true;stepTrail=[];lastStep=null;status('Walk initialised at ('+data.x+', '+data.y+').');log($('flowStatus').textContent);
      }else if(job.action==='step'){
        walkStarted=!data.done;lastStep=data;if(data.accepted)stepTrail.push([data.x,data.y]);
        if(stepTrail.length>4096)stepTrail.shift();
        const verdict=data.done?'Frontier exhausted':data.accepted?'Accepted':'Blocked';
        status(verdict+' · '+(data.reason||'')+' · '+format(data.area)+' unique pixels');
        metrics([['Pair failures',format(data.failed)+' / '+format(data.tested)],['Weighted failures',format(100*data.weightedFraction,1)+'%'],
          ['Observed marks',format(data.marks)],['Span / width (px)',format(data.span)+' / '+format(data.width)],
          ['Observed coverage',format(100*data.coverage)+'%'],['Unique pixels added',format(data.newPixels)],['Blockade location',data.marks?'('+data.barrierX+', '+data.barrierY+')':'—'],['Median RGB distance',format(data.medianDistance,5)],['Prior linear RGB median',data.referenceLinearRGB?.map(c=>format(c,4)).join(', ')||'—'],
          ['Change / recent increase',format(data.rawChange,5)+' / '+format(data.expectedRise,5)],['Sudden rise',format(data.rise,5)]]);
        log(verdict+' ('+data.fromX+','+data.fromY+') → ('+data.x+','+data.y+') · '+(data.reason||''));
      }else if(job.action==='flow'||job.action==='flowTick'||job.action==='negotiate'){
        if(job.action!=='flowTick'){reportedBlocks.clear();trackSelection=-1;}
        const previous=job.action==='flowTick'&&wave?.tick+1===data.tick?routes:[];
        wave=data;routes=data.routes||[];
        const tick=data.tick??0,mode=data.flowMode||$('flowMode').value;
        const counts=routes.reduce((sum,r)=>{const key=typeName(r);sum[key]=(sum[key]||0)+1;return sum;},{});
        const pattern=data.flowPattern||$('flowPattern').value;
        const blocked=routes.filter(congested);
        const pair=pattern==='circular'&&(data.opposedPair??$('flowOpposedPair').checked);
        const circuits=data.measuredCircuitCount??new Set(routes.map(r=>r.negotiationTrack).filter(Number.isInteger)).size;
        const opposedCount=routes.filter(opposed).length,partialCount=routes.filter(partialOpposition).length;
        status(routes.length+(pattern==='circular'?' circular':' outward')+(routes.length===1?' route':' routes')+
          (pair?' on '+format(circuits)+(circuits===1?' circuit':' circuits'):'')+' · tick '+format(tick)+' · '+
          format(counts.connected||0)+' connected · '+format(counts.boundary||0)+' boundary · '+
          blocked.length+' held by own capacity'+(opposedCount||partialCount?' · '+opposedCount+' cancelled head-on · '+partialCount+' partly cancelled':'')+
          (data.done?' · complete':'')+'.');
        flowReport(data,previous);
        if(data.negotiation)negotiationReport(data.negotiation,job.action==='negotiate');
        log($('flowStatus').textContent);
        const now=new Set();
        for(const [i,r] of routes.entries()){
          if(!congested(r)&&!opposed(r)&&!partialOpposition(r))continue;
          const id=routeId(r,i)+':'+motionLabel(r);now.add(id);
          if(!reportedBlocks.has(id)){
            const detail=congested(r)?capacityLabel(r,i):'Route '+(routeId(r,i)+1)+' · '+motionLabel(r)+
              ' · '+format(100*r.cancelledFraction,1)+'% cancelled · transfer '+format(r.signedTransfer,3)+' px';
            log('Tick '+tick+' · '+detail);
          }
        }
        reportedBlocks.clear();for(const id of now)reportedBlocks.add(id);
        if(pattern==='circular'&&!routes.length){
          $('flowReport').append(element('p',data.circuitDiagnostic||'No supported closed path in this region.'));
        }else if(mode!=='connected'&&!counts.boundary&&!data.measuredBoundaryLines){
          $('flowReport').append(element('p','No supported failed-boundary trace in this source region.'));
        }
        if(data.done)pausePlayback();
      }else if(job.action==='curves'){
        network=data;draft=manual=curveSelection=guided=null;
        $('flowQuad').replaceChildren(choice('Select a candidate',''),...(data.quads||[]).map(q=>choice('Patch '+q.id+' · '+format(q.area,1)+' px²',q.id)));
        status((data.nodes||[]).length+' nodes · '+(data.edges||[]).length+' boundary edges · '+(data.quads||[]).length+' closed patches.');
        metrics(Object.entries(data.diagnostics||{}).filter(([,v])=>typeof v==='number'||typeof v==='string'));log($('flowStatus').textContent);
      }else if(job.action==='guided'){
        data=guidedToEdges(data);guided=data;
        if(data.accepted){
          draft.points=copy(data.polygon);draft.dirty=true;draft.label='Guided patch';draft.geometrySource='guided-measured';
          delete draft.nodeIds;delete draft.edgeIds;
          draft.sourceEvidence=data.sides.map(side=>({controls:side.controls,coverage:side.coverage,reasons:side.reasons}));
        }
        status(data.accepted?'Four sides passed. Review the guided patch before accepting it.':'Guided contour remains open · '+(data.reasons||[]).join(' · '));
        metrics((data.sides||[]).map((side,i)=>['ABCD'[i]+' → '+'BCDA'[i],side.accepted?'Accepted':'Open',format(side.coverage),String((side.reasons||[]).join(' · '))]),['Side','Decision','Coverage','Reason']);
        log($('flowStatus').textContent);
      }else if(job.action==='proposals'){
        proposals=data;paletteReport(data);status((data.lines||[]).length+' colour-supported line candidates.');log($('flowStatus').textContent);
      }
    }catch(error){pausePlayback();if(job===pending)status(error.message);}
    finally{if(job===pending){pending=null;refresh();draw();}}
    if(job.epoch!==epoch||pending||!dialog.open)return;
    if(playing&&(job.action==='flow'||job.action==='flowTick')){
      playTimer=setTimeout(()=>{if(playing&&!submit('flowTick')){pausePlayback();refresh();}},140);
    }
    if(job.action==='inspect'&&inspection)submit('crop',{roi:roi(160)});
    if(job.action==='reset'&&job.thenStep)submit('step');
  }
  window.FitLabFlowEvent=receive;
  function metrics(rows,headers=['Measurement','Value']){
    const table=element('table'),h=table.createTHead().insertRow();for(const v of headers)h.append(element('th',v));
    const body=table.createTBody();for(const values of rows){const r=body.insertRow();for(const v of values)r.append(element('td',String(v)));}
    $('flowReport').replaceChildren(table);return table;
  }
  function reportTile(){
    const r=tileStats,g=r?.largest;
    metrics([['Tile grid',r.cols+' × '+r.rows+' at '+r.side+' px'],['Accepted squares',format(r.acceptedTiles)],
      ['Regions',format(r.groupCount)],['Largest supported square',g?g.width+' × '+g.height+' at ('+g.x+', '+g.y+')':'—']]);
  }
  function reportPixel(d){
    const t=d.tile||{},rgb=d.rgb||[];
    metrics([['Pixel',d.valid?'RGB '+rgb.join(', '):'Excluded'],...(d.neighbors||[]).map(n=>[n.direction,
      n.distance==null||n.distance<0?'Unknown':format(n.distance,4)+' · '+(n.linked?'Linked':'Failed')]),
      ['Square',String(t.status??'—')+' · '+format(t.internalLinks)+' internal links'],['Group',format(t.group)],['Right / down contacts',format(t.rightContacts)+' / '+format(t.downContacts)],['Largest square in this group',t.largest?t.largest.width+' × '+t.largest.height:'—']]);
  }
  function capacityLabel(r,index){
    return 'Route '+(routeId(r,index)+1)+' · '+(typeLabels[typeName(r)]||typeName(r))+' demand '+
      format(r.demand)+' exceeds capacity '+format(r.capacity);
  }
  function flowReport(data,previous){
    const circular=(data.flowPattern||$('flowPattern').value)==='circular';
    const headings=['Route','Type','Status','Demand / capacity','Relative speed','Speed trend','Departure','Arrival'];
    const oscillate=circular&&(data.motionMode||$('flowMotion').value)==='oscillate';
    const paired=circular&&(data.opposedPair??$('flowOpposedPair').checked);
    if(paired)headings.push('Circuit candidate','Launch direction');
    if(circular)headings.push(oscillate?'Completed cycles':'Lap count','Path position / length (px)','Closed-path geometry');
    if(oscillate)headings.push('Phase','Signed speed','Unwrapped position (px)');
    const opposition=routes.some(r=>r.opposingDemand>0);
    if(opposition)headings.push('Opposing flows','Cancelled','Requested signed speed','Signed transfer (px/tick)');
    const table=metrics(routes.map((r,i)=>{
      const label=motionLabel(r);
      const prior=previous.find((p,j)=>routeId(p,j)===routeId(r,i)&&typeName(p)===typeName(r));
      const delta=prior&&Number.isFinite(prior.speed)&&Number.isFinite(r.speed)?r.speed-prior.speed:null;
      const trend=delta===null?'—':Math.abs(delta)<.001?(r.speed>0&&r.status!=='arrived'?'Steady':'—'):
        (delta>0?'Increasing ':'Decreasing ')+format(Math.abs(delta));
      const row=[String(routeId(r,i)+1),typeLabels[typeName(r)]||typeName(r),label,
        format(r.demand)+' / '+(r.capacity>0||congested(r)?format(r.capacity):'—'),format(r.speed),trend,
        format(r.departureTick??0),r.arrivalTick>=0?format(r.arrivalTick):'—'];
      if(paired)row.push(Number.isInteger(r.negotiationTrack)?String(r.negotiationTrack+1):'—',r.reverseLaunch?'Reverse':'Forward');
      if(circular)row.push(format(oscillate?r.completedCycles:r.laps),format(r.progressPx,2)+' / '+format(r.lengthPx,2),
        (r.smooth?'Smooth':'Measured')+' · max turn '+format(r.maxTurnDegrees,2)+'°');
      if(oscillate){
        const direction=!Number.isFinite(r.signedSpeed)?'—':Math.abs(r.signedSpeed)<1e-9?'Still':r.signedSpeed<0?'Return':'Forward';
        row.push(direction+(r.phase==null?'':' · '+(typeof r.phase==='number'?format(r.phase,3):r.phase)),format(r.signedSpeed,3),format(r.unwrappedPx,2));
      }
      if(opposition)row.push(format(r.opposingDemand||0),format(100*(r.cancelledFraction||0),1)+'%',
        format(r.requestedSignedSpeed),format(r.signedTransfer));
      return row;
    }),headings);table.id='flowRoutes';
    const key=element('p');key.id='flowRouteKey';
    for(const [type,label] of Object.entries(typeLabels)){
      const sample=element('span',label);sample.className='flow-key-'+type;key.append(sample);
    }
    const stop=element('span','× Own capacity exceeded');stop.className='flow-key-stop';key.append(stop);
    if(opposition){
      const headOn=element('span','›‹ Opposing flow on a shared path');headOn.className='flow-key-opposition';key.append(headOn);
    }
    key.append(element('span','Point crossings pass freely. Each flow type has its own capacity.'));
    table.before(key);
    if(data.typeSummary){
      const summary=element('table');summary.id='flowTypeSummary';
      const h=summary.createTHead().insertRow();
      const columns=['Flow type','Moving','Waiting','Arrived','Stalled','Peak demand','Mean moving speed'];
      if(opposition)columns.push('Fully opposed','Partly opposed');
      for(const label of columns)h.append(element('th',label));
      const body=summary.createTBody();
      for(const [type,row] of Object.entries(data.typeSummary)){
        if(!row.count)continue;
        const tr=body.insertRow();
        const cells=[typeLabels[type]||type,row.moving,row.waiting,row.completed,row.stalled,row.peakDemand,format(row.meanSpeed)];
        if(opposition)cells.push(format(row.opposed),format(row.partiallyOpposed));
        for(const v of cells)tr.append(element('td',String(v)));
      }
      key.after(summary);
    }
  }
  function negotiationReport(result,open){
    const tracks=result.tracks||[],details=element('details');details.id='flowNegotiation';details.open=open;
    details.append(element('summary','Circulation fit · '+format(result.iterations,0)+' iterations · '+
      (result.converged?'converged':'stopped')+' · '+tracks.length+' candidates'));
    if(tracks.length){
      const label=element('label','Show candidate '),select=element('select');select.id='flowTrack';
      select.append(choice('None',-1),...tracks.map((t,i)=>choice((i+1)+' · '+(typeLabels[typeName(t)]||t.type),i)));
      select.value=String(trackSelection);select.onchange=()=>{trackSelection=Number(select.value);draw();};
      label.append(select);details.append(label);
      const table=element('table'),head=table.createTHead().insertRow(),body=table.createTBody();
      for(const col of ['Candidate','Source evidence','Closure, before → after','RMS turn (°), before → after','Same-type overlap, before → after',
        'Energy, before → after','RMS displacement (px)','Roundness, before → after','Decision'])head.append(element('th',col));
      tracks.forEach((t,i)=>{
        const row=body.insertRow();
        const cells=[(i+1)+' · '+(typeLabels[typeName(t)]||t.type),t.supported?'Supported':'Insufficient',
          (t.initiallyClosed?'Closed':'Open')+' → '+(t.closed?(t.circular?'Circular':'Closed'):'Open'),format(t.turnRmsBefore,2)+' → '+format(t.turnRms,2),
          format(100*t.overlapBefore,1)+'% → '+format(100*t.overlapAfter,1)+'%',format(t.energyBefore,3)+' → '+format(t.energyAfter,3),
          format(t.rmsDisplacement,2),format(t.roundnessBefore,3)+' → '+format(t.roundness,3),t.reason||'—'];
        cells.forEach(v=>row.append(element('td',v)));
      });
      details.append(table);
    }
    $('flowReport').prepend(details);
  }
  function paletteReport(d){
    const table=metrics((d.palette||[]).map(p=>[(p.rgb||[]).join(', '),format(p.count)]),['RGB','Pixel count']);
    (d.palette||[]).forEach((p,i)=>{const sw=element('i');sw.className='flow-swatch';sw.style.background='rgb('+p.rgb.join(',')+')';table.tBodies[0].rows[i].cells[0].prepend(sw);});
    const old=$('flowDensity').value;
    $('flowDensity').replaceChildren(choice('None',''),...(d.palette||[]).map((p,i)=>choice('RGB '+p.rgb.join(', '),i)));
    if(old!=='')$('flowDensity').value=old;
    const cat=element('details'),title=element('summary','Source colour frequencies · '+format(d.catalogueTotal||d.distinctColors));cat.append(title);
    const rows=d.catalogue||[];const grid=element('table'),head=grid.createTHead().insertRow();
    for(const name of ['Source RGB','Pixels'])head.append(element('th',name));const body=grid.createTBody();
    for(const p of rows){const r=body.insertRow();r.append(element('td',p.rgb.join(', ')),element('td',format(p.count)));}
    cat.append(grid);
    const start=d.catalogueOffset||0;
    for(const [name,offset] of [['Previous colours',Math.max(0,start-512)],['Next colours',start+rows.length]]){
      if(offset===start||offset>=(d.catalogueTotal||0))continue;
      const b=element('button',name);b.onclick=()=>submit('proposals',{catalogueOffset:offset});cat.append(b);
    }
    $('flowReport').append(cat);
    for(const [label,key] of [['Closest source pair','closest'],['Farthest source pair','farthest']]){
      if(d[key])$('flowReport').append(element('p',label+' · RGB '+d[key].a.join(', ')+' ↔ '+d[key].b.join(', ')+' · distance '+format(d[key].distance)));
    }
  }
  function fitImage(){
    const rect=canvas.getBoundingClientRect();displayWidth=rect.width||1;displayHeight=rect.height||1;
    scale=baseScale=Math.min(displayWidth/width,displayHeight/height);
    ox=(displayWidth-width*scale)/2;oy=(displayHeight-height*scale)/2;draw();refresh();
  }
  function zoom(factor,x=displayWidth/2,y=displayHeight/2){
    const next=clamp(scale*factor,baseScale,Math.max(baseScale*4,32));
    ox=x-(x-ox)*next/scale;oy=y-(y-oy)*next/scale;scale=next;draw();refresh();
  }
  function xy(point){return [(point[0]-ox)/scale,(point[1]-oy)/scale];}
  function pos(e){const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
  function displayLine(points,color,size=2,fill=null){
    if(!points?.length)return;
    ctx.beginPath();ctx.moveTo(...points[0]);for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);
    if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill();}
    ctx.lineWidth=size/scale;ctx.strokeStyle=color;ctx.stroke();
  }
  function frame(x,y,w,h,color){
    ctx.strokeStyle=color;ctx.lineWidth=1.6/scale;ctx.strokeRect(x,y,w,h);
  }
  function draw(){
    const rect=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);
    if(!rect.width||!rect.height)return;
    displayWidth=rect.width;displayHeight=rect.height;
    const w=Math.max(1,Math.round(rect.width*dpr)),h=Math.max(1,Math.round(rect.height*dpr));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,rect.width,rect.height);
    if(!photo)return;
    ctx.setTransform(dpr*scale,0,0,dpr*scale,dpr*ox,dpr*oy);ctx.save();
    ctx.imageSmoothingEnabled=scale<1;ctx.drawImage(photo,0,0,width,height);
    if(cropLayer){ctx.imageSmoothingEnabled=false;ctx.drawImage(cropLayer.image,cropLayer.x,cropLayer.y,cropLayer.w,cropLayer.h);}
    if(tileLayer){ctx.globalAlpha=.58;ctx.imageSmoothingEnabled=false;ctx.drawImage(tileLayer.image,tileLayer.x,tileLayer.y,tileLayer.w,tileLayer.h);ctx.globalAlpha=1;}
    const largest=inspection?.tile?.largest||tileStats?.largest;
    if(largest?.width){const r=largest;frame(r.x,r.y,r.width,r.height,'#f6d342');}
    if(scope&&$('flowScope').value==='local')frame(scope.x,scope.y,scope.width,scope.height,'#177ba6');
    if($('flowScope').value==='patch'&&source?.mask?.length)displayLine(source.mask.map(p=>[p.x*width,p.y*height]),'#00b87a',1,'#00ad6920');
    if(actualFootprint&&$('flowScope').value==='whole'&&(actualFootprint.width!==width||actualFootprint.height!==height)){
      frame(actualFootprint.x,actualFootprint.y,actualFootprint.width,actualFootprint.height,'#177ba6');
    }
    const side=settings().size;
    ctx.fillStyle='#19b8a23b';
    for(const [x,y] of stepTrail)ctx.fillRect(x-Math.floor(side/2),y-Math.floor(side/2),side,side);
    if(lastStep){
      const d=lastStep;frame(d.x-Math.floor(side/2),d.y-Math.floor(side/2),side,side,d.accepted?'#038f68':'#f04d36');
      displayLine([[d.fromX+.5,d.fromY+.5],[d.x+.5,d.y+.5]],d.accepted?'#038f68':'#d6423d');
      if(d.marks>0&&Number.isFinite(d.barrierX))frame(d.barrierX-.5,d.barrierY-.5,1,1,'#f8bb06');
      const markSize=Math.max(.9,2.4/scale);ctx.fillStyle='#f8bb06';
      (d.supportX2||[]).forEach((u,i)=>{
        const v=d.supportY2?.[i];
        if(Number.isFinite(v))ctx.fillRect(u/2-markSize/2,v/2-markSize/2,markSize,markSize);
      });
    }
    const selectedTrack=wave?.negotiation?.tracks?.[trackSelection];
    if(selectedTrack?.points?.length){
      ctx.save();ctx.setLineDash([2/scale,3/scale]);
      displayLine(selectedTrack.points.map(([x,y])=>[x+.5,y+.5]),'#d18304',lineWidth+2);
      ctx.restore();
    }
    for(const r of routes){
      const type=typeName(r),color=routeColors[type]||'#536575';
      const hasPhysical=Array.isArray(r.pathX)&&Array.isArray(r.pathY)&&r.pathX.length>0&&r.pathX.length===r.pathY.length;
      const pts=hasPhysical?r.pathX.map((x,j)=>[x+.5,r.pathY[j]+.5]):(r.xs||[]).map((x,j)=>[x+.5,r.ys[j]+.5]);
      ctx.save();if(type==='boundary')ctx.setLineDash([5/scale,3/scale]);
      displayLine(pts,color,lineWidth);
      ctx.restore();
      const physical=Number.isFinite(r.physicalX)&&Number.isFinite(r.physicalY);
      const x=(physical?r.physicalX:r.currentX)+.5,y=(physical?r.physicalY:r.currentY)+.5;
      if(Number.isFinite(x)&&Number.isFinite(y)){
        ctx.beginPath();ctx.arc(x,y,3.8/scale,0,2*Math.PI);
        ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1/scale;ctx.stroke();
      }else if(!pts.length&&Number.isFinite(r.sourceX)){
        frame(r.sourceX-2/scale,r.sourceY-2/scale,4/scale,4/scale,color);
      }
    }
    for(const r of routes){
      if(!congested(r)&&!opposed(r)&&!partialOpposition(r))continue;
      const x=(Number.isFinite(r.physicalX)?r.physicalX:r.currentX)+.5,y=(Number.isFinite(r.physicalY)?r.physicalY:r.currentY)+.5,len=6/scale;
      if(!Number.isFinite(x)||!Number.isFinite(y))continue;
      if(congested(r)){
        displayLine([[x-len,y-len],[x+len,y+len]],'#be322a',2.6);
        displayLine([[x-len,y+len],[x+len,y-len]],'#be322a',2.6);
      }else{
        for(const sign of [-1,1]){
          const off=partialOpposition(r)?2.5/scale:1/scale;
          displayLine([[x+sign*len,y-len*.65],[x+sign*off,y],[x+sign*len,y+len*.65]],'#a84f00',2.6);
        }
      }
    }
    if(proposals){
      const density=proposals.density,index=$('flowDensity').value;
      if(index!==''&&density?.counts?.[index]){
        const rgb=proposals.palette[index].rgb;
        density.counts[index].forEach((n,i)=>{
          if(!n||!density.valid[i])return;
          ctx.fillStyle='rgba('+rgb.join(',')+','+(.75*n/density.valid[i])+')';
          ctx.fillRect(density.left+(i%density.cols)*density.cellSize,density.top+Math.floor(i/density.cols)*density.cellSize,density.cellSize,density.cellSize);
        });
      }
      for(const r of proposals.rays||[])displayLine([[r.x1,r.y1],[r.x2,r.y2]],'#8150a9',1);
      for(const l of proposals.lines||[]){displayLine([[l.x1,l.y1],[l.x2,l.y2]],'#00a0b4',lineWidth);}
    }
    if(network){
      for(const q of network.quads||[])displayLine(q.polygon,'#099c79',1,'#05b27e24');
      for(const edge of network.edges||[])displayLine(edge.points,'#0665a1',lineWidth);
      drawJunction();
      for(const n of network.nodes||[]){
        ctx.beginPath();ctx.arc(n.x,n.y,(n.degree>=4?3.6:2.4)/scale,0,2*Math.PI);
        ctx.fillStyle=n.degree>=4?'#ffcb2f':'#e17a0a';ctx.fill();
      }
    }
    if(curveSelection){ctx.beginPath();ctx.arc(curveSelection.x,curveSelection.y,7/scale,0,2*Math.PI);ctx.strokeStyle='#f2b900';ctx.lineWidth=2/scale;ctx.stroke();}
    if(guided)for(const side of guided.sides||[]){
      displayLine(side.points,side.accepted?'#128a58':'#bd3544',lineWidth+1);
      if(side.competitor?.length===4){
        const c=side.competitor;ctx.save();ctx.beginPath();ctx.moveTo(...c[0]);ctx.bezierCurveTo(...c[1],...c[2],...c[3]);
        ctx.setLineDash([5/scale,3/scale]);ctx.lineWidth=(lineWidth+1)/scale;ctx.strokeStyle='#9e267e';ctx.stroke();ctx.restore();
      }
    }
    if(draft){displayLine(draft.points,'#ce720a',2,'#ffe19736');}
    const handles=manual||draft?.anchors||[];
    handles.forEach(([x,y],i)=>{
      ctx.fillStyle='#253b50aa';ctx.fillRect(x-5/scale,y-5/scale,10/scale,10/scale);
      frame(x-5/scale,y-5/scale,10/scale,10/scale,'#ffcf27');
      ctx.fillStyle='#061a26';ctx.font='bold '+(13/scale)+'px sans-serif';ctx.fillText('ABCD'[i],x+7/scale,y-5/scale);
    });
    const [sx,sy]=selected;
    displayLine([[sx+.5-7/scale,sy+.5],[sx+.5+7/scale,sy+.5]],'#e9424b',1.5);
    displayLine([[sx+.5,sy+.5-7/scale],[sx+.5,sy+.5+7/scale]],'#e9424b',1.5);
    ctx.restore();
  }
  function resetWalk(){walkStarted=false;stepTrail=[];lastStep=null;}
  function seedAt(point){
    const [x,y]=point;if(x<0||y<0||x>=width||y>=height)return;
    pausePlayback();reportedBlocks.clear();
    selected=[Math.floor(x),Math.floor(y)];inspection=cropLayer=wave=null;routes=[];resetWalk();
    // Preserve the current analysis extent until the user explicitly re-centres.
    if($('flowScope').value==='local'&&!(x>=scope.x&&x<scope.x+scope.width&&y>=scope.y&&y<scope.y+scope.height)){
      scope=roi();clearAnalysis();
    }
    curveSelection=null;
    if(network?.nodes?.length){
      let best=12/scale;
      for(const node of network.nodes){const d=Math.hypot(node.x-x,node.y-y);if(d<best){best=d;curveSelection=node;}}
    }
    if(curveSelection){
      const n=curveSelection,incident=network.edges.filter(e=>e.from===n.id||e.to===n.id);
      incomingId=incident[0]?.id??null;
      status('Node '+n.id+' · '+n.kind+' · degree '+n.degree);
      showJunction();
    }else status('Seed set at ('+selected.join(', ')+').');
    refresh();draw();
  }
  function junctionEvidence(){
    const n=curveSelection;if(!n||!network)return null;
    const incident=network.edges.filter(e=>e.from===n.id||e.to===n.id);
    const entry=incident.find(e=>e.id===incomingId);
    if(!entry)return {n,incident};
    const exitId=(n.forward||[]).find(pair=>pair[0]===entry.id)?.[1];
    const exit=incident.find(e=>e.id===exitId);
    const atEnd=entry.to===n.id;
    const span=atEnd?entry.spans?.at(-1):entry.spans?.[0],raw=span?.controls||entry.controls;
    const c=raw?.length===4?(atEnd?raw:raw.slice().reverse()):null;
    let dx=0,dy=0,bend=0;
    if(c){
      dx=3*(c[3][0]-c[2][0]);dy=3*(c[3][1]-c[2][1]);
      const ddx=6*(c[3][0]-2*c[2][0]+c[1][0]),ddy=6*(c[3][1]-2*c[2][1]+c[1][1]);
      const speed=Math.hypot(dx,dy);
      if(speed>1e-6)bend=(dx*ddy-dy*ddx)/speed**3;
    }
    if(Math.hypot(dx,dy)<1e-6 && entry.points?.length>1){
      const oriented=atEnd?entry.points:entry.points.slice().reverse(),last=oriented[oriented.length-1];
      const prior=oriented[oriented.length-2];dx=last[0]-prior[0];dy=last[1]-prior[1];
    }
    const length=Math.hypot(dx,dy),arc=[];
    if(length>1e-6){
      const tx=dx/length,ty=dy/length,reach=Math.min(24,Math.PI/(4*Math.max(.0001,Math.abs(bend))));
      for(let i=0;i<=12;i++){
        const t=reach*i/12,a=bend*t;
        const along=Math.abs(bend)<1e-6?t:Math.sin(a)/bend,across=Math.abs(bend)<1e-6?0:2*Math.sin(a/2)**2/bend;
        arc.push([n.x+along*tx-across*ty,n.y+along*ty+across*tx]);
      }
    }
    return {n,incident,entry,exit,bend,arc,direction:length>0?Math.atan2(dy,dx)*180/Math.PI:null};
  }
  function drawJunction(){
    const j=junctionEvidence();if(!j?.entry)return;
    for(const arm of j.incident){
      const pts=arm.from===j.n.id?arm.points:arm.points.slice().reverse();
      const color=arm===j.entry?'#9b4815':arm===j.exit?'#0a9e63':'#808189';
      ctx.save();if(arm!==j.entry && arm!==j.exit)ctx.setLineDash([3/scale,3/scale]);
      displayLine(pts,color,lineWidth+1);ctx.restore();
    }
    if(j.arc.length){
      ctx.save();ctx.setLineDash([3/scale,2/scale]);displayLine(j.arc,'#c01c79',lineWidth+1);ctx.restore();
    }
  }
  function showJunction(){
    const j=junctionEvidence();if(!j)return;
    const rows=[['Source centre','('+format(j.n.x)+', '+format(j.n.y)+')']];
    if(j.entry){
      rows.push(['Incoming tangent',j.direction==null?'Insufficient evidence':format(j.direction,1)+'° in image coordinates'],
        ['Signed bend from fitted edge',format(j.bend,4)+' rad/px'],
        ['Forward exit',j.exit?'Edge '+j.exit.id:'Unresolved · stop'],
        ['Crossing traffic',j.n.kind==='crossing'&&j.exit?'Point crossing · zero impedance':j.n.degree>=3?'Arm identity needs more evidence':'—']);
      for(const edge of j.incident)rows.push(['Edge '+edge.id,(edge===j.entry?'Incoming':edge===j.exit?'Forward':
        j.n.kind==='crossing'?'Crossing arm':'Other arm')+' · '+edge.kind+' · '+format(edge.support)+' observed · '+format(edge.bridged)+' bridged']);
      for(const flow of network.flows||[])if(flow.edgeIds?.includes(j.entry.id)){
        rows.push(['Trace '+flow.id+' peak shared fractions',format(flow.maxSharedA)+' / '+format(flow.maxSharedB)]);
      }
    }
    const table=metrics(rows);
    if(j.incident.length){
      const label=element('label','Incoming edge '),select=element('select');select.id='flowJunctionEntry';
      j.incident.forEach(edge=>select.append(choice('Edge '+edge.id,edge.id)));select.value=String(incomingId);
      select.onchange=()=>{incomingId=Number(select.value);showJunction();draw();};
      label.append(select);table.before(label);
      table.after(element('p','Brown incoming · green forward · magenta predicted bend · grey other arms'));
    }
  }
  function draftRecord(label,anchors,points){
    return {label,geometrySource:label==='Supplied corners'?'supplied-anchors':'manual',anchors:copy(anchors),points:copy(points),width,height,owner:Number($('flowOwner').value),dirty:true};
  }
  function selectQuad(){
    const q=(network?.quads||[]).find(x=>String(x.id)===$('flowQuad').value);
    manual=guided=null;draft=null;
    if(q){
      const corners=q.nodeIds.map(id=>network.nodes.find(n=>n.id===id)).filter(Boolean).map(n=>[n.x,n.y]);
      if(corners.length===4 && q.polygon?.length>=4){
        draft=draftRecord('Patch '+q.id,corners,q.polygon);draft.geometrySource='automatic-measured';draft.nodeIds=copy(q.nodeIds);draft.edgeIds=copy(q.edgeIds||[]);
        draft.sourceEvidence=(network.edges||[]).filter(e=>draft.edgeIds.includes(e.id)).map(e=>({id:e.id,kind:e.kind,
          from:e.from,to:e.to,support:e.support,bridged:e.bridged,controls:e.controls}));
      }
    }
    refresh();draw();
  }
  function adjust(original,which,point){
    const anchor=original.anchors[which],dx=point[0]-anchor[0],dy=point[1]-anchor[1];
    draft.anchors=copy(original.anchors);draft.anchors[which]=point;draft.dirty=true;
    if(original.geometrySource!=='manual' && original.label!=='Manual patch'){
      draft.reviewedFrom=original.reviewedFrom||original.label;draft.label='Manual correction';
    }
    draft.geometrySource='manual';guided=null;
    delete draft.sourceEvidence;delete draft.edgeIds;delete draft.nodeIds;
    // Smoothly transfer the edited corner displacement to its two incident sides.
    draft.points=original.points.map(p=>{
      const distances=original.anchors.map(a=>(p[0]-a[0])**2+(p[1]-a[1])**2);
      const exact=distances.findIndex(d=>d<1e-9);
      const weights=distances.map(d=>1/Math.max(1e-9,d));
      const w=exact>=0?Number(exact===which):weights[which]/weights.reduce((a,b)=>a+b,0);
      return [clamp(p[0]+dx*w,0,width),clamp(p[1]+dy*w,0,height)];
    });
  }
  canvas.onpointerdown=e=>{
    if(!photo||pending)return;e.preventDefault();canvas.setPointerCapture(e.pointerId);
    const p=pos(e);pointers.set(e.pointerId,p);didDrag=false;
    if(pointers.size===1){
      const q=xy(p);corner=(draft?.anchors||[]).findIndex(a=>Math.hypot(a[0]-q[0],a[1]-q[1])*scale<=13);
      gesture={start:p,ox,oy,original:corner>=0?copy(draft):null};
    }else if(pointers.size===2){
      const [a,b]=Array.from(pointers.values()),mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2;
      gesture={distance:Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1])),scale,anchor:xy([mx,my])};corner=-1;didDrag=true;
    }
  };
  canvas.onpointermove=e=>{
    if(!gesture||!pointers.has(e.pointerId))return;
    const p=pos(e);pointers.set(e.pointerId,p);
    if(pointers.size===2&&gesture.anchor){
      const [a,b]=Array.from(pointers.values());
      scale=clamp(gesture.scale*Math.hypot(a[0]-b[0],a[1]-b[1])/gesture.distance,baseScale,Math.max(32,baseScale*4));
      ox=(a[0]+b[0])/2-gesture.anchor[0]*scale;oy=(a[1]+b[1])/2-gesture.anchor[1]*scale;didDrag=true;
    }else if(gesture.start){
      const dx=p[0]-gesture.start[0],dy=p[1]-gesture.start[1];
      if(Math.hypot(dx,dy)>3)didDrag=true;
      if(!didDrag)return;
      if(corner>=0&&draft){const pt=xy(p);adjust(gesture.original,corner,[clamp(pt[0],0,width),clamp(pt[1],0,height)]);}
      else{ox=gesture.ox+dx;oy=gesture.oy+dy;}
    }
    draw();refresh();
  };
  function release(e){
    if(!pointers.has(e.pointerId))return;
    const p=xy(pos(e));pointers.delete(e.pointerId);
    if(!pointers.size&&gesture&&!didDrag&&e.type!=='pointercancel'){
      if(manual){
        manual.push([clamp(p[0],0,width),clamp(p[1],0,height)]);
        if(manual.length===4){draft=draftRecord('Manual patch',manual,manual);manual=null;}
      }else if(corner<0)seedAt(p);
    }
    gesture=null;corner=-1;refresh();draw();
  }
  canvas.onpointerup=canvas.onpointercancel=release;
  canvas.addEventListener('wheel',e=>{if(!photo)return;e.preventDefault();zoom(Math.exp(-clamp(e.deltaY,-120,120)*.006),...pos(e));},{passive:false});
  canvas.onkeydown=e=>{
    const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!direction||!photo||pending)return;e.preventDefault();seedAt([selected[0]+direction[0],selected[1]+direction[1]]);
  };
  new ResizeObserver(()=>{if(photo&&dialog.open)fitImage();}).observe(canvas);
  function cross(a,b,c){return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}
  function crosses(a,b,c,d){return cross(a,b,c)*cross(a,b,d)<-1e-9&&cross(c,d,a)*cross(c,d,b)<-1e-9;}
  function validPolygon(poly){
    if(!poly||poly.length<3||poly.some(p=>p.length!==2||!p.every(Number.isFinite)))return false;
    const eps=1e-8;
    const coincides=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<eps;
    const on=(p,a,b)=>Math.abs(cross(a,b,p))<=eps*Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1])) &&
      p[0]>=Math.min(a[0],b[0])-eps && p[0]<=Math.max(a[0],b[0])+eps &&
      p[1]>=Math.min(a[1],b[1])-eps && p[1]<=Math.max(a[1],b[1])+eps;
    let area=0;
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length],c=poly[(i+2)%poly.length];area+=a[0]*b[1]-b[0]*a[1];
      if(coincides(a,b)||on(c,a,b)||on(a,b,c))return false;
      for(let j=i+2;j<poly.length;j++){
        if((j+1)%poly.length===i)continue;
        const u=poly[j],v=poly[(j+1)%poly.length];
        if(crosses(a,b,u,v)||on(a,u,v)||on(b,u,v)||on(u,a,b)||on(v,a,b))return false;
      }
    }
    return Math.abs(area)>1;
  }
  function overlaps(a,b){
    // Intersect the open interiors by sampling intervals between vertex rows.
    // This also detects identical or partially coincident polygon boundaries.
    for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++){
      if(crosses(a[i],a[(i+1)%a.length],b[j],b[(j+1)%b.length]))return true;
    }
    const ys=Array.from(new Set([...a,...b].map(p=>p[1]))).sort((x,y)=>x-y);
    function intersections(poly,y){
      const xs=[];
      for(let i=0;i<poly.length;i++){
        const p=poly[i],q=poly[(i+1)%poly.length];
        if((p[1]>y)!==(q[1]>y))xs.push(p[0]+(y-p[1])*(q[0]-p[0])/(q[1]-p[1]));
      }
      return xs.sort((x,y)=>x-y);
    }
    for(let i=1;i<ys.length;i++){
      const y=(ys[i-1]+ys[i])*.5,ax=intersections(a,y),bx=intersections(b,y);
      for(let j=0,k=0;j+1<ax.length&&k+1<bx.length;){
        if(Math.min(ax[j+1],bx[k+1])-Math.max(ax[j],bx[k])>1e-5)return true;
        if(ax[j+1]<bx[k+1])j+=2;else k+=2;
      }
    }
    return false;
  }
  function surfaceValid(){
    if(!draft||!validPolygon(draft.points)||!validPolygon(draft.anchors))return false;
    return FitLabPatchFit.projection(draft.anchors.map(([x,y])=>({x:x/width,y:y/height})))!==null;
  }
  async function persist(next){
    const saved={version:1,sourceSha256:sha,width,height,coordinateSpace:'oriented-source-image-edges',
      settings:settings(),seed:selected.slice(),records:copy(next),scope:$('flowScope').value,extent:scope?{...scope}:null};
    if(context){
      const ok=await window.FitLabFlowProject.save(context.projectId,source.id,sha,saved);
      if(!ok)throw Error('Could not save the project revision.');
      source.saved=saved;
    }else{
      try{localStorage.setItem(storageKey(),JSON.stringify(saved));}catch{throw Error('Device storage is full or unavailable.');}
    }
    return saved;
  }
  async function saveSurface(){
    if(draft?.geometrySource==='supplied-anchors'||draft?.label==='Supplied corners'||(guided&&!guided.accepted)){status('The supplied corners need an accepted guided fit or an explicit manual correction.');return;}
    if(!surfaceValid()){status('Mark four distinct corners in order around a simple patch.');return;}
    if(accepted.some(r=>r.id!==draft.id&&overlaps(draft.points,r.points))){
      status('The interior overlaps an accepted surface. Adjust its corners or review the existing surface.');return;
    }
    const old=accepted.find(r=>r.id===draft.id),record=copy(draft);
    Object.assign(record,{owner:Number($('flowOwner').value),id:old?.id||crypto.randomUUID(),revision:(old?.revision||0)+1,
      sourceSha256:sha,width,height,seed:selected.slice(),scope:$('flowScope').value,analysisRoi:roi(),settings:settings(),
      approvedAt:new Date().toISOString(),dirty:false});
    if(old)record.history=[...(old.history||[]),{revision:old.revision,owner:old.owner,points:old.points,anchors:old.anchors,approvedAt:old.approvedAt}];
    const next=accepted.filter(r=>r.id!==record.id).concat(record);
    saving=true;refresh();
    try{
      await persist(next);accepted=next;draft=copy(record);recordOptions(record.id);
      status('Accepted '+surfaces[record.owner]+' · revision '+record.revision+'.');log($('flowStatus').textContent);
    }catch(error){status(error.message);}
    saving=false;refresh();draw();
  }
  function exportSurface(){
    const data={version:1,width,height,orientation:'applied',sourceSha256:sha,role:source.role||'study',
      coordinateSpace:'oriented-source-image-edges',outside:'unknown',
      polygons:accepted.filter(r=>r.owner!==0).map(r=>({owner:r.owner,points:r.points,id:r.id,revision:r.revision,geometrySource:r.geometrySource||'unspecified',label:r.label})),
      background:accepted.filter(r=>r.owner===0).map(r=>r.points),
      exclusions:(source.exclusions||[]).map(poly=>poly.map(p=>[p.x*width,p.y*height]))};
    const name='FitLab_Surface_'+sha.slice(0,12)+'.json';
    if(window.FitLabAndroid?.saveText?.(name,JSON.stringify(data,null,2)))status('Choose a destination for '+name+'.');
    else status('Could not open the document picker.');
  }
  $('flowSource').onchange=chooseSource;
  $('flowScope').onchange=()=>{cancel();scope=roi();clearAnalysis();status('Scope changed. Tap an action to analyse.');};
  $('flowRoi').onchange=()=>{cancel();scope=roi();clearAnalysis();status('Local extent updated.');};
  $('flowSettings').onchange=()=>{cancel();clearAnalysis();status('Settings updated. Run the analysis again.');};
  $('flowInspect').onclick=()=>submit('inspect');
  $('flowTiles').onclick=()=>submit('tiles');
  $('flowReset').onclick=()=>submit('reset');
  $('flowStep').onclick=()=>{if(walkStarted)submit('step');else if(submit('reset'))pending.thenStep=true;};
  $('flowMode').onchange=$('flowPattern').onchange=$('flowLaps').onchange=$('flowMotion').onchange=$('flowPeriod').onchange=$('flowOpposedPair').onchange=()=>{
    // Only the wave belongs to the chosen types. Keep reviewed surfaces and other evidence.
    pausePlayback();wave=null;routes=[];reportedBlocks.clear();$('flowReport').replaceChildren();
    status('Flow settings changed. Choose Route flow to restart from this seed.');refresh();draw();
  };
  $('flowNegotiate').onclick=()=>{
    pausePlayback();$('flowPattern').value='circular';submit('negotiate');
  };
  $('flowWave').onclick=()=>{pausePlayback();submit('flow');};
  $('flowTick').onclick=()=>{pausePlayback();submit('flowTick');};
  $('flowPlay').onclick=()=>{
    if(playing){pausePlayback();refresh();return;}
    playing=true;if(!submit(wave?'flowTick':'flow'))pausePlayback();refresh();
  };
  $('flowCurves').onclick=()=>submit('curves',{roi:$('flowScope').value==='local'?scope:roi()});
  $('flowTuft').onclick=()=>{
    const p=source.key==='front'?[[415.865,211.084],[585.324,213.026],[589.788,395.269],[414.304,393.79]]:
      [[332.206,204.735],[488.239,202.409],[521.184,380.084],[369.09,384.27]];
    const edges=shiftPoints(p,.5);draft=draftRecord('Supplied corners',edges,edges);manual=guided=null;$('flowQuad').value='';
    status('Supplied tuft landmarks loaded. Fit the sides to check photo evidence.');draw();refresh();
  };
  $('flowGuided').onclick=()=>{
    if(!draft||!surfaceValid()){status('Choose four distinct, ordered corners before fitting the sides.');return;}
    const centres=shiftPoints(draft.anchors,-.5);
    if(centres.some(([x,y])=>x<0||x>width-1||y<0||y>height-1)){
      status('Move the guided corners onto the measured pixel centres inside the image.');return;
    }
    submit('guided',{nodes:centres});
  };
  $('flowDensity').onchange=draw;
  $('flowLineWidth').oninput=()=>{lineWidth=Number($('flowLineWidth').value);draw();};
  $('flowSaveSettings').onclick=async()=>{try{await persist(accepted);status('Settings and seed saved for '+source.name+'.');}catch(error){status(error.message);}};

  $('flowProposals').onclick=()=>submit('proposals');
  $('flowCancel').onclick=cancel;
  $('flowZoom').value='100%';$('flowIn').onclick=()=>zoom(1.6);$('flowOut').onclick=()=>zoom(1/1.6);$('flowFit').onclick=fitImage;
  $('flowQuad').onchange=selectQuad;
  $('flowManual').onclick=()=>{draft=guided=null;manual=[];$('flowQuad').value='';refresh();draw();};
  $('flowOwner').onchange=()=>{if(draft){draft.owner=Number($('flowOwner').value);draft.dirty=true;}refresh();};
  $('flowRotate').onclick=()=>{if(!draft)return;draft.anchors.push(draft.anchors.shift());draft.dirty=true;draw();refresh();};
  $('flowReverse').onclick=()=>{if(!draft)return;draft.anchors=[draft.anchors[0],...draft.anchors.slice(1).reverse()];draft.dirty=true;draw();refresh();};
  $('flowSave').onclick=saveSurface;
  $('flowApply').onclick=async()=>{
    if(!context||!draft?.id||draft.dirty||(guided&&!guided.accepted))return;
    const ok=await window.FitLabFlowProject.apply(context.projectId,source.id,sha,draft);
    if(ok){source.mask=draft.points.map(([x,y])=>({x:x/width,y:y/height}));status('Project anchors and patch outline updated.');log($('flowStatus').textContent);}
    else status('Project patch was not updated.');
  };
  $('flowRecords').onchange=refresh;
  $('flowRecall').onclick=()=>{
    const r=accepted.find(r=>r.id===$('flowRecords').value);if(!r)return;draft=copy(r);manual=guided=null;
    $('flowOwner').value=String(r.owner);$('flowQuad').value='';status('Reviewing '+r.label+' · revision '+r.revision+'.');refresh();draw();
  };
  $('flowExport').onclick=exportSurface;
  function close(){
    if(!dialog.open)return false;
    if(saving){status('Saving surface…');return true;}
    if(!pending)bridge.cancel?.();
    cancel();dialog.close();pointers.clear();gesture=null;return true;
  }
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  $('flowClose').onclick=close;window.FitLabFlowClose=close;window.FitLabCloseFlow=close;
  $('flowHome').hidden=false;$('flowHome').onclick=()=>open(false);
  $('flowPatch').hidden=false;$('flowPatch').onclick=()=>open(true);
})();
