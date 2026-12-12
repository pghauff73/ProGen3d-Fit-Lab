import '../../workspace/card.js';
import {calibrateProbe,measureProbe} from '../../tools/viewer-vendor/probe.mjs';
import {detectRidge} from '../../../pixel-field/ridge.js';
const probe=measureProbe({width:8,height:4,data:new Float32Array(8*4*3).fill(1)});
const samples=[[.12,.18,.5],[.3,.18,.07],[.04,.32,.36],[.25,.25,.25]];
const sky=[.78,1,1.18],sRGB=x=>255*(1.055*x**(1/2.4)-.055);
const reference=calibrateProbe(probe,{card:sky.map(c=>sRGB(.18*c))}).gains;
const rms=v=>Math.sqrt(v.reduce((s,a)=>s+a*a,0)/v.length);
let k=416;
const random=()=>((k=Math.imul(1664525,k)+1013904223>>>0)+.5)/4294967296;
const angle=a=>a*Math.PI/180;
console.log('task,scenario,method,n,rmse,failed,unit');
for(const dirty of [false,true]){
  // Model an uncertain grey card under a known RGB cast. Test other swatches.
  const errors=[[],[]];
  for(let i=0;i<200;i++){
    const rows=Array.from({length:5},(_,j)=>sky.map((c,ch)=>Math.round(sRGB(.18*c)+(random()-.5)*4+(dirty&&j===i%5&&ch===i%3?30:0))));
    for(const [index,card] of [rows[0],FitNeutralCard(rows.map(r=>r.join(' ')).join('\n'))].entries()){
      const {gains}=calibrateProbe(probe,{card});
      for(const sw of samples)sw.forEach((s,j)=>errors[index].push(s*((gains[j]-reference[j])*sky[j])));
    }
  }
  errors.forEach((v,i)=>console.log(['grey card',dirty?'one contaminated':'clean',i?'five readings':'one reading',200,rms(v),0,'linear RGB'].join(',')));
}
for(const size of [5,9,13,17])for(const noisy of [false,true]){
  const normal=[],heading=[],n=24;
  for(let j=0;j<n;j++){
    const a=j*7.5,d=(j%5-2)*.125,c=Math.cos(angle(a)),s=Math.sin(angle(a));
    const data=new Uint8ClampedArray(4*81*81);
    for(let y=0;y<81;y++)for(let x=0;x<81;x++){
      const v=125+93*Math.tanh(((y-40)*c-(x-40)*s-d)/1.35)+(noisy?14:0)*(random()-.5);
      data.set([v,v*.55,v*.8,255],4*(y*81+x));
    }
    const p=detectRidge({data:{width:81,height:81,data},x:40,y:40},size,0,false);
    if(!p)continue;
    normal.push((p.y-40)*c-(p.x-40)*s-d);
    heading.push(((p.angle-a+810)%180)-90);
  }
  for(const [metric,errors] of [['px',normal],['deg',heading]])
    console.log(['ridge',noisy?'jitter':'clean',size,n,rms(errors),n-errors.length,metric].join(','));
}
