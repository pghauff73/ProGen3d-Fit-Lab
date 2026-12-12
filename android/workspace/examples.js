// Only trusted, bundled viewers run in this dialog. Drop the frame on close
// to release the clock's audio context and the table's WebGL textures.
(()=>{
  const $=id=>document.getElementById(id);
  const dialog=$('exampleDialog'),content=$('exampleContent');
  const save=(name,text)=>{
    if(window.FitLabAndroid){
      $('exampleStatus').textContent=FitLabAndroid.saveText(name,text)?'Select a destination.':'Finish the pending export.';
      return;
    }
    const a=document.createElement('a');
    a.download=name;
    a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}));
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  };
  function open(name,title){
    const frame=document.createElement('iframe');
    frame.title=title;
    frame.onload=()=>{frame.contentWindow.fitLabExport=save};
    frame.srcdoc=FitLabAssets[name];
    $('exampleTitle').textContent=title;
    $('exampleStatus').textContent='';
    content.replaceChildren(frame);dialog.showModal();
  }
  $('clockHome').onclick=()=>open('clock','Orange clock');
  $('tableHome').onclick=()=>open('table','Pedestal table');
  $('exampleClose').onclick=()=>dialog.close();
  dialog.onclose=()=>content.replaceChildren();
  window.FitLabCloseExample=()=>{if(!dialog.open)return false;dialog.close();return true};
})();
