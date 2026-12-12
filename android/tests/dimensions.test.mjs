import test from 'node:test';
import assert from 'node:assert/strict';
import '../workspace/chair-model.js';
import '../workspace/object-fit.js';
import '../workspace/dimensions.js';

const {size,compare,eligible}=FitDimensions;
test('Dimensions come from scaled geometry. Reference lengths do not earn credit',()=>{
  const r={units:'metres',params:{width:.5,depth:.43,backTilt:-15},scale:1.1};
  const m=size(r,true);
  assert.ok(Math.abs(m.seatWidth-550)<1e-6);
  assert.ok(Math.abs(m.seatDepth-473)<1e-6);
  assert.ok(m.depth>m.seatDepth);
  assert.equal(size({...r,units:'relative units'},true),null);
  const refs=['seatWidth','width'];
  assert.equal(compare(m,refs,{seatWidth:550},3).status,'unverified');
  const check=compare(m,refs,{seatDepth:470,height:m.height+2},3);
  assert.equal(check.status,'pass');
  assert.ok(Math.abs(check.mae-2.5)<1e-6);
  assert.equal(check.rows.find(r=>r.name==='height').error,-2);
  assert.equal(compare(m,refs,{seatDepth:470},2.99).status,'review');
  assert.throws(()=>compare(m,refs,{seatDepth:NaN},2));
  assert.throws(()=>compare(m,refs,{},-1));
});
test('Known-height phantom after a grammar round trip',()=>{
  const mesh=[{low:0,high:1,polygon:[[-.4,-.2],[.4,-.2],[.4,.2],[-.4,.2]]}];
  const pieces=FitLabObject.parse(FitLabObject.grammar(mesh));
  const m=size({heightMM:250,pieces},false);
  assert.ok(Math.abs(m.depth-100)<1e-6&&Math.abs(m.width-200)<1e-6);
  assert.equal(size({pieces},false),null);
  const report=compare(m,['height','depth'],{height:300,depth:120,width:210},5);
  assert.equal(report.count,1);
  assert.equal(report.status,'review');
  assert.equal(eligible({evidence:{eligible:true},dimensions:report}),false);
  assert.equal(eligible({evidence:{eligible:false},dimensions:{status:'pass'}}),false);
});
