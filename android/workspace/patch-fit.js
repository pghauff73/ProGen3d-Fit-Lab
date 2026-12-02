/* Four landmarks define a planar projective registration. Coordinates are normalized. */
(function (global) {
 'use strict';
 const size=48;
 const cross=(a,b,c)=>(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
 function projection(points){
  if(points.length!==4)return null;
  const turns=points.map((a,i)=>cross(a,points[(i+1)%4],points[(i+2)%4]));
  if(!turns.every(v=>v>1e-5)&&!turns.every(v=>v< -1e-5))return null;
  const [a,b,c,d]=points, dx=a.x-b.x+c.x-d.x,dy=a.y-b.y+c.y-d.y;
  const bx=b.x-c.x,by=b.y-c.y,ex=d.x-c.x,ey=d.y-c.y,den=bx*ey-ex*by;
  if(Math.abs(den)<1e-8)return null;
  const g=(dx*ey-ex*dy)/den,h=(bx*dy-dx*by)/den;
  return (u,v)=>{
   const q=g*u+h*v+1;
   return {x:(a.x+(b.x-a.x+g*b.x)*u+(d.x-a.x+h*d.x)*v)/q,
           y:(a.y+(b.y-a.y+g*b.y)*u+(d.y-a.y+h*d.y)*v)/q};
  };
 }
 function contains(points,x,y){
  let inside=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++){
   const a=points[i],b=points[j];
   if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside;
  }
  return inside;
 }
 const linear=Array.from({length:256},(_,i)=>i/255<=.04045?i/255/12.92:((i/255+.055)/1.055)**2.4);
 function readPixels(view){
  const project=projection(view.anchors);
  if(!project)return null;
  const {width,height,data}=view.pixels, rgb=new Float32Array(size*size*3), mask=new Uint8Array(size*size);
  const corners=view.anchors;
  for(let row=0;row<size;row++)for(let col=0;col<size;col++){
   const i=row*size+col,p=project((col+.5)/size,(row+.5)/size);
   const x=Math.max(0,Math.min(width-1,p.x*width-.5)),y=Math.max(0,Math.min(height-1,p.y*height-.5));
   const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(x0+1,width-1),y1=Math.min(y0+1,height-1),tx=x-x0,ty=y-y0;
   for(let c=0;c<3;c++){
    const at=(px,py)=>linear[data[(py*width+px)*4+c]];
    rgb[i*3+c]=(at(x0,y0)*(1-tx)+at(x1,y0)*tx)*(1-ty)+(at(x0,y1)*(1-tx)+at(x1,y1)*tx)*ty;
   }
   const valid=p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
   const included=view.outline.length>=3?contains(view.outline,p.x,p.y):contains(corners,p.x,p.y);
   const excluded=view.occlusion.length>=3&&contains(view.occlusion,p.x,p.y);
   mask[i]=valid&&!excluded?(included?1:0):2;
  }
  return {rgb,mask,project};
 }
 // Four cubic arcs connect left, top, right and bottom arm endpoints.
 function footprint(ratios,lengths,angle){
  const arms=[[-lengths[0],0],[0,-lengths[1]],[lengths[2],0],[0,lengths[3]]];
  const directions=[[0,-1],[1,0],[0,1],[-1,0]], cos=Math.cos(angle),sin=Math.sin(angle);
  return arms.flatMap((a,i)=>{
   const j=(i+1)%4,b=arms[j],n=Math.min(.5*ratios[i],.4*Math.hypot(b[0]-a[0],b[1]-a[1]));
   const c=a.map((v,k)=>v+n*directions[i][k]),d=b.map((v,k)=>v-n*directions[j][k]);
   return Array.from({length:12},(_,step)=>{
    const t=step/12,u=1-t,coord=k=>u**3*a[k]+3*u*u*t*c[k]+3*u*t*t*d[k]+t**3*b[k];
    const x=coord(0),y=coord(1);
    return {x:.5+x*cos-y*sin,y:.5+x*sin+y*cos};
   });
  });
 }
 function makeMask(points){
  return Uint8Array.from({length:size*size},(_,i)=>contains(points,(i%size+.5)/size,(Math.floor(i/size)+.5)/size));
 }
 function overlap(candidate,observed){
  let intersection=0,union=0;
  for(let i=0;i<candidate.length;i++){
   if(observed[i]===2)continue;
   if(candidate[i]||observed[i])union++;
   if(candidate[i]&&observed[i])intersection++;
  }
  return union?intersection/union:null;
 }
 function fitFootprint(views){
  if(views.length<2||views.some(view=>view.mask.filter(value=>value===1).length<16))return null;
  let best=null;
  function measure(ratios,lengths,angle){
   const points=footprint(ratios,lengths,angle),mask=makeMask(points);
   const scores=views.map(view=>overlap(mask,view.mask));
   if(scores.some(score=>score===null))return;
   const score=scores.reduce((total,value)=>total+value,0)/scores.length;
   if(!best||score>best.meanIoU)best={ratios,lengths,angle,points,mask,meanIoU:score};
  }
  const cornerGrid=[.25,.55,.85],start=[.5,.5,.5,.5];
  for(const a of cornerGrid)for(const b of cornerGrid)for(const c of cornerGrid)for(const d of cornerGrid){
   measure([a,b,c,d],start,0);
  }
  if(!best)return null;
  // Refine one arm or the orientation at a time, then revisit the corner controls.
  for(const step of [.08,.04]){
   for(const angle of [-.16,0,.16])measure(best.ratios,best.lengths,angle);
   for(let arm=0;arm<4;arm++){
    const origin=best, length=origin.lengths[arm];
    for(const value of [length-step,length+step]){
     if(value<.3||value>.5)continue;
     const lengths=origin.lengths.slice();lengths[arm]=value;
     measure(origin.ratios,lengths,origin.angle);
    }
   }
   for(let corner=0;corner<4;corner++){
    const origin=best;
    for(const value of cornerGrid){
     const ratios=origin.ratios.slice();ratios[corner]=value;
     measure(ratios,origin.lengths,origin.angle);
    }
   }
  }
  return best;
 }
 function compare(reference,view,footprintMask){
  const residual=new Float32Array(size*size).fill(-1);
  let sum=0,count=0,support=0;
  for(let i=0;i<residual.length;i++){
   if((footprintMask&&!footprintMask[i])||reference.mask[i]!==1||view.mask[i]===2)continue;
   support++;
   if(view.mask[i]!==1)continue;
   const k=i*3;
   const error=Math.hypot(reference.rgb[k]-view.rgb[k],reference.rgb[k+1]-view.rgb[k+1],
                          reference.rgb[k+2]-view.rgb[k+2]);
   residual[i]=error;sum+=error;count++;
  }
  return {meanRgb:count?sum/count:null,count,coverage:support?count/support:null,residual};
 }
 global.FitLabPatchFit={size,projection,readPixels,fitFootprint,overlap,compare};
})(globalThis);
