import { materialPanel } from './material-ui.js';
import { studyNoise, seamNoise, noiseCSV } from './noise.js';

export function noisePanel(readPatch,save){
  const el=id=>document.getElementById('noise-'+id);
  const f=x=>Number.isFinite(x)?x.toFixed(2):'—',pc=x=>Number.isFinite(x)?(x*100).toFixed(1)+'%':'—';
  const number=(id,x)=>el(id).textContent=x;
  let state,cacheKey,report,seam;
  const updateMaterial=materialPanel(save,drawMap);
  function block(id,items){
    const list=el(id);list.replaceChildren();
    for(const [name,value] of items){
      const pair=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');
      dt.textContent=name;dd.textContent=value;pair.append(dt,dd);list.append(pair);
    }
  }
  function drawMap(){
    const field=el('metric').value,grid=field.startsWith('grid');
    const points=grid?seam.points:report.points;
    const n=grid?seam.size:79,half=(n-1)/2;
    const key=field.replace('grid-',''),prob=key==='tail'||key==='thresholdRisk';
    const signed=key==='error';
    const max=prob?1:Math.max(key==='materialSigma' ? .00001 : .01,...points.map(p=>Math.abs(p[key]??0)));
    const canvas=el('map'),ctx=canvas.getContext('2d'),side=canvas.width/n;
    ctx.fillStyle='#e5e9e6';ctx.fillRect(0,0,canvas.width,canvas.height);
    for(const p of points){
      if(p[key]==null)continue;
      const v=p[key]/max;
      const from=signed?[242,244,237]:[16,44,62],to=signed?(v<0?[0,112,125]:[198,70,25]):[188,239,115];
      ctx.fillStyle='rgb('+from.map((x,i)=>Math.round(x+(to[i]-x)*Math.sqrt(Math.abs(v)))).join(',')+')';
      ctx.fillRect((p.x+half)*side,(p.y+half)*side,side+.45,side+.45);
    }
    if(!grid){
      ctx.lineWidth=3;ctx.strokeStyle='#172631';ctx.strokeRect(30*side,30*side,19*side,19*side);
      ctx.lineWidth=1.5;ctx.strokeStyle='#fff';ctx.strokeRect(30*side,30*side,19*side,19*side);
      ctx.beginPath();ctx.arc(canvas.width/2,canvas.height/2,7,0,2*Math.PI);ctx.stroke();
    }
    number('legend',(signed?'Teal −'+f(max)+' · White 0 · Rust +'+f(max):'Navy 0 · Lime '+(prob?'100%':key==='materialSigma'?max.toFixed(4):f(max)))+
      (grid?' · '+n+' × '+n+' cells':' · White box encloses test pixels'));
    el('probe').textContent=grid?'Tap a cell to read its raw and predicted Y contrast.':'Tap the map to inspect a source pixel.';
    canvas.onclick=e=>{
      const box=canvas.getBoundingClientRect();
      const x=Math.floor((e.clientX-box.left)/box.width*n)-half,y=Math.floor((e.clientY-box.top)/box.height*n)-half;
      const p=points.find(q=>q.x===x&&q.y===y);
      const label=grid?'Grid '+x+', '+y:'Pixel '+(Math.round(state.point.x)+x)+', '+(Math.round(state.point.y)+y);
      number('probe',!p?label+' · No data':label+' · '+(grid?'Z':'Observed')+' '+f(grid?p.z:p.value)+
        ' · Predicted '+f(p.prediction)+' · Error '+f(p.error)+(grid?'':' · '+p.role+' · Tail '+pc(p.tail)+(key==='materialSigma'?' · σ '+p.materialSigma.toFixed(5):'')));
    };
  }
  function histogram(){
    const c=el('hist'),g=c.getContext('2d'),w=c.width,h=c.height;
    const values=report.points.filter(p=>p.role==='check').map(p=>p.error);
    const peak=Math.max(1,...values.map(Math.abs)),bins=Array(25).fill(0);
    for(const x of values)bins[Math.round(12+12*x/peak)]++;
    const top=Math.max(1,...bins),bar=(w-20)/25;
    g.clearRect(0,0,w,h);
    for(const [i,n] of bins.entries()){
      g.fillStyle=i<12?'#0c7d83':i===12?'#648345':'#cc572c';
      const size=n/top*(h-52);
      g.fillRect(10+i*bar,h-30-size,bar-2,size);
    }
    g.fillStyle='#374e50';g.font='18px system-ui';g.textAlign='left';g.fillText('−'+f(peak),9,h-5);
    g.textAlign='center';g.fillText('0',w/2,h-5);
    g.textAlign='right';g.fillText('+'+f(peak),w-9,h-5);g.fillText('Peak bin · '+top,w-9,18);
  }
  function render(){
    if(!state)return;
    const {point,neighborhood,source}=state;
    const threshold=Number(el('threshold').value),coverage=Number(el('coverage').value);
    if(!el('threshold').checkValidity()){
      el('threshold').reportValidity();el('threshold').value=report?.threshold??5;
      return render();
    }
    const key=[state.request,Math.round(point.x),Math.round(point.y),el('channel').value,threshold,coverage,el('predictor').value].join('|');
    if(key!==cacheKey){
      const patch=readPatch(40,{x:Math.round(point.x),y:Math.round(point.y)});
      report=studyNoise(patch.data,patch.x,patch.y,el('channel').value,threshold,coverage,el('predictor').value==='adapt');
      cacheKey=key;
      const {summary:s,center:p,available}=report;
      number('status','Source ('+Math.round(point.x)+', '+Math.round(point.y)+') · '+report.train+
        ' training · '+report.calibration+' calibration · '+s.n+' test pixels');
      const bands=el('bands');bands.replaceChildren();
      el('calibration').hidden=!available;
      for(const [i,b] of report.bands.entries()){
        if(!b.test)continue;
        const row=bands.insertRow();
        for(const value of [i+1,b.pooled?'Pool':b.calibration,b.test,pc(b.risk),pc(b.observed),pc(b.coverage)]){
          row.insertCell().textContent=value;
        }
      }
      number('warning',!available?'Insufficient reference area for probabilities. Move away from the image boundary or use a larger image.':
        !p?'The selected pixel has no complete opaque neighbourhood.':
        'Test coverage '+pc(report.hitRate)+' against '+pc(coverage)+' requested. '+p.n+(p.pool?' pooled':' activity-matched')+' calibration pixels. Spatial dependence and real texture can skew these estimates.');
      block('forecast',[
        ['Observed',f(p?.value)],['Predicted',f(p?.prediction)],['Signed error',f(p?.error)],
        [pc(coverage)+' interval',p?.low!=null?f(p.low)+' – '+f(p.high):'—'],
        ['P(|error| > '+threshold+')',pc(p?.thresholdRisk)],['Empirical tail',pc(p?.tail)]]);
      block('stats',[
        ['Mean error',f(s.mean)],['SD',f(s.sd)],['Median',f(s.median)],['MAD',f(s.mad)],['95th |error|',f(s.p95)],
        ['Lag X / Y',f(s.lagX)+' / '+f(s.lagY)],['Mean filter RMS',f(report.baseline)],['Predictor RMS',f(s.rms)],
        ['Interval coverage',pc(report.hitRate)],['Predicted risk',pc(report.predictedRisk)],['Observed rate',pc(report.observedRisk)],
        ['Brier score',Number.isFinite(report.brier)?report.brier.toFixed(4):'—']]);
      histogram();updateMaterial(report,state);
    }
    seam=seamNoise(neighborhood);
    const s=seam.summary;
    number('seam',s.n?seam.size+' × '+seam.size+' cells · '+s.n+' predictions · RMS '+f(s.rms)+' · 95th |error| '+f(s.p95):
      'Choose a grid of 5 × 5 or larger with valid neighbours to predict along X.');
    el('seam-export').disabled=!s.n;
    el('export').disabled=!report.available;
    drawMap();
  }
  for(const id of ['channel','threshold','coverage','predictor'])el(id).onchange=render;
  el('metric').onchange=()=>{if(state)drawMap()};
  el('export').onclick=()=>save(noiseCSV(report,state.point),'noise-'+report.channel,state.neighborhood.samplingMethod);
  el('seam-export').onclick=()=>{
    const {point,neighborhood:n}=state;
    const radii=n.signedRadii??[n.manualRadius];
    const data=['cx,cy,size,angle,sampling,direction,r1,r2,r3,dx,dy,raw_y_z,predicted_y_z,error',
      ...seam.points.map(p=>[point.x,point.y,n.size,n.rotation,n.samplingMethod,n.direction,
        ...[0,1,2].map(i=>n.curvatureModel?radii[i]:null),p.x,p.y,p.z,p.prediction,p.error].join(','))];
    save(data.join('\n'),'noise-grid',n.samplingMethod);
  };
  return (point,neighborhood,request,source)=>{
    if(!point){
      state=null;el('panel').hidden=true;return;
    }
    state={point:{...point},neighborhood,request,source};
    el('panel').hidden=false;render();
  };
}
