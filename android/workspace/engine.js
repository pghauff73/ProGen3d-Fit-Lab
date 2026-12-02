/* Fit Lab browser demonstrator. Fixed synthetic observations and independent material colours.
 * Every evaluation uses one parametric model across six supplied perspective cameras.
 * Engine events cover grammar, geometry, camera, depth, shade, patch, score and selection.
 * Detailed tracing streams per-triangle projection and every raster/scoring decision in
 * synchronous packets. Consumers decide which packets to persist. UI cadence is independent.
 */
(function (global) {
  'use strict';
  const W = 156, H = 170, N = W * H, FOV = 42, LIMIT = 0.12;
  const initial = Object.freeze({legX: -0.24, taper: 0.84});
  const fixture = Object.freeze({legX: -0.28, taper: 0.60});
  const names = ['Front', 'Front left', 'Left', 'Rear left', 'Rear', 'Front right'];
  const eyes = [[0, .90, 2.05], [-1.18, .95, 1.70], [-2.05, .90, .03], [-1.40, .95, -1.50], [0, .90, -2.05], [1.18, .95, 1.70]];
  const parts = ['Background', 'Seat', 'Back', 'FrontLeftLeg', 'FrontRightLeg', 'RearLeftLeg', 'RearRightLeg'];
  const light = [-1.05, 1.98, 1.28];
  const now = () => (global.performance ? global.performance.now() : Date.now());
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  const sub = (a,b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const norm = a => { const d = Math.hypot(...a) || 1; return [a[0]/d,a[1]/d,a[2]/d]; };
  const camera = i => {
    const eye = eyes[i], look = [0,.62,0], fwd = norm(sub(look, eye));
    const right = norm(cross(fwd, [0,1,0])), up = cross(right, fwd);
    const focal = H / (2*Math.tan(FOV*Math.PI/360));
    return {eye,look,forward:fwd,right,up,focal,verticalFov:FOV};
  };
  const cams = eyes.map((_,i) => camera(i));
  function roundedLoop(w, h, rad) {
    const points = [], ca = [[w/2-rad,h/2-rad],[-w/2+rad,h/2-rad],[-w/2+rad,-h/2+rad],[w/2-rad,-h/2+rad]];
    ca.forEach(([cx,cy],corner) => {
      for (let j=0;j<=4;j++) {
        const a = Math.PI/2*(corner+j/4);
        points.push([cx+rad*Math.cos(a), cy+rad*Math.sin(a)]);
      }
    });
    return points;
  }
  function build(params) {
    const triangles=[];
    function add(a,b,c,p) { triangles.push({a,b,c,p,n:norm(cross(sub(b,a),sub(c,a)))}); }
    function stitch(rings,p) {
      for (let j=0;j<rings.length-1;j++) {
        const r=rings[j], s=rings[j+1];
        for (let i=0;i<r.length;i++) {const k=(i+1)%r.length;add(r[i],s[i],s[k],p);add(r[i],s[k],r[k],p);}
      }
      [rings[0],rings[rings.length-1]].forEach(r => {
        const center=[0,0,0];
        for(const v of r) for(let k=0;k<3;k++) center[k]+=v[k]/r.length;
        for(let k=0;k<r.length;k++) add(center,r[k],r[(k+1)%r.length],p);
      });
    }
    function cushion(w,h,d,rad,transform,p) {
      const rings=[[-d/2,.92],[-d*.31,.99],[d*.22,1],[d/2,.94]].map(([e,s]) =>
        roundedLoop(w*s,h*s,rad).map(([u,v])=>transform(u,v,e)));
      stitch(rings,p);
    }
    cushion(.79,.72,.125,.091,(x,z,e)=>[x,.62+e,z],1);
    cushion(.73,.65,.113,.09,(x,y,e)=>[x,.951+y,-.273-.14*(y+.325)+e],2);
    const legs=[[params.legX,.235],[.28,.235],[-.27,-.231],[.27,-.231]];
    legs.forEach(([x,z],i)=>{
      const rings=[[.015,params.taper],[.565,1]].map(([y,s],k)=>{
        const fx=x+(k?0:Math.sign(x)*.022),fz=z+(k?0:Math.sign(z)*.041), r=.0355*s;
        return [[-r,-r],[r,-r],[r,r],[-r,r]].map(([a,b])=>[fx+a,y,fz+b]);
      });
      stitch(rings,i+3);
    });
    return triangles;
  }
  function project(v,c) {
    const rel=sub(v,c.eye),d=dot(rel,c.forward);
    return [W/2 + dot(rel,c.right)*c.focal/d,H/2 - dot(rel,c.up)*c.focal/d,1/d];
  }
  function frame(geom,vi,trace,meta) {
    const camera=cams[vi], depth=new Float32Array(N).fill(Infinity), ids=new Uint8Array(N);
    const rgb=new Float32Array(N*3), gain=new Float32Array(N), normals=new Float32Array(N*3), world=new Float32Array(N*3);
    const counts={triangles:geom.length,projections:geom.length*3,bboxTests:0,inside:0,depthWrites:0,shaded:0,litPixels:0,scorePixels:0,maskTests:0};
    let k=-1;
    for(const tri of geom) {
      k++;
      const a=project(tri.a,camera),b=project(tri.b,camera),c=project(tri.c,camera);
      const den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
      const x0=clamp(Math.floor(Math.min(a[0],b[0],c[0])),0,W), x1=clamp(Math.ceil(Math.max(a[0],b[0],c[0])),0,W);
      const y0=clamp(Math.floor(Math.min(a[1],b[1],c[1])),0,H), y1=clamp(Math.ceil(Math.max(a[1],b[1],c[1])),0,H);
      const skipped=Math.abs(den)<1e-8 || [a,b,c].some(p=>p[2]<=0);
      // Compact lossless-decision trace: status 0 outside, 1 behind nearest, 2 writes.
      // Coordinates implicit in scan order; barycentric and depth intermediates retained.
      const area=(x1-x0)*(y1-y0), statuses=trace&&!skipped?new Uint8Array(area):null;
      const values=trace&&!skipped?new Float64Array(area*5):null;
      if (!skipped) {
        const nx=dot(tri.n,sub(camera.eye,tri.a))<0?tri.n.map(v=>-v):tri.n;
        for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
          counts.bboxTests++;
          const oi=(y-y0)*(x1-x0)+(x-x0),p=y*W+x;
          const u=((b[1]-c[1])*(x+.5-c[0])+(c[0]-b[0])*(y+.5-c[1]))/den;
          const v=((c[1]-a[1])*(x+.5-c[0])+(a[0]-c[0])*(y+.5-c[1]))/den;
          const w=1-u-v;
          if(values){values[oi*5]=u;values[oi*5+1]=v;values[oi*5+2]=w;values[oi*5+3]=NaN;values[oi*5+4]=depth[p];}
          if(u<0||v<0||w<0) continue;
          counts.inside++;
          const d=1/(u*a[2]+v*b[2]+w*c[2]);
          if(values){values[oi*5+3]=d;statuses[oi]=1;}
          if(d>=depth[p]) continue;
          if(statuses) statuses[oi]=2;
          counts.depthWrites++;depth[p]=d;ids[p]=tri.p;
          for(let j=0;j<3;j++){
            world[p*3+j]=d*(u*a[2]*tri.a[j]+v*b[2]*tri.b[j]+w*c[2]*tri.c[j]);
            normals[p*3+j]=nx[j];
          }
        }
      }
      if(trace) trace({stage:'triangle',...meta,view:vi,triangle:k,part:parts[tri.p],world:[tri.a,tri.b,tri.c],projected:[a,b,c],bounds:[x0,y0,x1,y1],denominator:den,skipped,statuses,values});
    }
    for(let p=0;p<N;p++) {
      if(!ids[p])continue;
      counts.shaded++;
      const j=3*p, dx=light[0]-world[j],dy=light[1]-world[j+1],dz=light[2]-world[j+2];
      const d2=dx*dx+dy*dy+dz*dz, response=Math.max(0,(dx*normals[j]+dy*normals[j+1]+dz*normals[j+2])/Math.sqrt(d2));
      // A fixed synthetic material with analytic grain, wholly independent of the reference image.
      const wood=ids[p]>=3, base=wood?[.215,.090,.036]:[.64,.335,.078];
      const grain=wood ? .95+.035*Math.sin(world[j]*663+world[j+1]*31) : .985+.014*Math.cos(world[j]*487)*Math.sin(world[j+1]*589+world[j+2]*419);
      const g=.28+2.75*response/(d2+.05); gain[p]=g;
      for(let n=0;n<3;n++)rgb[j+n]=base[n]*g*grain;
      if(rgb[j]*.2126+rgb[j+1]*.7152+rgb[j+2]*.0722>LIMIT)counts.litPixels++;
    }
    if(trace) trace({stage:'shading',...meta,view:vi,width:W,height:H,world,normals,depth,ids,rgb,gain,light,counts:{...counts}});
    return {depth,ids,rgb,gain,normals,world,counts};
  }
  const isPatch = id => id===3;
  function compare(ref,img,trace,meta) {
    let intersect=0,union=0,patchIntersection=0,patchUnion=0,err=0,n=0;
    const values=trace?new Float32Array(N):null;
    for(let p=0;p<N;p++){
      const a=ref.ids[p],b=img.ids[p];
      if(a||b)union++;
      if(isPatch(a)||isPatch(b))patchUnion++;
      if(isPatch(a)&&isPatch(b))patchIntersection++;
      if(!a||!b)continue;
      intersect++;
      const j=3*p,dr=img.rgb[j]-ref.rgb[j],dg=img.rgb[j+1]-ref.rgb[j+1],db=img.rgb[j+2]-ref.rgb[j+2];
      const e=Math.sqrt(dr*dr+dg*dg+db*db);err+=e;n++;if(values)values[p]=e;
    }
    img.counts.maskTests=N;img.counts.scorePixels=n;
    const iou=intersect/Math.max(1,union),patchIoU=patchUnion?patchIntersection/patchUnion:null;
    const rgbError=n?err/n:1;
    const result={iou,patchIoU,rgbError,intersection:intersect,union,patchIntersection,patchUnion,overlap:n,rgbSum:err,loss:rgbError+.25*(1-iou)+(patchIoU==null?0:.12*(1-patchIoU))};
    if(trace)trace({stage:'score',...meta,width:W,height:H,observed:ref.ids,projected:img.ids,rgbResidual:values,result});
    return result;
  }
  function joint(rows) {
    const n=rows.length,visible=rows.filter(v=>v.patchIoU!==null);
    const overlap=rows.reduce((acc,r)=>acc+r.overlap,0);
    const rgbError=overlap?rows.reduce((acc,r)=>acc+r.rgbSum,0)/overlap:1;
    const iou=rows.reduce((acc,r)=>acc+r.iou,0)/n;
    const patchIoU=visible.length?visible.reduce((acc,r)=>acc+r.patchIoU,0)/visible.length:null;
    return {iou,patchIoU,rgbError,loss:rgbError+.25*(1-iou)+(patchIoU==null?0:.12*(1-patchIoU)),views:n,overlap};
  }
  const stages=[
    {name:'Place leg',key:'legX',d:[0,-.08,-.04,.04,.08]},
    {name:'Refine placement',key:'legX',d:[0,-.02,-.01,.01,.02]},
    {name:'Fit taper',key:'taper',d:[0,-.32,-.24,-.16,-.08,.08,.16,.24,.32]},
    {name:'Refine taper',key:'taper',d:[0,-.04,-.02,.02,.04]}
  ];
  const bounds={legX:[-.36,-.14],taper:[.35,1.18]};
  function valid(params,base) {
    const copy={...base};
    for(const key in bounds) if(params[key]!==undefined && Number.isFinite(Number(params[key]))) copy[key]=Number(clamp(Number(params[key]),...bounds[key]).toFixed(4));
    return copy;
  }
  // Serialise the same closed section geometry into native ProGen3D Loft productions.
  // The browser runtime fits its own two-parameter grammar and synthetic material response;
  // desktop compilation, material appearance and parity require the separate native runtime.
  function grammarSource(p) {
    const fmt=x=>Number(x.toFixed(7)).toString();
    const section=(z,points)=>'    section('+fmt(z)+' Polygon '+points.map(pt=>pt.map(fmt).join(' ')).join('  ')+')';
    const rings=[[-.5,.92],[-.31,.99],[.22,1],[.5,.94]];
    const seat=rings.map(([h,s])=>section(.125*h,roundedLoop(.79*s,.72*s,.091))).join('\n');
    const ang=-Math.atan(.14),ca=Math.cos(ang),sa=Math.sin(ang);
    const back=rings.map(([h,s])=>{
      const e=.113*h,points=roundedLoop(.73*s,.65*s,.09).map(([x,y])=>[x,y/ca+e*sa]);
      return section(e*ca,points);
    }).join('\n');
    return [
      '# ProGen3D Fit Lab | Y up, front +Z, model units in metres.',
      '# Fitted with six synthetic views. Native material and lighting replay requires verification.',
      '# Start passes the front-left attachment x and the common foot / top width ratio.',
      'Start -> Chair('+fmt(p.legX)+' '+fmt(p.taper)+')',
      'Chair(x r) ->',
      '  Light(ScreenKey type(Point) position(-1.05 1.98 1.28) lumens(900) range(10) shadow(off))',
      '  [ Seat ] [ Back ]',
      '  [ FrontLeftLeg(x r) ] [ FrontRightLeg(r) ] [ RearLeftLeg(r) ] [ RearRightLeg(r) ]',
      'FrontLeftLeg(x r) -> [ T(x 0 0.235) Leg(-1 1 r) ]',
      'FrontRightLeg(r) -> [ T(0.28 0 0.235) Leg(1 1 r) ]',
      'RearLeftLeg(r) -> [ T(-0.27 0 -0.231) Leg(-1 -1 r) ]',
      'RearRightLeg(r) -> [ T(0.27 0 -0.231) Leg(1 -1 r) ]',
      '',
      'Seat -> [ T(0 0.62 0) A(-90 0) !I(Loft(',seat,
      '    cap(all)) material(usertexture1) 1 0.3) ]',
      'Back -> [ T(0 0.951 -0.3185) A('+fmt(ang*180/Math.PI)+' 0) !I(Loft(',back,
      '    cap(all)) material(usertexture1) 1 0.3) ]',
      '',
      'Leg(sx sz r) -> [ A(-90 0) !I(Loft(',
      '    section(0.015 Polygon sx*0.022-0.0355*r 0-sz*0.041-0.0355*r',
      '      sx*0.022+0.0355*r 0-sz*0.041-0.0355*r',
      '      sx*0.022+0.0355*r 0-sz*0.041+0.0355*r',
      '      sx*0.022-0.0355*r 0-sz*0.041+0.0355*r)',
      '    section(0.565 Polygon -0.0355 -0.0355  0.0355 -0.0355  0.0355 0.0355  -0.0355 0.0355)',
      '    cap(all)) material(brownwalnutwood) 1 0.3) ]',''
    ].join('\n');
  }
  function create(options={}) {
    let params={...initial}, state='idle', phase='Ready', epoch=0,timer=0,tickNo=0,seq=0;
    let stageNo=0,candidates=[],candidateNo=0,vi=0,model,rows=[],candidateFrames=[],best=null,score=null,viewScores=[],total=0;
    let traceMode='summary',cycles=0,observations=null,shown=null,displayMetrics=null,perViewMask=[];
    let counts={};
    const canvases=new WeakMap(), previews=[], previewParams=[], imageCache=new Map();
    let lastEvaluation=null, paintVersion=0;
    const tokens=Object.freeze({geometry:'geometry.generate',project:'camera.project',depth:'raster.depth',shade:'light.shade',patch:'patch.match',score:'score.view'});
    const activeTrace=() => traceMode==='full'&&typeof options.onTrace==='function'?options.onTrace:null;
    function event(type,title,detail,data={},view=null,extraCounts={}) {
      const e={id:++seq,time:now(),type,title,detail,view,phase,counts:extraCounts,data};
      if(options.onEvent)options.onEvent(e);
      return e;
    }
    function snapshot() {
      return {status:state,phase,progress:Math.min(1,total?tickNo/total:state==='complete'?1:0),params:{...params},
        score,viewScores:[...viewScores],counts:{...counts},candidate:candidates[candidateNo]||null,view:vi,
        stage:stageNo,revision:cycles,trace:traceMode,events:seq,fixture:'Synthetic reference images',width:W,height:H,lastEvaluation};
    }
    function notify(){ if(options.onState)options.onState(snapshot()); }
    function ensureRef(){
      if(observations)return;
      const refModel=build(fixture);
      observations=names.map((_,i)=>frame(refModel,i,null,{}));
    }
    function ensureShown(instrument=false){
      ensureRef();if(shown)return;
      const g=build(params);
      const trace=instrument?activeTrace():null,meta={phase,candidate:{...params}};
      if(instrument)event(tokens.geometry,'Generate shared grammar',g.length+' triangles · all views.',{...meta,triangles:g.length});
      shown=[];displayMetrics=[];
      for(let i=0;i<names.length;i++){
        if(instrument)event(tokens.project,'Project camera',names[i]+' · '+FOV+'° vertical field of view.',{...meta,camera:cams[i]},i);
        const f=frame(g,i,trace,meta),m=compare(observations[i],f,trace,{...meta,view:i});
        shown.push(f);displayMetrics.push(m);
        if(instrument){
          counts.frames=(counts.frames||0)+1;
          for(const key of Object.keys(f.counts))counts[key]=(counts[key]||0)+f.counts[key];
          event(tokens.depth,'Resolve nearest surfaces',f.counts.depthWrites+' depth writes.',{...meta,depthWrites:f.counts.depthWrites},i,f.counts);
          event(tokens.shade,'Calculate light response',f.counts.shaded+' covered samples.',{...meta,threshold:LIMIT},i,f.counts);
          event(tokens.patch,'Match front-left leg',m.patchIntersection+' / '+m.patchUnion+' patch pixels intersect.',{...meta,patchIoU:m.patchIoU},i,f.counts);
          event(tokens.score,'Score view',names[i]+' · silhouette '+(100*m.iou).toFixed(1)+'%',{...meta,...m},i,f.counts);
        }
      }
      // Show current grammar measurements immediately, apart from transient candidate scores.
      score=joint(displayMetrics);viewScores=displayMetrics.map((r,i)=>({...r,view:i,name:names[i]}));
    }
    function halt(nextState='stopped'){
      epoch++;if(timer)global.clearTimeout(timer);timer=0;
      state=nextState;
    }
    function setupStage(){
      const s=stages[stageNo],seen=new Set();candidates=[];
      for(const d of s.d){
        const p=valid({[s.key]:params[s.key]+d},params), key=p[s.key];
        if(!seen.has(key)){seen.add(key);candidates.push(p);}
      }
      phase=s.name;candidateNo=0;vi=0;rows=[];best=null;
      event('fit.stage',phase,'The same candidate is evaluated from every supplied camera.',{parameter:s.key,candidates:candidates.length});
    }
    function prepare(){
      halt('paused');previews.length=0;previewParams.length=0;lastEvaluation=null;paintVersion++;ensureShown();counts={frames:0,triangles:0,projections:0,bboxTests:0,inside:0,depthWrites:0,shaded:0,scorePixels:0,maskTests:0,litPixels:0};
      tickNo=0;stageNo=0;total=6*stages.reduce((v,s)=>v+s.d.length,0);
      perViewMask=names.map(()=>({hits:new Uint16Array(N),frames:0}));
      event('fit.start','Fit started','Six fixed synthetic reference images · one shared grammar.',{params:{...params},views:names.slice()});
      setupStage();
    }
    function advance(){
      if(stageNo>=stages.length)return;
      const candidate=candidates[candidateNo],meta={candidate:{...candidate},phase};
      if(vi===0){
        rows=[];candidateFrames=[];model=build(candidate);
        event(tokens.geometry,'Generate grammar geometry',model.length+' triangles from the shared chair.',{...meta,triangles:model.length});
      }
      const trace=activeTrace();
      const cam=cams[vi];
      event(tokens.project,'Project camera',names[vi]+' · '+FOV+'° vertical field of view.',{...meta,camera:cam},vi);
      const img=frame(model,vi,trace,meta),m=compare(observations[vi],img,trace,{...meta,view:vi});
      const stat=img.counts;
      candidateFrames[vi]=img;previews[vi]=img;previewParams[vi]={...candidate};paintVersion++;
      lastEvaluation={view:vi,params:{...candidate},metrics:m,counts:stat};
      counts.frames++;for(const key of Object.keys(stat))counts[key]=(counts[key]||0)+stat[key];
      const buf=perViewMask[vi];
      for(let p=0;p<N;p++){
        const j=p*3;if(img.rgb[j]*.2126+img.rgb[j+1]*.7152+img.rgb[j+2]*.0722>LIMIT)buf.hits[p]++;
      }
      buf.frames++;
      rows.push({...m,view:vi,name:names[vi]});
      event(tokens.depth,'Resolve nearest surfaces',stat.depthWrites+' depth writes · '+stat.bboxTests+' raster tests.',{...meta,bboxTests:stat.bboxTests,inside:stat.inside,depthWrites:stat.depthWrites},vi,stat);
      event(tokens.shade,'Calculate light response',stat.shaded+' visible samples shaded with the fixed point light.',{...meta,litPixels:stat.litPixels,threshold:LIMIT},vi,stat);
      event(tokens.patch,'Match front-left leg',m.patchUnion?m.patchIntersection+' / '+m.patchUnion+' patch pixels intersect.':'Patch hidden in this view.',{...meta,patchIoU:m.patchIoU,intersection:m.patchIntersection,union:m.patchUnion},vi,stat);
      event(tokens.score,'Score view',names[vi]+' · silhouette '+(100*m.iou).toFixed(1)+'% · RGB '+m.rgbError.toFixed(4),{...meta,...m},vi,stat);
      vi++;tickNo++;
      if(vi===names.length){
        const s=joint(rows);
        event('candidate.score','Compare candidate','Six-view loss '+s.loss.toFixed(5)+'.',{...meta,...s});
        if(!best||s.loss<best.score.loss-1e-10)best={params:{...candidate},score:s,rows:rows.slice(),frames:candidateFrames.slice()};
        vi=0;candidateNo++;
        if(candidateNo>=candidates.length){
          const old={...params}, changed=old.legX!==best.params.legX||old.taper!==best.params.taper;
          params=best.params;score=best.score;viewScores=best.rows;
          shown=best.frames;displayMetrics=best.rows;if(changed)cycles++;
          event(changed?'grammar.revision':'grammar.keep',changed?'Apply shared grammar revision':'Keep shared grammar',phase+' · '+(changed?'improved':'retained')+' the selected six-view score.',{before:old,after:{...params},score});
          stageNo++;
          if(stageNo<stages.length)setupStage();
          else {
            state='complete';phase='Complete';tickNo=total;
            event('fit.complete','Fit complete','The selected grammar was evaluated against all six views.',{params:{...params},score,counts:{...counts}});
          }
        }
      }
      notify();
    }
    function schedule(token){
      if(state!=='running'||epoch!==token)return;
      timer=global.setTimeout(()=>{timer=0;if(state!=='running'||epoch!==token)return;advance();schedule(token);},18);
    }
    function start(){if(state==='running')return snapshot();if(state!=='paused')prepare();state='running';event('fit.run','Running','Live calculations are active.');notify();schedule(epoch);return snapshot();}
    function pause(){if(state==='running'){halt('paused');event('fit.pause','Fit paused','Candidate and view are retained.');notify();}return snapshot();}
    function step(){if(state==='running')pause();if(state!=='paused')prepare();advance();return snapshot();}
    function stop(){halt('stopped');previews.length=0;previewParams.length=0;paintVersion++;phase='Stopped';event('fit.stop','Fit stopped','Kept the last completed grammar revision.');notify();return snapshot();}
    function reset(){halt('idle');previews.length=0;previewParams.length=0;lastEvaluation=null;paintVersion++;params={...initial};phase='Ready';counts={};perViewMask=[];shown=null;cycles=0;tickNo=0;total=0;stageNo=0;vi=0;candidates=[];ensureShown(true);event('grammar.reset','Restore initial grammar','Reset both fitted parameters.',{params:{...params}});notify();return snapshot();}
    function setParams(next){
      const p=valid(next||{},params);
      halt('idle');previews.length=0;previewParams.length=0;lastEvaluation=null;paintVersion++;phase='Manual edit';const before=params;params=p;shown=null;perViewMask=[];tickNo=0;total=0;candidates=[];vi=0;stageNo=0;counts={};
      ensureShown(true);cycles++;event('grammar.edit','Edit grammar','Recomputed six projections from the supplied values.',{before,after:{...params},score});notify();return snapshot();
    }
    function visualFrame(i) {
      return (state==='paused'||state==='running')&&previews[i]?previews[i]:shown[i];
    }
    function sample(view,u,v,emit=true){
      ensureShown();const i=clamp(Math.round(view)||0,0,5),x=clamp(Math.floor(u*W),0,W-1),y=clamp(Math.floor(v*H),0,H-1),p=y*W+x,j=p*3,f=visualFrame(i),ref=observations[i];
      const arr=a=>Array.from(a.subarray(j,j+3));
      const ret={view:i,viewName:names[i],params:f===shown[i]?{...params}:previewParams[i],x,y,part:parts[f.ids[p]],observedPart:parts[ref.ids[p]],depth:Number.isFinite(f.depth[p])?f.depth[p]:null,world:arr(f.world),normal:arr(f.normals),rgb:arr(f.rgb),referenceRGB:arr(ref.rgb),gain:f.gain[p],residual:Math.hypot(f.rgb[j]-ref.rgb[j],f.rgb[j+1]-ref.rgb[j+1],f.rgb[j+2]-ref.rgb[j+2]),overlap:!!(ref.ids[p]&&f.ids[p]),observedPatch:isPatch(ref.ids[p]),projectedPatch:isPatch(f.ids[p]),coverage:perViewMask[i]?.hits[p]??null};
      if(emit)event('sample.inspect','Inspect screen sample',names[i]+' · ('+x+', '+y+') · '+ret.part,ret,i);
      return ret;
    }
    function draw(c,view=1,mode='overlay'){
      ensureShown();const i=clamp(Math.round(view)||0,0,5),f=visualFrame(i),r=observations[i],ctx=c.getContext('2d');
      if(!ctx)return;
      const key=i+' '+mode,version=mode==='reference'?0:paintVersion;
      let cached=imageCache.get(key);
      if(!cached){
        const surface=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(W,H):global.document.createElement('canvas');
        surface.width=W;surface.height=H;cached={surface,version:-1};imageCache.set(key,cached);
      }
      const off=cached.surface;
      if(cached.version!==version){
      const target=off.getContext('2d'),img=target.createImageData(W,H),out=img.data;
      const channel=v=>Math.round(255*clamp(v<=.0031308?12.92*v:1.055*Math.pow(v,1/2.4)-.055,0,1));
      const boundary=(ids,p)=>{const id=ids[p];return id&&((p%W>0&&ids[p-1]!==id)||(p%W<W-1&&ids[p+1]!==id)||(p>=W&&ids[p-W]!==id)||(p<N-W&&ids[p+W]!==id));};
      for(let p=0;p<N;p++){
        const j=p*3,q=p*4,y=(p/W)|0,x=p%W;
        const selected=(mode==='reference'||mode==='overlay')?r:f;
        let R,G,B;
        if(selected.ids[p]){R=channel(selected.rgb[j]);G=channel(selected.rgb[j+1]);B=channel(selected.rgb[j+2]);}
        else{R=33+Math.round(y/H*8);G=38+Math.round(y/H*8);B=42+Math.round(y/H*9);}
        if(mode==='overlay'){
          if(boundary(r.ids,p)){R=54;G=233;B=229;}
          if(boundary(f.ids,p)&&((x+y)%6<3)){R=255;G=177;B=72;}
        }else if(mode==='gain'){const v=channel(f.gain[p]);R=G=B=v;}
        else if(mode==='depth'){const v=f.ids[p]?Math.round(245*clamp((2.8-f.depth[p])/1.45,.1,1)):12;R=G=B=v;}
        else if(mode==='threshold'){const v=f.rgb[j]*.2126+f.rgb[j+1]*.7152+f.rgb[j+2]*.0722>LIMIT?240:13;R=G=B=v;}
        else if(mode==='coverage'){const data=perViewMask[i];const t=data&&data.frames?data.hits[p]/data.frames:0;R=Math.round(14+105*t);G=Math.round(21+197*t);B=Math.round(27+194*t);}
        else if(mode==='residual'||mode==='patch'){
          const a=mode==='patch'?isPatch(r.ids[p]):!!r.ids[p],b=mode==='patch'?isPatch(f.ids[p]):!!f.ids[p];
          if(a&&!b){R=55;G=230;B=225;}else if(b&&!a){R=255;G=175;B=71;}
          else {const e=Math.min(1,Math.hypot(r.rgb[j]-f.rgb[j],r.rgb[j+1]-f.rgb[j+1],r.rgb[j+2]-f.rgb[j+2])*6);
            R=Math.round(19+(a?23:0)+e*176);G=Math.round(26+(a?33:0)+e*54);B=Math.round(32+(a?37:0)+e*7);}
        }
        out[q]=R;out[q+1]=G;out[q+2]=B;out[q+3]=255;
      }
      target.putImageData(img,0,0);cached.version=version;
      }
      ctx.save();ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle='#23292e';ctx.fillRect(0,0,c.width,c.height);
      const scale=Math.min(c.width/W,c.height/H),dw=scale*W,dh=scale*H,left=(c.width-dw)/2,top=(c.height-dh)/2;
      ctx.imageSmoothingEnabled=true;ctx.drawImage(off,left,top,dw,dh);ctx.restore();
      const rect={left,top,width:dw,height:dh};canvases.set(c,rect);return rect;
    }
    function sampleCanvas(c,i,u,v,emit=true){const b=canvases.get(c);return b?sample(i,(u*c.width-b.left)/b.width,(v*c.height-b.top)/b.height,emit):sample(i,u,v,emit);}
    function setTrace(mode){traceMode=mode==='full'?'full':'summary';event('trace.mode','Trace mode',traceMode==='full'?'Detailed frames are available to the trace subscriber.':'Live stage events and calculation totals.',{mode:traceMode});notify();}
    // One initial cold-start measurement. Interactive recalculations are instrumented.
    ensureShown();
    return {views:names.slice(),dimensions:{width:W,height:H},cameras:cams.map(c=>({...c})),parts:parts.slice(),light:light.slice(),get params(){return {...params};},grammar(){return grammarSource(params);},
      grammarParameters(){return {format:'fitlab-chair/v1',params:{...params},reference:'synthetic-chair-v1',unit:'metre',views:names.slice(),verticalFov:FOV};},start,pause,resume:start,step,stop,reset,setParams,setTrace,draw,sample,sampleCanvas,peekCanvas(c,i,u,v){return sampleCanvas(c,i,u,v,false);},snapshot,
      inspectView(i){ensureShown();return {...displayMetrics[clamp(i|0,0,5)]};}};
  }
  global.FitEngine={create,initial:{...initial},bounds,views:names.slice(),dimensions:{width:W,height:H}};
})(typeof window!=='undefined'?window:globalThis);
