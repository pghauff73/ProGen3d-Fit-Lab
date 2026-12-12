// The assembler prepends the chair geometry, shared curve solver and matcher.
const Chair=globalThis.FitLabChair;
let resolveOwner;
function query(triangles,probes){
  return new Promise((resolve,reject)=>{
    resolveOwner=data=>{
      if(data?.length!==probes.length*2){reject(Error('Native visibility unavailable. Finish any running native job.'));return}
      resolve(probes.map((_,i)=>[data[2*i],data[2*i+1]]));
    };
    postMessage({query:{version:1,triangles:triangles.flat(),probes:probes.flatMap(p=>[p.x,p.y])}});
  });
}
function annotate(views,paths){
  return views.map(v=>{
    const project=camera(v.cam),keys=v.keys||[...new Set(v.points.map(p=>p.key))];
    return {...v,projected:Object.fromEntries(keys.map(k=>[k,projectCurve(paths[k],project,50)]))};
  });
}
function study(data,locked,robust){
  const {paths,views,wire,grammar}=data;
  const fit=assess(paths,views,locked,robust);
  return {...fit,original:paths,views:annotate(views,paths),adjusted:annotate(views,fit.paths).map(v=>v.projected),
    grammar,after:exportCurves(grammar,fit.paths),wire,wireAfter:exportCurves(wire,fit.paths),kind:'study',units:'nominal front width'};
}
function maskFor(v,mesh,fov){
  if(!v.target)return null;
  const {ids}=Chair.raster(mesh,v.cam,fov,v.width,v.height,true);
  return Chair.score(ids,v.target,v.exclude);
}
async function projectFit(input){
  const {views,native,locked}=input;
  if(views.filter(v=>v.role==='fit').length<2)throw Error('Select at least two Fit photos from different angles.');
  let {params,fov,poses,scale}=input;
  const outlined=views.filter(v=>v.target);
  let initialization=poses?'Saved pose and geometry':'Project shape and camera settings';
  if(!poses&&outlined.filter(v=>v.role==='fit').length>=2){
    // Estimate the common model using only fit masks. Holdout camera settings stay fixed.
    const work=outlined.map(v=>({...v,camera:Chair.cameraFromOrbit(v.orbit),excluded:v.exclude}));
    const seed=Chair.fit({views:work,parameters:params,scale:1,fov,refine:input.refine});
    params=seed.params;fov=seed.fov;
    // The outline solution can change seat width. Scale the solved chair and
    // camera translations together to retain the user's physical measurement.
    if(input.scaleMM)scale=input.scaleMM/1000/params.width;
    poses=Object.fromEntries(Object.entries(seed.poses).map(([k,cam])=>[k,{
      eye:cam.eye.map(x=>x*scale),lookat:cam.lookat.map(x=>x*scale)}]));
    initialization='Fitted using chair outlines';
  }
  const model=Chair.geometry(params,scale),{paths,owners}=rimPaths(model);
  const measured=[];
  let useNative=native;
  async function checkDepth(triangles,probes){
    if(useNative){
      try{return await query(triangles,probes)}
      catch{
        useNative=false;
        initialization+=' · Native depth unavailable, resumed locally';
        postMessage({progress:initialization});
      }
    }
    return visibility(triangles,probes);
  }
  for(const [i,v] of views.entries()){
    postMessage({progress:'Measuring view '+(i+1)+' of '+views.length});
    v.cam={...(poses?.[v.id]||Chair.cameraFromOrbit(v.orbit,scale)),width:v.width,height:v.height,vfov_deg:fov};
    const m=await extract(v,model,paths,owners,checkDepth);
    m.mask=maskFor(v,model,fov);
    if(m.mask && m.mask.iou==null)m.mask=null;
    measured.push(m);
  }
  postMessage({progress:'Solving shared 3D controls'});
  const fit=assess(paths,measured,locked,input.robust);
  if(!fit.changed.length&&!input.robust)throw Error('Insufficient shared edges. Adjust the cameras, add another Fit view or trace the chair outline.');
  const grammar=Chair.grammar(params,scale);
  const after=writeChair(grammar,fit.paths,fit.changed,.001*scale);
  return {...fit,original:paths,views:annotate(measured,paths),adjusted:annotate(measured,fit.paths).map(v=>v.projected),
    kind:'project',grammar,after,initialization,params,fov,scale,native:useNative,units:input.scaleMM?'metres':'relative units'};
}
onmessage=async({data})=>{
  if('owners' in data){resolveOwner?.(data.owners);return}
  try{postMessage({result:data.study?study(data.study,data.locked,data.robust):await projectFit(data)})}
  catch(e){postMessage({error:e.message})}
};
