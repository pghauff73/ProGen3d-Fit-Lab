// Withhold all observations from one camera. Reference geometry, pose and
// correspondences were prepared in advance, so this tests the handle update only.
import {fit3d,errors} from '../../bezier/fit3d.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {views,paths}=JSON.parse(readFileSync(new URL('study.json',import.meta.url)));
const rows=views.map((v,i)=>{
 const result=fit3d(paths,views.filter(other=>other!==v));
 const check=[{...v,points:v.points.map(p=>({...p,role:'check'}))}];
 const before=errors(paths,check,'check')[0],after=errors(result.paths,check,'check')[0];
 assert(before.n===after.n && before.n>0);
 return [i+1,result.changed.length,before.n,before.mean,after.mean,before.rms,after.rms];
});
const avg=i=>rows.reduce((s,r)=>s+r[i],0)/rows.length;
const output=['view,curves_changed,observations,original_mean_px,fitted_mean_px,original_rms_px,fitted_rms_px',
 ...rows.map(r=>r.join(','))].join('\n')+'\n';
writeFileSync(new URL('held-out-views.csv',import.meta.url),output);
console.log('Withheld camera means',avg(3),avg(4),'higher in',rows.filter(r=>r[3]<r[4]).map(r=>r[0]));
