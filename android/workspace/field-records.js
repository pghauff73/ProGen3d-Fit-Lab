/* Only measurement data crosses the project boundary. Images stay in the local photo store. */
((root)=>{
  'use strict';
  const version='fitlab-pixel-field/v1';
  const sizes=[3,5,7,9,13,17];
  const methods=['sum','difference','area_sum','area_y_minus_x','area_median_sum','signed_x_mean','signed_x_median','x','y','radial'];
  function requireValue(ok){if(!ok)throw Error('Invalid or incompatible Pixel Field data.');}
  function numeric(n,min=-1e9,max=1e9){
    requireValue(Number.isFinite(n)&&n>=min&&n<=max);
    return n;
  }
  function index(n,lo,hi){requireValue(Number.isInteger(n));return numeric(n,lo,hi)}
  function settings(a){
    requireValue(Array.isArray(a)&&a.length===13&&methods.includes(a[0]));
    for(const i of [1,2,3,5])requireValue(typeof a[i]==='boolean');
    requireValue(['2','3'].includes(a[6]));
    for(const i of [7,8,9])requireValue(['1','-1'].includes(a[i]));
    for(const i of [4,10,11,12]){
      requireValue(typeof a[i]==='string' && a[i].length<=32);
      numeric(Number(a[i]));
    }
    return [...a];
  }
  function source(view){
    const swap=view.orientation>=5 && view.orientation<=8;
    return {id:view.id,hash:view.originalHash||null,
      width:swap?view.sourceHeight:view.sourceWidth,height:swap?view.sourceWidth:view.sourceHeight};
  }
  function parse(record,view){
    const s=source(view);
    requireValue(record?.version===version && record.source?.id===s.id && record.source.hash===s.hash &&
      record.source.width===s.width && record.source.height===s.height);
    index(s.width,1,100000);index(s.height,1,100000);
    function grid(p){
      requireValue(sizes.includes(p?.size));
      return {x:numeric(p.x,0,s.width-1),y:numeric(p.y,0,s.height-1),angle:numeric(p.angle),size:p.size,settings:settings(p.settings)};
    }
    requireValue(Array.isArray(record.trace)&&record.trace.length<=4096);
    const trace=record.trace.map((p,i)=>{
      const q=grid(p);
      for(const k of ['tx','ty','z','dz','rms','lateral','stride','offset','tilt','flatRms','straightRms','radius']){
        if(p[k]!=null)q[k]=numeric(p[k]);
      }
      requireValue(Math.abs(Math.hypot(q.tx,q.ty)-1)<1e-4 && q.rms>=0 && Number.isFinite(q.z) && Number.isFinite(q.dz));
      return {...q,parent:index(p.parent,-1,i-1),support:index(p.support,1,64),guarded:!!p.guarded,autoRadius:!!p.autoRadius,radius:q.radius??null};
    });
    return {version,source:s,revision:index(record.revision,0,1e9),grid:grid(record.grid),trace,
      active:index(record.active,-1,trace.length-1),autoRadius:!!record.autoRadius,
      bottom:record.bottom==='plane'?'plane':'quadratic',surface:record.surface==='curved'?'curved':'transformed'};
  }
  function pack(project){
    return {version,views:project.views.filter(v=>v.pixelField).map(v=>parse(v.pixelField,v))};
  }
  function restore(project,json){
    requireValue(typeof json==='string'&&json.length<=8_000_000);
    const data=JSON.parse(json);
    requireValue(data?.version===version&&Array.isArray(data.views)&&data.views.length>0&&data.views.length<=project.views.length);
    const edits=new Map();
    for(const record of data.views){
      const v=project.views.find(p=>p.id===record?.source?.id);
      requireValue(v&&!edits.has(v.id));
      const next=parse(record,v);
      next.revision=(v.pixelField?.revision||0)+1;
      edits.set(v.id,next);
    }
    // Validate the entire file before replacing any records.
    return project.views.map(v=>edits.has(v.id)?{...v,pixelField:edits.get(v.id)}:v);
  }
  root.FitLabFields={version,parse,pack,restore,source};
})(globalThis);
