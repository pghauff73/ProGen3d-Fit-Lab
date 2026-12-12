import {consensus3d} from './consensus.mjs';
import {camera, sample, fit3d, errors} from './fit3d.mjs';

// Each named segment follows a physical edge in FitLabChair.geometry.
// Derive it from the same loft rings used to write the editable model.
export function rimPaths(mesh){
  const paths={},owners={};
  function add(key,part,a,b){
    const A=mesh.vertices[a],B=mesh.vertices[b];
    paths[key]=[0,1/3,2/3,1].map(t=>A.map((v,i)=>v+(B[i]-v)*t));
    owners[key]=part+1;
  }
  for(const [part,name] of ['Seat','Back'].entries()){
    // Endpoints on the outer shoulder, clear of the corner fillets.
    for(const [label,a,b] of [['Top',3,4],['Left',7,8],['Bottom',11,12],['Right',15,0]]){
      const offset=part*64+32;
      add(name+label,part,offset+a,offset+b);
    }
  }
  for(let leg=0;leg<4;leg++)for(let corner=0;corner<4;corner++){
    const start=128+leg*8+corner;
    add('Leg'+(leg+1)+'Edge'+corner,leg+2,start,start+4);
  }
  return {paths,owners};
}
function at(view,x,y){
  const {width:w,height:h,rgba}=view;
  x-=.5;y-=.5;
  if(x<0||y<0||x>=w-1||y>=h-1)return null;
  const i=Math.floor(y)*w+Math.floor(x),s=x%1,t=y%1;
  if(view.exclude && [i,i+1,i+w,i+w+1].some(j=>view.exclude[j]))return null;
  return [0,1,2].map(k=>(1-t)*((1-s)*rgba[4*i+k]+s*rgba[4*(i+1)+k])+
    t*((1-s)*rgba[4*(i+w)+k]+s*rgba[4*(i+w+1)+k]));
}
// Average along the tangent, compare across the projected edge. Restrict the
// normal search so a nearby seam cannot freely pull a curve off its part.
function match(view,p,last){
  let best=null;
  const {x,y,nx,ny}=p;
  const step=(d,s)=>at(view,x+d*nx-s*ny,y+d*ny+s*nx);
  for(let d=-6;d<=6;d+=.5){
    const delta=[0,0,0];
    let valid=true;
    for(const s of [-1,0,1]){
      const a=step(d-1,s),b=step(d+1,s);
      if(!a||!b){valid=false;break}
      for(let k=0;k<3;k++)delta[k]+=(b[k]-a[k])/3;
    }
    if(!valid)continue;
    const w=Math.hypot(...delta);
    if(w<6)continue;
    // Consecutive opposite edges of a line have opposite RGB polarity.
    const reversed=last && delta.reduce((q,v,j)=>q+v*last.delta[j],0)<0;
    const cost=1+.032*d*d+(last?.d != null ? .09*(d-last.d)**2:0)+(reversed?1:0);
    if(!best||w/cost>best.score)best={x:x+nx*d,y:y+ny*d,delta,w,d,score:w/cost};
  }
  return best;
}
function sampleModel(paths,owners,project){
  const probes=[];
  for(const [key,path] of Object.entries(paths)){
    for(let i=1;i<40;i++){
      const t=i/40,{uv:[x,y],depth}=project(sample(path,t),true);
      const [a,b]=project(sample(path,t+.001)),length=Math.hypot(a-x,b-y);
      if(length<1e-5)continue;
      probes.push({key,x,y,depth,owner:owners[key],nx:(y-b)/length,ny:(a-x)/length,index:i});
    }
  }
  return probes;
}
// Same perspective depth interpolation as the CPU z-buffer. One query per
// curve sample rather than transferring the entire per-pixel raster via JNI.
export function visibility(triangles,probes){
  return probes.map(({x,y})=>{
    let z=Infinity,owner=0;
    for(const [part,ax,ay,az,bx,by,bz,cx,cy,cz] of triangles){
      const area=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
      if(Math.abs(area)<1e-10)continue;
      const u=((by-cy)*(x-cx)+(cx-bx)*(y-cy))/area;
      const v=((cy-ay)*(x-cx)+(ax-cx)*(y-cy))/area;
      const w=1-u-v;
      if(Math.min(u,v,w)<-1e-7)continue;
      const d=1/(u/az+v/bz+w/cz);
      if(d<z){z=d;owner=part}
    }
    return [owner,owner?z:0];
  });
}
export async function extract(view,mesh,paths,owners,query=visibility){
  const project=camera(view.cam);
  const projected=mesh.vertices.map(v=>{const p=project(v,true);return [...p.uv,p.depth]});
  const triangles=mesh.triangles.map(t=>[1+t.part,...t.v.flatMap(i=>projected[i])]);
  const probes=sampleModel(paths,owners,project);
  const hits=await query(triangles,probes);
  const points=[],seen=new Set();
  let last=null,hidden=0;
  for(const [j,p] of probes.entries()){
    const [owner,depth]=hits[j];
    if(owner && (owner!==p.owner || depth < p.depth-.006*p.depth)){hidden++;last=null;continue}
    const check=view.role!=='fit'||p.index%5===0;
    if(last?.key!==p.key)last=null;
    // Reserved observations never supply the continuity prior for a later match.
    const candidate=match(view,p,last);
    if(!candidate)continue;
    const {x,y,w}=candidate;
    const id=[p.key,Math.floor(x),Math.floor(y)].join('/');
    if(seen.has(id))continue;
    if(!check){last={...candidate,key:p.key};seen.add(id)}
    points.push({key:p.key,x,y,w,role:check?'check':'fit',index:p.index});
  }
  // Saved measurements must be near an unambiguous, visible projected edge
  // with a matching tangent. A trace cannot create a match in an occlusion.
  let linked=0;
  for(const r of view.trace||[]){
    const near=points.map(q=>[q,Math.hypot(q.x-r.x,q.y-r.y)]).sort((a,b)=>a[1]-b[1]);
    if(!near.length||near[0][1]>3)continue;
    const q=near[0][0];
    if(near.some(([other,d])=>other.key!==q.key&&d<near[0][1]+1))continue;
    const probe=probes.find(p=>p.key===q.key&&p.index===q.index);
    if(Math.abs(probe.nx*r.tx+probe.ny*r.ty)>.5||q.linked)continue;
    Object.assign(q,{linked:true,x:r.x,y:r.y,w:32});linked++;
  }
  return {cam:view.cam,label:view.label,points,hidden,linked,role:view.role};
}
export function writeChair(model,paths,changed,radius=.001){
  const fmt=x=>Number(x.toFixed(8));
  const names=changed.filter(k=>Object.hasOwn(paths,k)&&/^[A-Za-z0-9]+$/.test(k));
  if(!names.length)return model;
  const sweep=names.map(key=>{
    const values=paths[key].flat();
    if(values.length!==12||!values.every(Number.isFinite))throw Error('Invalid control point.');
    const p=paths[key],v=p[3].map((x,i)=>Math.abs(x-p[0][i]));
    const up=v[0]<v[1]?'1 0 0':'0 1 0';
    return 'Edge'+key+'(bezier) -> [ !I(SweepDisk(curve(bezier '+values.map(fmt).join(' ')+') radius('+fmt(radius)+') longitudinalSegments(32) radialSegments(8) up('+up+') cap(all)) material(oatmealbeigeroughcloth) 1 1) ]';
  });
  // The native surface exporter assigns owner IDs from these exact object names.
  // Group each trim with its parent so it participates in that part's silhouette.
  const ids={Seat:'SeatSupport',Back:'Backrest',Leg1:'LegFL',Leg2:'LegFR',Leg3:'LegRL',Leg4:'LegRR'};
  const partRules=[];
  const labelled=model.includes('class(ChairAssembly)');
  for(const [part,id] of Object.entries(ids)){
    const calls=names.filter(k=>k.startsWith(part)).map(k=>'[ Edge'+k+'(1) ]').join(' ');
    if(labelled){
      const end='[ [ '+part+' ] ] ]';
      if(!model.includes(end))throw Error('Missing or previously edited chair owner '+id);
      model=model.replace(end,'[ [ '+part+' ] '+calls+' ] ]');
      continue;
    }
    model=model.replace('[ '+part+' ]','[ '+id+' ]');
    partRules.push(id+' -> [ Object(id('+id+') name('+id+') class(ChairPart) taxonomy(Furniture Chair)) [ [ '+part+' ] '+calls+' ] ]');
  }
  model=model.replace(/^  (\[ SeatSupport \].*)$/m,
    '  [ Object(id(Chair) name(Chair) class(ChairAssembly) taxonomy(Furniture Chair)) [ $1 ] ]');
  return model+'\n'+partRules.concat(sweep).join('\n')+'\n';
}
export function assess(paths,views,locked=[],robust=false){
  const result=(robust?consensus3d:fit3d)(paths,views,locked);
  const scores=Object.fromEntries(['check','fit'].map(role=>[role,{
    before:errors(paths,views,role),after:errors(result.paths,views,role)}]));
  return {...result,scores};
}
