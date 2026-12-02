/* Eight-neighbor graph over a registered patch's linear RGB pixels. */
((scope) => {
  'use strict';
  // Keep each undirected edge once. Bit positions run N, NE, E, SE, S, SW, W, NW.
  const forward=[
    {dx:1,dy:0,bit:2,reverse:6},
    {dx:1,dy:1,bit:3,reverse:7},
    {dx:0,dy:1,bit:4,reverse:0},
    {dx:-1,dy:1,bit:5,reverse:1}
  ];
  const directions=['N','NE','E','SE','S','SW','W','NW'];
  function map(rgb,mask,width,height,threshold) {
    const length=width*height;
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||
       rgb.length!==length*3||mask.length!==length||
       !Number.isFinite(threshold)||threshold<0||threshold>Math.sqrt(3))
      throw new Error('Invalid adjacent-pixel map input.');
    const parent=new Int32Array(length).fill(-1),weight=new Uint32Array(length);
    const links=new Uint8Array(length),degree=new Uint8Array(length);
    let validPixels=0,edges=0;
    for(let i=0;i<length;i++){
      const k=i*3;
      if(mask[i]===1&&Number.isFinite(rgb[k])&&Number.isFinite(rgb[k+1])&&Number.isFinite(rgb[k+2])){
        parent[i]=i;weight[i]=1;validPixels++;
      }
    }
    function root(i) {
      while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}
      return i;
    }
    function join(a,b) {
      a=root(a);b=root(b);
      if(a===b)return;
      if(weight[a]<weight[b]) [a,b]=[b,a];
      parent[b]=a;weight[a]+=weight[b];
    }
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const i=y*width+x;
      if(parent[i]<0)continue;
      for(const {dx,dy,bit,reverse} of forward){
        const nx=x+dx,ny=y+dy;
        if(nx<0||nx>=width||ny>=height)continue;
        const j=ny*width+nx;
        if(parent[j]<0)continue;
        const a=i*3,b=j*3;
        const distance=Math.hypot(rgb[a]-rgb[b],rgb[a+1]-rgb[b+1],rgb[a+2]-rgb[b+2]);
        if(distance>=threshold)continue;
        links[i]|=1<<bit;links[j]|=1<<reverse;
        degree[i]++;degree[j]++;edges++;
        join(i,j);
      }
    }
    const labels=new Int32Array(length).fill(-1),ids=new Map(),components=[];
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const i=y*width+x;
      if(parent[i]<0)continue;
      const ancestor=root(i);
      let id=ids.get(ancestor);
      if(id===undefined){
        id=components.length;ids.set(ancestor,id);
        components.push({id,size:0,edges:0,minX:x,minY:y,maxX:x,maxY:y});
      }
      labels[i]=id;
      const region=components[id];
      region.size++;
      region.minX=Math.min(region.minX,x);region.maxX=Math.max(region.maxX,x);
      region.minY=Math.min(region.minY,y);region.maxY=Math.max(region.maxY,y);
    }
    for(let i=0;i<length;i++){
      if(labels[i]<0)continue;
      for(const {bit} of forward)if(links[i]&(1<<bit))components[labels[i]].edges++;
    }
    return {width,height,threshold,metric:'Euclidean linear RGB',connectivity:8,
      validPixels,edges,components,labels,links,degree};
  }
  function neighbors(graph,x,y){
    if(x<0||y<0||x>=graph.width||y>=graph.height)return [];
    const bits=graph.links[y*graph.width+x];
    return directions.filter((_,index)=>bits&(1<<index));
  }
  scope.FitLabPixelNeighbors={map,neighbors,directions,forward};
})(globalThis);
