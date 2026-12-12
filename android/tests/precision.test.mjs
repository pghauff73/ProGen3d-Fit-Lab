import test from 'node:test';
import assert from 'node:assert/strict';
import '../workspace/chair-model.js';
import '../workspace/polish.js';
import '../workspace/object-fit.js';
import '../workspace/card.js';
import '../workspace/supports.js';
import {studyNoise} from '../../pixel-field/noise.js';
const C=FitLabChair;
export function bench(k){
  const w=132,h=164,lens=51+k;
  const params={...C.defaults,depth:.49+.006*k,backHeight:.47+.012*k,seatHeight:.44+.004*k,
    thickness:.054+.003*k,taper:.55+.04*k,legWidth:.039+.001*k,backTilt:-10-k};
  const mesh=C.geometry(params),orbits={},poses={};
  const views=[-33,64,148,-127,21,112].map((yaw,id)=>{
    const orbit={yaw:yaw+2*k,pitch:18+(id*7+k)%20,target:.48,distance:1.68,shift:.01};
    const train=id<4;
    const target=Uint8Array.from(C.raster(mesh,C.cameraFromOrbit(orbit),lens,w,h).ids,x=>Number(x>0));
    orbits[id]=train?{...orbit,yaw:orbit.yaw+(id%2?4:-4),target:.5}:orbit;
    poses[id]=C.cameraFromOrbit(orbits[id]);
    return {id,width:w,height:h,detail:train?{w,h,target}:null,target,role:train?'fit':'holdout'};
  });
  const initial={params:{...C.defaults},poses,orbits,fov:lens,attempts:[],completed:0};
  const scores=v=>views.map(({id,target,role})=>({role,id,...C.score(C.raster(C.geometry(v.params),v.poses[id],v.fov,w,h).ids,target)}));
  initial.scores=scores(initial);
  // Record before consulting the reserve. No pose is solved on either check.
  const final=FitRecover(initial,views);
  const held=scores(final).slice(4);
  return {initial,views,final,held};
}
if(process.argv.includes('--measure')){
  console.log('shape,check,seed_iou,recovered_iou,lens_error_deg');
  for(let i=0;i<6;i++){
    const {initial,final,held}=bench(i);
    for(const s of held)console.log([i+1,s.id-3,initial.scores[s.id].iou,s.iou,final.fov-initial.fov].join(','));
  }
}else{
  test('Frozen check cameras cannot move the solution, and failed checks roll back',()=>{
    const {initial,views,final,held}=bench(2);
    assert(held.every(s=>s.iou>initial.scores[s.id].iou));
    const trial=FitPolishCandidate(initial,views);
    assert.equal(trial.precision.verdict,'improved');
    for(const v of views.slice(4)){
      assert.deepEqual(initial.poses[v.id],final.poses[v.id]);
      v.target=Uint8Array.from(C.raster(C.geometry(initial.params),initial.poses[v.id],initial.fov,v.width,v.height).ids,x=>+!!x);
      initial.scores[v.id].iou=1;
    }
    assert.deepEqual(FitRecover(initial,views),final);
    const rejected=FitPolishCandidate(initial,views);
    assert.equal(rejected.precision.verdict,'retained');
    assert.equal(rejected.params,initial.params);
    views[0].marks=[{}];
    assert.equal(FitPolishCandidate(initial,views),initial);
  });
  test('Native rows preserve a single-pixel rim while equal sections stay merged',()=>{
    const F=FitLabObject,w=160,h=160,mask=new Uint8Array(w*h);
    for(let y=0;y<h;y++)mask.fill(1,y*w+(y===2?25:52),y*w+(y===2?135:108));
    const target=F.measure({w,h,mask},0,'front'),train=[target];
    const best=F.choose(F.candidates('hull',train).map(([m,n])=>F.fit(train,m,n,.18)));
    assert.equal(F.project(F.parse(F.grammar(best.pieces)),target).iou,1);
    assert.equal(best.pieces.length,3);
  });
  test('Leg recovery needs paired edges, a plain floor is unchanged',()=>{
    const w=128,h=160,rgb=new Uint8Array(4*w*h).fill(180),mask=new Uint8Array(w*h);
    for(let y=20;y<110;y++)mask.fill(1,w*y+20,w*y+108);
    assert.deepEqual(FitSupports({w,h,rgb},{mask}).mask,mask);
    for(let y=100;y<140;y++)rgb.fill(60,4*(w*y+29),4*(w*y+35));
    assert(FitSupports({w,h,rgb},{mask}).mask[w*128+31]);
    assert(!mask[w*128+31]);
  });
  test('Changing the test pixel cannot change its forecast',()=>{
    const data=new Uint8ClampedArray(4*81*81).fill(255);
    for(let i=0;i<81*81;i++)data.fill(100+i%11,4*i,4*i+3);
    const measure=()=>studyNoise({data,width:81,height:81},40,40,'luma',5,.9,true).center;
    const a=measure();data[4*3280]=0;const b=measure();
    for(const k of ['prediction','low','high','thresholdRisk'])assert.equal(a[k],b[k]);
    assert.notEqual(a.error,b.error);
  });
  test('Grey card resists bad readings and rejects clipped data',()=>{
    assert.deepEqual(FitNeutralCard('133,111,106\n238 204 104\n133 111 106'),[133,111,106]);
    assert.throws(()=>FitNeutralCard('0 120 190\n32 64 90\n1 2 3'));
    assert.throws(()=>FitNeutralCard('10 10 10\n50 50 50\n100 100 100'));
  });
}
