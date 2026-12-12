import { chairProfiles } from './chair-profiles.js';
import { materialPatch,observeMaterial,fitMaterial,materialPrediction } from './material.js';

export function materialPanel(save,redraw){
  const id=s=>document.getElementById('mat-'+s),storage='pixel-field-material/v1';
  let state,report,model,library={slots:{}},stored=true;
  try{
    const value=JSON.parse(localStorage.getItem(storage));
    if(value?.slots)library=value;
  }catch{stored=false}
  for(const key of ['name','type']){
    if(Array.from(id(key).options).some(o=>o.value===library[key]))id(key).value=library[key];
  }
  const slot=()=>id('name').value+'-'+id('type').value;
  const entries=()=>library.slots[slot()]||[];
  const samples=()=>materialPatch(report,state.source,state.point);
  const status=text=>id('status').textContent=text;
  const f=n=>Number(n.toPrecision(4));
  function saveLibrary(){
    try{localStorage.setItem(storage,JSON.stringify(library));stored=true}
    catch{stored=false}
  }
  function chart(current){
    const canvas=id('chart'),g=canvas.getContext('2d');
    const W=canvas.width,H=canvas.height;
    g.clearRect(0,0,W,H);
    if(!model)return;
    const max=Math.max(.001,...model.channels.map(c=>Math.sqrt(c.a+c.b)));
    const x=s=>84+(W-114)*s,y=s=>H-53-(H-85)*s/max;
    g.font='19px system-ui';g.textAlign='right';g.fillStyle='#496360';
    for(let k=0;k<=2;k++){
      const v=max*k/2;
      g.fillText(v.toFixed(4),75,y(v)+6);g.strokeStyle='#d3dfd9';g.lineWidth=1;
      g.beginPath();g.moveTo(x(0),y(v));g.lineTo(x(1),y(v));g.stroke();
    }
    g.textAlign='center';
    for(const v of [0,.25,.5,.75,1])g.fillText(v,x(v),H-28);
    for(const [k,c] of model.channels.entries()){
      const sig=s=>Math.sqrt(c.a*s+c.b);
      g.strokeStyle=g.fillStyle=['#b93436','#008565','#2767cd'][k];
      g.fillText('RGB'[k],100+32*k,19);
      for(const [a,b,dash] of [[0,c.min,[5,6]],[c.min,c.max,[]],[c.max,1,[5,6]]]){
        g.lineWidth=3;g.setLineDash(dash);g.beginPath();
        for(let i=0;i<=80;i++){const t=a+(b-a)*i/80;g.lineTo(x(t),y(sig(t)))}
        g.stroke();
      }
      g.setLineDash([]);
      if(current){g.beginPath();g.arc(x(current.signal[k]),y(current.sigma[k]),6,0,2*Math.PI);g.fill()}
    }
    g.fillStyle='#496360';g.fillText('Linear signal',W/2,H-4);
  }
  function display(){
    const preset=chairProfiles[id('name').value],paired=id('type').value==='repeat';
    const records=entries();
    model=preset||fitMaterial(records,id('robust').checked);
    id('type').disabled=!!preset;
    id('editing').hidden=!!preset;
    id('capture').hidden=id('discard').hidden=!paired;
    id('capture').textContent=library.pending?.slot===slot()?'Replace A':'Remember A';
    id('discard').disabled=library.pending?.slot!==slot();
    id('add').textContent=paired?'Add frame B':'Add this patch';
    id('undo').disabled=!records.length;
    id('export').disabled=!model;
    const pending=library.pending;
    id('waiting').textContent=paired&&!preset?(pending?.slot===slot()?
      'A stored at ('+pending.patch.x+', '+pending.patch.y+') · '+pending.patch.width+' × '+pending.patch.height+
      '. Load a different fixed-camera exposure and select the same position for B.':
      'Use registered frames with fixed focus, exposure and lighting. Remember A stores its 19 × 19 RGB patch locally until used or discarded.'):'';
    const current=model&&report.center?materialPrediction(model,report.center.neighborRGB):null;
    const mode=model?.kind==='repeat'?'Repeat-frame':'Spatial';
    id('summary').textContent=model?mode+' residual · '+model.patches+(model.kind==='repeat'?(model.patches===1?' pair':' pairs'):(model.patches===1?' patch':' patches'))+
      (current?' · predicted σ at centre '+current.sigma.map(v=>v.toFixed(4)).join(' / '):''):'No samples yet. Add a patch to start this profile.';
    id('note').textContent=[
      current?.outside?'At least one channel is outside its fitted range.':'',
      model?.channels.some(c=>c.constant)?'Limited intensity range. Add a lighter or darker patch to estimate a slope.':'',
      !stored?'Storage unavailable. Keep this tab open and export the model.':''
    ].filter(Boolean).join(' ');
    id('chart').hidden=!model;chart(current);
    const rows=id('rows');rows.replaceChildren();
    if(model)model.channels.forEach((c,k)=>{
      const tr=rows.insertRow();
      for(const value of ['RGB'[k],c.n,f(c.a),f(c.b),current?f(current.sigma[k]):'—'])tr.insertCell().textContent=value;
    });
    const k='rgb'.indexOf(report.channel);
    for(const p of report.points){
      p.materialSigma=model&&k>=0?materialPrediction(model,p.neighborRGB).sigma[k]:null;
    }
    const option=document.querySelector('#noise-metric option[value=materialSigma]');
    option.disabled=!model||report.channel==='luma';
    if(option.disabled&&option.selected)document.getElementById('noise-metric').value='error';
  }
  id('robust').onchange=()=>{display();redraw()};
  function action(fn){
    try{fn();saveLibrary();display();redraw()}catch(e){status(e.message)}
  }
  id('name').onchange=id('type').onchange=()=>{
    if(chairProfiles[id('name').value])id('type').value='spatial';
    library.name=id('name').value;library.type=id('type').value;
    saveLibrary();status('');display();redraw();
  };
  id('capture').onclick=()=>action(()=>{
    if(library.pending&&library.pending.slot!==slot()){
      const previous=library.pending.slot.split('-')[0];
      throw Error('Use or discard frame A under My '+previous+' before changing materials.');
    }
    const {estimate,...patch}=samples();
    library.pending={slot:slot(),patch};status('Frame A ready.');
  });
  id('discard').onclick=()=>action(()=>{delete library.pending;status('Stored patch discarded.')});
  id('add').onclick=()=>action(()=>{
    const paired=id('type').value==='repeat',pending=library.pending;
    if(paired&&pending?.slot!==slot())throw Error('Remember frame A for this material first.');
    const b=samples(),r=paired?observeMaterial(pending.patch,b):observeMaterial(b);
    const list=entries();
    if(list.length>=64)throw Error('This profile already has 64 patches.');
    if(list.some(v=>Math.abs(v.x-r.x)<21&&Math.abs(v.y-r.y)<21&&
      [v.source,v.other].some(key=>key&&(key===r.source||key===r.other))))
      throw Error('This footprint overlaps an existing sample. Move 21 pixels away.');
    library.slots[slot()]=[...list,r];if(paired)delete library.pending;
    status('Profile updated.');
  });
  id('undo').onclick=()=>action(()=>{entries().pop();status('Last observation removed.')});
  id('export').onclick=()=>{
    const rows=['material,mode,patches,channel,n,a,b,low,high,centre_signal,centre_sigma'];
    const values=report.center&&materialPrediction(model,report.center.neighborRGB);
    model.channels.forEach((c,k)=>rows.push([id('name').value,model.kind,model.patches,'RGB'[k],c.n,c.a,c.b,c.min,c.max,
      values?.signal[k],values?.sigma[k]].join(',')));
    save(rows.join('\n'),'material-'+id('name').value+'-'+model.kind,state.neighborhood.samplingMethod);
  };
  return (r,s)=>{report=r;state=s;status('');display()};
}
