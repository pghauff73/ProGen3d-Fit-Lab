// Compare physical measurements only after fitting. Reference dimensions never
// contribute to the score. A check belongs to a result, including its scale.
((root)=>{
  'use strict';
  const labels={width:'Overall width',depth:'Overall depth',height:'Overall height',seatDepth:'Seat depth',seatWidth:'Seat width'};
  function extents(vertices){
    const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x);
    for(const p of vertices)for(let i=0;i<3;i++){
      min[i]=Math.min(min[i],p[i]);max[i]=Math.max(max[i],p[i]);
    }
    return max.map((x,i)=>x-min[i]);
  }
  function size(r,chair){
    if(!r||(chair?r.units!=='metres':!(r.heightMM>0)))return null;
    const mesh=chair?FitLabChair.geometry(r.params,r.scale):FitLabObject.mesh(r.pieces);
    const [width,height,depth]=extents(mesh.vertices).map(x=>x*(chair?1000:r.heightMM));
    if(!chair)return {height,width,depth};
    const seat=mesh.triangles.filter(t=>t.part===0).flatMap(t=>t.v.map(i=>mesh.vertices[i]));
    const [sx,,sz]=extents(seat);
    return {seatWidth:sx*1000,seatDepth:sz*1000,height,width,depth};
  }
  function compare(predicted,controls,actual,tolerance){
    if(!Number.isFinite(tolerance)||tolerance<0)throw Error('Enter a non-negative tolerance in mm.');
    const rows=Object.entries(predicted).map(([name,mm])=>{
      if(!Number.isFinite(mm)||mm<=0)throw Error('Invalid model dimensions.');
      if(controls.includes(name))return {name,mm,role:'reference'};
      const measured=actual[name];
      if(measured==null)return {name,mm,role:'missing'};
      if(!Number.isFinite(measured)||measured<=0)throw Error('Measurements must be positive.');
      const error=mm-measured;
      return {name,mm,role:'check',measured,error,percent:error*100/measured,pass:Math.abs(error)<=tolerance+1e-8};
    });
    const errors=rows.filter(x=>x.role==='check').map(x=>Math.abs(x.error));
    return {unit:'mm',tolerance,rows,count:errors.length,
      status:!errors.length?'unverified':rows.some(x=>x.pass===false)?'review':'pass',
      mae:errors.length?errors.reduce((a,b)=>a+b,0)/errors.length:null,
      maxError:errors.length?Math.max(...errors):null};
  }
  const eligible=r=>!!r?.evidence?.eligible&&r.dimensions?.status!=='review';
  function mount(id,p,r,chair,refresh){
    const host=document.getElementById(id);
    host.hidden=!r;
    if(!r){host.result=null;host.replaceChildren();return}
    if(host.result===r)return;
    host.result=r;
    const node=(tag,t='')=>Object.assign(document.createElement(tag),{textContent:t});
    const summary=node('summary','Physical measurements');
    host.replaceChildren(summary);
    const predicted=size(r,chair);
    if(!predicted){
      host.append(node('p',chair?'Enter the measured seat width in the camera settings and refit to check other dimensions.':'Set the measured height and refit to compare the model with a ruler.'));
      return;
    }
    const controls=chair?['seatWidth','width']:['height',...(r.manualDepth||p.objectDepth?['depth']:[])];
    const values={},notes={},fields=node('div');fields.className='project-fields';
    function field(title,key,value,min){
      const label=node('label',title),input=node('input');
      input.type='number';input.step='any';input.min=min;input.placeholder='mm';
      input.value=value??'';input.dataset.measure=key;
      values[key]=input;notes[key]=node('small');
      label.append(input,notes[key]);fields.append(label);
    }
    host.append(node('p','Check lengths you did not use to set the scale or shape. Signed error is model minus measurement. All lengths in mm.'),fields);
    for(const [k,v] of Object.entries(predicted)){
      const label=labels[k]+' · '+v.toFixed(1);
      if(controls.includes(k))fields.append(node('p',label+' · reference'));
      else field(label,k,r.dimensions?.rows.find(x=>x.name===k)?.measured,.000001);
    }
    field('Allowed error ±','tolerance',r.dimensions?.tolerance??5,0);
    values.tolerance.required=true;
    const output=node('p');output.setAttribute('role','status');host.append(output);
    const draw=report=>{
      const state=report?.status??'unverified';
      const text=state==='pass'?'Within tolerance':state==='review'?'Check measurements':'No independent lengths checked';
      summary.textContent='Physical measurements · '+text;
      summary.dataset.level=output.dataset.level=state==='review'?'warning':'';
      output.textContent=report?.count?text+' · '+report.count+' checked · mean absolute error '+report.mae.toFixed(2)+' mm · maximum '+report.maxError.toFixed(2)+' mm':text;
      for(const row of report?.rows||[])if(notes[row.name]){
        notes[row.name].textContent=row.role==='check'?(row.error>0?'+':'')+row.error.toFixed(2)+' mm ('+row.percent.toFixed(1)+'%)':'';
        values[row.name].dataset.level=row.pass===false?'warning':'';
      }
    };
    draw(r.dimensions);
    fields.onchange=()=>{
      const actual={};
      for(const [k,el] of Object.entries(values)){
        if(!el.reportValidity()){output.textContent='Correct this entry. Previous checks still apply.';return}
        if(el.value)actual[k]=el.valueAsNumber;
      }
      const report=compare(predicted,controls,actual,actual.tolerance);
      r.dimensions=report;
      if(!chair&&report.status==='review')r.approved=false;
      draw(report);refresh?.();FitLabObjectProject.save(p);
    };
  }
  root.FitDimensions={compare,size,mount,eligible};
})(globalThis);
