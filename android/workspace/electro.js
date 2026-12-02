/* Electric-blue traces link calculation events to visible panels. */
(()=>{
'use strict';
const host=document.querySelector('#workspace'),ctrl=document.querySelector('#tpl-controls');
if(!host||!ctrl)return;
const canvas=document.createElement('canvas');canvas.id='electricArcs';canvas.setAttribute('aria-hidden','true');
Object.assign(canvas.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:2147483000});
host.append(canvas);const ctx=canvas.getContext('2d');if(!ctx)return;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');let motion=reduced.matches?'quiet':'full';
const events=[],positions=new Map();let id=0,start=performance.now(),cacheT=-1;
let width=0,height=0,raf=0,dirty=true,screenScale=1,lastDraw=-1000;
const template=ctrl.content.querySelector('.sheet');
const setting=document.createElement('label');setting.className='arc-setting';setting.append(document.createTextNode('Glowing arcs'));
const selector=document.createElement('select');selector.id='arcMotion';selector.setAttribute('aria-label','Glowing arc motion');
for(const pair of [['full','Flowing'],['quiet','Still'],['off','Off']]){let o=document.createElement('option');o.value=pair[0];o.textContent=pair[1];selector.append(o)}selector.value=motion;setting.append(selector);template.append(setting);
function drawSoon(){if(!raf&&!document.hidden)raf=requestAnimationFrame(draw)}
function changeMotion(value){motion=value;events.length=0;dirty=true;drawSoon();}
document.addEventListener('change',ev=>{if(ev.target.id==='arcMotion')changeMotion(ev.target.value)});
const onReduce=()=>{const s=document.getElementById('arcMotion');if(s){s.value=reduced.matches?'quiet':'full';changeMotion(s.value)}};
if(reduced.addEventListener)reduced.addEventListener('change',onReduce);else if(reduced.addListener)reduced.addListener(onReduce);
function dimensions(){
 width=host.clientWidth;height=host.clientHeight;screenScale=Math.min(devicePixelRatio||1,1.8);
 canvas.width=Math.max(1,Math.round(width*screenScale));canvas.height=Math.max(1,Math.round(height*screenScale));
 ctx.setTransform(screenScale,0,0,screenScale,0,0);positions.clear();cacheT=-1;dirty=true;drawSoon();}
new ResizeObserver(dimensions).observe(host);document.addEventListener('visibilitychange',()=>{if(!document.hidden){lastDraw=-1000;drawSoon()}});
function bounds(name,t){
 if(t-cacheT>80||cacheT<0){cacheT=t;positions.clear()}
 if(positions.has(name))return positions.get(name);
 const q=host.querySelector('.fit-panel[data-panel="'+name+'"]');let r=null;
 if(q&&!q.hidden){const e=q.getBoundingClientRect(),h=host.getBoundingClientRect();
 if(e.width>0&&e.height>0)r={x:e.left-h.left,y:e.top-h.top,w:e.width,h:e.height}}
 positions.set(name,r);return r;
}
function names(ev){const t=ev.type||'',p=ev.data?.panel;
 if(t.startsWith('native.'))return ['native','monitor'];
 if(ev.group==='ui')return [typeof p==='string'&&/^[a-z-]+$/.test(p)?p:'viewport','monitor'];
 if(t.startsWith('camera.'))return ['camera','viewport'];
 if(t.startsWith('raster.'))return ['viewport','details'];
 if(t.startsWith('light.'))return ['lighting','viewport'];
 if(t.startsWith('patch.'))return ['viewport','views'];
 if(t.startsWith('score.')||t.startsWith('candidate.'))return ['views','monitor'];
 if(t.startsWith('grammar.')||t.startsWith('geometry.'))return ['grammar','viewport'];return ['monitor','viewport'];}
window.addEventListener('fitlab-event',e=>{
 if(motion==='off')return;const [from,to]=names(e.detail),t=performance.now(),last=events.find(x=>x.from===from&&x.to===to&&t-x.born<120);
 if(last){last.strength=Math.min(1.7,last.strength+.12)}else{events.push({id:++id,from,to,born:t,life:620+((id*97)%380),strength:1});if(events.length>14)events.shift();}
 dirty=true;drawSoon();
});
function grad(a,b,col1,col2){let g=ctx.createLinearGradient(a.x,a.y,b.x,b.y);g.addColorStop(0,col1);g.addColorStop(1,col2);return g}
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
function anchors(a,b,seed){let ac={x:a.x+a.w/2,y:a.y+a.h/2},bc={x:b.x+b.w/2,y:b.y+b.h/2};
 let dx=bc.x-ac.x,dy=bc.y-ac.y,side=(seed%2===0?1:-1),shift=.20+.045*(seed%6),p,q;
 if(Math.abs(dx/(a.w+.1))>Math.abs(dy/(a.h+.1))){
 const sign=Math.sign(dx)||1;p={x:a.x+(sign>0?a.w-2:2),y:a.y+shift*a.h};q={x:b.x+(sign>0?2:b.w-2),y:b.y+(.58+side*.14)*b.h};
 }else{const sign=Math.sign(dy)||1;p={x:a.x+(side>0?1-shift:shift)*a.w,y:a.y+(sign>0?a.h-2:2)};q={x:b.x+(side>0?.64:.36)*b.w,y:b.y+(sign>0?2:b.h-2)};}
 return [p,q];}
function arcPoints(p,q,seed,t,bend=12,jitter=2.4){let dx=q.x-p.x,dy=q.y-p.y,len=Math.max(1,Math.hypot(dx,dy)),nx=-dy/len,ny=dx/len,
 n=Math.max(12,Math.min(56,Math.floor(len/6))),result=[];
 for(let k=0;k<=n;k++){let u=k/n,s=Math.sin(Math.PI*u),j=(Math.sin(k*2.31+seed+t*.005)*.54+Math.sin(k*1.53-seed*.61+t*.003)*.46)*jitter*s;
 let offset=bend*s+j;result.push({x:p.x+dx*u+nx*offset,y:p.y+dy*u+ny*offset});}return result;}
function path(points){ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);for(let i=1;i<points.length;i++)ctx.lineTo(points[i].x,points[i].y)}
function stroke(points,power,thin=false){
 if(points.length<2||power<.05)return;ctx.save();ctx.globalAlpha=clamp(power,0,1);ctx.lineCap='round';ctx.lineJoin='round';
 path(points);ctx.shadowColor='#0064ff';ctx.shadowBlur=thin?5:11;ctx.strokeStyle='rgba(25,91,255,.69)';ctx.lineWidth=thin?2.3:4;ctx.stroke();
 ctx.shadowBlur=thin?2:4;ctx.shadowColor='#2d8dff';ctx.strokeStyle=grad(points[0],points[points.length-1],'#0788ff','#4358ff');ctx.lineWidth=thin?1.15:2;ctx.stroke();
 ctx.shadowBlur=0;ctx.strokeStyle=thin?'rgba(204,244,255,.9)':'rgba(187,242,255,.97)';ctx.lineWidth=thin?.45:.8;ctx.stroke();ctx.restore();}
function ambient(t){
 const hero=bounds('viewport',t)||bounds('native',t)||{x:4,y:4,w:width-8,h:Math.min(height*.57,height-9)};
 const box=bounds('monitor',t);const drift=motion==='full'?Math.sin(t*.00055)*3:0;
 const r=Math.min(29,hero.w*.07);
 // Trace only the window's upper-right and lower-left rims, leaving measurements and the model clear.
 ctx.save();ctx.strokeStyle='rgba(19,107,255,.72)';ctx.lineWidth=1;ctx.shadowColor='#0072ff';ctx.shadowBlur=7;
 ctx.beginPath();ctx.moveTo(hero.x+hero.w-r*3.2+drift,hero.y+1.7);ctx.lineTo(hero.x+hero.w-15,hero.y+1.7);ctx.quadraticCurveTo(hero.x+hero.w-1.9,hero.y+1.7,hero.x+hero.w-1.9,hero.y+15);ctx.lineTo(hero.x+hero.w-1.9,hero.y+r+8+drift);ctx.stroke();
 if(box){ctx.beginPath();ctx.moveTo(box.x+2,box.y+box.h-r*1.9);ctx.lineTo(box.x+2,box.y+box.h-16);ctx.quadraticCurveTo(box.x+2,box.y+box.h-2,box.x+16,box.y+box.h-2);ctx.lineTo(box.x+r*2.6+drift,box.y+box.h-2);ctx.stroke();}
 ctx.restore();
 // Open circular arcs in the empty perimeter carry the blue glow without covering the chair.
 const stageElement=document.getElementById('stage');
 if(stageElement&&bounds('viewport',t)&&stageElement.clientHeight>55){
   const sr=stageElement.getBoundingClientRect(),hr=host.getBoundingClientRect();
   const x=sr.right-hr.left-22,y=sr.bottom-hr.top-36,rad=Math.min(30,sr.height*.12);
   const clock=motion==='full'?t*.00040:0,am=motion==='full'?.09*Math.sin(clock*1.6):0;
   const ring=(cx,cy,rx,ry,from,to,energy,seed)=>{
      const pts=[];for(let j=0;j<=48;j++){const z=j/48,a=from+(to-from)*z;
       const jag=motion==='full'?.55*Math.sin(a*15+clock*6+seed)*Math.sin(Math.PI*z):0;
       pts.push({x:cx+(rx+jag)*Math.cos(a),y:cy+(ry+jag)*Math.sin(a)});}
      stroke(pts,energy,false);};
   ctx.save();ctx.beginPath();ctx.rect(sr.left-hr.left,sr.top-hr.top,sr.width,sr.height);ctx.clip();
   const halo=ctx.createRadialGradient(x,y,0,x,y,rad*1.46);halo.addColorStop(0,'rgba(38,127,255,.21)');halo.addColorStop(1,'rgba(35,133,255,0)');ctx.fillStyle=halo;ctx.beginPath();ctx.arc(x,y,rad*1.46,0,Math.PI*2);ctx.fill();
   ring(x,y,rad*1.1,rad*.96,2.0+am,5.4+am,.89,1);
   ring(x+3,y-1,rad*.82,rad*.72,4.42-am,6.18-am,.60,2);
   ctx.restore();
 }
 // A pair of fine, gently curving electric filaments in the panel gutter.
 const k=motion==='full'?t:0;const b={x:hero.x+hero.w*.72,y:hero.y+2.4},c={x:hero.x+hero.w*.92,y:hero.y+2.4};
 stroke(arcPoints(b,c,21,k,-3.4,1.25),.73,true);
}
function draw(t){raf=0;if(!width||!height||document.hidden)return;if(!dirty&&t-lastDraw<(motion==='full'?38:250)){if(motion==='full')drawSoon();return}
 lastDraw=t;dirty=false;ctx.clearRect(0,0,width,height);if(motion==='off')return;
 ambient(t);for(let k=events.length-1;k>=0;k--){const e=events[k],age=t-e.born,u=clamp(age/e.life,0,1);if(age>=e.life){events.splice(k,1);continue}
 if(motion==='quiet')continue;
 let a=bounds(e.from,t)||bounds('viewport',t)||bounds('native',t),b=bounds(e.to,t)||bounds('monitor',t);if(!a||!b)continue;
 if(a.x===b.x&&a.y===b.y){const alt=bounds('monitor',t);if(alt&&alt.y!==a.y)b=alt;else continue}
 const [p,q]=anchors(a,b,e.id);const span=Math.hypot(q.x-p.x,q.y-p.y),bend=clamp(span*.20,10,52)*(e.id%2===0?1:-1);
 const pts=arcPoints(p,q,e.id,t,bend,1.95);const head=Math.max(2,Math.ceil(Math.min(1,u*3.8)*pts.length));
 const intensity=e.strength*Math.min(1,u*10+.18)*Math.pow(1-u,.75)*.83;
 stroke(pts.slice(0,head),intensity,span<90);
 if(head>7&&e.id%3===0){const ix=Math.floor(head*.57),origin=pts[ix],d=e.id%2===0?1:-1;
 const end={x:origin.x+d*(8+Math.min(span*.065,18)),y:origin.y-6};stroke(arcPoints(origin,end,e.id+11,t,2,1.15),intensity*.62,true);}
 }
 if(motion==='full')drawSoon();}
dimensions();
})();
