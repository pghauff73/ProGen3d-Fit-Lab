// Foreground correction on a small copy of the upright image, never on a rendered overlay.
((root)=>{
  'use strict';
  function pixels(image,size=224){
    const c=document.createElement('canvas'),scale=size/Math.max(image.naturalWidth||image.videoWidth,image.naturalHeight||image.videoHeight);
    const w=c.width=Math.max(1,Math.round((image.naturalWidth||image.videoWidth)*scale));
    const h=c.height=Math.max(1,Math.round((image.naturalHeight||image.videoHeight)*scale));
    const ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
    return {w,h,rgb:ctx.getImageData(0,0,w,h).data};
  }
  function quality({w,h,rgb}){
    let power=0,light=0,mean=0,high=0;
    const n=w*h,y=new Float32Array(n);
    for(let i=0;i<n;i++){
      const v=y[i]=.3*rgb[i*4]+.59*rgb[i*4+1]+.11*rgb[i*4+2];
      light+=v;mean+=v*v;
      if(i>w&&i%w>0&&i%w<w-1){
        const dx=v-y[i-1],dy=v-y[i-w];
        power+=dx*dx+dy*dy;
        if(Math.abs(dx)+Math.abs(dy)>22)high++;
      }
    }
    const exposure=light/n,contrast=Math.sqrt(Math.max(0,mean/n-exposure**2));
    const hints=[];
    if(exposure<36||exposure>248)hints.push('Check lighting and exposure.');
    if(contrast<9)hints.push('Use a contrasting background.');
    else if(power/n<14||high/n<.001)hints.push('Check focus and steady the camera.');
    return {exposure,contrast,edgeEnergy:power/n,hints};
  }
  // Competing shortest paths from foreground clicks and background / border seeds.
  // Squared edge cost makes a short hop over a strong boundary expensive.
  function segment({w,h,rgb},seeds){
    if(!seeds.some(p=>p.inside))return null;
    const n=w*h,cost=new Float64Array(n).fill(Infinity),label=new Uint8Array(n),heap=[];
    const point=p=>Math.min(h-1,Math.max(0,Math.floor(p.y*h)))*w+Math.min(w-1,Math.max(0,Math.floor(p.x*w)));
    function offer(i,d,l){
      if(cost[i]<=d)return;
      cost[i]=d;label[i]=l;
      let j=heap.length;
      while(j>0&&heap[(j-1)>>1][0]>d){heap[j]=heap[(j-1)>>1];j=(j-1)>>1}
      heap[j]=[d,i];
    }
    for(const p of [...seeds].reverse())offer(point(p),0,+p.inside);
    for(let i=0;i<n;i++)if(i<w||i>=n-w||i%w===0||i%w===w-1)offer(i,2,0);
    function visit(i,j){
      const a=4*i,b=4*j;
      const diff=(rgb[a]-rgb[b])**2+(rgb[a+1]-rgb[b+1])**2+(rgb[a+2]-rgb[b+2])**2;
      offer(j,cost[i]+1+diff/24,label[i]);
    }
    while(heap.length){
      const [d,i]=heap[0],end=heap.pop();
      if(heap.length){
        let j=0;
        while(j*2+1<heap.length){
          let k=j*2+1;if(k+1<heap.length&&heap[k+1][0]<heap[k][0])k++;
          if(heap[k][0]>=end[0])break;
          heap[j]=heap[k];j=k;
        }
        heap[j]=end;
      }
      if(cost[i]!==d)continue;
      if(i%w)visit(i,i-1);
      if(i%w!==w-1)visit(i,i+1);
      if(i>=w)visit(i,i-w);
      if(i<n-w)visit(i,i+w);
    }
    return {w,h,mask:label,coverage:label.reduce((s,k)=>s+k,0)/n};
  }
  function mask(image,v,general=true,automatic=null){
    const f=pixels(image),poly=v.manualOutline?.map(([x,y])=>({x,y}))||v.outline;
    let found;
    if(poly?.length>=3){
      const mask=FitLabChair.mask(poly,f.w,f.h);
      found={w:f.w,h:f.h,mask,coverage:mask.reduce((a,b)=>a+b,0)/mask.length};
    }else if(v.seeds?.length)found=segment(f,v.seeds);
    else found=v.confirmedSelection||automatic||FitLabAutoMask(image,{general});
    if(!found)return null;
    const measured=FitLabObject.measure(found,0,v.id),q=quality(f);
    const cropped=measured.left<2||measured.top<2||measured.bottom>=found.h-2||measured.right>=found.w-2;
    const manual=!!(poly?.length>=3||v.seeds?.length);
    const suspect=!manual&&!v.approvedMask&&(found.review||found.noise>44||found.coverage<.06);
    const reasons=[...q.hints];
    if(cropped)reasons.push('Outline reaches the frame. Step back.');
    if(suspect)reasons.push('Check the highlighted subject.');
    if(!manual&&found.filled>measured.height*.25)reasons.push('Check small filled openings.');
    return {...found,quality:q,cropped,suspect,reasons,manual};
  }
  function overlay(canvas,image,m){
    canvas.width=m.w;canvas.height=m.h;
    const g=canvas.getContext('2d');
    g.drawImage(image,0,0,m.w,m.h);
    const pix=g.getImageData(0,0,m.w,m.h);
    for(let i=0;i<m.mask.length;i++)if(m.mask[i]){
      const a=m.mask[i-1]&&m.mask[i+1]&&m.mask[i-m.w]&&m.mask[i+m.w] ? .33:.92;
      [0,178,226].forEach((v,j)=>pix.data[4*i+j]=pix.data[4*i+j]*(1-a)+a*v);
    }
    g.putImageData(pix,0,0);
  }
  root.FitSelection={mask,pixels,quality,segment,overlay};
})(globalThis);
