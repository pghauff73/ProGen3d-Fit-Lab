// One correction tool for both fitting routes. Persist points, not a second photograph.
((root)=>{
  const $=id=>document.getElementById(id);
  root.inspectSubject=async function(v,mode='subject'){
    const host=FitLabObjectProject,project=FitLabProjectAI.current(),dialog=$('outlineDialog'),canvas=$('outlineCanvas');
    let image;
    try{image=await host.loadImage(v.url)}catch{return host.notify('Cannot decode this photo. Retake it.')}
    if(project!==FitLabProjectAI.current())return;
    const ref=mode==='corners',f=FitSelection.pixels(image),g=canvas.getContext('2d');
    let points=ref?[...(v.corners||[])]:[...(v.manualOutline||v.outline.map(p=>[p.x,p.y]))];
    let seeds=[...(v.seeds||[])],painted,estimate=v.confirmedSelection;
    if(!ref&&!estimate){
      try{estimate=await FitForeground.select(image,{url:v.url,originalHash:v.originalHash,id:v.id},!!project.category&&project.category!=='chair',project.selectionMethod)}
      catch{estimate=null}
      if(project!==FitLabProjectAI.current()||dialog.open)return;
    }
    const names=['Front left','Front right','Rear right','Rear left'];
    $('outlineTitle').textContent=ref?'Reference square':'Check subject';
    $('selectionModes').hidden=$('outlineAuto').hidden=ref;
    const actions=$('selectionModes').querySelectorAll('button');
    function paint(){
      const tracing=ref||mode==='trace';
      for(const b of actions)b.setAttribute('aria-pressed',b.dataset.mode===mode);
      $('outlineGuide').textContent=ref?(points.length===4?'Check the four named corners before saving.':'Tap '+names[points.length]+' on the square. Keep the same physical order in every view.'):
        tracing?'Tap the complete boundary in order. The last point joins the first.':
        mode==='subject'?'Tap inside the object. Add more points to include missing parts. Blue shows the selection.':'Tap unwanted areas. Switch to Subject + to recover missing parts.';
      if(tracing){
        const scale=Math.min(1,960/Math.max(image.naturalWidth,image.naturalHeight));
        canvas.width=Math.round(image.naturalWidth*scale);canvas.height=Math.round(image.naturalHeight*scale);
        g.drawImage(image,0,0,canvas.width,canvas.height);
      }else{
        painted=seeds.length?FitSelection.segment(f,seeds):estimate;
        FitSelection.overlay(canvas,image,painted||{...f,mask:[]});
      }
      const w=canvas.width,h=canvas.height,r=Math.max(w,h)/80;
      if(tracing){
        g.beginPath();for(const [x,y] of points)g.lineTo(x*w,y*h);
        if(points.length>=3){g.closePath();g.fillStyle='#1767ff39';g.fill()}
        g.strokeStyle='#1649f2';g.lineWidth=r*.45;g.stroke();
      }
      const marks=tracing?points.map(([x,y])=>({x,y,inside:true})):seeds;
      for(const [j,p] of marks.entries()){
        g.beginPath();g.arc(p.x*w,p.y*h,r,0,Math.PI*2);g.fillStyle=p.inside?'#00aa80':'#e54526';g.fill();
        g.lineWidth=.35*r;g.strokeStyle='white';g.stroke();
        if(ref){g.font='bold '+(2.4*r)+'px sans-serif';g.fillStyle='#112649';g.strokeText(j+1,p.x*w+r,p.y*h);g.fillText(j+1,p.x*w+r,p.y*h)}
      }
      $('outlineUndo').disabled=!marks.length;
      $('outlineUse').disabled=ref?points.length!==4:tracing?points.length<3:!painted;
      $('outlineUse').textContent=ref?'Save corners':tracing?'Apply outline':'Confirm subject';
    }
    for(const b of actions)b.onclick=()=>{mode=b.dataset.mode;paint()};
    canvas.onclick=e=>{
      const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
      if(ref&&points.length===4)return;
      if(ref||mode==='trace')points.push([x,y]);
      else seeds.push({x,y,inside:mode==='subject'});
      paint();
    };
    $('outlineUndo').onclick=()=>{(ref||mode==='trace'?points:seeds).pop();paint()};
    $('outlineClear').onclick=()=>{if(ref||mode==='trace')points=[];else seeds=[];paint()};
    function reset(){
      delete v.confirmedSelection;delete v.seeds;delete v.manualOutline;delete v.approvedMask;v.outline=[];
    }
    function finish(){dialog.close();host.revise(project,v)}
    $('outlineUse').onclick=()=>{
      if(ref)v.corners=points;
      else{
        reset();
        if(mode==='trace')v.outline=points.map(([x,y])=>({x,y}));
        else if(seeds.length)v.seeds=seeds;
        else if(painted){
          const {w,h,mask,method,coverage}=painted;
          v.confirmedSelection={w,h,mask,method,coverage};
        }
        v.approvedMask=true;
      }
      finish();
    };
    $('outlineAuto').onclick=()=>{reset();finish()};
    $('outlineClose').onclick=()=>dialog.close();
    paint();dialog.showModal();
  };
})(window);
