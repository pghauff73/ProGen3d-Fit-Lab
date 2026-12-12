import assert from 'node:assert/strict';
import test from 'node:test';
import {writeChair,rimPaths} from '../../screen-array/bezier/match.mjs';
globalThis.window=globalThis;
await import('../workspace/chair-model.js');
await import('../workspace/grammar-editor.js');
await import('../workspace/motion.js');

const chair=FitLabChair;
test('Chair grammar round trips with physical scaling and grouped Bézier trim',()=>{
  const params=chair.parameters({width:.52,rake:.012}),scale=1.14;
  const mesh=chair.geometry(params,scale),text=chair.grammar(params,scale);
  const {paths}=rimPaths(mesh),keys=Object.keys(paths);
  const nativeGrammar='Start -> Light(FitKey type(Directional) direction(.4 -.7 -1)  shadow(off) lux(1000))';
  const light=chair.auditLight({nativeGrammar});
  const parsed=FitLabGrammar.parse(chair.applyLight(writeChair(text,paths,keys),light));
  assert.equal(parsed.light.key,1000/320);
  assert.throws(()=>FitLabGrammar.parse(text.replace('shadow(off)','lux(20)')),/exactly one/);
  assert.equal(Object.keys(parsed.paths).length,keys.length);
  assert.equal(parsed.mesh.vertices.length,mesh.vertices.length);
  parsed.mesh.vertices.forEach((v,i)=>v.forEach((x,j)=>assert.ok(Math.abs(x-mesh.vertices[i][j])<3e-7)));
  for(const bad of [text+'Start -> Chair',text.replace('A(-90','A(NaN'),text.replace('Polygon','Polygon 0 0'),text.slice(0,-30)]){
    assert.throws(()=>FitLabGrammar.parse(bad),/Line /);
  }
});

test('Unseen masks never change training selection or pose',()=>{
  const params=chair.parameters(),mesh=chair.geometry(params),width=48,height=52;
  const views=[0,80,160].map((yaw,id)=>{
    const orbit={yaw,pitch:12,target:.45,distance:1.7},camera=chair.cameraFromOrbit(orbit);
    const target=Uint8Array.from(chair.raster(mesh,camera,40,width,height).ids,v=>Number(v!==0));
    return {role:id===2?'holdout':'fit',camera,orbit,id,width,height,target};
  });
  const options={parameters:params,fov:40,views,scale:1};
  const first=chair.search(options);
  views[2].target=views[2].target.map(v=>1-v);
  const second=chair.search(options);
  assert.equal(first.loss,0);
  assert.equal(first.loss,second.loss);
  assert.deepEqual(first.attempts,second.attempts);
  assert.deepEqual(first.poses[2],views[2].camera);
  assert.notEqual(first.scores[2].iou,second.scores[2].iou);
  assert.throws(()=>chair.search({...options,views:views.slice(0,1)}),/at least two/);
});

test('Camera and chair interpolate around the angle wrap and hold endpoints',()=>{
  const frames=[{time:0,pan:[1,2,3],yaw:170,turn:-170,lift:0},{time:2,pan:[3,2,1],yaw:-170,turn:170,lift:1}];
  const at=(time,easing)=>FitLabMotion.sample({frames,easing},time);
  assert.equal(Math.abs(at(1).yaw),180);
  assert.equal(Math.abs(at(1).turn),180);
  assert.deepEqual(at(1).pan,[2,2,2]);
  assert.equal(at(1,'hold').lift,0);
  assert.equal(at(2,'hold').lift,1);
  assert.equal(at(.5,'smooth').lift,.15625);
});
