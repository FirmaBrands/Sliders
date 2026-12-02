/* Sliders — draws a session's results as a PNG, in the same style as the big screen.
   resultsImage({ title, titles, date, sliders:[{q,l,r,lImg,rImg}], people:[{n,m,v:[0..1|null]}], avg:[0..1|null] }) → Promise<canvas> */
(() => {
  const { mascot } = SL;
  const BG = '#ECECEE', INK = '#000', INK2 = 'rgba(0,0,0,.5)', INK3 = 'rgba(0,0,0,.3)', PINK = '#FF0054';
  const W = 1600, PADX = 80, LABEL = 230, GAP = 36;
  const TRACK_X = PADX + LABEL + GAP, TRACK_W = W - 2 * (PADX + LABEL + GAP), TH = 76, TPAD = TH / 2;

  const loadImg = src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  const svgSrc = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '));

  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

  /* soft groove: fill, then an inner shadow from the top-left and a highlight from the bottom-right */
  function groove(ctx, x, y, w, h) {
    ctx.save();
    rr(ctx, x, y, w, h, h / 2); ctx.fillStyle = BG; ctx.fill(); ctx.clip();
    const ring = (dx, dy, color) => {
      ctx.save();
      ctx.shadowColor = color; ctx.shadowBlur = h * .3; ctx.shadowOffsetX = dx; ctx.shadowOffsetY = dy;
      ctx.lineWidth = 40; ctx.strokeStyle = BG;
      rr(ctx, x - 20, y - 20, w + 40, h + 40, h / 2 + 20); ctx.stroke();
      ctx.restore();
    };
    ring(h * .1, h * .1, 'rgba(163,163,172,.6)');
    ring(-h * .1, -h * .1, 'rgba(255,255,255,.95)');
    ctx.restore();
  }
  function raised(ctx, draw, k = 1) {
    ctx.save(); ctx.shadowColor = 'rgba(163,163,172,.55)'; ctx.shadowBlur = 22 * k; ctx.shadowOffsetX = 8 * k; ctx.shadowOffsetY = 8 * k; draw(); ctx.restore();
    ctx.save(); ctx.shadowColor = 'rgba(255,255,255,.95)'; ctx.shadowBlur = 22 * k; ctx.shadowOffsetX = -8 * k; ctx.shadowOffsetY = -8 * k; draw(); ctx.restore();
  }
  function fitText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let t = text; while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  }

  async function resultsImage(d) {
    await Promise.all([document.fonts.load('700 60px "Polin Firma"'), document.fonts.load('600 30px Polin'), document.fonts.load('500 24px Polin')]).catch(() => {});
    const rowH = d.titles ? 230 : 180, HEAD = 230, FOOT = 90;
    const H = HEAD + rowH * d.sliders.length + FOOT;
    const S = 2;   // double resolution, so it stays sharp on phones and in slides
    const c = Object.assign(document.createElement('canvas'), { width: W * S, height: H * S });
    const ctx = c.getContext('2d');
    ctx.scale(S, S);
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);

    /* header */
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = INK;
    ctx.font = '700 64px "Polin Firma", Polin, sans-serif';
    ctx.fillText(fitText(ctx, d.title || 'Results', W - 2 * PADX), W / 2, 120);
    ctx.font = '500 26px Polin, sans-serif'; ctx.fillStyle = INK2;
    const n = d.people.length;
    ctx.fillText(`${d.date} · ${n} ${n === 1 ? 'person' : 'people'}`, W / 2, 168);

    /* pictures we'll need */
    const mascotIds = [...new Set(d.people.map(p => p.m))];
    const mascots = Object.fromEntries(await Promise.all(mascotIds.map(async id => [id, await loadImg(svgSrc(mascot(id, { outline: 6 })))])));
    const ends = await Promise.all(d.sliders.map(async s => [s.lImg ? await loadImg(s.lImg) : null, s.rImg ? await loadImg(s.rImg) : null]));

    d.sliders.forEach((s, i) => {
      const top = HEAD + i * rowH;
      const ty = top + (d.titles ? 92 : 40);              // track top
      const cy = ty + TH / 2;
      const a = d.avg[i];
      const lean = a == null ? 0 : a < .45 ? -1 : a > .55 ? 1 : 0;
      const xAt = v => TRACK_X + TPAD + v * (TRACK_W - 2 * TPAD);

      if (d.titles && s.q) {
        ctx.font = '600 34px Polin, sans-serif'; ctx.fillStyle = INK; ctx.textAlign = 'center';
        ctx.fillText(fitText(ctx, s.q, TRACK_W), W / 2, top + 60);
      }

      /* ends: picture or word */
      [[0, s.l, ends[i][0]], [1, s.r, ends[i][1]]].forEach(([side, word, img]) => {
        const won = (side === 0 && lean === -1) || (side === 1 && lean === 1);
        const lost = (side === 0 && lean === 1) || (side === 1 && lean === -1);
        if (img) {
          const sz = word ? 100 : 116, x = side === 0 ? TRACK_X - GAP - sz : TRACK_X + TRACK_W + GAP, y = cy - sz / 2 - (word ? 18 : 0);
          raised(ctx, () => { rr(ctx, x, y, sz, sz, sz * .22); ctx.fillStyle = BG; ctx.fill(); }, .8);
          ctx.save(); rr(ctx, x, y, sz, sz, sz * .22); ctx.clip();
          const k = Math.max(sz / img.width, sz / img.height);
          ctx.globalAlpha = lost ? .35 : 1; if (lost) ctx.filter = 'grayscale(1)';
          ctx.drawImage(img, x + (sz - img.width * k) / 2, y + (sz - img.height * k) / 2, img.width * k, img.height * k);
          ctx.restore();
          if (word) {                                   // the word under the picture
            ctx.font = `${won ? 600 : 500} 24px Polin, sans-serif`; ctx.fillStyle = won ? INK : lost ? INK3 : INK2;
            ctx.textAlign = 'center'; ctx.fillText(fitText(ctx, word, LABEL), x + sz / 2, y + sz + 34);
          }
        } else {
          ctx.font = `${won ? 600 : 500} 30px Polin, sans-serif`;
          ctx.fillStyle = won ? INK : lost ? INK3 : INK2;
          ctx.textAlign = side === 0 ? 'right' : 'left'; ctx.textBaseline = 'middle';
          ctx.fillText(fitText(ctx, word || '', LABEL), side === 0 ? TRACK_X - GAP : TRACK_X + TRACK_W + GAP, cy);
          ctx.textBaseline = 'alphabetic';
        }
      });

      /* the groove, centre notch and the pink growing out of the centre */
      groove(ctx, TRACK_X, ty, TRACK_W, TH);
      ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.fillRect(W / 2 - 1, ty + TH * .3, 2, TH * .4);
      if (a != null) {
        const x0 = xAt(.5), x1 = xAt(a);
        const g = ctx.createLinearGradient(x0, 0, x1, 0);
        g.addColorStop(0, 'rgba(255,0,84,0)'); g.addColorStop(.45, 'rgba(255,0,84,.22)'); g.addColorStop(1, 'rgba(255,0,84,.5)');
        ctx.save(); rr(ctx, TRACK_X, ty, TRACK_W, TH, TH / 2); ctx.clip();
        ctx.fillStyle = g; ctx.fillRect(Math.min(x0, x1), ty, Math.abs(x1 - x0), TH);
        ctx.restore();

        /* average marker: raised knob with a pink centre */
        const R = TH * .52;
        raised(ctx, () => { ctx.beginPath(); ctx.arc(x1, cy, R, 0, Math.PI * 2); ctx.fillStyle = BG; ctx.fill(); }, .9);
        ctx.beginPath(); ctx.arc(x1, cy, R * .82, 0, Math.PI * 2); ctx.fillStyle = PINK; ctx.fill();
      }

      /* everyone's mascot, on top */
      const sz = TH * .7;
      d.people.forEach(p => {
        const v = p.v[i]; const img = mascots[p.m];
        if (v == null || !img) return;
        ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 4; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 3;
        ctx.drawImage(img, xAt(v) - sz / 2, cy - sz / 2, sz, sz);
        ctx.restore();
      });
    });

    /* footer: the wordmark */
    const fy = H - 46;
    ctx.font = '700 26px "Polin Firma", Polin, sans-serif'; ctx.fillStyle = INK; ctx.textAlign = 'left';
    const tw = ctx.measureText('Sliders').width, gx = W / 2 - (tw + 66) / 2;
    ctx.fillText('Sliders', gx, fy + 9);
    groove(ctx, gx + tw + 14, fy - 9, 52, 18);
    ctx.beginPath(); ctx.arc(gx + tw + 14 + 34, fy, 7, 0, Math.PI * 2); ctx.fillStyle = PINK; ctx.fill();
    return c;
  }

  SL.resultsImage = resultsImage;
})();
