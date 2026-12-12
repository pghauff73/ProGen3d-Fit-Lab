// All stored moments use normalized linear sRGB. Model spatial residuals and
// repeated-frame differences separately so texture cannot become a camera prior.
const decodeLevel=v=>v<=10.31475?v/(255*12.92):((v/255+.055)/1.055)**2.4;
const average3=x=>x.reduce((s,v)=>s+v,0)/x.length;
const luma=v=>.2126*v[0]+.7152*v[1]+.0722*v[2];
export function materialPatch(report,source,point){
  const samples=report.points.filter(p=>p.role==='check');
  if(samples.length!==361)throw Error('Use an opaque 19 × 19 patch away from image boundaries.');
  return {source:source.id,width:source.width,height:source.height,x:Math.round(point.x),y:Math.round(point.y),
    rgb:samples.map(p=>p.rgb),estimate:samples.map(p=>p.neighborRGB)};
}
export function observeMaterial(a,b=null){
  if(b&&(a.width!==b.width||a.height!==b.height||a.x!==b.x||a.y!==b.y))
    throw Error('Use matching image dimensions and the same centre for both frames.');
  const samples=[[],[],[]];
  let same=true;
  for(let i=0;i<a.rgb.length;i++){
    const p=a.rgb[i],q=b?b.rgb[i]:a.estimate[i];
    if(p.some((v,k)=>v!==q[k]))same=false;
    for(let k=0;k<3;k++){
      if(Math.min(p[k],q[k])<=1||Math.max(p[k],q[k])>=254)continue;
      const x=decodeLevel(p[k]),y=decodeLevel(q[k]);
      samples[k].push([b?(x+y)/2:y,x-y]);
    }
  }
  if(b&&same)throw Error('The two patches are identical. Use a second exposure.');
  const stats=samples.map(points=>{
    const n=points.length;
    if(n<180)throw Error('Too many clipped values. Select a midtone patch.');
    const signal=average3(points.map(p=>p[0]));
    const drift=average3(points.map(p=>p[1]));
    const variance=points.reduce((s,p)=>s+(p[1]-drift)**2,0)/((n-1)*(b?2:1));
    if(b&&Math.abs(drift)>Math.max(.003,6*Math.sqrt(variance*2/n)))
      throw Error('The mean changed between frames. Lock exposure and check alignment.');
    return {n,signal,variance,drift};
  });
  return {kind:b?'repeat':'spatial',source:a.source,other:b?.source,x:a.x,y:a.y,stats};
}
export function fitMaterial(records,robust=false){
  if(!records.length)return null;
  if(records.some(r=>r.kind!==records[0].kind))throw Error('Keep repeat and spatial observations separate.');
  const channels=[0,1,2].map(k=>{
    const a=records.map(r=>r.stats[k]),signal=a.map(r=>r.signal),min=Math.min(...signal),max=Math.max(...signal);
    const sw=a.reduce((s,p)=>s+p.n,0);
    const avg=fn=>a.reduce((s,p)=>s+p.n*fn(p),0)/sw;
    const x=avg(p=>p.signal),y=avg(p=>p.variance);
    // Test the unconstrained fit and both boundary solutions for a,b >= 0.
    const candidates=[{a:0,b:y}];
    if(max-min>=.025){
      const slope=avg(p=>(p.signal-x)*(p.variance-y))/avg(p=>(p.signal-x)**2);
      if(slope>=0&&y>=slope*x)candidates.push({a:slope,b:y-slope*x});
      candidates.push({a:avg(p=>p.signal*p.variance)/avg(p=>p.signal**2),b:0});
    }
    const loss=m=>avg(p=>(p.variance-m.a*p.signal-m.b)**2);
    let best=candidates.sort((a,b)=>loss(a)-loss(b))[0];
    if(robust&&a.length>=6){
      // With six or more patches, compare the constrained fit to the
      // leave-one-patch-out solutions by trimmed squared error in predicted standard deviation.
      const robustLoss=m=>{
        const errors=a.map(p=>Math.abs(Math.sqrt(p.variance)-Math.sqrt(m.a*p.signal+m.b))).sort((x,y)=>x-y);
        return errors.slice(0,-1).reduce((x,y)=>x+y*y,0);
      };
      for(let i=0;i<a.length;i++){
        const trial=fitMaterial(records.filter((_,j)=>j!==i)).channels[k];
        if(robustLoss(trial)<robustLoss(best)*.9)best=trial;
      }
    }
    return {...best,min,max,constant:max-min<.025,n:sw};
  });
  return {kind:records[0].kind,patches:records.length,channels};
}
export function materialPrediction(model,neighborRGB){
  const signal=neighborRGB.map(decodeLevel);
  const sigma=model.channels.map((c,k)=>Math.sqrt(c.a*signal[k]+c.b));
  const outside=model.channels.some((c,k)=>signal[k]<c.min||signal[k]>c.max);
  return {signal,sigma,outside,luma:luma(signal)};
}
