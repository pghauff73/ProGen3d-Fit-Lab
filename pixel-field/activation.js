// Shared boot gate for the offline, static and Android editions.
// Only the issuer's public P-256 SubjectPublicKeyInfo belongs in this file.
(() => {
  'use strict';
  const publicKey = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE8Yh/d2F3/uyYf6SiXmWf+/9g7rU0LPcw5xogNR6kc4t01kya3Z/aQ5mzPWVS4yWrYQQOrqEY5qA92cxqlWQZzA==';
  const storageKey='progen3d.fitlab.activation.v1';
  const content=document.getElementById('licensedContent');
  const native=window.FitLabLicense;
  const embedded=document.documentElement.classList.contains('embedded');
  const product=content.dataset.product;
  const bytes=s=>Uint8Array.from(atob(s),v=>v.charCodeAt(0));
  let verifier,active,sessionOnly=false,launched=false,timer,busy=false;
  async function verify(input){
    const token=input.replace(/\s/g,'');
    const parts=/^P3D1\.([0-9a-f]{16})\.(0|[1-9]\d{0,11})\.([A-Za-z0-9_-]{85}[AQgw])$/.exec(token);
    const invalid='Invalid key. Paste the complete Fit Lab activation key.';
    if(!parts||Number(parts[2])>253402300799)throw Error(invalid);
    if(!globalThis.crypto?.subtle)throw Error('Open the downloaded HTML directly in Chrome or Edge, or use HTTPS or localhost.');
    verifier??=crypto.subtle.importKey('spki',bytes(publicKey),
      {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    const signature=bytes(parts[3].replace(/-/g,'+').replace(/_/g,'/'));
    const message=new TextEncoder().encode(token.slice(0,token.lastIndexOf('.')));
    if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},await verifier,signature,message))
      throw Error(invalid);
    const until=Number(parts[2])*1000;
    if(until&&until<=Date.now())throw Error('This activation key has expired. Enter a new key.');
    return {token,id:parts[1],until};
  }

  const dialog=document.createElement('dialog');
  dialog.id='flActivation';
  dialog.setAttribute('aria-labelledby','flTitle');
  dialog.innerHTML=`
    <style>
      #flActivation{background:white;color:#153146;color-scheme:light;border:none;padding:0;margin:auto;
        width:min(440px,calc(100vw - 32px));max-width:100%;max-height:calc(100% - 32px);overflow:auto;
        border-radius:18px;box-shadow:0 24px 85px #15314620;text-align:left;font:15px/1.5 system-ui,sans-serif}
      #flActivation::backdrop{background:radial-gradient(ellipse at 25% 10%,#f2fcfb,#dfebf4)}
      #flActivation *{box-sizing:border-box;user-select:text}
      #flActivation [hidden]{display:none!important}
      #flActivation form{padding:clamp(20px,5vw,32px);margin:0;display:grid;gap:14px}
      #flActivation p,#flActivation h1{margin:0;white-space:normal;line-height:1.45}
      #flActivation h1{font-size:25px;color:#102a43;font-weight:720;letter-spacing:-.8px}
      #flActivation .flBrand{display:flex;align-items:center;gap:10px;color:#006c73;font-weight:750;font-size:15px}
      #flActivation svg{background:#0c3a4f;padding:6px;border-radius:10px}
      #flActivation label{display:grid;gap:7px;font-weight:650;font-size:14px;color:#153146}
      #flActivation textarea{display:block;background:#f7fafc;resize:vertical;border-radius:10px;
        width:100%;min-height:100px;line-height:1.5;padding:12px;border:1px solid #abc3d3;color:#19394f;
        font:14px/1.5 monospace;overflow-wrap:anywhere;white-space:pre-wrap}
      #flActivation :focus-visible{outline:3px solid #28a0a4;outline-offset:2px}
      #flActivation button{display:block;cursor:pointer;width:100%;font:650 15px/1.25 system-ui;
        color:white;background:#066576;border-radius:10px;min-height:46px;border:0;padding:10px}
      #flActivation button:disabled{opacity:.6;cursor:wait}
      #flActivation button[type=button]{background:#eff5f7;color:#19435a}
      #flActivation #flRemove{background:white;color:#9c392e}
      #flActivation #flError{color:#993627;font-size:14px}
      #flActivation #flError:empty{display:none}
      #flActivation small{font-size:13px;color:#526b7d}
      #flActivation #flInfo{overflow-wrap:anywhere;color:#3a586e}
    </style>
    <form autocomplete="off">
      <div class="flBrand"><svg width="36" height="36" viewBox="0 0 32 32" fill="none" stroke="#9df1da" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><path d="M16 2 28 9v14l-12 7-12-7V9zM4 9l12 7 12-7M16 16v14M10 5.5l12 7"/></svg>ProGen3D</div>
      <h1 id="flTitle"></h1><p id="flInfo"></p>
      <label for="flKey">Activation key
        <textarea id="flKey" rows="4" maxlength="256" placeholder="P3D1.…" autocapitalize="off" autocomplete="off" spellcheck="false" required></textarea>
      </label>
      <p id="flError" role="alert"></p>
      <button id="flSubmit" type="submit">Activate</button>
      <button id="flCancel" type="button">Return to app</button>
      <button id="flRemove" type="button">Remove key from this device</button>
      <small>Verified offline. The key is saved locally when storage is available. Keep a copy for other installs.</small>
    </form>`;
  document.body.append(dialog);
  const el=id=>dialog.querySelector('#fl'+id);
  const error=message=>el('Error').textContent=message;
  function show(message=''){
    el('Title').textContent=active?'Manage activation':'Activate '+product;
    el('Info').textContent=active?'Key '+active.id+' · '+
      (active.until?'Expires '+new Date(active.until).toISOString().slice(0,10)+' at 00:00 UTC':'No expiry')+
      (sessionOnly?' · This session only':''):'Use your ProGen3D key for Fit Lab and Pixel Field. Paste the key from your licence file.';
    el('Key').value='';
    el('Remove').textContent='Remove key from this device';
    el('Cancel').hidden=el('Remove').hidden=!active;
    el('Submit').textContent=active?'Replace key':'Activate';
    error(message);
    if(!dialog.open)dialog.showModal();
  }
  function lock(message){
    clearTimeout(timer);
    active=null;sessionOnly=false;
    show(message);
  }
  function checkExpiry(){
    clearTimeout(timer);
    if(!active?.until)return;
    const ms=active.until-Date.now();
    if(ms<=0)lock('Activation expired. Enter a new key to continue.');
    else timer=setTimeout(checkExpiry,Math.min(ms,3600000));
  }
  function launch(license){
    active=license;checkExpiry();
    if(!active)return;
    el('Key').value='';dialog.close();
    if(launched)return;
    launched=true;
    // Install the inert template only after verification. Preserve classic
    // script order and leave non-executable worker source elements intact.
    const scripts=Array.from(content.content.querySelectorAll('script:not([type="text/plain"])'),source=>{
      const anchor=document.createComment('script');
      source.replaceWith(anchor);
      return ()=>{
        const script=document.createElement('script');
        for(const attr of source.attributes)script.setAttribute(attr.name,attr.value);
        script.textContent=source.textContent;
        anchor.replaceWith(script);
      };
    });
    content.replaceWith(content.content);
    const manage=document.getElementById('manageActivation');
    manage.onclick=()=>show();
    if(sessionOnly)manage.textContent='Key · session only';
    // Same-origin srcdoc frames verify the signature again, even when disk
    // storage is disabled for local files.
    if(!embedded)window.FitLabFrameLicense=()=>active?.token;
    for(const start of scripts)start();
  }
  function save(token){
    if(native){
      if(!native.store(token))throw Error('Android could not save this key. Check the device time and try again.');
      return;
    }
    try{
      if(token)localStorage.setItem(storageKey,token);
      else localStorage.removeItem(storageKey);
      sessionOnly=false;
    }catch{
      if(!token&&!sessionOnly)throw Error('Storage is unavailable. Clear the saved key in browser settings.');
      sessionOnly=true;
    }
  }
  dialog.oncancel=e=>{if(!active||busy)e.preventDefault()};
  el('Cancel').onclick=()=>dialog.close();
  el('Remove').onclick=()=>{
    if(!active||busy)return;
    if(el('Remove').textContent!=='Confirm removal'){
      el('Remove').textContent='Confirm removal';
      error('Save your work first. This will lock the app. Saved projects will remain.');
      return;
    }
    try{
      save('');
      if(!native)lock('Key removed.');
    }catch(e){error(e.message)}
  };
  dialog.querySelector('form').onsubmit=async event=>{
    event.preventDefault();
    if(busy)return;
    busy=true;el('Submit').disabled=true;
    try{
      const license=await verify(el('Key').value);
      save(license.token);
      if(native)el('Info').textContent='Opening the activated workspace…';
      else launch(license);
    }catch(e){error(e.message)}
    finally{busy=false;el('Submit').disabled=false}
  };
  async function restore(){
    let key;
    try{
      if(native)key=native.current();
      else if(embedded&&window.parent!==window)key=window.parent.FitLabFrameLicense?.();
      else key=localStorage.getItem(storageKey);
    }catch{sessionOnly=true}
    if(!key){lock('');return}
    try{launch(await verify(key))}catch(e){lock(e.message)}
  }
  window.addEventListener('pageshow',checkExpiry);
  document.addEventListener('visibilitychange',checkExpiry);
  if(!native&&!embedded)window.addEventListener('storage',event=>{
    if(event.key===storageKey||event.key===null)restore();
  });
  restore();
})();
