import assert from 'node:assert/strict';
import {fit3d,camera,projectCurve,errors} from '../bezier/fit3d.mjs';
const seed=[[-.5,0,0],[-.2,.35,0],[.2,.35,0],[.5,0,0]];
const truth=[seed[0],[-.2,.365,-.01],[.2,.337,.013],seed[3]];
function view(a,e,role){
 const az=a*Math.PI/180,el=e*Math.PI/180;
 const cam={azimuth_deg:a,elevation_deg:e,roll_clockwise_deg:-4,vfov_deg:48,
  eye:[3*Math.sin(az)*Math.cos(el),3*Math.sin(el),3*Math.cos(az)*Math.cos(el)]};
 const points=projectCurve(truth,camera(cam),80).map(([x,y])=>({x,y,role,w:30,key:'seam'}));
 return {cam,points};
}
const train=[view(-38,15,'fit'),view(48,0,'fit'),view(5,-20,'fit')],test=view(24,10,'check');
const curves={seam:seed};
import {consensus3d} from '../bezier/consensus.mjs';
import {readFileSync} from 'node:fs';
const solve=v=>consensus3d(curves,v);
const result=solve(train);
assert.deepEqual(result.changed,['seam']);
assert.deepEqual(result,solve([...train,test,{...view(-60,2,'fit'),role:'holdout'}]));
assert.deepEqual(solve([train[0],train[0],train[1]]).changed,[]);
assert.deepEqual(consensus3d(curves,train,['seam']).changed,[]);
assert.deepEqual(result.paths.seam[0],seed[0]);
assert.deepEqual(result.paths.seam[3],seed[3]);
const before=errors(curves,[test],'check')[0],after=errors(result.paths,[test],'check')[0];
assert(after.rms<before.rms*.1);
console.log('Synthetic extra view RMS',before.rms,after.rms);
// The outer loop is separate from the camera folds used for choosing a step.
const {paths,views}=JSON.parse(readFileSync(new URL('../examples/automatic-chair/study.json',import.meta.url)));
const means=[0,0,0];
console.log('omitted_camera,seed_px,unrestricted_px,consensus_px');
for(const [i,v] of views.entries()){
  const train=views.filter(w=>w!==v);
  const check=[{...v,points:v.points.map(p=>({...p,role:'check'}))}];
  const row=[paths,fit3d(paths,train).paths,consensus3d(paths,train).paths]
     .map(model=>errors(model,check,'check')[0].mean);
  row.forEach((x,j)=>means[j]+=x/views.length);
  console.log([i+1,...row].join(','));
}
console.log(['mean',...means].join(','));
assert(means[2]<means[1]);
assert(means[2]<means[0]+.05);
