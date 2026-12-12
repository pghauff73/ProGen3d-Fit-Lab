// A spatial estimate of image variation. All inputs are 8-bit encoded RGB.
// A prediction must be computable without seeing the target pixel.
const sorted=a=>a.slice().sort((x,y)=>x-y);
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const rms=a=>a.length?Math.sqrt(mean(a.map(x=>x*x))):null;
function quantile(a,p){
  if(!a.length)return null;
  const q=sorted(a),t=(q.length-1)*p,i=Math.floor(t);
  return q[i]+(t-i)*(q[Math.ceil(t)]-q[i]);
}
const median=a=>quantile(a,.5);
const residual=(a,b)=>Math.abs(a-b)<1e-9?0:a-b;
function lag(pairs){
  if(pairs.length<3)return null;
  const ax=mean(pairs.map(v=>v[0])),ay=mean(pairs.map(v=>v[1]));
  let xx=0,yy=0,xy=0;
  for(const [x,y] of pairs){xx+=(x-ax)**2;yy+=(y-ay)**2;xy+=(x-ax)*(y-ay)}
  return xx*yy>1e-16?xy/Math.sqrt(xx*yy):null;
}
function profile(points){
  const m=new Map(points.map(p=>[p.x+','+p.y,p.error]));
  const values=points.map(p=>p.error),center=median(values),bias=mean(values);
  const corr=(dx,dy)=>lag(points.flatMap(p=>{
    const next=m.get((p.x+dx)+','+(p.y+dy));
    return next==null?[]:[[p.error,next]];
  }));
  return {n:values.length,mean:bias,rms:rms(values),median:center,
    sd:values.length>1?Math.sqrt(values.reduce((s,x)=>s+(x-bias)**2,0)/(values.length-1)):null,
    mad:median(values.map(x=>Math.abs(x-center))),p95:quantile(values.map(Math.abs),.95),
    lagX:corr(1,0),lagY:corr(0,1)};
}
function readObservations(image,cx,cy,channel){
  const {width,height,data}=image;
  const at=(i,k)=>data[4*i+k];
  const scalar=v=>channel==='luma'?.2126*v[0]+.7152*v[1]+.0722*v[2]:v['rgb'.indexOf(channel)];
  const offsets=[1,width,width+1,width-1],points=[];
  for(let y=Math.max(1,cy-39);y<=Math.min(height-2,cy+39);y++){
    for(let x=Math.max(1,cx-39);x<=Math.min(width-2,cx+39);x++){
      const i=y*width+x;
      if(at(i,3)!==255||offsets.some(o=>at(i+o,3)!==255||at(i-o,3)!==255))continue;
      const rgb=[at(i,0),at(i,1),at(i,2)],estimate=[0,0,0],plain=[0,0,0],cross=[0,0,0];
      let weight=0,energy=0;
      for(const o of offsets){
        let d2=0;
        for(let k=0;k<3;k++)d2+=(at(i+o,k)-at(i-o,k))**2/3;
        const w=1/(9+d2);
        weight+=w;energy+=d2;
        for(let k=0;k<3;k++){
          const m=(at(i+o,k)+at(i-o,k))/2;
          estimate[k]+=w*m;plain[k]+=m/4;if(o===1||o===width)cross[k]+=m/2;
        }
      }
      const predicted=estimate.map(v=>v/weight),rx=x-cx,ry=y-cy;
      // The two-pixel gaps keep all 3x3 stencils in different splits disjoint.
      const role=Math.abs(rx)>=25?'train':Math.abs(rx)<=22&&Math.abs(ry)>=13?'calibrate':
        Math.abs(rx)<=9&&Math.abs(ry)<=9?'check':'gap';
      const value=scalar(rgb);
      points.push({x:rx,y:ry,role,rgb,neighborRGB:predicted,value,prediction:scalar(predicted),estimate:scalar(predicted),plain:scalar(plain),cross:scalar(cross),
        activity:Math.sqrt(energy/4),error:value-scalar(predicted)});
    }
  }
  return points;
}
export function studyNoise(image,cx,cy,channel='luma',threshold=5,coverage=.9,adaptive=false){
  if(!['luma','r','g','b'].includes(channel)||!Number.isFinite(threshold)||threshold<0||
    ![.8,.9,.95].includes(coverage))throw Error('Invalid noise settings');
  const points=readObservations(image,Math.round(cx),Math.round(cy),channel);
  const training=points.filter(p=>p.role==='train'),calibration=points.filter(p=>p.role==='calibrate');
  const check=points.filter(p=>p.role==='check');
  const result={points,channel,coverage,threshold,train:training.length,calibration:calibration.length,
    summary:profile(check),center:check.find(p=>p.x===0&&p.y===0)??null,bands:[],available:false};
  if(training.length<80||calibration.length<40||!check.length)return result;
  // The activity stratification is chosen exclusively on the training strips.
  const activity=training.map(p=>p.activity);
  const limits=[...new Set([.25,.5,.75].map(p=>quantile(activity,p)))];
  const bin=p=>limits.filter(v=>p.activity>v).length;
  const model=(fit,cal)=>{
    // Constrained regression on only the outer strips. The two zero-sum
    // stencils preserve constant and linear signals even with limited data.
    let a=1,b=0;
    if(adaptive&&fit.length>=80){
      let xx=fit.length*2,yy=xx,xy=0,xr=0,yr=0;
      for(const p of fit){
        const x=p.estimate-p.plain,y=p.cross-p.plain;
        const r=Math.max(-16,Math.min(16,p.error));
        xx+=x*x;yy+=y*y;xy+=x*y;xr+=x*r;yr+=y*r;
      }
      const det=xx*yy-xy*xy;
      a+=Math.max(-1,Math.min(.5,(yy*xr-xy*yr)/det));
      b=Math.max(-.25,Math.min(1.5,(xx*yr-xy*xr)/det));
    }
    const estimate=p=>adaptive?p.plain+a*(p.estimate-p.plain)+b*(p.cross-p.plain):p.estimate;
    const bias=median(fit.map(p=>adaptive?p.value-estimate(p):p.error))??0;
    const predict=p=>Math.min(255,Math.max(0,estimate(p)+bias));
    const abs=sorted(cal.map(p=>Math.abs(residual(p.value,predict(p)))));
    const k=Math.ceil((abs.length+1)*coverage);
    return {bias,fit:fit.length,count:cal.length,predict,abs,bound:abs[k-1]??null,
      expectedMAE:mean(abs),risk:mean(abs.map(v=>Number(v>threshold)))};
  };
  const pooled=model(training,calibration);
  const groups=[...limits,null].map((max,i)=>{
    const band=model(training.filter(p=>bin(p)===i),calibration.filter(p=>bin(p)===i));
    const sparse=band.count<32||band.fit<32;
    const ref=sparse?pooled:band;
    result.bands.push({max,train:band.fit,calibration:band.count,pooled:sparse,mae:ref.expectedMAE,risk:ref.risk});
    return ref;
  });
  for(const p of points){
    p.band=bin(p);
    const ref=groups[p.band];
    p.prediction=ref.predict(p);p.error=residual(p.value,p.prediction);
    p.mae=ref.expectedMAE;p.thresholdRisk=ref.risk;p.pool=ref===pooled;p.n=ref.count;
    if(ref.bound!==null){
      p.low=Math.max(0,p.prediction-ref.bound);p.high=Math.min(255,p.prediction+ref.bound);
      p.inside=p.value>=p.low-1e-9&&p.value<=p.high+1e-9;
    }
    // Conservative two-sided empirical tail, including ties. No zero p-values.
    const e=Math.abs(p.error)-1e-9;
    let a=0,b=ref.abs.length;
    while(a<b){const m=(a+b)>>1;if(ref.abs[m]<e)a=m+1;else b=m}
    p.tail=(ref.count-a+1)/(ref.count+1);
  }
  result.bands.forEach((band,i)=>{
    const observed=check.filter(p=>p.band===i);
    band.test=observed.length;
    band.observed=mean(observed.map(p=>Number(Math.abs(p.error)>threshold)));
    band.coverage=mean(observed.map(p=>Number(p.inside)));
  });
  result.summary=profile(check);
  result.baseline=rms(check.map(p=>p.value-p.plain));
  result.hitRate=mean(check.filter(p=>p.inside!==undefined).map(p=>Number(p.inside)));
  result.brier=mean(check.map(p=>(p.thresholdRisk-Number(Math.abs(p.error)>threshold))**2));
  result.observedRisk=mean(check.map(p=>Number(Math.abs(p.error)>threshold)));
  result.predictedRisk=mean(check.map(p=>p.thresholdRisk));
  result.available=true;
  return result;
}

// X follows a feature. Predict each uncorrected Y contrast from the median
// at the same Y, leaving out the target cell and the two cells sharing corners.
export function seamNoise({samples,size}){
  const rows=new Map(),points=[];
  for(const s of samples){
    const z=Math.hypot(...s.signedDifferences.slice(15,18));
    if(!rows.has(s.dy))rows.set(s.dy,[]);
    const p={x:s.dx,y:s.dy,z};
    rows.get(s.dy).push(p);points.push(p);
  }
  const profileRows=[];
  for(const [y,row] of rows){
    for(const p of row){
      const other=row.filter(q=>Math.abs(q.x-p.x)>1);
      p.prediction=other.length>=2?median(other.map(q=>q.z)):null;
      p.error=p.prediction===null?null:p.z-p.prediction;
    }
    profileRows.push({y,z:median(row.map(p=>p.z)),rms:rms(row.map(p=>p.error).filter(v=>v!==null))});
  }
  const valid=points.filter(p=>p.error!==null);
  return {size:size-1,points,rows:profileRows,summary:profile(valid)};
}
export function noiseCSV(result,center){
  const header='source_x,source_y,dx,dy,split,channel,red,green,blue,observed,neighbor_estimate,predicted,error,ring_activity,expected_mae,threshold,p_exceeds,tail_p,nominal_coverage,lower,upper,covered,calibration_n,pooled,band,neighbor_mean';
  return [header,...result.points.map(p=>[Math.round(center.x)+p.x,Math.round(center.y)+p.y,p.x,p.y,p.role,result.channel,
    ...p.rgb,p.value,p.estimate,p.prediction,p.error,p.activity,p.mae,result.threshold,p.thresholdRisk,p.tail,
    result.coverage,p.low,p.high,p.inside,p.n,p.pool,p.band+1,p.plain].join(','))].join('\n');
}
