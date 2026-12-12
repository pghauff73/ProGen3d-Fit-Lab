import {sampleNeighborhood} from '../distance.js';
import assert from 'node:assert/strict';
const data=new Uint8ClampedArray(61*61*4);
const color=[61,155,225,255];for(let j=0;j<61*61;j++)data.set(color,4*j);
let n=0,maxError=0,count=0;
for(const size of [3,5,7,9,13,17]){
 for(const arcs of [1,2,3])for(let bits=0;bits<(1<<arcs);bits++){
  const k=j=>((bits>>j)&1?-1:1)/(11.7+j*2.1);
  const model={tilt:0,crossAxis:'dy',curvature:k(0)};
  if(arcs>1)model.rightCurvature=k(arcs-1);
  if(arcs===3)Object.assign(model,{middleCurvature:k(1),join:size/6});
  const r=sampleNeighborhood({data,width:61,height:61},30.24,30.67,size,'signed_x_median',bits%2?60:-61,'pixel_area',model,true);
  assert.equal(r.samples.length,(size-1)**2);
  for(const [id,parts] of r.curvedContributions){
   const a=r.curvedAreas.get(id);assert(a>0);const sum=parts.reduce((q,s)=>q+s.area/a,0);
   assert(Math.abs(sum-1)<1e-10);count++;
  }
  for(const rgb of r.previewGrid)for(let j=0;j<3;j++)maxError=Math.max(maxError,Math.abs(rgb[j]-color[j]));
  assert(Math.max(...r.samples.map(s=>s.d))<1e-9);n++;
 }
}
assert(maxError<1e-9);
console.log(n,'constant RGB patches, all radius signs and all sizes.',count,'area sums checked. Maximum RGB error',maxError);
