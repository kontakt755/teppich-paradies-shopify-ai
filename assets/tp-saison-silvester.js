/* Silvester fuer die Top-Leiste: Canvas 2D hinter dem Text, ein rAF, Teilchen-Pool.
   Erkennungszeichen: Feuerwerk links/Mitte/rechts, Sektglaeser, grosse 2027, Uhr kurz vor 12,
   Luftschlangen oben, Berliner Silhouette (Brandenburger Tor, Fernsehturm). Grosse Motive nur in Textluecken. */
(() => {
  const bar = document.querySelector('.tp-tb--silvester'), host = bar && bar.querySelector('.tp-tb__saison');
  if (!host || !window.requestAnimationFrame) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cv = document.createElement('canvas'), g = cv.getContext('2d');
  cv.className = 'tp-tb__si-cv'; host.appendChild(cv);
  const lay = document.createElement('canvas'), lx = lay.getContext('2d');
  const num = document.createElement('canvas'), nx = num.getContext('2d');
  // Gold, Weiss, Rot, Eisblau, Rosa, Gruen; Glut
  const C = [[255, 206, 110], [255, 246, 228], [255, 86, 72], [150, 210, 255], [255, 150, 196], [140, 240, 170]], E = [255, 110, 40];
  const R = Math.random, M = Math, P = [], S = window.__tpSi = { n: 0, ms: 0, mx: 0, pk: 0 };
  let W = 0, H = 0, d = 1, mob = 0, txt = [], gaps = [], fl = [], on = 0, vis = 1, last = 0, nr = .2, nc = 0, raf = 0, zn = 0, T = 0;
  let gl = null, nm = null, ck = null, tw = null, garl = [], mid = 0;

  const free = () => { let n = 0; for (const p of P) if (!p.l) n++; return n; };
  const get = res => { if (res && free() < res) return null; for (const p of P) if (!p.l) return p; return null; };
  // Funken ueber dem Text nur als Hauch
  const fade = (x, y) => { for (const r of txt) if (x > r[0] - 8 && x < r[2] + 8 && y > r[1] - 4 && y < r[3] + 4) return .26; return 1; };
  const inGap = x => gaps.some(q => x > q[0] && x < q[1]);

  function size() {
    W = host.clientWidth; H = host.clientHeight; if (!W || !H) return;
    mob = W < 768; d = M.min(window.devicePixelRatio || 1, 2);
    for (const c of [cv, lay]) { c.width = W * d | 0; c.height = H * d | 0; }
    g.setTransform(d, 0, 0, d, 0, 0); lx.setTransform(d, 0, 0, d, 0, 0);
    const max = mob ? 60 : 140; P.length = 0; for (let i = 0; i < max; i++) P.push({ l: 0 });
    const b = host.getBoundingClientRect(); txt = []; gaps = [];
    bar.querySelectorAll('.tp-tb__item,.tp-tb__tel').forEach(e => {
      const r = e.getBoundingClientRect(); if (r.width) txt.push([r.left - b.left, r.top - b.top, r.right - b.left, r.bottom - b.top]);
    });
    txt.sort((a, c) => a[0] - c[0]);
    let x = 0; for (const r of txt) { if (r[0] - 8 - x > 14) gaps.push([x, r[0] - 8]); x = M.max(x, r[2] + 8); }
    if (W - x > 14) gaps.push([x, W]);
    const ty = txt.length ? txt[0][1] : H * .3, by = txt.length ? txt[0][3] : H * .7;
    // Motive in die Luecken legen
    gl = nm = ck = tw = null;
    const big = gaps.slice().sort((a, c) => (c[1] - c[0]) - (a[1] - a[0]));
    if (mob) {
      const L = gaps.find(q => q[0] < 1), Rr = gaps.find(q => q[1] > W - 1);
      if (L && L[1] > 26) gl = { x: L[1] / 2, by: H - 6, h: M.min(H - 14, 32) };
      if (Rr && W - Rr[0] > 26) nm = { x: (Rr[0] + W) / 2, y: H / 2, st: 1, f: M.min(17, (W - Rr[0]) * .42) };
      ck = { x: W / 2, y: ty * .48, r: M.max(4, ty * .4) };
    } else if (big[0]) {
      const q = big[0], w = q[1] - q[0];
      const gh = M.min(H - 16, 36), f = M.min(30, H * .5);
      if (w > 170) {
        gl = { x: q[0] + 18 + gh * .35, by: H - 8, h: gh };
        ck = { x: q[1] - 16, y: H / 2, r: 11 };
        nm = { x: (gl.x + gh * .45 + ck.x - 13) / 2, y: H / 2 + 1, st: 0, f };
      } else if (w > 90) nm = { x: (q[0] + q[1]) / 2, y: H / 2, st: 0, f: M.min(f, w / 3) };
      if (!ck) ck = { x: (txt[0] ? (txt[0][2] + (txt[1] ? txt[1][0] : txt[0][2] + 30)) / 2 : 40), y: ty * .48, r: M.max(5, ty * .4) };
      const rg = gaps.find(q => q[1] > W - 1);
      if (rg && W - rg[0] > 10) tw = { x: (rg[0] + W) / 2, top: 3, h: H };
    }
    // 2027 vorrendern
    if (nm) {
      const f = nm.f, lines = nm.st ? ['20', '27'] : ['2027'];
      nx.font = `800 ${f}px system-ui,sans-serif`;
      const tw2 = M.ceil(nx.measureText(lines[0]).width) + 16, th = M.ceil(f * (nm.st ? 1.95 : 1.1)) + 16;
      num.width = tw2 * d; num.height = th * d; nm.w = tw2; nm.h = th;
      nx.setTransform(d, 0, 0, d, 0, 0); nx.font = `800 ${f}px system-ui,sans-serif`; nx.textAlign = 'center'; nx.textBaseline = 'middle';
      const gr = nx.createLinearGradient(0, 8, 0, th - 8); gr.addColorStop(0, '#fff3c4'); gr.addColorStop(.5, '#f2c14e'); gr.addColorStop(1, '#c88a1c');
      nx.shadowColor = 'rgba(255,190,80,.85)'; nx.shadowBlur = 8; nx.fillStyle = gr;
      lines.forEach((s, i) => nx.fillText(s, tw2 / 2, th / 2 + (nm.st ? (i - .5) * f * .95 : 0)));
      nx.shadowBlur = 0; nx.lineWidth = .6; nx.strokeStyle = 'rgba(120,70,10,.7)';
      lines.forEach((s, i) => nx.strokeText(s, tw2 / 2, th / 2 + (nm.st ? (i - .5) * f * .95 : 0)));
    }
    // Luftschlangen-Girlanden oben (bleiben ueber der Textzeile)
    garl = []; const sp = mob ? 78 : 150, sag = M.max(3, ty * .42);
    for (let x0 = -R() * sp * .5, i = 0; x0 < W; x0 += sp * (.8 + R() * .4), i++) garl.push([x0, sp * (.85 + R() * .3), sag * (.7 + R() * .3), C[[0, 2, 3, 4, 5][i % 5]], R() * 6]);
    paint(by);
  }

  // Statische Ebene: Sterne, Horizontschein, Berlin mit Brandenburger Tor und Fernsehturm, Schleier hinter dem Text
  function paint(by) {
    lx.clearRect(0, 0, W, H);
    for (let i = 0; i < W / 8; i++) { lx.fillStyle = `rgba(255,255,255,${.15 + R() * .5})`; lx.fillRect(R() * W, R() * H * .7, .8, .8); }
    const gr = lx.createLinearGradient(0, H * .5, 0, H); gr.addColorStop(0, 'rgba(120,80,190,0)'); gr.addColorStop(1, 'rgba(190,100,170,.32)');
    lx.fillStyle = gr; lx.fillRect(0, H * .5, W, H);
    const band = H - by - 2; // Hoehe unter dem Text
    lx.fillStyle = 'rgb(5,7,18)';
    for (let x = 0; x < W;) {
      const w = 5 + R() * 14, h = 3 + R() * R() * band * .7; lx.fillRect(x, H - h, w + .5, h);
      if (R() < .3) lx.fillRect(x + w * .4, H - h - 2.5, 1.4, 2.5);
      x += w;
    }
    // Brandenburger Tor
    const bh = M.min(band + 2, mob ? 13 : 17), bw = bh * 2.6, bx = mob ? W / 2 - bw / 2 : (txt[0] ? txt[0][0] + 30 : 30);
    const tb = H - bh;
    lx.fillRect(bx - 2, H - 2, bw + 4, 2);
    for (let i = 0; i < 6; i++) lx.fillRect(bx + i * (bw - bw * .07) / 5, tb + bh * .34, bw * .07, bh * .66);
    lx.fillRect(bx - 1, tb + bh * .2, bw + 2, bh * .16);
    lx.fillRect(bx + bw * .22, tb + bh * .06, bw * .56, bh * .16);
    lx.beginPath(); lx.moveTo(bx + bw * .4, tb + bh * .08); lx.quadraticCurveTo(bx + bw * .5, tb - bh * .3, bx + bw * .6, tb + bh * .08); lx.fill(); // Quadriga
    // Fernsehturm: gross am rechten Rand (Desktop), klein neben dem Tor (Handy)
    const T2 = tw || { x: bx + bw + 16, top: H - band * 1.6, h: band * 1.6 };
    const th = H - T2.top, kx = T2.x, ky = T2.top + th * .3;
    lx.beginPath(); lx.moveTo(kx - th * .045, H); lx.lineTo(kx - th * .018, ky); lx.lineTo(kx + th * .018, ky); lx.lineTo(kx + th * .045, H); lx.fill();
    lx.beginPath(); lx.arc(kx, ky, th * .085, 0, 7); lx.fill();
    lx.fillRect(kx - th * .012, T2.top, th * .024, th * .3);
    lx.fillStyle = 'rgba(255,220,150,.35)'; lx.fillRect(kx - th * .085, ky - .4, th * .17, .8);
    T2.ty = T2.top; tw = T2;
    // Randlicht, damit Tor und Turm vor dem Nachthimmel sichtbar sind
    lx.strokeStyle = 'rgba(200,170,255,.55)'; lx.lineWidth = .8;
    lx.beginPath(); lx.moveTo(kx - th * .045, H); lx.lineTo(kx - th * .018, ky); lx.arc(kx, ky, th * .085, 3.4, 6.0); lx.lineTo(kx + th * .018, ky); lx.lineTo(kx + th * .045, H); lx.stroke();
    lx.beginPath(); lx.moveTo(kx, ky - th * .085); lx.lineTo(kx, T2.top); lx.stroke();
    lx.strokeRect(bx - 1, tb + bh * .2, bw + 2, bh * .16); lx.strokeRect(bx + bw * .22, tb + bh * .06, bw * .56, bh * .14);
    lx.beginPath(); lx.moveTo(bx + bw * .4, tb + bh * .08); lx.quadraticCurveTo(bx + bw * .5, tb - bh * .3, bx + bw * .6, tb + bh * .08); lx.stroke();
    lx.fillStyle = 'rgb(5,7,18)';
    for (let i = 0; i < W / 12; i++) { lx.fillStyle = `rgba(255,${190 + R() * 50 | 0},120,${.25 + R() * .45})`; lx.fillRect(R() * W, H - 1.5 - R() * band * .4, .9, .9); }
    // Schleier hinter dem Text
    lx.save(); lx.shadowColor = 'rgba(4,6,18,.85)'; lx.shadowBlur = 16; lx.shadowOffsetX = 9999 * d; lx.fillStyle = '#000';
    for (const r of txt) lx.fillRect(r[0] - 6 - 9999, r[1] - 1, r[2] - r[0] + 12, r[3] - r[1] + 2);
    lx.restore();
  }

  function rocket(x) {
    const p = get(mob ? 16 : 26); if (!p) return;
    if (x == null) { zn = (zn + 1) % 3; x = (zn + .08 + R() * .84) * W / 3; }
    const gp = inGap(x);
    p.x = p.px = x; p.y = p.py = H + 2;
    p.ty = H * (gp ? .28 + R() * .18 : .16 + R() * .1); p.vx = (R() - .5) * 8; p.vy = -(H - p.ty) / (.7 + R() * .25);
    p.k = 0; p.l = p.L = 9; p.c = C[0]; p.n = R() < .3 ? 1 : 0;
  }

  function burst(q) {
    const wil = q.n, s = H / 60 * (mob ? 1.15 : 1);
    const cols = wil ? [C[0], C[1]] : [C[1 + (R() * 5 | 0)], C[R() * 6 | 0], C[R() * 6 | 0]];
    const n = M.min(free() - 2, mob ? 16 : 28);
    fl.push([q.x, q.y, 1, cols[0]]); if (fl.length > 4) fl.shift();
    const ring = !wil && R() < .35;
    for (let i = 0; i < n; i++) {
      const p = get(0); if (!p) break;
      const a = i / n * 6.283 + R() * .15, v = (wil ? 50 : 70 + R() * 20) * s * (ring ? 1 : R() < .7 ? .85 + R() * .2 : .35 + R() * .4);
      p.x = p.px = q.x; p.y = p.py = q.y; p.vx = M.cos(a) * v; p.vy = M.sin(a) * v * .8 - 6;
      p.k = wil ? 2 : 1; p.L = p.l = wil ? 2.2 + R() * .8 : 1.5 + R() * .6; p.c = cols[i % cols.length];
    }
  }

  function spark(x, y, n) {
    for (let i = 0; i < n; i++) { const e = get(4); if (!e) return; const a = R() * 6.28, v = 10 + R() * 22;
      e.x = e.px = x; e.y = e.py = y; e.vx = M.cos(a) * v; e.vy = M.sin(a) * v - 8; e.k = 4; e.L = e.l = .35 + R() * .3; e.c = C[R() < .5 ? 0 : 1]; }
  }

  // Sekundenzeiger: 12 s Zyklus, bei "12" ein Mitternachts-Gruss mit drei Raketen
  const secAng = t => (50 + (t % 12) / 12 * 10) / 60 * 6.283 - 1.5708;

  function step(dt) {
    T += dt;
    if ((nr -= dt) < 0) { rocket(); nr = (mob ? .85 : .45) + R() * (mob ? .5 : .35); }
    const cyc = M.floor(T / 12); if (cyc !== mid) { mid = cyc; for (let i = 0; i < 3; i++) rocket((i + .2 + R() * .6) * W / 3); }
    if ((nc -= dt) < 0) { const p = get(mob ? 22 : 40); nc = mob ? .8 : .45;
      if (p) { p.x = p.px = R() * W; p.y = p.py = -3; p.vx = (R() - .5) * 10; p.vy = 10 + R() * 7; p.k = 3; p.L = p.l = 4.5; p.c = C[R() * 6 | 0]; p.r = R() * 6; } }
    // Sektglaeser stossen alle 5 s an
    if (gl) { const ph = T % 5, pv = gl.ph || 0; gl.ph = ph; if (pv < 4.35 && ph >= 4.35) spark(gl.x, gl.by - gl.h * .98, mob ? 4 : 7); }
    let act = 0;
    for (const p of P) {
      if (!p.l) continue; act++;
      p.px = p.x; p.py = p.y;
      if (p.k === 0) {
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (R() < .3) { const e = get(8); if (e) { e.x = e.px = p.x; e.y = e.py = p.y + 2; e.vx = (R() - .5) * 10; e.vy = 8 + R() * 10; e.k = 4; e.L = e.l = .2 + R() * .25; e.c = C[0]; } }
        if (p.y <= p.ty) { p.l = 0; burst(p); }
        continue;
      }
      const dr = p.k === 2 ? 2 : p.k === 1 ? 1.25 : p.k === 4 ? 2.5 : 1, gv = p.k === 2 ? 16 : p.k === 3 ? 0 : 28, f = M.exp(-dr * dt);
      p.vx *= f; p.vy = p.vy * f + gv * dt;
      if (p.k === 3) { p.r += dt * 5; p.vx += M.sin(p.r) * 6 * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      if ((p.l -= dt) <= 0 || p.y > H + 4) p.l = 0;
    }
    S.pk = M.max(S.pk, act);
    for (const f of fl) f[2] -= dt * 2;
  }

  function flute(x, by, h, a) {
    g.save(); g.translate(x, by); g.rotate(a);
    const rimY = -h, bot = -h * .45;
    g.fillStyle = 'rgba(240,190,80,.85)';
    g.beginPath(); g.moveTo(-h * .05, bot); g.lineTo(-h * .125, -h * .82); g.lineTo(h * .125, -h * .82); g.lineTo(h * .05, bot); g.fill();
    g.fillStyle = 'rgba(255,250,235,.9)'; g.fillRect(-h * .125, -h * .86, h * .25, h * .05); // Schaum
    for (let i = 0; i < 3; i++) { const yy = bot - ((T * h * .5 + i * h * .13) % (h * .36)); g.fillRect(-h * .03 + i * h * .03, yy, 1, 1); }
    g.strokeStyle = 'rgba(235,245,255,.95)'; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(-h * .14, rimY); g.lineTo(-h * .05, bot); g.lineTo(h * .05, bot); g.lineTo(h * .14, rimY);
    g.moveTo(0, bot); g.lineTo(0, -h * .05); g.moveTo(-h * .15, 0); g.lineTo(h * .15, 0); g.stroke();
    g.restore();
  }

  function draw(t) {
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H);
    g.drawImage(lay, 0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    for (const f of fl) if (f[2] > 0) {
      const r = g.createRadialGradient(f[0], f[1], 0, f[0], f[1], H), c = f[3];
      r.addColorStop(0, `rgba(${c},${f[2] * .32 * fade(f[0], f[1])})`); r.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = r; g.fillRect(f[0] - H, 0, H * 2, H);
    }
    g.lineCap = 'round';
    for (const p of P) {
      if (!p.l) continue;
      const u = p.l / p.L, fa = fade(p.x, p.y);
      if (p.k === 3) { g.fillStyle = `rgba(${p.c},${.8 * fa * M.min(1, u * 3)})`; g.fillRect(p.x, p.y, 2.6, 1.8 * M.abs(M.cos(p.r)) + .4); continue; }
      let c = p.c, a = p.k === 0 ? 1 : M.min(1, u * 1.6);
      if (p.k && u < .5) { const k = u / .5; c = [c[0] * k + E[0] * (1 - k), c[1] * k + E[1] * (1 - k), c[2] * k + E[2] * (1 - k)].map(M.round); a *= .4 + .6 * k; }
      if (p.k === 2 && u < .5 && R() < .25) a *= .3;
      a *= fa; if (a < .02) continue;
      const tl = p.k === 2 ? .17 : p.k === 4 ? .05 : .1;
      g.strokeStyle = `rgba(${c},${a})`; g.lineWidth = p.k === 0 ? 1.8 : p.k === 4 ? .9 : 2;
      g.beginPath(); g.moveTo(p.x - p.vx * tl, p.y - p.vy * tl); g.lineTo(p.x, p.y); g.stroke();
      if (u > .45 || p.k === 0) { g.fillStyle = `rgba(${c},${a * .25})`; g.fillRect(p.x - 2.2, p.y - 2.2, 4.4, 4.4); g.fillStyle = `rgba(255,250,235,${a * .9})`; g.fillRect(p.x - 1, p.y - 1, 2, 2); }
    }
    g.globalCompositeOperation = 'source-over';
    // Luftschlangen
    g.lineWidth = mob ? 1.6 : 2;
    for (const s of garl) {
      const [x0, w, sg, c, ph] = s, sw = M.sin(t * 1.3 + ph) * 1.2;
      g.strokeStyle = `rgba(${c},.85)`; g.beginPath(); g.moveTo(x0, 0); g.quadraticCurveTo(x0 + w / 2 + sw, sg * 2, x0 + w, 0); g.stroke();
      // Locke am Aufhaengepunkt
      g.beginPath(); for (let i = 0; i <= 10; i++) { const yy = i * sg * .11, xx = x0 + w + M.sin(i * 1.3 + t * 2 + ph) * 2; i ? g.lineTo(xx, yy) : g.moveTo(xx, yy); } g.stroke();
    }
    // 2027
    if (nm) {
      g.globalAlpha = .88 + .12 * M.sin(t * 2.2); g.drawImage(num, nm.x - nm.w / 2, nm.y - nm.h / 2, nm.w, nm.h); g.globalAlpha = 1;
      const k = (t * .7) % 1, gx = nm.x - nm.w / 2 + 8 + k * (nm.w - 16), gy = nm.y - nm.h * .2 + M.sin(k * 9) * nm.h * .15, ga = M.sin(k * 3.14);
      g.fillStyle = `rgba(255,255,240,${ga * .9})`; g.fillRect(gx - 3, gy - .5, 6, 1); g.fillRect(gx - .5, gy - 3, 1, 6);
    }
    // Uhr kurz vor 12
    if (ck) {
      const { x, y, r } = ck; g.globalAlpha = .82;
      g.fillStyle = 'rgba(12,16,40,.85)'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.strokeStyle = 'rgba(242,193,78,.95)'; g.lineWidth = r > 8 ? 1.4 : 1; g.stroke();
      g.strokeStyle = 'rgba(255,246,228,.9)';
      for (let i = 0; i < 12; i += r > 8 ? 1 : 3) { const a = i / 12 * 6.283; g.beginPath(); g.moveTo(x + M.cos(a) * r * .78, y + M.sin(a) * r * .78); g.lineTo(x + M.cos(a) * r * .92, y + M.sin(a) * r * .92); g.stroke(); }
      const hand = (a, l, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(x + M.cos(a) * l, y + M.sin(a) * l); g.stroke(); };
      hand(-1.5708 - .04, r * .5, r > 8 ? 1.8 : 1.3, '#fff6e4');
      hand(-1.5708 - .1, r * .78, r > 8 ? 1.3 : 1, '#fff6e4');
      hand(secAng(T), r * .82, .8, '#ff5648');
      g.globalAlpha = 1;
    }
    // Sektglaeser
    if (gl) {
      const ph = gl.ph || 0, k = ph > 3.9 && ph < 4.8 ? M.sin((ph - 3.9) / .9 * 3.14) : 0, a = .1 + .11 * k, o = gl.h * .36;
      flute(gl.x - o, gl.by, gl.h, a); flute(gl.x + o, gl.by, gl.h, -a);
    }
    // Turmlicht blinkt
    if (tw && M.sin(t * 3) > .3) { g.fillStyle = 'rgba(255,60,50,.95)'; g.fillRect(tw.x - 1, tw.ty - 1, 2, 2); }
  }

  function frame(ts) {
    raf = 0; if (!on) return;
    const dt = last ? M.min((ts - last) / 1000, .05) : .016; last = ts;
    const a = performance.now(); step(dt); draw(T); const m = performance.now() - a;
    S.n++; S.ms += m; S.mx = M.max(S.mx, m);
    raf = requestAnimationFrame(frame);
  }
  function sync() {
    const go = vis && !document.hidden && W > 0 && !still;
    if (go && !on) { on = 1; last = 0; raf = raf || requestAnimationFrame(frame); }
    else if (!go) on = 0;
  }
  // Standbild fuer "Bewegung reduzieren": drei stehende Feuerwerke, Uhr, Glaeser, 2027
  function poster() {
    if (!W) return; T = 4.3; nr = 99; nc = 99; mid = 0;
    for (let i = 0; i < 3; i++) burst({ x: (i + .5) * W / 3, y: H * .16, n: i === 1 });
    for (let i = 0; i < 20; i++) step(.02);
    draw(T);
  }
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { size(); still ? poster() : sync(); }, 150); });
  document.addEventListener('visibilitychange', sync);
  if (window.IntersectionObserver) new IntersectionObserver(e => { vis = e[0].isIntersecting; sync(); }).observe(bar);
  const go = () => { size(); still ? poster() : sync(); };
  document.fonts && document.fonts.ready ? document.fonts.ready.then(go) : go();
})();
