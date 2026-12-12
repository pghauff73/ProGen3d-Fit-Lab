<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Fit Lab · Issue activation keys</title>
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#17314b;background:#e8f2f7}
main{max-width:620px;margin:5vh auto;padding:clamp(20px,5vw,42px);background:white;border-radius:18px;box-shadow:0 12px 44px #18385816}
header{font-weight:750;color:#006469;display:flex;align-items:center;justify-content:space-between;gap:12px}
header span{font-size:13px;padding:5px 10px;background:#fff1d7;color:#793d04;border-radius:7px}
h1{font-size:clamp(25px,6vw,32px);letter-spacing:-1px;margin:22px 0 8px}p{margin:6px 0 18px}
form{display:grid;gap:16px}label{font-weight:630;display:grid;gap:6px;font-size:14px;min-width:0}
input,textarea{width:100%;padding:12px 10px;font:inherit;font-weight:400;line-height:1.5;border:1px solid #aec4d3;border-radius:9px;background:#f7fbfc;color:#142f48}
button,a{font:650 15px system-ui;padding:13px 16px;border-radius:9px;background:#036375;border:0;color:#fff;cursor:pointer;text-decoration:none;display:inline-block}
button:disabled{opacity:.6;cursor:wait}a{color:#17314b;background:#ecf5f8;margin:8px 0}
textarea{resize:vertical;overflow-wrap:anywhere;font:15px/1.45 monospace}
small{font-weight:400;color:#476075}#status{color:#9b361e;font-size:14px;margin-top:12px}
#status:empty{display:none}#result{margin-top:22px;border-top:1px solid #dae6ed;padding-top:16px}
</style></head>
<body><main>
<header>ProGen3D Fit Lab<span>Private issuer</span></header>
<h1>Issue an activation key</h1>
<p>One key activates Fit Lab and Pixel Field on Android and in supported browsers. Send the recipient only the generated text file.</p>
<form autocomplete="off">
<label>Private signing file
<input id="pem" type="file" accept=".pem" required>
<small>Choose signing-key.pem from your private kit. It stays on this device.</small></label>
<label>Last valid day in UTC · optional<input type="date" id="end" max="9999-12-30">
<small>Leave blank for a permanent key. Dated keys expire at the start of the next UTC day.</small></label>
<button id="generate">Generate key</button>
</form>
<div id="status" role="alert"></div>
<section id="result" hidden aria-live="polite">
<label id="caption" for="token"></label>
<textarea readonly spellcheck="false" rows="4" id="token"></textarea>
<button id="copy" type="button">Copy key</button> <a id="download">Download key file</a>
</section>
</main>
<script>
'use strict';
const $=id=>document.getElementById(id);
const decode=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
const pinned='__PUBLIC_SPKI__';
const algorithm={name:'ECDSA',namedCurve:'P-256'};
const hash={name:'ECDSA',hash:'SHA-256'};
const end=$('end');
end.min=new Date().toISOString().slice(0,10);
function reset(){
  $('result').hidden=true;
  $('token').value='';
  $('copy').textContent='Copy key';
  $('status').textContent='';
  URL.revokeObjectURL($('download').href);
  $('download').removeAttribute('href');
}
end.oninput=$('pem').onchange=reset;
document.querySelector('form').onsubmit=async e=>{
  e.preventDefault();
  reset();
  const file=$('pem').files[0];
  if(!file)return;
  $('generate').disabled=true;
  try{
    if(!globalThis.crypto?.subtle)throw Error('Open this file directly in Chrome or Edge.');
    const expiry=end.value?(end.valueAsNumber+86400000)/1000:0;
    if(expiry&&expiry*1000<=Date.now())throw Error('Select today or a later date.');
    if(file.size>4096)throw Error('Choose the private PEM file.');
    const body=(await file.text()).trim().match(/^-----BEGIN PRIVATE KEY-----([a-zA-Z0-9+/=\s]+)-----END PRIVATE KEY-----$/);
    if(!body)throw Error('Choose signing-key.pem from your private kit.');
    const key=await crypto.subtle.importKey('pkcs8',decode(body[1]),algorithm,false,['sign']);
    const pub=await crypto.subtle.importKey('spki',decode(pinned),algorithm,false,['verify']);
    const id=Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,'0')).join('');
    const data='P3D1.'+id+'.'+expiry, message=new TextEncoder().encode(data);
    const sig=await crypto.subtle.sign(hash,key,message);
    if(!await crypto.subtle.verify(hash,pub,sig,message))throw Error('The signing file belongs to a different issuer.');
    const token=data+'.'+btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    $('caption').textContent=id+' · '+(expiry?'Valid through '+end.value+' UTC':'Permanent');
    $('token').value=token;
    $('download').download='Fit-Lab-'+id+'.txt';
    $('download').href=URL.createObjectURL(new Blob([token+'\n'],{type:'text/plain'}));
    $('result').hidden=false;
  }catch(e){$('status').textContent=e.message}
  finally{$('generate').disabled=false}
};
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('token').value);$('copy').textContent='Copied'}
  catch{$('token').select();$('status').textContent='Copy the selected key using your browser.'}
};
</script></body></html>
