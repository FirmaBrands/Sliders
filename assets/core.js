/* Sliders — shared core: realtime bus, mascots, QR, utilities */
(() => {
  const CFG = window.SLIDERS_CONFIG || {};
  const NS = CFG.namespace || 'sliders-ff0054/v1';
  const BROKERS = CFG.brokers || ['wss://broker.emqx.io:8084/mqtt'];
  const Q = new URLSearchParams(location.search);

  const ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const uid = (n = 8) => [...crypto.getRandomValues(new Uint8Array(n))].map(x => ALPH[x % ALPH.length]).join('');
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const vibrate = p => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const store = {
    get(k, d) { try { const v = localStorage.getItem('sliders.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('sliders.' + k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem('sliders.' + k); } catch {} },
  };

  let wakeLockSentinel = null;
  async function wakeLock() {
    try {
      if (!('wakeLock' in navigator)) return;
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      document.addEventListener('visibilitychange', async () => {
        if (document.visibilityState === 'visible') { try { wakeLockSentinel = await navigator.wakeLock.request('screen'); } catch {} }
      }, { once: true });
    } catch {}
  }

  /* ---------- Realtime bus (MQTT over WebSocket) ---------- */
  const topics = room => {
    const base = `${NS}/${room}`;
    return {
      base,
      state: `${base}/state`,
      online: `${base}/online`,
      vote: pid => `${base}/v/${pid}`,
      votes: `${base}/v/+`,
      ctl: key => `${base}/c/${key}`,
      img: id => `${base}/i/${id}`,
      imgs: `${base}/i/+`,
      need: `${base}/need`,
    };
  };

  function match(pattern, topic) {
    const p = pattern.split('/'), t = topic.split('/'), out = [];
    for (let i = 0; i < p.length; i++) {
      if (p[i] === '#') { out.push(t.slice(i).join('/')); return out; }
      if (i >= t.length) return null;
      if (p[i] === '+') out.push(t[i]);
      else if (p[i] !== t[i]) return null;
    }
    return p.length === t.length ? out : null;
  }

  function brokerList() {
    const o = Q.get('broker');
    return o ? [o] : BROKERS;
  }

  /**
   * connect({ index, will, onStatus, onConnect })
   * index: fixed broker index (participants/admin). Omit to auto-pick the first broker that answers.
   */
  function connect({ index, will, onStatus = () => {}, onConnect = () => {} } = {}) {
    const list = brokerList();
    const fixed = index != null && list[index] ? [index] : null;
    const order = fixed || list.map((_, i) => i);
    const handlers = [];
    const subs = new Set();
    const bus = {
      index: null, url: null, client: null, connected: false,
      sub(pattern, fn) { handlers.push({ pattern, fn }); if (!subs.has(pattern)) { subs.add(pattern); bus.client && bus.client.subscribe(pattern, { qos: 1 }); } },
      pub(topic, obj, { retain = false, qos = 0 } = {}) {
        if (!bus.client) return;
        bus.client.publish(topic, obj == null ? '' : JSON.stringify(obj), { retain, qos });
      },
    };

    const attempt = k => new Promise((resolve, reject) => {
      const url = list[order[k]];
      onStatus('connecting');
      const c = mqtt.connect(url, {
        clientId: 'sl_' + uid(12), clean: true, keepalive: 20, connectTimeout: 8000,
        reconnectPeriod: 1500, protocolVersion: 4,
        will: will ? { topic: will.topic, payload: JSON.stringify(will.payload), retain: true, qos: 1 } : undefined,
      });
      let settled = false;
      const timer = order.length > 1 ? setTimeout(() => { if (!settled) { settled = true; c.end(true); reject(); } }, 9000) : null;
      c.on('connect', () => {
        bus.connected = true; onStatus('online');
        if (!settled) { settled = true; clearTimeout(timer); resolve({ c, i: order[k] }); }
        else onConnect(bus);
      });
      c.on('reconnect', () => { bus.connected = false; onStatus('connecting'); });
      c.on('offline', () => { bus.connected = false; onStatus('offline'); });
      c.on('error', () => {});
    });

    const run = async () => {
      for (let k = 0; ; k = (k + 1) % order.length) {
        try { return await attempt(k); } catch {}
      }
    };

    return run().then(({ c, i }) => {
      bus.client = c; bus.index = i; bus.url = list[i];
      c.on('message', (topic, buf) => {
        let data = null;
        if (buf && buf.length) { try { data = JSON.parse(new TextDecoder().decode(buf)); } catch { return; } }
        for (const h of handlers) { const m = match(h.pattern, topic); if (m) h.fn(data, topic, m); }
      });
      subs.forEach(p => c.subscribe(p, { qos: 1 }));
      onConnect(bus);
      return bus;
    });
  }

  /* Links carry the broker so every device lands on the same relay */
  function link(page, params, bus) {
    const u = new URL(page, location.href);
    u.search = '';
    u.hash = '';
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    if (Q.get('broker')) u.searchParams.set('broker', Q.get('broker'));
    else if (bus && bus.index) u.searchParams.set('b', bus.index);
    return u.toString();
  }
  const brokerIndexFromUrl = () => (Q.get('b') != null ? +Q.get('b') : 0);

  /* ---------- Mascots ---------- */
  function roundedPoly(pts, r) {
    const n = pts.length; let d = '';
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
      const v1 = [p0[0] - p1[0], p0[1] - p1[1]], v2 = [p2[0] - p1[0], p2[1] - p1[1]];
      const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
      const rr = Math.min(r, l1 / 2, l2 / 2);
      const a = [p1[0] + v1[0] / l1 * rr, p1[1] + v1[1] / l1 * rr];
      const b = [p1[0] + v2[0] / l2 * rr, p1[1] + v2[1] / l2 * rr];
      d += (i ? 'L' : 'M') + a.map(x => x.toFixed(2)).join(' ') + 'Q' + p1.map(x => x.toFixed(2)).join(' ') + ' ' + b.map(x => x.toFixed(2)).join(' ');
    }
    return d + 'Z';
  }
  const ring = (n, R, r, rot = -Math.PI / 2) => {
    const pts = [];
    for (let i = 0; i < n * 2; i++) { const a = rot + i * Math.PI / n, rad = i % 2 ? r : R; pts.push([50 + Math.cos(a) * rad, 50 + Math.sin(a) * rad]); }
    return pts;
  };
  const poly = (n, R, rot = -Math.PI / 2) => Array.from({ length: n }, (_, i) => { const a = rot + i * 2 * Math.PI / n; return [50 + Math.cos(a) * R, 50 + Math.sin(a) * R]; });
  const circ = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const path = d => `<path d="${d}"/>`;

  const SHAPES = {
    dot: { body: circ(50, 50, 44), face: [50, 50, 1] },
    cube: { body: '<rect x="7" y="7" width="86" height="86" rx="24"/>', face: [50, 52, 1] },
    peak: { body: path(roundedPoly([[50, 4], [96, 90], [4, 90]], 16)), face: [50, 64, .82] },
    star: { body: path(roundedPoly(ring(5, 50, 27), 7)), face: [50, 55, .74] },
    bloom: { body: Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return circ(50 + Math.cos(a) * 30, 50 + Math.sin(a) * 30, 17); }).join('') + circ(50, 50, 33), face: [50, 51, .95] },
    boo: { body: path('M13 50A37 37 0 0 1 87 50V86Q81 96 74.67 86Q68.33 76 62.33 86Q56 96 50 86Q44 76 37.67 86Q31.33 96 25.33 86Q19 76 13 86Z'), face: [50, 48, 1] },
    drip: { body: path('M50 3C56 14 89 44 89 63A39 39 0 0 1 11 63C11 44 44 14 50 3Z'), face: [50, 64, .95] },
    hex: { body: path(roundedPoly(poly(6, 48), 12)), face: [50, 51, 1] },
    love: { body: path('M50 91C21 72 4 54 4 33C4 17 16 7 30 7C40 7 46 13 50 21C54 13 60 7 70 7C84 7 96 17 96 33C96 54 79 72 50 91Z'), face: [50, 42, .92] },
    pill: { body: '<rect x="3" y="21" width="94" height="58" rx="29"/>', face: [50, 50, .95] },
    zap: { body: path(roundedPoly(ring(10, 49, 37, 0), 3.5)), face: [50, 51, .92] },
    puff: { body: circ(29, 58, 21) + circ(51, 41, 27) + circ(73, 56, 22) + '<rect x="9" y="52" width="84" height="32" rx="16"/>', face: [52, 60, .88] },
  };

  const FACES = {
    smile: s => `${eyes(s)}<path d="M-11 ${8} Q0 ${19} 11 ${8}" fill="none" stroke-width="4.6" stroke-linecap="round"/>`,
    grin: s => `${eyes(s)}<path d="M-12 6H12Q12 21 0 21Q-12 21 -12 6Z" stroke="none"/>`,
    oh: s => `${eyes(s)}<ellipse cx="0" cy="13" rx="5.5" ry="6.5" stroke="none"/>`,
    calm: s => `<path d="M-19 -3Q-13 -9 -7 -3M7 -3Q13 -9 19 -3" fill="none" stroke-width="4.4" stroke-linecap="round"/><path d="M-9 10Q0 17 9 10" fill="none" stroke-width="4.4" stroke-linecap="round"/>`,
    wink: s => `<circle cx="-13" cy="-3" r="5.4" stroke="none"/><path d="M7 -3H19" stroke-width="4.6" stroke-linecap="round"/><path d="M-10 9Q0 19 10 9" fill="none" stroke-width="4.6" stroke-linecap="round"/>`,
    flat: s => `${eyes(s)}<path d="M-8 12H8" stroke-width="4.6" stroke-linecap="round"/>`,
    cool: s => `<rect x="-22" y="-8" width="18" height="9" rx="4.5" stroke="none"/><rect x="4" y="-8" width="18" height="9" rx="4.5" stroke="none"/><path d="M-4 -4H4" stroke-width="3"/><path d="M-9 11Q0 18 9 11" fill="none" stroke-width="4.4" stroke-linecap="round"/>`,
  };
  function eyes() { return `<circle cx="-13" cy="-3" r="5.4" stroke="none"/><circle cx="13" cy="-3" r="5.4" stroke="none"/>`; }

  const PINK = '#FF0054';
  const INK = '#000000';
  const MASCOTS = [
    ['dot', PINK, 'grin'], ['cube', INK, 'smile'], ['peak', PINK, 'oh'], ['star', INK, 'wink'],
    ['bloom', PINK, 'calm'], ['boo', INK, 'oh'], ['drip', PINK, 'smile'], ['hex', INK, 'cool'],
    ['love', PINK, 'calm'], ['pill', INK, 'grin'], ['zap', PINK, 'flat'], ['puff', INK, 'smile'],
  ].map(([shape, color, face]) => ({ id: shape, shape, color, face }));
  const mascotById = id => MASCOTS.find(m => m.id === id) || MASCOTS[0];

  /** mascot(id, { outline: edge width in viewBox units, edge: edge colour }) — pink bodies get dark faces, black bodies white faces */
  function mascot(id, { outline = 0, edge = '#ECECEE', cls = '' } = {}) {
    const m = mascotById(id), s = SHAPES[m.shape];
    const [fx, fy, fs] = s.face;
    const face = m.color === INK ? '#FFFFFF' : '#000000';
    const out = outline ? `<g fill="${edge}" stroke="${edge}" stroke-width="${outline * 2}" stroke-linejoin="round">${s.body}</g>` : '';
    return `<svg class="mascot ${cls}" viewBox="-8 -8 116 116" aria-hidden="true">${out}<g class="m-body" fill="${m.color}">${s.body}</g>` +
      `<g class="m-face" transform="translate(${fx} ${fy}) scale(${fs})" fill="${face}" stroke="${face}">${FACES[m.face]()}</g></svg>`;
  }

  /* ---------- Images for slider ends ---------- */
  function readImage(file, max = 320) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(img.src);
        /* keep every picture small (under ~40 KB) so public relays pass it along reliably */
        let size = max, q = .8, d = '';
        for (let i = 0; i < 6; i++) {
          const k = Math.min(1, size / Math.max(img.width, img.height));
          const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          d = c.toDataURL('image/webp', q);
          if (!d.startsWith('data:image/webp')) d = c.toDataURL('image/jpeg', q);
          if (d.length < 40000) break;
          size *= .8; q = Math.max(.6, q - .06);
        }
        res(d);
      };
      img.onerror = rej;
      img.src = URL.createObjectURL(file);
    });
  }
  const imgId = d => hash(d).toString(36) + (d.length % 1296).toString(36);
  const isImgId = v => typeof v === 'string' && /^[a-z0-9]{1,16}$/.test(v);
  const isImgData = v => typeof v === 'string' && v.length < 400000 && /^data:image\/(webp|jpeg|png);base64,/.test(v);

  /* Ask for pictures this device is missing, again every few seconds until they've all arrived.
     Relays don't always keep big messages for people who join late, so whoever has a picture sends it again. */
  function imageFetcher(bus, T, have) {
    let timer = 0, tries = 0, want = [];
    const ask = () => {
      clearTimeout(timer);
      const missing = want.filter(id => !have(id));
      if (!missing.length || tries > 40) return;
      tries++;
      bus.pub(T.need, { ids: missing.slice(0, 24) }, { qos: 1 });
      timer = setTimeout(ask, Math.min(2500 + tries * 500, 8000));
    };
    return { want(ids) { want = [...new Set(ids.filter(isImgId))]; tries = 0; clearTimeout(timer); timer = setTimeout(ask, 1200); } };
  }

  /* ---------- QR ---------- */
  function qrSVG(text, { accent = PINK } = {}) {
    const qr = qrcode(0, 'M');
    qr.addData(text); qr.make();
    const n = qr.getModuleCount(), m = 1;
    const inFinder = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
    let dots = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c) || inFinder(r, c)) continue;
      dots += `<rect x="${c + .04}" y="${r + .04}" width=".92" height=".92" rx=".22"/>`;
    }
    const finder = (x, y) => `<rect x="${x + .5}" y="${y + .5}" width="6" height="6" rx=".15" fill="none" stroke="#000" stroke-width="1"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx=".35" fill="${accent}"/>`;
    return `<svg class="qr" viewBox="${-m} ${-m} ${n + 2 * m} ${n + 2 * m}" shape-rendering="geometricPrecision" role="img" aria-label="QR code">` +
      `<g fill="#000">${dots}</g>${finder(0, 0)}${finder(n - 7, 0)}${finder(0, n - 7)}</svg>`;
  }

  /* ---------- Small animation helpers ---------- */
  function tween(ms, fn, ease = t => 1 - Math.pow(1 - t, 4)) {
    return new Promise(res => {
      const t0 = performance.now();
      const step = now => { const t = clamp((now - t0) / ms); fn(ease(t), t); t < 1 ? requestAnimationFrame(step) : res(); };
      requestAnimationFrame(step);
    });
  }
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function burst(parent, x, y, { count = 14, color = PINK, spread = 90, size = 7 } = {}) {
    if (reduced()) return;
    for (let i = 0; i < count; i++) {
      const p = document.createElement('i');
      p.className = 'spark';
      const a = Math.random() * Math.PI * 2, d = spread * (.45 + Math.random() * .55), s = size * (.5 + Math.random());
      p.style.cssText = `left:${x}px;top:${y}px;width:${s}px;height:${s}px;background:${i % 4 === 0 ? '#fff' : color}`;
      parent.appendChild(p);
      p.animate([
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(0)`, opacity: 0 },
      ], { duration: 700 + Math.random() * 500, easing: 'cubic-bezier(.15,.8,.3,1)' }).onfinish = () => p.remove();
    }
  }

  window.SL = {
    CFG, NS, Q, uid, clamp, hash, esc, vibrate, $, $$, store, wakeLock, topics, connect, link, brokerIndexFromUrl,
    MASCOTS, mascot, mascotById, qrSVG, tween, reduced, sleep, burst, PINK, readImage, imgId, isImgId, isImgData, imageFetcher,
  };
})();
