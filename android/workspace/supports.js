// Recover narrow, paired edges attached to the lower silhouette. Work in the
// upright image, independent of camera calibration, pose and foreground colour.
((root)=>{
  function supports(field,selection){
    const {w,h,rgb}=field, {mask}=selection;
    let top=h,left=w,right=0,bottom=0;
    mask.forEach((v,i)=>{if(v){const x=i%w,y=Math.floor(i/w);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)}});
    const span=right-left+1, height=bottom-top+1;
    if(span<24||height<40||bottom===h-1)return selection;
    const first=Math.floor(top+.49*height),last=Math.min(h-1,bottom+Math.ceil(height*.48));
    const widthMin=Math.max(3,Math.round(span*.046)),widthMax=Math.round(span*.146);
    const minLength=Math.max(9,Math.round(height*.104));
    const rows=[];
    let previous=[];
    for(let y=first;y<=last;y++){
      const line=[],offset=y*w,at=(x,k)=>rgb[4*(offset+x)+k];
      for(let x=Math.max(3,left-7);x<Math.min(right+8,w-3-widthMin);x++){
        for(let len=widthMin;len<=Math.min(w-3-x,widthMax);len++){
          const r=x+len;
          let l2=0,r2=0,dot=0,texture=0;
          for(let k=0;k<3;k++){
            const a=(at(x,k)+at(x+1,k))/2,b=(at(r-1,k)+at(r-2,k))/2;
            const l=a-(at(x-2,k)+at(x-1,k))/2,t=b-(at(r+1,k)+at(r,k))/2;
            const c=at(x+(len>>1),k);
            l2+=l*l;r2+=t*t;dot+=l*t;texture+=(a-c)**2+(b-c)**2;
          }
          if(l2<110||r2<110||dot<0)continue;
          const score=Math.min(75,Math.sqrt(Math.min(l2,r2)))-.45*Math.sqrt(texture)+.15*Math.sqrt(Math.max(l2,r2));
          if(score<13)continue;
          let prev,cost=0;
          for(const p of previous){
            const d=Math.abs(p.x-x)+Math.abs(p.r-r);
            if(d>3)continue;
            const val=p.cost-6*d;
            if(val>cost){prev=p;cost=val}
          }
          let anchor=false;
          if(!prev)for(let k=1;k<=6;k++)if(mask[(y-k)*w+x+(len>>1)]){anchor=true;break}
          if(!prev&&!anchor)continue;
          line.push({x,r,y,prev,cost:cost+score,n:1+(prev?.n||0)});
        }
      }
      rows.push(...line.filter(t=>t.n>=minLength));
      previous=line.length>120?line.sort((a,b)=>b.cost-a.cost).slice(0,120):line;
    }
    const accepted=[];
    const occupied=new Uint8Array(mask.length);
    for(const end of rows.sort((a,b)=>b.cost-a.cost)){
      if(end.y<top+.69*height||end.cost/end.n<20)continue;
      let conflict=0,origin=end;
      while(origin.prev)origin=origin.prev;
      if((end.r-end.x)>.105*span||Math.abs((end.x+end.r)-(origin.x+origin.r))>.75*end.n)continue;
      for(let t=end;t;t=t.prev)if(occupied[t.y*w+((t.x+t.r)>>1)])conflict++;
      if(conflict>end.n*.15)continue;
      if(end.cost/end.n<28||origin.r-origin.x>span*.115)continue;
      for(let t=end;t;t=t.prev)occupied.fill(1,t.y*w+Math.max(0,t.x-widthMin),t.y*w+Math.min(w,t.r+widthMin));
      accepted.push(end);
      if(accepted.length===4)break;
    }
    if(!accepted.length)return selection;
    const out=mask.slice();
    for(const end of accepted)for(let t=end;t;t=t.prev)out.fill(1,t.y*w+t.x,t.y*w+t.r);
    const coverage=out.reduce((a,b)=>a+b,0)/out.length;
    return {...selection,mask:out,coverage,method:selection.method,tracks:accepted.map(p=>[p.x,p.r,p.y,p.n,Math.round(p.cost/p.n)])};
  }
  root.FitSupports=supports;
})(globalThis);
