// Run from the checkout root, with the extracted evidence path as argv[2].
const fs=require('node:fs'),path=require('node:path');
for(const file of ['chair-model','polish'])require('../../workspace/'+file+'.js');
const C=FitLabChair,avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const load=n=>JSON.parse(fs.readFileSync(path.join(process.argv[2],n+'.json')));
const w=168,h=224;
const mk=pts=>C.mask(pts.map(([x,y])=>({x:x/960,y:y/1280})),w,h);
const truth=refs=>refs.map(r=>{
 const body=mk(r.body),leg=body.map(()=>0);
 for(const p of Object.values(r.legs))mk(p).forEach((x,i)=>leg[i]|=x&&!body[i]);
 return {body,leg,all:body.map((x,i)=>x|leg[i])};
});
function orbit({eye,lookat}){
 const [x,y,z]=eye.map((a,i)=>a-lookat[i]),yaw=Math.atan2(x,z),distance=Math.hypot(x,y,z);
 return {yaw:yaw*180/Math.PI,distance,pitch:Math.asin(y/distance)*180/Math.PI,target:lookat[1],shift:Math.cos(yaw)*lookat[0]-Math.sin(yaw)*lookat[2]};
}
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
console.log('selection,variant,view,mask_iou,projection_iou,body_iou,leg_iou,fov,edge_mean,edge_p95');
for(const group of process.argv.slice(3)){
 const s=load(group),extra=/extra|control/.test(group),ref=truth(load(extra?'extra-traces':'trace-reference'));
 const views=s.masks.map((m,id)=>({id,role:'fit',detail:{target:Uint8Array.from(m.mask),w,h}}));
 const seed={params:s.params,fov:s.fov,poses:s.cameras,orbits:s.cameras.map(orbit)};
 for(const [name,options] of Object.entries(s.precision?{production:null}:{initial:null,shape:{camera:false},pose:{shape:false},joint:{parts:false},balanced:{},recovery:{}})){
  const a=name==='recovery'?FitRecover(seed,views):options?FitPolish(seed,views,options):seed;
  const mesh=C.geometry(a.params);
  const stats=views.map((v,i)=>{
   const {leg,body,all}=ref[i],r=C.raster(mesh,a.poses[i],a.fov,w,h,true).ids;
   const score=(a,b)=>C.score(a,b).iou;
   const x=boundary(all),y=boundary(r),ab=distances(x,y),b=distances(y,x),d=[...ab,...b].sort((i,j)=>i-j);
   return [score(v.detail.target,all),score(r,all),score(r.map(x=>x&&x<=2?1:0),body),score(r.map(x=>x>2?1:0),leg),a.fov,(avg(ab)+avg(b))/2,d[Math.ceil(.95*d.length)-1]];
  });
  stats.push(stats[0].map((_,j)=>avg(stats.map(s=>s[j]))));
  for(let i=0;i<stats.length;i++)console.log([group,name,(extra?[2,4,5,7,'mean']:[1,3,6,8,'mean'])[i],...stats[i].map(x=>x.toFixed(5))].join(','));
 }
}
