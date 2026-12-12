import {fit3d,errors,exportCurves,projectCurve,camera} from '../../bezier/fit3d.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const D=JSON.parse(readFileSync(process.argv[2]));
const {paths,views}=D;
const r=fit3d(paths,views);
const test=fit3d(paths,views.map(v=>({...v,points:v.points.filter(p=>p.role==='fit')})));
assert.deepEqual(test,r);
const stats={changed:r.changed};
assert.equal(r.changed.length,15);
for(const [k,v] of Object.entries(r.paths)){
 assert.deepEqual(v[0],paths[k][0]);assert.deepEqual(v[3],paths[k][3]);
 assert(v.flat().every(Number.isFinite));
}
for(const role of ['fit','check']){
 const before=errors(paths,views,role),after=errors(r.paths,views,role);
 const mean=a=>a.reduce((s,v)=>s+v.mean,0)/a.length;
 stats[role]={before:mean(before),after:mean(after),n:before.reduce((s,v)=>s+v.n,0),perView:after.map((s,j)=>[before[j].mean,s.mean])};
}
assert.equal(stats.fit.n,5905);
assert.equal(stats.check.n,1589);
assert(Math.abs(stats.check.after-1.842)<.001);
assert(stats.check.after<stats.check.before);
for(const k of ['wire','grammar']){
 const s=exportCurves(D[k],r.paths);assert(s!==D[k]);
 writeFileSync(k+'-auto.p3d',s);
}
writeFileSync('auto-controls.json',JSON.stringify(r.paths));
writeFileSync('results.json',JSON.stringify(stats,null,2));
console.log(stats);
