(() => {
  'use strict';
  const chair=FitLabChair,$=id=>document.getElementById('grammar'+id);
  // Read the emitted chair dialect as data, never JavaScript or HTML.
  function parse(text){
    if(text.length>120000)throw Error('Limit the source to 120,000 characters.');
    const scanner=/#.*|->|[A-Za-z_][A-Za-z_0-9]*|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\S/g;
    let token;
    function advance(){
      do{token=scanner.exec(text)}while(token?.[0].startsWith('#'));
    }
    function fail(message){
      const line=text.slice(0,token?.index??text.length).split('\n').length;
      throw Error('Line '+line+' · '+message);
    }
    function read(words){
      for(const word of words.split(' ')){
        if(token?.[0]!==word)fail('Expected '+word+' here.');
        advance();
      }
    }
    function number(lo=-100,hi=100){
      const n=Number(token?.[0]);
      if(!Number.isFinite(n)||n<lo||n>hi)fail('Enter a number from '+lo+' to '+hi+'.');
      advance();return n;
    }
    advance();
    read('Start -> Chair Chair -> Light ( FitKey type ( Directional ) direction (');
    const direction=[number(),number(),number()];
    if(Math.hypot(...direction)<1e-7)fail('Give the light a direction.');
    read(')');
    // screen-array rewrites an optimized lux attribute at the end of the light.
    let lux,shadow;
    for(let i=0;i<2;i++){
      if(token?.[0]==='lux'&&lux===undefined){
        read('lux (');lux=number(0,100000);read(')');
      }else if(token?.[0]==='shadow'&&shadow===undefined){
        read('shadow (');shadow=token?.[0]==='on';
        read((shadow?'on':'off')+' )');
      }else fail('Use exactly one lux value and one shadow setting.');
    }
    read(')');
    const names=['Seat','Back','Leg1','Leg2','Leg3','Leg4'];
    const wrappers=['SeatSupport','Backrest','LegFL','LegFR','LegRL','LegRR'];
    const owner=(id,kind)=>'Object ( id ( '+id+' ) name ( '+id+' ) class ( '+kind+' ) taxonomy ( Furniture Chair ) )';
    read('[');
    const assembly=token?.[0]==='Object';
    if(assembly)read(owner('Chair','ChairAssembly')+' [ [');
    for(const [i,name] of (assembly?wrappers:names).entries())read((i?'[ ':'')+name+' ]');
    if(assembly)read('] ]');
    const shapes=names.map(name=>{
      read(name+' -> [ T (');
      const centre=[number(),number(),number()];
      read(') A (');const angle=number(-360,360);
      read('0 ) ! I ( Loft (');
      const sections=[];
      while(token?.[0]==='section'){
        if(sections.length>=32)fail('Use at most 32 sections per part.');
        read('section (');const depth=number();
        if(depth<=sections.at(-1)?.depth)fail('Section depth must increase.');
        read('Polygon');
        const polygon=[];
        while(token?.[0]!==')'){
          if(polygon.length>=64)fail('Limit a section to 64 vertices.');
          polygon.push([number(),number()]);
        }
        if(polygon.length<3||(sections.length&&polygon.length!==sections[0].polygon.length))
          fail('Use matching rings of at least three XY pairs.');
        for(const [i,[x,y]] of polygon.entries()){
          const [u,v]=polygon[(i+1)%polygon.length];
          if(Math.hypot(x-u,y-v)<1e-8||polygon.some(([a,b])=>(u-x)*(b-y)-(v-y)*(a-x)<-1e-11))
            fail('Use convex, counterclockwise sections without duplicate neighbours.');
        }
        if(Math.abs(polygon.reduce((sum,[x,y],i)=>{
          const [a,b]=polygon[(i+1)%polygon.length];return sum+x*b-a*y;
        },0))<1e-12)fail('Empty polygon.');
        read(')');sections.push({depth,polygon});
      }
      if(sections.length<2)fail('Each loft needs at least two sections.');
      read('cap ( all ) ) material ( brownwalnutwood ) 1 1 ) ]');
      return {centre,angle,sections};
    });
    const paths={},radii={},needed=new Set();
    if(assembly){
      for(const [i,id] of wrappers.entries()){
        read(id+' -> [ '+owner(id,'ChairPart')+' [ [ '+names[i]+' ]');
        while(token?.[0]==='['){
          read('[');
          const key=token?.[0];
          if(!key?.startsWith('Edge'+names[i])||needed.has(key)||needed.size>=64)
            fail('Expected a unique edge belonging to '+names[i]+'.');
          needed.add(key);read(key+' ( 1 ) ]');
        }
        read('] ]');
      }
      while(needed.size){
        const key=token?.[0];
        if(!needed.delete(key))fail('Expected a referenced Bézier rule.');
        read(key+' ( bezier ) -> [ ! I ( SweepDisk ( curve ( bezier');
        const points=Array.from({length:4},()=>[number(),number(),number()]);
        if(Math.hypot(...points[3].map((x,i)=>x-points[0][i]))<1e-8)fail('Separate the sweep endpoints.');
        read(') radius (');radii[key]=number(1e-8,1);
        read(') longitudinalSegments ( 32 ) radialSegments ( 8 ) up (');
        read(token?.[0]==='1'?'1 0 0':'0 1 0');
        read(') cap ( all ) ) material ( oatmealbeigeroughcloth ) 1 1 ) ]');
        paths[key]=points;
      }
    }
    if(token)fail('Unexpected content after the chair rules.');
    const [x,y,z]=direction;
    return {mesh:chair.volumeGeometry(shapes),paths,radii,light:{
      keyAz:Math.atan2(-x,-z)*180/Math.PI,keyEl:Math.asin(-y/Math.hypot(x,y,z))*180/Math.PI,
      key:Math.min(10,lux/320),shadow:shadow?'soft':'off'}};
  }
  function open({project:p,result:r,save,exportArtifact,motionOptions,point,done}){
    const dlg=$('Dialog'),area=$('Text'),source=r?.params||p.params,base=r?.id??null;
    const width=p.scaleMM?p.scaleMM/1000:null;
    const light=chair.auditLight(r);
    const generate=params=>chair.grammar(params,width?width/params.width:1,light);
    const curves=r&&r===p.accepted?window.FitLabSavedCurves?.(p):null;
    const fitted=chair.grammar(source,r?.scale??(width?width/source.width:1),light);
    const original=curves?.after?chair.applyLight(curves.after,light):fitted;
    const draft=p.grammarDraft,matching=draft&&draft.base===base;
    const fields=$('Fields');
    let saved=matching?draft.text:original;
    area.value=saved;area.scrollTop=area.scrollLeft=0;
    $('Source').textContent=(r?(r.number?'Revision '+r.number:'Fit candidate'):'Chair template')+
      ' · Fit Lab six-part loft syntax. Studio uses preview finishes and approximate lighting. Edits stay separate from fit scores.';
    const restore=document.createElement('button');
    if(draft&&!matching){
      restore.textContent='Load older draft';
      restore.onclick=()=>replaceSource(draft.text);
      $('Source').append(' ',restore);
    }
    if(curves&&matching){
      const load=document.createElement('button');
      load.textContent='Load saved curves';load.onclick=()=>replaceSource(original);
      $('Source').append(' ',load);
    }
    function message(text,invalid=false){
      $('Status').classList.toggle('invalid',invalid);$('Status').textContent=text;
    }
    let audit=0;
    async function rescore(mesh,seq){
      if(!r?.scores?.length)return;
      const measured=[];
      for(const score of r.scores){
        const v=r.views.find(v=>v.id===score.id);
        const cam=r.poses[score.id];
        if(!v||!cam)continue;
        const image=await FitLabObjectProject.loadImage(v.url);
        const h=104,w=Math.max(32,Math.min(176,Math.round(h*image.naturalWidth/image.naturalHeight)));
        const mask=await FitLabObjectProject.mask(v,image,w,h);
        if(seq!==audit)return;
        if(mask.target)measured.push({...score,iou:chair.score(chair.raster(mesh,cam,r.fov,w,h).ids,mask.target,mask.excluded).iou});
      }
      if(seq===audit&&measured.length)$('Projection').textContent='Edited base · '+FitEvidence.rows(FitEvidence.summary(measured))+' · sweeps excluded';
    }
    function validate(){
      const seq=++audit;
      $('Projection').textContent='Unverified draft';
      try{
        const data=parse(area.value);
        const count=Object.keys(data.paths).length;
        setTimeout(()=>{if(seq===audit)rescore(data.mesh,seq).catch(()=>{})},200);
        $('OBJ').textContent=count?'Base OBJ':'OBJ';
        message('6 parts · '+count+' Bézier sweeps · '+data.mesh.triangles.length+' base triangles · '+(saved!==area.value?'Unsaved edits':'Ready'));
        return data;
      }catch(error){message(error.message,true);return null}
    }
    function replaceSource(text){
      if(area.value!==saved&&!confirm('Replace the unsaved source?'))return;
      area.value=text;validate();
    }
    function editDimensions(){
      fields.replaceChildren();
      for(const [key,[min,max]] of Object.entries(chair.ranges)){
        const label=document.createElement('label'),input=document.createElement('input');
        label.textContent=key.replace(/[A-Z]/g,c=>' '+c.toLowerCase());
        Object.assign(input,{type:'number',name:key,min,max,step:'any',value:Number(source[key].toFixed(6)),required:true});
        label.append(input);fields.append(label);
      }
    }
    editDimensions();$('Dimensions').open=false;
    $('Build').onclick=()=>{
      const params={};
      for(const el of fields.querySelectorAll('input')){
        if(!el.reportValidity())return;
        params[el.name]=el.valueAsNumber;
      }
      if(area.value.includes('SweepDisk')&&!confirm('Regenerating the base chair removes trim from the editor. Saved curve evidence stays available.'))return;
      replaceSource(generate(params));
    };
    $('Reset').onclick=()=>{replaceSource(original);editDimensions()};
    area.oninput=validate;
    $('Save').onclick=async()=>{
      if(!validate())return;
      if(p.grammarDraft&&p.grammarDraft.base!==base&&!confirm('Replace the older draft?'))return;
      const previous=p.grammarDraft,next={base,text:area.value};
      p.grammarDraft=next;
      if(!await save()){
        if(p.grammarDraft===next)p.grammarDraft=previous;
        message('Storage full. Export the P3D file to keep your edits.',true);return;
      }
      saved=next.text;
      if(area.value===saved)message('Draft saved on this device.');else validate();
    };
    function preview(openMotion){
      const data=validate();if(!data)return;
      point(openMotion?4:3);
      FitLabStudio({name:p.name+' · grammar',...data,views:[],...motionOptions(),openMotion,onExit:()=>point(3)});
    }
    $('Render').onclick=()=>preview(false);
    $('Animate').onclick=()=>preview(true);
    $('Download').onclick=()=>{if(validate())exportArtifact({name:'chair-draft.p3d',data:area.value,type:'text/plain'})};
    $('OBJ').onclick=()=>{const data=validate();if(data)exportArtifact({name:'chair-draft.obj',data:chair.obj(data.mesh),type:'text/plain'})};
    $('Close').onclick=()=>{if(area.value===saved||confirm('Discard unsaved grammar edits?'))dlg.close()};
    dlg.oncancel=e=>{e.preventDefault();$('Close').click()};
    dlg.onclose=done;
    validate();dlg.showModal();
  }
  window.FitLabGrammar={parse,open};
})();
