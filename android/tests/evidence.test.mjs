import test from 'node:test';
import assert from 'node:assert/strict';
import '../workspace/chair-model.js';
import '../workspace/object-fit.js';
import '../workspace/evidence.js';
import '../workspace/selection.js';
import '../workspace/reference-camera.js';

const {FitLabObject:F,FitReference:R,FitEvidence:E,FitSelection:S}=globalThis;
const rad=x=>x*Math.PI/180;
const close=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,`${a} differs from ${b}`);
function rectangle(angle,width){
  const w=224,h=224,mask=new Uint8Array(w*h);
  for(let j=32;j<192;j++)mask.fill(1,w*j+112-width/2,w*j+112+width/2);
  return F.measure({w,h,mask},angle,String(angle));
}
test('An oblique box uses projected width and a square pair calls for a diagonal view',()=>{
  const front=rectangle(0,96),tilt=rectangle(85,40);
  const poly=F.fit([front,tilt],'box',32).pieces[0].polygon;
  close(Math.max(...poly.map(v=>v[1]))*2,.2,.002);
  const pair=[front,rectangle(90,96)];
  const next=E.suggest(pair,['box','round'].map(t=>F.fit(pair,t,32)));
  assert.equal(Math.abs(next.angle),45);
  assert.ok(next.disagreement>.25);
  assert.equal(E.suggest([front]).angle,90);
});
test('Approval requires different training directions, a novel check, acceptable worst view and sound masks',()=>{
  const scores=[0,90,45].map((angle,id)=>({id,angle,role:id===2?'holdout':'fit',iou:1-id*.1}));
  const e=E.summary(scores);
  close(e.train,.95); close(e.held,.8); assert.equal(e.weakestID,2);assert.ok(e.eligible);
  assert.equal(E.summary(scores,[1]).eligible,false);
  for(const partial of [scores.slice(0,1),scores.slice(0,2),[...scores.slice(0,2),{...scores[2],angle:177}],
      [...scores.slice(0,2),{...scores[2],iou:.74}],[scores[0],{...scores[1],angle:17},scores[2]]])
    assert.equal(E.summary(partial).eligible,false);
});
test('Curve updates cannot conceal a worse check camera or missing observations',()=>{
  function decision(b,n=20){
    const score=(mean,n=20)=>({mean,n}),views=['fit','holdout','holdout'].map(role=>({role}));
    return E.curveDecision({views,scores:{check:{before:[score(1),score(1),score(1)],after:[score(.4),score(.5),score(b,n)]}}});
  }
  assert.ok(decision(.95).passed);
  assert.ok(!decision(1.1).passed);
  assert.ok(!decision(.91,0).passed);
});
test('Subject and background seeds compete on the original pixels and a blank capture is flagged',()=>{
  const w=40,h=40,rgb=new Uint8Array(w*h*4).fill(255);
  assert.ok(S.quality({w,h,rgb}).hints.length>=2);
  for(let j=8;j<32;j++)rgb.fill(65,(j*w+8)*4,(j*w+32)*4);
  const seed={x:.5,y:.5,inside:true};
  close(S.segment({w,h,rgb},[seed]).coverage,.36);
  const result=S.segment({w,h,rgb},[seed,{x:.6,y:.5,inside:false}]);
  assert.equal(result.mask[w*20+20],1);assert.equal(result.mask[w*20+24],0);
  assert.equal(S.segment({w,h,rgb},[]),null);
});

const box=[{low:0,high:1,polygon:[[-.35,-.2],[.35,-.2],[.35,.2],[-.35,.2]]}];
function camera(angle,role='fit'){
  const a=rad(angle),c=Math.cos(a),s=Math.sin(a),cp=Math.cos(rad(30)),sp=.5;
  const w=224,h=224,pose={w,h,u:[c,sp*s,-cp*s],z:[s,-sp*c,cp*c],up:[0,-cp,-sp],
    f:.5/Math.tan(rad(27.5)),centre:[0,.32,4]};
  const v={w,h,pose,role,mask:new Uint8Array(w*h),id:angle,name:String(angle)};
  v.mask=R.score(box,v).mask;
  v.corners=[[-1,1],[1,1],[1,-1],[-1,-1]].map(([x,d])=>{
    const p=R.projector(pose)([.75*x,0,.75*d]);return [p.x/w,p.y/h];
  });
  return v;
}
test('Ground square recovers known lens and poses, keeping the check image out of the solution',()=>{
  const views=[camera(0),camera(90),camera(45,'holdout')];
  const cal=R.calibrate(views,1.5);
  close(cal.fov,55);
  for(const v of views){
    const estimate=R.pose(v,cal);
    close(estimate.rms,0);
    const p=R.projector(v.pose)([.2,.8,-.3]),q=R.projector(estimate)([.2,.8,-.3]);
    close(p.x,q.x);close(p.y,q.y);
    v.pose=estimate;
  }
  const pieces=R.carve(views,1.5,32);
  const parsed=F.parse(F.grammar(pieces));
  assert.equal(parsed.length,pieces.length);
  for(const v of views)assert.ok(R.score(parsed,v).iou>.85);
  views[2].mask.fill(0);views[2].corners=[];
  close(R.calibrate(views,1.5).fov,55);
  assert.deepEqual(R.carve(views,1.5,32),pieces);
  assert.throws(()=>R.pose(views[2],cal),/four/);
  views[1].corners.reverse();
  assert.throws(()=>R.calibrate(views,1.5),/order/);
});
