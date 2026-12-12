// Stress test common label shifts. Never interpreted as a confidence interval.
const fs=require('node:fs'),path=require('node:path');
require('../../workspace/chair-model.js');
const C=FitLabChair,w=168,h=224;
const load=n=>JSON.parse(fs.readFileSync(path.join(process.argv[2],n+'.json')));
const render=m=>m.cameras.map(c=>C.raster(C.geometry(m.params),c,m.fov,w,h,true).ids);
console.log('set,view,part,smallest_delta,largest_delta,original_delta');
for(const [old,newer,ref,ids] of [['room','refined','trace-reference',[1,3,6,8]],['control','extra','extra-traces',[2,4,5,7]]]){
 const before=render(load(old)),after=render(load(newer));
 for(const [i,t] of load(ref).entries()){
   const deltas=[[],[],[]];
   for(const dx of [-1,0,1])for(const dy of [-1,0,1]){
     const polygon=p=>C.mask(p.map(([x,y])=>({x:x/960+dx/w,y:y/1280+dy/h})),w,h);
     const body=polygon(t.body),leg=body.map(()=>0);
     for(const p of Object.values(t.legs))polygon(p).forEach((x,j)=>leg[j]|=x&&!body[j]);
     const all=body.map((x,j)=>x|leg[j]);
     function score(r){
       return [C.score(r,all).iou,C.score(r.map(x=>+(x===1||x===2)),body).iou,C.score(r.map(x=>+(x>2)),leg).iou];
     }
     const a=score(before[i]),b=score(after[i]);
     for(let j=0;j<3;j++)deltas[j].push(b[j]-a[j]);
     if(process.argv[3]&&dx===0&&dy===0)
       for(const [label,r] of [['before',before[i]],['after',after[i]]]){
         const image=Buffer.alloc(w*h*3);
         all.forEach((v,k)=>image.set(r[k]?(v?(r[k]>2?[0,89,104]:[21,144,137]):[213,83,40]):v?[88,84,199]:[241,244,248],k*3));
         fs.writeFileSync(path.join(process.argv[3],label+ids[i]+'.ppm'),Buffer.concat([Buffer.from('P6\n'+w+' '+h+'\n255\n'),image]));
       }
   }
   deltas.forEach((v,j)=>console.log([old,ids[i],['all','body','legs'][j],Math.min(...v),Math.max(...v),v[4]].join(',')));
 }
}
