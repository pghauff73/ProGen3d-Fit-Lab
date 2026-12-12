// Take the channel medians of multiple unclipped measurements on one grey card.
((scope)=>{
  function neutralCard(text){
    const rows=text.trim().split(/\n/).map(row=>row.trim().split(/[,\s]+/).map(Number));
    if(rows.length<3||rows.length>25||rows.some(row=>row.length!==3||
      row.some(x=>!Number.isFinite(x)||x<5||x>250)))
      throw Error('Enter 3–25 rows of three unclipped levels each, in the range 5–250.');
    const median=xs=>{
      const v=xs.sort((a,b)=>a-b),mid=Math.floor(v.length/2);
      return (v[mid]+v[v.length-1-mid])/2;
    };
    const card=rows[0].map((_,i)=>median(rows.map(r=>r[i])));
    const dev=rows.map(r=>Math.max(...r.map((x,i)=>Math.abs(x-card[i]))));
    if(median(dev)>10)throw Error('Card readings disagree. Check the illumination and resample.');
    return card;
  }
  scope.FitNeutralCard=neutralCard;
})(globalThis);
