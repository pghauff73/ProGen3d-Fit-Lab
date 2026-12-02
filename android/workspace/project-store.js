/* The WebView origin keeps project metadata and durable derived image previews. */
(() => {
  'use strict';
  const ready=new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(new Error('Project storage unavailable'));return;}
    const request=indexedDB.open('progen3d-fitlab-projects',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('projects',{keyPath:'id'});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  async function transaction(mode,action){
    const db=await ready;
    return new Promise((resolve,reject)=>{
      const dbTransaction=db.transaction('projects',mode);
      const request=action(dbTransaction.objectStore('projects'));
      dbTransaction.oncomplete=()=>resolve(request.result);
      dbTransaction.onabort=()=>reject(dbTransaction.error||request.error||new Error('Project save interrupted'));
      dbTransaction.onerror=()=>reject(dbTransaction.error||request.error);
    });
  }
  window.FitLabStore={
    list:()=>transaction('readonly',store=>store.getAll()),
    put:project=>transaction('readwrite',store=>store.put(project)),
    remove:id=>transaction('readwrite',store=>store.delete(id))
  };
})();
