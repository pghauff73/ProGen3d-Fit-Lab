// Offline saliency for clutter. The image and network run in a dedicated worker.
((root)=>{
  'use strict';
  const cache=new Map();
  let engine,timer,seq=0,chain=Promise.resolve(),cancel;
  function close(){
    clearTimeout(timer);
    if(engine){engine.terminate();engine=null}
    if(cancel)cancel();
  }
  function run(pixels){
    return new Promise((resolve,reject)=>{
      clearTimeout(timer);
      const fresh=!engine;
      if(fresh){
        const url=URL.createObjectURL(new Blob([FitLabAssets.foreground.worker],{type:'text/javascript'}));
        try{engine=new Worker(url)}finally{URL.revokeObjectURL(url)}
      }
      const id=++seq;
      cancel=()=>{cancel=null;reject(Error('Foreground analysis stopped.'))};
      const failed=msg=>{cancel=null;close();reject(Error(msg))};
      engine.onerror=e=>failed(e.message||'Offline model unavailable.');
      engine.onmessage=({data})=>{
        if(data.id!==id)return;
        if(data.error)return failed(data.error);
        clearTimeout(timer);cancel=null;
        timer=setTimeout(close,8000);
        resolve(data.output);
      };
      timer=setTimeout(()=>failed('Offline model timed out.'),40000);
      engine.postMessage({pixels,id,files:fresh?FitLabAssets.foreground.files:null},[pixels.buffer]);
    });
  }
  function input(image,start=0,span=1){
    const c=document.createElement('canvas');c.width=c.height=320;
    const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,320,320);
    g.imageSmoothingQuality='high';g.drawImage(image,0,start*image.naturalHeight,image.naturalWidth,span*image.naturalHeight,0,0,320,320);
    return g.getImageData(0,0,320,320).data;
  }
  function process(out,w,h,threshold){
    let low=1,high=0,sum=0,soft=0,border=0;
    const mask=new Uint8Array(w*h);
    for(const v of out){low=Math.min(v,low);high=Math.max(v,high)}
    if(!(high-low>.32&&high>.5))throw Error('No distinct subject.');
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const u=(x+.5)*320/w-.5,v=(y+.5)*320/h-.5;
      const i=Math.floor(v)*320+Math.floor(u),a=u%1,b=v%1;
      const score=(1-b)*((1-a)*out[i]+a*out[i+1])+b*((1-a)*out[i+320]+a*out[i+321]);
      const p=(score-low)/(high-low);
      if(p>.2&&p<.8)soft++;
      if(p>=threshold){
        mask[y*w+x]=1;sum++;
        if(!x||!y||x===w-1||y===h-1)border++;
      }
    }
    const coverage=sum/mask.length;
    if(coverage<.008||coverage>.94)throw Error('Subject too small or too large.');
    const ambiguity=soft/sum;
    return {mask,w,h,threshold,coverage,ambiguity,noise:0,method:'U²-Net P',
      review:ambiguity>.42||border>(w+h)*.06||coverage<.04};
  }
  // A chair seat can dominate the response. Retry a cropped view and
  // only join components that overlap the first prediction.
  async function supplement(image,out,start,span){
    const detail=await run(input(image,start,span));
    const q=[],seen=new Uint8Array(out.length);
    function add(i){
      if(i<0||i>=out.length||seen[i])return;
      const row=Math.floor(((Math.floor(i/320)+.5)-start*320)/span);
      if(row<0||row>=320)return;
      const p=detail[row*320+i%320];
      if(p<.32)return;
      seen[i]=1;q.push(i);out[i]=Math.max(p,out[i]);
    }
    out.forEach((v,i)=>{if(v>.6)add(i)});
    for(let k=0;k<q.length;k++){
      const i=q[k];
      if(i%320)add(i-1);
      if(i%320<319)add(i+1);
      add(i-320);add(i+320);
    }
  }
  async function predict(image,v,general=true,classic=false){
    const id=v.originalHash||v.url||image.currentSrc;
    const key=id&&general+'|'+classic+'|'+id;
    if(key&&cache.has(key))return cache.get(key);
    const field=FitSelection.pixels(image),{w,h}=field;
    const work=chain.then(async()=>{
      const out=await run(input(image));
      if(!general){
        const top=out.findIndex(x=>x>.55)/out.length;
        let last=out.length-1;while(last>=0&&out[last]<=.55)last--;
        const bottom=last/out.length;
        if(top>.31&&top<.54)await supplement(image,out,0,.55);
        if(bottom>.47&&bottom<.74){
          const extra=out.slice();
          await supplement(image,extra,.38,.62);
          // Reject a broad lower extension such as a cast shadow.
          let area=0,added=0,central=0;
          out.forEach((p,i)=>{if(p>.26)area++;else if(extra[i]>.26){added++;if(i<out.length*.58)central++}});
          if(classic||central>added*.15||added<area*.20)out.set(extra);
        }
      }
      return out;
    });
    chain=work.catch(()=>{});
    let result=process(await work,w,h,general ? .5 : .26);
    if(!general&&!classic)result=FitSupports(field,result);
    if(key){
      if(cache.size>=12)cache.delete(cache.keys().next().value);
      cache.set(key,result);
    }
    return result;
  }
  async function select(image,v,general=true,mode='auto'){
    if(v.seeds?.length||v.outline?.length||v.manualOutline?.length||v.confirmedSelection)
      return FitSelection.mask(image,v,general);
    let fast;
    try{fast=FitSelection.mask(image,v,general)}catch{fast=null}
    if(mode==='contrast'||(mode!=='neural'&&fast&&!fast.suspect&&fast.noise<35&&!fast.cropped))return fast;
    if(FitSelection.quality(FitSelection.pixels(image)).contrast<4)return fast;
    try{
      const result=await predict(image,v,general,mode==='classic');
      return FitSelection.mask(image,v,general,result);
    }catch(e){
      if(!fast)return null;
      fast.suspect=true;fast.reasons.push('Using contrast fallback. '+e.message);return fast;
    }
  }
  root.FitForeground={select,close,predict};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)close()});
  window.addEventListener('pagehide',()=>{close();cache.clear()});
})(window);
