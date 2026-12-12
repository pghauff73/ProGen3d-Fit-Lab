import test from 'node:test';
import assert from 'node:assert/strict';
import '../workspace/chair-model.js';
import '../workspace/object-fit.js';

const F=globalThis.FitLabObject;
function view(angle,test){
  const w=140,h=140,mask=new Uint8Array(w*h);
  for(let y=20;y<120;y++)for(let x=0;x<w;x++)mask[y*w+x]=test(x-69.5,y-20);
  return F.measure({w,h,mask},angle,String(angle));
}
test('Two perpendicular rectangles recover distinct front and side proportions',()=>{
  const views=[view(0,x=>Math.abs(x)<40),view(90,x=>Math.abs(x)<13)];
  const result=F.fit(views,'hull',72);
  assert.equal(result.mean,1);
  assert.equal(result.pieces.length,1);
  const mesh=F.mesh(result.pieces);
  const size=[0,1,2].map(i=>Math.max(...mesh.vertices.map(v=>v[i]))-Math.min(...mesh.vertices.map(v=>v[i])));
  for(const [i,length] of [.8,1,.26].entries())assert.ok(Math.abs(size[i]-length)<1e-6);
  const parsed=F.parse(F.grammar(result.pieces));
  assert.equal(parsed.length,1);
  assert.ok(F.obj(parsed).includes('f '));
});
test('A known diagonal view cuts the corners and keeps valid native polygons',()=>{
  const views=[view(0,x=>Math.abs(x)<40),view(90,x=>Math.abs(x)<40),view(45,x=>Math.abs(x)<47)];
  const result=F.fit(views,'hull',24);
  assert.equal(result.pieces[0].polygon.length,6);
  assert.ok(result.mean>.99);
  F.parse(F.grammar(result.pieces));
});
test('Disjoint runs retain the gap under a bridge',()=>{
  const source=view(0,(x,y)=>Math.abs(x)<35&&(y<20||Math.abs(x)>23));
  const formed=F.fit([source],'hull',72,.2);
  assert.ok(formed.mean>.97);
  assert.equal(formed.scores[0].mask[90*140+70],0);
  assert.ok(formed.mean>F.fit([source],'box',1).mean);
});
test('Round and relief categories use different geometry and reject bad grammar',()=>{
  const source=view(0,(x,y)=>Math.abs(x)<(y<20?14:32));
  for(const [method,corners] of [['round',24],['flat',4]]){
    const r=F.fit([source],method,72);
    assert.equal(r.pieces[0].polygon.length,corners);
    const grammar=F.grammar(r.pieces);
    F.parse(grammar);
    assert.throws(()=>F.parse(grammar+'\n Bad -> Unexpected'));
    assert.throws(()=>F.parse(grammar.replace(/section\([^ ]+ /,'section(9 ')));
  }
});
