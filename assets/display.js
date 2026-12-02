/* Sliders — big-screen display. Holds the session state; everyone else follows it. */
(() => {
  const { Q, uid, store, topics, connect, link, mascot, qrSVG, $, esc, tween, sleep, reduced, clamp, wakeLock, isImgId, isImgData, imageFetcher } = SL;

  /* ---------- Session ---------- */
  let sess = store.get('display', null);
  if (!sess || Q.has('new')) sess = { room: uid(6), key: uid(10) };
  if (Q.get('r') && Q.get('k')) sess = { room: Q.get('r').toUpperCase(), key: Q.get('k') };
  store.set('display', sess);
  if (Q.has('new') || Q.get('k')) {
    const u = new URL(location.href); ['new', 'r', 'k'].forEach(p => u.searchParams.delete(p));
    history.replaceState(null, '', u);
  }
  const T = topics(sess.room);

  let state = { v: 1, round: uid(5), epoch: uid(5), phase: 'lobby', tpl: null, qr: 'small', paired: false, who: false };
  const people = new Map();
  const images = new Map();
  let bus = null, restored = false, showPair = false, fetcher = null;
  const lastSent = new Map();

  const body = document.body;
  const el = {
    stage: $('#stage'), title: $('#title'), chipQr: $('#chipQr'), chipCode: $('#chipCode'), chipUrl: $('#chipUrl'), chipCount: $('#chipCount'),
    lobbyTitle: $('#lobbyTitle'), crowd: $('#crowd'), crowdCount: $('#crowdCount'), joinQr: $('#joinQr'), joinUrl: $('#joinUrl'), joinCode: $('#joinCode'),
    pairQr: $('#pairQr'), pairLink: $('#pairLink'), status: $('#status'), statusText: $('#statusText'),
  };

  /* ---------- Helpers ---------- */
  const mascotHTML = id => mascot(id, { outline: 5 });
  const present = () => [...people.entries()].filter(([, p]) => p && p.e === state.epoch);
  const votesFor = i => present().filter(([, p]) => p.r === state.round && Array.isArray(p.v) && typeof p.v[i] === 'number');
  const avgFor = i => { const vs = votesFor(i); return vs.length ? vs.reduce((s, [, p]) => s + clamp(p.v[i]), 0) / vs.length : null; };
  const clip = (s, n) => String(s ?? '').slice(0, n);

  function sanitizeTpl(t) {
    if (!t || !Array.isArray(t.sliders)) return null;
    return {
      id: clip(t.id, 40) || uid(6),
      title: clip(t.title, 120),
      titles: !!t.titles,
      sliders: t.sliders.slice(0, 12).map(s => ({
        q: clip(s.q, 160), l: clip(s.l, 48), r: clip(s.r, 48),
        li: isImgId(s.li) ? s.li : null, ri: isImgId(s.ri) ? s.ri : null,
      })),
    };
  }

  /* ---------- Realtime ---------- */
  const setStatus = s => {
    el.status.classList.toggle('ok', s === 'online');
    el.status.querySelector('.dot').classList.toggle('on', s === 'online');
    el.statusText.textContent = s === 'online' ? 'Live' : s === 'offline' ? 'Offline — reconnecting' : 'Connecting';
  };
  const publishState = () => bus && bus.pub(T.state, { ...state, t: Date.now() }, { retain: true, qos: 1 });
  const announce = () => bus && bus.pub(T.online, { on: true, t: Date.now() }, { retain: true, qos: 1 });

  connect({
    will: { topic: T.online, payload: { on: false } },
    onStatus: setStatus,
    onConnect: () => { if (restored) { announce(); publishState(); } },
  }).then(b => {
    bus = b;
    bus.sub(T.state, d => {
      if (restored || !d || d.v !== 1) return;
      state = { ...state, ...d, tpl: sanitizeTpl(d.tpl) };
    });
    bus.sub(T.votes, (d, _t, [pid]) => {
      if (!d) people.delete(pid);
      else people.set(pid, {
        n: clip(d.n, 24), m: clip(d.m, 12), e: d.e, r: d.r, ok: !!d.ok,
        v: Array.isArray(d.v) ? d.v.slice(0, 12).map(x => (typeof x === 'number' ? clamp(x) : null)) : [],
      });
      queueRender();
    });
    bus.sub(T.imgs, (d, _t, [id]) => {
      if (d && isImgData(d.d) && isImgId(id)) { images.set(id, d.d); paintEnds(); }
    });
    /* someone is missing a picture: send it again if we have it */
    bus.sub(T.need, d => {
      if (!d || !Array.isArray(d.ids)) return;
      const now = Date.now();
      for (const id of d.ids.slice(0, 24)) {
        if (!isImgId(id) || !images.has(id) || now - (lastSent.get(id) || 0) < 1500) continue;
        lastSent.set(id, now);
        bus.pub(T.img(id), { d: images.get(id) }, { qos: 1 });
      }
    });
    fetcher = imageFetcher(bus, T, id => images.has(id));
    bus.sub(T.ctl(sess.key), handle);
    buildLinks();
    setTimeout(() => {
      restored = true;
      announce(); publishState(); render();
      if (state.tpl) fetcher.want(state.tpl.sliders.flatMap(s => [s.li, s.ri]).filter(Boolean));
      if (state.phase === 'reveal') runReveal();
    }, 900);
  });

  /* ---------- Commands from the presenter's phone ---------- */
  function handle(c, topic) {
    if (!c || !restored) return;
    if (topic && topic !== T.ctl(sess.key)) return;   // ignore a phone that was paired before the last clear
    const prevPhase = state.phase;
    switch (c.type) {
      case 'hello': state.paired = true; showPair = false; break;
      case 'load': {
        const tpl = sanitizeTpl(c.tpl); if (!tpl) return;
        state.tpl = tpl; state.round = uid(5); state.phase = 'vote'; state.who = false;
        state.qr = 'big';   // every new session opens on the full-screen join code; the presenter opens voting
        break;
      }
      case 'reveal':
        if (!state.tpl) return;
        state.phase = 'reveal'; state.who = false;
        state.avg = state.tpl.sliders.map((_, i) => avgFor(i));
        break;
      case 'who': if (state.phase === 'reveal') state.who = !!c.on; break;
      case 'reopen': if (state.tpl) { state.phase = 'vote'; state.who = false; } break;
      case 'reset': state.round = uid(5); state.phase = state.tpl ? 'vote' : 'lobby'; state.who = false; break;
      case 'qr': if (['big', 'small', 'off'].includes(c.mode)) state.qr = c.mode; break;
      case 'end': state.tpl = null; state.phase = 'lobby'; state.who = false; break;
      case 'clear':
        for (const pid of people.keys()) bus.pub(T.vote(pid), null, { retain: true, qos: 1 });
        people.clear(); state.epoch = uid(5); state.round = uid(5); state.who = false;
        if (state.phase === 'reveal') state.phase = 'vote';
        break;
      default: return;
    }
    if (state.phase !== 'reveal') state.avg = null;
    publishState();
    render();
    if (state.phase === 'reveal' && prevPhase !== 'reveal') runReveal();
    if (state.phase !== 'reveal' && prevPhase === 'reveal') clearReveal();
  }

  /* ---------- Links & QR ---------- */
  function buildLinks() {
    const joinLink = link('vote.html', { r: sess.room }, bus);
    const adminLink = link('admin.html', { r: sess.room, k: sess.key }, bus);
    const u = new URL('vote.html', location.href);
    const pretty = (u.host + u.pathname).replace(/\/vote\.html$/, '').replace(/\/$/, '');
    el.joinQr.innerHTML = qrSVG(joinLink);
    el.chipQr.innerHTML = qrSVG(joinLink);
    el.joinUrl.textContent = pretty;
    el.chipUrl.textContent = pretty;
    el.joinCode.textContent = sess.room;
    el.chipCode.textContent = sess.room;
    el.pairQr.innerHTML = qrSVG(adminLink);
    el.pairLink.href = adminLink;
  }

  /* ---------- Render ---------- */
  let builtKey = '', rq = 0;
  const queueRender = () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; render(); }); };

  function render() {
    const mode = !restored ? 'boot' : (!state.paired || showPair) ? 'pair' : (!state.tpl || state.qr === 'big') ? 'lobby' : 'stage';
    body.dataset.mode = mode;
    body.classList.toggle('qr-off', state.qr === 'off');

    const title = state.tpl ? state.tpl.title : '';
    el.title.textContent = title;
    el.lobbyTitle.textContent = title || 'Scan to join';

    const ppl = present();
    renderCrowd(ppl);
    const ready = ppl.filter(([, p]) => p.ok && p.r === state.round).length;
    el.chipCount.textContent = (ppl.length === 1 ? '1 person' : `${ppl.length} people`) + (state.tpl && state.phase !== 'reveal' && ppl.length ? ` · ${ready} ready` : '');

    const key = state.tpl ? JSON.stringify(state.tpl) : '';
    if (key !== builtKey) { buildStage(); builtKey = key; }
    el.stage.classList.toggle('titles', !!(state.tpl && state.tpl.titles));
    el.stage.classList.toggle('who', !!state.who && state.phase === 'reveal');
    if (state.tpl) renderTokens(ppl);
    if (state.phase === 'reveal' && revealDone) settleReveal();
  }

  function renderCrowd(ppl) {
    const ids = new Set(ppl.map(([pid]) => pid));
    [...el.crowd.children].forEach(c => { if (!ids.has(c.dataset.pid)) c.remove(); });
    for (const [pid, p] of ppl) {
      let c = el.crowd.querySelector(`[data-pid="${pid}"]`);
      const sig = p.m + '|' + p.n;
      if (!c) { c = document.createElement('div'); c.className = 'p'; c.dataset.pid = pid; el.crowd.appendChild(c); }
      if (c.dataset.sig !== sig) { c.dataset.sig = sig; c.innerHTML = `<div class="m">${mascot(p.m)}</div><span>${esc(p.n)}</span>`; }
    }
    el.crowd.classList.toggle('dense', ppl.length > 18);
    el.crowdCount.innerHTML = ppl.length ? `<b>${ppl.length}</b> in the room` : '';
  }

  /* Rows */
  let rows = [];
  function buildStage() {
    el.stage.innerHTML = '';
    rows = []; revealDone = false;
    if (!state.tpl) return;
    state.tpl.sliders.forEach(s => {
      const r = document.createElement('section');
      r.className = 'row';
      r.innerHTML = `<h2 class="q"></h2><div class="end l"></div>
        <div class="track"><div class="fill"></div><div class="head"></div></div>
        <div class="end r"></div>`;
      $('.q', r).textContent = s.q;
      el.stage.appendChild(r);
      rows.push({ el: r, s, track: $('.track', r), fill: $('.fill', r), head: $('.head', r), endL: $('.end.l', r), endR: $('.end.r', r), toks: new Map(), from: 0 });
    });
    paintEnds();
    fit();
    if (fetcher) fetcher.want(state.tpl.sliders.flatMap(s => [s.li, s.ri]).filter(Boolean));
  }
  function paintEnds() {
    rows.forEach(row => {
      for (const [el2, txt, id] of [[row.endL, row.s.l, row.s.li], [row.endR, row.s.r, row.s.ri]]) {
        const src = id && images.get(id);
        if (src) {
          if (el2.dataset.img !== id) {
            el2.dataset.img = id; el2.classList.add('has-img');
            el2.innerHTML = '<img alt=""><span class="cap"></span>';      // the picture, with its word underneath
            el2.firstChild.src = src; el2.firstChild.alt = txt; el2.lastChild.textContent = txt || '';
          }
        } else if (el2.dataset.img || !el2.textContent) { delete el2.dataset.img; el2.classList.remove('has-img'); el2.textContent = txt; }
      }
    });
  }
  function fit() { if (rows.length) el.stage.style.setProperty('--row', (el.stage.clientHeight / rows.length) + 'px'); }
  addEventListener('resize', fit);

  let talking = null;
  function talk(t) {
    if (talking && talking !== t) talking.classList.remove('talk');
    talking = t; t.classList.add('talk');
    if (t._n) t.lastChild.textContent = t._n;
    clearTimeout(t._talk);
    t._talk = setTimeout(() => { t.classList.remove('talk'); t.style.setProperty('--tilt', '0deg'); }, 1400);
  }

  function renderTokens(ppl) {
    const whoOn = !!state.who && state.phase === 'reveal';
    rows.forEach((row, i) => {
      const seen = new Set();
      const placed = [];
      for (const [pid, p] of ppl) {
        const v = p.r === state.round && Array.isArray(p.v) ? p.v[i] : null;
        if (typeof v !== 'number') continue;
        seen.add(pid); placed.push([v, pid]);
        let t = row.toks.get(pid);
        if (!t) {
          t = document.createElement('div');
          t.className = 'tok in';
          t.innerHTML = `<div class="tok-b"></div><span class="tok-n"></span>`;
          t.style.setProperty('--x', v); t._x = v;
          row.track.appendChild(t); row.toks.set(pid, t);
          setTimeout(() => t.classList.remove('in'), 800);
        }
        if (t._m !== p.m) { t._m = p.m; t.firstChild.innerHTML = mascotHTML(p.m); }
        if (t._n !== p.n) { t._n = p.n; t.lastChild.textContent = p.n; }
        if (Math.abs(t._x - v) > .002) {
          t.style.setProperty('--tilt', `${clamp((v - t._x) * 90, -14, 14)}deg`);
          t._x = v; t.style.setProperty('--x', v);
          if (state.phase !== 'reveal') talk(t);
        }
      }
      /* Names when everyone is shown: mascots sitting together share one label, and labels alternate above and below */
      placed.sort((a, b) => a[0] - b[0]);
      const th = row.track.offsetHeight, rail = Math.max(1, row.track.clientWidth - th), gap = (th * .66 * 1.1) / rail;
      const clusters = [];
      for (const [v, pid] of placed) {
        const last = clusters[clusters.length - 1];
        if (last && v - last.end < gap) { last.ids.push(pid); last.end = v; } else clusters.push({ ids: [pid], end: v });
      }
      clusters.forEach((c, k) => c.ids.forEach((pid, j) => {
        const t = row.toks.get(pid);
        t.classList.toggle('below', k % 2 === 1);
        t.classList.toggle('mute', j > 0);
        const label = whoOn && j === 0 ? c.ids.map(id => row.toks.get(id)._n).join(', ') : t._n;
        if (t.lastChild.textContent !== label) t.lastChild.textContent = label;
      }));
      for (const [pid, t] of row.toks) {
        if (seen.has(pid)) continue;
        row.toks.delete(pid);
        t.classList.add('out');
        setTimeout(() => t.remove(), 400);
      }
    });
  }

  /* ---------- Reveal: starts at the end the room leans away from ---------- */
  let revealDone = false, revealRun = 0;
  const ease = t => (t < .5 ? 16 * t ** 5 : 1 - Math.pow(-2 * t + 2, 5) / 2);

  /* The marker leaves the centre line and travels to the average; the pink grows out of the centre behind it */
  function setA(row, a, from = .5) {
    row.el.style.setProperty('--a', a);
    const lo = Math.min(from, a), hi = Math.max(from, a);
    row.fill.style.left = `calc(var(--pad) + ${lo} * (100% - var(--pad) * 2))`;
    row.fill.style.width = `calc(${hi - lo} * (100% - var(--pad) * 2))`;
    row.fill.classList.toggle('neg', a < from);
  }

  async function runReveal() {
    const run = ++revealRun;
    revealDone = false;
    if (talking) talking.classList.remove('talk');
    for (let i = 0; i < rows.length; i++) {
      if (run !== revealRun) return;
      revealRow(rows[i], avgFor(i), run);
      await sleep(reduced() ? 0 : 420);
    }
    await sleep(2000);
    if (run === revealRun) revealDone = true;
  }

  async function revealRow(row, avg, run) {
    const r = row.el;
    if (avg == null) { r.classList.add('revealed'); return; }
    const from = row.from = .5;
    setA(row, from, from);
    r.classList.add('revealed');
    row.head.animate([{ transform: 'translate(-50%,-50%) scale(0)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }],
      { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
    await sleep(reduced() ? 0 : 200);
    await tween(reduced() ? 1 : 1700, e => { if (run === revealRun) setA(row, from + (avg - from) * e, from); }, ease);
    if (run !== revealRun) return;
    r.classList.toggle('lean-l', avg < .45);
    r.classList.toggle('lean-r', avg > .55);
  }

  /* Late votes while revealed: quietly move to the new average */
  function settleReveal() {
    rows.forEach((row, i) => {
      const a = avgFor(i);
      if (a == null) return;
      setA(row, a, row.from);
      row.el.classList.toggle('lean-l', a < .45);
      row.el.classList.toggle('lean-r', a > .55);
    });
  }

  function clearReveal() {
    revealRun++; revealDone = false;
    rows.forEach(row => {
      row.el.classList.remove('revealed', 'lean-l', 'lean-r');
      row.head.getAnimations().forEach(a => a.cancel());
      setA(row, .5, .5);
    });
  }

  /* ---------- C: wipe the session and start over with a new control code ---------- */
  function clearEverything() {
    if (!restored || !bus) return;
    if (!confirm('Clear everything? The sliders, votes and everyone in the room are removed, and the presenter needs to scan a new control code.')) return;
    for (const pid of people.keys()) bus.pub(T.vote(pid), null, { retain: true, qos: 1 });
    people.clear();
    sess.key = uid(10); store.set('display', sess);
    bus.sub(T.ctl(sess.key), handle);
    state = { ...state, tpl: null, phase: 'lobby', who: false, avg: null, paired: false, epoch: uid(5), round: uid(5), qr: 'small' };
    showPair = false;
    clearReveal();
    buildLinks();
    publishState();
    render();
  }

  /* ---------- Local controls ---------- */
  let mouseT;
  addEventListener('mousemove', () => { body.classList.add('mouse'); clearTimeout(mouseT); mouseT = setTimeout(() => body.classList.remove('mouse'), 2200); });
  const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  $('#fs').addEventListener('click', toggleFs);
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    /* go by the physical key, so shortcuts work with any keyboard language (Hebrew, Russian, …) and with Caps Lock */
    const k = { KeyF: 'f', KeyC: 'c', KeyR: 'r', KeyW: 'w', KeyQ: 'q', KeyN: 'n' }[e.code] || (e.key || '').toLowerCase();
    if (e.repeat) return;
    if (k === 'f') toggleFs();
    else if (k === 'c') clearEverything();
    else if (k === 'r' && state.tpl) handle({ type: state.phase === 'reveal' ? 'reopen' : 'reveal' });
    else if (k === 'w' && state.phase === 'reveal') handle({ type: 'who', on: !state.who });
    else if (k === 'q') handle({ type: 'qr', mode: state.qr === 'big' ? 'small' : 'big' });
    else if (k === 'n' && confirm('Start a new room? Everyone will need to scan a new code.')) { location.search = '?new'; }
  });

  wakeLock();
  render();
})();
