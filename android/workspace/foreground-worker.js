// Only packaged resources are decoded. A single session is reused for a photo batch.
let session;
async function unpack(data){
  const bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0));
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function init(files){
  const url=bytes=>URL.createObjectURL(new Blob([bytes],{type:'text/javascript'}));
  const script=url(await unpack(files['ort.wasm.min.js']));
  try{importScripts(script)}finally{URL.revokeObjectURL(script)}
  const moduleURL=url(await unpack(files['ort-wasm-simd-threaded.mjs']));
  const wasmURL=URL.createObjectURL(new Blob([await unpack(files['ort-wasm-simd-threaded.wasm'])],{type:'application/wasm'}));
  try{
    ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;
    ort.env.wasm.wasmPaths={mjs:moduleURL,wasm:wasmURL};
    session=await ort.InferenceSession.create(await unpack(files['u2netp.onnx']),
      {executionProviders:['wasm'],graphOptimizationLevel:'all',enableCpuMemArena:true});
  }finally{URL.revokeObjectURL(moduleURL);URL.revokeObjectURL(wasmURL)}
}
onmessage=async({data:{files,id,pixels}})=>{
  try{
    if(!session)await init(files);
    const n=320*320,values=new Float32Array(n*3);
    let max=1;
    for(let i=0;i<n;i++)max=Math.max(max,pixels[4*i],pixels[4*i+1],pixels[4*i+2]);
    for(let j=0;j<3;j++){
      const mean=[.485,.456,.406][j],sd=[.229,.224,.225][j];
      for(let i=0;i<n;i++)values[j*n+i]=(pixels[4*i+j]/max-mean)/sd;
    }
    const feeds={[session.inputNames[0]]:new ort.Tensor('float32',values,[1,3,320,320])};
    const key=session.outputNames[0],result=await session.run(feeds,[key]),output=result[key].data.slice();
    if(output.length!==n)throw Error('Unexpected mask shape.');
    postMessage({id,output},[output.buffer]);
  }catch(e){postMessage({id,error:String(e.message||e).slice(0,190)})}
};
