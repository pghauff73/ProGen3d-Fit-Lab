import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {observeMaterial,fitMaterial,materialPatch,materialPrediction} from '../material.js';
import {chairProfiles} from '../chair-profiles.js';

const frame=rgb=>({width:200,height:200,x:25,y:25,rgb:Array.from({length:361},(_,k)=>rgb(k))});
const encode=x=>255*(1.055*x**(1/2.4)-.055);
test('Recover three independent linear noise laws from paired exposures',()=>{
  let seed=711;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)+.5)/4294967296;
  const gaussian=()=>Math.cos(2*Math.PI*random())*Math.sqrt(-2*Math.log(random()));
  const records=[];
  for(const s of [.07,.2,.45,.69])for(let j=0;j<10;j++){
    const exposure=()=>frame(()=>[1,2,3].map(k=>encode(s+Math.sqrt(k*.0001*s+.00002)*gaussian())));
    records.push(observeMaterial(exposure(),exposure()));
  }
  const model=fitMaterial(records);
  for(const [k,c] of model.channels.entries()){
    assert.ok(Math.abs(c.a/((k+1)*.0001)-1)<.07);
    assert.ok(Math.abs(c.b-.00002)<.000004);
    assert.equal(c.n,40*361);
  }
  const pred=materialPrediction(model,Array(3).fill(encode(.32)));
  assert.equal(pred.outside,false);
  assert.ok(pred.sigma[2]>pred.sigma[1]&&pred.sigma[1]>pred.sigma[0]);
  assert.equal(materialPrediction(model,[255,150,150]).outside,true);
});
test('Reject repeat-frame and footprint errors',()=>{
  const a=frame(()=>[100,120,140]);
  assert.throws(()=>materialPatch({points:[]},{},{}),/opaque/);
  assert.throws(()=>observeMaterial(a,a),/identical/);
  assert.throws(()=>observeMaterial(a,{...a,x:45}),/centre/);
  assert.throws(()=>observeMaterial(a,frame(()=>[120,120,140])),/mean/);
  assert.throws(()=>observeMaterial(a,frame(()=>[0,100,140])),/clipped/);
  assert.equal(fitMaterial([]),null);
  const r=observeMaterial({...a,estimate:a.rgb});
  assert.throws(()=>fitMaterial([r,{...r,kind:'repeat'}]),/separate/);
  assert.deepEqual(materialPrediction(fitMaterial([r]),[100,120,140]).sigma,[0,0,0]);
  assert.ok(fitMaterial([r]).channels.every(c=>c.constant&&c.a===0));
});
test('Site labels, disjoint 21 px footprints and held-out predictions reproduce',()=>{
  const rows=readFileSync(new URL('../../docs/pixel-field/material-study.csv',import.meta.url),'utf8')
    .trim().split('\n').slice(1).map(r=>r.split(','));
  const sites=[];
  for(const [key,m] of Object.entries(chairProfiles)){
    const part=rows.filter(r=>r[0]===key);
    assert.equal(part.filter(r=>r[1]==='check').length,6);
    assert.equal(part.filter(r=>r[1]==='fit').length,3*m.patches);
    for(const [,,x,y,ch,s,v,observed,pred] of part){
      if(ch==='R'){
        assert.ok(sites.every(([u,w])=>Math.abs(x-u)>=21||Math.abs(y-w)>=21));
        sites.push([+x,+y]);
      }
      const c=m.channels['RGB'.indexOf(ch)];
      assert.ok(Math.abs(observed**2-v)<1e-12);
      assert.ok(Math.abs(pred**2-(c.a*s+c.b))<1e-12);
    }
  }
  assert.equal(sites.length,32);
});
