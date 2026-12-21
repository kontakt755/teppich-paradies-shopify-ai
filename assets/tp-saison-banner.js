/* TP Saison-Banner: waehlt die Saison nach Datum (Google-Doodle-Prinzip, jedes Jahr ohne Pflege)
   und startet die zugehoerige Canvas-Animation hinter dem Text der Top-Leiste.
   Die neun Animationen stammen unveraendert aus dem Artifact "Saison-Banner Vorschau".
   Pausiert bei verstecktem Tab und ausserhalb des Sichtbereichs, DPR max 2, bei reduzierter Bewegung Standbild. */
(function () {
  var bar = document.querySelector('[data-tp-sb]');
  if (!bar) return;
  var M = Math;
  /*TEST-ANFANG*/
  function ostern(y) { /* Gauss, gregorianisch */
    var a = y % 19, b = M.floor(y / 100), c = y % 100, d = M.floor(b / 4), e = b % 4,
      f = M.floor((b + 8) / 25), g = M.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
      i = M.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7,
      m = M.floor((a + 11 * h + 22 * l) / 451), t = h + l - 7 * m + 114;
    return new Date(y, M.floor(t / 31) - 1, (t % 31) + 1);
  }
  function auto(d) {
    var m = d.getMonth() + 1, t = d.getDate(), y = d.getFullYear(), tag = new Date(y, m - 1, t);
    if ((m === 12 && t >= 28) || (m === 1 && t <= 2)) return 'silvester';
    if (m === 12 && t >= 20 && t <= 26) return 'weihnachten';
    if (m === 2 && t >= 12 && t <= 14) return 'valentin';
    var os = ostern(y), von = new Date(y, os.getMonth(), os.getDate() - 7), bis = new Date(y, os.getMonth(), os.getDate() + 1);
    if (tag >= von && tag <= bis) return 'ostern';
    if (m === 10 && t >= 25) return 'halloween';
    if (m === 12 || m <= 2) return 'winter';
    if (m <= 5) return 'fruehling';
    if (m <= 8) return 'sommer';
    return 'herbst';
  }
  /*TEST-ENDE*/
  function MOB() { return innerWidth < 768; } /* gleicher Umschaltpunkt wie das CSS */
  var NAMEN = ['silvester', 'weihnachten', 'winter', 'valentin', 'fruehling', 'ostern', 'sommer', 'halloween', 'herbst'];
  var wahl = bar.getAttribute('data-tp-sb') || 'auto', q = '';
  try { q = new URLSearchParams(location.search).get('saison') || ''; } catch (e) {}
  if (NAMEN.indexOf(q) > -1 || q === 'auto' || q === 'aus') wahl = q;
  if (wahl === 'aus') return;
  var heute = new Date(), dm = null;
  try { dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(new URLSearchParams(location.search).get('saisondatum') || ''); } catch (e) {}
  if (dm) heute = new Date(+dm[1], +dm[2] - 1, +dm[3]); /* nur zum Testen: ?saisondatum=2027-12-31 */
  var s = NAMEN.indexOf(wahl) > -1 ? wahl : auto(heute);
  bar.classList.add('tp-tb--' + s);
  var host = document.createElement('div');
  host.className = 'tp-tb__saison tp-tb__saison--' + s; host.setAttribute('aria-hidden', 'true');
  if (s === 'halloween' || s === 'weihnachten') host.appendChild(document.createElement('canvas'));
  bar.insertBefore(host, bar.firstChild);
  /* Kompakte Leiste (36 px Desktop, 32 px Handy): die Originale sind fuer 60 bzw. 50 px Hoehe gezeichnet.
     Die Zeichenfunktionen sehen deshalb eine "Entwurfsgroesse" (Breite und Hoehe durch k), das Canvas
     wird per CSS auf die echte Leiste verkleinert - gleichmaessig, ohne Verzerrung. Textzonen
     (getBoundingClientRect der Aussagen) werden ebenso auf Entwurfsmasse hochgerechnet. */
  var rawRect = Element.prototype.getBoundingClientRect;
  var rawCW = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth').get;
  var rawCH = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight').get;
  function K() { var h = rawRect.call(bar).height || 36; return h / (innerWidth < 768 ? 50 : 60); }
  function skal(el) {
    Object.defineProperty(el, 'clientWidth', { get: function () { return rawCW.call(el) / K(); } });
    Object.defineProperty(el, 'clientHeight', { get: function () { return rawCH.call(el) / K(); } });
    el.getBoundingClientRect = function () {
      var r = rawRect.call(el), k = K();
      return { left: r.left / k, right: r.right / k, top: r.top / k, bottom: r.bottom / k, width: r.width / k, height: r.height / k, x: r.x / k, y: r.y / k };
    };
  }
  skal(bar); skal(host);
  [].forEach.call(bar.querySelectorAll('.tp-tb__wrap, .tp-tb__wrap *'), skal);
  var SAISON = {};
  SAISON.silvester = function () {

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
      const f = nm.st ? M.min(nm.f, 13) : nm.f, lines = ['2027'];
      nx.font = `800 ${f}px system-ui,sans-serif`;
      const tw2 = M.ceil(nx.measureText(lines[0]).width) + 16, th = M.ceil(f * 1.1) + 16;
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

  };
  SAISON.weihnachten = function () {

/* Saison-Leiste Weihnachten: Canvas-Ebene hinter dem Text.
   Oben: Lichterkette, Sterne, Rentierschlitten. Unten: verschneites Dorf (Kirche, Haeuser, Tannen mit Lichtern),
   Geschenke, Zuckerstangen, Lebkuchenmaenner, Schneemann. Dazwischen nur Schnee (Textzeile bleibt frei). */
(()=>{const S=document.querySelector('.tp-tb__saison--weihnachten'),c=S&&S.querySelector('canvas');if(!c||!c.getContext)return;
const R=matchMedia('(prefers-reduced-motion: reduce)'),x=c.getContext('2d'),A=Math.random,PI=Math.PI,sin=Math.sin,cos=Math.cos,
oc=(w,h)=>{const o=document.createElement('canvas');o.width=w;o.height=h;return o},
spr=(r,col)=>{const o=oc(r*2,r*2),g=o.getContext('2d'),q=g.createRadialGradient(r,r,0,r,r,r);q.addColorStop(0,col+'1)');q.addColorStop(.22,col+'.5)');q.addColorStop(1,col+'0)');g.fillStyle=q;g.fillRect(0,0,r*2,r*2);return o},
COL=['rgba(255,86,64,','rgba(255,196,84,','rgba(96,226,128,','rgba(255,236,200,'],CORE=['#ffb3a6','#ffe6a8','#c8ffd2','#fff'],
G=COL.map(k=>spr(32,k)),SN=spr(16,'rgba(255,255,255,'),BK=spr(48,'rgba(255,190,110,'),WG=spr(16,'rgba(255,170,70,'),RN=spr(16,'rgba(255,60,40,');
let W=0,H=0,D=1,m=0,bg,vl,F=[],K=[],ST=[],Z=[],T=[],L=[],Wn=[],sx=-200,sw=2,t=0,lt=0,raf=0,vis=1,ty=0,ss=1,sb=15;
const fill=(a,n,f)=>{a.length=0;for(let i=0;i<n;i++)a.push(f(i))},
snow=(o,top)=>{const d=A();o.x=A()*W;o.y=top?-4:A()*H;o.r=.6+d*1.5;o.v=8+d*18;o.w=A()*6;o.p=A()*6;o.a=.45+d*.5;o.k=d>.86;return o},
spark=o=>{o.x=A()*W;o.y=2+A()*(m?9:12);o.l=0;o.d=1.5+A()*2.5;o.s=1.5+A()*2.5;return o},
star=(g,X,Y,r,rot)=>{g.beginPath();for(let i=0;i<10;i++){const a=rot+i*PI/5-PI/2,q=i%2?r*.42:r;g.lineTo(X+q*cos(a),Y+q*sin(a))}g.closePath();g.fill()};
/* Dorf-Bausteine (einmal in die Hintergrund-Kachel gemalt) */
const SNOW='#f1ece6',WALL=['#5a2a1c','#4a2418','#63321f','#3f2a2a'];
function win(X,Y,w,h){Wn.push({x:X,y:Y,w,h,p:A()*9,f:.3+A()*1.4,c:'#ffc76a'})}
function house(g,X,B,hm){const w=13+A()*12,h=6+A()*(hm-11),r=Math.min(w*.5,3.5+A()*3),y=B-h,k=A();g.fillStyle=WALL[A()*4|0];g.fillRect(X,y,w,h);
 if(A()<.45){g.fillStyle='#1a0a09';g.fillRect(X+w*.7,y-r-1,2.5,r+1)}
 g.fillStyle=SNOW;g.beginPath();if(k<.6){g.moveTo(X-1.5,y+.6);g.lineTo(X+w/2,y-r);g.lineTo(X+w+1.5,y+.6)}else{g.moveTo(X-1.5,y+.6);g.lineTo(X+2,y-r);g.lineTo(X+w-2,y-r);g.lineTo(X+w+1.5,y+.6)}g.fill();
 g.fillStyle='rgba(60,30,20,.8)';g.fillRect(X-1,y+.2,w+2,.8);g.fillStyle='rgba(30,12,8,.5)';g.fillRect(X+w*.5-1,B-3,2,3);
 for(let wx=X+2.5;wx<X+w-3;wx+=5+A()*2)if(A()<.85)win(wx,y+2+A()*Math.max(0,h-6),2.4,2.4);
 if(A()<.35){g.fillStyle='#14612f';g.beginPath();g.arc(X+w/2,y+h-3.5,1.6,0,7);g.lineWidth=1;g.strokeStyle='#1f7a3c';g.stroke()}
 return w}
function church(g,X,B,hm){const w=24,h=8,y=B-h,tx=X+w-8,tw=7,th=hm*.6;g.fillStyle='#6a3322';g.fillRect(X,y,w-6,h);g.fillStyle=SNOW;g.beginPath();g.moveTo(X-1.2,y+.6);g.lineTo(X+(w-6)/2,y-4.5);g.lineTo(X+w-5,y+.6);g.fill();
 g.fillStyle='#5a2a1c';g.fillRect(tx,B-th,tw,th);g.fillStyle='#2f5a3a';g.beginPath();g.moveTo(tx-.8,B-th+.4);g.lineTo(tx+tw/2,B-hm+1);g.lineTo(tx+tw+.8,B-th+.4);g.fill();
 g.fillStyle=SNOW;g.fillRect(tx-.8,B-th-.2,tw+1.6,1);g.fillStyle='#e6b13c';g.fillRect(tx+tw/2-.45,B-hm-2.2,.9,3.6);g.fillRect(tx+tw/2-1.4,B-hm-1.3,2.8,.9);
 Wn.push({x:tx+tw/2-1,y:B-th+2,w:2,h:3.4,p:A()*9,f:.2,c:'#ffd27a'});Wn.push({x:X+(w-6)/2-1.3,y:y+1.6,w:2.6,h:2.6,p:A()*9,f:.6,c:'#ff9a6a'});win(X+3,y+2.5,2,4);win(X+w-12,y+2.5,2,4);return w}
function tree(g,X,B,hm){const h=hm-1-A()*3,w=h*.7,cx=X+w/2;g.fillStyle='#3a1a0e';g.fillRect(cx-.8,B-2,1.6,2);
 for(let i=0;i<3;i++){const ty0=B-2-h*(i/3)*.85,tw=w*(1-i*.26),th=h*.48;g.fillStyle='#123d22';g.beginPath();g.moveTo(cx-tw/2,ty0);g.lineTo(cx,ty0-th);g.lineTo(cx+tw/2,ty0);g.fill();
  g.fillStyle='rgba(241,236,230,.85)';g.beginPath();g.moveTo(cx-tw/2,ty0);g.lineTo(cx-tw/4,ty0-1.2);g.lineTo(cx,ty0-.4);g.lineTo(cx+tw/4,ty0-1.2);g.lineTo(cx+tw/2,ty0);g.fill()}
 const cs=['#ff5a46','#ffd060','#7cf09a','#fff1d0'];for(let i=0;i<5;i++){const f=.15+A()*.75,yy=B-2-f*h*.9,hw=w*.4*(1-f*.9);Wn.push({x:cx+(A()*2-1)*hw-.8,y:yy-.8,w:1.6,h:1.6,p:A()*9,f:1+A()*2,c:cs[A()*4|0]})}
 Wn.push({x:cx-1,y:B-2-h-1.2,w:2,h:2,p:0,f:.5,c:'#ffe08a'});return w}
function gift(g,X,B){const w=4+A()*3,h=3.5+A()*3,c=['#d23a2a','#2f9a4f','#e6b13c','#3a6fd0'][A()*4|0];g.fillStyle=c;g.fillRect(X,B-h,w,h);g.fillStyle=c=='#e6b13c'?'#c23b22':'#ffe08a';g.fillRect(X+w/2-.5,B-h,1,h);g.fillRect(X,B-h*.55,w,.9);
 g.beginPath();g.ellipse(X+w/2-1.2,B-h-.8,1.3,.8,.4,0,7);g.ellipse(X+w/2+1.2,B-h-.8,1.3,.8,-.4,0,7);g.fill();return w}
function cane(g,X,B,hm){const h=Math.min(10,hm-4);g.lineWidth=1.8;g.lineCap='butt';g.strokeStyle='#fff';g.beginPath();g.moveTo(X+1,B);g.lineTo(X+1,B-h);g.arc(X+2.8,B-h,1.8,PI,0);g.stroke();
 g.strokeStyle='#d8262a';g.lineWidth=1.9;for(let yy=B-1;yy>B-h;yy-=2.4){g.beginPath();g.moveTo(X,yy);g.lineTo(X+2,yy-1);g.stroke()}g.beginPath();g.arc(X+2.8,B-h,1.8,PI*1.25,PI*1.55);g.stroke();return 6}
function ginger(g,X,B){const s=.9+A()*.3;g.save();g.translate(X+4*s,B);g.scale(s,s);g.fillStyle='#b8692c';g.beginPath();g.arc(0,-8.5,2,0,7);g.fill();
 g.beginPath();g.moveTo(-1.6,-6.8);g.lineTo(-4.2,-5.4);g.lineTo(-3.6,-4.2);g.lineTo(-1.6,-5.2);g.lineTo(-2.6,0);g.lineTo(-.8,0);g.lineTo(0,-2.6);g.lineTo(.8,0);g.lineTo(2.6,0);g.lineTo(1.6,-5.2);g.lineTo(3.6,-4.2);g.lineTo(4.2,-5.4);g.lineTo(1.6,-6.8);g.fill();
 g.fillStyle='#fff';g.fillRect(-.9,-9.2,.6,.6);g.fillRect(.3,-9.2,.6,.6);g.fillRect(-.3,-5.6,.6,.6);g.fillRect(-.3,-4,.6,.6);g.strokeStyle='#fff';g.lineWidth=.45;g.beginPath();g.arc(0,-8.4,1,.3,PI-.3);g.stroke();g.restore();return 8*s}
function snowman(g,X,B){g.fillStyle=SNOW;g.beginPath();g.arc(X+4,B-3,3.4,0,7);g.arc(X+4,B-8,2.4,0,7);g.fill();g.fillStyle='#1a0a09';g.fillRect(X+2.3,B-11.4,3.4,2.4);g.fillRect(X+1.6,B-9.3,4.8,.7);
 g.fillStyle='#ff8a2a';g.beginPath();g.moveTo(X+4,B-8.2);g.lineTo(X+6.6,B-7.7);g.lineTo(X+4,B-7.4);g.fill();g.fillStyle='#c23b22';g.fillRect(X+1.8,B-6.2,4.4,1);return 9}
function lay(){const b=S.getBoundingClientRect();W=Math.round(b.width);H=Math.round(b.height);if(!W||!H)return;m=MOB();D=Math.min(2,devicePixelRatio||1);
c.width=W*D;c.height=H*D;bg=oc(W*D,H*D);vl=oc(W*D,H*D);const g=bg.getContext('2d'),v=vl.getContext('2d');g.scale(D,D);v.scale(D,D);
let q=g.createLinearGradient(0,0,0,H);q.addColorStop(0,'#1f080a');q.addColorStop(.55,'#3a1316');q.addColorStop(1,'#4a1c16');g.fillStyle=q;g.fillRect(0,0,W,H);
q=g.createRadialGradient(W*.5,H*1.2,0,W*.5,H*1.2,W*.6);q.addColorStop(0,'rgba(255,150,70,.22)');q.addColorStop(1,'rgba(255,150,70,0)');g.fillStyle=q;g.fillRect(0,0,W,H);
g.fillStyle='rgba(255,235,210,.55)';for(let i=0;i<W/18;i++)g.fillRect(A()*W,A()*H*.3,.8,.8);
/* Textzeile ermitteln */
const ws=[...S.parentNode.querySelectorAll('.tp-tb__item,.tp-tb__tel')].filter(e=>e.offsetWidth);let y0=H,y1=0;const rs=[];
for(const e of ws){const r=e.getBoundingClientRect(),ry=r.top-b.top;y0=Math.min(y0,ry);y1=Math.max(y1,ry+r.height);rs.push([r.left-b.left,ry,r.width,r.height])}
if(y1<=y0){y0=H*.36;y1=H*.66}ty=(y0+y1)/2;
/* Lichterkette */
const seg=m?96:132,sag=m?4:6,sp=m?17:19;L.length=0;g.strokeStyle='rgba(20,8,6,.9)';g.lineWidth=1;g.beginPath();
for(let X=0;X<=W;X+=2){const u=(X%seg)/seg,Y=1.2+sag*4*u*(1-u);X?g.lineTo(X,Y):g.moveTo(X,Y)}g.stroke();
for(let X=sp/2,i=0;X<W;X+=sp,i++){const u=(X%seg)/seg,Y=1.2+sag*4*u*(1-u);L.push({x:X,y:Y+3,k:i%4,i});g.fillStyle='#1a0a08';g.fillRect(X-1,Y,2,2.5)}
/* Dorf im unteren Rand: hoechstens bis 3 px unter die Textzeile */
const B=H-2.5,hm=Math.max(10,Math.min(m?15:17,B-y1-3));Wn.length=0;
g.fillStyle='#2a0f0f';g.beginPath();g.moveTo(0,H);for(let X=0;X<=W;X+=8)g.lineTo(X,B-hm*.35-1.5*sin(X/70)-1*sin(X/23));g.lineTo(W,H);g.fill();
let X=2+A()*8,n=0,ch=m?W*.55:120+A()*80;
while(X<W-6){let w;if(X>ch&&X<W-30){w=church(g,X,B,hm);ch=X+(m?9999:420+A()*260)}else{const k=A();
 w=k<.42?house(g,X,B,hm):k<.66?tree(g,X,B,hm):k<.76?gift(g,X,B)+(A()<.6?gift(g,X+5.5,B)+1.5:0):k<.84?cane(g,X,B,hm):k<.93?ginger(g,X,B):snowman(g,X,B)}
 X+=w+2+A()*(m?6:9);n++}
/* Schneedecke */
g.fillStyle=SNOW;g.beginPath();g.moveTo(0,H);for(let X=0;X<=W;X+=6)g.lineTo(X,B-.6-.8*sin(X/31)-.5*sin(X/9));g.lineTo(W,H);g.fill();
g.fillStyle='rgba(200,215,240,.35)';g.fillRect(0,H-1,W,1);
/* Schleier hinter dem Text */
v.fillStyle='rgba(14,4,5,.3)';v.shadowColor='rgba(14,4,5,.8)';v.shadowBlur=26;
for(const r of rs){v.beginPath();v.roundRect(r[0]-14,r[1]-1,r[2]+28,r[3]+2,12);v.fill()}
v.shadowBlur=0;q=v.createLinearGradient(0,y0-8,0,y1+8);q.addColorStop(0,'rgba(14,4,5,0)');q.addColorStop(.5,'rgba(14,4,5,.5)');q.addColorStop(1,'rgba(14,4,5,0)');v.fillStyle=q;v.fillRect(0,y0-8,W,y1-y0+16);
/* Teilchen: Desktop 84+8+8+10+24=134, Handy 36+4+3+4+10=57 */
fill(F,m?36:84,()=>snow({}));fill(K,m?4:8,()=>{const o=spark({});o.l=A()*o.d;return o});
fill(ST,m?3:8,i=>({x:(i+.3+A()*.4)*W/(m?3:8),y:4+A()*(Math.max(4,y0-12)),r:2.8+A()*1.8,p:A()*6,f:.8+A()*1.2}));
fill(Z,m?4:10,()=>({x:A()*W,y:A()*H*.4,r:8+A()*(m?10:16),v:(A()-.5)*6,p:A()*6,a:.06+A()*.1}));fill(T,m?10:24,()=>({l:0}));
ss=m?1.12:1.54;sb=Math.min(y0-1,13.6*ss);sx=R.matches?W*(m?.62:.7):W+81;sw=.4}
/* Schlitten (40 % groesser): roter Schlitten mit Geschenken, zwei Rentiere, Rudolph mit roter Nase */
function sleigh(px,py,s){x.save();x.translate(px,py);x.scale(s,s);x.lineCap='round';x.lineJoin='round';
x.fillStyle='#e6b13c';x.fillRect(2,-12,3.6,4);x.fillStyle='#2f9a4f';x.fillRect(5.8,-11,4,3);x.fillStyle='#3a6fd0';x.fillRect(9.8,-10.5,3.2,2.5);x.fillStyle='#fff3c8';x.fillRect(3.5,-12,.7,4);x.fillRect(7.5,-11,.7,3);
x.fillStyle='#d8302a';x.beginPath();x.moveTo(-.5,-9);x.lineTo(2.5,-9);x.lineTo(4.5,-8);x.lineTo(13,-8);x.lineTo(15,-6.8);x.lineTo(16.8,-7);x.lineTo(15.2,-1.6);x.lineTo(1.8,-1.6);x.quadraticCurveTo(-.6,-3,-.5,-9);x.fill();
x.strokeStyle='#f7d08a';x.lineWidth=.8;x.stroke();x.lineWidth=1;
x.beginPath();x.moveTo(-1.5,1);x.lineTo(15,1);x.quadraticCurveTo(19,1,18.4,-2.2);x.moveTo(3,-1.6);x.lineTo(3,1);x.moveTo(13,-1.6);x.lineTo(13,1);x.moveTo(15,-4.5);x.lineTo(23,-6.4);x.moveTo(29,-6.4);x.lineTo(36,-6.4);x.stroke();
for(const o of[20,33]){const k=sin(t*16+o)*1.6;x.fillStyle='#c98d55';x.strokeStyle='#c98d55';x.lineWidth=1;x.beginPath();x.ellipse(o+5,-6,4.2,2,0,0,7);x.ellipse(o+10.2,-9.4,1.8,1.15,-.3,0,7);x.fill();x.beginPath();
x.moveTo(o+8,-7);x.lineTo(o+9.6,-9);x.moveTo(o+2,-5);x.lineTo(o+1-k,-.3);x.moveTo(o+3,-5);x.lineTo(o+3+k,-.3);x.moveTo(o+7,-5);x.lineTo(o+8+k,-.3);x.moveTo(o+8,-5);x.lineTo(o+7-k,-.3);x.stroke();
x.strokeStyle='#f7d08a';x.lineWidth=.8;x.beginPath();x.moveTo(o+9.6,-10.2);x.lineTo(o+8,-13.6);x.moveTo(o+9,-12);x.lineTo(o+6.8,-12.8);x.moveTo(o+10.4,-10.4);x.lineTo(o+11,-13.6);x.moveTo(o+10.8,-12.3);x.lineTo(o+12.4,-12.9);x.stroke();
x.fillStyle='#d8302a';x.fillRect(o+3,-7.6,4,1)}
x.fillStyle='#ff3b2a';x.beginPath();x.arc(44.6,-8.8,.9,0,7);x.fill();x.globalCompositeOperation='lighter';x.globalAlpha=.7+.3*sin(t*5);x.drawImage(RN,40.6,-12.8,8,8);x.restore()}
function draw(dt){x.setTransform(D,0,0,D,0,0);x.globalCompositeOperation='source-over';x.globalAlpha=1;x.drawImage(bg,0,0,W,H);
x.globalCompositeOperation='lighter';
for(const o of Z){o.x+=o.v*dt;if(o.x<-40)o.x=W+30;if(o.x>W+40)o.x=-30;x.globalAlpha=o.a*(.7+.3*sin(t*.8+o.p));x.drawImage(BK,o.x-o.r,o.y-o.r,o.r*2,o.r*2)}
for(const o of Wn){const a=Math.min(1,.62+.22*sin(t*o.f+o.p)+.12*sin(t*7.3*o.f+o.p*3));x.globalAlpha=a*.4;x.drawImage(WG,o.x-3,o.y-3,o.w+6,o.h+6);x.globalAlpha=a;x.fillStyle=o.c;x.fillRect(o.x,o.y,o.w,o.h)}
x.globalCompositeOperation='source-over';x.fillStyle='#fff';x.strokeStyle='rgba(255,255,255,.95)';x.lineWidth=.7;
for(const o of F){o.y+=o.v*dt;o.x+=sin(t*.9+o.p)*o.w*dt;if(o.y>H+4)snow(o,1);x.globalAlpha=o.a;
 if(o.k&&(o.y<ty-9||o.y>ty+9)){const r=2.6,a=t*.6+o.p;x.beginPath();for(let i=0;i<3;i++){const ca=cos(a+i*PI/3)*r,sa=sin(a+i*PI/3)*r;x.moveTo(o.x-ca,o.y-sa);x.lineTo(o.x+ca,o.y+sa)}x.stroke()}
 else{const r=o.r*2.4;x.drawImage(SN,o.x-r,o.y-r,r*2,r*2)}}
x.globalAlpha=1;x.drawImage(vl,0,0,W,H);
/* Sterne */
for(const o of ST){const a=.55+.45*sin(t*o.f+o.p),r=o.r*(.85+.25*a);x.globalCompositeOperation='lighter';x.globalAlpha=a*.6;x.drawImage(G[1],o.x-r*2.4,o.y-r*2.4,r*4.8,r*4.8);
 x.globalCompositeOperation='source-over';x.globalAlpha=.75+.25*a;x.fillStyle='#ffe08a';star(x,o.x,o.y,r,sin(t*.3+o.p)*.25)}
x.globalCompositeOperation='lighter';
for(const o of K){o.l+=dt;if(o.l>o.d)spark(o);const a=sin(PI*o.l/o.d),s=o.s*a;x.globalAlpha=a*.9;x.fillStyle='#ffd889';x.fillRect(o.x-s,o.y-.4,s*2,.8);x.fillRect(o.x-.4,o.y-s,.8,s*2)}
for(const o of L){const w=.5+.5*sin(o.i*.62-t*4.2),b=.22+.78*w*w*w,g=(m?9:11)*(.6+.5*b);x.globalAlpha=b*.85;x.drawImage(G[o.k],o.x-g,o.y-g,g*2,g*2);x.globalAlpha=.55+.45*b;x.fillStyle=CORE[o.k];x.beginPath();x.ellipse(o.x,o.y,1.4,2,0,0,7);x.fill()}
/* Schlitten mit Glitzerspur */
const sp=m?66:104,len=52*ss;if(sx>W+len){sw-=dt;if(sw<0){sx=-len;sw=m?2.5:5}}else if(!R.matches)sx+=sp*dt;
const sy=sb-1.2-1.2*(1+sin(sx/90))/2;
if(sx>-len&&sx<W+len){for(const o of T)if(o.l<=0&&A()<dt*(m?20:34)){o.x=sx+A()*4;o.y=sy-3+A()*3;o.vx=-18+A()*14;o.vy=-4+A()*8;o.l=o.m=.8+A()*1.1;break}
x.globalAlpha=.55;x.drawImage(BK,sx-14,sy-32*ss/1.54,len+20,40*ss/1.54);x.globalAlpha=1;x.globalCompositeOperation='source-over';sleigh(sx,sy,ss);x.globalCompositeOperation='lighter'}
for(const o of T)if(o.l>0){o.l-=dt;o.vy+=14*dt;o.x+=o.vx*dt;o.y+=o.vy*dt;const a=o.l/o.m,s=1+a*1.5;if(o.y>ty-12)continue;x.globalAlpha=a;x.drawImage(G[(o.m*10|0)%2?1:3],o.x-s*2,o.y-s*2,s*4,s*4)}
x.globalAlpha=1;x.globalCompositeOperation='source-over'}
function loop(n){raf=0;if(!vis||document.hidden||R.matches)return;const dt=Math.min(.05,lt?(n-lt)/1e3:0);lt=n;t+=dt;draw(dt);raf=requestAnimationFrame(loop)}
function go(){if(!raf&&vis&&!document.hidden&&!R.matches&&W){lt=0;raf=requestAnimationFrame(loop)}}
new ResizeObserver(()=>{lay();if(W)draw(0);go()}).observe(S);
new IntersectionObserver(e=>{vis=e[0].isIntersecting;go()}).observe(S);document.addEventListener('visibilitychange',go);R.addEventListener('change',()=>{lay();if(W)draw(0);go()})})();

  };
  SAISON.winter = function () {

/* Saison-Banner Winter: Canvas-2D. Grosse Flocken und Eiskristalle, Polarlicht-Schleier, Mond, Sterne,
   Raureif am Rand, Schneehuegel mit verschneiten Tannen (bis 22 px) und Schneemann - grosse Motive nur neben dem Text */
(function(){
var bar=document.querySelector('.tp-tb--winter'),host=bar&&bar.querySelector('.tp-tb__saison');if(!host)return;
var cv=document.createElement('canvas'),c=cv.getContext('2d');if(!c)return;host.appendChild(cv);
var RM=matchMedia('(prefers-reduced-motion: reduce)'),M=Math,PI2=M.PI*2,sin=M.sin,cos=M.cos;
var W=0,H=0,D=1,mob=0,t0=18,t1=42,bg,fg,spr,kri,P=[],S=[],G=[],T=0,last=0,raf=0,vis=1,sh={l:0,n:3},sc,TX=[];
var st=window.__tpWi={n:0,ms:0};
var AU=[[95,240,180,8,3.5,.010,.35,0],[70,210,230,11,3,.015,-.28,2],[170,120,240,5,2.5,.007,.22,4]];
function off(w,h){var o=document.createElement('canvas');o.width=w;o.height=h;return o}
function R(a,b){return a+M.random()*(b-a)}
function rnd(s){return function(){s=(s*16807)%2147483647;return s/2147483647}}
/* weicher Flocken-Sprite */
spr=off(32,32);(function(g){var r=g.createRadialGradient(16,16,0,16,16,16);r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(.4,'rgba(245,250,255,.85)');r.addColorStop(1,'rgba(220,235,255,0)');g.fillStyle=r;g.fillRect(0,0,32,32)})(spr.getContext('2d'));
/* Eiskristall-Sprite: sechs Arme mit Seitenaesten */
kri=off(64,64);(function(g){g.translate(32,32);g.strokeStyle='#f4faff';g.lineCap='round';g.shadowColor='rgba(190,230,255,.9)';g.shadowBlur=4;
 for(var i=0;i<6;i++){g.save();g.rotate(i*M.PI/3);g.lineWidth=3;g.beginPath();g.moveTo(0,0);g.lineTo(0,-27);g.stroke();g.lineWidth=2.4;
  [[-11,7],[-19,5]].forEach(function(q){g.beginPath();g.moveTo(-q[1],q[0]-q[1]);g.lineTo(0,q[0]);g.lineTo(q[1],q[0]-q[1]);g.stroke()});g.restore()}
 g.fillStyle='#fff';g.beginPath();g.arc(0,0,3.5,0,PI2);g.fill()})(kri.getContext('2d'));
var TB=0;function textZones(){TX=[];TB=0;var b=bar.getBoundingClientRect();bar.querySelectorAll('.tp-tb__item,.tp-tb__tel').forEach(function(e){var q=e.getBoundingClientRect();if(q.width){TX.push([q.left-b.left-10,q.right-b.left+10]);TB=M.max(TB,q.bottom-b.top)}})}
function frei(x,w){if(x-w<2||x+w>W-2)return false;for(var i=0;i<TX.length;i++)if(x+w>TX[i][0]&&x-w<TX[i][1])return false;return true}
function gy(x,hb){return hb+2.5*sin(x*.009+1)+1.25*sin(x*.0207+2)}
function tanne(g,x,b,h){var w=h*.82,i,ty,tw,y2;g.fillStyle='#3a2618';g.fillRect(x-h*.05,b-h*.12,h*.1,h*.14);
 for(i=0;i<3;i++){ty=b-h+i*h*.27;tw=w*(.5+i*.25);y2=ty+h*.42;
  g.fillStyle=['#14402f','#0f3526','#0b2b1f'][i];g.beginPath();g.moveTo(x,ty);g.lineTo(x+tw/2,y2);g.lineTo(x-tw/2,y2);g.fill();
  /* Schneelast: Kappe oben plus Wulst an der Kante */
  g.fillStyle='#f2f8ff';g.beginPath();g.moveTo(x,ty-.3);var k=.48,cx=tw/2*k,cy=ty+h*.42*k;g.lineTo(x+cx,cy);
  g.quadraticCurveTo(x+cx*.5,cy-h*.03,x+cx*.2,cy+h*.04);g.quadraticCurveTo(x,cy-h*.04,x-cx*.3,cy+h*.035);g.quadraticCurveTo(x-cx*.7,cy+h*.01,x-cx,cy);g.closePath();g.fill();
  g.strokeStyle='rgba(242,248,255,.95)';g.lineWidth=M.max(1,h*.06);g.lineCap='round';g.beginPath();g.moveTo(x-tw/2+.6,y2-.5);g.quadraticCurveTo(x,y2+.6,x+tw/2-.6,y2-.5);g.stroke()}}
function schneemann(g,x,b,s){var r1=5*s,r2=3.7*s,r3=2.7*s,y1=b-r1+1,y2=y1-r1-r2+1.4*s,y3=y2-r2-r3+1*s;
 g.lineCap='round';g.strokeStyle='#5a3a22';g.lineWidth=.9*s;g.beginPath();g.moveTo(x-r2*.8,y2);g.lineTo(x-r2*2,y2-3*s);g.moveTo(x-r2*1.6,y2-2.2*s);g.lineTo(x-r2*1.8,y2-3.8*s);g.moveTo(x+r2*.8,y2);g.lineTo(x+r2*2,y2-2.4*s);g.stroke();
 [[y1,r1],[y2,r2],[y3,r3]].forEach(function(q){var l=g.createRadialGradient(x-q[1]*.35,q[0]-q[1]*.4,q[1]*.1,x,q[0],q[1]);l.addColorStop(0,'#ffffff');l.addColorStop(1,'#bcd0e6');g.fillStyle=l;g.beginPath();g.arc(x,q[0],q[1],0,PI2);g.fill()});
 g.fillStyle='#c23b22';g.fillRect(x-r3*1.05,y3+r3*.55,r3*2.1,1.3*s);g.fillRect(x+r3*.3,y3+r3*.55,1.2*s,3*s);
 g.fillStyle='#14171c';g.fillRect(x-r3*1.15,y3-r3*.75,r3*2.3,.9*s);g.fillRect(x-r3*.75,y3-r3*.75-3.2*s,r3*1.5,3.3*s);
 g.beginPath();g.arc(x-r3*.38,y3-r3*.15,.45*s,0,PI2);g.arc(x+r3*.38,y3-r3*.15,.45*s,0,PI2);g.fill();
 g.beginPath();g.arc(x,y2-r2*.3,.45*s,0,PI2);g.arc(x,y2+r2*.25,.45*s,0,PI2);g.fill();
 g.fillStyle='#e8731f';g.beginPath();g.moveTo(x,y3+r3*.05);g.lineTo(x+3.4*s,y3+r3*.25);g.lineTo(x,y3+r3*.42);g.fill()}
function raureif(g,r){/* Eisnadeln am oberen Rand und dichter in den Ecken */
 g.strokeStyle='rgba(225,242,255,.55)';g.lineCap='round';
 function ast(x,y,a,l,d){if(d>3||l<1)return;var x2=x+cos(a)*l,y2=y+sin(a)*l;g.lineWidth=M.max(.4,1.1-d*.25);g.beginPath();g.moveTo(x,y);g.lineTo(x2,y2);g.stroke();
  ast(x2,y2,a+1.05,l*.45,d+1);ast(x2,y2,a-1.05,l*.45,d+1);if(d<1)ast(x2,y2,a+(r()-.5)*.3,l*.7,d+1)}
 for(var x=2;x<W;x+=R(7,16)){var ek=M.min(x,W-x)<(mob?40:110),l=ek?R(4,8)*(1-M.min(x,W-x)/(mob?60:160)):R(1.5,3);ast(x,0,M.PI/2+(r()-.5)*.9,l,ek?0:2)}
 [[0,1],[W,-1]].forEach(function(q){for(var y=4;y<H*.8;y+=R(5,9))ast(q[0],y,(q[1]>0?0:M.PI)+(r()-.5)*.8,R(3,6.5)*(1-y/H),0)});
 var l=g.createLinearGradient(0,0,0,7);l.addColorStop(0,'rgba(220,240,255,.28)');l.addColorStop(1,'rgba(220,240,255,0)');g.fillStyle=l;g.fillRect(0,0,W,7)}
function build(){
 textZones();
 bg=off(W*D,H*D);var g=bg.getContext('2d'),x,y,i,r=rnd(11);g.scale(D,D);
 var l=g.createLinearGradient(0,0,0,H);l.addColorStop(0,'#050d1c');l.addColorStop(.5,'#0b1a31');l.addColorStop(.75,'#16304f');l.addColorStop(1,'#3a628c');g.fillStyle=l;g.fillRect(0,0,W,H);
 /* Mond in freier Zone */
 var mx=mob?W-22:W*.9;for(i=0;i<40&&!frei(mx,14);i++)mx-=15;y=12;
 l=g.createRadialGradient(mx,y,3,mx,y,30);l.addColorStop(0,'rgba(243,234,210,.45)');l.addColorStop(1,'rgba(243,234,210,0)');g.fillStyle=l;g.fillRect(mx-30,0,60,44);
 g.fillStyle='#f6eed8';g.beginPath();g.arc(mx,y,7.5,0,PI2);g.fill();g.fillStyle='rgba(11,26,49,.9)';g.beginPath();g.arc(mx+3.6,y-2,6.4,0,PI2);g.fill();
 raureif(g,r);
 /* Vordergrund: Huegel, Tannen, Schneemann */
 fg=off(W*D,H*D);g=fg.getContext('2d');g.scale(D,D);var hb=H-8;r=rnd(7);
 function hill(b,a,k,ph,c1,c2){g.beginPath();g.moveTo(0,H);for(x=0;x<=W+8;x+=8)g.lineTo(x,b+a*sin(x*k+ph)+a*.5*sin(x*k*2.3+ph*2));g.lineTo(W,H);var q=g.createLinearGradient(0,b-a,0,H);q.addColorStop(0,c1);q.addColorStop(1,c2);g.fillStyle=q;g.fill()}
 hill(hb,2.5,.009,1,'#8fb0d4','#4a6c92');
 var hmax=mob?18:22,small=M.max(4,hb+2-(TB||t1)-1),sm=[];
 /* Schneemann: erste freie Stelle von links bzw. rechts */
 var sx=-1,ss=mob?.8:1.3;for(x=W*(mob?.75:.06);x<W-10;x+=6)if(frei(x,12*ss)){sx=x;break}
 if(sx<0)for(x=W-14;x>10;x-=6)if(frei(x,12*ss)){sx=x;break}
 for(x=R(3,12);x<W;){var x0=x,b=gy(x,hb)+2,big=frei(x,hmax*.45),h;x+=big?(r()<.45?R(8,12):R(16,30)):(r()<.4?R(7,11):R(20,60));
  if(sx>0&&M.abs(x0-sx)<14*ss)continue;
  h=big?hmax*(.6+r()*.4):small*(.75+r()*.25);if(h<(mob?5:9))continue;tanne(g,x0,b,h)}
 hill(H-4,1.8,.013,3,'#f0f7ff','#b4cbe3');
 if(sx>0)schneemann(g,sx,gy(sx,H-4)+1,ss);
 G.length=0;for(i=0;i<(mob?8:22);i++){x=R(0,W);G.push({x:x,y:H-R(1,3.5),p:R(0,6.3),s:R(1.2,3)})}
 sc=c.createLinearGradient(0,t0-8,0,t1+8);sc.addColorStop(0,'rgba(4,10,22,0)');sc.addColorStop(.3,'rgba(4,10,22,.5)');sc.addColorStop(.7,'rgba(4,10,22,.5)');sc.addColorStop(1,'rgba(4,10,22,0)');
}
function init(){
 /* Partikel: 3 Schneetiefen + Eiskristalle; Desktop 140, Handy 60 (inkl. Sterne/Glitzer nicht mitgezaehlt) */
 var n=mob?[18,16,10,4]:[44,38,24,10],k=0,z,i,p,ns=mob?12:28;
 for(z=0;z<4;z++)for(i=0;i<n[z];i++){p=P[k]||(P[k]={});k++;p.z=z;p.x=R(0,W);p.y=R(-6,H);
  p.r=[1.1,1.8,2.9,0][z]+R(0,.8);p.v=[8,14,24,11][z]*R(.8,1.25);p.f=R(.6,1.6);p.p=R(0,6.3);p.a=[.55,.8,1,.95][z];
  if(z==3){p.r=R(mob?4.5:5.5,mob?6.5:8);p.w=R(-.8,.8)}}
 P.length=k;for(i=0;i<ns;i++){p=S[i]||(S[i]={});p.x=R(0,W);p.y=R(1.5,mob?12:15);p.r=R(.5,1.2);p.p=R(0,6.3);p.s=R(.8,2.6)}S.length=ns;
}
function size(){
 var w=bar.clientWidth,h=bar.clientHeight;if(!w||!h||(w==W&&h==H))return;W=w;H=h;D=M.min(2,devicePixelRatio||1);mob=MOB();
 t0=mob?15:18;t1=mob?35:42;cv.width=W*D;cv.height=H*D;build();init();if(!raf)draw(0)}
function imText(x,y,r){if(y+r<t0-2||y-r>t1+2)return false;for(var i=0;i<TX.length;i++)if(x+r>TX[i][0]&&x-r<TX[i][1])return true;return false}
function draw(dt){
 var s0=performance.now();T+=dt;c.setTransform(D,0,0,D,0,0);c.globalCompositeOperation='source-over';c.globalAlpha=1;c.drawImage(bg,0,0,W,H);
 var i,j,p,a,x,y,g;c.globalCompositeOperation='lighter';c.lineCap='round';c.lineJoin='round';
 /* Polarlicht: heller, breiter Schleier mit Vorhangfalten */
 for(i=0;i<3;i++){var A=AU[i];c.beginPath();for(x=-20;x<=W+20;x+=mob?12:20){y=A[3]+A[4]*sin(x*A[5]+T*A[6]+A[7])+2*sin(x*A[5]*2.7-T*.21+i);x<-19?c.moveTo(x,y):c.lineTo(x,y)}
  g=c.createLinearGradient(0,0,W,0);for(j=0;j<7;j++){a=.5+.5*sin(T*.35+j*1.7+i*2.1+A[7]);g.addColorStop(j/6,'rgba('+A[0]+','+A[1]+','+A[2]+','+(.15+a*a*.85).toFixed(3)+')')}
  c.strokeStyle=g;c.globalAlpha=.14;c.lineWidth=28;c.stroke();c.globalAlpha=.22;c.lineWidth=14;c.stroke();c.globalAlpha=.42;c.lineWidth=5;c.stroke();c.globalAlpha=.6;c.lineWidth=1.6;c.stroke()}
 for(i=0;i<S.length;i++){p=S[i];a=.5+.5*sin(T*p.s+p.p);c.globalAlpha=.25+.75*a*a*a;
  if(p.r>1){x=p.r*5;c.drawImage(spr,p.x-x/2,p.y-x/2,x,x)}else{c.fillStyle='#dbe8ff';c.fillRect(p.x,p.y,p.r,p.r)}}
 if(T>sh.n){sh.n=T+R(6,11);sh.l=1;sh.x=R(W*.1,W*.7);sh.y=R(1.5,4);sh.vx=R(240,320)*(mob?.6:1);sh.vy=R(8,12)}
 if(sh.l>0){sh.l-=dt/.9;sh.x+=sh.vx*dt;sh.y+=sh.vy*dt;a=M.min(1,sh.l*2.5);x=sh.vx*.14;y=sh.vy*.14;
  g=c.createLinearGradient(sh.x,sh.y,sh.x-x,sh.y-y);g.addColorStop(0,'rgba(255,255,255,'+a+')');g.addColorStop(1,'rgba(180,220,255,0)');
  c.globalAlpha=1;c.strokeStyle=g;c.lineWidth=1.2;c.beginPath();c.moveTo(sh.x,sh.y);c.lineTo(sh.x-x,sh.y-y);c.stroke();c.globalAlpha=a;c.drawImage(spr,sh.x-3,sh.y-3,6,6)}
 c.globalCompositeOperation='source-over';c.globalAlpha=1;c.fillStyle=sc;c.fillRect(0,t0-8,W,t1-t0+16);
 var wd=7*sin(T*.23)+5*sin(T*.071+1),fgd=0;
 for(i=0;i<P.length;i++){p=P[i];if(!fgd&&p.z>=2){fgd=1;c.globalAlpha=1;c.drawImage(fg,0,0,W,H);
   for(j=0;j<G.length;j++){var q=G[j];a=.5+.5*sin(T*q.s+q.p);a=a*a*a*a;if(a>.05){c.globalAlpha=a;x=4+a*4;c.drawImage(spr,q.x-x/2,q.y-x/2,x,x)}}}
  p.y+=p.v*dt;p.x+=(wd*(.5+.4*p.z)+sin(T*p.f+p.p)*(3+3*p.z))*dt;
  if(p.y>H+p.r+2){p.y=-p.r-2;p.x=R(0,W)}if(p.x>W+8)p.x-=W+16;else if(p.x<-8)p.x+=W+16;
  a=p.a*(imText(p.x,p.y,p.r)?(p.z==3?.22:.3):1);c.globalAlpha=a;
  if(p.z==3){x=p.r*2;var ro=T*p.w+p.p,co=cos(ro)*D,si=sin(ro)*D;c.setTransform(co,si,-si,co,p.x*D,p.y*D);c.drawImage(kri,-x/2,-x/2,x,x);c.setTransform(D,0,0,D,0,0)}
  else{x=p.r*2.6;c.drawImage(spr,p.x-x/2,p.y-x/2,x,x)}}
 c.globalAlpha=1;st.n++;st.ms+=performance.now()-s0}
function loop(n){raf=requestAnimationFrame(loop);var dt=last?M.min(.05,(n-last)/1e3):0;last=n;draw(dt)}
function run(){var on=vis&&!document.hidden&&!RM.matches;if(on&&!raf){last=0;raf=requestAnimationFrame(loop)}else if(!on&&raf){cancelAnimationFrame(raf);raf=0}}
if(window.ResizeObserver)new ResizeObserver(function(){W=0;size()}).observe(bar);else addEventListener('resize',function(){W=0;size()});
if(window.IntersectionObserver)new IntersectionObserver(function(e){vis=e[e.length-1].isIntersecting;run()}).observe(bar);
document.addEventListener('visibilitychange',run);RM.addEventListener&&RM.addEventListener('change',function(){run();if(!raf)draw(0)});
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){W=0;size()});
size();run();
})();


  };
  SAISON.valentin = function () {

/* Saison-Banner Valentin: Canvas-2D, Herzgirlande mit pendelnden Herzen, aufsteigende Herzen in 3 Tiefen,
   Bokeh, Funkeln, Rosenstrauss und grosses Herz mit Pfeil in den freien Seiten, Amor-Pfeil quer */
(function(){
var bar=document.querySelector('.tp-tb--valentin'),host=bar&&bar.querySelector('.tp-tb__saison');if(!host)return;
var cv=document.createElement('canvas'),c=cv.getContext('2d');if(!c)return;host.appendChild(cv);
var RM=matchMedia('(prefers-reduced-motion: reduce)'),M=Math,PI=M.PI,PI2=PI*2,sin=M.sin,cos=M.cos;
var W=0,H=0,D=1,mob=0,t0=18,t1=42,L=0,Rr=0,bg,fg,HS=[],spr,ros,P=[],B=[],S=[],G=[],pins=[],T=0,last=0,raf=0,vis=1,ar={l:0,n:2.5},sc,bh=null;
function off(w,h){var o=document.createElement('canvas');o.width=w;o.height=h;return o}
function R(a,b){return a+M.random()*(b-a)}
function rnd(s){return function(){s=(s*16807)%2147483647;return s/2147483647}}
function hp(g,x,y,s){/* Herz, Breite s, Mitte x, oben y */g.beginPath();g.moveTo(x,y+s*.28);g.bezierCurveTo(x,y,x-s*.5,y,x-s*.5,y+s*.3);g.bezierCurveTo(x-s*.5,y+s*.58,x-s*.1,y+s*.72,x,y+s*.92);g.bezierCurveTo(x+s*.1,y+s*.72,x+s*.5,y+s*.58,x+s*.5,y+s*.3);g.bezierCurveTo(x+s*.5,y,x,y,x,y+s*.28);g.closePath()}
/* Herz-Sprites: rot, rose, hellrosa, gold */
[['#ff4d6d','#b3123a'],['#ff8fab','#d6336c'],['#ffd1dc','#f48fb1'],['#ffe08a','#d99a1f']].forEach(function(k){var o=off(64,64),g=o.getContext('2d'),r=g.createRadialGradient(24,20,2,32,32,34);r.addColorStop(0,k[0]);r.addColorStop(1,k[1]);hp(g,32,4,58);g.fillStyle=r;g.fill();
 g.fillStyle='rgba(255,255,255,.55)';g.beginPath();g.ellipse(19,17,6,3.5,-.6,0,PI2);g.fill();HS.push(o)});
spr=off(32,32);(function(g){var r=g.createRadialGradient(16,16,0,16,16,16);r.addColorStop(0,'rgba(255,240,245,1)');r.addColorStop(.35,'rgba(255,190,210,.75)');r.addColorStop(1,'rgba(255,150,190,0)');g.fillStyle=r;g.fillRect(0,0,32,32)})(spr.getContext('2d'));
/* Rose von oben: Bluetenkopf mit gewundenen Blaettern */
ros=off(64,64);(function(g){var r=g.createRadialGradient(30,28,2,32,32,30);r.addColorStop(0,'#ff3b5c');r.addColorStop(.6,'#c3112f');r.addColorStop(1,'#7a0820');
 for(var k=0;k<5;k++){var a=k*PI2/5+.3;g.fillStyle=r;g.beginPath();g.ellipse(32+cos(a)*13,32+sin(a)*13,15,12,a,0,PI2);g.fill()}
 g.fillStyle=r;g.beginPath();g.arc(32,32,19,0,PI2);g.fill();g.lineCap='round';
 for(k=0;k<7;k++){var rr=17-k*2.3,s=k*1.7;g.strokeStyle='rgba(80,0,18,.85)';g.lineWidth=2.2;g.beginPath();g.arc(32+k*.3,32-k*.2,rr,s,s+PI*1.25);g.stroke();
  g.strokeStyle='rgba(255,140,160,.55)';g.lineWidth=1;g.beginPath();g.arc(32+k*.3,31-k*.2,rr-1.2,s+.2,s+PI*.8);g.stroke()}})(ros.getContext('2d'));
function leaf(g,x,y,l,a){g.save();g.translate(x,y);g.rotate(a);var q=g.createLinearGradient(0,0,l,0);q.addColorStop(0,'#1f6b3a');q.addColorStop(1,'#3f9a55');g.fillStyle=q;g.beginPath();g.moveTo(0,0);g.quadraticCurveTo(l*.5,-l*.42,l,0);g.quadraticCurveTo(l*.5,l*.42,0,0);g.fill();g.strokeStyle='rgba(10,50,25,.7)';g.lineWidth=.7;g.beginPath();g.moveTo(1,0);g.lineTo(l*.85,0);g.stroke();g.restore()}
function rose(g,x,y,s){g.drawImage(ros,x-s/2,y-s/2,s,s)}
function zones(){var b=bar.getBoundingClientRect(),l=1e9,r=-1e9;[].forEach.call(bar.querySelectorAll('.tp-tb__item,.tp-tb__tel'),function(e){var q=e.getBoundingClientRect();if(q.width&&q.right-b.left<W+1){l=M.min(l,q.left-b.left);r=M.max(r,q.right-b.left)}});L=l>W?0:l;Rr=r<0?W:M.min(W,r)}
function build(){
 bg=off(W*D,H*D);var g=bg.getContext('2d'),x,y,i,l;g.scale(D,D);
 l=g.createLinearGradient(0,0,0,H);l.addColorStop(0,'#2a0a17');l.addColorStop(.55,'#4a1025');l.addColorStop(1,'#7a1d3c');g.fillStyle=l;g.fillRect(0,0,W,H);
 [[.5,1.15,.55,'rgba(255,90,130,.35)'],[.08,.5,.25,'rgba(255,120,150,.28)'],[.92,.5,.25,'rgba(255,120,150,.28)']].forEach(function(q){var cx=W*q[0],cy=H*q[1],rr=M.max(W*q[2],60);l=g.createRadialGradient(cx,cy,0,cx,cy,rr);l.addColorStop(0,q[3]);l.addColorStop(1,'rgba(255,90,130,0)');g.fillStyle=l;g.fillRect(0,0,W,H)});
 /* Herzmuster als feine Tapete im Hintergrund */
 var r=rnd(11);g.globalAlpha=.07;for(i=0;i<(mob?14:40);i++){x=r()*W;y=r()*H;var s=6+r()*8;g.save();g.translate(x,y);g.rotate((r()-.5)*.8);hp(g,0,-s/2,s);g.fillStyle='#ffc2d4';g.fill();g.restore()}g.globalAlpha=1;
 fg=off(W*D,H*D);g=fg.getContext('2d');g.scale(D,D);
 var lz=L-10,rz=W-Rr-10;bh=null;
 if(!mob&&lz>70){/* Rosenstrauss links */var cx=M.min(lz*.5,90),by=H;
  leaf(g,cx-30,by-9,22,PI+.35);leaf(g,cx+30,by-10,22,-.4);leaf(g,cx-12,by-24,18,-2.3);leaf(g,cx+14,by-25,17,-.9);leaf(g,cx-38,by-22,16,-2.7);leaf(g,cx+40,by-24,16,-.3);
  rose(g,cx-22,by-14,30);rose(g,cx+22,by-15,30);rose(g,cx,by-30,34);rose(g,cx-40,by-32,22);rose(g,cx+42,by-34,22);
  g.globalAlpha=.9;for(i=0;i<3;i++){hp(g,cx-60+i*58,by-50+(i%2)*4,7);g.fillStyle='#ffd1dc';g.fill()}g.globalAlpha=1}
 if(!mob&&rz>70){bh={x:W-M.min(rz*.5,90),y:H*.5,s:M.min(44,rz*.5)};if(rz>130){leaf(g,bh.x-58,H-6,16,PI+.4);leaf(g,bh.x-36,H-8,15,-.5);rose(g,bh.x-48,H-9,22);rose(g,bh.x-30,H-3,15)}}
 if(mob){/* Handy: kleine Rosen in den unteren Ecken unter der Textzeile */
  leaf(g,4,H-5,15,-.4);leaf(g,W-4,H-5,15,PI+.4);leaf(g,40,H-3,12,-.2);leaf(g,W-40,H-3,12,PI+.2);rose(g,14,H-5,19);rose(g,W-14,H-5,19);rose(g,31,H-2,14);rose(g,W-31,H-2,14)}
 sc=c.createLinearGradient(0,t0-8,0,t1+8);sc.addColorStop(0,'rgba(30,4,14,0)');sc.addColorStop(.3,'rgba(30,4,14,.45)');sc.addColorStop(.7,'rgba(30,4,14,.45)');sc.addColorStop(1,'rgba(30,4,14,0)');
}
function init(){
 var n=mob?[10,8,6]:[26,20,12],k=0,z,i,p,nb=mob?6:14,ns=mob?10:22,gap=mob?120:200,sz;
 for(z=0;z<3;z++)for(i=0;i<n[z];i++){p=P[k]||(P[k]={});k++;p.z=z;p.x=R(0,W);p.y=R(0,H+10);p.s=[4,6.5,mob?8:10][z]*R(.85,1.2);p.v=[6,11,17][z]*R(.8,1.25);p.f=R(.6,1.4);p.p=R(0,6.3);p.a=[.45,.75,1][z];p.c=z==0?2:(M.random()<.6?0:1)}
 P.length=k;
 for(i=0;i<nb;i++){p=B[i]||(B[i]={});p.x=R(0,W);p.y=R(0,H);p.r=R(5,mob?11:17);p.vx=R(-4,4);p.p=R(0,6.3);p.a=R(.1,.22)}B.length=nb;
 for(i=0;i<ns;i++){p=S[i]||(S[i]={});p.x=R(0,W);p.y=M.random()<.5?R(2,t0-2):R(t1+2,H-2);p.r=R(2,mob?3.5:4.5);p.p=R(0,6.3);p.s=R(1,3)}S.length=ns;
 /* Girlande: Aufhaengepunkte, je Bogen pendelnde Herzen */
 pins.length=0;var nP=M.max(2,M.round(W/gap)+1);for(i=0;i<nP;i++)pins.push(i*W/(nP-1));
 k=0;for(i=0;i<nP-1;i++){var cnt=mob?2:3;for(z=0;z<cnt;z++){p=G[k]||(G[k]={});k++;p.i=i;p.u=(z+1)/(cnt+1);p.c=(i+z)%3==2?3:(z%2);var xm=pins[i]+(pins[i+1]-pins[i])*p.u,side=!mob&&(xm<L-8||xm>Rr+8),hide=bh&&M.abs(xm-bh.x)<bh.s*1.2;
  sz=mob?9.5:(side?15:10);p.hid=hide;p.s=sz*R(.92,1.08);p.th=mob?2:(side?4:3);p.f=R(1.2,1.8);p.p=R(0,6.3)}}G.length=k;
}
function size(){
 var w=bar.clientWidth,h=bar.clientHeight;if(!w||!h||(w==W&&h==H))return;W=w;H=h;D=M.min(2,devicePixelRatio||1);mob=MOB();
 t0=mob?15:18;t1=mob?35:42;cv.width=W*D;cv.height=H*D;zones();build();init();if(!raf)draw(0)}
function band(y){return y>t0-2&&y<t1+2?.28:1}
function sag(i,u,wv){var a=pins[i],b=pins[i+1];return [a+(b-a)*u,1.5+(mob?4:6)*4*u*(1-u)+wv*4*u*(1-u)]}
function heart(x,y,s,c2,rot){if(rot){c.save();c.translate(x,y);c.rotate(rot);c.drawImage(HS[c2],-s/2,-s/2,s,s);c.restore()}else c.drawImage(HS[c2],x-s/2,y-s/2,s,s)}
function arrow(x,y,len,ang,a){c.save();c.translate(x,y);c.rotate(ang);c.globalAlpha=a;c.lineCap='round';
 c.strokeStyle='#f6e2b8';c.lineWidth=mob?1.4:1.8;c.beginPath();c.moveTo(-len,0);c.lineTo(-2,0);c.stroke();
 c.fillStyle="#ffd27a";c.beginPath();c.moveTo(4,0);c.lineTo(-4,-3.4);c.lineTo(-2.5,0);c.lineTo(-4,3.4);c.closePath();c.fill();
 c.fillStyle='#ff8fab';for(var k=0;k<3;k++){var fx=-len+k*3;c.beginPath();c.moveTo(fx+4,0);c.lineTo(fx,-4);c.lineTo(fx-2,-4);c.lineTo(fx+1.5,0);c.lineTo(fx-2,4);c.lineTo(fx,4);c.closePath();c.fill()}
 c.restore()}
function draw(dt){
 T+=dt;c.setTransform(D,0,0,D,0,0);c.globalCompositeOperation='source-over';c.globalAlpha=1;c.drawImage(bg,0,0,W,H);
 var i,p,a,x,y,s,q;
 /* Bokeh */
 c.globalCompositeOperation='lighter';
 for(i=0;i<B.length;i++){p=B[i];p.x+=p.vx*dt;if(p.x>W+20)p.x=-20;else if(p.x<-20)p.x=W+20;a=p.a*(.6+.4*sin(T*.7+p.p));c.globalAlpha=a*band(p.y);s=p.r*2;c.drawImage(spr,p.x-s/2,p.y-s/2,s,s)}
 /* Funkeln: Vierstrahl-Sterne */
 c.fillStyle='#fff3f7';
 for(i=0;i<S.length;i++){p=S[i];a=.5+.5*sin(T*p.s+p.p);a=a*a*a;if(a<.05)continue;c.globalAlpha=a;s=p.r*(.6+.4*a);
  c.beginPath();c.moveTo(p.x,p.y-s);c.quadraticCurveTo(p.x,p.y,p.x+s,p.y);c.quadraticCurveTo(p.x,p.y,p.x,p.y+s);c.quadraticCurveTo(p.x,p.y,p.x-s,p.y);c.quadraticCurveTo(p.x,p.y,p.x,p.y-s);c.fill()}
 c.globalCompositeOperation='source-over';
 /* hintere Herzen */
 var wd=4*sin(T*.3);
 for(i=0;i<P.length;i++){p=P[i];if(p.z==2)break;step(p,dt,wd);c.globalAlpha=p.a*band(p.y);heart(p.x,p.y,p.s,p.c,.3*sin(T*p.f+p.p))}
 c.globalAlpha=1;c.fillStyle=sc;c.fillRect(0,t0-8,W,t1-t0+16);
 c.drawImage(fg,0,0,W,H);
 /* grosses Herz mit Pfeil rechts, schlaegt */
 if(bh){var bt=(T*1.1)%1,beat=1+.09*M.max(0,sin(bt*PI2*2))*(bt<.5?1:0);s=bh.s*beat;
  q=c.createRadialGradient(bh.x,bh.y,0,bh.x,bh.y,s*1.1);q.addColorStop(0,'rgba(255,110,150,.45)');q.addColorStop(1,'rgba(255,110,150,0)');c.fillStyle=q;c.fillRect(bh.x-s*1.1,bh.y-s*1.1,s*2.2,s*2.2);
  var ax=cos(PI+.25),ay=sin(PI+.25),tx=bh.x+ax*s*.95,ty=bh.y+s*.3+ay*s*.95;
  arrow(tx,ty,s*1.7,PI+.25,1);heart(bh.x,bh.y+s*.05,s,0,0);
  c.save();c.translate(tx,ty);c.rotate(PI+.25);c.strokeStyle='#f6e2b8';c.lineWidth=1.8;c.lineCap='round';c.beginPath();c.moveTo(-2,0);c.lineTo(-s*.42,0);c.stroke();c.fillStyle='#ffd27a';c.beginPath();c.moveTo(5,0);c.lineTo(-5,-4.5);c.lineTo(-3,0);c.lineTo(-5,4.5);c.closePath();c.fill();c.restore()}
 /* Girlande */
 var wv=.8*sin(T*.9);c.globalAlpha=1;c.strokeStyle='rgba(255,215,140,.85)';c.lineWidth=1;c.beginPath();
 for(i=0;i<pins.length-1;i++){q=sag(i,.5,wv);c.moveTo(pins[i],1.5);c.quadraticCurveTo(q[0],2*q[1]-1.5,pins[i+1],1.5)}c.stroke();
 c.fillStyle='#ffd27a';for(i=0;i<pins.length;i++){c.beginPath();c.arc(pins[i],1.8,1.6,0,PI2);c.fill()}
 for(i=0;i<G.length;i++){p=G[i];if(p.hid)continue;q=sag(p.i,p.u,wv);a=.28*sin(T*p.f+p.p);c.save();c.translate(q[0],q[1]);c.rotate(a);
  c.strokeStyle='rgba(255,215,140,.8)';c.lineWidth=.8;c.beginPath();c.moveTo(0,0);c.lineTo(0,p.th);c.stroke();c.drawImage(HS[p.c],-p.s/2,p.th-1,p.s,p.s);c.restore()}
 /* vordere Herzen */
 for(i=0;i<P.length;i++){p=P[i];if(p.z<2)continue;step(p,dt,wd);c.globalAlpha=p.a*band(p.y);heart(p.x,p.y,p.s,p.c,.3*sin(T*p.f+p.p))}
 /* Amor-Pfeil quer unter der Textzeile */
 if(T>ar.n){ar.n=T+R(5,8);ar.l=1;ar.d=M.random()<.5?1:-1;ar.x=ar.d>0?-40:W+40;ar.y=mob?H-6:H-8;ar.v=(mob?230:420)*ar.d}
 if(ar.l>0){ar.x+=ar.v*dt;y=ar.y+1.5*sin(ar.x*.02);if(ar.x>W+60||ar.x<-60)ar.l=0;
  c.globalCompositeOperation='lighter';for(i=1;i<6;i++){c.globalAlpha=.35-i*.06;c.drawImage(spr,ar.x-ar.d*i*9-3,y-3,6,6)}c.globalCompositeOperation='source-over';
  arrow(ar.x,y,mob?28:54,ar.d>0?0:PI,1)}
 c.globalAlpha=1}
function step(p,dt,wd){p.y-=p.v*dt;p.x+=(wd*(.4+.3*p.z)+sin(T*p.f+p.p)*(3+2*p.z))*dt;if(p.y<-p.s){p.y=H+p.s;p.x=R(0,W)}if(p.x>W+8)p.x-=W+16;else if(p.x<-8)p.x+=W+16}
function loop(n){raf=requestAnimationFrame(loop);var dt=last?M.min(.05,(n-last)/1e3):0;last=n;draw(dt)}
function run(){var on=vis&&!document.hidden&&!RM.matches;if(on&&!raf){last=0;raf=requestAnimationFrame(loop)}else if(!on&&raf){cancelAnimationFrame(raf);raf=0}}
if(window.ResizeObserver)new ResizeObserver(size).observe(bar);else addEventListener('resize',size);
if(window.IntersectionObserver)new IntersectionObserver(function(e){vis=e[e.length-1].isIntersecting;run()}).observe(bar);
document.addEventListener('visibilitychange',run);RM.addEventListener&&RM.addEventListener('change',function(){run();if(!raf)draw(0)});
size();if(RM.matches){T=3;draw(0)}run();
})();


  };
  SAISON.fruehling = function () {

/* Fruehlings-Leiste: Canvas 2D, ein rAF mit Delta-Zeit, Pause bei verdeckter Seite/Leiste, Standbild bei reduzierter Bewegung.
   Grosse Motive nur oben (Kirschzweig, Sonne) und unten (Blumenwiese); durch die Textzeile ziehen nur blasse Bluetenblaetter. */
(()=>{const bar=document.querySelector('.tp-tb--fruehling'),box=bar&&bar.querySelector('.tp-tb__saison');if(!box)return;
const cv=document.createElement('canvas'),c=cv.getContext('2d');box.appendChild(cv);
const RM=matchMedia('(prefers-reduced-motion: reduce)'),R=Math.random,S=Math.sin,C=Math.cos,PI2=Math.PI*2;
let W=0,H=0,d=1,mob=0,b0=14,b1=46,zx=[],bg,veil,ray,pet=[],fl=[],P=[],F=[],Bf=[],Be=[],Bi=[],t=3,last=0,raf=0,sicht=1;
const mk=(w,h)=>{const o=document.createElement('canvas');o.width=Math.ceil(w*d);o.height=Math.ceil(h*d);const x=o.getContext('2d');x.scale(d,d);return[o,x]};
/* Textband: Bluetenblaetter dort auf 30 % */
const band=y=>y<b0-5||y>b1+5?1:y<b0?1-.85*(y-b0+5)/5:y>b1?.15+.85*(y-b1)/5:.15;
function bluete(x,px,py,r,f1,f2){x.fillStyle=f1;for(let i=0;i<5;i++){const a=i*PI2/5-1.57;x.beginPath();x.ellipse(px+C(a)*r*.62,py+S(a)*r*.62,r*.55,r*.42,a,0,PI2);x.fill()}
  x.fillStyle=f2;x.beginPath();x.arc(px,py,r*.28,0,PI2);x.fill();x.fillStyle='#ffe27a';for(let i=0;i<5;i++){const a=i*PI2/5-1.2;x.fillRect(px+C(a)*r*.38-.4,py+S(a)*r*.38-.4,.8,.8)}}
/* Kirschzweig als Sprite: waechst von oben links in die Luecke, Blueten in Bueschen */
function zweig(L,flip,hh){const h=hh||Math.min(H*.45,27,b0+3),[o,x]=mk(L,h);if(flip){x.translate(L,0);x.scale(-1,1)}
  x.lineCap='round';x.strokeStyle='#4a2c22';x.lineWidth=3.2;x.beginPath();x.moveTo(-4,3);x.bezierCurveTo(L*.3,h*.32,L*.55,h*.12,L*.98,h*.4);x.stroke();
  x.lineWidth=1.6;const ast=[[.25,.2,.33,.7],[.48,.16,.6,.66],[.7,.22,.8,.05],[.38,.18,.42,.02]];x.beginPath();ast.forEach(a=>{x.moveTo(L*a[0],h*a[1]);x.quadraticCurveTo(L*(a[0]+a[2])/2,h*(a[1]+.1),L*a[2],h*a[3])});x.stroke();
  const pt=[];for(let i=0;i<=14;i++){const u=i/14;pt.push([L*(.05+u*.92),h*(.2+.24*u-.16*S(u*3.1))])}ast.forEach(a=>pt.push([L*a[2],h*a[3]],[L*(a[0]+a[2])/2,h*(a[1]+a[3])/2]));
  pt.forEach((p,i)=>{if(i%3==0){x.fillStyle='#6fae4a';x.beginPath();x.ellipse(p[0]+3,p[1]+2,3,1.3,.6,0,PI2);x.fill()}});
  pt.forEach((p,i)=>{const r=3.8+R()*2.4;bluete(x,p[0]+(R()-.5)*4,p[1]+(R()-.5)*3,r,i%4?'#ffd3df':'#fbe9ee','#e35d85')});
  for(let i=0;i<10;i++){const p=pt[(R()*pt.length)|0];x.fillStyle='#f7a9c0';x.beginPath();x.arc(p[0]+(R()-.5)*6,p[1]+(R()-.5)*5,1.3,0,PI2);x.fill()}
  return[o,L,h]}
/* Blumen-Sprites: Tulpe rot/gelb/rosa, Narzisse, Gaensebluemchen */
function blume(k){const w=12,h=22,[o,x]=mk(w,h),m=w/2;x.strokeStyle='#3f8a3a';x.lineWidth=1.2;x.beginPath();x.moveTo(m,h);x.lineTo(m,h*.3);x.stroke();
  x.fillStyle='#4e9c45';x.beginPath();x.ellipse(m-2.2,h*.72,1.4,4.6,-.35,0,PI2);x.ellipse(m+2.2,h*.78,1.3,4,.35,0,PI2);x.fill();
  if(k<3){const f=['#e8343c','#ffcc2e','#ff8fb3'][k],f2=['#a8141f','#e59a00','#d94d7e'][k];x.fillStyle=f;x.beginPath();x.moveTo(m-3.6,h*.12);x.lineTo(m-1.8,h*.26);x.lineTo(m,h*.08);x.lineTo(m+1.8,h*.26);x.lineTo(m+3.6,h*.12);x.quadraticCurveTo(m+4,h*.42,m,h*.43);x.quadraticCurveTo(m-4,h*.42,m-3.6,h*.12);x.fill();
    x.fillStyle=f2;x.beginPath();x.moveTo(m,h*.1);x.lineTo(m+1.6,h*.26);x.quadraticCurveTo(m+1.2,h*.42,m,h*.43);x.fill()}
  else if(k==3){x.fillStyle='#fff3a6';for(let i=0;i<6;i++){const a=i*PI2/6;x.beginPath();x.ellipse(m+C(a)*2.6,h*.22+S(a)*2.6,2.4,1.3,a,0,PI2);x.fill()}x.fillStyle='#ff9d1c';x.beginPath();x.arc(m,h*.22,1.9,0,PI2);x.fill();x.fillStyle='#e0621a';x.beginPath();x.arc(m,h*.22,.9,0,PI2);x.fill()}
  else{x.fillStyle='#fff';for(let i=0;i<10;i++){const a=i*PI2/10;x.beginPath();x.ellipse(m+C(a)*2.1,h*.3+S(a)*2.1,1.9,.7,a,0,PI2);x.fill()}x.fillStyle='#ffcf2a';x.beginPath();x.arc(m,h*.3,1.3,0,PI2);x.fill()}
  return o}
function neu(p,init){p.x=init?R()*W:-6-R()*W*.3;p.y=init?R()*H:-4+R()*H*.5;p.v=10+R()*18;p.f=8+R()*14;p.s=.8+R()*1;p.a=R()*9;p.w=1+R()*2.5;p.k=(R()*pet.length)|0;return p}
function size(){const r=box.getBoundingClientRect();if(!r.width)return;W=r.width;H=r.height;d=Math.min(2,devicePixelRatio||1);mob=MOB();
cv.width=W*d|0;cv.height=H*d|0;c.setTransform(d,0,0,d,0,0);
const q=[...bar.querySelectorAll('.tp-tb__item,.tp-tb__tel')].map(e=>e.getBoundingClientRect()).filter(e=>e.width&&e.left<r.right).map(e=>[e.left-r.left,e.top-r.top,e.width,e.height]).sort((a,b)=>a[0]-b[0]);
b0=q.length?Math.min(...q.map(e=>e[1])):H*.3;b1=q.length?Math.max(...q.map(e=>e[1]+e[3])):H*.7;
/* freie Luecken in der Textzeile (fuer haengende Bluetenbueschel) */
zx=[];let x0=0;q.forEach(e=>{if(e[0]-x0>40)zx.push([x0,e[0]]);x0=Math.max(x0,e[0]+e[2])});if(W-x0>40)zx.push([x0,W]);
let x,g;[bg,x]=mk(W,H);g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,'#2f6f86');g.addColorStop(.42,'#245a5a');g.addColorStop(.72,'#24533c');g.addColorStop(1,'#3d7a35');x.fillStyle=g;x.fillRect(0,0,W,H);
/* Sonne oben rechts mit Schein */
const sx=W*(mob?.93:.965);g=x.createRadialGradient(sx,-6,0,sx,-6,Math.min(W*.3,220));g.addColorStop(0,'rgba(255,246,190,.75)');g.addColorStop(.2,'rgba(255,230,150,.35)');g.addColorStop(1,'rgba(255,230,150,0)');x.fillStyle=g;x.fillRect(0,0,W,H);
/* Wolken: weiche Ballen am oberen Rand */
for(let i=0,n=mob?3:8;i<n;i++){const cx=(i+.3+R()*.4)*W/n,cy=1+R()*5,s=mob?.8:1;x.fillStyle='rgba(255,255,255,.22)';for(let j=0;j<5;j++){x.beginPath();x.ellipse(cx+(j-2)*9*s,cy+Math.abs(j-2)*1.5,10*s,5*s,0,0,PI2);x.fill()}x.fillStyle='rgba(255,255,255,.16)';x.beginPath();x.ellipse(cx,cy-3,14*s,5*s,0,0,PI2);x.fill()}
/* Regenbogen-Bogen links, sehr zart, laeuft hinter dem Schleier */
const rx=W*(mob?.1:.04),rr=Math.min(W*.5,mob?220:520);['255,80,80','255,170,60','255,235,90','90,210,110','80,160,255','150,110,230'].forEach((f,i)=>{x.strokeStyle='rgba('+f+',.16)';x.lineWidth=2.2;x.beginPath();x.arc(rx+rr*.6,H+rr*.75,rr-i*2.2,Math.PI*1.08,Math.PI*1.5);x.stroke()});
/* ferne Huegel */
x.fillStyle='#2f6a34';x.beginPath();x.moveTo(0,H);for(let i=0;i<=W;i+=6)x.lineTo(i,H-9-3*S(i*.008+1)-2*S(i*.023));x.lineTo(W,H);x.fill();
x.fillStyle='#3f8a3a';x.beginPath();x.moveTo(0,H);for(let i=0;i<=W;i+=6)x.lineTo(i,H-4-1.5*S(i*.017+2));x.lineTo(W,H);x.fill();
/* Sonnenstrahlen als Sprite */
const L=Math.min(W*.3,200);[ray,x]=mk(L*2,L*2);x.translate(L,L);for(let i=0;i<16;i++){x.rotate(PI2/16);g=x.createLinearGradient(0,0,L,0);g.addColorStop(0,'rgba(255,245,190,.26)');g.addColorStop(1,'rgba(255,245,190,0)');x.fillStyle=g;x.beginPath();x.moveTo(0,0);x.lineTo(L,-L*.06);x.lineTo(L,L*.06);x.fill()}ray.sx=sx;
/* Schleier hinter dem Text: dunkles Gruen, haelt weiss > 7:1 */
[veil,x]=mk(W,H);x.shadowColor='rgba(8,30,22,.95)';x.shadowBlur=10*d;x.shadowOffsetX=W*2*d;x.fillStyle='#000';q.forEach(e=>{x.beginPath();x.roundRect?x.roundRect(e[0]-8-W*2,e[1]-2,e[2]+16,e[3]+4,8):x.rect(e[0]-8-W*2,e[1]-1,e[2]+16,e[3]+2);x.fill()});
/* Zweige: links oben immer, rechts oben auf Desktop; Bueschel in Luecken */
const Z=[zweig(Math.min(mob?120:230,W*.35),0)];if(!mob)Z.push(zweig(Math.min(200,W*.2),1));bg.z=Z;
/* grosses Bueschel in der breitesten Textluecke: haengt bis fast zum Boden */
bg.h=null;if(!mob){let gb=null;zx.forEach(z=>{if(z[0]>40&&z[1]<W-40&&(!gb||z[1]-z[0]>gb[1]-gb[0]))gb=z});if(gb&&gb[1]-gb[0]>120){const L=Math.min(150,gb[1]-gb[0]-50),hh=H-8,[o,y]=mk(L,hh);
 y.lineCap='round';y.strokeStyle='#4a2c22';y.lineWidth=2.6;y.beginPath();y.moveTo(L*.5,-2);y.bezierCurveTo(L*.42,hh*.3,L*.62,hh*.55,L*.5,hh*.8);y.moveTo(L*.47,hh*.25);y.quadraticCurveTo(L*.2,hh*.35,L*.08,hh*.6);y.moveTo(L*.55,hh*.4);y.quadraticCurveTo(L*.8,hh*.45,L*.94,hh*.7);y.stroke();
 const pp=[];for(let i=0;i<34;i++){const u=R();const a=i%3;pp.push(a==0?[L*(.5+(R()-.5)*.25),hh*(.1+u*.72)]:a==1?[L*(.47-.4*u),hh*(.25+.35*u)]:[L*(.55+.39*u),hh*(.4+.3*u)])}
 pp.forEach((p,i)=>{if(i%4==0){y.fillStyle='#6fae4a';y.beginPath();y.ellipse(p[0]+3,p[1]+2,3.2,1.4,.8,0,PI2);y.fill()}});pp.forEach((p,i)=>bluete(y,p[0]+(R()-.5)*5,p[1]+(R()-.5)*4,4+R()*2.4,i%4?'#ffd3df':'#fbe9ee','#e35d85'));bg.h=[o,(gb[0]+gb[1])/2,L,hh]}}
/* Bluetenblatt-Sprites */
pet=['#ffc7d6','#ffe3ea','#f7a3bc','#ffffff'].map(f=>{const[o,y]=mk(8,6);y.fillStyle=f;y.beginPath();y.moveTo(1,3);y.bezierCurveTo(2,-.5,6.5,0,7,2.6);y.lineTo(6,3.2);y.lineTo(7,3.8);y.bezierCurveTo(6.5,6,2,6.5,1,3);y.fill();return o});
const BL=[0,1,2,3,4].map(blume);fl=[];const nf=mob?Math.min(W/9,44):Math.min(W/7.5,190);for(let i=0;i<nf;i++){const k=R()<.18?4:(R()*4)|0;fl.push([R()*W,BL[k],Math.min((mob?.62:.78)+R()*.3,(H-b1-1)/20),R()*9,k])}fl.sort((a,b)=>a[2]-b[2]);
const N=mob?44:112,nb=mob?2:4,ne=mob?2:3;P.length=Math.min(P.length,N);while(P.length<N)P.push({});P.forEach(p=>neu(p,1));
const BF=[['#ffb020','#7a3b00'],['#ffffff','#5a6a7a'],['#7fc6ff','#1f4f88'],['#ff7fb0','#7a1f4a']];Bf=[];for(let i=0;i<nb;i++)Bf.push({x:W*(i+.3)/nb,y:0,p:R()*9,v:(14+R()*10)*(i%2?-1:1),c:BF[i%4],z:i%2?1:0,s:mob?.85:1});
Be=[];for(let i=0;i<ne;i++)Be.push({x:R()*W,p:R()*9,v:18+R()*10});
Bi=[{x:R()*W,y:4,v:42,p:0},{x:R()*W,y:7,v:36,p:2}].slice(0,mob?1:2);
draw(0)}
function falter(b,T,dt){b.x+=b.v*dt;if(b.x>W+16)b.x=-16;if(b.x<-16)b.x=W+16;
  const top=b.z==0,y=top?Math.min(b0-7,8)+S(T*1.3+b.p)*3:H-10+S(T*1.1+b.p)*3,x=b.x+S(T*.8+b.p)*8,f=.25+.75*Math.abs(S(T*11+b.p)),s=b.s,dir=b.v<0?-1:1;
  c.save();c.translate(x,y);c.scale(dir*s,s);c.rotate(.15*S(T*2+b.p));c.fillStyle=b.c[0];
  c.beginPath();c.ellipse(-3.4*f,-2.5,4.6*f,3.6,-.5,0,PI2);c.ellipse(3.4*f,-2.5,4.6*f,3.6,.5,0,PI2);c.fill();
  c.beginPath();c.ellipse(-2.4*f,2.2,3*f,2.3,.5,0,PI2);c.ellipse(2.4*f,2.2,3*f,2.3,-.5,0,PI2);c.fill();
  c.fillStyle=b.c[1];c.beginPath();c.arc(-4*f,-3,1.1*f,0,PI2);c.arc(4*f,-3,1.1*f,0,PI2);c.fill();c.fillRect(-.6,-3.5,1.2,7);
  c.strokeStyle=b.c[1];c.lineWidth=.5;c.beginPath();c.moveTo(-.3,-3.5);c.lineTo(-1.8,-6.5);c.moveTo(.3,-3.5);c.lineTo(1.8,-6.5);c.stroke();c.restore()}
function biene(e,T,dt){e.x+=e.v*dt;if(e.x>W+10)e.x=-10;const x=e.x+S(T*2.1+e.p)*10,y=H-13+S(T*3.3+e.p)*3+S(T*7+e.p)*1;
  c.save();c.translate(x,y);c.fillStyle='rgba(255,255,255,.75)';const f=Math.abs(S(T*40+e.p));c.beginPath();c.ellipse(-1,-2.6,1.6,2.6*f+.4,-.4,0,PI2);c.ellipse(1.2,-2.6,1.6,2.6*f+.4,.4,0,PI2);c.fill();
  c.fillStyle='#ffc21a';c.beginPath();c.ellipse(0,0,3.6,2.4,0,0,PI2);c.fill();c.fillStyle='#1d1a17';c.fillRect(-1.6,-2.3,1.1,4.6);c.fillRect(.6,-2.3,1.1,4.6);c.beginPath();c.arc(3.4,0,1.2,0,PI2);c.fill();c.restore()}
function draw(dt){t+=dt;const T=t;c.globalAlpha=1;c.globalCompositeOperation='source-over';c.drawImage(bg,0,0,W,H);
c.globalCompositeOperation='lighter';c.globalAlpha=.7+.2*S(T*.5);c.save();c.translate(ray.sx,-6);c.rotate(T*.04);const rw=ray.width/d;c.drawImage(ray,-rw/2,-rw/2,rw,rw);c.restore();
c.globalCompositeOperation='source-over';c.globalAlpha=1;let g=c.createRadialGradient(ray.sx,-4,1,ray.sx,-4,13);g.addColorStop(0,'#fffbe6');g.addColorStop(.6,'#ffe68a');g.addColorStop(1,'rgba(255,214,90,0)');c.fillStyle=g;c.beginPath();c.arc(ray.sx,-4,13,0,PI2);c.fill();
/* Schwalben im oberen Band */
c.strokeStyle='rgba(20,30,40,.85)';c.lineWidth=1;c.beginPath();Bi.forEach((b,i)=>{b.x+=b.v*dt;if(b.x>W+30)b.x=-30;const x=b.x,y=b.y+S(T*.9+b.p)*1.5,a=S(T*8+b.p);c.moveTo(x-5,y-2*a);c.quadraticCurveTo(x-2,y-.5,x,y);c.quadraticCurveTo(x+2,y-.5,x+5,y-2*a);c.moveTo(x,y);c.lineTo(x-3,y+1.5)});c.stroke();
c.drawImage(veil,0,0,W,H);
/* Zweige wiegen sich leicht */
const Z=bg.z;Z.forEach((z,i)=>{c.save();const px=i?W:0;c.translate(px,0);c.rotate((i?-1:1)*.018*S(T*.7+i));c.drawImage(z[0],i?-z[1]:0,0,z[1],z[2]);c.restore()});
if(bg.h){const h=bg.h;c.save();c.translate(h[1],0);c.rotate(.03*S(T*.8));c.drawImage(h[0],-h[2]/2,0,h[2],h[3]);c.restore()}
/* Wiese: Blumen wiegen im Wind (Windboee laeuft durch) */
fl.forEach(f=>{const w=.12*S(T*1.5-f[0]*.01+f[3]*.2)+.05*S(T*.6+f[0]*.03),s=f[2];c.setTransform(d*C(w)*s,d*S(w)*s,-d*S(w)*s,d*C(w)*s,f[0]*d,H*d);c.drawImage(f[1],-6,-22,12,22)});c.setTransform(d,0,0,d,0,0);
Be.forEach(e=>biene(e,T,dt));Bf.forEach(b=>falter(b,T,dt));
/* Bluetenblaetter wirbeln quer, kippen im Fall */
P.forEach(p=>{p.x+=(p.v+12*S(T*.5+p.a))*dt;p.y+=(p.f*.5+p.w*4*S(T*1.7+p.a))*dt;if(p.x>W+8||p.y>H+6)neu(p,0);
  const r=T*p.w+p.a,k=C(r*1.3);c.globalAlpha=band(p.y)*.95;c.setTransform(d*C(r)*p.s,d*S(r)*p.s,-d*S(r)*p.s*k,d*C(r)*p.s*k,p.x*d,p.y*d);c.drawImage(pet[p.k],-4,-3,8,6)});
c.setTransform(d,0,0,d,0,0);c.globalAlpha=1}
function loop(n){raf=0;const dt=Math.min(.05,(n-(last||n))/1e3);last=n;draw(dt);if(sicht&&!document.hidden&&!RM.matches)raf=requestAnimationFrame(loop)}
function go(){if(!raf&&sicht&&!document.hidden&&!RM.matches){last=0;raf=requestAnimationFrame(loop)}}
size();go();
let rt;addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(size,120)});
document.addEventListener('visibilitychange',go);RM.addEventListener&&RM.addEventListener('change',go);
'IntersectionObserver'in window&&new IntersectionObserver(e=>{sicht=e[0].isIntersecting;go()}).observe(bar)})();

  };
  SAISON.ostern = function () {
/* Oster-Leiste: Canvas 2D, ein rAF, Pause bei verdeckter Seite/Leiste, Standbild bei reduzierter Bewegung.
   Motive: Girlande mit pendelnden Ostereiern (oben), Wiese mit Eiern, Tulpen, Kueken (unten), huepfender Osterhase,
   Schmetterlinge und Bluetenblaetter. Hinter der Textzeile dunkelt ein weicher Schleier ab. */
(()=>{const bar=document.querySelector('.tp-tb--ostern'),box=bar&&bar.querySelector('.tp-tb__saison');if(!box)return;
const cv=document.createElement('canvas'),c=cv.getContext('2d');box.appendChild(cv);
const RM=matchMedia('(prefers-reduced-motion: reduce)'),R=Math.random,S=Math.sin,PI2=Math.PI*2,M=Math;
const EI=[['#f7a8c4','#fff3a8'],['#a8d8ff','#ffffff'],['#fff09a','#f49ac0'],['#b9f0b4','#8ec8ff'],['#d4b8ff','#fff3a8'],['#ffc69a','#b9f0b4']];
const BL=['#ffd1e3','#fff6c2','#e6d6ff','#ffffff','#d6f5d0'];
let W=0,H=0,d=1,mob=0,b0=14,b1=46,bg,veil,glow,eier=[],hase,P=[],F=[],L=[],G=[],K=[],HS={x:0},t=3,last=0,raf=0,vis=1;
const mk=(w,h)=>{const o=document.createElement('canvas');o.width=M.ceil(w*d);o.height=M.ceil(h*d);const x=o.getContext('2d');x.scale(d,d);return[o,x]};
const band=y=>y<b0-5||y>b1+5?1:y<b0?1-.7*(y-b0+5)/5:y>b1?.3+.7*(y-b1)/5:.3;
/* Osterei-Sprite 10x13 mit Muster (Streifen, Zickzack, Punkte) */
function ei(f,m){const[o,x]=mk(10,13);x.save();x.beginPath();x.moveTo(5,.4);x.bezierCurveTo(9.4,.4,9.8,8,9.6,9);x.bezierCurveTo(9.2,12,7,12.6,5,12.6);x.bezierCurveTo(3,12.6,.8,12,.4,9);x.bezierCurveTo(.2,8,.6,.4,5,.4);x.closePath();
 x.fillStyle=f[0];x.fill();x.clip();x.fillStyle=f[1];x.strokeStyle=f[1];x.lineWidth=1.3;
 if(m==0){x.fillRect(0,4.2,10,1.6);x.fillRect(0,8,10,1.6)}
 else if(m==1){x.beginPath();x.moveTo(0,7);for(let i=0;i<=10;i+=2)x.lineTo(i+1,i%4?5:8.4);x.stroke();x.fillRect(0,2.6,10,.9);x.fillRect(0,10.4,10,.9)}
 else{[[3,3.5],[7,4.5],[5,7.5],[2.5,9.5],[7.5,10]].forEach(p=>{x.beginPath();x.arc(p[0],p[1],1.05,0,PI2);x.fill()})}
 const g=x.createRadialGradient(3.4,3.4,0,5,6.5,8);g.addColorStop(0,'rgba(255,255,255,.55)');g.addColorStop(.5,'rgba(255,255,255,0)');g.addColorStop(1,'rgba(40,20,60,.35)');x.fillStyle=g;x.fillRect(0,0,10,13);x.restore();return o}
/* Hase als Sprite (Blick nach rechts), 30x24, Fussbasis unten */
function hasenbild(){const[o,x]=mk(30,24);x.fillStyle='#fbf4e6';x.strokeStyle='rgba(70,50,80,.55)';x.lineWidth=.7;
 const ohr=(a,dx)=>{x.save();x.translate(20+dx,9);x.rotate(a);x.beginPath();x.ellipse(0,-5,1.9,5.6,0,0,PI2);x.fill();x.stroke();x.fillStyle='#f6b3c8';x.beginPath();x.ellipse(0,-5,.8,4.2,0,0,PI2);x.fill();x.restore();x.fillStyle='#fbf4e6'};
 ohr(-.35,-1.6);x.beginPath();x.ellipse(12,16,9.5,6.6,-.15,0,PI2);x.fill();x.stroke();x.beginPath();x.ellipse(5.6,22,4.6,1.8,0,0,PI2);x.fill();x.stroke();
 x.beginPath();x.ellipse(20.5,12.5,5.2,4.6,.1,0,PI2);x.fill();x.stroke();ohr(-.08,.6);
 x.beginPath();x.ellipse(16,21.6,2.4,1.4,0,0,PI2);x.fill();x.stroke();
 x.fillStyle='#fff';x.beginPath();x.arc(2.6,14.5,2.6,0,PI2);x.fill();
 x.fillStyle='#2b2140';x.beginPath();x.arc(22.6,11.6,.9,0,PI2);x.fill();x.fillStyle='#f28bab';x.beginPath();x.arc(25.4,13,.8,0,PI2);x.fill();
 x.fillStyle='rgba(246,150,180,.5)';x.beginPath();x.arc(21.6,14.4,1.3,0,PI2);x.fill();return o}
function blume(x,X,Y,h,f){x.strokeStyle='#4f9a5e';x.lineWidth=.9;x.beginPath();x.moveTo(X,Y);x.quadraticCurveTo(X+1,Y-h*.5,X,Y-h);x.stroke();
 x.fillStyle='#5fae6c';x.beginPath();x.ellipse(X+1.6,Y-h*.35,1,2.6,.5,0,PI2);x.fill();
 if(f<2){x.fillStyle=f?'#ff9ec0':'#ffd86a';x.beginPath();x.moveTo(X-2.4,Y-h-3.6);x.lineTo(X-1.2,Y-h-1.6);x.lineTo(X,Y-h-3.8);x.lineTo(X+1.2,Y-h-1.6);x.lineTo(X+2.4,Y-h-3.6);x.quadraticCurveTo(X+2.6,Y-h+.8,X,Y-h+.8);x.quadraticCurveTo(X-2.6,Y-h+.8,X-2.4,Y-h-3.6);x.fill()}
 else{x.fillStyle='#fff';for(let i=0;i<6;i++){const a=i*PI2/6;x.beginPath();x.ellipse(X+M.cos(a)*1.8,Y-h-1.5+M.sin(a)*1.8,1.3,.8,a,0,PI2);x.fill()}x.fillStyle='#ffc93c';x.beginPath();x.arc(X,Y-h-1.5,1,0,PI2);x.fill()}}
function kueken(x,X,Y){x.fillStyle='#ffe066';x.beginPath();x.ellipse(X,Y-4,4.2,3.8,0,0,PI2);x.fill();x.beginPath();x.arc(X+2.6,Y-8.4,2.8,0,PI2);x.fill();
 x.fillStyle='#f39a2b';x.beginPath();x.moveTo(X+5.2,Y-8.8);x.lineTo(X+7,Y-8.2);x.lineTo(X+5.2,Y-7.5);x.fill();x.fillStyle='#2b2140';x.beginPath();x.arc(X+3.4,Y-9,.6,0,PI2);x.fill();
 x.fillStyle='#f6d04a';x.beginPath();x.ellipse(X-1,Y-4.2,2,1.4,-.5,0,PI2);x.fill();
 x.fillStyle='#fbf4e6';x.beginPath();x.moveTo(X-5,Y-3);x.lineTo(X-3.5,Y-1.4);x.lineTo(X-2,Y-3);x.lineTo(X-.5,Y-1.4);x.lineTo(X+1,Y-3);x.lineTo(X+2.5,Y-1.4);x.lineTo(X+4,Y-3);x.lineTo(X+5,Y-1.6);x.lineTo(X+4.6,Y);x.lineTo(X-4.6,Y);x.closePath();x.fill()}
function neu(p,init){p.x=R()*W;p.y=init?R()*H:-4;p.v=5+R()*9;p.r=.8+R()*1.2;p.p=R()*9;p.w=.6+R()*1.2;p.c=BL[R()*BL.length|0];p.s=R()<.35;return p}
function size(){const r=box.getBoundingClientRect();if(!r.width)return;W=r.width;H=r.height;d=M.min(2,devicePixelRatio||1);mob=MOB();
cv.width=W*d|0;cv.height=H*d|0;c.setTransform(d,0,0,d,0,0);
const q=[...bar.querySelectorAll('.tp-tb__item,.tp-tb__tel')].map(e=>e.getBoundingClientRect()).filter(e=>e.width).map(e=>[e.left-r.left,e.top-r.top,e.width,e.height]);
b0=q.length?M.min(...q.map(e=>e[1])):H*.3;b1=q.length?M.max(...q.map(e=>e[1]+e[3])):H*.7;
{const o=q.slice().sort((a,b)=>a[0]-b[0]);let x0=0,best=-1;HS.g0=0;HS.g1=W;o.forEach(e=>{if(e[0]-x0>best){best=e[0]-x0;HS.g0=x0;HS.g1=e[0]}x0=M.max(x0,e[0]+e[2])});if(W-x0>best){HS.g0=x0;HS.g1=W}HS.g0+=22;HS.g1-=22;if(HS.g1<HS.g0+20){HS.g0=0;HS.g1=W}}
eier=[];for(let f=0;f<EI.length;f++)eier.push(ei(EI[f],f%3));hase=hasenbild();
let x,g;[bg,x]=mk(W,H);g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,'#2c2754');g.addColorStop(.5,'#2b2a4c');g.addColorStop(.8,'#3a3a62');g.addColorStop(1,'#5a6f8e');x.fillStyle=g;x.fillRect(0,0,W,H);
/* Pastell-Leuchten am Horizont (rosa, gelb, hellblau) */
for(let i=0,n=mob?2:5;i<n;i++){const cx=W*(i+.5)/n,col=['255,190,215','255,236,160','190,225,255','220,200,255','255,210,180'][i%5];g=x.createRadialGradient(cx,H,0,cx,H,M.min(W/n,220));g.addColorStop(0,'rgba('+col+',.55)');g.addColorStop(1,'rgba('+col+',0)');x.fillStyle=g;x.fillRect(0,0,W,H)}
/* Huegel und Wiese */
x.fillStyle='#4f8f6a';x.beginPath();x.moveTo(0,H);for(let i=0;i<=W;i+=6)x.lineTo(i,H-8-3*S(i*.013)-1.5*S(i*.041+2));x.lineTo(W,H);x.fill();
x.fillStyle='#78c48a';x.beginPath();x.moveTo(0,H);for(let i=0;i<=W;i+=6)x.lineTo(i,H-4-1.5*S(i*.02+1));x.lineTo(W,H);x.fill();
/* Eier im Gras, Tulpen, Gaensebluemchen, Kueken aus der Schale */
const nE=mob?4:M.round(W/95);for(let i=0;i<nE;i++){const X=W*(i+.2+R()*.6)/nE,e=eier[(i*2+1)%eier.length];x.save();x.translate(X,H-3);x.rotate((R()-.5)*.7);x.drawImage(e,-5.5,-13.5,11,14.3);x.restore()}
const nB=mob?10:M.round(W/26);for(let i=0;i<nB;i++)blume(x,R()*W,H-2,4+R()*5,i%3);
K=[];const nK=mob?1:3;for(let i=0;i<nK;i++)K.push([W*(i+.5)/nK+30,H-2,R()*9]);
[veil,x]=mk(W,H);x.shadowColor='rgba(18,14,40,.7)';x.shadowBlur=12*d;x.shadowOffsetX=W*2*d;x.fillStyle='#000';q.forEach(e=>{x.beginPath();x.roundRect?x.roundRect(e[0]-8-W*2,e[1]-2,e[2]+16,e[3]+4,8):x.rect(e[0]-8-W*2,e[1]-2,e[2]+16,e[3]+4);x.fill()});
[glow,x]=mk(12,12);g=x.createRadialGradient(6,6,0,6,6,6);g.addColorStop(0,'rgba(255,255,240,1)');g.addColorStop(.35,'rgba(255,240,200,.6)');g.addColorStop(1,'rgba(255,220,240,0)');x.fillStyle=g;x.fillRect(0,0,12,12);
/* Girlande: Boegen am oberen Rand, an jedem Tiefpunkt haengt ein Ei */
const sp=mob?78:104;L=[];for(let i=0,n=M.ceil(W/sp);i<n;i++)L.push({x:i*sp+sp/2,e:(i*5+2)%eier.length,p:R()*9,t:1.6+R()*.9,s:(mob?1:1.25)*(i%2?.95:1.1)});
G=[];for(let i=0,n=M.min(W/2.2,600);i<n;i++)G.push([R()*W,3+R()*6,i%2]);
const N=mob?60:140,nF=mob?2:5;P.length=0;for(let i=0;i<M.max(10,N-nF-L.length-12);i++)P.push(neu({},1));
F=[];for(let i=0;i<nF;i++)F.push({x:R()*W,p:R()*9,c:['#ffb3d1','#fff07a','#b3dcff','#d7c2ff','#ffd0a8'][i%5],s:(i%2?1:-1)*(10+R()*8),y:i%2?H-16:9});
HS.x=(HS.g0+HS.g1)/2;draw(0)}
function hasenzug(dt,T){const v=mob?34:52,per=.62;HS.k=HS.k||1;HS.x+=v*dt*HS.k;if(HS.x>HS.g1){HS.x=HS.g1;HS.k=-1}if(HS.x<HS.g0){HS.x=HS.g0;HS.k=1}const ph=(T/per)%1,sp=M.sin(ph*M.PI),sc=mob?.8:1.4;if(mob){HS.x=W-14;HS.k=1}
 const y=H-2-sp*(mob?5:7),sq=1+(ph<.08||ph>.92?-.12:.05*sp);c.save();c.translate(HS.x,y);c.scale(HS.k*sc/sq,sc*sq);c.rotate((ph-.5)*-.25);c.globalAlpha=1;c.drawImage(hase,-15,-24,30,24);c.restore();
 c.globalAlpha=.25*(1-sp);c.fillStyle='#1c2a22';c.beginPath();c.ellipse(HS.x,H-2,10*sc,1.4,0,0,PI2);c.fill();c.globalAlpha=1}
function draw(dt){t+=dt;const T=t;c.globalCompositeOperation='source-over';c.globalAlpha=1;c.drawImage(bg,0,0,W,H);
/* Kueken nicken */
K.forEach(k=>{const b=S(T*3+k[2]);c.save();c.translate(k[0],k[1]);c.rotate(b*.08);kueken(c,0,0);c.restore()});
/* Wehende Grashalme vor Hase und Eiern */
const wind=i=>S(T*1.5-i*.013)*1.3+S(T*.7+i*.05)*.4;[['#5aa86e',1],['#8fd69c',0]].forEach(([f,l])=>{c.lineWidth=.8;c.strokeStyle=f;c.beginPath();G.forEach(k=>{if(k[2]!=l)return;const w=wind(k[0]);c.moveTo(k[0],H);c.quadraticCurveTo(k[0]+w*.3,H-k[1]*.5,k[0]+w,H-k[1])});c.stroke()});
c.drawImage(veil,0,0,W,H);
hasenzug(dt,T);
/* Girlande und pendelnde Eier */
c.strokeStyle='rgba(255,240,250,.8)';c.lineWidth=.9;c.beginPath();const sp=L.length>1?L[1].x-L[0].x:W;c.moveTo(-sp/2,0);L.forEach(l=>{c.quadraticCurveTo(l.x,8,l.x+sp/2,0)});c.stroke();
L.forEach((l,i)=>{const pe=l.x-sp/2+sp*.25;c.fillStyle=BL[i%BL.length];c.beginPath();c.arc(pe,2.6,1.3,0,PI2);c.fill()});
L.forEach(l=>{const a=S(T*PI2/l.t/2+l.p)*.32,ln=5;c.save();c.translate(l.x,4.6);c.rotate(a);c.strokeStyle='rgba(255,255,255,.7)';c.lineWidth=.7;c.beginPath();c.moveTo(0,0);c.lineTo(0,ln);c.stroke();c.drawImage(eier[l.e],-5*l.s,ln-.5,10*l.s,13*l.s);c.restore()});
/* Bluetenblaetter und Glitzer */
c.globalCompositeOperation='source-over';P.forEach(p=>{p.y+=p.v*dt;p.x+=(S(T*p.w+p.p)*8+4)*dt;if(p.y>H+4||p.x>W+4)neu(p,0);const a=band(p.y);
 if(p.s){c.globalCompositeOperation='lighter';c.globalAlpha=a*(.4+.6*M.max(0,S(T*2*p.w+p.p)));const s=p.r*2.4;c.drawImage(glow,p.x-s,p.y-s,s*2,s*2);c.globalCompositeOperation='source-over'}
 else{c.globalAlpha=a*.85;c.fillStyle=p.c;c.beginPath();c.ellipse(p.x,p.y,p.r*1.4,p.r*.8,T*p.w+p.p,0,PI2);c.fill()}});
/* Schmetterlinge: oben und unten, nie durch die Textmitte */
F.forEach(f=>{f.x+=dt*f.s;if(f.x>W+12)f.x=-12;if(f.x<-12)f.x=W+12;const y=f.y+S(T*1.3+f.p)*3,x=f.x+S(T*.9+f.p)*5,fl=.25+.75*M.abs(S(T*13+f.p)),k=f.s<0?-1:1;c.globalAlpha=.95;c.fillStyle=f.c;
 c.beginPath();c.ellipse(x-2*fl,y-1.2,3.6*fl+.3,2.6,-.5,0,PI2);c.ellipse(x+2*fl,y-1.2,3.6*fl+.3,2.6,.5,0,PI2);c.ellipse(x-1.4*fl,y+1.6,2.2*fl+.2,1.6,.4,0,PI2);c.ellipse(x+1.4*fl,y+1.6,2.2*fl+.2,1.6,-.4,0,PI2);c.fill();c.fillStyle='#3a2c4a';c.fillRect(x-.4,y-2.4,.8,4.6)});
c.globalAlpha=1}
function loop(n){raf=requestAnimationFrame(loop);const dt=last?M.min(.05,(n-last)/1e3):0;last=n;draw(dt)}
function run(){const on=vis&&!document.hidden&&!RM.matches;if(on&&!raf){last=0;raf=requestAnimationFrame(loop)}else if(!on&&raf){cancelAnimationFrame(raf);raf=0}}
let rt;if(window.ResizeObserver)new ResizeObserver(()=>{clearTimeout(rt);rt=setTimeout(size,80)}).observe(bar);else addEventListener('resize',size);
if(window.IntersectionObserver)new IntersectionObserver(e=>{vis=e[e.length-1].isIntersecting;run()}).observe(bar);
document.addEventListener('visibilitychange',run);RM.addEventListener&&RM.addEventListener('change',()=>{run();if(!raf)draw(0)});
size();run()})();

  };
  SAISON.sommer = function () {

/* Sommertag-Leiste: Canvas 2D, ein rAF, Pause bei verdeckter Seite/Leiste, Standbild bei reduzierter Bewegung.
   Grosse Motive (Sonne, Palme, Sonnenblumen) nur in den Luecken neben dem Text, Meer/Strand im unteren Rand,
   Moewen und Libellen oben; was durch die Textzeile zieht, wird dort abgeblendet. */
(()=>{const bar=document.querySelector('.tp-tb--sommer'),box=bar&&bar.querySelector('.tp-tb__saison');if(!box)return;
const cv=document.createElement('canvas'),c=cv.getContext('2d');box.appendChild(cv);
const RM=matchMedia('(prefers-reduced-motion: reduce)'),R=Math.random,S=Math.sin,C=Math.cos,PI2=Math.PI*2;
let W=0,H=0,d=1,mob=0,hy=45,b0=14,b1=46,bg,ray,sun,glint,veil,P=[],M=[],L=[],X=[],sunX=0,sunY=0,sunR=12,palmX=0,flw=[],eis=[],schirm=[],boot=0,t=3,last=0,raf=0,sicht=1;
const mk=(w,h)=>{const o=document.createElement('canvas');o.width=Math.max(1,w*d|0);o.height=Math.max(1,h*d|0);const x=o.getContext('2d');x.scale(d,d);return[o,x]};
const band=y=>y<b0-4||y>b1+4?1:y<b0?1-.75*(y-b0+4)/4:y>b1?.25+.75*(y-b1)/4:.25;
function neu(p,init){p.k=R()<.75?1:0;p.x=R()*W;if(p.k){p.y=hy+1.5+R()*(H-hy-7);p.v=0}else{p.y=init?R()*b0:b0;p.v=1+R()*2}p.r=p.k?.5+R()*.7:.4+R()*.4;p.p=R()*9;p.w=1+R()*2.5;return p}
function size(){const r=box.getBoundingClientRect();if(!r.width)return;W=r.width;H=r.height;d=Math.min(2,devicePixelRatio||1);mob=MOB();
cv.width=W*d|0;cv.height=H*d|0;c.setTransform(d,0,0,d,0,0);
const q=[...bar.querySelectorAll('.tp-tb__item,.tp-tb__tel')].map(e=>e.getBoundingClientRect()).filter(e=>e.width).map(e=>[e.left-r.left,e.top-r.top,e.width,e.height]).sort((a,b)=>a[0]-b[0]);
b0=q.length?Math.min(...q.map(e=>e[1])):H*.3;b1=q.length?Math.max(...q.map(e=>e[1]+e[3])):H*.7;hy=Math.round(Math.min(H-11,b1+3));
/* Luecken zwischen den Textteilen */
const gap=[];let x0=0;q.forEach(e=>{if(e[0]-x0>4)gap.push([x0,e[0]]);x0=Math.max(x0,e[0]+e[2])});gap.push([x0,W]);
const li=gap[0]||[0,40],re=gap[gap.length-1]||[W-40,W],mid=gap.slice(1,-1).sort((a,b)=>(b[1]-b[0])-(a[1]-a[0]))[0];
const sg=!mob&&mid&&mid[1]-mid[0]>re[1]-re[0]?mid:re;sunR=mob?10:14;sunX=(sg[0]+sg[1])/2;sunY=mob?H*.34:H*.36;
palmX=li[0]+Math.min(22,(li[1]-li[0])*.42);
flw=[];const fg=sg===re?(mid||li):re;if(fg&&fg!==li){const n=fg[1]-fg[0]>60?3:2;for(let i=0;i<n;i++)flw.push([fg[0]+(fg[1]-fg[0])*(i+.6)/(n+.2),hy+4-(i%2?H*.4:H*.55),R()*9])}
if(mob)flw.push([li[1]-12,hy+4-H*.42,1]);
/* Himmel: tiefes Sommerblau hinter der Schrift (weiss > 7:1), heller zum Horizont */
let x;[bg,x]=mk(W,H);let g=x.createLinearGradient(0,0,0,hy);g.addColorStop(0,'#2b7fc4');g.addColorStop(Math.max(.05,(b0-6)/hy),'#0f4f86');g.addColorStop(Math.min(.6,(b0+2)/hy),'#093a68');g.addColorStop(.55,'#0d4877');g.addColorStop(.82,'#14598c');g.addColorStop(1,'#3b8fc0');x.fillStyle=g;x.fillRect(0,0,W,hy);
g=x.createRadialGradient(sunX,sunY,0,sunX,sunY,Math.min(W*.3,170));g.addColorStop(0,'rgba(255,214,110,.55)');g.addColorStop(.35,'rgba(255,190,90,.18)');g.addColorStop(1,'rgba(255,190,90,0)');x.fillStyle=g;x.fillRect(0,0,W,hy);
/* Wolken in den Randstreifen */
x.fillStyle='rgba(255,255,255,.75)';for(let i=0,n=mob?2:6;i<n;i++){const cx=W*(i+.3+R()*.4)/n,cy=4+R()*4;if(Math.abs(cx-sunX)<40)continue;[[0,0,6],[6,1,4.5],[-6,1.5,4],[11,2.5,3]].forEach(o=>{x.beginPath();x.ellipse(cx+o[0],cy+o[1],o[2]*1.4,o[2]*.55,0,0,PI2);x.fill()})}
/* Meer */
g=x.createLinearGradient(0,hy,0,H);g.addColorStop(0,'#1a7fa6');g.addColorStop(.5,'#12a3b5');g.addColorStop(1,'#3fc7c0');x.fillStyle=g;x.fillRect(0,hy,W,H-hy);
g=x.createRadialGradient(sunX,hy+2,0,sunX,hy+2,90);g.addColorStop(0,'rgba(255,230,150,.6)');g.addColorStop(1,'rgba(255,230,150,0)');x.fillStyle=g;x.fillRect(0,hy,W,H-hy);
x.fillStyle='rgba(255,255,255,.55)';x.fillRect(0,hy,W,.8);
/* Strand */
x.fillStyle='#f1d49a';x.beginPath();x.moveTo(0,H);for(let i=0;i<=W;i+=6)x.lineTo(i,H-4.2-1.4*S(i*.013)-.8*S(i*.041+2));x.lineTo(W,H);x.fill();
x.fillStyle='rgba(190,140,80,.35)';for(let i=0;i<W/6;i++){x.fillRect(R()*W,H-1-R()*3,.8,.8)}
/* Sonnenstrahlen und Sonne als Vorlage */
const LL=Math.max(28,Math.min(70,(sg[1]-sg[0])*.5));[ray,x]=mk(LL*2,LL*2);x.translate(LL,LL);for(let i=0;i<16;i++){x.rotate(PI2/16);g=x.createLinearGradient(sunR,0,LL,0);g.addColorStop(0,'rgba(255,225,120,.75)');g.addColorStop(1,'rgba(255,225,120,0)');x.fillStyle=g;x.beginPath();x.moveTo(sunR-1,-(i%2?1.4:2.4));x.lineTo(i%2?LL*.75:LL,0);x.lineTo(sunR-1,i%2?1.4:2.4);x.fill()}
const sR=sunR*2.2;[sun,x]=mk(sR*2,sR*2);g=x.createRadialGradient(sR,sR,sunR*.9,sR,sR,sR);g.addColorStop(0,'rgba(255,220,100,.75)');g.addColorStop(1,'rgba(255,200,80,0)');x.fillStyle=g;x.fillRect(0,0,sR*2,sR*2);
g=x.createRadialGradient(sR-sunR*.3,sR-sunR*.3,1,sR,sR,sunR);g.addColorStop(0,'#fffbe6');g.addColorStop(.55,'#ffe36a');g.addColorStop(1,'#ffb92e');x.fillStyle=g;x.beginPath();x.arc(sR,sR,sunR,0,PI2);x.fill();
[glint,x]=mk(16,16);g=x.createRadialGradient(8,8,0,8,8,8);g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.3,'rgba(255,250,210,.7)');g.addColorStop(1,'rgba(255,240,180,0)');x.fillStyle=g;x.fillRect(0,0,16,16);
/* Dunkler Schleier direkt hinter dem Text */
[veil,x]=mk(W,H);x.shadowColor='rgba(4,14,34,.7)';x.shadowBlur=12*d;x.shadowOffsetX=W*2*d;x.fillStyle='#000';q.forEach(e=>{x.beginPath();x.roundRect?x.roundRect(e[0]-8-W*2,e[1]-2,e[2]+16,e[3]+4,8):x.rect(e[0]-8-W*2,e[1]-2,e[2]+16,e[3]+4);x.fill()});
/* Strandsachen im unteren Rand */
eis=[];schirm=[];const frei=v=>Math.abs(v-palmX)>30&&Math.abs(v-sunX)>24&&flw.every(f=>Math.abs(v-f[0])>14);
for(let i=0,n=mob?2:5;i<n;i++){let v=W*(i+.25+R()*.5)/n;if(frei(v))(i%2?schirm:eis).push([v,R()<.5?0:1])}
const N=mob?54:132;P.length=Math.min(P.length,N);while(P.length<N)P.push({});P.forEach(p=>neu(p,1));
M=[];for(let i=0,n=mob?2:4;i<n;i++)M.push({x:R()*W,y:3+R()*(b0-9),v:14+R()*10,p:R()*9,s:mob?.85:1});
L=[];for(let i=0,n=mob?1:2;i<n;i++)L.push({p:R()*99,y:i?hy-3:b0*.45,c:['#29c4d9','#7be05a'][i]});
boot=R()*W;draw(0)}
function moewe(m,T){const a=S(T*5+m.p),s=6.5*m.s,y=m.y+S(T*.8+m.p)*1.5,al=band(y);c.globalAlpha=al;c.beginPath();c.moveTo(m.x-s,y-1.5-a*2);c.quadraticCurveTo(m.x-s*.45,y-3-a*1.5,m.x,y);c.quadraticCurveTo(m.x+s*.45,y-3-a*1.5,m.x+s,y-1.5-a*2);c.stroke()}
function palme(T){const bx=palmX+5,by=H-3,tx=palmX-3+S(T*.9)*1,ty=Math.max(8,H*.2);
c.strokeStyle='#7a5532';c.lineWidth=3.2;c.lineCap='round';c.beginPath();c.moveTo(bx,by);c.quadraticCurveTo(bx+5,(by+ty)/2,tx,ty);c.stroke();
c.strokeStyle='rgba(60,38,20,.7)';c.lineWidth=.6;c.beginPath();for(let i=1;i<8;i++){const u=i/8,px=(1-u)*(1-u)*bx+2*u*(1-u)*(bx+5)+u*u*tx,py=(1-u)*(1-u)*by+2*u*(1-u)*((by+ty)/2)+u*u*ty;c.moveTo(px-1.6,py);c.lineTo(px+1.6,py-1)}c.stroke();
const sw=S(T*1.3)*.07;[[-3.05,17],[-2.55,19],[-2.05,15],[-1.55,12],[-1.05,15],[-.55,19],[-.08,17],[2.6,13],[.55,13]].forEach(([a,l],i)=>{a+=sw*(i%2?1:-1)+S(T*2.1+i)*.035;l*=mob?.85:1;const ex=tx+C(a)*l,ey=ty+S(a)*l*.45+l*.42,mx=tx+C(a)*l*.55,my=ty+S(a)*l*.75-1,n=-S(a)*2.6,m=C(a)*1.2;
c.fillStyle=i%2?'#1c7f36':'#2fae4e';c.beginPath();c.moveTo(tx,ty);c.quadraticCurveTo(mx+n*.4,my-2.8,ex,ey);c.quadraticCurveTo(mx-n*.2,my+2.2+m*.3,tx,ty+1);c.fill();
c.strokeStyle='rgba(10,60,25,.6)';c.lineWidth=.5;c.beginPath();c.moveTo(tx,ty);c.quadraticCurveTo(mx,my,ex,ey);c.stroke()});
c.fillStyle='#5a3a1c';c.beginPath();c.arc(tx-1.5,ty+2,1.6,0,PI2);c.arc(tx+1.6,ty+2.3,1.6,0,PI2);c.fill()}
function blume(f,T){const bx=f[0],by=H-3,hx=bx+S(T*1.1+f[2])*1.2,hy2=f[1];c.strokeStyle='#2f7d32';c.lineWidth=1.3;c.beginPath();c.moveTo(bx,by);c.quadraticCurveTo(bx-2,(by+hy2)/2,hx,hy2);c.stroke();
c.fillStyle='#3a9a3d';c.beginPath();c.ellipse(bx-2.5,(by+hy2)/2+3,3,1.3,-.5,0,PI2);c.ellipse(bx+2,(by+hy2)/2+6,3,1.3,.5,0,PI2);c.fill();
const rr=mob?4.4:5.2;c.fillStyle='#ffc61a';c.beginPath();for(let i=0;i<12;i++){const a=i*PI2/12+T*.15;c.ellipse(hx+C(a)*rr,hy2+S(a)*rr,rr*.55,rr*.24,a,0,PI2)}c.fill();
c.fillStyle='#6b3a12';c.beginPath();c.arc(hx,hy2,rr*.55,0,PI2);c.fill();c.fillStyle='rgba(30,15,5,.5)';c.beginPath();c.arc(hx+.5,hy2+.5,rr*.3,0,PI2);c.fill()}
function lolly(e){const x=e[0],y=H-3;c.fillStyle='#e8cfa0';c.fillRect(x-.6,y-4,1.2,4);c.fillStyle=e[1]?'#ff5a7a':'#ff8a2a';c.beginPath();c.roundRect?c.roundRect(x-3,y-13,6,9,[3,3,1,1]):c.rect(x-3,y-13,6,9);c.fill();
c.fillStyle=e[1]?'#ffd2dc':'#ffe14d';c.fillRect(x-3,y-13+(e[1]?0:5),6,e[1]?3:4);c.fillStyle='rgba(255,255,255,.55)';c.fillRect(x-2,y-11,1,5)}
function schirmZ(e){const x=e[0],y=H-3,top=Math.max(b1+2,H-17);c.strokeStyle='#f5f0e6';c.lineWidth=.9;c.beginPath();c.moveTo(x,y);c.lineTo(x+1.5,top);c.stroke();
const r=mob?7:9,cols=e[1]?['#e23b3b','#fff']:['#1f6fd1','#fff'];for(let i=0;i<4;i++){c.fillStyle=cols[i%2];c.beginPath();c.moveTo(x+1.5,top);c.arc(x+1.5,top+3,r,Math.PI+i*Math.PI/4,Math.PI+(i+1)*Math.PI/4);c.fill()}}
function libelle(l,T){const u=T*.23+l.p,x=(u*W*.45)%(W+60)-30+S(T*1.7+l.p)*14,y=l.y+S(T*2.3+l.p)*2.5,a=C(T*1.7+l.p)>0?0:Math.PI,fl=.4+.6*Math.abs(S(T*40));c.globalAlpha=band(y);
c.save();c.translate(x,y);if(a)c.scale(-1,1);c.fillStyle=`rgba(225,245,255,${.55*fl})`;c.beginPath();c.ellipse(-.5,-2,1.3,4.2,-.35,0,PI2);c.ellipse(1.5,-2,1.1,3.6,.35,0,PI2);c.ellipse(-.5,2,1.3,4.2,.35,0,PI2);c.ellipse(1.5,2,1.1,3.6,-.35,0,PI2);c.fill();
c.strokeStyle=l.c;c.lineWidth=1.3;c.beginPath();c.moveTo(-6,0);c.lineTo(3,0);c.stroke();c.fillStyle=l.c;c.beginPath();c.arc(3.8,0,1.4,0,PI2);c.fill();c.restore()}
function draw(dt){t+=dt;const T=t;c.globalCompositeOperation='source-over';c.globalAlpha=1;c.drawImage(bg,0,0,W,H);
/* Sonne mit drehenden Strahlen */
c.globalCompositeOperation='lighter';c.globalAlpha=.55+.2*S(T*.8);c.save();c.beginPath();c.rect(0,0,W,hy+1);c.clip();c.translate(sunX,sunY);c.rotate(T*.12);c.drawImage(ray,-ray.width/d/2,-ray.height/d/2,ray.width/d,ray.height/d);c.restore();
c.globalCompositeOperation='source-over';c.globalAlpha=1;const sR=sun.width/d,pu=1+.04*S(T*1.6);c.drawImage(sun,sunX-sR/2*pu,sunY-sR/2*pu,sR*pu,sR*pu);
/* Segelboot am Horizont */
boot+=dt*6;if(boot>W+20)boot=-20;const by=hy+.5+S(T*1.5)*.4;c.globalAlpha=band(by-4);c.fillStyle='#fff';c.beginPath();c.moveTo(boot,by-1);c.lineTo(boot,by-8);c.lineTo(boot+4.5,by-1);c.fill();c.fillStyle='#e85a3a';c.beginPath();c.moveTo(boot-.6,by-1);c.lineTo(boot-.6,by-6);c.lineTo(boot-3.2,by-1);c.fill();c.fillStyle='#24323f';c.fillRect(boot-4,by-1,9,1.4);c.globalAlpha=1;
/* Wellen */
c.strokeStyle='rgba(255,255,255,.6)';c.lineWidth=.8;c.beginPath();for(let k=0;k<3;k++){const yy=hy+3+k*((H-hy-6)/3),sp=(k+1)*.9,f=.07-k*.012;for(let i=-6;i<W;i+=7){const v=S(i*f-T*sp+k*2);if(v>.55){const o=S(T*1.3+i*.02)*1.2;c.moveTo(i,yy+o);c.quadraticCurveTo(i+2.5,yy+o-1.3,i+5,yy+o)}}}c.stroke();
c.fillStyle='rgba(255,255,255,.75)';c.beginPath();for(let i=0;i<=W;i+=6){const yy=H-4.6-1.4*S(i*.013)-.8*S(i*.041+2)-.9*Math.max(0,S(T*1.2+i*.006));i?c.lineTo(i,yy):c.moveTo(i,yy)}for(let i=W;i>=0;i-=6)c.lineTo(i,H-4.2-1.4*S(i*.013)-.8*S(i*.041+2));c.fill();
c.drawImage(veil,0,0,W,H);
/* Glitzern auf dem Wasser, Sonnenstaub oben */
c.globalCompositeOperation='lighter';P.forEach(p=>{let a,s;if(p.k){p.x+=dt*4;if(p.x>W+4)p.x=-4;const near=Math.max(0,1-Math.abs(p.x-sunX)/220);a=Math.max(0,S(T*p.w*2+p.p))**3*(.35+.65*near);s=p.r*(2+2*near)}else{p.y-=p.v*dt;p.x+=(S(T*p.w*.5+p.p)*3+2)*dt;if(p.y<-3||p.x>W+3)neu(p,0);a=band(p.y)*.5;s=p.r*2.4}
if(a>.02){c.globalAlpha=a;c.drawImage(glint,p.x-s,p.y-s,s*2,s*2)}});c.globalCompositeOperation='source-over';c.globalAlpha=1;
schirm.forEach(schirmZ);eis.forEach(lolly);flw.forEach(f=>blume(f,T));palme(T);
c.strokeStyle='#f7f5ef';c.lineWidth=1.5;c.lineCap='round';M.forEach(m=>{m.x-=m.v*dt;if(m.x<-12)m.x=W+12;moewe(m,T)});c.globalAlpha=1;
L.forEach(l=>libelle(l,T));c.globalAlpha=1}
function loop(n){raf=0;const dt=Math.min(.05,(n-(last||n))/1e3);last=n;draw(dt);if(sicht&&!document.hidden&&!RM.matches)raf=requestAnimationFrame(loop)}
function go(){if(!raf&&sicht&&!document.hidden&&!RM.matches){last=0;raf=requestAnimationFrame(loop)}}
size();go();
let rt;addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(()=>{size();go()},120)});
document.addEventListener('visibilitychange',go);RM.addEventListener&&RM.addEventListener('change',()=>{size();go()});
'IntersectionObserver'in window&&new IntersectionObserver(e=>{sicht=e[0].isIntersecting;go()}).observe(bar)})();

  };
  SAISON.halloween = function () {

(()=>{
const bar=document.querySelector('.tp-tb--halloween'),cv=bar&&bar.querySelector('.tp-tb__saison canvas'),mq=s=>matchMedia(s).matches;
if(!cv||mq('(prefers-reduced-data: reduce)'))return;
const RM=mq('(prefers-reduced-motion: reduce)');
const cx=cv.getContext('2d'),M=Math,R=M.random,P2=M.PI*2,S=window.__tpHa={n:0,ms:0};
const BAT='#07030c',BATF='#3a2352',GLD='255,214,110',FOG='200,170,240',RIM='rgba(255,170,90,.55)';
let W,H,dpr,mob,sky,gnd,pkc,veil,fogS,tr=[],gp=[],pk=[],bats=[],em=[],fog=[],on=0,loopOn=0,vis=1,last=0,fl=0,nf=3,bolt=[],bx=0,tb=0,tt=99,wi={x:0,v:0,on:0,nx:.6},sp={x:0,y0:0};
const mk=(w,h)=>{const c=document.createElement('canvas');c.width=w*dpr;c.height=h*dpr;const g=c.getContext('2d');g.scale(dpr,dpr);return[c,g]};
const rg=(g,x,y,r,a)=>{const q=g.createRadialGradient(x,y,0,x,y,r);a.forEach((c,i)=>q.addColorStop(i/(a.length-1),c));return q};
const inT=x=>tr.some(r=>x>r[0]-6&&x<r[2]+6);
// liegt ein Punkt (mit Rand) auf einer Textzeile? dann wird das Motiv abgeblendet
const onT=(x,y,m)=>tr.some(r=>x>r[0]-m&&x<r[2]+m&&y>r[1]-m&&y<r[3]+m);
function setup(){
W=bar.clientWidth;H=bar.clientHeight;if(!W||!H)return;dpr=M.min(2,devicePixelRatio||1);
cv.width=W*dpr;cv.height=H*dpr;cx.setTransform(dpr,0,0,dpr,0,0);
const b=bar.getBoundingClientRect();tr=[];
bar.querySelectorAll('.tp-tb__item,.tp-tb__tel,.tp-tb__badge').forEach(e=>{const q=e.getBoundingClientRect();if(q.width)tr.push([q.left-b.left,q.top-b.top,q.right-b.left,q.bottom-b.top])});
tr.sort((a,c)=>a[0]-c[0]);gp=[];let x=0;tb=0;tt=99;
tr.forEach(r=>{if(r[0]-x>8)gp.push([x,r[0]]);x=M.max(x,r[2]);tb=M.max(tb,r[3]);tt=M.min(tt,r[1])});gp.push([x,W]);
mob=MOB();const gh=M.min(14,H-tb-3);
let g;[sky,g]=mk(W,H);
let q=g.createLinearGradient(0,0,0,H);q.addColorStop(0,'#0c0516');q.addColorStop(.5,'#1f0d33');q.addColorStop(.78,'#3d1640');q.addColorStop(1,'#b04a22');g.fillStyle=q;g.fillRect(0,0,W,H);
g.fillStyle=rg(g,W*.5,H*1.6,W*.45,['rgba(230,110,30,.5)','rgba(150,50,60,.15)','rgba(0,0,0,0)']);g.fillRect(0,0,W,H);
g.fillStyle=rg(g,W*.06,H*1.4,W*.25,['rgba(141,107,196,.35)','rgba(0,0,0,0)']);g.fillRect(0,0,W,H);
for(let i=0;i<W/180+2;i++){const x=R()*W,w=80+R()*160;g.fillStyle=rg(g,x,H*.12,w,['rgba(120,70,170,.22)','rgba(0,0,0,0)']);g.fillRect(x-w,0,w*2,H*.5)}
for(let i=0;i<W/14;i++){g.fillStyle=`rgba(255,240,220,${.15+R()*.5})`;g.fillRect(R()*W,R()*H*.6,R()<.15?1.5:1,R()<.15?1.5:1)}
const mg=gp.reduce((a,c)=>c[1]-c[0]>a[1]-a[0]?c:a),mr=M.max(9,M.min(H*.38,(mg[1]-mg[0]-28)/2)),mx=(mg[0]+mg[1])/2+(mg[1]-mg[0]>200?(mg[1]-mg[0])*.18:0),my=H*.44;
g.fillStyle=rg(g,mx,my,mr*3.4,['rgba(255,200,120,.5)','rgba(240,130,60,.16)','rgba(0,0,0,0)']);g.fillRect(0,0,W,H);
g.fillStyle=rg(g,mx-mr*.3,my-mr*.3,mr*1.3,['#fff4d6','#f6d79a','#e0a55c']);g.beginPath();g.arc(mx,my,mr,0,P2);g.fill();
g.fillStyle='rgba(150,90,50,.22)';[[.3,-.2,.22],[-.35,.25,.16],[.1,.42,.12],[-.2,-.4,.1]].forEach(c=>{g.beginPath();g.arc(mx+c[0]*mr,my+c[1]*mr,c[2]*mr,0,P2);g.fill()});
// Spinnennetz oben links in der Ecke (ausserhalb der Textzeile)
const x0=tr.length?tr[0][0]:W,wr=M.max(16,M.min(mob?30:34,M.hypot(x0,tt)-6));
g.strokeStyle='rgba(235,225,255,.62)';g.lineWidth=.8;g.beginPath();
const sp_=[0,.18,.36,.56,.76,1].map(f=>f*M.PI/2);
sp_.forEach(a=>{g.moveTo(0,0);g.lineTo(M.cos(a)*wr,M.sin(a)*wr)});
for(let k=1;k<=5;k++){const rr=wr*k/5.4;g.moveTo(rr,0);for(let i=1;i<sp_.length;i++){const a0=sp_[i-1],a1=sp_[i],am=(a0+a1)/2,r2=rr*.86;g.quadraticCurveTo(M.cos(am)*r2,M.sin(am)*r2,M.cos(a1)*rr,M.sin(a1)*rr)}}
g.stroke();sp.x=wr*.42;sp.y0=wr*.42;
[gnd,g]=mk(W,H);
g.fillStyle='#2a1538';g.beginPath();g.moveTo(0,H);for(let x=0;x<=W;x+=8)g.lineTo(x,H-gh*.55-M.sin(x/90)*2.5-M.sin(x/37)*1.2);g.lineTo(W,H);g.fill();
g.fillStyle=BAT;g.strokeStyle=BAT;g.beginPath();g.moveTo(0,H);for(let x=0;x<=W;x+=6)g.lineTo(x,H-3-M.sin(x/60)*1.5);g.lineTo(W,H);g.fill();
for(let x=10;x<W;x+=14+R()*26){if(inT(x)&&R()<.3)continue;const k=R(),h=gh*(.4+R()*.35),w=3+R()*3,y=H-3;
if(k<.45){g.beginPath();g.moveTo(x,y);g.lineTo(x,y-h+w/2);g.arc(x+w/2,y-h+w/2,w/2,M.PI,0);g.lineTo(x+w,y);g.fill()}
else if(k<.65){g.fillRect(x+1.2,y-h,1.4,h);g.fillRect(x,y-h*.72,3.8,1.3)}
else if(k<.8){for(let i=0;i<5;i++)g.fillRect(x+i*3,y-h*.6,1,h*.6);g.fillRect(x,y-h*.45,14,.9)}
else if(k<.88){g.lineWidth=1.3;g.beginPath();g.moveTo(x,y);g.lineTo(x+1,y-gh);g.moveTo(x+.5,y-gh*.5);g.lineTo(x-4,y-gh*.85);g.moveTo(x+.8,y-gh*.7);g.lineTo(x+5,y-gh*.95);g.moveTo(x+1,y-gh*.85);g.lineTo(x+3,y-gh);g.stroke()}}
// Kuerbisse: groesser, unten unter der Textzeile; Gesicht wird spaeter leuchtend gezeichnet
[pkc,g]=mk(W,H);pk=[];const s=M.max(6,M.min(mob?8.5:11,(H-tb)/1.75)),pf=mob?[.07,.93]:[.035,.2,.45,.62,.8,.965];
pf.forEach(f=>{const x=M.max(s*1.4,M.min(W-s*1.4,f*W)),y=H-s*.82-1;pk.push([x,y,s,R()*9]);
g.fillStyle='rgba(0,0,0,.5)';g.beginPath();g.ellipse(x,H-1,s*1.4,2,0,0,P2);g.fill();
[[-.55,.8],[.55,.8],[0,1]].forEach(c=>{g.fillStyle=rg(g,x+c[0]*s-s*.3,y-s*.4,s*1.4,['#ffb24f','#e8700f','#7a2e05']);g.beginPath();g.ellipse(x+c[0]*s,y,s*c[1]*.78,s*.82,0,0,P2);g.fill()});
g.strokeStyle='rgba(90,30,0,.7)';g.lineWidth=.8;g.beginPath();g.ellipse(x-s*.3,y,s*.32,s*.8,0,0,P2);g.ellipse(x+s*.3,y,s*.32,s*.8,0,0,P2);g.stroke();
g.fillStyle='#3c5a1c';g.beginPath();g.moveTo(x-1.2,y-s*.75);g.lineTo(x-.6,y-s-2.5);g.lineTo(x+1.6,y-s-3);g.lineTo(x+1.2,y-s*.75);g.fill()});
[veil,g]=mk(W,H);g.shadowColor='rgba(8,3,14,.75)';g.shadowBlur=14*dpr;g.shadowOffsetX=4e3*dpr;g.fillStyle='#000';
tr.forEach(r=>{g.beginPath();g.roundRect?g.roundRect(r[0]-4e3-10,r[1]-3,r[2]-r[0]+20,r[3]-r[1]+6,9):g.rect(r[0]-4e3-10,r[1]-3,r[2]-r[0]+20,r[3]-r[1]+6);g.fill()});
[fogS,g]=mk(160,40);g.scale(1,.25);g.fillStyle=rg(g,80,80,80,[`rgba(${FOG},.95)`,`rgba(${FOG},.45)`,`rgba(${FOG},0)`]);g.fillRect(0,0,160,160);
const nb=mob?5:11,ne=mob?24:60,nfg=mob?7:14;
bats=[];for(let i=0;i<nb;i++)bats.push(newBat({},1));
em=[];for(let i=0;i<ne;i++)em.push({l:0,m:0});
fog=[];for(let i=0;i<nfg;i++){const w=W*(mob?.6:.26)*(.7+R()*.6);fog.push({x:R()*W,y:H-2-R()*(H-tb-4)*.7,w,v:-(5+R()*9),a:.45+R()*.3})}
wi.on=0;wi.nx=RM?0:.6}
function newBat(b,init){const z=R();b.z=z;b.s=(mob?1:1.15)+z*(mob?.7:.9);b.v=(22+z*34)*(R()<.5?1:-1);b.x=init?R()*W:(b.v>0?-30:W+30);
const top=R()<.65;b.y0=top?8+R()*M.max(1,tt-19):M.min(H-8,tb+6+R()*4);b.a=1.5+R()*2;b.f=14+R()*8;b.p=R()*9;return b}
function bat(b,t){const s=b.s,u=M.sin(t*b.f+b.p)*4,y=b.y0+M.sin(t*1.3+b.p)*b.a;
cx.save();cx.globalAlpha=onT(b.x,y,9*s)?.3:1;cx.translate(b.x,y);cx.scale(b.v<0?-s:s,s);cx.fillStyle=b.z<.35?BATF:BAT;cx.beginPath();
[1,-1].forEach(d=>{cx.moveTo(0,-1);cx.lineTo(4*d,-2-u*.6);cx.lineTo(9*d,-u);cx.lineTo(7.5*d,.6-u*.3);cx.lineTo(6*d,.2);cx.lineTo(4.5*d,1.6);cx.lineTo(3*d,.8);cx.lineTo(1*d,2.2)});
cx.fill();cx.strokeStyle='rgba(220,180,255,.45)';cx.lineWidth=.6;cx.stroke();cx.beginPath();cx.ellipse(0,.4,1.5,2.4,0,0,P2);cx.moveTo(-1.2,-1.4);cx.lineTo(-.9,-3);cx.lineTo(0,-1.8);cx.lineTo(.9,-3);cx.lineTo(1.2,-1.4);cx.fill();
cx.fillStyle='rgba(255,90,40,.9)';cx.fillRect(-.9,-.6,.6,.6);cx.fillRect(.3,-.6,.6,.6);cx.restore()}
// Hexe auf dem Besen, fliegt oben ueber der Textzeile von links nach rechts
function witch(t){const k=mob?.88:1.05,y=M.min(tt-5,17.5*k)+M.sin(t*2.2)*1,x=wi.x;
cx.save();cx.translate(x,y);cx.rotate(-.06+M.sin(t*2.2)*.04);cx.scale(k,k);cx.fillStyle=BAT;cx.strokeStyle=RIM;cx.lineWidth=.7;
cx.beginPath();cx.moveTo(-13,3.2);cx.lineTo(12,1.2);cx.lineTo(12,2.4);cx.lineTo(-13,4.4);cx.closePath();
cx.moveTo(-12,3.6);cx.lineTo(-20,-.5-M.sin(t*14)*.8);cx.lineTo(-21,3.8);cx.lineTo(-20,8+M.sin(t*14)*.8);cx.closePath();
cx.moveTo(-5,3.2);cx.lineTo(4,2.6);cx.lineTo(2,-4);cx.lineTo(-1,-5);cx.quadraticCurveTo(-7,-3,-11-M.sin(t*9)*1.2,1+M.sin(t*9));cx.closePath();
cx.moveTo(2,2.8);cx.lineTo(4.5,6);cx.lineTo(6,6);cx.lineTo(3.5,2.6);
cx.moveTo(1,-5.6);cx.arc(.2,-6.6,2,0,P2);cx.moveTo(2.2,-6.6);cx.lineTo(3.8,-5.8);cx.lineTo(2.1,-5.5);
cx.moveTo(-4.4,-8);cx.lineTo(4.4,-8.6);cx.lineTo(4.2,-7.6);cx.lineTo(-4.2,-7);cx.closePath();
cx.moveTo(-2.4,-8.2);cx.lineTo(2.4,-8.5);cx.lineTo(-3.5-M.sin(t*3),-15.5);cx.closePath();
cx.moveTo(.5,-.5);cx.lineTo(6,1.8);cx.lineTo(6,2.6);cx.lineTo(0,.6);
cx.fill();cx.stroke();cx.restore()}
function spider(t){const x=sp.x,yb=sp.y0,y=yb+6+(M.sin(t*.9)*.5+.5)*(mob?6:9);
cx.strokeStyle='rgba(235,225,255,.55)';cx.lineWidth=.6;cx.beginPath();cx.moveTo(x,yb-6);cx.lineTo(x,y);cx.stroke();
cx.save();cx.translate(x,y);cx.strokeStyle=BAT;cx.lineWidth=.9;cx.beginPath();
for(let i=0;i<4;i++){const a=.35+i*.32,w=M.sin(t*6+i)*.4;[1,-1].forEach(d=>{cx.moveTo(0,1);cx.lineTo(d*4.2,1-3*M.cos(a)+w);cx.lineTo(d*5.6,3.5-i*.4+w)})}
cx.stroke();cx.fillStyle=BAT;cx.beginPath();cx.arc(0,2.6,2.8,0,P2);cx.arc(0,-.4,1.6,0,P2);cx.fill();
cx.strokeStyle='rgba(220,180,255,.5)';cx.lineWidth=.5;cx.beginPath();cx.arc(0,2.6,2.8,0,P2);cx.stroke();
cx.fillStyle='rgba(255,60,40,.95)';cx.fillRect(-.9,-.8,.6,.6);cx.fillRect(.3,-.8,.6,.6);cx.restore()}
function face(x,y,s,I){
cx.fillStyle=`rgba(${GLD},${I})`;cx.beginPath();
cx.moveTo(x-s*.62,y-s*.02);cx.lineTo(x-s*.36,y-s*.5);cx.lineTo(x-s*.12,y-s*.02);
cx.moveTo(x+s*.62,y-s*.02);cx.lineTo(x+s*.36,y-s*.5);cx.lineTo(x+s*.12,y-s*.02);
cx.moveTo(x-s*.1,y+s*.2);cx.lineTo(x,y+s*.04);cx.lineTo(x+s*.1,y+s*.2);
cx.moveTo(x-s*.7,y+s*.28);cx.quadraticCurveTo(x,y+s*.42,x+s*.7,y+s*.28);cx.quadraticCurveTo(x,y+s*.95,x-s*.7,y+s*.28);cx.fill();
cx.fillStyle='#8a3a08';cx.beginPath();cx.moveTo(x-s*.36,y+s*.33);cx.lineTo(x-s*.22,y+s*.5);cx.lineTo(x-s*.08,y+s*.35);cx.moveTo(x+s*.08,y+s*.35);cx.lineTo(x+s*.22,y+s*.5);cx.lineTo(x+s*.36,y+s*.33);cx.fill()}
function step(t,dt){
cx.clearRect(0,0,W,H);cx.drawImage(sky,0,0,W,H);
nf-=dt;if(nf<0&&!RM){nf=4+R()*6;fl=1;const g=gp.filter(g=>g[1]-g[0]>40);bolt=[];
if(g.length){const k=g[(R()*g.length)|0];bx=k[0]+20+R()*(k[1]-k[0]-40);let x=bx,y=0;bolt.push([x,y]);while(y<H*.5){y+=3+R()*4;x+=(R()-.5)*7;bolt.push([x,y])}}else bx=R()*W}
if(fl>0){fl=M.max(0,fl-dt*2.6);const I=fl*(.55+.45*M.abs(M.sin(t*40)));cx.globalCompositeOperation='lighter';
cx.fillStyle=rg(cx,bx,0,H*2.4,[`rgba(170,150,255,${.32*I})`,'rgba(0,0,0,0)']);cx.fillRect(0,0,W,H);
if(bolt.length&&fl>.45){cx.strokeStyle=`rgba(235,225,255,${I})`;cx.lineWidth=1.1;cx.beginPath();bolt.forEach((p,i)=>i?cx.lineTo(p[0],p[1]):cx.moveTo(p[0],p[1]));cx.stroke()}
cx.globalCompositeOperation='source-over'}
bats.forEach(b=>{b.x+=b.v*dt;if(b.x<-40||b.x>W+40)newBat(b);if(b.z<.35)bat(b,t)});
if(!wi.on){wi.nx-=dt;if(wi.nx<=0){wi.on=1;wi.v=mob?55:120;wi.x=RM?W*.18:-30}}
if(wi.on){wi.x+=wi.v*dt;witch(t);if(wi.x>W+30){wi.on=0;wi.nx=7+R()*6}}
spider(t);
cx.drawImage(gnd,0,0,W,H);
fog.forEach(f=>{f.x+=f.v*dt;if(f.x<-f.w)f.x=W;const h=M.min(22,f.w*.09);cx.globalAlpha=f.a*(.75+.25*M.sin(t*.5+f.y));cx.drawImage(fogS,f.x,f.y-h/2,f.w,h)});cx.globalAlpha=1;cx.drawImage(pkc,0,0,W,H);
cx.globalCompositeOperation='lighter';
pk.forEach(p=>{const I=.75+.25*M.sin(t*9+p[3])*M.sin(t*3.7+p[3]),x=p[0],y=p[1],s=p[2];
cx.fillStyle=rg(cx,x,y,s*3.2,[`rgba(255,140,40,${.4*I})`,'rgba(0,0,0,0)']);cx.fillRect(x-s*3.2,y-s*3.2,s*6.4,s*6.4);
if(R()<dt*(mob?5:9)){const e=em.find(e=>e.l<=0);if(e){e.x=x+(R()-.5)*s;e.y=y-s;e.vx=(R()-.5)*8;e.vy=-(8+R()*12);e.m=e.l=1+R()*1.4;e.r=.4+R()*.6}}});
em.forEach(e=>{if(e.l<=0)return;e.l-=dt;e.x+=(e.vx+M.sin(t*3+e.y)*6)*dt;e.y+=e.vy*dt;
let a=M.min(1,e.l/e.m*1.6);if(inT(e.x))a*=M.max(0,M.min(1,(e.y-tb-2)/8));if(a<=0)return;
cx.fillStyle=`rgba(${GLD},${a})`;cx.beginPath();cx.arc(e.x,e.y,e.r,0,P2);cx.fill();cx.fillStyle=`rgba(255,110,30,${a*.22})`;cx.beginPath();cx.arc(e.x,e.y,e.r*3,0,P2);cx.fill()});
cx.globalCompositeOperation='source-over';
pk.forEach(p=>face(p[0],p[1],p[2],.8+.2*M.sin(t*9+p[3])*M.sin(t*3.7+p[3])));
bats.forEach(b=>{if(b.z>=.35)bat(b,t)});
cx.drawImage(veil,0,0,W,H)}
function still(){if(!W)return;wi.on=1;wi.x=W*.2;step(3,0)}
function loop(ts){if(!on){loopOn=0;return}requestAnimationFrame(loop);const t=ts/1e3,dt=M.min(.05,last?t-last:.016);last=t;const p=performance.now();step(t,dt);S.n++;S.ms+=performance.now()-p}
function upd(){on=vis&&!document.hidden&&W>0;if(on&&!loopOn){loopOn=1;last=0;requestAnimationFrame(loop)}}
new ResizeObserver(()=>{setup();RM?still():upd()}).observe(bar);
if(RM)return;
new IntersectionObserver(e=>{vis=e[0].isIntersecting;upd()}).observe(bar);
document.addEventListener('visibilitychange',upd);})();

  };
  SAISON.herbst = function () {

/* Saison-Banner Herbst: Canvas-2D, goldener Oktobernachmittag mit Wind.
   Echte Blattformen (Ahorn, Eiche, Birke) in 4 Herbstfarben, 3 Tiefen, kippen und drehen sich im Wind;
   Windboeen-Schlieren, Baumreihe mit bunten Kronen, grosse Baeume/Kuerbisse/Pilze nur in den textfreien Luecken,
   tiefe Sonne, Vogelschwarm, Laub am Boden, warmer Dunst. Ein rAF, Pause bei verdeckter Seite/Leiste. */
(function(){
var bar=document.querySelector('.tp-tb--herbst'),host=bar&&bar.querySelector('.tp-tb__saison');if(!host)return;
var cv=document.createElement('canvas'),c=cv.getContext('2d');if(!c)return;host.appendChild(cv);
var RM=matchMedia('(prefers-reduced-motion: reduce)'),M=Math,PI2=M.PI*2,sin=M.sin,cos=M.cos;
var W=0,H=0,D=1,mob=0,t0=18,t1=42,gy=51,bg,fg,sc,glow,LS=[],P=[],Z=[],B=[],TX=[],GP=[],T=0,last=0,raf=0,vis=1,gust=0,gn=2.5,gl=0,fl={x:-99,n:4};
var COL=[['#d8401f','#8f2410'],['#ee8a22','#a4500f'],['#f2c23a','#a87a14'],['#a8642c','#5e3313']];
function off(w,h){var o=document.createElement('canvas');o.width=w;o.height=h;return o}
function R(a,b){return a+M.random()*(b-a)}
function rnd(s){return function(){s=(s*16807)%2147483647;return s/2147483647}}
/* Blatt-Sprites: 0 Ahorn, 1 Eiche, 2 Birke; je 4 Farben */
var MAP=[[0,-1],[.13,-.62],[.42,-.8],[.36,-.42],[.88,-.5],[.66,-.22],[.95,.02],[.48,.12],[.56,.4],[.14,.28],[.06,.5]];
function leafPath(g,k){var i,u,w,s=26;g.beginPath();
 if(k==0){g.moveTo(0,-s);for(i=1;i<MAP.length;i++)g.lineTo(MAP[i][0]*s,MAP[i][1]*s);for(i=MAP.length-1;i>0;i--)g.lineTo(-MAP[i][0]*s,MAP[i][1]*s)}
 else{var hw=k==1?.46:.56;var pts=[];for(i=0;i<=24;i++){u=i/24;w=hw*M.pow(sin(M.PI*u),k==1?.7:.85)*(k==2?(1-.25*u):1);
  if(k==1)w*=.62+.38*M.abs(sin(u*M.PI*4.5));else w*=1-.05*(i%2);pts.push([w*s,(-1+u*1.7)*s])}
  g.moveTo(0,-s);for(i=0;i<pts.length;i++)g.lineTo(pts[i][0],pts[i][1]);for(i=pts.length-1;i>=0;i--)g.lineTo(-pts[i][0],pts[i][1])}
 g.closePath()}
(function(){for(var k=0;k<3;k++)for(var f=0;f<4;f++){var o=off(64,64),g=o.getContext('2d');g.translate(32,30);
 leafPath(g,k);var l=g.createLinearGradient(-20,-24,20,20);l.addColorStop(0,COL[f][0]);l.addColorStop(1,COL[f][1]);g.fillStyle=l;g.fill();
 g.strokeStyle='rgba(60,25,5,.55)';g.lineWidth=1.6;g.stroke();
 g.strokeStyle='rgba(70,30,8,.6)';g.lineWidth=1.4;g.beginPath();g.moveTo(0,-20);g.lineTo(0,30);
 if(k==0){g.moveTo(0,4);g.lineTo(18,-12);g.moveTo(0,4);g.lineTo(-18,-12);g.moveTo(0,8);g.lineTo(14,6);g.moveTo(0,8);g.lineTo(-14,6)}
 else{for(var y=-14;y<10;y+=7){g.moveTo(0,y+4);g.lineTo(8,y-2);g.moveTo(0,y+4);g.lineTo(-8,y-2)}}g.stroke();LS.push(o)}})();
glow=off(64,64);(function(g){var r=g.createRadialGradient(32,32,0,32,32,32);r.addColorStop(0,'rgba(255,214,140,.9)');r.addColorStop(.4,'rgba(255,170,70,.35)');r.addColorStop(1,'rgba(255,140,40,0)');g.fillStyle=r;g.fillRect(0,0,64,64)})(glow.getContext('2d'));
/* Textflaechen messen: grosse Motive nur in den Luecken */
function measure(){var b=bar.getBoundingClientRect(),e=bar.querySelectorAll('.tp-tb__item,.tp-tb__tel'),i,r;TX=[];
 for(i=0;i<e.length;i++){r=e[i].getBoundingClientRect();if(r.width&&r.left-b.left<W)TX.push([M.max(0,r.left-b.left-8),M.min(W,r.right-b.left+8)])}
 TX.sort(function(a,b){return a[0]-b[0]});GP=[];var x=0;for(i=0;i<TX.length;i++){if(TX[i][0]-x>40)GP.push([x,TX[i][0]]);x=M.max(x,TX[i][1])}if(W-x>40)GP.push([x,W])}
function inText(x){for(var i=0;i<TX.length;i++)if(x>TX[i][0]&&x<TX[i][1])return 1;return 0}
function pumpkin(g,x,y,r){var i,l;g.fillStyle='rgba(40,15,0,.35)';g.beginPath();g.ellipse(x,y+.5,r*1.3,r*.3,0,0,PI2);g.fill();
 for(i=-2;i<=2;i++){l=g.createLinearGradient(x,y-r*1.6,x,y);l.addColorStop(0,'#f49a2c');l.addColorStop(1,'#b8560f');g.fillStyle=l;g.beginPath();g.ellipse(x+i*r*.36,y-r*.78,r*(.58-.08*M.abs(i)),r*.8,0,0,PI2);g.fill();
  g.strokeStyle='rgba(110,45,5,.7)';g.lineWidth=.6;g.stroke()}
 g.fillStyle='rgba(255,225,150,.45)';g.beginPath();g.ellipse(x-r*.35,y-r*1.15,r*.18,r*.35,-.3,0,PI2);g.fill();
 g.strokeStyle='#4d5a1e';g.lineWidth=M.max(1.2,r*.22);g.lineCap='round';g.beginPath();g.moveTo(x,y-r*1.5);g.quadraticCurveTo(x+r*.1,y-r*1.95,x+r*.4,y-r*2.05);g.stroke()}
function mushroom(g,x,y,s){g.fillStyle='#efe6d2';g.fillRect(x-s*.18,y-s*.75,s*.36,s*.75);g.fillStyle='#c8281a';g.beginPath();g.ellipse(x,y-s*.75,s*.6,s*.45,0,M.PI,0);g.fill();
 g.fillStyle='#fff6e6';[[-.3,-.92],[.12,-1.02],[.33,-.82],[-.05,-.85]].forEach(function(d){g.beginPath();g.arc(x+d[0]*s,y+d[1]*s,s*.08+.3,0,PI2);g.fill()})}
function crown(g,x,y,rr,r,k){var i,a,d,cs=['#c4361a','#e0741c','#eeb232','#9e4f1d','#d85a1a'];
 g.fillStyle='rgba(70,25,6,.8)';g.beginPath();g.ellipse(x,y+rr*.12,rr*1.05,rr*.78,0,0,PI2);g.fill();for(i=0;i<(k||14)*2;i++){a=r()*PI2;d=M.sqrt(r())*rr*.8;g.fillStyle=cs[(r()*cs.length)|0];g.globalAlpha=.9;g.beginPath();g.arc(x+cos(a)*d*1.15,y+sin(a)*d*.75-rr*.08,rr*(.16+r()*.16),0,PI2);g.fill()}
 g.globalAlpha=.35;g.fillStyle='#ffd27a';for(i=0;i<6;i++){g.beginPath();g.arc(x-rr*.3+r()*rr*.5,y-rr*.4+r()*rr*.3,rr*.15,0,PI2);g.fill()}g.globalAlpha=1}
function branch(g,x,y,a,l,w,n,r){var x2=x+cos(a)*l,y2=y+sin(a)*l;g.lineWidth=w;g.beginPath();g.moveTo(x,y);g.lineTo(x2,y2);g.stroke();
 if(n>0){branch(g,x2,y2,a-.35-r()*.3,l*.72,w*.65,n-1,r);branch(g,x2,y2,a+.3+r()*.3,l*.7,w*.65,n-1,r)}}
function bigTree(g,x,h,r,bare){g.strokeStyle='#3a1f0e';g.lineCap='round';var ty=gy-h*.45;g.lineWidth=h*.09;g.beginPath();g.moveTo(x,gy);g.lineTo(x,ty);g.stroke();
 if(bare){branch(g,x,ty+4,-M.PI/2-.5,h*.3,h*.05,3,r);branch(g,x,ty+2,-M.PI/2+.5,h*.3,h*.05,3,r);branch(g,x,ty,-M.PI/2,h*.28,h*.05,3,r);
  g.fillStyle='#e9a22b';for(var i=0;i<5;i++){g.beginPath();g.ellipse(x+R(-h*.3,h*.3),ty-R(0,h*.35),1.6,1,r()*3,0,PI2);g.fill()}}
 else{branch(g,x,ty,-M.PI/2-.6,h*.22,h*.04,2,r);branch(g,x,ty,-M.PI/2+.6,h*.22,h*.04,2,r);crown(g,x,gy-h*.68,h*.36,r,22)}}
function build(){
 var g,x,i,r=rnd(11),gs;
 bg=off(W*D,H*D);g=bg.getContext('2d');g.scale(D,D);
 var l=g.createLinearGradient(0,0,0,H);l.addColorStop(0,'#2a1408');l.addColorStop(.45,'#3c1e0c');l.addColorStop(.78,'#6a3512');l.addColorStop(1,'#a65a1c');g.fillStyle=l;g.fillRect(0,0,W,H);
 /* tiefe Sonne in der breitesten Luecke rechts (sonst am Rand) */
 gs=GP.filter(function(q){return q[1]>W*.5}).sort(function(a,b){return (b[1]-b[0])-(a[1]-a[0])})[0];
 var sx=mob?W-30:(gs&&gs[1]-gs[0]>110?gs[0]+(gs[1]-gs[0])*.52:W-60),sy=mob?7:gy-13,sr=mob?5.5:12;
 g.globalCompositeOperation='lighter';g.drawImage(glow,sx-(mob?30:80),sy-(mob?30:80),mob?60:160,mob?60:160);g.globalCompositeOperation='source-over';
 l=g.createRadialGradient(sx,sy,0,sx,sy,sr);l.addColorStop(0,'#fff1c4');l.addColorStop(.7,'#ffc65a');l.addColorStop(1,'#f39a2a');g.fillStyle=l;g.beginPath();g.arc(sx,sy,sr,0,PI2);g.fill();
 /* warmer Dunst am Horizont */
 l=g.createLinearGradient(0,gy-16,0,gy);l.addColorStop(0,'rgba(255,170,80,0)');l.addColorStop(1,'rgba(255,170,80,.25)');g.fillStyle=l;g.fillRect(0,gy-16,W,16);
 /* Baumreihe: bunte Kronen + kahle Aeste, klein */
 for(x=R(2,12);x<W;x+=R(mob?10:12,mob?22:28)){var h=(mob?8:11)+r()*(mob?5:7);
  if(r()<.22){g.strokeStyle='rgba(40,20,8,.9)';g.lineCap='round';branch(g,x,gy,-M.PI/2,h*.45,1.2,3,r)}
  else{g.fillStyle='#2e170a';g.fillRect(x-.6,gy-h*.5,1.2,h*.5);g.globalAlpha=.75;crown(g,x,gy-h*.62,h*.38,r,7);g.globalAlpha=1}}
 fg=off(W*D,H*D);g=fg.getContext('2d');g.scale(D,D);
 /* Boden mit Laub */
 l=g.createLinearGradient(0,gy-2,0,H);l.addColorStop(0,'#5a2c10');l.addColorStop(1,'#3a1c0a');g.fillStyle=l;g.beginPath();g.moveTo(0,H);for(x=0;x<=W+6;x+=6)g.lineTo(x,gy+1.2*sin(x*.03)+.8*sin(x*.11));g.lineTo(W,H);g.fill();
 var cs=['#d8401f','#ee8a22','#f2c23a','#a8642c','#c4361a'];for(i=0;i<W*(mob?.6:.55);i++){x=r()*W;g.fillStyle=cs[(r()*5)|0];g.globalAlpha=.4+r()*.4;g.beginPath();g.ellipse(x,gy+1.5+r()*(H-gy),1.2+r()*1.3,.7+r()*.5,r()*3,0,PI2);g.fill()}g.globalAlpha=1;
 /* grosse Motive in den Luecken */
 for(i=0;i<GP.length;i++){var a=GP[i][0],b=GP[i][1],w=b-a;
  if(!mob&&w>=70){var sg=GP[i]==gs;x=a+(sg?26:M.min(45,w*.25));bigTree(g,x,gy-2,r,0);pumpkin(g,x+(sg?22:26),gy+1,sg?6:9);if(!sg)pumpkin(g,x+44,gy+1,6);mushroom(g,x-16,gy+1,8);
   if(w>=150){bigTree(g,b-(sg?18:34),gy-6,r,1);if(!sg)pumpkin(g,b-66,gy+1,7.5);mushroom(g,b-(sg?34:12),gy+1,6.5);mushroom(g,b-(sg?28:6),gy+1.5,4.5)}}}
 /* kleine Kuerbisse/Pilze unter der Textzeile */
 for(x=mob?40:120;x<W-10;x+=mob?R(70,110):R(150,230)){if(!mob&&!inText(x))continue;r()<.6?pumpkin(g,x,gy+1.5,mob?4:5):mushroom(g,x,gy+1.5,mob?5:6)}
 sc=c.createLinearGradient(0,t0-8,0,t1+8);sc.addColorStop(0,'rgba(20,8,2,0)');sc.addColorStop(.3,'rgba(20,8,2,.5)');sc.addColorStop(.7,'rgba(20,8,2,.5)');sc.addColorStop(1,'rgba(20,8,2,0)');
}
function seed(p,edge){p.x=edge?R(-40,-8):R(0,W);p.y=R(-6,H-4)}
function init(){
 var n=mob?[18,14,9]:[42,34,22],k=0,z,i,p;
 for(z=0;z<3;z++)for(i=0;i<n[z];i++){p=P[k]||(P[k]={});k++;p.z=z;seed(p,0);p.k=M.random()<.45?0:M.random()<.5?1:2;p.f=p.k==2?(M.random()<.7?2:1):(M.random()*4)|0;
  p.s=[4,6.5,(mob?9.5:12.5)][z]*R(.85,1.2);p.v=[5,9,14][z]*R(.7,1.3);p.a=R(0,6.3);p.va=R(-3,3);p.fp=R(0,6.3);p.fv=R(2,5);p.w=R(.5,1.5);p.al=[.5,.8,1][z]}
 P.length=k;for(i=0;i<(mob?6:10);i++){p=Z[i]||(Z[i]={});p.l=0}Z.length=mob?6:10;
 for(i=0;i<(mob?5:7);i++){B[i]=B[i]||{};B[i].dx=-i*(mob?6:8)+(i%2)*3;B[i].dy=(i%2?-1:1)*(i>>1)*(mob?1.6:2.2);B[i].p=R(0,6)}B.length=mob?5:7}
function size(){
 var w=bar.clientWidth,h=bar.clientHeight;if(!w||!h||(w==W&&h==H))return;W=w;H=h;D=M.min(2,devicePixelRatio||1);mob=MOB();
 t0=mob?15:18;t1=mob?35:42;gy=H-(mob?6:9);cv.width=W*D;cv.height=H*D;measure();build();init();if(!raf)draw(0)}
function draw(dt){
 T+=dt;c.setTransform(D,0,0,D,0,0);c.globalCompositeOperation='source-over';c.globalAlpha=1;c.drawImage(bg,0,0,W,H);
 var i,p,a,x,y,s,q,f;
 /* Windboeen: Grundwind + Stoss alle 4-7 s */
 if(T>gn){gn=T+R(4,7);gl=1.6}gl=M.max(0,gl-dt);gust=gl>0?sin(M.PI*gl/1.6):0;var wind=(mob?22:30)+(mob?55:85)*gust+6*sin(T*.4);
 /* Vogelschwarm oben */
 if(T>fl.n&&fl.x<-60){fl.x=-10;fl.y=mob?R(4,9):R(5,11)}
 if(fl.x>-60){fl.x+=(mob?26:38)*dt;c.strokeStyle='rgba(30,14,5,.85)';c.lineWidth=1.1;c.lineCap='round';c.beginPath();
  for(i=0;i<B.length;i++){x=fl.x+B[i].dx;y=fl.y+B[i].dy;a=(mob?2.2:2.8)*(.4+.6*M.abs(sin(T*7+B[i].p)));q=mob?2.6:3.4;c.moveTo(x-q,y-a);c.quadraticCurveTo(x-q*.4,y-a*.2,x,y);c.quadraticCurveTo(x+q*.4,y-a*.2,x+q,y-a)}c.stroke();
  if(fl.x-40>W){fl.x=-99;fl.n=T+R(5,9)}}
 c.fillStyle=sc;for(i=0;i<TX.length;i++){c.globalAlpha=.5;c.fillRect(TX[i][0]-22,t0-8,TX[i][1]-TX[i][0]+44,t1-t0+16);c.fillRect(TX[i][0]-8,t0-8,TX[i][1]-TX[i][0]+16,t1-t0+16)}c.globalAlpha=1;
 /* Windschlieren */
 c.lineCap='round';for(i=0;i<Z.length;i++){p=Z[i];
  if(p.l<=0&&gust>.3&&M.random()<dt*6){p.l=1;p.x=R(-60,W*.8);p.y=M.random()<.5?R(3,t0-4):R(t1+2,H-6);p.len=R(40,110)*(mob?.6:1);p.v=R(160,240)}
  if(p.l>0){p.l-=dt*.9;p.x+=p.v*dt;a=sin(M.PI*p.l)*.32*(inText(p.x)?.4:1);c.strokeStyle='rgba(255,226,170,'+a.toFixed(3)+')';c.lineWidth=1;
   c.beginPath();c.moveTo(p.x,p.y);c.bezierCurveTo(p.x+p.len*.3,p.y-3,p.x+p.len*.6,p.y+3,p.x+p.len,p.y-1);c.stroke()}}
 /* Blaetter in 3 Tiefen; vor Tiefe 2 der Vordergrund */
 for(i=0;i<P.length;i++){p=P[i];if(p.z==2&&P[i-1].z<2){c.setTransform(D,0,0,D,0,0);c.globalAlpha=1;c.drawImage(fg,0,0,W,H)}
  p.x+=(wind*(.55+.3*p.z)*p.w+sin(T*1.3+p.fp)*8)*dt;p.y+=(p.v*(1-.5*gust)+sin(T*p.fv*.5+p.fp)*10-gust*6)*dt;
  p.a+=(p.va+gust*4*(p.va<0?-1:1))*dt;
  if(p.x>W+14){p.x=R(-30,-10);p.y=R(-6,H-6)}if(p.y>gy+4){p.y=R(-12,-4);p.x=R(-20,W)}else if(p.y<-14)p.y=H*.5;
  f=cos(T*p.fv+p.fp);s=p.s;
  a=p.al*((p.y>t0-4&&p.y<t1+3&&inText(p.x))?(p.z==2?.28:.4):1);c.globalAlpha=a;
  q=(.25+.75*M.abs(f))*(f<0?-1:1);x=cos(p.a);y=sin(p.a);
  c.setTransform(D*x*q,D*y*q,-D*y,D*x,D*p.x,D*p.y);c.drawImage(LS[p.k*4+p.f],-s,-s,s*2,s*2)}
 c.setTransform(D,0,0,D,0,0);c.globalAlpha=1}
function loop(n){raf=requestAnimationFrame(loop);var dt=last?M.min(.05,(n-last)/1e3):0;last=n;draw(dt)}
function run(){var on=vis&&!document.hidden&&!RM.matches;if(on&&!raf){last=0;raf=requestAnimationFrame(loop)}else if(!on&&raf){cancelAnimationFrame(raf);raf=0}}
if(window.ResizeObserver)new ResizeObserver(size).observe(bar);else addEventListener('resize',size);
if(window.IntersectionObserver)new IntersectionObserver(function(e){vis=e[e.length-1].isIntersecting;run()}).observe(bar);
document.addEventListener('visibilitychange',run);RM.addEventListener&&RM.addEventListener('change',function(){run();if(!raf)draw(0)});
size();run();
})();

  };
  if (SAISON[s]) SAISON[s]();
})();
