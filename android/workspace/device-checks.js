// Explicit local test. Export contains resource measurements and event states only.
(()=>{
  const el=id=>document.getElementById(id),panel=el('deviceCheck'),button=el('runCheck');
  const report={workload:'192 × 192 chair projections',samples:[],frames:0,reason:'Idle'};
  const mb=x=>(x/1048576).toFixed(1);
  let interval,timer,begin,active=false;
  function sample(){
    let m={};
    try{m=JSON.parse(window.FitLabDevice?.sample()||'{}')}catch{}
    const time=new Date().toISOString();
    const line={time,frames:report.frames,...m};
    report.samples.push(line);
    if(report.samples.length>900)report.samples.shift();
    const thermal=['normal','light','moderate','severe','critical','emergency','shutdown'][m.thermal]||'unavailable';
    el('checkStats').textContent=m.api?'Android API '+m.api+' · Java heap '+mb(m.heapBytes)+' / '+mb(m.maxHeapBytes)+
      ' MiB · system available '+mb(m.availableBytes)+' MiB · thermal status '+thermal+
      ' · camera '+m.camera+' ('+m.capturesDecoded+' decoded) · speech '+m.speech:
      'Browser run. Android camera, offline speech, heap and thermal readings unavailable.';
    const stop=m.lowMemory||m.thermal>=3||m.heapBytes>m.maxHeapBytes*.88;
    if(stop)end('Paused for heat or memory pressure');
    el('checkStats').dataset.level=stop?'warning':'';
    el('checkState').textContent=report.reason+' · '+report.frames+' frames · '+report.samples.length+' samples';
    return !stop;
  }
  function end(reason){
    clearTimeout(timer);active=false;report.reason=reason;button.textContent='Start load test';
    if(begin!=null)report.durationMs=Math.round(performance.now()-begin);
    begin=null;
  }
  function tick(){
    if(!active)return;
    if(performance.now()-begin>=report.seconds*1000){end('Complete');sample();return}
    const start=performance.now();
    do{
      const camera=FitLabChair.cameraFromOrbit({yaw:report.frames%360,pitch:20,target:.45,distance:2});
      FitLabChair.raster(FitLabChair.geometry({}),camera,40,192,192);
      report.frames++;
    }while(performance.now()-start<16);
    timer=setTimeout(tick,16);
  }
  button.onclick=()=>{
    if(active){end('Stopped');sample();return}
    report.samples=[];report.frames=0;report.seconds=Number(el('checkSeconds').value);
    report.reason='Running';begin=performance.now();active=true;
    button.textContent='Stop load test';
    if(sample())tick();
  };
  function sync(){
    clearInterval(interval);
    if(panel.open&&el('aiSettings').open&&!document.hidden){
      el('checkVoice').disabled=!window.FitLabDevice||!window.FitLabVoice;
      sample();interval=setInterval(sample,1000);
    }else if(active)end('Interrupted');
  }
  panel.ontoggle=sync;
  el('aiSettings').addEventListener('close',sync);
  el('aiSettings').addEventListener('toggle',sync);
  document.addEventListener('visibilitychange',sync);
  el('checkVoice').onclick=()=>FitLabVoice.speak('Fit Lab device check. Can you hear this sentence?');
  el('saveCheck').onclick=()=>{
    sample();
    FitLabObjectProject.exportArtifact({name:'device-check.json',type:'application/json',
      data:JSON.stringify({...report,heard:el('heardVoice').checked},null,2)});
  };
})();
