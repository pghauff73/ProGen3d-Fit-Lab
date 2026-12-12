(() => {
  'use strict';
  const keys=['yaw','pitch','roll','distance','zoom','fov','shiftX','shiftY','focus','aperture','turn','lift','keyAz','keyEl','key','ev'];
  const angles=new Set(['yaw','roll','keyAz','turn']);
  const capture=s=>({...Object.fromEntries(keys.map(k=>[k,s[k]])),pan:[...s.pan]});
  function sample(clip,time){
    const frames=clip.frames;
    const i=frames.findIndex(f=>f.time>time);
    if(i<1)return capture(frames[i===0?0:frames.length-1]);
    const a=frames[i-1],b=frames[i];
    let t=(time-a.time)/(b.time-a.time);
    if(clip.easing==='smooth')t=t*t*(3-2*t);
    if(clip.easing==='hold')t=0;
    const result={pan:a.pan.map((x,i)=>x+(b.pan[i]-x)*t)};
    for(const k of keys){
      let delta=b[k]-a[k];
      if(angles.has(k)&&Math.abs(delta)>180)delta-=Math.sign(delta)*360;
      const v=a[k]+t*delta;
      result[k]=angles.has(k)?((v+540)%360)-180:v;
    }
    return result;
  }
  function create(model,context){
    const {host,node,draw,heading,help,range,say,download,updateValue}=context;
    const presets=()=>({version:'fitlab-motion/1',easing:'linear',loop:true,
      frames:[0,120,-120,0].map((turn,i)=>({...capture(context.current()),time:i*2,turn}))});
    let clip=structuredClone(model.motion||presets()),time=0,request=0,play;
    function pause(){
      cancelAnimationFrame(request);request=0;
      if(play)play.textContent='▶ Play';
    }
    function persist(){
      model.motion=structuredClone(clip);
      model.saveMotion?.(model.motion).then(ok=>say(ok?'Motion saved on this device.':'Save failed. Export motion JSON to keep a copy.'));
    }
    function show(){
      heading('➜ 05 / 05 · Motion preview');
      const row=node('div'),scrub=node('input'),position=node('input'),list=node('div');
      row.className=list.className='st-actions';
      const duration=()=>clip.frames.at(-1).time;
      function button(id,label,fn,container=row){
        const b=node('button',label);b.id='st'+id;b.onclick=fn;container.append(b);return b;
      }
      function clock(){
        position.value=time.toFixed(2);scrub.value=time;
        [...list.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(Math.abs(clip.frames[i].time-time)<.005)));
      }
      function seek(t){
        time=t;
        Object.assign(context.current(),sample(clip,t));
        for(const key of ['turn','lift','yaw','pitch','keyAz','ev'])updateValue(key);
        clock();draw(true);
      }
      play=button('Play','▶ Play',()=>{
        if(request){pause();return}
        if(time>=duration())time=0;
        play.textContent='Ⅱ Pause';
        const start=performance.now()-time*1000;
        function tick(now){
          let t=Math.max(0,(now-start)/1000);
          if(t>=duration()&&!clip.loop){pause();seek(duration());return}
          seek(t%duration());request=requestAnimationFrame(tick);
        }
        request=requestAnimationFrame(tick);
      });
      button('Rewind','↤ Start',()=>{pause();seek(0)});
      const loop=node('input'),wrap=node('label','Loop ');
      loop.type='checkbox';loop.checked=clip.loop;loop.onchange=()=>{clip.loop=loop.checked;persist()};
      wrap.prepend(loop);row.append(wrap);
      const ease=node('select');
      ease.id='stEase';ease.setAttribute('aria-label','Interpolation');
      for(const [value,text] of [['linear','Linear'],['smooth','Ease in / out'],['hold','Hold']])ease.add(new Option(text,value));
      ease.value=clip.easing;ease.onchange=()=>{pause();clip.easing=ease.value;persist();seek(time)};
      row.append(ease);host.append(row);
      const timeline=node('div');timeline.className='st-option';
      Object.assign(scrub,{type:'range',id:'stTime',min:0,step:.01});
      Object.assign(position,{type:'number',id:'stSeconds',min:0,max:120,step:.01});
      scrub.setAttribute('aria-label','Scrub motion');position.setAttribute('aria-label','Keyframe time in seconds');
      position.onchange=()=>{
        pause();
        if(!Number.isFinite(position.valueAsNumber)||!position.checkValidity()){clock();return}
        time=position.valueAsNumber;clock();
      };
      scrub.oninput=()=>{pause();seek(scrub.valueAsNumber)};
      timeline.append(node('span','Time (s)'),scrub,position);host.append(timeline,list);
      function refresh(){
        list.replaceChildren();scrub.max=duration();
        clip.frames.forEach((f,i)=>button('Key'+i,f.time+'s',()=>{pause();seek(f.time)},list));
        clock();
      }
      refresh();
      const actions=node('div');actions.className='st-actions';host.append(actions);
      function store(remove){
        pause();
        const t=Number(time.toFixed(2));
        const frames=clip.frames.filter(f=>f.time!==t);
        if(remove&&frames.length===clip.frames.length){say('Select a keyframe first.');return}
        if(remove&&(frames.length<2||t===0)){say('Keep the start and at least one more keyframe.');return}
        if(!remove){
          if(frames.length>=64){say('Use at most 64 keyframes.');return}
          frames.push({...capture(context.current()),time:t});frames.sort((a,b)=>a.time-b.time);
        }
        clip.frames=frames;time=Math.min(t,duration());persist();refresh();seek(time);
      }
      button('Capture','Set key',()=>store(false),actions);
      button('DeleteKey','Delete key',()=>store(true),actions);
      button('Turntable','Reset spin',()=>{
        pause();
        if(!confirm('Replace this timeline with a six-second rotation?'))return;
        clip=presets();time=0;loop.checked=true;ease.value=clip.easing;persist();refresh();seek(0);
      },actions);
      button('MotionFile','Motion JSON',()=>download('fitlab-motion.json',JSON.stringify(clip,null,2)),actions);
      help('Scrub or enter seconds, pose the chair and tap Set key. At an existing time this replaces the key. Enter a later time to extend the clip to 120 s.');
      range('turn','Chair turn °',-180,180,.1);range('lift','Lift × height',0,1,.01);
      range('yaw','Camera yaw °',-180,180,.1);range('pitch','Pitch °',-89.9,89.9,.1);
      range('keyAz','Key light °',-180,180,1);range('ev','Exposure EV',-12,12,.05);
      help('Keys include orbit, pan, zoom, lens, focus, light power and elevation. Rotations take the shorter path. Use intermediate keys for full turns.');
      if(!model.saveMotion)help('This example keeps changes until close. Export the timeline to keep it.');
    }
    return {show,pause};
  }
  window.FitLabMotion={create,sample};
})();
