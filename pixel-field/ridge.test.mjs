import {test} from 'node:test';
import assert from 'node:assert/strict';
import {detectRidge,followRidge} from './ridge.js';
import {sampleNeighborhood} from './distance.js';

const sizes = [3,5,7,9,13,17];
function image(fn) {
  const width = 101, height = 101;
  const data = new Uint8ClampedArray(4*width*height);
  for (let y = 0; y < height; ++y) for (let x = 0; x < width; ++x) {
    const v = fn(x-50,y-50);
    data.set([v,v*.55,v*.8,255],4*(y*width+x));
  }
  return {data,width,height};
}
function edge(angle, bend = 0) {
  const a = angle*Math.PI/180;
  return image((x,y) => 125+100*Math.tanh((y*Math.cos(a)-x*Math.sin(a)-bend*x*x)/1.35));
}
function step(data, n, p, sense = 1) {
  const x = p.x + sense*n/4*p.tx, y = p.y + sense*n/4*p.ty;
  const fit = detectRidge({data,x,y},n,p.angle+(sense<0 ? 180 : 0),true);
  assert.ok(fit);
  const forward = (fit.x-p.x)*p.tx + (fit.y-p.y)*p.ty;
  assert.ok(Math.abs(forward-sense*n/4)<1e-9);
  assert.ok(sense*(p.tx*fit.tx+p.ty*fit.ty)>=Math.cos(Math.PI/6)-1e-9);
  return fit;
}
test('Quarter-square step in both directions at every size', () => {
  const data = edge(60);
  for (const n of sizes) {
    const p = detectRidge({data,x:50.4,y:49.8},n,0,false);
    assert.ok(p && Math.abs(p.angle-60)<(n>=7 ? 2 : 5));
    assert.ok(Math.abs((p.y-50)*.5-(p.x-50)*Math.sqrt(.75))<.2);
    assert.equal(p.guarded,n===3);
    assert.ok(Math.abs(Math.hypot(p.tx,p.ty)-1)<1e-12);
    step(data,n,p);
    step(data,n,p,-1);
  }
});
test('Successive tangents turn with a curved ridge', () => {
  const data = edge(20,.012);
  let p = detectRidge({data,x:50,y:50},9,0,false);
  for (let i=0; i<9; i++) p = step(data,9,p);
  assert.ok(p.angle>36 && p.angle<43);
  const a = Math.PI/9;
  assert.ok(Math.abs((p.y-50)*Math.cos(a)-(p.x-50)*Math.sin(a)-.012*(p.x-50)**2)<.25);
});
test('No trace from uniform RGB, constant slope or an isolated point', () => {
  for (const data of [image(()=>42),image(x=>x*2+120),image((x,y)=>x===0&&y===0 ? 255:0)]) {
    for (const n of sizes) assert.equal(detectRidge({data,x:50,y:50},n,0,false),null);
  }
});
test('Corrected rows still use the underlying Y directions', () => {
  const data = edge(-61);
  for (const method of ['signed_x_mean','signed_x_median']) {
    const p = detectRidge({data,x:50,y:50},9,0,false,(x,y,n,a)=>sampleNeighborhood(data,x,y,n,method,a));
    assert.ok(p && Math.abs(p.angle+61)<2 && p.rms>0);
  }
});
test('Heading crosses ±180 degrees without reversing', () => {
  const data = edge(2);
  const p = detectRidge({data,x:50,y:50},9,179,true);
  assert.ok(p && p.tx<-.99 && p.angle< -175);
  step(data,9,p);
});

test('Automatic steps follow signed circles on a tenth-degree angle grid', () => {
  for (const r of [-25,25]) {
    const data = image((x,y) => 125+100*Math.tanh((Math.hypot(x,y-r)-Math.abs(r))/1.4));
    const n = 17;
    const start = detectRidge({data,x:50,y:50},n,0,false);
    for (const sense of [-1,1]) {
      const x = start.x+sense*start.tx*n/4, y = start.y+sense*start.ty*n/4;
      const p = followRidge({data,x,y},n,start.angle+(sense<0?180:0),'sum',-sense/r);
      assert.ok(p && Math.abs(p.radius-r*sense)<3);
      assert.ok(Math.abs(p.angle*10-Math.round(p.angle*10))<1e-9);
      assert.ok(Math.abs((p.x-x)*start.tx+(p.y-y)*start.ty)<1e-9);
      assert.ok(p.flatRms<.4*p.straightRms);
      assert.ok(Math.abs(Math.hypot(p.x-50,p.y-50-r)-Math.abs(r))<.15);
    }
  }
});
test('Automatic steps preserve a straight ridge and reject a featureless patch', () => {
  const data = edge(0);
  for (const n of sizes) {
    const p = followRidge({data,x:50+n/4,y:50},n,0,'sum',1/15);
    assert.ok(p && p.radius===null && p.flatRms===p.straightRms && p.angle===0);
  }
  assert.equal(followRidge({data:image(()=>42),x:50,y:50},9,0,'sum',1/25),null);
});
