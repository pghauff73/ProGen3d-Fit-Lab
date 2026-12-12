/* Shared model for browser, worker, WebGL, OBJ and the P3D grammar. */
((scope) => {
  'use strict';
  const defaults = Object.freeze({
    width:.48, depth:.46, seatHeight:.46, thickness:.045, backWidth:.42, backHeight:.40,
    backTilt:-9, legWidth:.043, insetX:.055, insetZ:.06, rake:.025, taper:.7
  });
  const ranges = Object.freeze({
    width:[.3,.7,.05], depth:[.3,.7,.05], seatHeight:[.32,.65,.035], thickness:[.025,.09,.018],
    backWidth:[.28,.67,.05], backHeight:[.24,.63,.045], backTilt:[-26,7,6], legWidth:[.025,.085,.012],
    insetX:[.025,.12,.022], insetZ:[.03,.13,.024], rake:[0,.09,.018], taper:[.35,1,.15]
  });
  const radians = n => n*Math.PI/180;
  const difference = (a,b) => a.map((x,i)=>x-b[i]);
  const dot = (a,b) => a.reduce((sum,x,i)=>sum+x*b[i],0);
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit = v => v.map(x=>x/(Math.hypot(...v)||1));
  const limit = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
  const parts = ['Seat','Back','Front left leg','Front right leg','Rear left leg','Rear right leg'];
  const presetYaw = [0,-38,-90,-145,180,44];
  function parameters(input={}) {
    const result={...defaults};
    for(const [name,[low,high]] of Object.entries(ranges)){
      if(Number.isFinite(input[name]))result[name]=limit(input[name],low,high);
    }
    return result;
  }
  function rounded(width,height,r) {
    const points=[];
    const centres=[[width/2-r,height/2-r],[-width/2+r,height/2-r],[-width/2+r,-height/2+r],[width/2-r,-height/2+r]];
    for(let corner=0;corner<4;corner++)for(let step=0;step<=3;step++){
      const angle=(corner+step/3)*Math.PI/2;
      points.push([centres[corner][0]+r*Math.cos(angle),centres[corner][1]+r*Math.sin(angle)]);
    }
    return points;
  }
  function cushion(width,height,thick) {
    return [[-.5,.94],[-.30,1],[.30,1],[.5,.94]].map(([depth,scale])=>({
      depth:depth*thick, polygon:rounded(width*scale,height*scale,Math.min(width,height)*.105)
    }));
  }
  function volumes(input) {
    const p=parameters(input), z=-p.depth/2+p.thickness*.55;
    const result=[
      {name:'Seat',centre:[0,p.seatHeight,0],angle:-90,sections:cushion(p.width,p.depth,p.thickness)},
      {name:'Back',centre:[0,p.seatHeight+p.backHeight/2+.005,z],angle:p.backTilt,
        sections:cushion(p.backWidth,p.backHeight,p.thickness*.72)}
    ];
    for(const [i,[sx,sz]] of [[-1,1],[1,1],[-1,-1],[1,-1]].entries()){
      const section=(depth,r,dx,dz)=>({depth,polygon:[[-r,-r],[r,-r],[r,r],[-r,r]].map(([x,v])=>[x+dx,v-dz])});
      result.push({name:'Leg'+(i+1),centre:[sx*(p.width/2-p.insetX),0,sz*(p.depth/2-p.insetZ)],angle:-90,
        sections:[section(0,p.legWidth*p.taper/2,sx*p.rake,sz*p.rake),section(p.seatHeight-p.thickness*.32,p.legWidth/2,0,0)]});
    }
    return result;
  }
  function geometry(input, scale=1) {
    return volumeGeometry(volumes(input),scale);
  }
  function volumeGeometry(shapes,scale=1){
    const vertices=[], triangles=[];
    for(const [part, volume] of shapes.entries()){
      const theta=radians(volume.angle), c=Math.cos(theta), s=Math.sin(theta);
      const rings=volume.sections.map(({depth,polygon})=>polygon.map(([u,v])=>{
        const p=[u,v*c-depth*s,v*s+depth*c].map((x,i)=>(x+volume.centre[i])*scale);
        return vertices.push(p)-1;
      }));
      const centre=[0,0,0];
      for(const i of rings.flat())for(let axis=0;axis<3;axis++)centre[axis]+=vertices[i][axis]/(rings.length*rings[0].length);
      function face(a,b,cIndex) {
        const x=vertices[a],y=vertices[b],z=vertices[cIndex];
        if(dot(cross(difference(y,x),difference(z,x)),difference(x,centre))<0){
          triangles.push({v:[a,cIndex,b],part});
        }else triangles.push({v:[a,b,cIndex],part});
      }
      for(let k=1;k<rings.length;k++){
        const low=rings[k-1],high=rings[k];
        for(let i=0;i<low.length;i++){
          const j=(i+1)%low.length;
          face(low[i],low[j],high[j]);face(low[i],high[j],high[i]);
        }
      }
      for(const ring of [rings[0],rings.at(-1)])for(let i=1;i<ring.length-1;i++)face(ring[0],ring[i],ring[i+1]);
    }
    return {vertices,triangles};
  }
  const format=value=>Number(value.toFixed(7)).toString();
  function grammar(input,scale=1,light='Light(FitKey type(Directional) direction(.4 -.7 -1) lux(800) shadow(off))'){
    const owners=['SeatSupport','Backrest','LegFL','LegFR','LegRL','LegRR'];
    const v=volumes(input),lines=['# Fit Lab 0.4 · Y up, front +Z','Start -> Chair','Chair ->', '  '+light,
      '  [ Object(id(Chair) name(Chair) class(ChairAssembly) taxonomy(Furniture Chair)) [ '+
      owners.map(id=>'[ '+id+' ]').join(' ')+' ] ]'];
    for(const part of v){
      lines.push(part.name+' -> [ T('+part.centre.map(x=>format(x*scale)).join(' ')+') A('+format(part.angle)+' 0) !I(Loft(');
      for(const section of part.sections){
        lines.push('    section('+format(section.depth*scale)+' Polygon '+section.polygon.flat().map(x=>format(x*scale)).join(' ')+')');
      }
      lines.push('    cap(all)) material(brownwalnutwood) 1 1) ]');
    }
    owners.forEach((id,i)=>lines.push(id+' -> [ Object(id('+id+') name('+id+') class(ChairPart) taxonomy(Furniture Chair)) [ [ '+v[i].name+' ] ] ]'));
    return lines.join('\n')+'\n';
  }
  function auditLight(result){
    return result?.nativeGrammar?.split(/\r?\n/).map(line=>line.trim()).find(line=>line.startsWith('Start -> Light('))
      ?.slice('Start -> '.length);
  }
  function applyLight(source,light){
    return light?source.replace(/^  Light\(FitKey .*$/m,()=>'  '+light):source;
  }
  function obj(mesh){
    const lines=['# Fit Lab 0.4 · Y up, front +Z',...mesh.vertices.map(v=>'v '+v.map(format).join(' '))];
    let part=-1;
    for(const face of mesh.triangles){
      if(face.part!==part){part=face.part;lines.push('g '+parts[part].replaceAll(' ','_'));}
      lines.push('f '+face.v.map(i=>i+1).join(' '));
    }
    return lines.join('\n')+'\n';
  }
  function cameraFromOrbit(orbit,scale=1){
    const yaw=radians(orbit.yaw),pitch=radians(orbit.pitch),d=orbit.distance*scale;
    // Translate the optical axis along camera right when the subject is off-centre.
    const shift=(orbit.shift||0)*scale;
    const lookat=[Math.cos(yaw)*shift,orbit.target*scale,-Math.sin(yaw)*shift];
    const eye=[lookat[0]+Math.sin(yaw)*Math.cos(pitch)*d,lookat[1]+Math.sin(pitch)*d,lookat[2]+Math.cos(yaw)*Math.cos(pitch)*d];
    return {eye,lookat};
  }
  function makeProjector(camera,fov,width,height){
    const forward=unit(difference(camera.lookat,camera.eye));
    const right=unit(cross(forward,Math.abs(forward[1])>.9999?[0,0,1]:[0,1,0]));
    const up=cross(right,forward),focal=height/(2*Math.tan(radians(fov)/2));
    return point=>{
      const relative=difference(point,camera.eye),depth=dot(relative,forward);
      return {x:width/2+focal*dot(relative,right)/depth,y:height/2-focal*dot(relative,up)/depth,depth};
    };
  }
  function raster(mesh,camera,fov,width,height,detail=false,customProject){
    const project=customProject||makeProjector(camera,fov,width,height), projected=mesh.vertices.map(project);
    const ids=new Uint8Array(width*height),depth=detail?new Float32Array(width*height).fill(Infinity):null;
    const normals=detail?new Float32Array(width*height*3):null;
    for(const {v,part} of mesh.triangles){
      const [a,b,c]=v.map(i=>projected[i]);
      if(Math.min(a.depth,b.depth,c.depth)<.001)continue;
      const denominator=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);
      if(Math.abs(denominator)<1e-10)continue;
      const left=Math.max(0,Math.floor(Math.min(a.x,b.x,c.x))),right=Math.min(width,Math.ceil(Math.max(a.x,b.x,c.x)));
      const top=Math.max(0,Math.floor(Math.min(a.y,b.y,c.y))),bottom=Math.min(height,Math.ceil(Math.max(a.y,b.y,c.y)));
      const normal=detail?unit(cross(difference(mesh.vertices[v[1]],mesh.vertices[v[0]]),difference(mesh.vertices[v[2]],mesh.vertices[v[0]]))):null;
      for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
        const u=((b.y-c.y)*(x+.5-c.x)+(c.x-b.x)*(y+.5-c.y))/denominator;
        const w=((c.y-a.y)*(x+.5-c.x)+(a.x-c.x)*(y+.5-c.y))/denominator;
        const k=1-u-w;
        if(u<0||w<0||k<0)continue;
        const i=y*width+x;
        if(detail){
          const z=1/(u/a.depth+w/b.depth+k/c.depth);
          if(z>=depth[i])continue;
          depth[i]=z;normals.set(normal,i*3);
        }
        ids[i]=part+1;
      }
    }
    return {ids,normals};
  }
  function mask(outline,width,height){
    const pixels=new Uint8Array(width*height);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      let inside=false;
      const u=(x+.5)/width,v=(y+.5)/height;
      for(let i=0,j=outline.length-1;i<outline.length;j=i++){
        const a=outline[i],b=outline[j];
        if((a.y>v)!==(b.y>v)&&u<(b.x-a.x)*(v-a.y)/(b.y-a.y)+a.x)inside=!inside;
      }
      pixels[y*width+x]=Number(inside);
    }
    return pixels;
  }
  function score(rendered,target,excluded){
    let common=0,union=0,count=0;
    for(let i=0;i<target.length;i++){
      if(excluded?.[i])continue;
      if(target[i])count++;
      if(rendered[i]||target[i])union++;
      if(rendered[i]&&target[i])common++;
    }
    return {iou:union?common/union:null,covered:count?common/count:null,comparedPixels:common};
  }
  function fit(data,progress){
    const {views,scale}=data;
    let fov=data.fov,workingViews=views.map(view=>({...view}));
    const used=workingViews.filter(view=>view.role==='fit');
    if(used.length<2)throw new Error('Trace the chair in at least two Fit photos.');
    if(used.some(v=>!v.target.some((value,i)=>value&&!v.excluded?.[i])))throw new Error('A Fit photo has no usable outline.');
    const steps=[1,.5,.25], iterations=Object.keys(ranges).length*2*steps.length+1;
    const moves=[['yaw',6,-180,180],['pitch',4,-15,80],['distance',.12,.65,6]];
    if(data.reframe)moves.push(['shift',.04,-.6,.6],['target',.05,-.2,1.6]);
    const stepsCamera=data.reframe?[1,.5,.25]:[1,.5];
    const count=iterations+(data.refine?used.length*moves.length*stepsCamera.length*2+4:0);
    let completed=0;
    const examined=()=>progress?.(++completed,count);
    const viewLoss=(mesh,view,angle,pose=view.camera)=>{
      const ids=raster(mesh,pose,angle,view.width,view.height).ids;
      const fitScore=1-score(ids,view.target,view.excluded).iou;
      if(!view.marks?.length)return fitScore;
      const project=makeProjector(pose,angle,view.width,view.height);
      const coordinates=landmarks(mesh);
      const usable=view.marks.filter(mark=>coordinates[mark.key]);
      if(!usable.length)return fitScore;
      const sum=usable.reduce((total,mark)=>{
        const point=project(coordinates[mark.key]);
        return total+Math.hypot(point.x-mark.x*view.width,point.y-mark.y*view.height);
      },0);
      return fitScore+.2*sum/(usable.length*Math.hypot(view.width,view.height));
    };
    const joint=(mesh,angle)=>used.reduce((sum,view)=>sum+viewLoss(mesh,view,angle),0)/used.length;
    const params=parameters(data.parameters),seed=geometry(params,scale);
    if(data.refine){
      for(const view of used){
        let bestOrbit={...view.orbit},bestLoss=viewLoss(seed,view,fov);
        for(const multiplier of stepsCamera)for(const [key,step,low,high] of moves){
          const start=bestOrbit[key]??0;
          for(const sign of [-1,1]){
            const candidate={...bestOrbit,[key]:limit(start+sign*step*multiplier,low,high)};
            const loss=viewLoss(seed,view,fov,cameraFromOrbit(candidate,scale));
            if(loss<bestLoss-1e-10){bestLoss=loss;bestOrbit=candidate;}
            examined();
          }
        }
        view.orbit=bestOrbit;view.camera=cameraFromOrbit(bestOrbit,scale);
      }
      for(const delta of [3,1.5]){
        const start=fov;
        let best=joint(seed,fov);
        for(const sign of [-1,1]){
          const candidate=limit(start+sign*delta,20,75),loss=joint(seed,candidate);
          if(loss<best-1e-10){best=loss;fov=candidate;}
          examined();
        }
      }
    }
    function measure(current){
      const loss=joint(geometry(current,scale),fov);
      examined();
      return {params:current,loss};
    }
    let best=measure(params);
    for(const step of steps)for(const [name,[min,max,delta]] of Object.entries(ranges)){
      const start=best.params;
      for(const direction of [-1,1]){
        const value=limit(start[name]+direction*delta*step,min,max);
        const candidate=measure({...start,[name]:value});
        if(candidate.loss<best.loss-1e-10)best=candidate;
      }
    }
    const mesh=geometry(best.params,scale);
    const scores=workingViews.map(view=>({id:view.id,role:view.role,
      ...score(raster(mesh,view.camera,fov,view.width,view.height).ids,view.target,view.excluded)}));
    return {...best,scores,completed,fov,orbits:Object.fromEntries(workingViews.map(v=>[v.id,v.orbit])),poses:Object.fromEntries(workingViews.map(view=>[view.id,view.camera]))};
  }
  // Recover a camera seed per training view. Never search over a holdout.
  function align(data,params,fov,advance){
    const mesh=geometry(params,data.scale);
    return data.views.map(view=>{
      if(view.role!=='fit')return view;
      const {width:w,height:h,target,excluded}=view;
      let top=h,bottom=-1;
      for(let i=0;i<target.length;i++)if(target[i]&&!excluded?.[i]){
        top=Math.min(top,Math.floor(i/w));bottom=Math.max(bottom,Math.floor(i/w));
      }
      const height=params.seatHeight+params.backHeight;
      const distance=limit(height*h/(Math.max(1,bottom-top+1)*2*Math.tan(radians(fov*.5))),.65,6);
      let orbit=view.orbit,best=-1;
      for(const pitch of [6,24,42])for(let yaw=-180;yaw<180;yaw+=30){
        const candidate={pitch,yaw,distance,target:height/2+(top+bottom+1-h)*height/(2*(bottom-top+1))};
        const camera=cameraFromOrbit(candidate,data.scale);
        const overlap=score(raster(mesh,camera,fov,w,h).ids,target,excluded).iou;
        if(overlap>best){orbit=candidate;best=overlap}
        advance(view.id);
      }
      return {...view,orbit,camera:cameraFromOrbit(orbit,data.scale)};
    });
  }
  function search(data,progress){
    const strategies=['Fixed cameras','Refine cameras and FOV','Wide orbit search','Tall back and lens search','Polish best fit'];
    const attempts=[];
    let best=null,completed=0,bestIndex=-1;
    for(const [i,label] of strategies.entries()){
      let tested=0;
      const report=(fraction,id)=>progress?.(i+fraction,strategies.length,label,id,best?.loss);
      const step=id=>{tested++;if(tested%8===1)report(tested/(36*data.views.filter(v=>v.role==='fit').length)*.35,id)};
      try{
        const sweep=i===2||i===3,polish=i===4&&best;
        const parameters=polish?best.params:i===3?parametersForTall(data.parameters):data.parameters;
        const fov=polish?best.fov:i===3?limit(data.fov+11,20,75):data.fov;
        const views=sweep?align(data,parameters,fov,step):polish?data.views.map(v=>({...v,orbit:best.orbits[v.id],camera:best.poses[v.id]})):data.views;
        let result=fit({...data,views,parameters,fov,refine:i!==0},(n,total)=>{
          tested++;
          if(n===1||n%6===0||n===total)report((sweep?.35:0)+(sweep?.65:1)*n/total);
        });
        // Keep the five user-facing stages. Re-estimate pose on training views only.
        // A narrow initial lens neighborhood can lock dimensions to the wrong depth.
        if(i===3 && best?.loss>.08){
          for(const lens of [30,58,71]){
            const aligned=align(data,parameters,lens,()=>tested++);
            const trial=fit({...data,views:aligned,parameters,fov:lens,refine:true,reframe:true},()=>tested++);
            if(trial.loss<result.loss)result=trial;
          }
        }
        if(polish){
          if(best.loss<result.loss)result=best;
          for(let pass=0;pass<4;pass++){
            const current=result;
            const next=data.views.map(v=>({...v,camera:current.poses[v.id],orbit:current.orbits[v.id]}));
            for(const refine of [false,true]){
              const trial=fit({...data,views:next,parameters:current.params,fov:current.fov,refine,reframe:true},()=>tested++);
              if(trial.loss<result.loss-1e-7)result=trial;
            }
            if(result===current)break;
          }
        }
        if(!Number.isFinite(result.loss))throw Error('No finite objective');
        attempts.push({label,tested,loss:result.loss,fov:result.fov});
        if(!best||result.loss<best.loss){best=result;bestIndex=i}
      }catch(error){attempts.push({label,tested,error:error.message})}
      completed+=tested;
    }
    if(!best)throw Error('All approaches failed. '+attempts[0].error);
    return {...best,completed,attempts,bestIndex};
  }
  function parametersForTall(seed){
    return parameters({...seed,backHeight:.53,depth:.5,legWidth:.037,backTilt:-13});
  }
  function landmarks(mesh){
    const values={};
    for(const part of [2,3,4,5]){
      const points=[...new Set(mesh.triangles.filter(item=>item.part===part).flatMap(item=>item.v))]
        .map(index=>mesh.vertices[index]);
      const bottom=Math.min(...points.map(p=>p[1])), feet=points.filter(p=>p[1]-bottom<1e-6);
      values['Foot '+(part-1)]=feet[0].map((_,axis)=>feet.reduce((sum,p)=>sum+p[axis],0)/feet.length);
    }
    const seat=[...new Set(mesh.triangles.filter(item=>item.part===0).flatMap(item=>item.v))]
      .map(index=>mesh.vertices[index]);
    for(const [label,sign] of [['Seat front left',-1],['Seat front right',1]]){
      values[label]=seat.reduce((best,p)=>p[0]*sign+p[1]+p[2]>best[0]*sign+best[1]+best[2]?p:best);
    }
    return values;
  }
  scope.FitLabChair={defaults,ranges,parts,presetYaw,parameters,geometry,grammar,auditLight,applyLight,obj,cameraFromOrbit,makeProjector,raster,mask,score,fit,search,volumeGeometry,landmarks};
})(globalThis);
