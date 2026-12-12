// Fixed line art. Only application-owned path data enters the SVG elements.
(() => {
  const icons={
    camera:'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
    cube:'M12 2 21 7v10l-9 5-9-5V7Z M3 7l9 5 9-5 M12 12v10',
    nodes:'M12 3 4 7.5v9L12 21l8-4.5v-9Z M4 7.5l8 4.5 8-4.5 M12 12v9',
    ai:'M10 5c.8 5 2.6 7 8 8-5.4.9-7.2 2.9-8 8-1-5.1-3-7-8-8 5-1 7-3 8-8Z M18 1v6m-3-3h6 M21 8v3m-1.5-1.5h3',
    field:'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    stack:'M3 9h11q1 0 1 1v10q0 1-1 1H3q-1 0-1-1V10q0-1 1-1M6 6h11q1 0 1 1v10M10 3h10q1 0 1 1v10',
    plus:'M12 5v14M5 12h14',arrow:'M3 12h18m-8-8 8 8-8 8',back:'M21 12H3m8-8-8 8 8 8',
    close:'M5 5l14 14M19 5 5 19',sliders:'M2 5h10m4 0h6M2 12h4m4 0h12M2 19h12m4 0h4M16 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    home:'M3 21V10l9-8 9 8v11h-6v-7H9v7z',folder:'M2 7V5q0-1 2-1h5l2 3h9q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V7Z M2 9h19',
    gear:'M9 4l1-2h4l1 2 2 1 3-.2 2 3.4-2 2.3v3l2 2.3-2 3.4-3-.2-2 1-1 2h-4l-1-2-2-1-3 .2-2-3.4 2-2.3v-3L2 8.2l2-3.4 3 .2Z M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
    image:'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM2 18l6-6 5 5 4-4 5 5M17 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
    save:'M12 2v13m-6-5 6 6 6-6M3 16v5h18v-5',send:'M3 3l18 9-18 9 3-9zM6 12h15',
    info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M10 11h2v6m-2 0h4m-2-10v.25',
    turn:'M9 2v10l8-5ZM5 12c-6 2-3 9 7 9s13-7 7-9M9 18l3 3-3 2'
  };
  function append(icon){
    const k=icon.dataset.icon;
    const draw=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
    const svg=draw('svg'),path=draw('path');
    svg.setAttribute('viewBox','0 0 24 24');path.setAttribute('d',icons[k]);
    svg.append(path);
    if(k==='nodes')for(const [x,y] of [[12,3],[4,7.5],[20,7.5],[4,16.5],[20,16.5],[12,21],[12,12]]){
      const dot=draw('circle');
      for(const [a,v] of Object.entries({cx:x,cy:y,r:1.5,fill:'currentColor',stroke:'none'}))dot.setAttribute(a,v);
      svg.append(dot);
    }
    icon.setAttribute('aria-hidden','true');icon.append(svg);
  }
  document.querySelectorAll('#projectApp [data-icon]').forEach(append);
  document.querySelector('.production-hero').style.backgroundImage='url('+FitLabAssets.blueprint+')';
})();
