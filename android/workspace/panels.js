(() => {
  'use strict';
  const sides = ['float','left','right','top','bottom'];
  const directions = {
    left: [-1,0], right: [1,0], up: [0,-1], down: [0,1]
  };
  const clamp = (n, lower, upper) => Math.max(lower, Math.min(upper,n));
  const NS='http://www.w3.org/2000/svg';
  function icon(name) {
    const svg=document.createElementNS(NS,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('fill','none');
    svg.setAttribute('stroke','currentColor');
    svg.setAttribute('stroke-width','1.7');
    svg.setAttribute('stroke-linecap','round');
    svg.setAttribute('stroke-linejoin','round');
    svg.setAttribute('aria-hidden','true');
    if (name==='move' || name==='options') {
      const dots=name==='move' ? [[8,6],[15,6],[8,12],[15,12],[8,18],[15,18]] : [[5,12],[12,12],[19,12]];
      dots.forEach(([x,y])=>{
        const circle=document.createElementNS(NS,'circle');
        circle.setAttribute('cx',x); circle.setAttribute('cy',y); circle.setAttribute('r','1.2');
        circle.setAttribute('fill','currentColor'); svg.append(circle);
      });
    } else {
      const path=document.createElementNS(NS,'path');
      const paths={collapse:'M5 12h14',expand:'M5 12h14 M12 5v14',close:'M6 6l12 12 M18 6L6 18',left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',up:'M5 15l7-7 7 7',down:'M5 9l7 7 7-7'};
      path.setAttribute('d',paths[name] || '');svg.append(path);
    }
    return svg;
  }
  function el(cls,tag='div') {
    const item=document.createElement(tag); if (cls) item.className=cls; return item;
  }
  function button(label,iconName,cls='fp-control') {
    const b=el(cls,'button');b.type='button';b.title=label;b.setAttribute('aria-label',label);
    if (iconName) b.append(icon(iconName)); else b.textContent=label;
    return b;
  }
  function isEditable(t) {
    if (!t || t.disabled || t.readOnly) return false;
    if (t.isContentEditable || t instanceof HTMLTextAreaElement) return true;
    return t instanceof HTMLInputElement && /^(text|search|url|tel|email|password|number)$/.test(t.type);
  }
  const segmenter=typeof Intl.Segmenter==='function' ? new Intl.Segmenter(undefined,{granularity:'grapheme'}) : null;
  function neighbor(value,pos,direction) {
    if(direction==='left'){
      const s=value.slice(0,pos), parts=segmenter ? Array.from(segmenter.segment(s),x=>x.segment):Array.from(s);
      return Math.max(0,pos-(parts.pop() || '').length);
    }
    const s=value.slice(pos), first=segmenter ? Array.from(segmenter.segment(s),x=>x.segment)[0] :Array.from(s)[0];
    return Math.min(value.length,pos+(first || '').length);
  }
  class FitPanels {
    constructor(host,options={}) {
      if (!(host instanceof HTMLElement)) throw new Error('FitPanels needs a workspace element');
      this.host=host;this.options=options;this.records=new Map();this.order=4;this.drag=null;
      this.keyboardId='fit-keyboard';this.input=null;this.inputModeRecord=null;this.layer='abc';this.shift=false;
      this.listeners=new AbortController();this.host.classList.add('fit-workspace');
      this.zone=el('fp-zone');this.zone.hidden=true;this.host.append(this.zone);
      const signal=this.listeners.signal;
      document.addEventListener('pointerdown',e=>{
        for(const p of this.records.values()) if(!p.tools.hidden && !p.tools.contains(e.target) && !p.optionsButton.contains(e.target)) this.closeMenu(p);
        const target=e.target.closest?.('input,textarea,[contenteditable=true]');
        if (this.host.contains(target) && isEditable(target) && this.options.autoKeyboard!==false && target.dataset.fitKeyboard!=='off') this.prepareInput(target);
      },{capture:true,signal});
      this.host.addEventListener('focusin',e=>{
        const target=e.target.closest?.('input,textarea,[contenteditable=true]');
        if(isEditable(target)){
          this.input=target;
          if(this.options.autoKeyboard!==false && target.dataset.fitKeyboard!=='off') this.showKeyboard(target,false);
        }
      },{signal});
      this.host.addEventListener('keydown',e=>{
        if(e.key!=='Escape') return;
        const openMenu=Array.from(this.records.values()).find(p=>!p.tools.hidden);
        if(openMenu){this.closeMenu(openMenu);openMenu.optionsButton.focus();e.stopPropagation();return;}
        if(this.get(this.keyboardId) && !this.get(this.keyboardId).el.hidden){this.hideKeyboard();e.stopPropagation();}
      },{signal});
      this.observer=new ResizeObserver(()=>this.layout());this.observer.observe(host);
      this.makeKeyboard();
    }
    get(id){return this.records.get(id);}
    emit(type,id,data={}) {
      const detail={type,panel:id,time:performance.now(),...data};
      this.host.dispatchEvent(new CustomEvent('fit-ui-event',{bubbles:true,detail}));
      this.options.onEvent?.(detail);
    }
    add(id,title,content,opts={}) {
      if(this.records.has(id)) throw new Error('Duplicate panel '+id);
      if(!(content instanceof HTMLElement)) throw new Error('Expected panel content element for '+id);
      const shell=el('fit-panel','section'); shell.dataset.panel=id;
      shell.setAttribute('aria-label',title);shell.hidden=!!opts.hidden;
      const bar=el('fp-bar'),grip=button('Move '+title,'move','fp-grip'),heading=el('fp-heading','span');
      if (opts.kicker) {const kicker=el('fp-kicker','span');kicker.textContent=opts.kicker;heading.append(kicker);}
      const name=el('fp-title','span');name.textContent=title;heading.append(name);grip.append(heading);
      grip.title='Drag to move or dock. Arrow keys move the panel.';
      const minimize=button('Collapse '+title,'collapse'),more=button(title+' panel options','options');
      more.setAttribute('aria-expanded','false');minimize.setAttribute('aria-expanded','true');
      const tools=el('fp-tools');tools.hidden=true;tools.setAttribute('role','group');tools.setAttribute('aria-label',title+' panel options');
      const body=el('fp-body');body.append(content);
      bar.append(grip,minimize,more);
      const resize=el('fp-resize');resize.title='Resize panel';resize.setAttribute('aria-hidden','true');
      shell.append(bar,body,tools,resize);this.host.append(shell);
      const n=this.records.size,hw=this.host.clientWidth||640,hh=this.host.clientHeight||600;
      const w=opts.w??opts.width??Math.min(330,hw-16),h=opts.h??opts.height??Math.min(300,hh-16);
      const p={id,title,el:shell,body,content,grip,minimize,tools,optionsButton:more,
        float:{x:opts.x??(10+(n%4)*17),y:opts.y??(10+(n%4)*20),w,h},rect:{},dock:sides.includes(opts.dock)?opts.dock:'float',
        opacity:clamp(Number(opts.opacity??0.90),.25,1),collapsed:!!opts.collapsed};
      this.records.set(id,p);shell.style.setProperty('--fp-alpha',p.opacity);shell.style.zIndex=String(++this.order);
      this.buildMenu(p);
      this.syncCollapse(p);
      grip.addEventListener('pointerdown',e=>this.startDrag(p,e,'move'));
      resize.addEventListener('pointerdown',e=>this.startDrag(p,e,'resize'));
      grip.addEventListener('keydown',e=>{
        const dir={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down'}[e.key];
        if (!dir) return;
        e.preventDefault();this.nudge(id,dir,e.shiftKey?1:16);
      });
      more.addEventListener('click',()=>{
        if(tools.hidden) {
          this.raise(p);tools.hidden=false;more.setAttribute('aria-expanded','true');
          const below=this.host.clientHeight-p.rect.y-39,above=p.rect.y+4;
          tools.style.bottom='auto';tools.style.top='35px';tools.style.maxHeight='';
          const natural=tools.offsetHeight;
          if(natural>below && above>below){
            tools.style.bottom='calc(100% - 4px)';tools.style.top='auto';
            tools.style.maxHeight=Math.max(70,above)+'px';
          }else tools.style.maxHeight=Math.max(70,below)+'px';
          this.emit('panel.options.open',id);
        } else this.closeMenu(p);
      });
      minimize.addEventListener('click',()=>this.collapse(id,!p.collapsed));
      shell.addEventListener('pointerdown',()=>this.raise(p),{capture:true});
      shell.addEventListener('focusin',()=>this.raise(p));
      this.layout();
      return content;
    }
    raise(p) {
      if(!p || p.el.hidden) return;
      if(p.el.style.zIndex!==String(this.order)) p.el.style.zIndex=String(++this.order);
    }
    pulse(p,cls='fp-committed') {
      p.el.classList.remove(cls);
      // Restart CSS feedback when consecutive operations target the same panel.
      void p.el.offsetWidth;
      p.el.classList.add(cls);
    }
    buildMenu(p) {
      const section=(label)=>{
        const wrap=el(''),lbl=el('fp-tools-label','span');lbl.textContent=label;wrap.append(lbl);
        const row=el('fp-tools-row');wrap.append(row);p.tools.append(wrap);return row;
      };
      const dockRow=section('Dock position');p.dockButtons=new Map();
      for(const side of sides){
        const label=side[0].toUpperCase()+side.slice(1),b=button(label,null,'');
        b.addEventListener('click',()=>{this.dock(p.id,side);this.closeMenu(p);p.grip.focus({preventScroll:true});});
        p.dockButtons.set(side,b);dockRow.append(b);
      }
      const moveRow=section('Move');
      for(const d of Object.keys(directions)){
        const b=button('Move '+d,d,'');b.addEventListener('click',()=>this.nudge(p.id,d));moveRow.append(b);
      }
      const opacity=el('','label'),label=el('fp-tools-label','span');
      label.textContent='Panel opacity';
      const s=el('','input');s.type='range';s.min='25';s.max='100';s.value=String(Math.round(p.opacity*100));
      s.addEventListener('input',()=>this.opacity(p.id,Number(s.value)/100));
      opacity.append(label,s);p.tools.append(opacity);p.slider=s;
      const hide=button('Hide panel',null,'');hide.addEventListener('click',()=>this.hide(p.id));p.tools.append(hide);
    }
    closeMenu(p) {if(p){p.tools.hidden=true;p.optionsButton.setAttribute('aria-expanded','false');}}
    show(id) {
      const p=this.get(id);if(!p)return;
      const changed=p.el.hidden;p.el.hidden=false;this.raise(p);
      if(p.collapsed)this.collapse(id,false);
      this.layout();if(changed){this.pulse(p,'fp-opening');this.emit('panel.open',id);}
      return p;
    }
    open(id) {return this.show(id);}
    hide(id) {
      const p=this.get(id);if(!p||p.el.hidden)return;
      this.closeMenu(p);
      if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
        const echo=el('fp-close-echo');
        const {x,y,w,h}=p.rect;
        Object.assign(echo.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px',zIndex:p.el.style.zIndex});
        echo.setAttribute('aria-hidden','true');this.host.append(echo);setTimeout(()=>echo.remove(),180);
      }
      p.el.hidden=true;
      if(id===this.keyboardId)this.restoreInputMode();
      this.layout();this.emit('panel.close',id);return p;
    }
    toggle(id) {const p=this.get(id);if(!p)return;return p.el.hidden?this.show(id):this.hide(id);}
    syncCollapse(p) {
      p.el.classList.toggle('fp-collapsed',p.collapsed);p.body.hidden=p.collapsed;
      const label=(p.collapsed?'Expand ':'Collapse ')+p.title;
      p.minimize.title=label;p.minimize.setAttribute('aria-label',label);
      p.minimize.setAttribute('aria-expanded',String(!p.collapsed));p.minimize.replaceChildren(icon(p.collapsed?'expand':'collapse'));
    }
    collapse(id,on=true) {
      const p=this.get(id);if(!p||p.collapsed===!!on)return p;p.collapsed=!!on;this.syncCollapse(p);
      this.closeMenu(p);this.layout();this.emit(on?'panel.collapse':'panel.expand',id);return p;
    }
    opacity(id,value) {
      const p=this.get(id);if(!p)return;p.opacity=clamp(value,.25,1);p.el.style.setProperty('--fp-alpha',p.opacity);p.slider.value=String(Math.round(p.opacity*100));
      this.emit('panel.opacity',id,{opacity:p.opacity});return p;
    }
    dock(id,side='float') {
      const p=this.get(id);if(!p||!sides.includes(side))return;
      const from=p.dock;p.dock=side;this.raise(p);this.layout();this.pulse(p);
      if(from!==side) this.emit(side==='float'?'panel.undock':'panel.dock',id,{side,from});
      return p;
    }
    nudge(id,dir,step=16) {
      const p=this.get(id),v=directions[dir];if(!p||!v)return;
      if(p.dock!=='float'){p.float={...p.rect,h:p.collapsed?p.float.h:p.rect.h};this.dock(id,'float');}
      p.float.x=p.rect.x+step*v[0];p.float.y=p.rect.y+step*v[1];
      this.layout();this.emit('panel.move',id,{x:p.rect.x,y:p.rect.y});
    }
    bounds(rect,p) {
      const W=this.host.clientWidth,H=this.host.clientHeight;
      const w=clamp(rect.w,Math.min(158,W),W),h=p.collapsed?Math.min(44,H):clamp(rect.h,Math.min(106,H),H);
      return {x:clamp(rect.x,0,Math.max(0,W-w)),y:clamp(rect.y,0,Math.max(0,H-h)),w,h};
    }
    apply(p,r) {
      p.rect={...r};p.el.dataset.dock=p.dock;p.el.style.left=r.x+'px';p.el.style.top=r.y+'px';
      p.el.style.width=Math.max(0,r.w)+'px';p.el.style.height=Math.max(0,r.h)+'px';
      for(const [side,b] of p.dockButtons) b.setAttribute('aria-pressed',String(side===p.dock));
    }
    layout() {
      const W=this.host.clientWidth,H=this.host.clientHeight;if(!W||!H)return;
      const groups={top:[],bottom:[],left:[],right:[]};
      for(const p of this.records.values()){
        if(p.el.hidden)continue;
        if(p.dock==='float')this.apply(p,this.bounds(p.float,p));else groups[p.dock].push(p);
      }
      const sideH=g=>g.length?(g.every(p=>p.collapsed)?44:Math.min(H*.42,Math.max(...g.map(p=>p.float.h)))):0;
      const topH=sideH(groups.top),botH=sideH(groups.bottom),middleY=topH+(topH?4:0),
        middleH=Math.max(1,H-middleY-botH-(botH?4:0));
      for(const [side,g] of Object.entries(groups)){
        const count=g.length;if(!count)continue;
        const horizontal=side==='top'||side==='bottom';
        const gap=4;
        const width=Math.min(W*.48,Math.max(...g.map(p=>p.float.w)));
        g.forEach((p,i)=>{
          let r;
          if(horizontal){
            const step=(W+gap)/count;
            const h=p.collapsed?44:(side==='top'?topH:botH);
            r={x:Math.round(i*step),y:side==='top'?0:H-h,w:Math.max(1,Math.round((i+1)*step)-Math.round(i*step)-gap),h};
          } else {
            const step=(middleH+gap)/count;
            r={x:side==='left'?0:W-width,y:Math.round(middleY+i*step),w:width,h:p.collapsed?44:Math.max(1,Math.round((i+1)*step)-Math.round(i*step)-gap)};
          }
          this.apply(p,r);
        });
      }
    }
    point(e) {const box=this.host.getBoundingClientRect();return {x:e.clientX-box.left,y:e.clientY-box.top};}
    edge(x,y) {
      const W=this.host.clientWidth,H=this.host.clientHeight,t=Math.min(42,Math.max(23,W*.055));
      const edges=[['left',x],['right',W-x],['top',y],['bottom',H-y]].sort((a,b)=>a[1]-b[1]);
      return edges[0][1]<=t?edges[0][0]:null;
    }
    showZone(side) {
      const z=this.zone;if(!side){z.hidden=true;return;}
      const W=this.host.clientWidth,H=this.host.clientHeight;
      const width=(side==='left'||side==='right')?W*.48:W;
      const height=(side==='top'||side==='bottom')?H*.4:H;
      z.style.left=(side==='right'?W-width:0)+'px';z.style.top=(side==='bottom'?H-height:0)+'px';
      z.style.width=width+'px';z.style.height=height+'px';z.textContent='Dock '+side;
      z.style.zIndex=String(this.order+1);z.hidden=false;
    }
    startDrag(p,e,kind) {
      if(e.button!==0||this.drag)return;
      const handle=e.currentTarget,start=this.point(e),rect={...p.rect};
      const initial={dock:p.dock,float:{...p.float}};
      let active=false,snap=null,lastX=0,lastY=0;
      handle.setPointerCapture(e.pointerId);this.drag={p,pointerId:e.pointerId};this.raise(p);
      const move=event=>{
        if(event.pointerId!==e.pointerId)return;
        const pt=this.point(event),dx=pt.x-start.x,dy=pt.y-start.y;
        if(!active && Math.hypot(dx,dy)<4)return;
        if(!active){
          active=true;this.closeMenu(p);p.el.classList.add('fp-dragging');
          p.dock='float';p.float={...rect,h:p.collapsed?initial.float.h:rect.h};
          this.emit(kind==='move'?'panel.drag.start':'panel.resize.start',p.id,{from:initial.dock});
        }
        if(kind==='resize'){
          p.float.w=clamp(rect.w+dx,Math.min(158,this.host.clientWidth),this.host.clientWidth-rect.x);
          p.float.h=clamp(rect.h+dy,Math.min(106,this.host.clientHeight),this.host.clientHeight-rect.y);
        } else {
          p.float.x=rect.x+dx;p.float.y=rect.y+dy;snap=this.edge(pt.x,pt.y);this.showZone(snap);
        }
        this.layout();
        if(lastX!==Math.round(pt.x)||lastY!==Math.round(pt.y)) {
          lastX=Math.round(pt.x);lastY=Math.round(pt.y);
          this.emit(kind==='move'?'panel.drag.move':'panel.resize.move',p.id,{...p.rect});
        }
      };
      const finish=event=>{
        if(event.pointerId!==e.pointerId)return;
        handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',finish);handle.removeEventListener('pointercancel',finish);handle.removeEventListener('lostpointercapture',finish);
        if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId);
        this.drag=null;this.showZone(null);p.el.classList.remove('fp-dragging');
        if(!active)return;
        if(event.type==='pointercancel'||event.type==='lostpointercapture'){
          p.float=initial.float;p.dock=initial.dock;this.layout();this.emit('panel.drag.cancel',p.id);return;
        }
        if(kind==='move'&&snap){this.dock(p.id,snap);}
        else {p.float={...p.rect,h:p.collapsed?p.float.h:p.rect.h};this.pulse(p);this.layout();
          if(initial.dock!=='float')this.emit('panel.undock',p.id,{side:'float',from:initial.dock});
        }
        this.emit(kind==='move'?'panel.drag.end':'panel.resize.end',p.id,{...p.rect,side:p.dock});
      };
      handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',finish);
      handle.addEventListener('pointercancel',finish);handle.addEventListener('lostpointercapture',finish);
    }
    position(id,geometry={},options={}) {
      const p=this.get(id);if(!p)return;
      for(const key of ['x','y','w','h']) if(Number.isFinite(geometry[key]))p.float[key]=geometry[key];
      if(options.undock!==false)p.dock='float';
      this.layout();return p;
    }
    prepareInput(t) {
      if(this.inputModeRecord?.el===t)return;
      this.restoreInputMode();this.inputModeRecord={el:t,mode:t.getAttribute('inputmode')};
      t.setAttribute('inputmode','none');this.input=t;
    }
    restoreInputMode() {
      const rec=this.inputModeRecord;if(!rec)return;
      if(rec.mode===null)rec.el.removeAttribute('inputmode');else rec.el.setAttribute('inputmode',rec.mode);
      this.inputModeRecord=null;
    }
    makeKeyboard() {
      this.keys=el('fk-board');this.keys.setAttribute('role','group');this.keys.setAttribute('aria-label','Grammar keyboard keys');
      const W=this.host.clientWidth||480,H=this.host.clientHeight||640;
      const w=Math.min(W-8,590),h=Math.min(260,Math.max(198,H*.32));
      this.add(this.keyboardId,'Grammar keyboard',this.keys,{x:(W-w)/2,y:H-h-5,w,h,opacity:.97,hidden:true});
      this.get(this.keyboardId).el.classList.add('fp-keyboard');this.drawKeys();
    }
    showKeyboard(target,focus=true) {
      const t=isEditable(target)?target:isEditable(this.input)?this.input:null;
      if(!t || !t.isConnected)return null;
      const first=this.get(this.keyboardId).el.hidden;
      this.prepareInput(t);this.input=t;
      if(first && (t.type==='number'|| ['decimal','numeric'].includes(this.inputModeRecord?.mode)))this.layer='123';
      if(first && this.layer==='123' && t.type!=='number' && !['decimal','numeric'].includes(this.inputModeRecord?.mode))this.layer='abc';
      this.drawKeys();
      if(focus && document.activeElement!==t)t.focus({preventScroll:true});
      const p=this.show(this.keyboardId);if(first)this.emit('keyboard.open',this.keyboardId);
      return p;
    }
    hideKeyboard() {
      const p=this.get(this.keyboardId);if(!p||p.el.hidden)return;
      this.hide(this.keyboardId);this.emit('keyboard.hide',this.keyboardId);
    }
    drawKeys() {
      const alpha=[
        Array.from(this.shift?'QWERTYUIOP':'qwertyuiop'),
        Array.from(this.shift?'ASDFGHJKL':'asdfghjkl'),
        ['shift',...Array.from(this.shift?'ZXCVBNM':'zxcvbnm'),'backspace'],
        ['numbers','symbols','left','space','right','enter','hide']
      ];
      const numbers=[Array.from('1234567890'), Array.from('-+*/=.,:()%'), ['[',']','{','}','<','>','_','backspace'],['letters','symbols','left','space','right','enter','hide']];
      const symbols=[Array.from('()[]{}<>='),Array.from('+-*/%!?&#'),['@','_','~','|','^','"',"'",'\\','backspace'],['letters','numbers','left','space','right','enter','hide']];
      const rows=this.layer==='abc'?alpha:this.layer==='123'?numbers:symbols;
      const labels={shift:'⇧',backspace:'⌫',numbers:'123',symbols:'#+=',letters:'ABC',left:'←',right:'→',space:'Space',enter:'↵',hide:'⌄'};
      const spoken={shift:'Shift',backspace:'Backspace',numbers:'Numbers',symbols:'Symbols',letters:'Letters',left:'Cursor left',right:'Cursor right',space:'Space',enter:'Enter',hide:'Hide keyboard'};
      const fragment=document.createDocumentFragment();
      for(const row of rows){
        const div=el('fk-row');
        for(const key of row){
          const b=el('fk-key','button');b.type='button';b.dataset.key=key;b.textContent=labels[key]??key;
          b.title=spoken[key]??key;b.setAttribute('aria-label',b.title);
          if(labels[key])b.classList.add('fk-function');
          if(key==='space')b.classList.add('fk-space');
          if(key==='enter'||key==='backspace')b.classList.add('fk-wide');
          if(key==='shift'){b.setAttribute('aria-pressed',String(this.shift));b.classList.toggle('fk-active',this.shift);}
          b.addEventListener('pointerdown',e=>e.preventDefault());
          b.addEventListener('click',()=>{ b.classList.remove('fk-tapped');void b.offsetWidth;b.classList.add('fk-tapped');this.pressKey(key);});
          div.append(b);
        }
        fragment.append(div);
      }
      this.keys.replaceChildren(fragment);
    }
    readCursor(t) {
      try {
        if(t.selectionStart!==null && t.selectionStart!==undefined) return [t.selectionStart,t.selectionEnd];
      }catch{}
      if(this.fallbackCursor?.el===t && this.fallbackCursor.value===t.value)
        return [this.fallbackCursor.pos,this.fallbackCursor.pos];
      return [t.value.length,t.value.length];
    }
    setCursor(t,a,b=a) {
      try{t.setSelectionRange(a,b);}catch{this.fallbackCursor={el:t,value:t.value,pos:b};}
    }
    inputEvent(t,name,inputType,data) {
      let event;
      try{event=new InputEvent(name,{bubbles:true,cancelable:name==='beforeinput',inputType,data,composed:true});}
      catch{event=new Event(name,{bubbles:true,cancelable:name==='beforeinput'});}
      return t.dispatchEvent(event);
    }
    contentKey(t,key,text,type) {
      const selection=window.getSelection();if(!selection)return false;
      let r=selection.rangeCount?selection.getRangeAt(0):null;
      if(!r || !t.contains(r.commonAncestorContainer)){
        r=document.createRange();r.selectNodeContents(t);r.collapse(false);selection.removeAllRanges();selection.addRange(r);
      }
      if(key==='left'||key==='right') {
        if(typeof selection.modify==='function')selection.modify('move',key==='left'?'backward':'forward','character');
        else if(r.startContainer.nodeType===Node.TEXT_NODE){
          const n=r.startContainer;r.setStart(n,neighbor(n.textContent,r.startOffset,key));r.collapse(true);selection.removeAllRanges();selection.addRange(r);
        }
        return true;
      }
      if(!this.inputEvent(t,'beforeinput',type,text))return false;
      if(key==='backspace' && r.collapsed){
        if(typeof selection.modify==='function'){
          selection.modify('extend','backward','character');
          if(selection.rangeCount && t.contains(selection.getRangeAt(0).commonAncestorContainer))r=selection.getRangeAt(0);
        }else if(r.startContainer.nodeType===Node.TEXT_NODE && r.startOffset>0)
          r.setStart(r.startContainer,neighbor(r.startContainer.textContent,r.startOffset,'left'));
      }
      r.deleteContents();
      if(text!==null){const node=document.createTextNode(text);r.insertNode(node);r.setStartAfter(node);}
      r.collapse(true);selection.removeAllRanges();selection.addRange(r);
      this.inputEvent(t,'input',type,text);return true;
    }
    changeValue(t,key) {
      const text=key==='backspace'?null:key==='enter'?'\n':key==='space'?' ':key;
      const type=key==='backspace'?'deleteContentBackward':key==='enter'?'insertLineBreak':'insertText';
      if(t.isContentEditable)return this.contentKey(t,key,text,type);
      let [a,b]=this.readCursor(t);const old=t.value;
      if(key==='left'||key==='right'){
        const next=a!==b?(key==='left'?a:b):neighbor(old,a,key);
        this.setCursor(t,next);return true;
      }
      if(key==='backspace'&&a===b)a=neighbor(old,a,'left');
      const insertion=text??'',newValue=old.slice(0,a)+insertion+old.slice(b);
      if(t.maxLength>=0 && newValue.length>t.maxLength)return false;
      if(t.type==='number' && newValue!=='' && !Number.isFinite(Number(newValue)))return false;
      if(!this.inputEvent(t,'beforeinput',type,text))return false;
      try{t.setRangeText(insertion,a,b,'end');}
      catch{t.value=newValue;this.setCursor(t,a+insertion.length);}
      this.inputEvent(t,'input',type,text);return true;
    }
    pressKey(key) {
      if(key==='hide'){this.hideKeyboard();return;}
      if(['letters','numbers','symbols','shift'].includes(key)){
        if(key==='shift')this.shift=!this.shift;
        else{this.layer=key==='letters'?'abc':key==='numbers'?'123':'#+=';this.shift=false;}
        this.drawKeys();this.emit('keyboard.layout',this.keyboardId,{layer:this.layer,shift:this.shift});return;
      }
      const t=this.input;
      if(!isEditable(t)||!t.isConnected)return;
      if(document.activeElement!==t)t.focus({preventScroll:true});
      const label={enter:'Enter',backspace:'Backspace',space:' ',left:'ArrowLeft',right:'ArrowRight'}[key]??key;
      const event=()=>({key:label,bubbles:true,cancelable:true,composed:true});
      const accepted=t.dispatchEvent(new KeyboardEvent('keydown',event()));
      let changed=false;
      if(accepted){
        if(key==='enter' && t instanceof HTMLInputElement){
          if(this.options.onEnter)this.options.onEnter(t);
          else if(t.form?.requestSubmit)t.form.requestSubmit();
        }else changed=this.changeValue(t,key);
      }
      t.dispatchEvent(new KeyboardEvent('keyup',event()));
      if(this.shift&&this.layer==='abc' && key.length===1){this.shift=false;this.drawKeys();}
      if(!this.get(this.keyboardId).el.hidden)this.raise(this.get(this.keyboardId));
      this.emit('keyboard.key',this.keyboardId,{key:t.type==='password'?'key':label,changed});
    }
    destroy() {
      this.listeners.abort();this.observer.disconnect();this.restoreInputMode();
      this.zone.remove();for(const p of this.records.values())p.el.remove();this.records.clear();
    }
  }
  window.FitPanels=FitPanels;
})();
