/* Sliders — participant phone */
(() => {
  const { Q, uid, store, topics, connect, brokerIndexFromUrl, mascot, MASCOTS, $, $$, clamp, vibrate, wakeLock, isImgId, isImgData, imageFetcher } = SL;
  const images = new Map();

  const body = document.body;
  const go = s => { body.dataset.screen = s; window.scrollTo(0, 0); };
  const toast = (msg, ms = 2400) => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms); };

  let pid = store.get('pid'); if (!pid) { pid = uid(10); store.set('pid', pid); }
  let profile = store.get('profile', { name: '', m: MASCOTS[Math.floor(Math.random() * MASCOTS.length)].id });
  let room = (Q.get('r') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  let T = null, bus = null, state = null, joined = false, votes = [], ready = false, builtKey = '', fetcher = null;

  /* ---------- Connection status ---------- */
  const net = $('#net');
  const setNet = s => {
    net.classList.toggle('show', s !== 'online' && !!bus);
    $('#netText').textContent = s === 'offline' ? 'Offline — reconnecting' : 'Reconnecting';
  };

  /* ---------- Joining a room ---------- */
  async function enterRoom(code) {
    room = code; T = topics(room);
    if (!bus) {
      const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('net')), 12000));
      bus = await Promise.race([connect({ index: brokerIndexFromUrl(), onStatus: setNet, onConnect: () => joined && publish(1) }), timeout]);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('room')), 5000);
      bus.sub(T.imgs, (d, _t, [id]) => {
        if (d && isImgData(d.d) && isImgId(id)) { images.set(id, d.d); paintEnds(); }
      });
      fetcher = imageFetcher(bus, T, id => images.has(id));
      bus.sub(T.state, d => {
        if (!d || d.v !== 1) return;
        clearTimeout(timer);
        const first = !state;
        onState(d);
        if (first) resolve();
      });
    });
  }

  async function start(code) {
    try {
      await enterRoom(code);
      const u = new URL(location.href); u.searchParams.set('r', room); history.replaceState(null, '', u);
      if (profile.name && store.get('joined.' + room) === state.epoch) { joined = true; publish(1); route(); }
      else openProfile(false);
    } catch (e) {
      go('code');
      $('#codeIn').value = code;
      $('#codeErr').textContent = e.message === 'net'
        ? "Can't reach the live server. Check your connection and try again."
        : 'No room with that code. Check the screen and try again.';
    }
  }

  $('#codeForm').addEventListener('submit', e => {
    e.preventDefault();
    const code = $('#codeIn').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) { $('#codeErr').textContent = 'Codes are 6 characters.'; return; }
    $('#codeErr').textContent = '';
    if (T && code !== room) { location.href = `vote.html?r=${code}${Q.get('b') ? '&b=' + Q.get('b') : ''}`; return; }
    start(code);
  });

  /* ---------- Profile ---------- */
  const grid = $('#gridM'), hero = $('#heroM'), nameIn = $('#nameIn'), joinBtn = $('#joinBtn');
  grid.innerHTML = MASCOTS.map(m => `<button type="button" class="opt" role="radio" aria-checked="false" aria-label="${m.id}" data-m="${m.id}">${mascot(m.id)}</button>`).join('');
  function pick(id, juicy) {
    profile.m = id;
    $$('.opt', grid).forEach(o => o.setAttribute('aria-checked', o.dataset.m === id));
    hero.innerHTML = mascot(id);
    if (juicy) {
      vibrate(8);
      hero.animate([
        { transform: 'scale(.6, 1.25) translateY(10px)' },
        { transform: 'scale(1.18, .86)' },
        { transform: 'scale(.95, 1.05)' },
        { transform: 'none' },
      ], { duration: 520, easing: 'cubic-bezier(.2,.9,.3,1)' });
    }
  }
  grid.addEventListener('click', e => { const o = e.target.closest('.opt'); if (o) pick(o.dataset.m, true); });
  nameIn.addEventListener('input', () => { joinBtn.disabled = !nameIn.value.trim(); });

  function openProfile(editing) {
    nameIn.value = profile.name || '';
    joinBtn.disabled = !nameIn.value.trim();
    joinBtn.textContent = editing ? 'Save' : 'Join';
    pick(profile.m, false);
    go('profile');
    if (!editing) setTimeout(() => nameIn.focus(), 350);
  }
  $('#profileForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = nameIn.value.trim().slice(0, 24);
    if (!name) return;
    profile.name = name; store.set('profile', profile);
    store.set('joined.' + room, state.epoch);
    $('#kickNote').hidden = true;
    joined = true; nameIn.blur();
    vibrate([6, 40, 10]);
    publish(1); route();
  });
  $('#waitM').addEventListener('click', () => openProfile(true));
  $('#me').addEventListener('click', () => openProfile(true));

  /* ---------- State from the display ---------- */
  function onState(d) {
    const prev = state;
    state = d;
    const roundChanged = !prev || prev.round !== d.round;
    if (roundChanged) {
      const saved = store.get('votes', null);
      const n = d.tpl ? d.tpl.sliders.length : 0;
      const same = saved && saved.room === room && saved.round === d.round;
      votes = same ? saved.v.slice(0, n) : [];
      ready = !!(same && saved.ok);
      while (votes.length < n) votes.push(null);
    }
    if (joined && prev && prev.epoch !== d.epoch) {
      joined = false; ready = false;
      store.del('joined.' + room);
      builtKey = '';
      openProfile(false);
      $('#kickNote').hidden = false;
      vibrate([20, 60, 20]);
      return;
    }
    if (joined && roundChanged) publish(1);
    if (joined) route();
  }

  function route() {
    if (!state || !joined) return;
    renderMe();
    if (!state.tpl) { builtKey = ''; go('wait'); return; }
    if (state.qr === 'big') { go('wait'); return; }      // join code is full screen: people are still arriving, voting isn't open yet
    const key = JSON.stringify(state.tpl) + state.round + profile.m;
    if (key !== builtKey) { buildSliders(); builtKey = key; }
    if (body.dataset.screen !== 'vote') go('vote');
    applyPhase();
  }

  function renderMe() {
    $('#waitM').innerHTML = mascot(profile.m);
    $('#waitName').textContent = profile.name;
    $('#meM').innerHTML = mascot(profile.m);
    $('#meName').textContent = profile.name;
  }

  /* ---------- Publishing ---------- */
  let lastPub = 0, pubTimer = 0;
  function publish(qos = 0) {
    if (!bus || !state || !joined) return;
    clearTimeout(pubTimer); lastPub = performance.now();
    bus.pub(T.vote(pid), { n: profile.name, m: profile.m, e: state.epoch, r: state.round, v: votes, ok: ready, t: Date.now() }, { retain: true, qos });
    store.set('votes', { room, round: state.round, v: votes, ok: ready });
  }
  function publishSoon() {
    const wait = 90 - (performance.now() - lastPub);
    if (wait <= 0) publish(0);
    else { clearTimeout(pubTimer); pubTimer = setTimeout(() => publish(0), wait); }
  }

  /* ---------- Sliders ---------- */
  const list = $('#vList');
  let sliders = [];
  function buildSliders() {
    list.innerHTML = '';
    $('#vTitle').textContent = state.tpl.title;
    sliders = state.tpl.sliders.map((s, i) => makeSlider(s, i));
    if (fetcher) fetcher.want(state.tpl.sliders.flatMap(s => [s.li, s.ri]).filter(Boolean));
    updateFoot();
  }

  function makeSlider(s, i) {
    const card = document.createElement('article');
    card.className = 'sl';
    card.style.setProperty('--i', i);
    card.innerHTML = `<h2 class="sl-q"></h2>
      <div class="sl-track" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="100">
        <div class="sl-zone"></div><div class="sl-fill"></div><div class="sl-avg"></div>
        <div class="sl-thumb"><div class="sl-m">${mascot(profile.m, { outline: 5 })}</div></div>
      </div>
      <div class="sl-ends"><span class="l"></span><span class="r"></span></div>`;
    $('.sl-q', card).textContent = s.q;
    $('.sl-q', card).hidden = !(state.tpl.titles && s.q);
    const ends = $$('.sl-ends span', card);
    ends[0]._txt = s.l; ends[0]._img = s.li; ends[1]._txt = s.r; ends[1]._img = s.ri;
    paintEnds(card);
    const track = $('.sl-track', card), m = $('.sl-m', card), endL = $('.sl-ends .l', card), endR = $('.sl-ends .r', card);
    track.setAttribute('aria-label', s.q || `${s.l} to ${s.r}`);
    list.appendChild(card);

    let dragging = false, grab = 0, lastX = 0, lastT = 0, vel = 0, tilt = 0, raf = 0, tick = -1, wasEmpty = false;
    const locked = () => ready || (state && state.phase === 'reveal');

    function paint(v) {
      if (v == null) { card.classList.remove('set'); card.style.setProperty('--v', .5); endL.style.setProperty('--o', .55); endR.style.setProperty('--o', .55); track.setAttribute('aria-valuenow', 50); return; }
      card.classList.add('set');
      card.style.setProperty('--v', v);
      card.style.setProperty('--fl', Math.min(.5, v));
      card.style.setProperty('--len', Math.abs(v - .5));
      card.classList.toggle('left', v < .5);
      endL.style.setProperty('--o', .35 + .65 * (1 - v));
      endR.style.setProperty('--o', .35 + .65 * v);
      track.setAttribute('aria-valuenow', Math.round(v * 100));
      track.setAttribute('aria-valuetext', `${Math.round(v * 100)}, between ${s.l || 'left'} and ${s.r || 'right'}`);
    }
    /* No fence-sitting: 40–60% is off limits. Dragging snaps to the nearer side; keys jump across in the direction pressed. */
    function setV(v, dir = 0) {
      v = clamp(v);
      if (v > .4 && v < .6) v = dir > 0 ? .6 : dir < 0 ? .4 : v < .5 ? .4 : .6;
      const prev = votes[i];
      if (prev != null && (prev - .5) * (v - .5) < 0) vibrate(14);
      const t = Math.round(v * 10);
      if (t !== tick) { if (tick !== -1) vibrate(t === 0 || t === 10 ? 12 : 3); tick = t; }
      votes[i] = Math.round(v * 1000) / 1000;
      paint(votes[i]);
      publishSoon();
      updateFoot();
    }
    const metrics = () => { const r = track.getBoundingClientRect(); const pad = parseFloat(getComputedStyle(track).getPropertyValue('--pad')) || 19; return { r, pad }; };
    const xToV = x => { const { r, pad } = metrics(); return (x - grab - r.left - pad) / (r.width - pad * 2); };

    function loop() {
      vel *= .86;
      const target = clamp(vel * 9, -28, 28);
      tilt += (target - tilt) * .22;
      const sq = Math.min(Math.abs(tilt) / 28, 1);
      const lift = dragging ? 1.14 : 1;
      m.style.transform = `rotate(${tilt.toFixed(2)}deg) scale(${(lift * (1 + sq * .14)).toFixed(3)}, ${(lift * (1 - sq * .1)).toFixed(3)})`;
      if (dragging || Math.abs(tilt) > .05 || Math.abs(vel) > .01) raf = requestAnimationFrame(loop);
      else { raf = 0; m.style.transform = ''; }
    }
    const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };

    track.addEventListener('pointerdown', e => {
      if (locked()) return;
      e.preventDefault();
      wasEmpty = votes[i] == null;
      track.setPointerCapture(e.pointerId);
      const { r, pad } = metrics();
      const cur = votes[i] ?? .5;
      const thumbX = r.left + pad + cur * (r.width - pad * 2);
      grab = votes[i] != null && Math.abs(e.clientX - thumbX) < pad ? e.clientX - thumbX : 0;
      dragging = true; card.classList.add('drag');
      lastX = e.clientX; lastT = performance.now();
      vibrate(6);
      setV(xToV(e.clientX));
      kick();
    });
    track.addEventListener('pointermove', e => {
      if (!dragging) return;
      const now = performance.now(), dt = Math.max(8, now - lastT);
      vel = vel * .5 + ((e.clientX - lastX) / dt) * .5 * 4;
      lastX = e.clientX; lastT = now;
      setV(xToV(e.clientX));
    });
    const end = () => {
      if (!dragging) return;
      dragging = false; grab = 0; card.classList.remove('drag');
      publish(1); kick();
      if (wasEmpty) { wasEmpty = false; guideToNext(i); }
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    track.addEventListener('keydown', e => {
      if (locked()) return;
      const step = e.shiftKey ? .1 : .02, cur = votes[i] ?? .5;
      const map = { ArrowLeft: cur - step, ArrowDown: cur - step, ArrowRight: cur + step, ArrowUp: cur + step, Home: 0, End: 1 };
      if (e.key in map) { e.preventDefault(); setV(map[e.key], Math.sign(map[e.key] - cur)); vel = (map[e.key] - cur) * 30; kick(); clearTimeout(track._k); track._k = setTimeout(() => publish(1), 250); }
    });

    paint(votes[i]);
    return { card, paint, avg: $('.sl-avg', card) };
  }

  function paintEnds(scope = document) {
    $$('.sl-ends span', scope).forEach(e => {
      const src = e._img && images.get(e._img);
      if (src) {
        if (e.dataset.img !== e._img) {
          e.dataset.img = e._img; e.classList.add('has-img');
          e.innerHTML = '<img alt=""><b></b>';                     // the picture, with its word underneath
          e.firstChild.src = src; e.firstChild.alt = e._txt || ''; e.lastChild.textContent = e._txt || '';
        }
      }
      else if (!e.dataset.img) e.textContent = e._txt || '';
    });
  }

  /* The bottom bar always says what to do next:
     unanswered sliders → "Next slider" takes you there; all answered → a big pink Done; after Done → change your mind. */
  const ICON_DOWN = '<path d="M6 9l6 6 6-6"/>', ICON_CHECK = '<path d="M5 12.5l4.5 4.5L19 7.5"/>';
  let wasComplete = false;
  function firstEmpty(after = -1) {
    for (let k = after + 1; k < votes.length; k++) if (votes[k] == null) return k;
    for (let k = 0; k <= after && k < votes.length; k++) if (votes[k] == null) return k;
    return -1;
  }
  function showSlider(k) {
    const s = sliders[k]; if (!s) return;
    s.card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    s.card.classList.remove('flash'); void s.card.offsetWidth; s.card.classList.add('flash');
  }
  function guideToNext(i) {
    const k = firstEmpty(i);
    if (k < 0) { setTimeout(() => $('#doneBtn').scrollIntoView({ behavior: 'smooth', block: 'end' }), 250); return; }
    const r = sliders[k].card.getBoundingClientRect();
    if (r.top > innerHeight * .55 || r.bottom < 0) setTimeout(() => showSlider(k), 350);
  }
  function updateFoot() {
    if (!state || !state.tpl) return;
    const hint = $('#vHint'), btn = $('#doneBtn'), txt = $('#doneText'), icon = $('#doneIcon');
    const revealed = state.phase === 'reveal';
    const n = votes.length, done = votes.filter(v => v != null).length, complete = n > 0 && done === n;
    document.body.classList.toggle('is-ready', ready && !revealed);
    $('#vDots').innerHTML = votes.map((v, k) => `<button type="button" class="${v != null ? 'on' : ''}" data-k="${k}" aria-label="Slider ${k + 1}${v != null ? ', answered' : ''}"></button>`).join('');
    $('#vDots').hidden = revealed || n < 2;
    btn.hidden = revealed;
    btn.classList.remove('primary', 'pulse');
    if (revealed) { hint.textContent = 'Results are on the big screen'; return; }
    if (ready) {
      hint.textContent = "You're done. Waiting for the reveal.";
      txt.textContent = 'Change my answers'; icon.hidden = true;
      return;
    }
    if (complete) {
      hint.textContent = "All answered. Tap Done when you're happy.";
      txt.textContent = 'Done'; icon.innerHTML = ICON_CHECK; icon.hidden = false;
      btn.classList.add('primary', 'pulse');
      if (!wasComplete) vibrate(12);
    } else {
      hint.textContent = `${done} of ${n} answered`;
      const k = firstEmpty();
      txt.textContent = done === 0 ? 'Next slider' : `Go to slider ${k + 1}`; icon.innerHTML = ICON_DOWN; icon.hidden = false;
    }
    wasComplete = complete;
  }
  $('#doneBtn').addEventListener('click', () => {
    const complete = votes.length && votes.every(v => v != null);
    if (!ready && !complete) { const k = firstEmpty(); if (k >= 0) { vibrate(4); showSlider(k); } return; }
    ready = !ready;
    vibrate(ready ? [8, 40, 14] : 6);
    publish(1); updateFoot();
  });
  $('#vDots').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) showSlider(+b.dataset.k); });

  let lastPhase = null;
  function applyPhase() {
    const rev = state.phase === 'reveal';
    sliders.forEach((s, i) => {
      s.card.classList.toggle('revealed', rev);
      const a = rev && state.avg ? state.avg[i] : null;
      s.card.style.setProperty('--a', a == null ? .5 : a);
    });
    if (rev && lastPhase && lastPhase !== 'reveal') vibrate([10, 60, 10, 60, 20]);
    lastPhase = state.phase;
    updateFoot();
  }

  /* ---------- Boot ---------- */
  wakeLock();
  if (room) start(room); else go('code');
})();
