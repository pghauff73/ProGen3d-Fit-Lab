import {createStudio} from './studio.mjs';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

function meshMaterial(placement,Type=THREE.MeshStandardMaterial) {
  const material = new Type({color:0xbb8052,roughness:.48,metalness:0});
  if (!placement) return material;
  const texture = new THREE.Texture(placement.image);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  if (placement.repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  material.userData.texture = texture;
  material.onBeforeCompile = (shader) => {
    const uniform=(key,value)=>shader.uniforms[key]={value};
    const u=new THREE.Vector3(...placement.axis_u), v=new THREE.Vector3(...placement.axis_v);
    uniform('appearance',texture);
    uniform('patchOrigin',new THREE.Vector3(...placement.origin));
    uniform('patchU',u);
    uniform('patchV',v);
    uniform('patchNormal',new THREE.Vector3().crossVectors(u,v).multiplyScalar(placement.normal_sign||1));
    uniform('patchExtent',new THREE.Vector2(placement.patch_width,placement.patch_height));
    uniform('patchTile',new THREE.Vector2(placement.tile_width,placement.tile_height));
    uniform('patchOffset',new THREE.Vector2(placement.offset_u,placement.offset_v));
    uniform('patchTolerance',placement.plane_tolerance);
    uniform('patchRepeat',placement.repeat);
    uniform('patchRotation',placement.rotation_degrees*Math.PI/180);
    shader.vertexShader='varying vec3 surfacePoint;\nvarying vec3 surfaceNormal;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      surfacePoint=(modelMatrix*vec4(transformed,1.0)).xyz;
      surfaceNormal=normalize(mat3(modelMatrix)*normal);
    `);
    shader.fragmentShader=`
      varying vec3 surfacePoint;
      varying vec3 surfaceNormal;
      uniform sampler2D appearance;
      uniform vec3 patchOrigin,patchU,patchV,patchNormal;
      uniform vec2 patchExtent,patchTile,patchOffset;
      uniform float patchRotation,patchTolerance;
      uniform bool patchRepeat;
    `+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 patchDelta=surfacePoint-patchOrigin;
      vec2 patchLocal=vec2(dot(patchDelta,patchU),dot(patchDelta,patchV));
      if(abs(dot(patchDelta,patchNormal))<=patchTolerance &&
          dot(normalize(surfaceNormal),patchNormal)>.8 &&
          all(lessThanEqual(abs(patchLocal),patchExtent*.5))) {
        vec2 q=patchLocal-patchOffset;
        float c=cos(patchRotation), s=sin(patchRotation);
        vec2 uv=(vec2(c*q.x+s*q.y,-s*q.x+c*q.y)/patchTile)+.5;
        if(patchRepeat || all(greaterThanEqual(uv,vec2(0.0))) && all(lessThanEqual(uv,vec2(1.0)))) {
          vec4 a=texture2D(appearance,uv);
          if(a.a>.99999) diffuseColor.rgb=a.rgb;
        }
      }
    `);
  };
  return material;
}

function create(canvas,onStatus) {
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true});
  if(!context)throw new Error('WebGL 2 is unavailable');
  const renderer=new THREE.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(40,1,.01,120);
  const controls=new OrbitControls(camera,canvas);
  controls.enableDamping=true;
  const room = new RoomEnvironment(), pmrem=new THREE.PMREMGenerator(renderer);
  const environment=pmrem.fromScene(room,.04);
  scene.environment=environment.texture;
  scene.environmentIntensity=.55;
  room.dispose();pmrem.dispose();
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(35,35),new THREE.MeshStandardMaterial({color:0xcad2d9,roughness:.94}));
  floor.rotation.x=-Math.PI/2;floor.position.y=-.008;floor.receiveShadow=true;scene.add(floor);
  scene.add(new THREE.HemisphereLight(0xe1efff,0xb2a18f,1.45));
  const key=new THREE.DirectionalLight(0xffedce,3.8);
  key.position.set(-3,5,4);key.castShadow=true;key.shadow.normalBias=.016;
  Object.assign(key.shadow.camera,{left:-2,right:2,top:2,bottom:-2,near:.1,far:16});
  scene.add(key,key.target);
  let object=null,handle=0,overlay=false,disposed=false,quality='auto',restoreTimer=0,contextLost=false,scale=1;
  const render=()=>{
    if(disposed||contextLost)return;
    const width=Math.round(canvas.clientWidth),height=Math.round(canvas.clientHeight);
    if(width<1||height<1)return;
    if(canvas.width!==Math.round(width*renderer.getPixelRatio())||canvas.height!==Math.round(height*renderer.getPixelRatio()))
      renderer.setSize(width,height,false);
    camera.aspect=width/height;camera.updateProjectionMatrix();
    if(!overlay)controls.update();
    renderer.render(scene,camera);
  };
  function draw() {
    if(handle||disposed||contextLost)return;
    handle=requestAnimationFrame(()=>{handle=0;render();});
  }
  function setResolution(moving=false) {
    const desired=quality==='max'?2.5:moving?1.15:1.75;
    renderer.setPixelRatio(Math.min(devicePixelRatio||1,desired));
    const shadowSize=Math.min(renderer.capabilities.maxTextureSize,quality==='max'?2048:1024);
    if(key.shadow.mapSize.x!==shadowSize){
      key.shadow.mapSize.set(shadowSize,shadowSize);
      key.shadow.map?.dispose();key.shadow.map=null;
    }
    draw();
  }
  controls.addEventListener('change',draw);
  controls.addEventListener('start',()=>{clearTimeout(restoreTimer);setResolution(true);});
  controls.addEventListener('end',()=>{restoreTimer=setTimeout(()=>setResolution(false),220);});
  const resize=new ResizeObserver(draw);resize.observe(canvas);
  function setModel(mesh,options){
    if(object){scene.remove(object);object.geometry.dispose();object.material.userData.texture?.dispose();object.material.dispose();}
    overlay=options.mode==='overlay';
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(mesh.triangles.flatMap(face=>face.v.flatMap(i=>mesh.vertices[i])),3));
    geometry.computeVertexNormals();
    const material=overlay?new THREE.MeshBasicMaterial({color:0x1b47ff,wireframe:true,transparent:true,opacity:options.opacity}):meshMaterial(options.placement);
    material.wireframe=overlay||options.wireframe;
    object=new THREE.Mesh(geometry,material);object.castShadow=!overlay;object.receiveShadow=!overlay;scene.add(object);
    floor.visible=!overlay;controls.enabled=!overlay;
    scene.background=overlay?null:new THREE.Color(0xdfe8f0);
    scale=options.scale;
    key.position.set(-3*scale,5*scale,4*scale);
    Object.assign(key.shadow.camera,{left:-2*scale,right:2*scale,top:2*scale,bottom:-2*scale,near:.1*scale,far:16*scale});
    key.shadow.camera.updateProjectionMatrix();
    quality=options.quality;
    if(options.camera)setCamera(options.camera,options.fov);
    setResolution();
  }
  function setCamera(pose,fov){
    camera.fov=fov;
    camera.near=Math.max(.001,.01*scale);camera.far=120*scale;
    camera.position.fromArray(pose.eye);controls.target.fromArray(pose.lookat);
    const direction=new THREE.Vector3().subVectors(controls.target,camera.position).normalize();
    camera.up.set(...(Math.abs(direction.y)>.9999?[0,0,1]:[0,1,0]));
    camera.lookAt(controls.target);camera.updateProjectionMatrix();
    if(!overlay)controls.update();
    draw();
  }
  function zoom(factor){
    if(overlay)return;
    camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);
    controls.update();draw();
  }
  function lost(event){event.preventDefault();contextLost=true;onStatus('3D paused while WebGL recovers.');}
  function recovered(){contextLost=false;onStatus('');draw();}
  canvas.addEventListener('webglcontextlost',lost);
  canvas.addEventListener('webglcontextrestored',recovered);
  return {setModel,setCamera,zoom,dispose(){
    disposed=true;clearTimeout(restoreTimer);cancelAnimationFrame(handle);resize.disconnect();controls.dispose();
    canvas.removeEventListener('webglcontextlost',lost);canvas.removeEventListener('webglcontextrestored',recovered);
    floor.geometry.dispose();floor.material.dispose();environment.dispose();
    if(object){object.geometry.dispose();object.material.userData.texture?.dispose();object.material.dispose();}
    renderer.dispose();
  }};
}
globalThis.FitLabViewer={create,studio:(canvas,model,report)=>createStudio(canvas,model,report,meshMaterial)};
