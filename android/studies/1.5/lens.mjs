// Fixed-seed calibration trial. Coordinates are measured in a 224 px image.
import '../../workspace/reference-camera.js';
const R=FitReference,rad=x=>x*Math.PI/180;
let state=1394;
const rand=()=>((state=Math.imul(1664525,state)+1013904223>>>0)+.5)/4294967296;
const noise=()=>Math.sqrt(-2*Math.log(rand()))*Math.cos(2*Math.PI*rand());
function view(a,p,lens,err){
  const w=224,h=224,c=Math.cos(a),s=Math.sin(a),cp=Math.cos(p),sp=Math.sin(p);
  const pose={w,h,u:[c,sp*s,-cp*s],z:[s,-sp*c,cp*c],up:[0,-cp,-sp],
    f:.5/Math.tan(rad(lens/2)),centre:[0,.32,4.2]};
  const corners=[[-1,1],[1,1],[1,-1],[-1,-1]].map(([x,d])=>{
    const q=R.projector(pose)([.75*x,0,.75*d]);return [(q.x+err*noise())/w,(q.y+err*noise())/h];
  });
  return {w,h,pose,role:'fit',corners};
}
console.log('jitter_px,bad_view_px,count,estimator,mae_deg,p95_deg,failed');
for(const [err,bad] of [[.2,.2],[.5,.5],[.2,2],[.5,3]]){
  const stats=[[],[]];
  for(let k=0;k<200;k++){
    const lens=42+26*rand();
    const views=Array.from({length:6},(_,i)=>view(rad(i*29),rad(22+25*rand()),lens,i===0?bad:err));
    for(const j of [0,1]){
      try{stats[j].push(Math.abs(R.calibrate(views,1.5,null,!!j).fov-lens))}catch{}
    }
  }
  for(const [j,errors] of stats.entries()){
    errors.sort((a,b)=>a-b);
    console.log([err,bad,200,j?'robust':'original',errors.reduce((a,b)=>a+b,0)/errors.length,errors[Math.ceil(.95*errors.length)-1],200-errors.length].join(','));
  }
}
