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
const result=fit3d(curves,train);
assert.deepEqual(result,fit3d(curves,[...train,test]));
assert.deepEqual(fit3d(curves,[train[0],test]).changed,[]);
assert.deepEqual(result.paths.seam[0],seed[0]);assert.deepEqual(result.paths.seam[3],seed[3]);
const before=errors(curves,[test],'check')[0],after=errors(result.paths,[test],'check')[0];
assert(after.rms<.1*before.rms);
console.log('Synthetic unseen camera, RMS in comparison pixels',before.rms,'to',after.rms);

assert.deepEqual(fit3d(curves,train,['seam']).changed,[]);
assert.deepEqual(fit3d(curves,[train[0],train[0]]).changed,[]);
assert.equal(errors(curves,train,'check')[0].mean,null);
