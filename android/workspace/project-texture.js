/* Patch-local appearance extraction. A held-out photo is never a source. */
(() => {
  'use strict';
  const size=128,linear=Float32Array.from({length:256},(_,i)=>{
    const x=i/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
  });
  const srgb=value=>Math.round(255*(value<=.0031308?value*12.92:1.055*value**(1/2.4)-.055));
  function contains(points,x,y) {
    let inside=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++){
      const a=points[i],b=points[j];
      if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside;
    }
    return inside;
  }
  function rgbAt({width,height,data},u,v){
    if(!(u>=0&&u<=1&&v>=0&&v<=1))return null;
    const x=Math.max(0,Math.min(width-1,u*width-.5)),y=Math.max(0,Math.min(height-1,v*height-.5));
    const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(width-1,x0+1),y1=Math.min(height-1,y0+1),fx=x-x0,fy=y-y0;
    const offset=(px,py)=>(py*width+px)*4;
    return [0,1,2].map(c=>(1-fy)*((1-fx)*linear[data[offset(x0,y0)+c]]+fx*linear[data[offset(x1,y0)+c]])
                             +fy*((1-fx)*linear[data[offset(x0,y1)+c]]+fx*linear[data[offset(x1,y1)+c]]));
  }
  function sourceImage(image){
    const canvas=document.createElement('canvas');
    canvas.width=image.naturalWidth||image.width;canvas.height=image.naturalHeight||image.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0);
    return ctx.getImageData(0,0,canvas.width,canvas.height);
  }
  function weightedMedian(samples,channel){
    const sorted=samples.slice().sort((a,b)=>a.rgb[channel]-b.rgb[channel]);
    let half=sorted.reduce((sum,item)=>sum+item.weight,0)/2;
    for(const item of sorted){
      half-=item.weight;
      if(half<=0)return item.rgb[channel];
    }
    return sorted.at(-1).rgb[channel];
  }
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
  const toPNG=(data,width=size,height=size)=>{
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    canvas.getContext('2d').putImageData(new ImageData(data,width,height),0,0);
    return canvas.toDataURL('image/png');
  };
  function orientation(data) {
    let xx=0,yy=0,xy=0,support=0;
    const l=i=>.2126*linear[data[i*4]]+.7152*linear[data[i*4+1]]+.0722*linear[data[i*4+2]];
    for(let y=1;y<size-1;y++)for(let x=1;x<size-1;x++){
      const i=y*size+x;
      if([i,i-1,i+1,i-size,i+size].some(j=>!data[j*4+3]))continue;
      const dx=l(i+1)-l(i-1),dy=l(i+size)-l(i-size);
      xx+=dx*dx;yy+=dy*dy;xy+=dx*dy;support++;
    }
    const energy=xx+yy,certainty=energy?Math.hypot(xx-yy,2*xy)/energy:0;
    if(support<250||energy/support<.00003||certainty<.4)return null;
    return Math.round(((.5*Math.atan2(2*xy,xx-yy)*180/Math.PI+90)%180+180)%180);
  }
  async function extract(views,photos,progress){
    const usable=views.filter(v=>v.role==='fit'&&v.included!==false&&v.outline.length>=3);
    if(usable.length<2)throw new Error('Trace the patch in at least two included Fit photos of this face.');
    const sources=usable.map(view=>{
      const project=FitLabPatchFit.projection(view.anchors);
      if(!project)throw new Error('Set four ordered landmarks in each selected source photo.');
      return {view,project,pixels:sourceImage(photos.get(view.id))};
    });
    const rgba=new Uint8ClampedArray(size*size*4),coverage=new Uint8ClampedArray(rgba.length);
    const labels=new Uint8Array(size*size),support=new Uint8Array(size*size),sourceMasks=new Uint8Array(size*size);
    let accepted=0,uncertain=0;
    for(let row=0;row<size;row++){
      for(let col=0;col<size;col++){
        const i=row*size+col,u=(col+.5)/size,v=(row+.5)/size,offset=i*4;
        const samples=[];
        for(const [index,{view,project,pixels}] of sources.entries()){
          const point=project(u,v);
          if(!contains(view.outline,point.x,point.y)||contains(view.occlusion,point.x,point.y))continue;
          const rgb=rgbAt(pixels,point.x,point.y);
          if(!rgb||Math.max(...rgb)>.985||Math.max(...rgb)<.006)continue;
          const px=.4/size, dx=project(u+px,v),dy=project(u,v+px);
          const du=Math.hypot((point.x-dx.x)*pixels.width,(point.y-dx.y)*pixels.height);
          const dv=Math.hypot((point.x-dy.x)*pixels.width,(point.y-dy.y)*pixels.height);
          samples.push({index,rgb,weight:Math.max(.02,Math.min(4,Math.min(du,dv)))});
        }
        if(samples.length<2){coverage.set([48,59,80,255],offset);continue;}
        const median=[0,1,2].map(c=>weightedMedian(samples,c));
        const agreed=samples.filter(item=>distance(item.rgb,median)<=.15);
        if(agreed.length<2){uncertain++;coverage.set([225,152,50,255],offset);continue;}
        const total=agreed.reduce((sum,item)=>sum+item.weight,0);
        const colour=[0,1,2].map(c=>agreed.reduce((sum,item)=>sum+item.rgb[c]*item.weight,0)/total);
        rgba.set([...colour.map(srgb),255],offset);
        coverage.set([35,125+Math.min(100,agreed.length*30),150,255],offset);
        labels[i]=agreed.reduce((best,item)=>item.weight>best.weight?item:best).index+1;
        support[i]=agreed.length;
        sourceMasks[i]=agreed.reduce((bits,item)=>bits|(1<<item.index),0);
        accepted++;
      }
      if(row%16===15){progress?.(row+1,size);await new Promise(resolve=>setTimeout(resolve,0));}
    }
    if(!accepted)throw new Error('No texture area was supported by two agreeing photos.');
    return {png:toPNG(rgba),coveragePNG:toPNG(coverage),size,accepted,uncertain,sourceIDs:usable.map(v=>v.id),
      labels:Array.from(labels),support:Array.from(support),sourceMasks:Array.from(sourceMasks),grainAngle:orientation(rgba)};
  }
  function importTexture(image){
    const longest=Math.max(image.naturalWidth,image.naturalHeight),scale=Math.min(1,512/longest);
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(2,Math.round(image.naturalWidth*scale));canvas.height=Math.max(2,Math.round(image.naturalHeight*scale));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    return {png:canvas.toDataURL('image/png'),imported:true,width:canvas.width,height:canvas.height};
  }
  function sampleFrame(mesh,face,scale){
    const indices=new Set(mesh.triangles.filter(item=>item.part===(face==='seat-top'?0:1)).flatMap(item=>item.v));
    const points=[...indices].map(i=>mesh.vertices[i]);
    const theta=face==='seat-top'?0:mesh.backTilt*Math.PI/180;
    const u=[1,0,0],v=face==='seat-top'?[0,0,1]:[0,-Math.cos(theta),-Math.sin(theta)];
    const n=face==='seat-top'?[0,1,0]:[0,-Math.sin(theta),Math.cos(theta)];
    const inner=(p,d)=>p.reduce((sum,x,i)=>sum+x*d[i],0);
    function bounds(d){
      const values=points.map(p=>inner(p,d));return [Math.min(...values),Math.max(...values)];
    }
    const x=bounds(u),y=bounds(v),z=bounds(n),mid=a=>(a[0]+a[1])/2;
    return {origin:u.map((_,i)=>u[i]*mid(x)+v[i]*mid(y)+n[i]*z[1]),axis_u:u,axis_v:v,
      patch_width:x[1]-x[0],patch_height:y[1]-y[0],plane_tolerance:Math.max(.001,.006*scale),normal_sign:-1};
  }
  function placement(mesh,patch,scale,reference){
    const frame=sampleFrame(mesh,patch.face,scale),texture=patch.texture,transform=patch.transform;
    if(reference?.anchors?.length===4){
      // Cast the authored outline anchors onto the selected planar chair face.
      const u=frame.axis_u,v=frame.axis_v,n=[
        -(u[1]*v[2]-u[2]*v[1]),-(u[2]*v[0]-u[0]*v[2]),-(u[0]*v[1]-u[1]*v[0])
      ];
      const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0),sub=(a,b)=>a.map((x,i)=>x-b[i]);
      const norm=a=>{const len=Math.hypot(...a)||1;return a.map(x=>x/len);};
      const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
      const {camera,fov,width,height,anchors}=reference,forward=norm(sub(camera.lookat,camera.eye));
      const right=norm(cross(forward,[0,1,0])),up=cross(right,forward),focal=height/(2*Math.tan(fov*Math.PI/360));
      const samples=anchors.map(p=>{
        const ray=forward.map((x,i)=>x+right[i]*(p.x*width-width/2)/focal-up[i]*(p.y*height-height/2)/focal);
        const denom=dot(ray,n),t=dot(sub(frame.origin,camera.eye),n)/denom;
        if(!(t>0)||Math.abs(denom)<.05)return null;
        return ray.map((x,i)=>camera.eye[i]+x*t);
      });
      if(samples.every(Boolean)){
        const local=samples.map(p=>[dot(sub(p,frame.origin),u),dot(sub(p,frame.origin),v)]);
        const loX=Math.max(-frame.patch_width/2,Math.min(...local.map(p=>p[0])));
        const loY=Math.max(-frame.patch_height/2,Math.min(...local.map(p=>p[1])));
        const hiX=Math.min(frame.patch_width/2,Math.max(...local.map(p=>p[0])));
        const hiY=Math.min(frame.patch_height/2,Math.max(...local.map(p=>p[1])));
        if(hiX-loX>.005*scale&&hiY-loY>.005*scale){
          frame.origin=frame.origin.map((x,i)=>x+u[i]*(loX+hiX)/2+v[i]*(loY+hiY)/2);
          frame.patch_width=hiX-loX;frame.patch_height=hiY-loY;
        }
      }
    }
    return {...frame,pixels:texture.png,offset_u:transform.u*frame.patch_width,offset_v:transform.v*frame.patch_height,
      tile_width:transform.width*frame.patch_width,tile_height:transform.height*frame.patch_height,
      rotation_degrees:transform.angle,repeat:transform.repeat};
  }
  function uv(u,v,transform){
    const qx=u-.5-transform.u,qy=v-.5-transform.v,c=Math.cos(transform.angle*Math.PI/180),s=Math.sin(transform.angle*Math.PI/180);
    return [(c*qx+s*qy)/transform.width+.5,(-s*qx+c*qy)/transform.height+.5];
  }
  window.FitLabTexture={extract,importTexture,placement,uv};
})();
