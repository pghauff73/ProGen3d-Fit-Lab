(() => {
  'use strict';
  const projects=FitLabProjectAI,chair=FitLabChair;
  const numeric=(min,max)=>({type:'number',minimum:min,maximum:max});
  const fields=ranges=>Object.fromEntries(Object.entries(ranges).map(([k,[lo,hi]])=>[k,numeric(lo,hi)]));
  const camera={yaw:[-180,180],pitch:[-15,80],distance:[.65,6],target:[.1,1.3]};
  const index={type:'integer',minimum:1,maximum:8};
  const tool=(name,description,properties={},required=[])=>({type:'function',name,description,strict:false,
    parameters:{type:'object',properties,required,additionalProperties:false}});
  const tools=[
    tool('inspect_view','Read a numbered view, outlines, camera, saved Pixel Field grid and up to 50 ridge points. Offset starts at zero.',
      {view:index,offset:{type:'integer',minimum:0,maximum:4096}},['view']),
    tool('read_design','Read the current generated chair grammar or its separate draft, curve paths, animation or audit.',
      {section:{type:'string',enum:['grammar','curves','motion','audit']}},['section']),
    tool('set_geometry','Change chair fit inputs in relative units. Back tilt and field of view are degrees. Invalidates current candidate.',
      {...fields(chair.ranges),fov:numeric(20,75)}),
    tool('set_camera','Change the orbit of one numbered view. Angles in degrees. Fit and holdout roles stay fixed.',
      {view:index,...fields(camera)},['view']),
    tool('auto_fit','Compare five strategies using only Fit views. Returns a new candidate for the user to review.'),
    tool('audit','Run native screen-array on already accepted geometry. Returns warnings.'),
    tool('save_grammar','Validate and save a separate six-part chair P3D draft. Read grammar first. Never modify fit evidence.',
      {source:{type:'string'}},['source']),
    tool('turntable','Create a full turntable timeline. Lift is in units of chair height at the middle two keys.',
      {seconds:numeric(1,120),lift:numeric(0,1),reverse:{type:'boolean'},easing:{type:'string',enum:['linear','smooth','hold']}},['seconds'])
  ];
  const general=p=>!!p?.category&&p.category!=='chair';
  const objectTools=[
    tools[0],
    tool('read_design','Read a fitted object slice grammar, motion or projection audit.',{section:{type:'string',enum:['grammar','motion','audit']}},['section']),
    tool('set_view','Assign a view yaw, keeping the first photo at zero degrees.',{view:index,angle:{type:'number',enum:FitLabObject.angles}},['view','angle']),
    tool('auto_fit','Rebuild the silhouette model using the selected category. Saves a new fit.'),
    tool('save_grammar','Save an object slice grammar draft. Read it first. Only change the paired profile coordinates or section heights.',{source:{type:'string'}},['source']),
    tools[7]
  ];
  const toolsFor=p=>general(p)?objectTools:tools;
  function objectSummary(p){
    const r=p.solid?.revision===p.inputRevision?p.solid:null;
    return {project:p.name,category:FitLabObject.types[p.category],depthRatio:p.objectDepth,issue:p.fitIssue,
      views:p.views.map((v,i)=>({view:i+1,name:v.name,origin:v.origin,role:v.role,angle:v.angle??FitLabObject.angles[i],
        overlap:r?.scores.find(s=>s.id===v.id)?.iou,grid:v.pixelField?.grid,traceCount:v.pixelField?.trace?.length})),
      fit:r&&{evidence:r.evidence,next:r.next,mean:r.mean,method:r.method,warnings:r.warnings,attempts:r.attempts,units:'normalized to height 1'},
      hasDraft:!!r&&p.objectDraft?.id===r.id};
  }
  function summary(p){
    if(!p)return null;
    if(general(p))return objectSummary(p);
    const r=projects.result(),curves=window.FitLabSavedCurves?.(p);
    return {project:p.name,inputRevision:p.inputRevision,parameters:p.params,fov:p.fov,measuredWidthMM:p.scaleMM,
      views:p.views.map((v,i)=>({view:i+1,selected:projects.selected()===v.id,name:v.name,role:v.role,
        source:v.origin||'import',width:v.sourceWidth,height:v.sourceHeight,orbit:v.orbit,
        outline:v.outline.length,grid:v.pixelField?.grid,traceCount:v.pixelField?.trace?.length,
        overlap:r?.scores.find(s=>s.id===v.id)?.iou,estimatedMask:!!r?.views.find(w=>w.id===v.id)?.autoMask})),
      fit:r?{evidence:r.evidence,suggestedYaw:r.suggestion?.angle,kind:r===p.candidate?'candidate':'accepted',stale:r.inputRevision!==p.inputRevision,params:r.params,
        fov:r.fov,loss:r.loss,attempts:r.attempts,bestIndex:r.bestIndex,warnings:r.nativeReport?.warnings,
        auditError:r.auditError}:null,fitIssue:p.fitIssue,curveCount:curves?.changed?.length,hasDraft:!!p.grammarDraft,
      motionKeys:p.motion?.frames?.length,nativeAudit:!!window.FitLabNative?.auditProject};
  }
  function validate(name,args,tools){
    const spec=tools.find(t=>t.name===name)?.parameters;
    if(!spec||!args||typeof args!=='object'||Array.isArray(args))throw Error('Unsupported project command.');
    for(const key of spec.required)if(!Object.hasOwn(args,key))throw Error('Missing '+key);
    for(const [key,value] of Object.entries(args)){
      if(!Object.hasOwn(spec.properties,key))throw Error('Unknown parameter.');
      const rule=spec.properties[key];
      if((rule.type==='integer'?!Number.isInteger(value):typeof value!==rule.type)||
        (typeof value==='number'&&(!Number.isFinite(value)||value<rule.minimum||value>rule.maximum))||
        (rule.enum&&!rule.enum.includes(value)))throw Error('Invalid '+key);
    }
  }
  async function execute(p,name,args,signal){
    if(!p||projects.current()!==p||signal.aborted)throw Error('The project is no longer active.');
    validate(name,args,toolsFor(p));
    const r=projects.result(),v=p.views[args.view-1];
    if(args.view&&!v)throw Error('View is unavailable.');
    if(general(p)&&name!=='turntable'){
      const solid=p.solid?.revision===p.inputRevision?p.solid:null;
      if(name==='inspect_view')return {...objectSummary(p).views[args.view-1],trace:v.pixelField?.trace?.slice(args.offset||0,(args.offset||0)+50)};
      if(name==='auto_fit'){
        if(!await ObjectFlow.run(signal))throw Error(p.fitIssue||'Unable to start fitting.');
        return objectSummary(p);
      }
      if(name==='set_view'){
        if(args.view===1&&args.angle!==0)throw Error('The first view sets the zero angle.');
        await projects.update(p,{views:p.views.map(row=>row===v?{...v,angle:args.angle}:row)},true);
        return objectSummary(p);
      }
      if(name==='read_design'&&args.section==='motion')return p.motion||null;
      if(!solid)throw Error('Fit the object first.');
      if(name==='read_design'){
        if(args.section==='audit')return objectSummary(p);
        return p.objectDraft?.id===solid.id?p.objectDraft.source:FitLabObject.grammar(solid.pieces);
      }
      if(name==='save_grammar'){
        FitLabObject.parse(args.source);
        await projects.update(p,{objectDraft:{id:solid.id,source:args.source}});
        return {savedDraft:true};
      }
    }
    if(name==='inspect_view'){
      const start=args.offset||0;
      return {name:v.name,role:v.role,orbit:v.orbit,pose:r?.poses[v.id],outline:v.outline,occlusions:v.occlusion,
        landmarks:v.landmarks,patch:p.patch.views[v.id],grid:v.pixelField?.grid,trace:v.pixelField?.trace.slice(start,start+50),
        support:v.flowEvidence?.records?.length};
    }
    if(name==='read_design'){
      const curves=window.FitLabSavedCurves?.(p);
      if(args.section==='curves')return curves?.paths||null;
      if(args.section==='motion')return p.motion||null;
      if(args.section==='audit')return r?.nativeReport||null;
      if(p.grammarDraft?.base===(r?.id??null))return p.grammarDraft.text;
      const light=chair.auditLight(r);
      if(curves&&r===p.accepted)return chair.applyLight(curves.after,light);
      return chair.grammar(r?.params||p.params,r?.scale??(p.scaleMM?p.scaleMM/1000/p.params.width:1),light);
    }
    if(name==='set_geometry'){
      const {fov=p.fov,...values}=args;
      if(!Object.keys(args).length)throw Error('Provide dimensions or FOV.');
      await projects.update(p,{params:chair.parameters({...p.params,...values}),fov},true);
    }else if(name==='set_camera'){
      const {view,...orbit}=args;
      if(!Object.keys(orbit).length)throw Error('Provide an orbit adjustment.');
      const views=p.views.map(row=>row===v?{...row,orbit:{...row.orbit,...orbit}}:row);
      await projects.update(p,{views},true);
    }else if(name==='auto_fit')await projects.fit(p,signal);
    else if(name==='audit')return projects.audit(p,signal);
    else if(name==='save_grammar'){
      const {mesh}=FitLabGrammar.parse(args.source);
      await projects.update(p,{grammarDraft:{base:r?.id??null,text:args.source}});
      return {savedDraft:true,vertices:mesh.vertices.length};
    }else if(name==='turntable'){
      const motion={version:'fitlab-motion/1',easing:args.easing||'linear',loop:true,
        frames:[0,120,-120,0].map((turn,i)=>({time:Number((args.seconds*i/3).toFixed(2)),
          turn:args.reverse?-turn:turn,lift:i===1||i===2?args.lift||0:0,pan:[0,0,0],yaw:-34,pitch:16,roll:0,
          fov:37,distance:2.25,zoom:1,shiftX:0,shiftY:0,focus:2.25,aperture:0,keyAz:-43,keyEl:49,key:2.55,ev:-.35}))};
      await projects.update(p,{motion});
      return {saved:true,seconds:args.seconds,keys:motion.frames.length};
    }
    return summary(p);
  }
  window.FitLabAITools={summary,execute,tools,toolsFor};
})();
