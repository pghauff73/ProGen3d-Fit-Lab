import {fit3d,errors} from './fit3d.mjs';

// Fit only on training observations. Remove a whole camera per inner fold.
// The outer check cameras never enter the trial list, objective or step choice.
export function consensus3d(paths,views,locked=[]){
  const training=views.filter(v=>v.role!=='holdout').map(v=>({...v,points:v.points.filter(p=>p.role==='fit')}))
    .filter(v=>v.points.length);
  const blend=(a,b,t)=>a.map((p,i)=>i===0||i===3?p:p.map((x,j)=>x+t*(b[i][j]-x)));
  const base=fit3d(paths,training,locked);
  const out={...paths},changed=[],validation={};
  const avg=v=>v.reduce((a,b)=>a+b,0)/v.length;
  for(const key of base.changed){
    const independent=[];
    for(const v of training){
      const points=v.points.filter(p=>p.key===key);
      if(points.length<8)continue;
      // Multiple frames at the same optical centre are one source of depth.
      if(!independent.some(w=>Math.hypot(...w.cam.eye.map((x,j)=>x-v.cam.eye[j]))<1e-5))
        independent.push({cam:v.cam,points});
    }
    const record=validation[key]={cameras:independent.length,step:0,reason:'Insufficient camera coverage'};
    if(independent.length<3)continue;
    const seed={[key]:paths[key]};
    const folds=independent.map((v,i)=>{
      const subset=independent.filter((_,j)=>i!==j);
      const trial=fit3d(seed,subset);
      const score=ctrl=>errors({[key]:ctrl},[v],'fit')[0].mean;
      return {before:score(paths[key]),loss:t=>score(blend(paths[key],trial.paths[key],t))};
    });
    const gain=folds.map(f=>f.before);
    record.before=record.after=avg(gain);
    record.reason='Unstable across cameras';
    // The smallest plausible displacement wins a near tie. Do not let one
    // view with many closely spaced edge samples dominate the vote.
    for(const t of [.125,.25,.5,.75,1]){
      const losses=folds.map(f=>f.loss(t));
      const delta=losses.map((l,i)=>l-gain[i]);
      if(delta.filter(d=>d<0).length<folds.length)continue;
      const after=avg(losses);
      // With few independent cameras a single negative transfer can
      // remove the apparent gain. Require a win on every training fold.
      if(after>=record.after-.005||after>=record.before-.025||Math.max(...delta)>-.005)continue;
      Object.assign(record,{step:t,after,worstChange:Math.max(...delta),reason:'Supported'});
    }
    if(record.step){
      const final=fit3d(seed,independent);
      out[key]=blend(paths[key],final.paths[key],record.step);changed.push(key);
    }
  }
  return {paths:out,changed,validation};
}
