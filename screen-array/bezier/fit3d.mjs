// Projection uses pixel-edge coordinates, X right and Y down. Legacy study default is 960 by 1280.
// Fit only the two interior controls of a cubic. This keeps shared endpoints exact.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>a.map((x,j)=>x-b[j]);
const basis=t=>[(1-t)**3,3*t*(1-t)**2,3*t*t*(1-t),t**3];
export const sample=(ctrl,t)=>{const w=basis(t);return [0,1,2].map(k=>w.reduce((s,b,j)=>s+b*ctrl[j][k],0))};
export function camera(c){
 const dir=c.lookat ? sub(c.eye,c.lookat) : null;
 const rad=Math.PI/180,r=(c.roll_clockwise_deg??0)*rad;
 const a=Number.isFinite(c.azimuth_deg)?c.azimuth_deg*rad:Math.atan2(dir[0],dir[2]);
 const e=Number.isFinite(c.elevation_deg)?c.elevation_deg*rad:Math.atan2(dir[1],Math.hypot(dir[0],dir[2]));
 const cx=(c.width??960)/2,cy=(c.height??1280)/2;
 const u=[Math.cos(a),0,-Math.sin(a)],z=[-Math.sin(a)*Math.cos(e),-Math.sin(e),-Math.cos(a)*Math.cos(e)];
 const up=[-Math.sin(a)*Math.sin(e),Math.cos(e),-Math.cos(a)*Math.sin(e)];
 const rows=[u.map((v,j)=>v*Math.cos(r)+up[j]*Math.sin(r)),u.map((v,j)=>v*Math.sin(r)-up[j]*Math.cos(r))];
 const f=cy/Math.tan(c.vfov_deg*rad/2);
 return (point,jac=false)=>{
  const q=sub(point,c.eye),d=dot(q,z);
  if(!(d>1e-6))throw Error("Invalid camera depth");
  const h=rows.map(row=>dot(q,row)/d),uv=[cx+f*h[0],cy+f*h[1]];
  if(!jac)return uv;
  return {uv,depth:d,J:rows.map((row,j)=>row.map((v,k)=>(v-h[j]*z[k])*f/d))};
 };
}
export function projectCurve(c,project,n=80){
 return Array.from({length:n+1},(_,i)=>project(sample(c,i/n)));
}
function nearest(poly,pt){
 let best=Infinity,t=0,nx=0,ny=1;
 for(let j=0;j+1<poly.length;j++){
  const [x,y]=poly[j],dx=poly[j+1][0]-x,dy=poly[j+1][1]-y,l=dx*dx+dy*dy;
  if(l<1e-12)continue;
  const a=pt.x-x,b=pt.y-y,v=Math.max(0,Math.min(1,(dx*a+dy*b)/l));
  const e=(a-v*dx)**2+(b-v*dy)**2;
  if(e<best){best=e;t=(j+v)/(poly.length-1);nx=-dy/Math.sqrt(l);ny=dx/Math.sqrt(l)}
 }
 return {t,nx,ny,err:Math.sqrt(best)};
}
function solve(A,b){
 // Symmetric positive definite system from a damped, weighted least squares step.
 const L=A.map(x=>x.map(()=>0)),m=b.length,y=[],x=[];
 for(let i=0;i<m;i++){
  for(let j=0;j<=i;j++){
   let s=A[i][j];
   for(let k=0;k<j;k++)s-=L[i][k]*L[j][k];
   if(i===j&&s<1e-8)throw Error('Singular curve fit');
   L[i][j]=i===j?Math.sqrt(s):s/L[j][j];
  }
  let s=b[i];for(let k=0;k<i;k++)s-=L[i][k]*y[k];y[i]=s/L[i][i];
 }
 for(let j=m-1;j>=0;j--){
  let s=y[j];for(let k=j+1;k<m;k++)s-=L[k][j]*x[k];x[j]=s/L[j][j];
 }
 return x;
}
function fitOne(start,observations){
 const origin=start.slice(1,3).flat(),lambda=1/.009**2;
 let current=start,old=Infinity,best=start;
 for(let it=0;it<=8;it++){
  const offset=sub(current.slice(1,3).flat(),origin);
  const A=offset.map((_,j)=>offset.map((_,k)=>j===k?lambda:0)),b=offset.map(v=>-lambda*v);
  let loss=offset.reduce((q,v)=>q+lambda*v*v,0);
  for(const {project,pts} of observations){
   const poly=projectCurve(current,project);
   for(const pt of pts){
    const {t,nx,ny,err}=nearest(poly,pt);
    const {uv,J}=project(sample(current,t),true);
    const residual=(pt.x-uv[0])*nx+(pt.y-uv[1])*ny;
    const weight=Math.min(1,Math.max(.2,pt.w/32));
    loss+=weight*8*(Math.sqrt(1+(err/2)**2)-1);
    const w=weight/Math.sqrt(1+(residual/2)**2);
    const h=J[0].map((v,j)=>nx*v+ny*J[1][j]);
    const g=basis(t).slice(1,3).flatMap(v=>h.map(z=>z*v));
    for(let j=0;j<6;j++){
     b[j]+=w*residual*g[j];
     for(let k=0;k<=j;k++)A[j][k]+=w*g[j]*g[k];
    }
   }
  }
  if(loss>=old-1e-6)break;
  old=loss;best=current;
  const step=solve(A,b);
  const delta=offset.map((v,j)=>v+.85*step[j]);
  const scale=Math.min(1,.028/Math.max(Math.hypot(...delta.slice(0,3)),Math.hypot(...delta.slice(3)),1e-9));
  const next=origin.map((v,j)=>v+scale*delta[j]);
  current=[start[0],next.slice(0,3),next.slice(3),start[3]];
 }
 return best;
}
export function fit3d(paths,views,locked=[]){
 const out={...paths},changed=[];
 for(const [key,start] of Object.entries(paths)){
  if(locked.includes(key))continue;
  const observations=views.map(v=>({project:camera(v.cam),pts:v.points.filter(p=>p.key===key&&p.role==='fit')})).filter(o=>o.pts.length>=8);
  if(observations.length<2)continue;
  // Duplicate poses cannot constrain curve depth.
  const eyes=views.filter(v=>v.points.filter(p=>p.key===key&&p.role==='fit').length>=8).map(v=>v.cam.eye);
  if(!eyes.some(eye=>Math.hypot(...sub(eye,eyes[0]))>1e-5))continue;
  out[key]=fitOne(start,observations);
  if(out[key]!==start)changed.push(key);
 }
 return {paths:out,changed};
}
export function errors(paths,views,role){
 return views.map(v=>{
  const project=camera(v.cam),polys={};let sum=0,sumSq=0,n=0;
  for(const p of v.points)if(p.role===role){
   const poly=polys[p.key]??=projectCurve(paths[p.key],project,160);
   const {err}=nearest(poly,p);
   sum+=err;sumSq+=err*err;n++;
  }
  return {n,mean:n?sum/n:null,rms:n?Math.sqrt(sumSq/n):null};
 });
}
export function exportCurves(grammar,paths){
 return grammar.replace(/^(Path([A-Za-z0-9_]+)\(bezier\).*?curve\(bezier )[^)]+/gm,(s,prefix,key)=>{
  if(!paths[key])return s;
  return prefix+paths[key].flat().map(x=>Number(x.toFixed(8))).join(' ');
 });
}
