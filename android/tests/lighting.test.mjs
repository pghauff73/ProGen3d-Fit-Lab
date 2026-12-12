import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {measureProbe,calibrateProbe,sphereDirection} from '../tools/viewer-vendor/probe.mjs';

const sky=v=>({data:new Float32Array(8*5*3).fill(v),width:8,height:5,visible:true,angle:0,power:1});
const close=(x,y,t=1e-10)=>assert.ok(Math.abs(x-y)<t,x+' vs '+y);
test('Integrate a constant panorama through a row straddling the horizon',()=>{
  const m=measureProbe(sky(2));
  close(m.illuminance,2*Math.PI);
  close(m.average,2);
  const relative=calibrateProbe(m);
  close(relative.ev,0);
  for(const g of relative.gains)close(g,.5);
  const reading=calibrateProbe(m,{lux:500,card:[140,120,110]});
  const [r,g,b]=reading.gains;
  assert.ok(b>g&&g>r);
  close((.2126*r+.7152*g+.0722*b)*m.illuminance,5);
  close(.18*reading.goal/Math.PI*2**reading.ev,.18);
});
test('Locate and rotate the peak, reject invalid references',()=>{
  const s=sky(0);
  assert.throws(()=>calibrateProbe(measureProbe(s)),/hemisphere/);
  s.data.fill(8,96,99);
  const p=measureProbe(s);
  close(p.elevation,72);close(p.azimuth,-112.5);
  close(calibrateProbe(p,{heading:120}).angle,-127.5);
  for(const options of [{lux:0},{card:[0,12,17]},{heading:270}])assert.throws(()=>calibrateProbe(p,options));
  s.data[0]=NaN;
  assert.throws(()=>measureProbe(s),/pixel/);
});
const ctx={self:{}};
runInNewContext(readFileSync(new URL('../workspace/reference-worker.js',import.meta.url),'utf8'),ctx);
const scene={meshes:[],sky:sky(1),unit:1,width:12,height:8,bounces:2,samples:64,
  camera:{ortho:true,corner:[-.5,1,-.5],dx:[1,0,0],dy:[0,0,1],forward:[0,-1,0]},
  lights:Object.fromEntries(['key','rim','panel','fill'].map(k=>[k,{power:0}]))};
function run(options){
  let result;
  ctx.reference({...scene,...options},p=>result=p);
  return result.frame;
}
test('Reference matches diffuse radiance and preserves deterministic sampling',()=>{
  const floor={y:0,material:{color:[.6,.4,.2],metal:0,coat:0,rough:.7,ior:1,prob:.2,coatRough:.5,sheen:0}};
  for(const bounces of [0,2]){
    const output=run({floor,bounces});
    const mean=k=>output.filter((_,i)=>i%4===k).reduce((s,v)=>s+v,0)/96;
    floor.material.color.forEach((target,k)=>close(mean(k),target,.035));
    close(mean(3),1);
    assert.deepEqual(output,run({floor,bounces}));
  }
  assert.ok(run({samples:1}).every(v=>v===1));
});

test('Mirror-ball reflection gives the light bearing and elevation for a level camera',()=>{
  close(sphereDirection(.5,0,-30).azimuth,30);
  close(sphereDirection(0,-.5).elevation,60);
  close(sphereDirection(0,0,17).azimuth,17);
  assert.throws(()=>sphereDirection(1,.1),/inside/);
  assert.throws(()=>sphereDirection(0,Math.SQRT1_2),/vertical/);
});
