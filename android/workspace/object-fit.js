// Orthographic silhouette intersection. Coordinates are relative to object height.
// Each view constrains x cos(yaw) - z sin(yaw). Each horizontal run contributes
// a strip. Separate strips retain gaps such as handles and gaps between legs.
((scope)=>{
  'use strict';
  const types={auto:'Any object',hull:'Irregular / multi-part',round:'Round / turned',box:'Box / cabinet',flat:'Flat / relief',chair:'Chair · specialist'};
  const labels={square:'Calibrated hull',hull:'Multi-view hull',round:'Turned profile',box:'Solid box',flat:'Shallow relief'};
  const angles=[0,90,180,-90,45,135,-135,-45];
  const number=x=>Number(x.toFixed(6));
  function measure({mask,w,h},angle,id){
    let left=w,right=-1,top=h,bottom=-1;
    for(let k=0;k<mask.length;k++)if(mask[k]){
      const x=k%w,y=Math.floor(k/w);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
    if(right-left<2||bottom-top<2)throw Error('Outline too small. Retake the view closer.');
    const height=bottom-top+1,mid=(left+right+1)/2,a=angle*Math.PI/180;
    return {id,mask,w,h,top,left,bottom,right,mid,height,aspect:(right-left+1)/height,
      c:number(Math.cos(a)),s:number(-Math.sin(a)),angle};
  }
  function runs(view,level){
    const {w,mask,top,left,right,mid,height}=view,y=top+Math.min(height-1,Math.floor(level*height)),out=[];
    for(let x=left;x<=right;x++)if(mask[y*w+x]){
      const begin=x;
      while(x<right&&mask[y*w+x+1])x++;
      out.push([(begin-mid)/height,(x+1-mid)/height]);
    }
    // Collapse minor notches first, bounding worst-case phone memory.
    while(out.length>6){
      let gap=Infinity,index=0;
      for(let i=1;i<out.length;i++)if(out[i][0]-out[i-1][1]<gap){gap=out[i][0]-out[i-1][1];index=i}
      out[index-1][1]=out[index][1];out.splice(index,1);
    }
    return out;
  }
  function clip(poly,c,s,limit){
    const out=[];
    let [x,z]=poly.at(-1),d=x*c+z*s-limit;
    for(const [X,Z] of poly){
      const D=X*c+Z*s-limit;
      if((D<0)!==(d<0)){
        const t=d/(d-D);
        out.push([x+(X-x)*t,z+(Z-z)*t]);
      }
      if(D<0)out.push([X,Z]);
      x=X;z=Z;d=D;
    }
    return out;
  }
  function clean(poly){
    const p=poly.map(pair=>pair.map(number)).filter(([x,z],i,a)=>{
      const q=a.at(i-1);return Math.hypot(x-q[0],z-q[1])>1e-5;
    });
    // Strips sharing an edge can leave duplicate or collinear clipping
    // vertices. ProGen3D rejects even zero-length edges on valid profiles.
    for(let i=0;p.length>=3&&i<p.length;){
      const [x,y]=p[i],[a,b]=p.at(i-1),[u,v]=p[(i+1)%p.length];
      if(Math.abs((x-a)*(v-y)-(y-b)*(u-x))<=1e-7){
        p.splice(i,1);i=0;
      }else i++;
    }
    const area=p.reduce((v,[x,z],i)=>v+x*p.at(i-1)[1]-z*p.at(i-1)[0],0);
    return Math.abs(area)>1e-6?p:null;
  }
  const rectangle=(x,z)=>[[-x,-z],[x,-z],[x,z],[-x,z]];
  function sections(views,method,count,depth){
    const front=views[0].aspect/2;
    const side=views.slice(1).filter(v=>Math.abs(v.s)>.35).sort((a,b)=>Math.abs(b.s)-Math.abs(a.s))[0];
    // A rectangular cross-section projects as W |cos yaw| + D |sin yaw|.
    const sideDepth=side&&method==='box'?Math.max(.001,(side.aspect-2*front*Math.abs(side.c))/Math.abs(side.s)):side?.aspect;
    const d=(depth||sideDepth||front*(method==='flat'?.16:1.35))/2;
    const pieces=[],active=new Map();
    for(let row=0;row<count;row++){
      const level=(row+.5)/count,low=number(1-(row+1)/count),high=number(1-row/count);
      let polys;
      if(method==='round'){
        const rr=views.map(v=>runs(v,level)).filter(a=>a.length).map(a=>(a.at(-1)[1]-a[0][0])/2);
        if(!rr.length)continue;
        const r=rr.reduce((a,b)=>a+b)/rr.length;
        polys=[Array.from({length:24},(_,i)=>[r*Math.cos(i*Math.PI/12),r*Math.sin(i*Math.PI/12)])];
      }else if(method==='box')polys=[rectangle(front,d)];
      else{
        const fullDepth=method==='flat'?(depth||Math.min(.08,.16*front))/2:d;
        polys=[rectangle(front,fullDepth)];
        for(const v of method==='flat'?[views[0]]:views){
          const next=[];
          for(const [lo,hi] of runs(v,level))for(const p of polys){
            const a=clip(p,v.c,v.s,hi);
            if(a.length<3)continue;
            const b=clip(a,-v.c,-v.s,-lo);
            if(b.length>=3)next.push(b);
          }
          polys=next;
          if(polys.length>64)throw Error('Too many separate contours. Use a plain background.');
        }
      }
      for(const poly of polys){
        const polygon=clean(poly);
        if(!polygon)continue;
        const key=JSON.stringify(polygon),previous=active.get(key);
        if(previous?.low===high)previous.low=low;
        else{
          const part={polygon,low,high};pieces.push(part);active.set(key,part);
          if(pieces.length>450)throw Error('Too many profile sections. Isolate one object.');
        }
      }
    }
    if(!pieces.length)throw Error('The views have no shared volume. Check their angles.');
    return pieces;
  }
  function project(pieces,v){
    const {w,h,height,mid,top,c,s}=v,mask=new Uint8Array(w*h);
    let overflow=0;
    for(const {polygon,low,high} of pieces){
      const screen=polygon.map(([x,z])=>mid+height*(c*x+s*z));
      const x0=Math.round(Math.min(...screen)),x1=Math.round(Math.max(...screen));
      for(let y=top+Math.round((1-high)*height);y<top+Math.round((1-low)*height);y++){
        if(y<0||y>=h){overflow+=x1-x0;continue}
        if(x0<0)overflow+=Math.min(x1,0)-x0;
        if(x1>w)overflow+=x1-Math.max(x0,w);
        if(x1>0&&x0<w)mask.fill(1,y*w+Math.max(0,x0),y*w+Math.min(w,x1));
      }
    }
    let both=0,either=overflow;
    for(let k=0;k<mask.length;k++){both+=mask[k]&v.mask[k];either+=mask[k]|v.mask[k]}
    return {id:v.id,angle:v.angle,mask,iou:both/Math.max(1,either)};
  }
  function fit(views,method,count,depth){
    const pieces=sections(views,method,count,depth),scores=views.map(v=>project(pieces,v));
    const mean=scores.reduce((n,s)=>n+s.iou,0)/scores.length;
    return {method,count,pieces,mean,scores,merit:mean-.00008*pieces.length};
  }
  function candidates(type,train=[]){
    const methods=type==='auto'?['box','round','hull','flat']:[type];
    // A native-height pass keeps thin ledges that can fall between levels.
    // Align to the finest source mask. sections() coalesces equal neighbours.
    const rows=Math.min(224,Math.max(0,...train.map(v=>v.height)));
    const levels=rows>72?[24,72,rows]:[24,72];
    return methods.flatMap(m=>(m==='box'?[1]:levels).map(n=>[m,n]));
  }
  function choose(trials){
    const peak=Math.max(...trials.map(t=>t.merit));
    // Preserve generation order for ties between different shape families.
    return trials.filter(t=>t.merit>=peak-.0005)
      .sort((a,b)=>a.pieces.length-b.pieces.length||b.merit-a.merit)[0];
  }
  function grammar(pieces,unit='normalized height 1'){
    const rules=pieces.map(({low,high,polygon},i)=>{
      const polygonText=polygon.flatMap(([x,z])=>[number(x),number(-z)]).join(' ');
      return 'Slice'+i+' -> [ T(0 0 0) A(-90 0) !I(Loft(\n'+[low,high].map(y=>'  section('+number(y)+' Polygon '+polygonText+')').join('\n')+'\n  cap(all)) material(brownwalnutwood) 1 1) ]';
    });
    return ['# Fit Lab · Y up · '+unit,'Start -> ObjectModel','ObjectModel ->',
      '  Light(FitKey type(Directional) direction(.4 -.7 -1) lux(800) shadow(off))',
      '  '+pieces.map((_,i)=>'[ Slice'+i+' ]').join(' '),...rules].join('\n')+'\n';
  }
  function mesh(pieces){
    const m=scope.FitLabChair.volumeGeometry(pieces.map(({low,high,polygon})=>({
      centre:[0,0,0],angle:-90,sections:[low,high].map(depth=>({depth,polygon:polygon.map(([x,z])=>[x,-z])}))
    })));
    for(const t of m.triangles)t.part=0;
    return m;
  }
  function obj(pieces){
    const m=mesh(pieces);
    return ['o ObjectModel',...m.vertices.map(v=>'v '+v.map(number).join(' ')),...m.triangles.map(t=>'f '+t.v.map(i=>i+1).join(' '))].join('\n')+'\n';
  }
  // Only the emitted dialect is executable. Parse numbers as data and require
  // convex profiles so that the cap triangulation agrees with the solid.
  function parse(source){
    if(typeof source!=='string'||source.length>450000)throw Error('The source is too large.');
    const compact=s=>s.split('\n').filter(line=>!line.trim().startsWith('#')).join(' ').replace(/\s+/g,' ').trim();
    const src=compact(source),matches=[...src.matchAll(/section\(([-.\d]+) Polygon ([-.\d ]+)\)/g)];
    if(!matches.length||matches.length%2||matches.length>900)throw Error('Use two polygon sections per slice.');
    const pieces=[];
    for(let i=0;i<matches.length;i+=2){
      const low=Number(matches[i][1]),high=Number(matches[i+1][1]);
      const coords=matches[i][2].split(' ').map(Number);
      if(!(low>=0&&low<high&&high<=1000)||coords.length<6||coords.length%2||coords.length>64||
        coords.some(x=>!Number.isFinite(x)||Math.abs(x)>1000)||matches[i][2]!==matches[i+1][2])throw Error('Invalid bounds or mismatched profiles at Slice'+i/2);
      const polygon=[];
      for(let j=0;j<coords.length;j+=2)polygon.push([coords[j],-coords[j+1]]);
      const p=clean(polygon);
      if(!p||p.length!==polygon.length)throw Error('Degenerate polygon at Slice'+i/2);
      let sign=0;
      for(let k=0;k<p.length;k++){
        const [x,y]=p[k],[a,b]=p.at(k-1);
        for(const [u,v] of p){
          const side=(x-a)*(v-b)-(y-b)*(u-a);
          if(Math.abs(side)<1e-9)continue;
          if(!sign)sign=Math.sign(side);
          if(sign*side<0)throw Error('Keep each slice convex.');
        }
      }
      pieces.push({low,high,polygon});
    }
    if(compact(grammar(pieces))!==src)throw Error('Keep the emitted rules and number format. Use up to six decimal places.');
    return pieces;
  }
  scope.FitLabObject={parse,measure,project,fit,types,labels,angles,candidates,choose,grammar,mesh,obj};
})(globalThis);
