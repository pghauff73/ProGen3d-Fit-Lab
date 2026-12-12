((root)=>{
  'use strict';
  const avg=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
  const pct=x=>x==null?'—':(x*100).toFixed(1)+'%';
  const delta=(a,b)=>Math.abs(((a-b)%180+270)%180-90);
  function suggest(views,trials=[]){
    const angles=views.map(v=>v.pose?.yaw??v.angle);
    const choices=[90,45,-45,0].map(angle=>{
      const separation=angles.length?Math.min(...angles.map(a=>delta(angle,a))):90;
      let disagreement=0;
      if(trials.length>1&&separation>10){
        const a=angle*Math.PI/180,ref={w:112,h:72,mid:56,height:64,top:4,mask:new Uint8Array(112*72),c:Math.cos(a),s:-Math.sin(a)};
        const masks=trials.filter(t=>t.mean>=trials[0].mean-.055).map(t=>FitLabObject.project(t.pieces,ref).mask);
        for(const m of masks.slice(1)){
          const overlap=FitLabChair.score(m,masks[0]).iou;
          if(overlap!=null)disagreement=Math.max(disagreement,1-overlap);
        }
      }
      return {angle,separation,disagreement,value:separation/90+disagreement*2};
    });
    return choices.sort((a,b)=>b.value-a.value)[0];
  }
  // Only check photographs are scored here. Their observations never enter ranking.
  function summary(scores,uncertain=[],calibrated=false,scale=null,manualDepth=false){
    const train=scores.filter(v=>v.role!=='holdout'),held=scores.filter(v=>v.role==='holdout');
    const spread=train.some((a,i)=>train.slice(i+1).some(b=>delta(a.angle,b.angle)>25));
    const useful=held.filter(h=>train.every(t=>delta(h.angle,t.angle)>12));
    const worst=scores.reduce((a,b)=>a.iou<b.iou?a:b);
    const weak=worst.iou<.75;
    const reason=uncertain.length?'Review the foreground':!spread?'Depth needs another angle':!useful.length?'Reserve a new angle':weak?'Review the weakest view':'Ready to review';
    return {train:avg(train.map(v=>v.iou)),held:avg(held.map(v=>v.iou)),novel:avg(useful.map(v=>v.iou)),
      weakest:worst.iou,weakestID:worst.id,fitCount:train.length,checkCount:held.length,
      reason,eligible:!uncertain.length&&spread&&!!useful.length&&!weak,
      camera:calibrated?'Square reference':'Assumed angles',depth:spread?'Multiple directions':manualDepth?'Entered depth':'Assumed depth',
      scale:scale?scale+' mm high':'Relative height'};
  }
  function hint(v){
    const mid=(v.left+v.right)/2,rows=[];
    let forks=0;
    for(let y=v.top;y<=v.bottom;y++){
      let l=v.w,r=-1,n=0;
      for(let x=v.left;x<=v.right;x++)if(v.mask[y*v.w+x]){n++;l=Math.min(l,x);r=x}
      if(n)rows.push((r-l+1)/v.height);
      if(y>v.bottom-.35*v.height&&n>0&&r-l+1>n*1.6&&l<mid&&r>mid)forks++;
    }
    if(forks>v.height*.09&&v.aspect<1.2)return 'chair';
    if(v.aspect>0&&avg(rows)>.94*v.aspect)return 'box';
    return 'hull';
  }
  function curveDecision(m){
    if(m.changed&&!m.changed.length)return {passed:false,reason:'No supported improvement'};
    const s=m.scores.check;
    const pairs=m.views.flatMap((v,i)=>v.role==='holdout'&&s.before[i].n&&s.after[i].n?
      [[s.before[i].mean,s.after[i].mean]]:[]);
    const n=m.views.filter(v=>v.role==='holdout').length;
    if(!pairs.length||pairs.length!==n)return {passed:false,reason:'Missing check camera evidence'};
    const before=avg(pairs.map(p=>p[0])),after=avg(pairs.map(p=>p[1]));
    const passed=before-after>.025&&pairs.every(([a,b])=>b<=a+.025);
    return {passed,before,after,reason:passed?'Check cameras improved':'No reliable gain across check cameras'};
  }
  function rows(e){
    return 'Fit '+pct(e.train)+' · Check '+pct(e.held)+' · Worst '+pct(e.weakest);
  }
  root.FitEvidence={avg,pct,delta,suggest,summary,hint,curveDecision,rows};
})(globalThis);
