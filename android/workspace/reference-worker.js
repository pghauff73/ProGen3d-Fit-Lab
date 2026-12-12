// Offline progressive CPU integrator. No Three.js, DOM or network dependencies.
// Source coordinates, camera and radiance are copied from the active studio.
'use strict';
function reference(scene,progress){
  const {meshes,sky,lights,camera,width,height,samples,bounces,unit}=scene;
  const pi=Math.PI,tau=2*pi,eps=unit*1e-5;
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
  const add=(a,b,s)=>[a[0]+b[0]*s,a[1]+b[1]*s,a[2]+b[2]*s];
  const mul=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const length=a=>Math.sqrt(dot(a,a));
  const norm=a=>mul(a,1/(length(a)||1));
  const sat=x=>Math.min(1,Math.max(0,x));
  const mix=(a,b,f)=>a+(b-a)*f;
  let seed=scene.seed||72455;
  const rand=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return ((seed>>>0)+.5)/4294967296};
  function around(n,c){
    const x=norm(Math.abs(n[1])<.99?[n[2],0,-n[0]]:[0,-n[2],n[1]]);
    const phi=tau*rand(),s=Math.sqrt(Math.max(0,1-c*c));
    return add(add(mul(n,c),x,s*Math.cos(phi)),cross(n,x),s*Math.sin(phi));
  }

  // Median split BVH, including the tubes swept along the fitted seam paths.
  const triangles=[];
  for(const m of meshes){
    const vec=(a,i)=>[a[i*3],a[i*3+1],a[i*3+2]];
    for(let i=0;i<(m.index?.length??m.p.length/3);i+=3){
      const indices=m.index?[m.index[i],m.index[i+1],m.index[i+2]]:[i,i+1,i+2];
      const p=indices.map(k=>vec(m.p,k)),a=p[0],e=sub(p[1],a),f=sub(p[2],a),g=cross(e,f);
      if(!dot(g,g))continue;
      const mid=[0,1,2].map(j=>(p[0][j]+p[1][j]+p[2][j])/3);
      triangles.push({a,e,f,g:norm(g),mid,p,n:indices.map(k=>vec(m.n,k)),m:m.material});
    }
  }
  function tree(list){
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(const t of list)for(const v of t.p)for(let j=0;j<3;j++){
      lo[j]=Math.min(lo[j],v[j]-eps);hi[j]=Math.max(hi[j],v[j]+eps);
    }
    if(list.length<=5)return {lo,hi,list};
    const span=sub(hi,lo),k=span.indexOf(Math.max(...span)),i=list.length>>1;
    list.sort((a,b)=>a.mid[k]-b.mid[k]);
    return {lo,hi,k,left:tree(list.slice(0,i)),right:tree(list.slice(i))};
  }
  const root=tree(triangles),stack=[];
  function trace(o,d,limit=Infinity,shadow=false){
    let nearest=null,u=0,v=0,ground=false;
    if(scene.floor&&d[1]<0){
      const t=(scene.floor.y-o[1])/d[1];
      if(t>eps&&t<limit&&Math.abs(o[0]+d[0]*t)<45*unit&&Math.abs(o[2]+d[2]*t)<45*unit){
        if(shadow)return true;
        ground=true;limit=t;
      }
    }
    const inv=[1/(d[0]||1e-30),1/(d[1]||1e-30),1/(d[2]||1e-30)];
    let top=0;stack[top++]=root;
    while(top){
      const b=stack[--top];
      let near=eps,far=limit;
      for(let i=0;i<3;i++){
        const a=(b.lo[i]-o[i])*inv[i],z=(b.hi[i]-o[i])*inv[i];
        near=Math.max(near,Math.min(a,z));far=Math.min(far,Math.max(a,z));
      }
      if(near>far)continue;
      if(!b.list){
        const first=d[b.k]>=0;
        stack[top++]=first?b.right:b.left;stack[top++]=first?b.left:b.right;continue;
      }
      for(const f of b.list){
        const p=cross(d,f.f),det=dot(f.e,p);
        if(Math.abs(det)<1e-15)continue;
        const s=sub(o,f.a),x=dot(s,p)/det;
        if(x<0||x>1)continue;
        const q=cross(s,f.e),y=dot(d,q)/det;
        if(y<0||x+y>1)continue;
        const t=dot(f.f,q)/det;
        if(t<=eps||t>=limit)continue;
        if(shadow)return true;
        u=x;v=y;limit=t;nearest=f;
      }
    }
    if(!nearest)return ground?{p:add(o,d,limit),n:[0,1,0],g:[0,1,0],m:scene.floor.material}:null;
    const {n,m}=nearest;
    const normal=norm(add(add(mul(n[0],1-u-v),n[1],u),n[2],v));
    const g=dot(nearest.g,d)>0?mul(nearest.g,-1):nearest.g;
    return {p:add(o,d,limit),g,n:dot(normal,d)>0?mul(normal,-1):normal,m};
  }

  // The discrete sky PDF includes each pixel's solid angle. Sample uniformly
  // in sin(latitude) inside its row. MIS also accounts for paths escaping to sky.
  const w=sky.width,h=sky.height,cdf=new Float64Array(w*h),omega=new Float64Array(h);
  let sum=0;
  for(let j=0;j<h;j++){
    omega[j]=tau/w*(Math.cos(j*pi/h)-Math.cos((j+1)*pi/h));
    for(let i=0;i<w;i++){
      const k=j*w+i,a=3*k;
      sum+=omega[j]*(.2126*sky.data[a]+.7152*sky.data[a+1]+.0722*sky.data[a+2]);
      cdf[k]=sum;
    }
  }
  const angle=sky.angle*pi/180;
  function env(d){
    const u=(Math.atan2(d[2],d[0])+angle)/tau+.5;
    const col=Math.floor((u-Math.floor(u))*w);
    const row=Math.min(h-1,Math.floor(Math.acos(Math.max(-1,Math.min(1,-d[1])))/pi*h));
    const k=row*w+col,i=3*k;
    return {rgb:mul([sky.data[i],sky.data[i+1],sky.data[i+2]],sky.power),
      pdf:sum?(cdf[k]-(k?cdf[k-1]:0))/(sum*omega[row]):0};
  }
  function sampleSky(){
    let l=0,r=cdf.length-1;const target=rand()*sum;
    while(l<r){const m=(l+r)>>1;if(cdf[m]<target)l=m+1;else r=m}
    const a=((l%w+rand())/w-.5)*tau-angle,j=Math.floor(l/w);
    const y=-mix(Math.cos(pi*j/h),Math.cos(pi*(j+1)/h),rand()),z=Math.sqrt(1-y*y);
    return [Math.cos(a)*z,y,Math.sin(a)*z];
  }
  const power=(x,y)=>x*x/(x*x+y*y||1);
  // Evaluate Schlick Fresnel and Smith GGX with a diffuse and a coat lobe.
  function brdf(n,eye,l,m){
    const nv=Math.max(1e-5,dot(n,eye)),nl=dot(n,l);
    if(nl<=0)return null;
    const half=norm(add(l,eye,1)),nh=sat(dot(n,half)),vh=sat(dot(eye,half)),fr=(1-vh)**5;
    const a=Math.max(.002,m.rough*m.rough),a2=a*a;
    const D=a2/(pi*(nh*nh*(a2-1)+1)**2);
    const vis=.5/(nl*Math.sqrt(nv*nv*(1-a2)+a2)+nv*Math.sqrt(nl*nl*(1-a2)+a2));
    const pdf=m.prob*D*nh/Math.max(4*vh,1e-8)+(1-m.prob)*nl/pi;
    const f0=((m.ior-1)/(m.ior+1))**2;
    const coatA=Math.max(.002,m.coatRough**2)**2;
    const coat=m.coat*(.04+.96*fr);
    const glossy=coat*coatA/(pi*(nh*nh*(coatA-1)+1)**2)*vis;
    const value=m.color.map(base=>{
      const F=mix(mix(f0,base,m.metal),1,fr);
      return nl*((1-coat)*((1-F)*(1-m.metal)*base/pi+D*vis*F+m.sheen*fr/pi)+glossy);
    });
    return {value,pdf};
  }
  function bounce(n,eye,m){
    if(rand()>=m.prob)return around(n,Math.sqrt(rand()));
    const u=rand(),alpha=Math.max(.002,m.rough*m.rough);
    const half=around(n,Math.sqrt((1-u)/(1+(alpha*alpha-1)*u)));
    return dot(eye,half)>0?sub(mul(half,2*dot(eye,half)),eye):null;
  }
  function integrate(o,d){
    const result=[0,0,0],path=[1,1,1];
    let previous=0;
    for(let depth=0;depth<=bounces;depth++){
      const hit=trace(o,d);
      if(!hit){
        const e=env(d),bg=depth||sky.visible?e.rgb:sky.backdrop;
        const weight=depth?power(previous,e.pdf):1;
        for(let i=0;i<3;i++)result[i]+=path[i]*bg[i]*weight;
        break;
      }
      const {n,m,g}=hit,eye=mul(d,-1);
      o=add(hit.p,g,eps*3);
      const light=(l,color,strength,dist=Infinity,pdf=0,cast=true)=>{
        if(strength<=0||dot(g,l)<=0||dot(n,l)<=0)return;
        if(cast&&trace(o,l,dist-eps,true))return;
        const f=brdf(n,eye,l,m);
        if(pdf)strength*=depth===bounces?1/pdf:power(pdf,f.pdf)/pdf;
        for(let i=0;i<3;i++)result[i]+=path[i]*color[i]*strength*f.value[i];
      };
      const {key,panel,rim,fill}=lights;
      if(key.power)light(around(key.direction,mix(key.cosAngle,1,rand())),key.color,key.power,Infinity,0,key.shadow);
      if(panel.power){
        const p=add(add(panel.position,panel.dx,rand()-.5),panel.dy,rand()-.5);
        const v=sub(p,o),r=length(v),l=mul(v,1/r);
        light(l,panel.color,panel.power*panel.area*Math.max(0,-dot(panel.normal,l))/(r*r),r);
      }
      if(rim.power){
        const v=sub(rim.position,o),r=length(v),l=mul(v,1/r);
        const t=sat((-dot(rim.direction,l)-rim.outer)/(rim.inner-rim.outer));
        light(l,rim.color,rim.power*t*t*(3-2*t)*sat(1-(r/rim.range)**4)**2/(r*r),r);
      }
      if(fill.power)for(let i=0;i<3;i++){
        result[i]+=path[i]*fill.power*mix(fill.ground[i],fill.sky[i],.5+.5*n[1])*m.color[i]*(1-m.metal)/pi;
      }
      if(sky.power&&sum){
        const l=sampleSky(),e=env(l);
        if(e.pdf)light(l,e.rgb,1,Infinity,e.pdf);
      }
      if(depth===bounces)break;
      d=bounce(n,eye,m);
      if(!d||dot(d,g)<=0)break;
      const f=brdf(n,eye,d,m);
      if(!f||!f.pdf)break;
      previous=f.pdf;
      for(let i=0;i<3;i++)path[i]*=f.value[i]/f.pdf;
    }
    return result;
  }
  const total=new Float32Array(width*height*4);
  for(let pass=1;pass<=samples;pass++){
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const screen=add(add(camera.corner,camera.dx,(x+rand())/width),camera.dy,(y+rand())/height);
      const rgb=camera.ortho?integrate(screen,camera.forward):integrate(camera.origin,norm(sub(screen,camera.origin)));
      const k=(y*width+x)*4;
      for(let i=0;i<3;i++)total[k+i]+=(rgb[i]-total[k+i])/pass;
      total[k+3]=1;
    }
    if(pass<=4||pass%4===0||pass===samples)progress({frame:total.slice(),pass,samples,width,height,triangles:triangles.length});
  }
}
self.onmessage=event=>reference(event.data,result=>self.postMessage(result,[result.frame.buffer]));
