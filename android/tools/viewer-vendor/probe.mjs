// Input RGB is linear, increasing latitude from bottom to top. The horizontal
// illuminance integral uses the exact projected solid angle of each sky texel.
const Y=rgb=>rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
const wrap=angle=>((angle+180)%360+360)%360-180;
const decode=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;

export function measureProbe({data,width:w,height:h}){
  const up=[0,0,0],mean=[0,0,0];
  let maximum=-1,azimuth=0,elevation=0;
  for(let j=0;j<h;j++){
    const a=Math.PI*(j/h-.5),b=a+Math.PI/h;
    const solid=(Math.sin(b)-Math.sin(a))/(2*w);
    const projected=Math.PI/w*(Math.max(0,Math.sin(b))**2-Math.max(0,Math.sin(a))**2);
    for(let i=0;i<w;i++){
      const index=3*(j*w+i);
      for(let c=0;c<3;c++){
        const v=data[index+c];
        if(!Number.isFinite(v)||v<0)throw Error('Invalid HDR pixel.');
        up[c]+=v*projected;mean[c]+=v*solid;
      }
      const y=data[index]*.2126+data[index+1]*.7152+data[index+2]*.0722;
      if(y>maximum){
        maximum=y;azimuth=wrap(90-360*((i+.5)/w-.5));elevation=180*((j+.5)/h-.5);
      }
    }
  }
  return {up,illuminance:Y(up),average:Y(mean),maximum,azimuth,elevation,width:w,height:h};
}

export function calibrateProbe(probe,{lux=null,card=null,heading=null,rotation=0}={}){
  if(!(probe.illuminance>1e-7))throw Error('The upper hemisphere contains no usable light.');
  if(lux!==null&&!(Number.isFinite(lux)&&lux>=1&&lux<=200000))throw Error('Enter 1–200,000 lux or leave it blank.');
  if(heading!==null&&!(Number.isFinite(heading)&&Math.abs(heading)<=180))throw Error('Use a heading between −180° and 180°.');
  if(card&&(!Array.isArray(card)||card.length!==3||card.some(x=>!Number.isFinite(x)||x<5||x>250)))
    throw Error('Supply three unclipped neutral card readings from 5 to 250.');
  const neutral=card?card.map(x=>decode(x/255)):[1,1,1];
  const white=neutral.map(v=>Y(neutral)/v);
  const goal=lux===null?Math.PI:lux/100;
  const scale=goal/Y(probe.up.map((e,i)=>e*white[i]));
  const gains=white.map(v=>v*scale);
  const angle=heading===null?rotation:wrap(heading-probe.azimuth);
  // 18% Lambertian grey = 0.18 E / pi. Compensate once for display.
  const ev=Math.log2(Math.PI/goal);
  return {lux,card,heading,gains,angle,ev,goal,probe};
}

// Mirror-ball highlight in a level, distant camera. Image coordinates are
// offsets from the projected ball centre in radii, with positive y downward.
export function sphereDirection(x,y,bearing=0){
  if(![x,y,bearing].every(Number.isFinite)||Math.abs(bearing)>180||x*x+y*y>=1)
    throw Error('Enter a highlight inside the sphere and a camera bearing from −180° to 180°.');
  const z=Math.sqrt(1-x*x-y*y);
  // Reflect the viewing vector about N=(x,-y,z).
  const right=2*x*z,up=-2*y*z,front=2*z*z-1;
  if(Math.hypot(right,front)<1e-6)throw Error('A vertical light has no measurable bearing.');
  return {x,y,bearing,azimuth:wrap(bearing+Math.atan2(right,front)*180/Math.PI),
    elevation:Math.atan2(up,Math.hypot(right,front))*180/Math.PI};
}
