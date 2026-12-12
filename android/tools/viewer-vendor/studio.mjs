import {measureProbe,calibrateProbe,sphereDirection} from './probe.mjs';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {RectAreaLightUniformsLib} from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {EXRExporter} from 'three/addons/exporters/EXRExporter.js';

const rad=Math.PI/180,clamp=T.MathUtils.clamp;
const tones={aces:T.ACESFilmicToneMapping,agx:T.AgXToneMapping,neutral:T.NeutralToneMapping,
  reinhard:T.ReinhardToneMapping,linear:T.LinearToneMapping};

// Linear radiance panoramas. Values above 1 are retained through cube conversion,
// roughness prefiltering, lighting and the offscreen render.
function lightsphere(kind){
  const w=512,h=256,data=new Uint16Array(w*h*4);
  const sources={
    soft:[[-.7,.65,.4,15,18,15,12],[.7,.4,-.7,22,8,11,15],[0,1,0,8,2,2,2]],
    dusk:[[-.8,.23,-.5,85,62,21,6],[.8,.3,.45,6,1.7,2.1,5]],
    sky:[[.25,.85,.3,180,80,74,61],[-.75,.2,-.65,7,2.1,2.3,2.6]],
    dark:[[.7,.18,-.7,48,5,12,24],[-.8,.5,.1,45,16,9,4]]
  }[kind].map(([x,y,z,k,...rgb])=>({axis:new T.Vector3(x,y,z).normalize(),k,rgb}));
  const v=new T.Vector3();
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const u=((i+.5)/w-.5)*Math.PI*2,t=((j+.5)/h-.5)*Math.PI;
    v.set(Math.cos(u)*Math.cos(t),Math.sin(t),Math.sin(u)*Math.cos(t));
    const base=kind==='dark'?.016:kind==='dusk'?.12:kind==='sky'?.56:.36;
    const a=base*(.42+.58*Math.max(v.y,0)),p=4*(i+j*w);
    const color=kind==='sky'?[a*.65,a*.85,a*1.38]:[a,a,a*1.02];
    for(const {axis,k,rgb} of sources){
      const q=Math.pow(Math.max(0,v.dot(axis)),k);
      for(let c=0;c<3;c++)color[c]+=q*rgb[c];
    }
    for(let c=0;c<4;c++)data[p+c]=T.DataUtils.toHalfFloat(color[c]??1);
  }
  return panorama(data,w,h);
}
function panorama(data,w,h){
  const img=new T.DataTexture(data,w,h,T.RGBAFormat,T.HalfFloatType);
  img.mapping=T.EquirectangularReflectionMapping;
  img.colorSpace=T.LinearSRGBColorSpace;
  img.minFilter=img.magFilter=T.LinearFilter;img.needsUpdate=true;
  return img;
}
function radiance(bytes){
  if(!bytes||bytes.byteLength>8e6)throw Error('Choose a Radiance HDR file under 8 MB.');
  const head=new TextDecoder().decode(new Uint8Array(bytes,0,Math.min(bytes.byteLength,4096)));
  const dim=/\n[ \t]*-Y\s+(\d+)\s+\+X\s+(\d+)\s*\n/.exec(head);
  if(!dim||+dim[1]<4||+dim[2]!==2*dim[1]||+dim[2]>2048)throw Error('Use a 2:1 Radiance HDR panorama up to 2048 × 1024.');
  const hdr=new HDRLoader().parse(bytes);
  if(hdr.width!==+dim[2]||hdr.height!==+dim[1]||hdr.data.length!==hdr.width*hdr.height*4)throw Error('Invalid HDR dimensions.');
  const img=panorama(hdr.data,hdr.width,hdr.height);
  img.flipY=true;return img;
}

function readSky(source){
  const {width,height,data}=source.image;
  const rgb=new Float32Array(width*height*3);
  for(let j=0;j<height;j++)for(let x=0;x<width;x++){
    const p=4*((source.flipY?height-j-1:j)*width+x);
    for(let i=0;i<3;i++)rgb[(j*width+x)*3+i]=T.DataUtils.fromHalfFloat(data[p+i]);
  }
  return {width,height,data:rgb};
}
function adjustedSky(sky,gains){
  const data=new Uint16Array(sky.width*sky.height*4);
  for(let i=0,j=0;i<sky.data.length;i+=3,j+=4){
    for(let k=0;k<3;k++){
      const value=sky.data[i+k]*gains[k];
      if(!(value>=0&&value<=65504))throw Error('Calibrated light exceeds the half-float range. Check the meter units.');
      data[j+k]=T.DataUtils.toHalfFloat(value);
    }
    data[j+3]=T.DataUtils.toHalfFloat(1);
  }
  return panorama(data,sky.width,sky.height);
}

// Combine a periodic weave or grain with a deterministic fine-scale relief.
function finishMap(grain){
  const w=256,bytes=new Uint8Array(w*w*4);
  let seed=253;
  for(let j=0;j<w;j++)for(let i=0;i<w;i++){
    const x=i*2*Math.PI/w,y=j*2*Math.PI/w;
    const h=grain?Math.sin(25*x+1.6*Math.sin(2*y+3*x)+.7*Math.sin(8*x+y)):
      Math.sin(32*x)*Math.sin(32*y)+.35*Math.cos(64*x);
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const c=clamp(Math.round(128+54*h+34*(seed/4294967296-.5)),0,255);
    bytes.set([c,c,c,255],4*(j*w+i));
  }
  const map=new T.DataTexture(bytes,w,w);
  map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(grain?6:4,grain?1.5:4);
  map.generateMipmaps=true;map.minFilter=T.LinearMipMapLinearFilter;map.magFilter=T.LinearFilter;
  map.anisotropy=4;map.needsUpdate=true;return map;
}
function partsFromRings(rings){
  return Object.values(rings).map(rows=>{
    const vertices=rows.flat(),triangles=[],n=rows[0].length;
    const center=new T.Vector3();
    for(const p of vertices)center.add(new T.Vector3(...p));
    center.divideScalar(vertices.length);
    const triangle=(a,b,c)=>{
      const [p,q,r]=[a,b,c].map(i=>new T.Vector3(...vertices[i]));
      if(q.sub(p).cross(r.sub(p)).dot(p.sub(center))<0)triangles.push([a,c,b]);
      else triangles.push([a,b,c]);
    };
    for(let j=1;j<rows.length;j++)for(let i=0;i<n;i++){
      const a=(j-1)*n+i,b=(j-1)*n+(i+1)%n;
      triangle(a,b,b+n);triangle(a,b+n,a+n);
    }
    // Keep each planar end panel separate from its rounded piping.
    for(const edge of [0,vertices.length-n]){
      const start=vertices.length;
      vertices.push(...vertices.slice(edge,edge+n));
      for(let i=1;i<n-1;i++)triangle(start,start+i,start+i+1);
    }
    return {vertices,triangles};
  });
}
function chairParts(model){
  if(model.rings)return partsFromRings(model.rings);
  return Array.from({length:6},(_,i)=>({vertices:model.mesh.vertices,
    triangles:model.mesh.triangles.filter(t=>t.part===i).map(t=>t.v)}));
}
// Weight smooth normals by face area and corner angle. The cap fans otherwise
// give one corner many votes and leave a dark diagonal across a flat cushion.
function geometry(part,id,unit){
  const points=part.vertices.map(p=>new T.Vector3(...p));
  const adjacent=points.map(()=>[]);
  const faces=part.triangles.map(t=>{
    const [a,b,c]=t.map(i=>points[i]);
    const n=new T.Vector3().crossVectors(b.clone().sub(a),c.clone().sub(a));
    const area=n.length();
    n.normalize();
    t.forEach((v,k)=>{
      const u=points[t[(k+1)%3]].clone().sub(points[v]);
      const w=points[t[(k+2)%3]].clone().sub(points[v]);
      adjacent[v].push({n,weight:area*u.angleTo(w)});
    });
    return n;
  });
  const pos=[],uv=[],normals=[],crease=Math.cos(57*rad);
  part.triangles.forEach((t,i)=>{
    for(const v of t){
      const normal=new T.Vector3();
      for(const {n,weight} of adjacent[v])if(n.dot(faces[i])>crease)normal.addScaledVector(n,weight);
      normals.push(...normal.normalize().toArray());
      const {x,y,z}=points[v];
      pos.push(x,y,z);
      uv.push((x+.57*z)/unit,(id===0?z+.61*y:y+.21*z)/unit);
    }
  });
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  return geo;
}
const composite=`
uniform sampler2D frame, depthMap, pathMap;
uniform float pathWidth;
uniform float nearZ,farZ,focus,aperture,glow,shade,vignette,scale;
uniform bool ortho;
uniform int mode;
uniform vec2 texel;
varying vec2 vUv;
float eyeDepth(vec2 uv) {
  float z=texture2D(depthMap,uv).r;
  return ortho?mix(nearZ,farZ,z):nearZ*farZ/(farZ-(farZ-nearZ)*z);
}
void main(){
  vec3 center=texture2D(frame,vUv).rgb;
  float z=eyeDepth(vUv);
  if(mode==2){ gl_FragColor=vec4(vec3(clamp(.5+(focus-z)/(scale*2.),0.,1.)),1.);return; }
  if(mode==1){ gl_FragColor=vec4(center,1.);return; }
  float radius=clamp(aperture*abs(z-focus)/max(z,.001),0.,12.);
  vec3 blur=center,bloom=vec3(0.);
  float count=1.,occlusion=0.;
  if(shade>0.||glow>0.||radius>.3){
    for(int i=0;i<12;i++){
      float a=float(i)*2.39996;
      vec2 ray=vec2(cos(a),sin(a))*sqrt((float(i)+.5)/12.)*texel;
      if(shade>0.){
        float d=(z-eyeDepth(vUv+ray*12.))/scale;
        occlusion+=smoothstep(.002,.03,d)*(1.-smoothstep(.035,.125,d));
      }
      if(radius>.3){
        vec2 st=vUv+ray*radius;
        float keep=step(z-scale*.12,eyeDepth(st));
        blur+=texture2D(frame,st).rgb*keep; count+=keep;
      }
      if(glow>0.)bloom+=max(vec3(0.),texture2D(frame,vUv+ray*13.).rgb-1.2);
    }
  }
  vec3 rgb=blur/count*(1.-min(.7,shade*occlusion/12.))+glow*bloom/12.;
  rgb*=1.-vignette*smoothstep(.18,.76,length(vUv-.5));
  if(vUv.x<pathWidth)rgb=texture2D(pathMap,vUv).rgb;
  gl_FragColor=vec4(rgb,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
function screenPass(){
  const uniforms={};
  for(const key of ['frame','pathMap','pathWidth','depthMap','nearZ','farZ','focus','aperture','glow','shade','vignette','mode','ortho','scale','texel'])uniforms[key]={value:0};
  const material=new T.ShaderMaterial({uniforms,depthTest:false,depthWrite:false,
    vertexShader:'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:composite});
  return new T.Mesh(new T.PlaneGeometry(2,2),material);
}

export function createStudio(canvas,model,report,materialFactory){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,preserveDrawingBuffer:false});
  const hdr=renderer.extensions.has('EXT_color_buffer_float');
  const scene=new T.Scene(),view=new T.PerspectiveCamera(),parallel=new T.OrthographicCamera();
  const normal=new T.MeshNormalMaterial(),pass=screenPass(),post=new T.Scene(),screenCamera=new T.Camera();
  post.add(pass);
  const target=new T.WebGLRenderTarget(4,4,{type:hdr?T.HalfFloatType:T.UnsignedByteType,
    depthTexture:new T.DepthTexture(4,4),samples:Math.min(4,renderer.capabilities.maxSamples)});
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
  const weave=finishMap(false),wood=finishMap(true);
  const sourceParts=chairParts(model);
  const box=new T.Box3();
  for(const p of sourceParts)for(const v of p.vertices)box.expandByPoint(new T.Vector3(...v));
  const center=box.getCenter(new T.Vector3()),unit=box.getSize(new T.Vector3()).y;
  const parts=sourceParts.map((part,i)=>{
    const mat=materialFactory(model.placement,T.MeshPhysicalMaterial);
    const patch=mat.onBeforeCompile;
    mat.customProgramCacheKey=()=>model.placement?'studio-texture':'studio-base';
    mat.onBeforeCompile=(shader,gl)=>{
      patch.call(mat,shader,gl);
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        #ifdef USE_BUMPMAP
          float grain=texture2D(bumpMap,vBumpMapUv).r;
          diffuseColor.rgb*=1.+(grain-.5)*.43;
        #endif
      `);
    };
    const mesh=new T.Mesh(geometry(part,i,unit),mat);
    mesh.castShadow=true;mesh.receiveShadow=true;scene.add(mesh);return mesh;
  });
  const seams=new T.Group(),accent=new T.MeshPhysicalMaterial({color:0x64452c,roughness:.62});
  for(const [key,points] of Object.entries(model.paths||{})){
    if(model.rings && !['postL','postR','sideL','sideR','rearSeam','join'].includes(key))continue;
    const path=new T.CubicBezierCurve3(...points.map(p=>new T.Vector3(...p)));
    const edge=new T.Mesh(new T.TubeGeometry(path,32,model.radii?.[key]??unit*.0017,8),accent);
    edge.castShadow=true;seams.add(edge);
  }
  const subject=new T.Group();
  subject.add(...parts,seams);
  scene.add(subject);
  const floor=new T.Mesh(new T.PlaneGeometry(unit*90,unit*90),new T.MeshStandardMaterial({color:0x969da5,roughness:.84}));
  floor.rotation.x=-Math.PI/2;floor.position.y=box.min.y-unit*.001;floor.receiveShadow=true;scene.add(floor);
  const key=new T.DirectionalLight(),fill=new T.HemisphereLight(0xe6efff,0xb89d82),rim=new T.SpotLight(0xe2efff);
  RectAreaLightUniformsLib.init();
  const panel=new T.RectAreaLight(0xfff3e3,3,unit*.9,unit*1.4);
  panel.position.copy(center).addScaledVector(new T.Vector3(1,.5,.85),unit);
  panel.lookAt(center);
  scene.add(key,key.target,rim,rim.target,fill,panel);
  key.target.position.copy(center);rim.target.position.copy(center);
  Object.assign(key.shadow.camera,{left:-unit,right:unit,top:unit,bottom:-unit,near:unit*.1,far:unit*8});
  key.shadow.camera.updateProjectionMatrix();key.shadow.normalBias=.0017*unit;key.shadow.bias=-.00016;
  rim.angle=.4;rim.penumbra=.7;rim.distance=unit*6;
  let env,filtered,envName,custom,config,frame=0,closed=false,lost=false,cam=view,updating=false;
  const controls=new OrbitControls(cam,canvas);
  controls.target.copy(center);controls.minDistance=unit*.32;controls.maxDistance=unit*12;
  controls.minZoom=.15;controls.maxZoom=8;
  const angles=()=>{
    const offset=cam.position.clone().sub(controls.target);
    return {yaw:Math.atan2(offset.x,offset.z)/rad,pitch:Math.asin(offset.y/offset.length())/rad,
      distance:offset.length()/unit,pan:controls.target.clone().sub(center).divideScalar(unit).toArray(),zoom:cam.zoom};
  };
  controls.addEventListener('change',()=>{
    if(updating||!config)return;
    invalidate();Object.assign(config,angles());report({pose:angles()});draw();
  });
  let rawSky,sky,stats,sourceName,customHash;
  function environment(name,calibration){
    const id=name==='custom'?customHash:name;
    const active=calibration?.source===id?calibration:null;
    const signature=JSON.stringify([id,active?.gains]);
    if(envName===signature)return;
    if(sourceName!==id){
      let source;
      if(name==='custom')source=custom;
      else if(name==='photo'){
        const bytes=Uint8Array.from(atob(globalThis.FitLabAssets.probe),c=>c.charCodeAt(0));
        source=radiance(bytes.buffer);
      }else source=lightsphere(name);
      if(!source)throw Error('Select the HDR file on this device first.');
      const raw=readSky(source);
      if(source!==custom)source.dispose();
      stats=measureProbe(raw);rawSky=raw;sourceName=id;
    }
    const source=adjustedSky(rawSky,active?.gains||[1,1,1]);
    sky=active?readSky(source):rawSky;
    if(hdr){
      const next=new T.WebGLCubeRenderTarget(256,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
      next.fromEquirectangularTexture(renderer,source);
      const gen=new T.PMREMGenerator(renderer),nextFiltered=gen.fromCubemap(next.texture);
      gen.dispose();env?.dispose();filtered?.dispose();env=next;filtered=nextFiltered;
      scene.environment=filtered.texture;
    }
    source.dispose();envName=signature;
  }
  let reference=null,split=0,worker=null,aspectAtStart=null;
  function stopTrace(){
    if(worker)worker.terminate();
    worker=null;
  }
  function invalidate(){
    if(!worker&&!reference)return;
    stopTrace();reference?.dispose();reference=null;split=0;
    report({cleared:true});
  }
  function traceReference({size,samples,bounces,softness}){
    if(closed||lost||config.mode!=='beauty')throw Error('Choose PBR render to start a reference.');
    invalidate();render();
    const w=canvas.width,h=canvas.height,ratio=size/Math.max(w,h);
    aspectAtStart=w/h;
    const width=Math.max(1,Math.round(w*ratio)),height=Math.max(1,Math.round(h*ratio));
    const material=m=>({
      color:m.color.toArray(),metal:m.metalness,rough:m.roughness,ior:m.ior||1.5,
      sheen:m.sheen||0,coat:m.clearcoat||0,coatRough:m.clearcoatRoughness||.12,
      prob:.2+.6*m.metalness
    });
    // Bake the current rigid pose for the CPU reference without changing source buffers.
    subject.updateMatrixWorld(true);
    const meshes=[...parts,...(seams.visible?seams.children:[])].map(o=>({
      p:o.geometry.attributes.position.clone().applyMatrix4(o.matrixWorld).array,
      n:o.geometry.attributes.normal.clone().transformDirection(o.matrixWorld).array,
      index:o.geometry.index?.array,material:material(o.material)
    }));
    const rotation=cam.quaternion.clone();
    cam.rotateZ(config.roll*rad);cam.updateMatrixWorld();
    const corner=new T.Vector3(-1,-1,-1).unproject(cam);
    const camera={origin:cam.position.toArray(),ortho:cam===parallel,corner:corner.toArray(),
      dx:new T.Vector3(1,-1,-1).unproject(cam).sub(corner).toArray(),
      dy:new T.Vector3(-1,1,-1).unproject(cam).sub(corner).toArray(),
      forward:cam.getWorldDirection(new T.Vector3()).toArray()};
    cam.quaternion.copy(rotation);cam.updateMatrixWorld();
    const color=lamp=>({power:lamp.intensity,color:lamp.color.toArray()});
    const lights={
      key:{...color(key),direction:key.position.clone().sub(center).normalize().toArray(),
        cosAngle:Math.cos(softness*rad),shadow:key.castShadow},
      panel:{...color(panel),position:panel.position.toArray(),area:panel.width*panel.height,
        normal:new T.Vector3(0,0,-1).applyQuaternion(panel.quaternion).toArray(),
        dx:new T.Vector3(panel.width,0,0).applyQuaternion(panel.quaternion).toArray(),
        dy:new T.Vector3(0,panel.height,0).applyQuaternion(panel.quaternion).toArray()},
      rim:{...color(rim),position:rim.position.toArray(),direction:center.clone().sub(rim.position).normalize().toArray(),
        range:rim.distance,outer:Math.cos(rim.angle),inner:Math.cos(rim.angle*(1-rim.penumbra))},
      fill:{power:fill.intensity,ground:fill.groundColor.toArray(),sky:fill.color.toArray()}
    };
    const code=document.getElementById('referenceWorker').textContent;
    const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
    const current=worker;
    worker.onerror=e=>{if(worker===current){invalidate();report({error:e.message||'Could not run the reference worker.'})}};
    worker.onmessage=({data})=>{
      if(current!==worker)return;
      if(!reference){
        // Half float supports linear sampling on mobile without OES_texture_float_linear.
        reference=new T.DataTexture(new Uint16Array(width*height*4),width,height,T.RGBAFormat,T.HalfFloatType);
        reference.minFilter=reference.magFilter=T.LinearFilter;
        split=1;
      }
      const out=reference.image.data;
      for(let i=0;i<out.length;i++)out[i]=T.DataUtils.toHalfFloat(Math.min(65504,data.frame[i]));
      reference.needsUpdate=true;
      if(data.pass===samples)stopTrace();
      report({trace:true,pass:data.pass,samples,width,height,triangles:data.triangles});
      draw();
    };
    worker.postMessage({width,height,unit,meshes,camera,lights,bounces,samples,
      floor:floor.visible?{y:floor.position.y,material:material(floor.material)}:null,
      sky:{...sky,visible:config.sky&&hdr,angle:config.envAngle,power:hdr?config.ibl:0,
        backdrop:new T.Color(config.backdrop).toArray()}});
  }
  function frameSize(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return false;
    const density=Math.min(devicePixelRatio||1,config.quality==='high'?2:1.25,
      Math.sqrt((config.quality==='high'?3500000:1300000)/(w*h)));
    const pw=Math.round(w*density),ph=Math.round(h*density);
    if(target.width!==pw||target.height!==ph||canvas.width!==pw||canvas.height!==ph){renderer.setSize(pw,ph,false);target.setSize(pw,ph)}
    return true;
  }
  function draw(){if(!closed&&!lost&&!frame)frame=requestAnimationFrame(()=>{frame=0;render()})}
  function render(){
    if(closed||lost||!config||!frameSize())return;
    const c=config,aspect=canvas.width/canvas.height;
    if((reference||worker)&&Math.abs(aspect-aspectAtStart)>.005)invalidate();
    const y=c.distance*unit*Math.tan(c.fov*rad*.5);
    Object.assign(cam,{near:unit*.01,far:unit*55,aspect,fov:c.fov,left:-y*aspect,right:y*aspect,top:y,bottom:-y});
    cam.updateProjectionMatrix();
    const e=cam.projectionMatrix.elements;
    e[cam===view?8:12]+=c.shiftX/100;e[cam===view?9:13]+=c.shiftY/100;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const q=cam.quaternion.clone();cam.rotateZ(c.roll*rad);
    scene.overrideMaterial=c.mode==='normals'?normal:null;
    renderer.toneMapping=tones[c.tone];renderer.toneMappingExposure=2**c.ev;
    renderer.setRenderTarget(target);
    renderer.render(scene,cam);
    cam.quaternion.copy(q);
    renderer.setRenderTarget(null);
    const data={frame:target.texture,pathMap:reference||target.texture,pathWidth:split,depthMap:target.depthTexture,nearZ:cam.near,farZ:cam.far,ortho:cam===parallel,
      focus:c.focus*unit,scale:unit,aperture:c.aperture,glow:c.glow,shade:c.ao,vignette:c.vignette,
      texel:new T.Vector2(1/target.width,1/target.height),mode:c.mode==='normals'?1:c.mode==='depth'?2:0};
    for(const [k,v] of Object.entries(data))pass.material.uniforms[k].value=v;
    renderer.render(post,screenCamera);
    report({rendered:true,hdr,width:target.width,height:target.height});
  }
  function pose(c){
    updating=true;
    cam=c.projection==='ortho'?parallel:view;
    cam.zoom=cam===view?1:c.zoom;
    controls.object=cam;
    const a=c.yaw*rad,b=c.pitch*rad;
    controls.target.copy(center).addScaledVector(new T.Vector3(...c.pan),unit);
    cam.position.copy(controls.target).addScaledVector(new T.Vector3(Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)),unit*c.distance);
    cam.lookAt(controls.target);controls.update();updating=false;
  }
  function apply(c,move=false){
    invalidate();config=c;
    if(lost||closed)return;
    environment(c.env,c.calibration);
    if(move)pose(c);
    subject.rotation.y=(c.turn||0)*rad;
    subject.position.copy(center).sub(center.clone().applyQuaternion(subject.quaternion));
    subject.position.y+=(c.lift||0)*unit;
    scene.environmentIntensity=c.ibl;
    scene.environmentRotation.y=scene.backgroundRotation.y=c.envAngle*rad;
    scene.background=c.sky&&env?env.texture:new T.Color(c.backdrop);
    scene.fog=c.sky?null:new T.Fog(c.backdrop,unit*3.7,unit*13);
    scene.backgroundIntensity=c.ibl;scene.backgroundBlurriness=c.blur;
    floor.visible=c.floor;floor.material.color.set(c.ground);floor.material.roughness=c.floorRough;
    seams.visible=c.seams;
    const a=c.keyAz*rad,b=c.keyEl*rad;
    key.position.copy(center).addScaledVector(new T.Vector3(Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)),unit*3);
    key.intensity=c.key;key.color.set(c.keyColor);
    key.castShadow=c.shadow!=='off';
    const resolution=c.shadow==='fine'?2048:1024;
    if(key.shadow.mapSize.x!==resolution){key.shadow.map?.dispose();key.shadow.map=null;key.shadow.mapSize.set(resolution,resolution)}
    fill.intensity=c.fill;rim.intensity=c.rim*unit**2;
    rim.position.copy(center).addScaledVector(new T.Vector3(-Math.sin(a),1,-Math.cos(a)),unit*1.7);
    rim.color.set(c.rimColor);panel.intensity=c.panel;
    for(const [i,obj] of parts.entries()){
      const m=obj.material,p=i<2?c.cloth:c.frame;
      const kind=p.finish;
      const bump=kind==='wood'?wood:weave;
      const prev=[!!m.bumpMap,!!m.clearcoat,!!m.sheen,m.wireframe].join();
      m.color.set(p.color);m.roughness=p.rough;m.metalness=p.metal;m.clearcoat=p.coat;
      m.clearcoatRoughness=p.coatRough;m.sheen=p.sheen;m.sheenColor.set(p.color).lerp(new T.Color(0xffffff),.55);
      m.sheenRoughness=.65;m.ior=p.ior;m.bumpMap=p.relief?bump:null;m.bumpScale=p.relief*.0024*unit;
      m.wireframe=c.mode==='wire';
      if(prev!==[!!m.bumpMap,!!m.clearcoat,!!m.sheen,m.wireframe].join())m.needsUpdate=true;
    }
    draw();
  }
  function loss(e){e.preventDefault();invalidate();lost=true;report({error:'WebGL paused. Waiting for the graphics context.'})}
  function restore(){lost=false;envName=null;apply(config,true)}
  canvas.addEventListener('webglcontextlost',loss);canvas.addEventListener('webglcontextrestored',restore);
  const resize=new ResizeObserver(draw);resize.observe(canvas);
  return {apply,unit,center:center.toArray(),hdr,
  traceReference,stopTrace,resetTrace(){invalidate();draw()},
  compare(value){if(reference){split=value;draw()}},
  customId(){return customHash},
  sphereDirection,
  probe(){return {...stats,source:sourceName}},
  calibrate(values){
    const result=calibrateProbe(stats,values);
    const test=adjustedSky(rawSky,result.gains);test.dispose();
    return {...result,source:sourceName};
  },
  loadHDR(bytes){
    if(!hdr)throw Error('This GPU cannot render HDR cubemaps.');
    const next=radiance(bytes);
    let hash=2166136261;
    for(const b of new Uint8Array(bytes))hash=Math.imul(hash^b,16777619);
    customHash='local-'+(hash>>>0).toString(16);
    custom?.dispose();custom=next;envName=null;
  },async linearEXR(){
    if(!hdr||lost||closed||config.mode!=='beauty')throw Error('Choose PBR render on an HDR-capable GPU.');
    render();
    // ZIPS encodes single scanlines. Three r180 pads partial 16-row ZIP
    // blocks, which corrupts the last rows when the height is not a multiple of 16.
    if(reference&&split>0)return new EXRExporter().parse(reference,{compression:2});
    return new EXRExporter().parse(renderer,target,{compression:2});
  },snapshot(){if(lost||closed)throw Error('Graphics unavailable');render();return canvas.toDataURL('image/png')},
  dispose(){
    closed=true;invalidate();cancelAnimationFrame(frame);resize.disconnect();controls.dispose();
    canvas.removeEventListener('webglcontextlost',loss);canvas.removeEventListener('webglcontextrestored',restore);
    for(const o of [...parts,...seams.children,floor,pass]){
      o.geometry.dispose();o.material.userData.texture?.dispose();o.material.dispose();
    }
    for(const o of [normal,accent,weave,wood,target,key.shadow,env,filtered,custom,renderer])o?.dispose();
  }};
}
