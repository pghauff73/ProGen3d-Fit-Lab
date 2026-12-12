// Android delegates full resolution capture to the system camera. Desktop
// browsers open a user-approved live stream until one frame is taken.
(() => {
  'use strict';
  const $=id=>document.getElementById(id),dlg=$('liveCapture'),video=$('liveFeed');
  let request=null;
  function stop(){
    video.srcObject?.getTracks().forEach(track=>track.stop());
    video.srcObject=null;
  }
  function finish(ok){
    const current=request;
    request=null;stop();dlg.close();
    if(!ok&&current)FitLabProjectImportDone('Camera cancelled.',0);
  }
  $('liveClose').onclick=()=>finish(false);
  dlg.oncancel=e=>{e.preventDefault();finish(false)};
  window.addEventListener('pagehide',()=>finish(false));
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&request)finish(false)});
  $('liveSnap').onclick=async()=>{
    const ticket=request;
    if(!ticket||!video.videoWidth)return;
    $('liveSnap').disabled=true;
    const c=document.createElement('canvas');
    c.width=video.videoWidth;c.height=video.videoHeight;
    c.getContext('2d').drawImage(video,0,0);
    stop();
    const frame=await new Promise(resolve=>c.toBlob(resolve,'image/png'));
    if(ticket!==request)return;
    finish(true);
    if(!frame){FitLabProjectImportDone('Camera frame unavailable. Choose a photo.',1);return}
    const dt=new DataTransfer();
    dt.items.add(new File([frame],'Camera-'+Date.now()+'.png',{type:'image/png'}));
    const field=$('projectFiles');field.files=dt.files;field.dispatchEvent(new Event('change'));
  };
  window.FitLabBrowserCamera=async()=>{
    const ticket=request={};
    $('liveInfo').dataset.level='';
    $('liveSnap').disabled=true;
    $('liveInfo').textContent='Allow camera access for this shot. No microphone is used.';
    dlg.showModal();
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:1920},height:{ideal:1440},facingMode:{ideal:'environment'}}});
      if(request!==ticket){stream.getTracks().forEach(track=>track.stop());return}
      video.srcObject=stream;await video.play();
      if(request!==ticket)return;
      $('liveSnap').disabled=false;
      $('liveInfo').textContent='Keep the entire object inside the frame.';
    }catch{
      if(request!==ticket)return;
      stop();
      $('liveInfo').textContent='Camera unavailable. Check site permission or close this panel and use Add photos.';
      $('liveInfo').dataset.level='error';
    }
  };
})();
