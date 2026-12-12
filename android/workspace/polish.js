// Refine a shared chair with damped least squares on visible outlines.
// Use only the fitting views. The validation cameras are never optimised.
((root)=>{
  const C=root.FitLabChair;
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const cameraSteps={yaw:[-360,360,3],pitch:[-18,83,3],distance:[.32,7,.08],
    target:[-.2,1.6,.035],shift:[-.65,.65,.035]};
  const avg=a=>a.reduce((s,v)=>s+v,0)/a.length;
  function edge(mask,{w,h,excluded}){
    const out=[];
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const i=y*w+x;
      if(!mask[i]||excluded?.[i]||(mask[i-1]&&mask[i+1]&&mask[i-w]&&mask[i+w]))continue;
      for(const k of [-1,1,-w,w]){
        if(mask[i+k]||excluded?.[i+k])continue;
        const dx=Math.abs(k)===1?k:0,dy=dx?0:k/w;
        out.push({x:x+.5+dx*.5,y:y+.5+dy*.5,dx,dy,id:mask[i]});
      }
    }
    return out;
  }
  // Interpolate vertex derivatives along the nearest visible rim.
  function attach(p,verts,links){
    let best=Infinity;
    for(const [a,b] of links[p.id]){
      const l=verts[a],r=verts[b],dx=r.x-l.x,dy=r.y-l.y;
      const t=clamp(((p.x-l.x)*dx+(p.y-l.y)*dy)/(dx*dx+dy*dy+1e-12),0,1);
      const x=l.x+t*dx,y=l.y+t*dy,d=(x-p.x)**2+(y-p.y)**2;
      if(d<best){
        best=d;p.a=a;p.b=b;p.t=t;p.u=x;p.v=y;
      }
    }
  }
  function system(n){
    const A=Array.from({length:n},()=>new Float64Array(n+1));
    function add(row,err,w){
      for(let i=0;i<n;i++)if(row[i]){
        const v=row[i]*w;
        for(let j=0;j<n;j++)A[i][j]+=v*row[j];
        A[i][n]+=v*err;
      }
    }
    function solve(){
      for(let i=0;i<n;i++)A[i][i]+=2+.005*A[i][i];
      for(let i=0;i<n;i++){
        const f=A[i][i];
        for(let k=i;k<=n;k++)A[i][k]/=f;
        for(let j=0;j<n;j++)if(i!==j){
          const r=A[j][i];
          for(let k=i;k<=n;k++)A[j][k]-=r*A[i][k];
        }
      }
      return A.map(r=>clamp(r[n],-1,1));
    }
    return {add,solve};
  }
  function polish(seed,views,{shape=true,camera=true,steps=18,parts=true}={}){
    const train=views.filter(v=>v.role==='fit'&&v.detail).map(v=>{
      const test={...v.detail,id:v.id};
      return {...test,edges:edge(test.target,test)};
    });
    if(train.length<2||train.some(v=>v.edges.length<30||v.edges.length>3500))return seed;
    const links=Array.from({length:7},()=>[]);
    for(const {v,part} of C.geometry(seed.params).triangles){
      for(let i=0;i<3;i++)links[part+1].push([v[i],v[(i+1)%3]]);
    }
    const fields=[];
    function register(id,ranges){
      for(const [key,[lo,hi,step]] of Object.entries(ranges))fields.push({id,key,lo,hi,step});
    }
    // Seat width fixes the scale gauge. Derivatives are in units of one search step.
    if(shape){const {width,...rest}=C.ranges;register('params',rest)}
    if(camera){register('lens',{fov:[20,75,3]});for(const v of train)register(v.id,cameraSteps)}
    const start={params:seed.params,lens:{fov:seed.fov},...seed.orbits};
    const move=(s,delta)=>{
      const next={...s};
      for(const [j,{id,key,lo,hi,step}] of fields.entries()){
        if(!delta[j])continue;
        if(s[id]===next[id])next[id]={...s[id]};
        next[id][key]=clamp((s[id][key]||0)+delta[j]*step,lo,hi);
      }
      return next;
    };
    const n=fields.length;
    function analyse(s,eq){
      const mesh=C.geometry(s.params),losses=[],ious=[];
      for(const v of train){
        const projection=(x,m)=>m.vertices.map(C.makeProjector(C.cameraFromOrbit(x[v.id]),x.lens.fov,v.w,v.h));
        const verts=projection(s,mesh);
        const ids=C.raster(mesh,C.cameraFromOrbit(s[v.id]),s.lens.fov,v.w,v.h,true).ids;
        const projected=edge(ids,v);
        if(!projected.length)return {cost:Infinity};
        const iou=C.score(ids,v.target,v.excluded).iou;
        ious.push(iou);
        const jac=fields.map(({id,key},i)=>{
          if(!eq||!(id===v.id||id==='params'||id==='lens'))return null;
          const diff=new Float64Array(n);diff[i]=.002;
          let u=move(s,diff);
          if(u[id][key]===s[id][key]){diff[i]=-.002;u=move(s,diff)}
          const p=projection(u,id==='params'?C.geometry(u.params):mesh);
          return p.map((pt,j)=>[(pt.x-verts[j].x)/diff[i],(pt.y-verts[j].y)/diff[i]]);
        });
        const legCount=projected.filter(p=>p.id>2).length;
        const scale=v.h/224;
        for(const p of projected)attach(p,verts,links);
        let total=0,mass=0;
        function match(a,b,reverse){
          const buckets=Array.from({length:4},()=>[]);
          const bucket=p=>p.dx===1?0:p.dx===-1?1:p.dy===1?2:3;
          for(const q of b)buckets[bucket(q)].push(q);
          for(const p of a){
            let best=Infinity,q=null;
            for(const r of buckets[bucket(p)]){
              const d=(p.x-r.x)**2+(p.y-r.y)**2;
              if(d<best){best=d;q=r}
            }
            if(!q)continue;
            const u=reverse?q:p,tg=reverse?p:q;
            const weight=parts&&u.id>2?clamp(.38*projected.length/Math.max(1,legCount),1,2.5):1;
            mass+=weight;total+=weight*Math.min(10,Math.sqrt(best)/scale);
            if(!eq||best>225*scale*scale)continue;
            const axis=p.dx?0:1;
            const r=axis?tg.y-u.v:tg.x-u.u;
            const row=jac.map(col=>col?(1-u.t)*col[u.a][axis]+u.t*col[u.b][axis]:0);
            eq.add(row,r,weight/(1+best/(16*scale*scale))*300/projected.length);
          }
        }
        match(projected,v.edges,false);match(v.edges,projected,true);
        losses.push(1-iou+.045*total/mass);
      }
      return {cost:avg(losses),ious};
    }
    let state=start,best=seed,initial,lowest=Infinity;
    for(let t=0;t<=steps;t++){
      const eq=system(n),a=analyse(state,eq);
      if(!Number.isFinite(a.cost))break;
      if(!t){initial=a;lowest=a.cost}
      if(a.cost<lowest-.00001&&avg(a.ious)>=avg(initial.ious)-.001&&a.ious.every((x,i)=>x>=initial.ious[i]-.018)){
        lowest=a.cost;
        const poses={...seed.poses},orbits={...seed.orbits};
        for(const v of train){orbits[v.id]=state[v.id];poses[v.id]=C.cameraFromOrbit(state[v.id])}
        best={...seed,params:state.params,fov:state.lens.fov,orbits,poses,
          precision:{before:initial.cost,after:a.cost,step:t,overlap:avg(a.ious),startOverlap:avg(initial.ious)}};
      }
      const update=eq.solve();
      if(update.every(x=>Math.abs(x)<.002))break;
      state=move(state,update.map(x=>x*.8));
    }
    return best;
  }
  // Solve translation and magnification from a projected bounding rectangle,
  // then score all azimuths. This includes the reverse face of the same object.
  function reframe(seed,views,params,fov){
    const next={...seed,fov,params,orbits:{...seed.orbits},poses:{...seed.poses}};
    const mesh=C.geometry(params);
    for(const v of views.filter(v=>v.role==='fit')){
      const {w,h,target,excluded}=v.detail;
      const f=h/(2*Math.tan(fov*Math.PI/360));
      let L=w,R=0,T=h,B=0;
      for(let i=0;i<target.length;i++)if(target[i]&&!excluded?.[i]){
        L=Math.min(L,i%w);R=Math.max(R,i%w+1);
        T=Math.min(T,Math.floor(i/w));B=Math.max(B,Math.floor(i/w)+1);
      }
      if(B-T<12||R-L<8)continue;
      let best=-Infinity,selected;
      function trial(yaw,pitch){
        const mid=(params.seatHeight+params.backHeight)/2;
        const o={yaw,pitch,target:mid,shift:0,distance:2*mid*f/(B-T)+.12};
        for(let k=0;k<4;k++){
          const pts=mesh.vertices.map(C.makeProjector(C.cameraFromOrbit(o),fov,w,h));
          let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
          for(const p of pts){
            if(!Number.isFinite(p.x+p.y)||p.depth<=0)return;
            l=Math.min(l,p.x);r=Math.max(r,p.x);t=Math.min(t,p.y);b=Math.max(b,p.y);
          }
          o.shift=clamp(o.shift+.38*(l+r-L-R)*o.distance/f,-.65,.65);
          o.target=clamp(o.target-.36*(t+b-T-B)*o.distance/f,-.2,1.6);
          o.distance=clamp(o.distance*(.32+.68*(b-t)/(B-T)),.42,7);
        }
        const mask=C.raster(mesh,C.cameraFromOrbit(o),fov,w,h).ids;
        const score=C.score(mask,target,excluded).iou;
        if(score>best){best=score;selected=o}
      }
      for(let yaw=-180;yaw<180;yaw+=15)for(const pitch of [5,20,35,50])trial(yaw,pitch);
      if(!selected)continue;
      for(const step of [6,3]){
        const mid=selected;
        for(const dy of [-step,0,step])for(const dp of [-step,0,step])trial(mid.yaw+dy,mid.pitch+dp);
      }
      const prev=C.score(C.raster(mesh,seed.poses[v.id],fov,w,h).ids,target,excluded).iou;
      if(best>prev){next.orbits[v.id]=selected;next.poses[v.id]=C.cameraFromOrbit(selected)}
    }
    return next;
  }
  function recover(seed,views){
    const train=views.filter(v=>v.role==='fit');
    const quality=a=>{
      const mesh=C.geometry(a.params);
      const values=train.map(({id,detail:{w,h,target,excluded}})=>C.score(
        C.raster(mesh,a.poses[id],a.fov,w,h).ids,target,excluded).iou||0);
      return .8*avg(values)+.2*Math.min(...values);
    };
    const start=quality(seed);
    let best=polish(seed,views),top=quality(best),tested=1;
    if(top<.915){
      const tall={...C.defaults,depth:.52,seatHeight:.46,backHeight:.55,backWidth:.44,thickness:.075,backTilt:-10};
      for(const [params,lens] of [[seed.params,seed.fov],[tall,63],[C.defaults,48]]){
        const initial=reframe(seed,views,params,lens);
        const fit=polish(initial,views),q=quality(fit);
        tested++;
        if(q>top+.001){best=fit;top=q}
      }
    }
    if(best===seed||top<=start+.001)return seed;
    return {...best,precision:{...best.precision,qualityBefore:start,qualityAfter:top,tested}};
  }
  function candidate(seed,views){
    const train=views.filter(v=>v.role==='fit');
    if(train.some(v=>!v.detail||v.marks?.length))return seed;
    const fit=recover(seed,views);
    if(fit===seed)return seed;
    const mesh=C.geometry(fit.params);
    const scores=views.map(v=>({id:v.id,role:v.role,...C.score(
      C.raster(mesh,fit.poses[v.id],fit.fov,v.width,v.height).ids,v.target,v.excluded)}));
    const changes=role=>scores.flatMap((s,i)=>s.role===role?[s.iou-seed.scores[i].iou]:[]);
    const delta=changes('fit'),checks=changes('holdout');
    const worst=list=>Math.min(...list.filter(s=>s.role==='fit').map(s=>s.iou));
    const rescue=worst(scores)>worst(seed.scores)+.05&&avg(delta)>.03;
    if(avg(delta)<=.001||Math.min(...delta)<(rescue?-.03:-.02))return seed;
    // Evaluate one frozen proposal. Check observations never steer the search.
    const reject=checks.length&&(avg(checks)<.002||Math.min(...checks)<-.005||
      scores.some((s,i)=>s.role==='holdout'&&(s.iou==null||seed.scores[i].iou==null)));
    const precision={...fit.precision,checks,verdict:reject?'retained':checks.length?'improved':'unverified'};
    if(reject)return {...seed,precision};
    const loss=1-avg(scores.filter(s=>s.role==='fit').map(s=>s.iou));
    const attempts=[...seed.attempts,{label:'Visible edge refinement',loss,tested:fit.precision.tested,fov:fit.fov}];
    return {...fit,precision,attempts,loss,scores,bestIndex:attempts.length-1,completed:seed.completed+fit.precision.tested};
  }
  root.FitPolishCandidate=candidate;
  root.FitRecover=recover;
  root.FitPolish=polish;
})(globalThis);
