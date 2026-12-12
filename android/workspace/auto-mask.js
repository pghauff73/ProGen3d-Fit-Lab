// Estimate a foreground mask on a small working raster. Keep the source untouched.
window.FitLabAutoMask=(image,{general=false}={})=>{
  const ratio=224/Math.max(image.naturalWidth,image.naturalHeight);
  const canvas=document.createElement('canvas');
  const w=canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));
  const h=canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
  if(Math.min(w,h)<24)return null;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
  const rgb=ctx.getImageData(0,0,w,h).data,n=w*h;
  const frame=[];
  for(let i=0;i<n;i++)if(i<w||i>=n-w||i%w===0||i%w===w-1)frame.push(i);
  const quantile=(list,q)=>list.sort((a,b)=>a-b)[Math.floor(list.length*q)];
  const reference=[0,1,2].map(c=>quantile(frame.map(i=>rgb[4*i+c]),.5));
  const contrast=Float32Array.from({length:n},(_,i)=>Math.hypot(...reference.map((v,c)=>v-rgb[4*i+c])));
  const noise=quantile(frame.map(i=>contrast[i]),.8);
  const thresholds=[Math.max(15,noise+8),Math.max(10,noise*.6),Math.max(24,noise*1.35)];
  let best=null;
  for(const threshold of thresholds){
    const seen=new Uint8Array(n),queue=new Int32Array(n);
    for(let i=0;i<n;i++){
      if(seen[i]||contrast[i]<threshold)continue;
      queue[0]=i;seen[i]=1;
      let count=1,left=w,right=0,top=h,bottom=0,border=0;
      for(let head=0;head<count;head++){
        const k=queue[head],x=k%w,y=Math.floor(k/w);
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        if(x===0||y===0||x===w-1||y===h-1)border++;
        for(const j of [x?k-1:-1,x<w-1?k+1:-1,k-w,k+w]){
          if(j<0||j>=n||seen[j]||contrast[j]<threshold)continue;
          seen[j]=1;queue[count++]=j;
        }
      }
      if(border>frame.length*.07)continue;
      if(general ? count<n*.008||count>n*.94||bottom-top<3||right-left<3 : count<n*.035||count>n*.8||bottom-top<h*.26||right-left<w*.13)continue;
      const merit=count/n-.28*Math.hypot((left+right-w)/w,(top+bottom-h)/h)-border/frame.length;
      if(best&&best.merit>=merit)continue;
      const mask=new Uint8Array(n);
      for(let j=0;j<count;j++)mask[queue[j]]=1;
      best={mask,w,h,merit,threshold,coverage:count/n};
    }
  }
  if(best)best.noise=noise;
  if(general&&best){
    // Only fill enclosed specks. Background connected to the frame and large
    // through-holes (handles, rings) remain empty.
    const seen=new Uint8Array(n),queue=new Int32Array(n);
    best.noise=noise;best.filled=0;
    for(let i=0;i<n;i++){
      if(best.mask[i]||seen[i])continue;
      seen[i]=1;queue[0]=i;
      let length=1,exterior=false;
      for(let head=0;head<length;head++){
        const k=queue[head],x=k%w;
        if(x===0||x===w-1||k<w||k>=n-w)exterior=true;
        for(const j of [x?k-1:-1,x<w-1?k+1:-1,k-w,k+w]){
          if(j<0||j>=n||best.mask[j]||seen[j])continue;
          queue[length++]=j;seen[j]=1;
        }
      }
      if(!exterior&&length<=Math.max(3,n*best.coverage*.025)){
        best.filled+=length;
        for(let j=0;j<length;j++)best.mask[queue[j]]=1;
      }
    }
  }
  return best;
};
