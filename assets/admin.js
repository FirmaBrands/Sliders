/* Sliders — presenter controls + template library */
(() => {
  const { Q, uid, store, topics, connect, mascot, $, $$, esc, clamp, vibrate, burst, readImage, imgId, isImgId } = SL;
  const sent = new Map();          // image id -> picture, for everything this phone has put on screen
  const lastAnswer = new Map();

  const toast = (msg, ms = 2200) => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms); };

  /* ---------- Pairing ---------- */
  let sess = store.get('admin', null);
  if (Q.get('r') && Q.get('k')) {
    sess = { room: Q.get('r').toUpperCase(), key: Q.get('k'), b: Q.get('b') != null ? +Q.get('b') : 0, broker: Q.get('broker') || null };
    store.set('admin', sess);
    history.replaceState(null, '', location.pathname + (sess.broker ? '?broker=' + encodeURIComponent(sess.broker) : ''));
  }

  /* ---------- Templates ---------- */
  let templates = store.get('templates', []);
  let tombstones = store.get('tombstones', {});      // id -> when it was deleted, so deletions sync too
  const touch = t => { t.updated = Date.now(); return t; };
  const saveTemplates = () => { store.set('templates', templates); store.set('tombstones', tombstones); queueSync(); };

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
  let bus = null, T = null, state = null, online = false, saveT = 0;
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
    $('#forgetBtn').hidden = !sess;
    if (!sess) { $('#idle').hidden = true; $('#live').hidden = true; $('#aRoomText').textContent = 'No screen'; return; }
    $('#aRoomText').innerHTML = `Room <b>${esc(sess.room)}</b>`;
    renderLive();
    T = topics(sess.room);
    connect({
      index: sess.b, onStatus: s => $('#aDot').classList.toggle('on', s === 'online'),
      onConnect: b => b.client && b.pub(T.ctl(sess.key), { type: 'hello' }, { qos: 1 }),
    }).then(b => {
      bus = b;
      bus.sub(T.state, d => {
        if (!d || d.v !== 1) return;
        clearTimeout(ackTimer); state = d; renderLive();
        if (d.phase === 'reveal') { clearTimeout(saveT); saveT = setTimeout(() => saveResults(), 1200); }
      });
      bus.sub(T.online, d => { online = !!(d && d.on); renderLive(); });
      bus.sub(T.need, d => {
        if (!d || !Array.isArray(d.ids)) return;
        const now = Date.now();
        for (const id of d.ids.slice(0, 24)) {
          if (!isImgId(id) || now - (lastAnswer.get(id) || 0) < 1500) continue;
          const pic = picFor(id);
          if (!pic) continue;
          lastAnswer.set(id, now);
          setTimeout(() => bus.pub(T.img(id), { d: pic }, { qos: 1 }), 300);   // give the screen a moment to answer first
        }
      });
      bus.sub(T.votes, (d, _t, [pid]) => { if (d) people.set(pid, d); else people.delete(pid); queueRender(); });
      bus.pub(T.ctl(sess.key), { type: 'hello' }, { qos: 1 });
    });
  }

  let rq = 0;
  const queueRender = () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; renderLive(); }); };

  function renderLive() {
    if (!sess) return;
    const running = !!(state && state.tpl);
    $('#idle').hidden = running;
    $('#live').hidden = !running;
    for (const id of ['#screenPill', '#screenPill0']) {
      const pill = $(id);
      pill.querySelector('.dot').classList.toggle('on', online);
      pill.lastElementChild.textContent = online ? 'Screen online' : 'Screen offline';
    }
    renderStartList();
    const ppl = state ? [...people.values()].filter(p => p.e === state.epoch) : [];
    $('#idleCount').textContent = ppl.length ? `${ppl.length} ${ppl.length === 1 ? 'person is' : 'people are'} in the room` : 'People can scan the code on screen to join now';
    if (!running) return;

    const revealed = state.phase === 'reveal';
    $('#faces').innerHTML = ppl.slice(-5).map(p => mascot(p.m, { outline: 6 })).join('') + `<b>${ppl.length}</b>`;
    $('#nowTitle').textContent = state.tpl.title || 'Untitled';

    const ready = ppl.filter(p => p.r === state.round && p.ok).length;
    const all = ppl.length > 0 && ready === ppl.length;
    const joining = state.qr === 'big' && !revealed;
    $('#readyText').textContent = joining ? `${ppl.length} joined` : ppl.length ? `${ready} of ${ppl.length} ready` : 'Waiting for people to join';
    $('#readyHint').textContent = joining ? 'Join code is on screen' : revealed ? 'Revealed' : all ? 'Everyone is ready' : '';
    $('#readyFill').style.width = `${ppl.length ? (ready / ppl.length) * 100 : 0}%`;

    const rb = $('#revealBtn');
    rb.textContent = revealed ? 'Reopen voting' : joining ? 'Open voting' : 'Reveal results';
    rb.classList.toggle('is-open', revealed);
    rb.classList.toggle('all-ready', all && !revealed && !joining);

    const k = { big: 0, small: 1, off: 2 }[state.qr] ?? 1;
    $('#qrSeg').style.setProperty('--k', k);
    $$('#qrSeg button').forEach(b => b.setAttribute('aria-checked', b.dataset.mode === state.qr));

    renderWho(ppl, revealed);
    if (revealed) queueShot();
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
    if (state.qr === 'big') { send('qr', { mode: 'small' }); vibrate(8); toast('Voting is open'); return; }
    send('reveal');
    vibrate([12, 50, 12, 50, 24]);
    const b = e.currentTarget, r = b.getBoundingClientRect();
    burst(document.body, r.left + r.width / 2, r.top + r.height / 2 + scrollY, { count: 22, spread: 160, size: 9 });
    b.animate([{ transform: 'scale(.92)' }, { transform: 'scale(1.04)' }, { transform: 'none' }], { duration: 500, easing: 'cubic-bezier(.34,1.56,.64,1)' });
  });
  $('#resetBtn').addEventListener('click', () => { if (confirm('Clear every vote and let everyone answer again?')) { send('reset'); toast('Votes cleared'); } });
  $('#endBtn').addEventListener('click', () => { if (confirm('End this session? The screen goes back to the join code.')) { send('end'); toast('Session ended'); } });
  $('#nextBtn').addEventListener('click', () => openEditor('session'));
  $('#newSession').addEventListener('click', () => openEditor('session'));
  $('#qrSeg').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) { vibrate(4); send('qr', { mode: b.dataset.mode }); if (state) { state.qr = b.dataset.mode; renderLive(); } } });
  $('#clearBtn').addEventListener('click', () => { if (confirm('Remove everyone from the room? They have to tap Join again to take part.')) { send('clear'); toast('Audience cleared'); } });
  $('#forgetBtn').addEventListener('click', () => { if (confirm('Disconnect this phone from the screen?')) { store.del('admin'); location.reload(); } });

  function picFor(id) {
    let pic = sent.get(id);
    if (!pic) for (const t of templates) for (const s of t.sliders) for (const p of [s.lImg, s.rImg]) if (p && !pic && imgId(p) === id) pic = p;
    if (pic) sent.set(id, pic);
    return pic || null;
  }

  function present(t) {
    if (!t || !bus) { toast('Not connected to the screen yet'); return; }
    const sliders = t.sliders.map(s => {
      const out = { q: s.q, l: s.l, r: s.r };
      for (const side of ['l', 'r']) {
        const d = s[side + 'Img'];
        if (d) { const iid = imgId(d); out[side + 'i'] = iid; sent.set(iid, d); bus.pub(T.img(iid), { d }, { retain: true, qos: 1 }); }
      }
      return out;
    });
    send('load', { tpl: { id: t.id, title: t.title, titles: !!t.titles, sliders } });
    vibrate(10);
    toast('Session started');
    showTab('live');
  }

  /* Templates you can start straight from the session screen */
  function renderStartList() {
    $('#startTpl').hidden = !templates.length;
    $('#startList').innerHTML = templates.map(t => `
      <div class="present-row">
        <div><b>${esc(t.title || 'Untitled')}</b><small>${t.sliders.length} slider${t.sliders.length === 1 ? '' : 's'}</small></div>
        <button class="btn small" data-start="${esc(t.id)}">Start</button>
      </div>`).join('');
  }
  $('#startList').addEventListener('click', e => {
    const b = e.target.closest('[data-start]'); if (!b) return;
    present(templates.find(t => t.id === b.dataset.start));
  });
  const renderPresent = renderStartList;

  /* ---------- Template library ---------- */
  function renderTemplates() {
    const list = $('#tplList');
    if (!templates.length) { list.innerHTML = '<p class="empty-tpl">No templates yet. Save sliders you reuse here, or tick “Also save as a template” when you start a session.</p>'; return; }
    list.innerHTML = templates.map((t, i) => `
      <article class="tpl" style="--i:${i}">
        <h3>${esc(t.title || 'Untitled')}</h3>
        <div class="tpl-qs">${t.sliders.slice(0, 3).map(s => `<span>${esc(s.q || `${s.l || 'Image'} — ${s.r || 'Image'}`)}</span>`).join('')}${t.sliders.length > 3 ? `<span>+${t.sliders.length - 3} more</span>` : ''}</div>
        <div class="tpl-act">
          <button class="btn" data-act="edit" data-id="${esc(t.id)}">Edit</button>
          <button class="btn flat" data-act="del" data-id="${esc(t.id)}">Delete</button>
          ${sess ? `<button class="btn primary grow" data-act="present" data-id="${esc(t.id)}">Start</button>` : ''}
        </div>
      </article>`).join('');
  }
  $('#tplList').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const t = templates.find(x => x.id === b.dataset.id); if (!t) return;
    if (b.dataset.act === 'edit') openEditor('template', t);
    if (b.dataset.act === 'dup') {
      const c = touch(JSON.parse(JSON.stringify(t))); c.id = uid(8); c.title = t.title + ' copy';
      templates.splice(templates.indexOf(t) + 1, 0, c); saveTemplates(); renderTemplates(); renderPresent(); toast('Duplicated');
    }
    if (b.dataset.act === 'del' && confirm(`Delete “${t.title}”?`)) {
      tombstones[t.id] = Date.now();
      templates = templates.filter(x => x !== t); saveTemplates(); renderTemplates(); renderPresent(); toast('Deleted');
    }
    if (b.dataset.act === 'present') present(t);
  });
  $('#newBtn').addEventListener('click', () => openEditor('template'));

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
        const clean = { id: String(t.id || uid(8)), updated: Date.now(), title: String(t.title || 'Untitled').slice(0, 120), titles: !!t.titles,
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
  let editing = null, edMode = 'session';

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

  /* mode 'session': write the sliders for right now (optionally keep them). mode 'template': manage the library. */
  function fillEditor(t) {
    edTitle.value = t ? t.title : '';
    $('#edTitles').checked = !!(t && t.titles);
    edList.innerHTML = '';
    (t && t.sliders.length ? t.sliders : [{ q: '', l: '', r: '' }]).forEach(s => edList.appendChild(edRow(JSON.parse(JSON.stringify(s)))));
    renumber(); showQ();
  }
  /* Questions only show on screen when slider titles are on, so only ask for them then */
  const showQ = () => edList.classList.toggle('no-q', !$('#edTitles').checked);
  $('#edTitles').addEventListener('change', showQ);
  function openEditor(mode, t = null) {
    edMode = mode; editing = mode === 'template' ? t : null;
    const session = mode === 'session';
    $('#edHeading').textContent = session ? 'New session' : t ? 'Edit template' : 'New template';
    $('#edSubmit').textContent = session ? 'Start' : 'Save';
    $('#edSubmit2').textContent = session ? 'Start session' : 'Save template';
    $('#edSaveWrap').hidden = !session;
    $('#edSave').checked = false;
    const load = $('#edLoad');
    $('#edLoadWrap').hidden = !session || !templates.length;
    load.innerHTML = '<option value="">Choose…</option>' + templates.map(x => `<option value="${esc(x.id)}">${esc(x.title || 'Untitled')}</option>`).join('');
    fillEditor(t);
    sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false'); sheet.scrollTop = 0;
    document.body.style.overflow = 'hidden';
    if (!t) setTimeout(() => edTitle.focus(), 400);
  }
  $('#edLoad').addEventListener('change', e => {
    const t = templates.find(x => x.id === e.target.value);
    if (t) { fillEditor(t); vibrate(6); }
  });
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
    if (edMode === 'session') {
      if (state && state.tpl && state.phase !== 'lobby' && !confirm('Replace the session on screen? Its votes will be cleared.')) return;
      let t = { id: uid(8), ...data };
      if ($('#edSave').checked) { templates.unshift(touch(t)); saveTemplates(); renderTemplates(); }
      closeEditor(); present(t);
      return;
    }
    if (editing) touch(Object.assign(editing, data));
    else templates.unshift(touch({ id: uid(8), ...data }));
    saveTemplates(); renderTemplates(); renderPresent();
    closeEditor(); vibrate(8); toast('Saved');
  });

  /* ---------- GitHub: templates ---------- */
  const TPL_PATH = 'templates.json';
  let syncT = 0, syncing = false, syncAgain = false;
  function queueSync() { if (!GH.on) return; clearTimeout(syncT); syncT = setTimeout(syncTemplates, 900); }

  function mergeTemplates(remote) {
    const dead = { ...remote.deleted };
    for (const [id, ts] of Object.entries(tombstones)) dead[id] = Math.max(dead[id] || 0, ts);
    const byId = new Map();
    for (const t of remote.templates || []) byId.set(t.id, t);
    for (const t of templates) { const r = byId.get(t.id); if (!r || (t.updated || 0) >= (r.updated || 0)) byId.set(t.id, t); }
    const alive = t => !(dead[t.id] && dead[t.id] >= (t.updated || 0));
    const order = [...templates.map(t => t.id), ...(remote.templates || []).map(t => t.id)];
    const merged = [...new Set(order)].map(id => byId.get(id)).filter(t => t && alive(t));
    return { templates: merged, deleted: dead };
  }

  async function syncTemplates() {
    if (!GH.on) return;
    if (syncing) { syncAgain = true; return; }
    syncing = true; setGhStatus('Syncing…');
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const file = await GH.read(TPL_PATH);
        let remote = { templates: [], deleted: {} };
        if (file) { try { remote = JSON.parse(file.text); } catch {} }
        const next = mergeTemplates(remote);
        templates = next.templates; tombstones = next.deleted;
        store.set('templates', templates); store.set('tombstones', tombstones);
        renderTemplates(); renderPresent();
        const text = JSON.stringify(next, null, 2);
        if (file && file.text.trim() === text.trim()) break;
        try { await GH.write(TPL_PATH, text, 'Update templates', file && file.sha); break; }
        catch (e) { if (e.status === 409 && attempt < 2) continue; throw e; }   // someone else saved first: merge again
      }
      store.set('ghLast', Date.now());
      setGhStatus();
    } catch (e) {
      setGhStatus(`Couldn't sync: ${e.message}`, true);
    } finally {
      syncing = false;
      if (syncAgain) { syncAgain = false; queueSync(); }
    }
  }

  function setGhStatus(msg, bad) {
    $('#ghForm').hidden = GH.on; $('#ghOn').hidden = !GH.on;
    if (!GH.on) return;
    $('#ghRepoName').textContent = GH.repo;
    const last = store.get('ghLast', 0);
    const el = $('#ghLast');
    el.classList.toggle('bad', !!bad);
    el.textContent = msg || (last ? `Synced ${new Date(last).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : 'Not synced yet');
  }

  $('#ghForm').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#ghErr'), btn = $('#ghConnect');
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Checking…';
    try {
      await GH.connect($('#ghRepo').value, $('#ghToken').value);
      if (!GH.isPrivate && !confirm('This repository is public, so saved results will be visible to anyone. Use it anyway?')) { GH.disconnect(); throw new Error('Choose a private repository'); }
      $('#ghToken').value = '';
      vibrate(8); toast('Connected to GitHub');
      setGhStatus(); await syncTemplates();
    } catch (ex) { err.textContent = ex.message; }
    btn.disabled = false; btn.textContent = 'Connect';
  });
  $('#ghSync').addEventListener('click', () => { vibrate(4); syncTemplates(); });
  $('#ghOff').addEventListener('click', () => { if (confirm('Disconnect this phone from GitHub? Nothing in the repository is deleted.')) { GH.disconnect(); setGhStatus(); toast('Disconnected'); } });

  /* ---------- Results ---------- */
  const sliderLabel = s => s.q || `${s.l || 'Image'} – ${s.r || 'Image'}`;
  function collectResults() {
    if (!state || !state.tpl) return null;
    const ppl = [...people.values()].filter(p => p.e === state.epoch && p.r === state.round && Array.isArray(p.v));
    const sl = state.tpl.sliders;
    const tpl = templates.find(t => t.id === state.tpl.id);
    return {
      template: { id: state.tpl.id, title: state.tpl.title, sliders: sl.map(s => ({ question: s.q, left: s.l, right: s.r })) },
      room: sess.room, round: state.round, revealedAt: new Date().toISOString(),
      averages: sl.map((_, i) => { const a = state.avg && state.avg[i]; return a == null ? null : Math.round(a * 100); }),
      people: ppl.map(p => ({ name: p.n, mascot: p.m, votes: sl.map((_, i) => (typeof p.v[i] === 'number' ? Math.round(clamp(p.v[i]) * 100) : null)) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      _hasImages: !!(tpl && tpl.sliders.some(s => s.lImg || s.rImg)),
    };
  }
  const csvCell = v => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  function toCSV(r) {
    const head = ['Name', 'Mascot', ...r.template.sliders.map(s => `${sliderLabel({ q: s.question, l: s.left, r: s.right })} (0 = ${s.left || 'left'}, 100 = ${s.right || 'right'})`)];
    const rows = r.people.map(p => [p.name, p.mascot, ...p.votes]);
    rows.push(['Average', '', ...r.averages]);
    return [head, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }
  const slug = s => (s || 'session').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 40) || 'session';

  function setSaveStatus(msg, bad) { const el = $('#saveStatus'); el.textContent = msg || ''; el.classList.toggle('bad', !!bad); }

  /* ---------- Results as a picture ---------- */
  function imageData() {
    if (!state || !state.tpl) return null;
    const ppl = [...people.values()].filter(p => p.e === state.epoch && p.r === state.round && Array.isArray(p.v));
    return {
      title: state.tpl.title, titles: !!state.tpl.titles,
      date: new Date().toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' }),
      sliders: state.tpl.sliders.map(s => ({ q: s.q, l: s.l, r: s.r, lImg: s.li ? picFor(s.li) : null, rImg: s.ri ? picFor(s.ri) : null })),
      people: ppl.map(p => ({ n: p.n, m: p.m, v: state.tpl.sliders.map((_, i) => (typeof p.v[i] === 'number' ? clamp(p.v[i]) : null)) })),
      avg: state.tpl.sliders.map((_, i) => (state.avg && state.avg[i] != null ? state.avg[i] : null)),
    };
  }
  let shot = null, shotKey = '', shotT = 0;
  const toBlob = c => new Promise(res => c.toBlob(res, 'image/png'));
  async function makeShot() {
    const d = imageData(); if (!d) return null;
    const key = JSON.stringify([d.title, d.avg, d.people.map(p => p.v)]);
    if (shot && key === shotKey) return shot;
    const blob = await toBlob(await SL.resultsImage(d));
    shot = blob; shotKey = key;
    return blob;
  }
  function queueShot() { clearTimeout(shotT); shotT = setTimeout(() => makeShot().catch(() => {}), 600); }
  const shotName = () => `${slug(state && state.tpl ? state.tpl.title : 'results')}-${new Date().toISOString().slice(0, 10)}.png`;
  function deliver(blob) {
    const file = new File([blob], shotName(), { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
      navigator.share({ files: [file], title: state.tpl.title }).catch(() => {});
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const blobToB64 = blob => new Promise(res => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(blob); });

  let savedKey = '';
  async function saveResults(force) {
    const r = collectResults(); if (!r) return;
    const key = state.round + JSON.stringify(r.averages) + r.people.length;
    if (!force && key === savedKey) return;
    savedKey = key;
    if (!GH.on) { setSaveStatus('Connect GitHub in Templates to save results automatically.'); return; }
    const saved = store.get('saved', {});
    let entry = saved[state.round];
    if (!entry) {
      const d = new Date(), pad = n => String(n).padStart(2, '0');
      const base = `results/${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}/${pad(d.getHours())}${pad(d.getMinutes())}-${slug(r.template.title)}-${state.round}`;
      entry = { base };
    }
    delete r._hasImages;
    setSaveStatus('Saving to GitHub…');
    try {
      const png = await makeShot().then(b => b && blobToB64(b)).catch(() => null);
      const files = [['json', JSON.stringify(r, null, 2)], ['csv', toCSV(r)]];
      if (png) files.push(['png', { base64: png }]);
      for (const [ext, text] of files) {
        const path = `${entry.base}.${ext}`;
        let sha = entry[ext];
        try { entry[ext] = (await GH.write(path, text, `Results: ${r.template.title}`, sha)).sha; }
        catch (e) {
          if (e.status !== 409 && e.status !== 422) throw e;
          const cur = await GH.read(path);          // file changed or sha lost: update on top of what's there
          entry[ext] = (await GH.write(path, text, `Results: ${r.template.title}`, cur && cur.sha)).sha;
        }
      }
      saved[state.round] = entry; store.set('saved', saved);
      setSaveStatus(`Saved to GitHub: ${entry.base.split('/').pop()}`);
    } catch (e) {
      savedKey = '';
      setSaveStatus(`Couldn't save to GitHub: ${e.message}`, true);
    }
  }

  $('#csvBtn').addEventListener('click', async () => {
    const d = imageData(); if (!d) return;
    const key = JSON.stringify([d.title, d.avg, d.people.map(p => p.v)]);
    if (shot && key === shotKey) { deliver(shot); return; }      // ready already: share straight away
    const btn = $('#csvBtn'); btn.disabled = true; btn.textContent = 'Making image…';
    try { deliver(await makeShot()); } catch { toast("Couldn't make the image"); }
    btn.disabled = false; btn.textContent = 'Download results';
  });

  /* ---------- Boot ---------- */
  templates.forEach(t => { if (t.updated == null) t.updated = 0; });
  renderTemplates(); renderStartList();
  setGhStatus(); if (GH.on) syncTemplates();
  showTab(store.get('tab', 'live'));
  startLive();
})();
