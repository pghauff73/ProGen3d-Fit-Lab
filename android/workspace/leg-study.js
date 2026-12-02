(() => {
  'use strict';
  const bridge = window.FitLabLegStudy;
  if (!bridge || typeof bridge.start !== 'function') return;
  const el = id => document.getElementById(id);
  const dialog = el('legStudyDialog'), status = el('legStudyStatus'), report = el('legStudyReport');
  const progress = el('legStudyProgress'), count = el('legStudyCount');
  let running = false, started = false;
  const names = ['Front left', 'Front right', 'Rear left', 'Rear right'];
  const amount = n => typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString(undefined, {maximumFractionDigits: 2}) : '—';
  const percent = n => typeof n === 'number' && Number.isFinite(n) ? (100*n).toFixed(1)+'%' : '—';

  function node(tag, content) {
    const element = document.createElement(tag);
    if (content !== undefined) element.textContent = content;
    return element;
  }
  function showBusy(busy) {
    running = busy;
    el('legStudyRun').hidden = busy;
    el('legStudyCancel').hidden = !busy;
    el('legStudyCancel').disabled = false;
    el('legStudyProgressLine').hidden = !busy;
  }
  function table(title, rows) {
    const container = node('div'), t = node('table'), head = t.createTHead().insertRow();
    container.className = 'leg-study-table';
    t.createCaption().textContent = title;
    ['Region','Coverage','IoU','Raw RGB sum','Matched','Missing','Extra'].forEach(label => {
      const th = node('th',label); th.scope = 'col'; head.append(th);
    });
    const body = t.createTBody();
    rows.forEach(([name, metrics]) => {
      const row = body.insertRow(), th = node('th',name); th.scope = 'row'; row.append(th);
      [percent(metrics.coverage),percent(metrics.iou),amount(metrics.overlap_rgb_sum),
       amount(metrics.matched_pixels),amount(metrics.missing_pixels),amount(metrics.spill_pixels)].forEach(value => row.append(node('td',value)));
    });
    container.append(t);
    return container;
  }
  function showResult(result) {
    const selected = result.selected;
    status.textContent = selected ? 'Selected candidate t = '+selected.t : 'No candidate passed all coverage and overlap gates.';
    report.replaceChildren();
    let summary = result.eligible_count+' of '+result.evaluated_count+' candidates eligible.';
    if (selected) summary += ' Raw RGB distance sum on matching leg IDs: '+amount(result.raw_sum)+'.';
    report.append(node('p',summary));
    if (selected && result.tied_t?.length > 1) {
      report.append(node('p','Equal raw scores for '+result.tied_t.length+' candidates. A unique fit is required for grammar export.'));
    }
    if (selected?.eligible === true && result.selected_t === selected.t &&
        result.tied_t?.length === 1 && result.tied_t[0] === selected.t &&
        typeof result.selected_grammar === 'string' && result.selected_grammar.length > 0 &&
        typeof window.FitLabAndroid?.saveText === 'function') {
      const save = node('button','Save fitted grammar (.p3d)'), note = node('p');
      save.id = 'legStudyExport'; save.className = 'project-primary';
      note.setAttribute('role','status');
      save.addEventListener('click',() => {
        const name = 'Chair_Legs_t'+selected.t+'.p3d';
        try {
          note.textContent = window.FitLabAndroid.saveText(name,result.selected_grammar)
            ? 'Choose a destination for '+name+'.' : 'Could not start the save. Finish any open save and try again.';
        } catch (error) { note.textContent = 'Could not start the grammar save.'; }
      });
      report.append(save,note);
    }
    if (selected && result.previews && result.previews.length === 2) {
      const pair = node('div'); pair.className = 'leg-study-previews';
      ['Front','35° oblique'].forEach((name,i) => {
        const figure = node('figure'), image = node('img');
        image.alt = name+' chair legs with scored areas overlaid'; image.src = result.previews[i];
        figure.append(image,node('figcaption',name)); pair.append(figure);
      });
      report.append(pair,node('p','Green matches · Orange missing · Purple extra · Red wrong leg ID'));
    }
    const state = selected || result.min_penalty;
    if (!state || !state.views) return;
    if (!selected) report.append(node('p','Diagnostic candidate t = '+state.t+'. '+(state.reasons || []).join('. ')));
    const views = [['Front',state.views.front],['35° oblique',state.views.oblique]];
    report.append(table('Per-view fit',views));
    const more = node('details');
    more.append(node('summary','Four-leg scores for each view'));
    views.forEach(([label,m]) => more.append(table(label,names.map((name,i)=>[name,m.per_id[String(i+1)]]))));
    report.append(more);
  }
  function start() {
    if (running) return;
    started = true; report.replaceChildren(); count.textContent = ''; progress.removeAttribute('value');
    showBusy(true); status.textContent = 'Reading the two bundled chair photos…';
    try {
      if (bridge.start()) return;
      status.textContent = 'The fit could not start. Try again.';
    } catch (error) { status.textContent = 'Could not start the chair leg fit.'; }
    showBusy(false);
  }
  function open() {
    if (!dialog.open) dialog.showModal();
    if (!started) start();
  }
  window.FitLabCloseLegStudy = () => {
    if (!dialog.open) return false;
    dialog.close();
    return true;
  };
  window.FitLabLegStudyEvent = (kind,value) => {
    if (kind === 'progress') {
      if (!running) return;
      progress.max = value[1]; progress.value = value[0]; count.textContent = value[0]+' / '+value[1];
      status.textContent = 'Scoring chair leg candidates…';
      return;
    }
    showBusy(false);
    if (kind === 'result') showResult(value);
    else status.textContent = kind === 'cancelled' ? 'Fit cancelled.' : String(value || 'The fit could not finish.');
  };
  ['legStudyHome','legStudyReview'].forEach(id => { const action = el(id); action.hidden = false; action.addEventListener('click',open); });
  el('legStudyClose').addEventListener('click',window.FitLabCloseLegStudy);
  el('legStudyRun').addEventListener('click',start);
  el('legStudyCancel').addEventListener('click',() => {
    if (running && bridge.cancel()) {
      el('legStudyCancel').disabled = true;
      status.textContent = 'Cancelling fit…';
    }
  });
})();
