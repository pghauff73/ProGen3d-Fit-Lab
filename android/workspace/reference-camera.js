// Reference square on the ground. Use image-height units and a centred pinhole.
// Corner order in object coordinates is front left, front right, rear right, rear left.
((root)=>{
  'use strict';
  const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const times=(a,k)=>a.map(x=>x*k);
  const add=(a,b)=>a.map((v,i)=>v+b[i]);
  const unit=a=>times(a,1/Math.hypot(...a));
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
  function homography(v){
    if(v.corners?.length!==4)throw Error('Mark all four reference corners in '+v.name+'.');
    const p=v.corners.map(([x,y])=>[(x-.5)*v.w/v.h,y-.5]);
    const signs=p.map(([x,y],i)=>{
      const [a,b]=p[(i+1)%4],[c,d]=p[(i+2)%4];return (a-x)*(d-y)-(b-y)*(c-x);
    });
    if(!signs.every(k=>k<-.001))throw Error('Check the corner order and square size in '+v.name+'.');
    const [[x,y],[a,b],[c,d],[s,t]]=p;
    const denom=(a-c)*(t-d)-(s-c)*(b-d),dx=x-a+c-s,dy=y-b+d-t;
    const g=(dx*(t-d)-dy*(s-c))/denom,h=((a-c)*dy-(b-d)*dx)/denom;
    const u=[a*(1+g)-x,b*(1+g)-y,g],z=[s*(1+h)-x,t*(1+h)-y,h];
    // u and z must be perpendicular and have the same length after K^-1.
    const equations=[[g*h,-dot(u,z)+g*h],[g*g-h*h,dot(z,z)-h*h-dot(u,u)+g*g]];
    return {u,z,t:[x,y,1],equations,p};
  }
  function calibrate(views,side,manual,robust=true){
    if(!(side>0&&side<=8))throw Error('Enter square side divided by object height, up to 8.');
    const fits=views.filter(v=>v.role==='fit'),maps=fits.map(homography);
    if(fits.length<2)throw Error('Use at least two fitting views for square calibration.');
    let num=0,den=0;
    for(const m of maps)for(const [a,b] of m.equations){num+=a*b;den+=a*a}
    // Bound the leverage of an inaccurately picked square. Each camera
    // gets one residual for its two metric constraints, including both axes.
    if(robust&&!manual&&maps.length>=4&&den>1e-9){
      const median=v=>v.sort((a,b)=>a-b)[Math.floor(v.length/2)];
      const rows=maps.map(m=>{
        const [[a,b],[c,d]]=m.equations;
        const D=4*a*a+c*c;
        return {D,N:4*a*b+c*d,a,b,c,d};
      });
      const gauge=median(rows.map(r=>r.D));
      let q=median(rows.filter(r=>r.D>1e-10).map(r=>r.N/r.D));
      for(let i=0;i<5&&q>0&&gauge>1e-9;i++){
        for(const r of rows)r.error=Math.hypot(2*(r.a*q-r.b),r.c*q-r.d);
        const scale=Math.max(1e-10,median(rows.map(r=>r.error))*1.6);
        num=den=0;
        for(const r of rows){
          const wt=1/(1+(r.error/scale)**2)/Math.max(gauge,r.D);
          num+=wt*r.N;den+=wt*r.D;
        }
        q=num/den;
      }
    }
    const f=manual? .5/Math.tan(manual*Math.PI/360):den>1e-9?Math.sqrt(num/den):NaN;
    const fov=2*Math.atan(.5/f)*180/Math.PI;
    if(!(fov>=12&&fov<=125))throw Error('Lens estimate is unstable. Include an oblique view or enter vertical FOV.');
    return {side,fov,f};
  }
  function pose(v,cal){
    const {side,f}=cal,m=homography(v),back=([x,y,w])=>[x/f,y/f,w];
    const a=back(m.u),b=back(m.z),length=(Math.hypot(...a)+Math.hypot(...b))/2;
    const u=unit(a),z=unit(add(b,times(u,-dot(u,b)))),up=cross(u,z);
    const centre=add(times(back(m.t),side/length),times(add(u,z),side/2));
    const view={u,z,up,centre,f,w:v.w,h:v.h};
    const project=projector(view);
    let sum=0;
    for(const [i,[x,y]] of m.p.entries()){
      const pos=project([(i===0||i===3?-1:1)*side/2,0,(i<2?1:-1)*side/2]);
      sum+=(pos.x-v.w/2-x*v.h)**2+(pos.y-v.h/2-y*v.h)**2;
    }
    const rms=Math.sqrt(sum/4);
    if(!Number.isFinite(rms)||rms>v.h*.035||centre[2]<=0)throw Error('Square mismatch in '+v.name+'. Recheck corners and lens.');
    const yaw=Math.atan2(-dot(centre,u),dot(centre,z))*180/Math.PI;
    return {...view,rms,yaw};
  }
  function projector({u,z,up,centre,f,w,h}){
    return ([x,y,d])=>{
      const depth=centre[2]+u[2]*x+up[2]*y-z[2]*d;
      return {x:w/2+h*f*(centre[0]+u[0]*x+up[0]*y-z[0]*d)/depth,
              y:h/2+h*f*(centre[1]+u[1]*x+up[1]*y-z[1]*d)/depth,depth};
    };
  }
  function hull(points){
    const turn=([a,b],[c,d],[x,y])=>(c-a)*(y-b)-(d-b)*(x-a);
    function half(arr){
      const out=[];
      for(const p of arr){
        while(out.length>=2&&turn(out.at(-2),out.at(-1),p)<1e-8)out.pop();
        out.push(p);
      }
      return out.slice(0,-1);
    }
    points.sort(([x,y],[a,b])=>x-a||y-b);
    return half(points).concat(half(points.reverse()));
  }
  // Approximate each horizontal layer by its convex envelope. Limit the number of
  // polygon vertices by dropping the least significant triangle at each step.
  function carve(views,side,n){
    const cams=views.filter(v=>v.role==='fit').map(v=>({...v,project:projector(v.pose)}));
    if(cams.length<2)throw Error('Need two fitting views.');
    const pieces=[],round=v=>+v.toFixed(6),step=side/Math.max(64,n);
    for(let j=0;j<n;j++){
      const y=(j+.5)/n,points=[];
      for(let i=0;i<Math.max(64,n);i++){
        const x=(i+.5)*step-side/2;
        let lo,hi;
        for(let k=0;k<Math.max(64,n);k++){
          const d=(k+.5)*step-side/2;
          if(!cams.every(v=>{
            const q=v.project([x,y,d]);
            return q.depth>0&&q.x>=0&&q.x<v.w&&q.y>=0&&q.y<v.h&&v.mask[Math.floor(q.y)*v.w+Math.floor(q.x)];
          }))continue;
          lo??=d;hi=d;
        }
        if(lo==null)continue;
        for(const xx of [x-step/2,x+step/2])for(const zz of [lo-step/2,hi+step/2])points.push([xx,zz]);
      }
      let poly=hull(points);
      if(poly.length<3)continue;
      while(poly.length>28){
        let at=0,min=Infinity;
        for(let i=0;i<poly.length;i++){
          const [x,y]=poly[i],[a,b]=poly.at(i-1),[u,v]=poly[(i+1)%poly.length];
          const delta=Math.abs((x-a)*(v-b)-(y-b)*(u-a));
          if(delta<min){min=delta;at=i}
        }
        poly.splice(at,1);
      }
      const polygon=poly.map(p=>p.map(round)),last=pieces.at(-1),low=round(j/n),high=round((j+1)/n);
      if(last?.high===low&&JSON.stringify(last.polygon)===JSON.stringify(polygon))last.high=high;
      else pieces.push({low,high,polygon});
    }
    if(!pieces.length)throw Error('No common volume. Verify the square, object height and outlines.');
    return pieces;
  }
  function score(pieces,v){
    const ids=FitLabChair.raster(FitLabObject.mesh(pieces),null,0,v.w,v.h,false,projector(v.pose)).ids;
    return {id:v.id,angle:v.pose.yaw,iou:FitLabChair.score(ids,v.mask).iou,mask:ids};
  }
  root.FitReference={calibrate,pose,projector,carve,score};
})(globalThis);
