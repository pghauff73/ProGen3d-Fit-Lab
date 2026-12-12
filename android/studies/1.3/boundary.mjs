// Compare exported chair poses with the same polygon traces on two versions.
// node android/studies/1.3/boundary.mjs path/to/old/evidence path/to/new/evidence
import fs from 'node:fs';
import path from 'node:path';
import '../../workspace/chair-model.js';

const C=globalThis.FitLabChair, w=168,h=224;
const [oldDir,newDir]=process.argv.slice(2);
const load=(dir,name)=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json'),'utf8'));
const traces=load(newDir,'trace-reference');
function boundary(mask){
  const points=[];
  for(let i=0;i<mask.length;i++)if(mask[i]&&(i%w===0||i%w===w-1||
    !mask[i-1]||!mask[i+1]||!mask[i-w]||!mask[i+w]))points.push([i%w,Math.floor(i/w)]);
  return points;
}
function distances(a,b){
  return a.map(([x,y])=>{
    let d=Infinity;
    for(const [i,j] of b)d=Math.min(d,(x-i)**2+(y-j)**2);
    return Math.sqrt(d);
  });
}
console.log('version,input,view,symmetric_mean_px,pooled_p95_px,iou');
for(const [dir,version,labels] of [[oldDir,'1.2',['room','isolated']],[newDir,'1.3',['seeded','refined','reviewed','isolated']]]){
  for(const label of labels){
    const d=load(dir,label);
    if(!d.params||d.cameras.length!==traces.length)throw Error('Expected all four fitting cameras.');
    const mesh=C.geometry(d.params,d.scale);
    for(const [i,id] of [1,3,6,8].entries()){
      const target=new Uint8Array(w*h);
      for(const polygon of [traces[i].body,...Object.values(traces[i].legs)]){
        C.mask(polygon.map(([x,y])=>({x:x/960,y:y/1280})),w,h).forEach((v,j)=>target[j]|=v);
      }
      const projection=C.raster(mesh,d.cameras[i],d.fov,w,h).ids;
      const a=boundary(target),b=boundary(projection);
      const ab=distances(a,b),ba=distances(b,a),both=[...ab,...ba].sort((x,y)=>x-y);
      const mean=t=>t.reduce((x,y)=>x+y,0)/t.length;
      console.log([version,label,id,(mean(ab)+mean(ba))/2,both[Math.ceil(.95*both.length)-1],C.score(projection,target).iou].join(','));
    }
  }
}
