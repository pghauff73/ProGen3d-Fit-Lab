(() => {
  'use strict';
  const $=id=>document.getElementById(id),avatar=$('fitAvatar'),sheet=$('coachSheet');
  const storage='progen3d.fitcoach.v1',current=FitLabProjectAI.current;
  let profile={notes:[],history:[]},message='',lastSpoken='',spokenAt=0;
  try{
    const stored=JSON.parse(localStorage.getItem(storage));
    if(Array.isArray(stored?.notes)&&Array.isArray(stored.history))profile=stored;
  }catch{}
  const report=msg=>$('coachStatus').textContent=msg;
  function persist(){
    try{localStorage.setItem(storage,JSON.stringify(profile));return true}
    catch{report('Local storage unavailable. Changes only last this session.');return false}
  }
  function unavailable(){
    $('coachVoice').checked=false;profile.voice=false;persist();
    report('No local speech voice. Install an offline English voice on the device.');
    FitLabObjectProject.notify('Local speech unavailable. See Fit coach for details.');
  }
  function speak(words){
    const line=words.slice(0,3300);
    if(window.FitLabVoice){FitLabVoice.speak(line);return}
    if(!window.speechSynthesis){if(line)unavailable();return}
    speechSynthesis.cancel();
    if(!line)return;
    const voices=speechSynthesis.getVoices(),voice=voices.find(v=>v.localService&&/^en/i.test(v.lang));
    if(!voice)return unavailable();
    const speech=new SpeechSynthesisUtterance(line);speech.voice=voice;
    speech.onerror=e=>{if(!['canceled','interrupted'].includes(e.error))unavailable()};
    speechSynthesis.speak(speech);
  }
  window.speechSynthesis?.getVoices();
  $('coachVoice').checked=!!profile.voice;
  $('coachVoice').onchange=()=>{
    profile.voice=$('coachVoice').checked;persist();
    speak(profile.voice?'Voice guidance enabled.':'');
  };
  function announce(value,level=''){
    if(!value)return;
    avatar.dataset.level=level;avatar.title=value;message=value;
    if(!profile.voice)return;
    const sentence=value.replace(/ · (?:\d+%|best [\d.]+)$/,'').replace(/^Detecting outline.*/,'Detecting outlines.');
    if(sentence===lastSpoken||(!level&&performance.now()-spokenAt<1100&& !value.includes('ready')))return;
    lastSpoken=sentence;spokenAt=performance.now();
    speak(sentence);
  }
  function record(p,scores,method,id){
    if(p.sample||!scores?.length||!scores.every(s=>Number.isFinite(s.iou)))return;
    const training=scores.filter(s=>s.role!=='holdout');
    if(!training.length)return;
    const score=FitEvidence.avg(training.map(s=>s.iou)),check=FitEvidence.avg(scores.filter(s=>s.role==='holdout').map(s=>s.iou));
    const entry={id,project:p.id,name:p.name,revision:p.inputRevision,time:Date.now(),method,score,check,views:training.length};
    profile.history=[entry,...profile.history.filter(r=>r.project!==p.id||r.revision!==p.inputRevision)].slice(0,60);
    persist();
  }
  const percent=value=>(value*100).toFixed(1)+'%';
  const average=rows=>rows.reduce((sum,r)=>sum+r.score,0)/rows.length;
  function advice(){
    const p=current(),history=peers(),tips=[];
    if(message&&p)tips.push(message);
    if(!p||!p.views.length)tips.push('Start with a front view against a plain, contrasting backdrop. Keep the entire object inside the frame.');
    if(p?.fitIssue)tips.push('Resolve the red item before continuing. Try one clear photo at a time.');
    const solid=p?.solid?.revision===p?.inputRevision?p?.solid:null;
    if(p?.candidate?.evidence)tips.push(FitEvidence.rows(p.candidate.evidence)+' · '+p.candidate.evidence.reason+'.');
    if(solid){
      if(solid.next)tips.push(solid.next);
      const weakest=solid.scores.reduce((a,b)=>a.iou<=b.iou?a:b);
      if(solid.uncertain?.length)tips.push('The foreground may be incomplete. Trace the entire object before interpreting overlap. This run is excluded from your rating.');
      else tips.push('Check the '+weakest.angle+'° view first. Its outline overlap is '+percent(weakest.iou)+'. Cyan marks missing volume and orange marks excess.');
      if(solid.scores.length===1)tips.push('A front silhouette alone cannot constrain depth. Add a right side photo.');
    }else if(p?.category==='chair'&&p.views.length<2)tips.push('The chair fitter needs two views. Add a second photo from the side.');
    if(history.length){
      const singles=history.filter(row=>row.views===1).length;
      if(singles)tips.push(singles+' of your last '+history.length+' productions used one image. Try matching a side view to check depth.');
      const best=history.reduce((a,b)=>a.score>=b.score?a:b);
      tips.push('Your strongest recent overlap was '+percent(best.score)+' with '+best.method+'. Compare its view count ('+best.views+') with this project.');
      if(history.length>=4){
        const half=Math.floor(history.length/2),d=100*(average(history.slice(0,half))-average(history.slice(half,half*2)));
        tips.push('Recent overlap changed by '+(d>=0?'+':'')+d.toFixed(1)+' percentage points. Compare similar shapes and photo counts before drawing conclusions.');
      }
    }
    const idea=profile.notes.find(n=>n.kind==='Idea'&&n.project===p?.id)||profile.notes.find(n=>n.kind==='Idea');
    if(idea)tips.push('Try your idea on a second capture and compare the weakest view. “'+idea.text+'”');
    return tips;
  }
  function context(){
    if(!$('coachShare').checked)return undefined;
    return {history:profile.history.slice(0,10).map(({method,score,views})=>({method,score,views})),
      notes:profile.notes.slice(0,8).map(({kind,text})=>({kind,text})),currentGuidance:advice()};
  }
  const node=(tag,x)=>{const n=document.createElement(tag);n.textContent=x;return n};
  function peers(){
    const last=profile.history[0];return profile.history.filter(v=>v.method===last?.method&&v.views===last.views).slice(0,10);
  }
  function show(){
    const recent=peers();
    $('coachScore').textContent=recent.length?profile.history.length+' productions · '+recent.length+' comparable · '+recent[0].method+' · Fit '+percent(average(recent))+' · Check '+FitEvidence.pct(FitEvidence.avg(recent.filter(x=>x.check!=null).map(x=>x.check))):'No saved productions yet';
    $('coachAdvice').replaceChildren(...advice().map(t=>node('p',t)));
    $('coachHistory').replaceChildren(...profile.history.map(r=>node('p',new Date(r.time).toLocaleDateString()+' · '+r.name+' · '+r.method+' · '+percent(r.score))));
    $('coachNotes').replaceChildren(...profile.notes.map(note=>{
      const article=document.createElement('article'),del=node('button','Remove');
      del.onclick=()=>{profile.notes=profile.notes.filter(n=>n!==note);persist();window.FitLabForgetChatContext?.();show()};
      article.append(del,node('strong',note.kind+' · '+note.name),node('p',note.text));return article;
    }));
  }
  function open(){show();sheet.showModal()}
  $('noteForm').onsubmit=e=>{
    e.preventDefault();
    const value=$('noteText').value.trim(),p=current();
    if(!value)return report('Enter a note or an idea.');
    if(/\b(?:sk-[A-Za-z0-9_-]{9,}|P3D1\.)/.test(value))return report('Keep credentials out of your notes.');
    profile.notes.unshift({text:value,kind:$('noteKind').value,project:p?.id,name:p?.name||'General'});
    if(persist())report('Entry saved on this device.');
    $('noteText').value='';show();
  };
  $('coachShare').onchange=()=>{
    window.FitLabForgetChatContext?.();
    report($('coachShare').checked?'Each AI chat can include your latest eight entries and ten fit scores.':'Upcoming AI messages will omit your notes and rating history.');
  };
  $('resetHistory').onclick=()=>{
    if(!confirm('Clear this device’s fit rating and history? Saved projects and notes will remain.'))return;
    profile.history=[];persist();window.FitLabForgetChatContext?.();show();
  };
  $('coachListen').onclick=()=>speak(advice().join(' '));
  $('coachClose').onclick=()=>sheet.close();
  $('coachAsk').onclick=()=>{sheet.close();window.FitLabAskCoach()};
  $('voiceSettings').onclick=()=>{$('aiSettings').close();open()};
  let origin,moved=false;
  function place(x,y){
    avatar.style.left=Math.max(4,Math.min(innerWidth-58,x))+'px';avatar.style.top=Math.max(4,Math.min(innerHeight-58,y))+'px';
    avatar.style.right=avatar.style.bottom='auto';
  }
  avatar.onpointerdown=e=>{
    moved=false;
    const r=avatar.getBoundingClientRect();
    origin={x:e.clientX,y:e.clientY,left:r.left,top:r.top};
    avatar.setPointerCapture(e.pointerId);
  };
  avatar.onpointermove=e=>{
    if(!origin)return;
    const dx=e.clientX-origin.x,dy=e.clientY-origin.y;
    if(Math.hypot(dx,dy)>6)moved=true;
    if(moved)place(origin.left+dx,origin.top+dy);
  };
  avatar.onlostpointercapture=avatar.onpointercancel=()=>origin=null;
  avatar.onclick=e=>{if(!moved||e.detail===0)open();moved=false};
  window.addEventListener('resize',()=>{if(avatar.style.left)place(avatar.offsetLeft,avatar.offsetTop)});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)speak('')});
  window.FitCoach={record,announce,context,unavailable,reply:value=>{if(profile.voice)speak(value)},
    clearStatus:()=>{message='';lastSpoken='';avatar.dataset.level='';avatar.title='Fit coach'}};
})();
