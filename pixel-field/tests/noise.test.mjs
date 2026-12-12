import test from 'node:test';
import assert from 'node:assert/strict';
import {studyNoise,seamNoise,noiseCSV} from '../noise.js';
import {sampleNeighborhood} from '../distance.js';
function image(fn,n=81){
  const data=new Uint8ClampedArray(n*n*4);
  for(let j=0;j<n*n;j++)data.set([...fn(j%n,Math.floor(j/n)),255],4*j);
  return {width:n,height:n,data};
}
test('constant field, isolated impulse and withheld target independence',()=>{
  const a=image(()=>[50,100,150]),r=studyNoise(a,40,40);
  assert(r.available&&r.summary.rms<1e-9);
  assert.equal(r.hitRate,1);assert.equal(r.center.tail,1);
  assert.equal(r.center.thresholdRisk,0);assert.equal(r.summary.n,361);
  assert.equal(r.summary.lagX,null);
  a.data[4*(40+81*40)]=254;
  const v=studyNoise(a,40,40);
  for(const k of ['prediction','activity','mae','thresholdRisk','low','high'])assert.equal(r.center[k],v.center[k]);
  assert.equal(v.center.tail,1/(v.center.n+1));assert(!v.center.inside);
  assert.equal(noiseCSV(v,{x:50,y:60}).split('\n').length,79*79+1);
});
test('calibrated simulation, channel selection, uncertainty and missing data',()=>{
  let seed=192;
  const u=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)+.5)/4294967296;
  const a=image(()=>[120+6*Math.sqrt(-2*Math.log(u()))*Math.cos(2*Math.PI*u()),85,80]);
  const r=studyNoise(a,40,40,'r',6),b=studyNoise(a,40,40,'b',6);
  assert(r.summary.sd>4 && r.summary.sd<9);
  assert(r.hitRate>.8&&r.hitRate<.98);
  assert(r.center.thresholdRisk>=studyNoise(a,40,40,'r',12).center.thresholdRisk);
  assert(b.summary.sd<1e-9);
  for(const p of r.points)assert(p.tail>0&&p.tail<=1&&p.low<=p.high);
  const small=image(()=>[14,20,50],8);
  assert(!studyNoise(small,0,0).available);
  a.data[4*(40+81*40)+3]=0;
  assert.equal(studyNoise(a,40,40).center,null);
});
test('uncorrected Y prediction guards 3x3 and recovers a repeated seam',()=>{
  const a=image((x,y)=>[y*2,y*2,60]);
  for(const n of [3,5,7,9,13,17]){
    const q=sampleNeighborhood(a,40,40,n,'signed_x_median',0,'pixel_area');
    const r=seamNoise(q);
    if(n===3)assert.equal(r.summary.rms,null);
    else assert(r.summary.n>0 && r.summary.rms<1e-8);
  }
});

test('band counts, blocked validation and probability estimates on a noisy step',()=>{
  const a=image((x,y)=>[30+4*(x%4),80+(y>40?85:0),55+y]);
  const r=studyNoise(a,40,40,'g',.2,.95);
  assert.equal(r.bands.reduce((n,b)=>n+b.test,0),r.summary.n);
  const pooled=(k)=>r.bands.reduce((n,b)=>n+(b[k]??0)*b.test,0)/r.summary.n;
  assert(Math.abs(pooled('risk')-r.predictedRisk)<1e-10);
  assert(Math.abs(pooled('observed')-r.observedRisk)<1e-10);
  assert(Math.abs(pooled('coverage')-r.hitRate)<1e-10);
  const support=new Map();
  for(const {x,y,role} of r.points){
    if(role==='gap')continue;
    for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++){
      const key=i+','+j;
      if(support.has(key))assert.equal(support.get(key),role);
      support.set(key,role);
    }
  }
  assert.equal(studyNoise(image(()=>[62,99,35]),40,40,'g',0).observedRisk,0);
});
