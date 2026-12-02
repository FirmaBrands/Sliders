/* Sliders — presenter controls + template library */
(() => {
  const { Q, uid, store, topics, connect, mascot, $, $$, esc, clamp, vibrate, burst, readImage, imgId } = SL;

  const toast = (msg, ms = 2200) => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms); };

  /* ---------- Pairing ---------- */
  let sess = store.get('admin', null);
  if (Q.get('r') && Q.get('k')) {
    sess = { room: Q.get('r').toUpperCase(), key: Q.get('k'), b: Q.get('b') != null ? +Q.get('b') : 0, broker: Q.get('broker') || null };
    store.set('admin', sess);
    history.replaceState(null, '', location.pathname + (sess.broker ? '?broker=' + encodeURIComponent(sess.broker) : ''));
  }

  /* ---------- Templates ---------- */
  let templates = store.get('templates', null);
  const saveTemplates = () => store.set('templates', templates);
  async function loadTemplates() {
    if (templates) return;
    try { const r = await fetch('templates.json', { cache: 'no-store' }); templates = (await r.json()).templates || []; }
    catch { templates = []; }
    templates.forEach(t => { t.id = t.id || uid(8); });
    saveTemplates();
  }

  /* ---------- Tabs ---------- */
  const tabs = $('.tabs');
  function showTab(name) {
    tabs.dataset.on = name;
    $$('[data-tab]', tabs).forEach(b => b.setAttribute('aria-selected', b.dataset.tab === name));
    $('#tab-live').hidden = name !== 'live';
    $('#tab-tpl').hidden = name !== 'tpl';
    store.set('tab', name);
  }
  tabs.addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { vibrate(4); showTab(b.dataset.tab); } });

  /* ---------- Live ---------- */
  let bus = null, T = null, state = null, online = false;
  const people = new Map();
  let ackTimer = 0;

  function send(type, extra = {}) {
    if (!bus) { toast('Not connected yet'); return; }
    bus.pub(T.ctl(sess.key), { type, ...extra, t: Date.now() }, { qos: 1 });
    clearTimeout(ackTimer);
    ackTimer = setTimeout(() => toast("The screen didn't respond. Is it open?", 3200), 4000);
  }

  function startLive() {
    $('#noRoom').hidden = !!sess;
    $('#live').hidden = !sess;
    if (!sess) { $('#aRoomText').textContent = 'No screen'; return; }
    $('#aRoomText').innerHTML = `Room <b>${esc(sess.room)}</b>`;
    T = topics(sess.room);
    connect({
      index: sess.b, onStatus: s => $('#aDot').classList.toggle('on', s === 'online'),
      onConnect: b => b.client && b.pub(T.ctl(sess.key), { type: 'hello' }, { qos: 1 }),
    }).then(b => {
      bus = b;
      bus.sub(T.state, d => { if (d && d.v === 1) { clearTimeout(ackTimer); state = d; renderLive(); } });
      bus.sub(T.online, d => { online = !!(d && d.on); renderLive(); });
      bus.sub(T.votes, (d, _t, [pid]) => { if (d) people.set(pid, d); else people.delete(pid); queueRender(); });
      bus.pub(T.ctl(sess.key), { type: 'hello' }, { qos: 1 });
    });
  }

  let rq = 0;
  const queueRender = () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; renderLive(); }); };

  function renderLive() {
    const pill = $('#screenPill');
    pill.querySelector('.dot').classList.toggle('on', online);
    pill.lastElementChild.textContent = online ? 'Screen online' : 'Screen offline';
    if (!state) return;
    const ppl = [...people.values()].filter(p => p.e === state.epoch);
    const revealed = state.phase === 'reveal';
    $('#pCount').textContent = ppl.length;
    $('#faces').innerHTML = ppl.slice(-4).map(p => mascot(p.m, { outline: 6 })).join('');

    const tpl = state.tpl;
    const title = $('#nowTitle');
    title.textContent = tpl ? tpl.title : 'Nothing on screen';
    title.classList.toggle('muted', !tpl);

    const prog = $('#prog');
    if (!tpl) prog.innerHTML = '';
    else {
      if (prog.childElementCount !== tpl.sliders.length || prog.dataset.k !== state.round) {
        prog.dataset.k = state.round;
        prog.innerHTML = tpl.sliders.map(s => `<div class="prog-row"><div class="prog-q"><span>${esc(s.q || `${s.l || 'Image'} — ${s.r || 'Image'}`)}</span><span></span></div><div class="bar"><i></i><b></b></div></div>`).join('');
      }
      [...prog.children].forEach((row, i) => {
        const vs = ppl.filter(p => p.r === state.round && Array.isArray(p.v) && typeof p.v[i] === 'number').map(p => clamp(p.v[i]));
        row.querySelector('.prog-q span:last-child').textContent = `${vs.length}/${ppl.length}`;
        const bar = row.querySelector('.bar');
        bar.style.setProperty('--p', ppl.length ? vs.length / ppl.length : 0);
        bar.style.setProperty('--a', vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : .5);
        bar.style.setProperty('--s', vs.length ? 1 : 0);
      });
    }

    const rb = $('#revealBtn');
    rb.disabled = !tpl;
    rb.textContent = revealed ? 'Reopen voting' : 'Reveal results';
    rb.classList.toggle('is-open', revealed);
    $('#resetBtn').disabled = !tpl;
    $('#endBtn').disabled = !tpl;

    const k = { big: 0, small: 1, off: 2 }[state.qr] ?? 1;
    $('#qrSeg').style.setProperty('--k', k);
    $$('#qrSeg button').forEach(b => b.setAttribute('aria-checked', b.dataset.mode === state.qr));

    renderWho(ppl, revealed);
    renderPresent();
  }

  /* After the reveal: every slider, everyone on it, left to right */
  function renderWho(ppl, revealed) {
    const block = $('#whoBlock');
    block.hidden = !revealed || !state.tpl;
    $('#whoScreen').checked = !!state.who;
    if (block.hidden) return;
    $('#whoList').innerHTML = state.tpl.sliders.map((s, i) => {
      const vs = ppl.filter(p => p.r === state.round && Array.isArray(p.v) && typeof p.v[i] === 'number')
        .map(p => ({ n: p.n, m: p.m, v: clamp(p.v[i]) })).sort((a, b) => a.v - b.v);
      const avg = state.avg && state.avg[i];
      return `<section class="who-s">
        <div class="who-ends"><span>${esc(s.l || 'Left')}</span>${s.q && state.tpl.titles ? `<b>${esc(s.q)}</b>` : ''}<span>${esc(s.r || 'Right')}</span></div>
        <div class="who-track">${avg != null ? `<i class="who-avg" style="--a:${avg}"></i>` : ''}${vs.map(p => `<span class="who-dot" style="--a:${p.v}">${mascot(p.m)}</span>`).join('')}</div>
        <ul class="who-people">${vs.map(p => `<li><span class="who-m">${mascot(p.m)}</span><span class="who-n">${esc(p.n)}</span><span class="who-bar"><i style="--a:${p.v}"></i></span><span class="who-side">${esc(p.v < .5 ? (s.l || 'Left') : (s.r || 'Right'))}</span></li>`).join('') || '<li class="who-none">No votes</li>'}</ul>
      </section>`;
    }).join('');
  }
  $('#whoScreen').addEventListener('change', e => { vibrate(6); send('who', { on: e.target.checked }); });

  $('#revealBtn').addEventListener('click', e => {
    if (!state || !state.tpl) return;
    if (state.phase === 'reveal') { send('reopen'); vibrate(6); return; }
    send('reveal');
    vibrate([12, 50, 12, 50, 24]);
    const b = e.currentTarget, r = b.getBoundingClientRect();
    burst(document.body, r.left + r.width / 2, r.top + r.height / 2 + scrollY, { count: 22, spread: 160, size: 9 });
    b.animate([{ transform: 'scale(.92)' }, { transform: 'scale(1.04)' }, { transform: 'none' }], { duration: 500, easing: 'cubic-bezier(.34,1.56,.64,1)' });
  });
  $('#resetBtn').addEventListener('click', () => { if (confirm('Clear every vote and start this round again?')) { send('reset'); toast('Votes cleared'); } });
  $('#endBtn').addEventListener('click', () => { send('end'); toast('Taken off screen'); });
  $('#qrSeg').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) { vibrate(4); send('qr', { mode: b.dataset.mode }); if (state) { state.qr = b.dataset.mode; renderLive(); } } });
  $('#clearBtn').addEventListener('click', () => { if (confirm('Remove everyone from the room? People still on the page will rejoin automatically.')) { send('clear'); toast('Audience cleared'); } });
  $('#forgetBtn').addEventListener('click', () => { if (confirm('Disconnect this phone from the screen?')) { store.del('admin'); location.reload(); } });

  function present(id) {
    const t = templates.find(x => x.id === id);
    if (!t) return;
    const sliders = t.sliders.map(s => {
      const out = { q: s.q, l: s.l, r: s.r };
      for (const side of ['l', 'r']) {
        const d = s[side + 'Img'];
        if (d) { const iid = imgId(d); out[side + 'i'] = iid; bus.pub(T.img(iid), { d }, { retain: true, qos: 1 }); }
      }
      return out;
    });
    send('load', { tpl: { id: t.id, title: t.title, titles: !!t.titles, sliders } });
    vibrate(10);
    toast('On screen');
    showTab('live');
  }

  function renderPresent() {
    const cur = state && state.tpl ? state.tpl.id : null;
    $('#presentList').innerHTML = templates.length ? templates.map(t => `
      <div class="present-row ${t.id === cur ? 'on' : ''}">
        <div><b>${esc(t.title || 'Untitled')}</b><small>${t.sliders.length} slider${t.sliders.length === 1 ? '' : 's'}</small></div>
        <button class="btn small ${t.id === cur ? 'flat' : ''}" data-present="${esc(t.id)}">${t.id === cur ? 'Restart' : 'Present'}</button>
      </div>`).join('') : '<p class="empty-tpl">Make a template to present it here.</p>';
  }
  $('#presentList').addEventListener('click', e => {
    const b = e.target.closest('[data-present]'); if (!b) return;
    if (state && state.tpl && state.tpl.id === b.dataset.present && !confirm('Restart this presentation? Current votes will be cleared.')) return;
    present(b.dataset.present);
  });

  /* ---------- Template library ---------- */
  function renderTemplates() {
    const list = $('#tplList');
    if (!templates.length) { list.innerHTML = '<p class="empty-tpl">No templates yet. Tap New to make your first.</p>'; return; }
    list.innerHTML = templates.map((t, i) => `
      <article class="tpl" style="--i:${i}">
        <h3>${esc(t.title || 'Untitled')}</h3>
        <div class="tpl-qs">${t.sliders.slice(0, 3).map(s => `<span>${esc(s.q || `${s.l || 'Image'} — ${s.r || 'Image'}`)}</span>`).join('')}${t.sliders.length > 3 ? `<span>+${t.sliders.length - 3} more</span>` : ''}</div>
        <div class="tpl-act">
          <button class="btn" data-act="edit" data-id="${esc(t.id)}">Edit</button>
          <button class="btn" data-act="dup" data-id="${esc(t.id)}">Duplicate</button>
          <button class="btn" data-act="del" data-id="${esc(t.id)}">Delete</button>
          ${sess ? `<button class="btn primary grow" data-act="present" data-id="${esc(t.id)}">Present</button>` : ''}
        </div>
      </article>`).join('');
  }
  $('#tplList').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const t = templates.find(x => x.id === b.dataset.id); if (!t) return;
    if (b.dataset.act === 'edit') openEditor(t);
    if (b.dataset.act === 'dup') {
      const c = JSON.parse(JSON.stringify(t)); c.id = uid(8); c.title = t.title + ' copy';
      templates.splice(templates.indexOf(t) + 1, 0, c); saveTemplates(); renderTemplates(); renderPresent(); toast('Duplicated');
    }
    if (b.dataset.act === 'del' && confirm(`Delete “${t.title}”?`)) {
      templates = templates.filter(x => x !== t); saveTemplates(); renderTemplates(); renderPresent(); toast('Deleted');
    }
    if (b.dataset.act === 'present') present(t.id);
  });
  $('#newBtn').addEventListener('click', () => openEditor(null));

  $('#exportBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ templates }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'sliders-templates.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#importIn').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const incoming = (Array.isArray(data) ? data : data.templates || []).filter(t => t && Array.isArray(t.sliders));
      let added = 0;
      for (const t of incoming) {
        const okImg = v => (typeof v === 'string' && /^data:image\/(webp|jpeg|png);base64,/.test(v) ? v : undefined);
        const clean = { id: String(t.id || uid(8)), title: String(t.title || 'Untitled').slice(0, 120), titles: !!t.titles,
          sliders: t.sliders.slice(0, 12).map(s => ({ q: String(s.q || ''), l: String(s.l || ''), r: String(s.r || ''), lImg: okImg(s.lImg), rImg: okImg(s.rImg) })) };
        const i = templates.findIndex(x => x.id === clean.id);
        if (i >= 0) templates[i] = clean; else { templates.push(clean); added++; }
      }
      saveTemplates(); renderTemplates(); renderPresent();
      toast(`Imported ${incoming.length} template${incoming.length === 1 ? '' : 's'}`);
    } catch { toast("That file isn't a Sliders export"); }
    e.target.value = '';
  });

  /* ---------- Editor ---------- */
  const sheet = $('#sheet'), edList = $('#edList'), edTitle = $('#edTitle');
  let editing = null;

  function edRow(s = { q: '', l: '', r: '' }, animate) {
    const d = document.createElement('div');
    d.className = 'ed' + (animate ? ' enter' : '');
    d.innerHTML = `
      <div class="ed-top">
        <span class="ed-n"></span>
        <button type="button" class="btn flat icon" data-ed="up" aria-label="Move up"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg></button>
        <button type="button" class="btn flat icon" data-ed="down" aria-label="Move down"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>
        <button type="button" class="btn flat icon" data-ed="del" aria-label="Remove slider"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <input class="input ed-q" maxlength="160" placeholder="Question">
      <div class="ed-ends">
        <div class="ed-end" data-side="l"><button type="button" class="ed-img" aria-label="Add an image for the left end"></button><input class="input" maxlength="48" placeholder="Left end"></div>
        <i></i>
        <div class="ed-end" data-side="r"><input class="input" maxlength="48" placeholder="Right end"><button type="button" class="ed-img" aria-label="Add an image for the right end"></button></div>
      </div>`;
    const [q, l, r] = $$('input', d);
    q.value = s.q || ''; l.value = s.l || ''; r.value = s.r || '';
    d._img = { l: s.lImg || null, r: s.rImg || null };
    paintImg(d, 'l'); paintImg(d, 'r');
    return d;
  }
  const IMG_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5"/></svg>';
  function paintImg(d, side) {
    const b = $(`.ed-end[data-side="${side}"] .ed-img`, d), src = d._img[side];
    b.classList.toggle('has', !!src);
    b.innerHTML = src ? `<img alt=""><span class="ed-x" aria-hidden="true">×</span>` : IMG_ICON;
    if (src) b.firstChild.src = src;
    b.setAttribute('aria-label', src ? `Remove the ${side === 'l' ? 'left' : 'right'} image` : `Add an image for the ${side === 'l' ? 'left' : 'right'} end`);
  }
  const imgPicker = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true });
  document.body.appendChild(imgPicker);
  let imgTarget = null;
  imgPicker.addEventListener('change', async () => {
    const f = imgPicker.files[0]; if (!f || !imgTarget) return;
    try { imgTarget.d._img[imgTarget.side] = await readImage(f); paintImg(imgTarget.d, imgTarget.side); vibrate(6); }
    catch { toast("That image couldn't be read"); }
  });
  const renumber = () => $$('.ed', edList).forEach((d, i, all) => {
    $('.ed-n', d).textContent = i + 1;
    $('[data-ed="up"]', d).disabled = i === 0;
    $('[data-ed="down"]', d).disabled = i === all.length - 1;
    $('[data-ed="del"]', d).disabled = all.length === 1;
  });

  function openEditor(t) {
    editing = t;
    $('#edHeading').textContent = t ? 'Edit template' : 'New template';
    edTitle.value = t ? t.title : '';
    $('#edTitles').checked = !!(t && t.titles);
    edList.innerHTML = '';
    (t ? t.sliders : [{ q: '', l: '', r: '' }]).forEach(s => edList.appendChild(edRow(s)));
    renumber();
    sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false'); sheet.scrollTop = 0;
    document.body.style.overflow = 'hidden';
    if (!t) setTimeout(() => edTitle.focus(), 400);
  }
  function closeEditor() { sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true'); document.body.style.overflow = ''; editing = null; }

  $('#edCancel').addEventListener('click', closeEditor);
  $('#edAdd').addEventListener('click', () => {
    if ($$('.ed', edList).length >= 12) { toast('12 sliders is the maximum'); return; }
    const d = edRow(undefined, true); edList.appendChild(d); renumber(); vibrate(5);
    setTimeout(() => { d.scrollIntoView({ behavior: 'smooth', block: 'center' }); $('input', d).focus({ preventScroll: true }); }, 50);
  });
  edList.addEventListener('click', e => {
    const ib = e.target.closest('.ed-img');
    if (ib) {
      const d = ib.closest('.ed'), side = ib.closest('.ed-end').dataset.side;
      if (d._img[side]) { d._img[side] = null; paintImg(d, side); return; }
      imgTarget = { d, side }; imgPicker.value = ''; imgPicker.click(); return;
    }
    const b = e.target.closest('[data-ed]'); if (!b) return;
    const d = b.closest('.ed');
    const first = new Map($$('.ed', edList).map(x => [x, x.getBoundingClientRect().top]));
    if (b.dataset.ed === 'up' && d.previousElementSibling) edList.insertBefore(d, d.previousElementSibling);
    if (b.dataset.ed === 'down' && d.nextElementSibling) edList.insertBefore(d.nextElementSibling, d);
    if (b.dataset.ed === 'del') { d.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.92)' }], { duration: 220 }).onfinish = () => { d.remove(); renumber(); }; return; }
    renumber(); vibrate(4);
    // FLIP so rows glide into place
    $$('.ed', edList).forEach(x => {
      const dy = first.get(x) - x.getBoundingClientRect().top;
      if (dy) x.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.34,1.4,.64,1)' });
    });
  });
  $('#edForm').addEventListener('submit', e => {
    e.preventDefault();
    const sliders = $$('.ed', edList).map(d => {
      const [q, l, r] = $$('input', d).map(i => i.value.trim());
      const s = { q, l, r };
      if (d._img.l) s.lImg = d._img.l;
      if (d._img.r) s.rImg = d._img.r;
      return s;
    });
    const missing = sliders.findIndex(s => (!s.l && !s.lImg) || (!s.r && !s.rImg));
    if (missing >= 0) {
      toast('Each end needs a word or an image');
      const d = $$('.ed', edList)[missing]; d.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const data = { title: edTitle.value.trim(), titles: $('#edTitles').checked, sliders };
    if (editing) Object.assign(editing, data);
    else templates.unshift({ id: uid(8), ...data });
    saveTemplates(); renderTemplates(); renderPresent();
    closeEditor(); vibrate(8); toast('Saved');
  });

  /* ---------- Boot ---------- */
  loadTemplates().then(() => {
    renderTemplates(); renderPresent();
    showTab(sess ? (store.get('tab', 'live')) : 'tpl');
    if (!sess) $('#noRoom').hidden = false;
    startLive();
  });
})();
