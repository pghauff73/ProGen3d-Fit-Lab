(()=>{
  'use strict';
  const $=id=>document.getElementById(id),projects=FitLabFieldProject,dialog=$('fieldDialog');
  const pending=new Map(),flowEvent=window.FitLabFlowEvent;
  let serial=0,frame,current,original,token=0;
  window.FitLabFlowEvent=(id,kind,data)=>{
    const request=pending.get(id);
    if(!request)return flowEvent?.(id,kind,data);
    if(kind==='progress'||kind==='notice')return;
    pending.delete(id);
    if(kind==='result')request.resolve(data);
    else request.reject(Error(data?.message||String(data||'Source unavailable')));
  };
  function cancel(){
    ++token;
    if(pending.size)window.FitLabFlow?.cancel();
    for(const job of pending.values())job.reject(Error('Cancelled'));
    pending.clear();
    original?.close?.();original=null;
  }
  function crop(source,roi){
    if(pending.size)cancel();
    const id='field-'+(++serial);
    return new Promise((resolve,reject)=>{
      pending.set(id,{resolve,reject});
      if(!window.FitLabFlow?.submit(JSON.stringify({id,action:'crop',source,roi,x:roi.x,y:roi.y}))){
        pending.delete(id);reject(Error('Original unavailable or decoder busy. Reopen this view.'));
      }
    });
  }
  const status=s=>{$('fieldStatus').textContent=s};
  function download(name,text){
    if(window.FitLabAndroid){
      status(FitLabAndroid.saveText(name,text)?'Choose where to save the file.':'Finish the pending save or choose a smaller export.');
    }else{
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([text],{type:name.endsWith('.json')?'application/json':'text/csv'}));
      a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
    }
  }
  function saveCSV(text,label){
    download('field-'+label.replace(/[^a-zA-Z0-9._-]/g,'-')+'.csv',text);
  }
  async function save(){
    const {p,v}=current;
    if(!v)return;
    try{
      const snapshot=frame.contentWindow.fieldRecord();
      const pixelField=FitLabFields.parse({...snapshot,source:FitLabFields.source(v),
        revision:(v.pixelField?.revision||0)+1,version:FitLabFields.version},v);
      const next=p.views.map(item=>item===v?{...item,pixelField}:item);
      if(!await projects.edit(p,{views:next}))throw Error('The project could not be saved.');
      current.v=next.find(item=>item.id===v.id);
      status('Saved grid and '+pixelField.trace.length+' ridge points on this photo.');
      return true;
    }catch(e){status(e.message)}
  }
  function mount(p,v){
    cancel();
    current={p,v};status('');
    const f=document.createElement('iframe');
    f.title='Pixel Field measurements';
    const host={saveCSV};
    if(v){
      const source=FitLabFields.source(v);
      if(!source.width||!source.height||(!v.originalFile&&!v.fixtureMask&&!v.originalHash)){
        $('fieldContent').replaceChildren('This older preview has no original. Import its full-resolution photo for new measurements.');return;
      }
      host.view={...source,name:v.name,preview:v.url,record:v.pixelField?FitLabFields.parse(v.pixelField,v):null};
      host.read=async(ctx,x,y,width,height)=>{
        const active=token;
        if(v.originalHash && !v.originalFile){
          const result=await crop(v.originalHash,{x,y,width,height});
          if(result.sha256!==v.originalHash||result.imageWidth!==source.width||result.imageHeight!==source.height)
            throw Error('The photo identity or orientation changed.');
          const img=new Image();img.src=result.crop.image;await img.decode();
          if(img.naturalWidth!==width||img.naturalHeight!==height)throw Error('Invalid source tile.');
          ctx.drawImage(img,0,0);
        }else{
          if(!original){
            const bitmap=await createImageBitmap(v.originalFile||await (await fetch(v.url)).blob());
            if(active!==token){bitmap.close();throw Error('Cancelled');}
            if(bitmap.width!==source.width||bitmap.height!==source.height){bitmap.close();throw Error('Photo size mismatch');}
            original=bitmap;
          }
          ctx.drawImage(original,x,y,width,height,0,0,width,height);
        }
      };
    }
    f.fieldHost=host;
    f.srcdoc=FitLabAssets.field;
    $('fieldContent').replaceChildren(f);frame=f;
  }
  function open(project,selected){
    const views=project?.views||[];
    if(project&&!views.length)return;
    $('fieldPick').replaceChildren(...views.map(v=>new Option(v.name,v.id)));
    const v=views.find(v=>v.id===selected)||views[0];
    if(v)$('fieldPick').value=v.id;
    $('fieldActions').hidden=!project;
    $('fieldTitle').textContent=project?'Pixel Field':'Pixel Field · Chair seam';
    dialog.showModal();mount(project,v);
  }
  $('fieldPick').onchange=()=>{const p=current.p;mount(p,p.views.find(v=>v.id===$('fieldPick').value))};
  $('fieldSave').onclick=save;
  $('fieldExport').onclick=async()=>{
    if(!await save())return;
    const data=FitLabFields.pack(current.p);
    if(data.views.length)download('pixel-field.json',JSON.stringify(data));
  };
  async function restore(json){
    if(!dialog.open||!current?.p||!json)return;
    const {p,v}=current;
    try{
      const views=FitLabFields.restore(p,json);
      if(!confirm('Replace the saved measurements for the matched views?'))return;
      if(!await projects.edit(p,{views}))throw Error('Storage unavailable.');
      mount(p,views.find(row=>row.id===v.id));status('Restored matching views.');
    }catch(e){status(e.message)}
  }
  window.FitLabRestoreFields=restore;
  $('fieldImport').onclick=()=>window.FitLabAndroid?FitLabAndroid.pickFields():$('fieldFile').click();
  $('fieldFile').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';
    if(file && file.size<=8000000)await restore(await file.text());else status('Choose a JSON file up to 8 MB.');
  };
  $('fieldClose').onclick=()=>dialog.close();
  dialog.onclose=()=>{cancel();current=null;frame=null;$('fieldContent').replaceChildren()};
  window.FitLabCloseField=()=>{if(!dialog.open)return false;dialog.close();return true};
  $('fieldHome').onclick=()=>open(null);
  for(const id of ['fieldPatch','fieldGallery','fieldResult','fieldReview'])$(id).onclick=()=>open(projects.current(),projects.selected());
})();
