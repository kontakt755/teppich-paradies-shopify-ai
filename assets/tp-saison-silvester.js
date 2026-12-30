/* Saison-Banner Silvester: Feuerwerk mit echter Flugbahn (Luftwiderstand, Schwerkraft, Nachgluehen),
   Berliner Silhouette, die im Licht der Raketen aufleuchtet, Spiegelung im Wasser, neue Jahreszahl in Gold (erst ab 1. Januar).
   Sparsam: Funken gleicher Farbe, Helligkeit und Dicke werden gesammelt und in einem Strich gemalt,
   Himmels- und Horizontschein einer Explosion sind ein gemeinsames kleines Bild. */
tpSaison('silvester', function () {
  var raketen = [], sterne = [], blitze = [], naechste = 0, jahr, kante, wasser, n = 0;
  var F = [['255,214,120', '255,150,60'], ['255,110,120', '230,40,80'], ['130,205,255', '70,120,255'], ['150,255,190', '40,200,130'], ['225,160,255', '150,80,240'], ['255,245,225', '255,200,120']];
  var bund = [], voll = [], kerne = [], STUFEN = 12, DICKEN = 3; /* bund[Farbe, Helligkeit, Dicke] = Strecken x0,y0,x1,y1 */
  function sammeln(farbe, hell, dick, x0, y0, x1, y1) {
    var k = (farbe * (STUFEN + 1) + hell) * DICKEN + dick, b = bund[k] || (bund[k] = []), u = x0 - x1, v = y0 - y1, q = .4 / (Math.sqrt(u * u + v * v) || 1);
    if (!b.length) voll.push(k); u *= q; v *= q; b.push(x0 + u, y0 + v, x1 - u, y1 - v); /* .4 px laenger statt runder Enden: sieht gleich aus, malt sich leichter */
  }
  function malen(c) {
    var i, j, k, b, h; c.lineCap = 'butt';
    for (i = 0; i < voll.length; i++) {
      k = voll[i]; b = bund[k]; h = (k / DICKEN | 0) % (STUFEN + 1); j = k / DICKEN / (STUFEN + 1) | 0;
      c.strokeStyle = 'rgba(' + F[j >> 1][j & 1] + ',' + (h / STUFEN).toFixed(2) + ')'; c.lineWidth = .55 + .5 * (k % DICKEN + .5) / DICKEN;
      c.beginPath(); for (j = 0; j < b.length; j += 4) { c.moveTo(b[j], b[j + 1]); c.lineTo(b[j + 2], b[j + 3]); } c.stroke(); b.length = 0;
    }
    voll.length = 0;
    for (h = 1; h <= STUFEN; h++) if ((b = kerne[h]) && b.length) {
      c.fillStyle = 'rgba(255,250,235,' + (h / STUFEN * .85).toFixed(2) + ')'; for (j = 0; j < b.length; j += 2) c.fillRect(b[j] - .4, b[j + 1] - .4, .8, .8); b.length = 0;
    }
  }
  function schein(e, x, y, r, f) { /* Himmel und Horizont in Viertelgroesse, beim Malen weich vergroessert */
    var h = r * 1.7, o = e.blatt(h * 2, e.H, .25); o.g.globalCompositeOperation = 'lighter';
    e.licht(o.g, h, y, r * 1.5, f, r > 74 ? .6 : .34); e.licht(o.g, h, kante - 3, h, f, .4);
    return { x: x, l: 1, f: f, b: o, h: h };
  }
  function platzen(e, r) {
    var i, m, a, q, v, art = r.art, f = r.f, g = (r.f + 2) % F.length;
    m = (art === 'weide' ? 60 : art === 'ring' ? 34 : 84) * (r.gr ? 1 : .6) * (e.mob ? .8 : 1);
    for (i = 0; i < m; i++) {
      a = art === 'ring' ? i / m * e.PI2 : Math.random() * e.PI2;
      q = art === 'ring' ? 1 : Math.sqrt(1 - Math.pow(Math.random() * 2 - 1, 2)); /* Kugel, von der Seite gesehen */
      v = r.k * (art === 'ring' ? e.R(.94, 1.02) : q * e.R(.88, 1.04));
      sterne.push({ x: r.x, y: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * (art === 'ring' ? .42 : 1), l: 1, t: 0, d: art === 'weide' ? e.R(.3, .42) : e.R(.44, .72), f: art === 'zwei' && q < .6 ? g : f, w: art === 'weide', g: Math.random() < .3 });
    }
    blitze.push(schein(e, r.x, r.y, r.k * 1.25, F[f][0]));
  }
  function start(e, sofort) {
    var z = null, P = e.zonen.filter(function (q) { return q.w > 46; }), x, y, gr; n++;
    if (P.length && n % 5 < 3) { z = P[(n * 7) % P.length]; x = e.R(z.l + z.w * .2, z.r - z.w * .2); y = e.R(17, 25); gr = true; } else { x = e.R(e.W * .06, e.W * .94); y = e.R(7, 11); gr = false; }
    var r = { x: x, y: y, gr: gr, k: (gr ? e.R(66, 84) : e.R(40, 54)) * (e.mob ? .8 : 1), f: (Math.random() * F.length) | 0, art: ['kugel', 'zwei', 'weide', 'kugel', 'ring'][(Math.random() * 5) | 0], t: sofort ? 0 : 1 };
    r.sx = x + e.R(-10, 10); raketen.push(r);
  }
  function stadt(g, e, z, grund, hoch, farbe, licht, ab) {
    var x, w, h, i, j, y; g.fillStyle = farbe;
    for (x = -6; x < e.W + 6; x += w + z(-1, 2)) {
      w = z(7, 21); h = hoch * (.42 + .58 * Math.abs(Math.sin(x * .011 + ab) * Math.sin(x * .037 + ab * 2))) * z(.75, 1.1); y = grund - h; g.fillStyle = farbe;
      g.fillRect(x, y, w, h + 1); i = z();
      if (i < .22) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + w / 2, y - w * .28); g.lineTo(x + w, y); g.fill(); } else if (i < .36) g.fillRect(x + w * .3, y - 2.4, w * .3, 2.6); else if (i < .46) g.fillRect(x + w * .5, y - 5, .7, 5);
      if (licht) for (i = 1.6; i < w - 1.8; i += 2.5) for (j = y + 1.8; j < grund - 1.4; j += 2.7) if (z() < .3) { g.fillStyle = z() < .75 ? 'rgba(255,205,120,' + z(.45, .95) + ')' : 'rgba(190,215,255,.6)'; g.fillRect(x + i, j, 1.05, 1.25); }
    }
  }
  function turm(g, x, b, h) { /* Fernsehturm */
    var v = g.createLinearGradient(x - h * .035, 0, x + h * .035, 0); v.addColorStop(0, '#7f8ab8'); v.addColorStop(1, '#28305c'); g.fillStyle = v; g.beginPath(); g.moveTo(x - h * .035, b); g.lineTo(x - h * .012, b - h * .62); g.lineTo(x + h * .012, b - h * .62); g.lineTo(x + h * .035, b); g.fill();
    g.fillRect(x - .45, b - h, .9, h * .34); g.fillRect(x - h * .014, b - h * .8, h * .028, h * .12);
    v = g.createRadialGradient(x - h * .02, b - h * .685, .4, x, b - h * .66, h * .06); v.addColorStop(0, '#aeb9dc'); v.addColorStop(.5, '#4a5688'); v.addColorStop(1, '#141b3a'); g.fillStyle = v; g.beginPath(); g.arc(x, b - h * .66, h * .055, 0, 7); g.fill();
    g.fillStyle = '#ff5a4a'; g.fillRect(x - .7, b - h - .6, 1.4, 1.4); g.fillStyle = '#ffd27a'; for (var i = -2; i <= 2; i++) g.fillRect(x + i * h * .019 - .4, b - h * .662, .8, .8);
  }
  function tor(g, x, b, s) { /* Brandenburger Tor, angestrahlt */
    var i; g.fillStyle = g.strokeStyle = '#c99b58'; g.fillRect(x - 10 * s, b - 7.4 * s, 20 * s, 1.9 * s); g.fillRect(x - 6.5 * s, b - 9 * s, 13 * s, 1.7 * s); g.fillRect(x - 10.6 * s, b - .8 * s, 21.2 * s, .9 * s);
    for (i = 0; i < 6; i++) g.fillRect(x - 9.6 * s + i * 3.56 * s, b - 5.7 * s, 1.35 * s, 5.2 * s);
    g.fillStyle = '#8fd0b4'; g.fillRect(x - 1.4 * s, b - 10.4 * s, 2.8 * s, 1.4 * s); g.fillRect(x - .3 * s, b - 12.2 * s, .6 * s, 2 * s); g.fillRect(x + 1.2 * s, b - 10.9 * s, 1.6 * s, .8 * s);
  }
  return {
    saat: 41,
    start: function (e) { raketen.length = sterne.length = blitze.length = 0; naechste = .1; n = 0; var d = new Date(); jahr = d.getMonth() < 6 ? d.getFullYear() : 0; /* vor Neujahr keine Zahl */ kante = e.H - (e.mob ? 4.5 : 6); },
    hinten: function (g, e) {
      var i, z = e.z, r;
      e.himmel(g, e, [[0, '#04061a'], [.45, '#0b1038'], [.74, '#231c5c'], [.9, '#5a3182'], [1, '#8a4a94']]);
      for (i = 0; i < e.W / 10; i++) { g.globalAlpha = z(.2, .9); g.fillStyle = '#e8ecff'; r = z(.35, 1); g.fillRect(z(0, e.W), z(0, e.H * .62), r, r); } g.globalAlpha = 1;
    },
    mitte: function (c, e, dt) {
      var i, p, a, b, k; naechste -= dt; if (naechste < 0 && dt) { start(e); if (Math.random() < .35) start(e); naechste = e.R(.28, .85); }
      c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
      for (i = blitze.length - 1; i >= 0; i--) { p = blitze[i]; p.l -= dt * 1.5; if (p.l <= .12) { blitze.splice(i, 1); continue; } c.globalAlpha = p.l * p.l; c.drawImage(p.b, p.x - p.h, 0, p.b.width * 4, p.b.height * 4); } c.globalAlpha = 1;
      for (i = raketen.length - 1; i >= 0; i--) {
        p = raketen[i]; p.t -= dt * 1.35; if (p.t <= 0) { platzen(e, p); raketen.splice(i, 1); continue; }
        a = 1 - p.t; a = 1 - Math.pow(1 - a, 2.2); b = kante - 4 + (p.y - kante + 4) * a; k = p.sx + (p.x - p.sx) * a;
        c.strokeStyle = 'rgba(255,214,150,' + .7 * (1 - .75 * e.imText(k, b)) + ')'; c.lineWidth = 1; c.beginPath(); c.moveTo(k, b); c.lineTo(k - (p.x - p.sx) * .05, b + 7 * p.t + 1.5); c.stroke(); e.licht(c, k, b, 2.6, '255,236,200', .9 * (1 - .7 * e.imText(k, b)));
      }
      for (i = sterne.length - 1; i >= 0; i--) {
        p = sterne[i]; p.l -= p.d * dt; if (p.l <= 0) { sterne.splice(i, 1); continue; }
        p.t += dt; k = Math.exp(-2.5 * dt); p.vx *= k; p.vy = p.vy * k + (p.w ? 17 : 11) * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        a = p.l > .6 ? Math.min(.95, .25 + p.t * 5) : p.l / .6 * .95; if (p.g && p.l < .5) a *= .35 + .65 * Math.random(); a *= 1 - .8 * e.imText(p.x, p.y);
        a = Math.round(a * STUFEN); b = Math.min(p.t * .8, p.w ? .2 : .13); /* Spur nie laenger als der Weg vom Zentrum */
        k = p.y - p.vy * b; if (a < 1 || p.x < -9 || p.x > e.W + 9 || Math.max(p.y, k) < -1 || Math.min(p.y, k) > kante + 2) continue; /* unsichtbar */
        sammeln(p.f * 2 + (p.l > .55 ? 0 : 1), a, Math.min(DICKEN - 1, p.l * DICKEN | 0), p.x, p.y, p.x - p.vx * b, p.y - p.vy * b - (p.w ? .8 : 0));
        if (p.l > .5 && i % 3 === 0) (kerne[a] || (kerne[a] = [])).push(p.x, p.y);
      }
      malen(c);
    },
    vorn: function (g, e) {
      var z = e.z, P = e.plaetze(80), max = Math.min(13, e.H - e.ty1 - (e.mob ? 4 : 5)), a = P[0], b = P[1], i, s;
      stadt(g, e, z, kante, max, '#2c2866', 0, 1); g.fillStyle = e.verlauf(g, kante - max - 3, kante, [[0, 'rgba(130,84,180,0)'], [1, 'rgba(130,84,180,.45)']]); g.fillRect(0, kante - max - 3, e.W, max + 3);
      stadt(g, e, z, kante, max * .8, '#0c1129', 1, 4);
      s = b.gross ? 1.25 : .8; tor(g, b.x - (b.gross ? 24 : 6), kante + .4, s); e.licht(g, b.x - (b.gross ? 24 : 6), kante - 4 * s, 17 * s, '255,190,100', .3);
      turm(g, b.x + (b.gross ? 30 : 15), kante + .5, b.gross ? 45 : Math.min(17, kante - e.ty1 - 1));
      g.fillStyle = e.verlauf(g, kante, e.H, [[0, '#2a2360'], [1, '#0a0d26']]); g.fillRect(0, kante, e.W, e.H - kante);
      for (i = 0; i < e.W / 5; i++) { g.fillStyle = z() < .7 ? 'rgba(255,200,120,' + z(.12, .5) + ')' : 'rgba(170,150,255,.3)'; g.fillRect(z(0, e.W), z(kante + .6, e.H), z(1.5, 6), .5); }
      if (a.gross && jahr) {
        g.font = '700 27px Inter, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; var y = e.H * .43;
        e.licht(g, a.x, y, 58, '255,180,70', .34); g.fillStyle = 'rgba(60,24,0,.85)'; g.fillText(jahr, a.x + .8, y + 1.4);
        g.fillStyle = e.verlauf(g, y - 11, y + 11, [[0, '#fff6cf'], [.42, '#f6cd6a'], [.5, '#c98a26'], [.58, '#f3c35c'], [1, '#fff0b8']]); g.fillText(jahr, a.x, y); g.strokeStyle = 'rgba(255,248,215,.65)'; g.lineWidth = .4; g.strokeText(jahr, a.x, y);
        wasser = { x: a.x, y: y };
      } else wasser = null;
    },
    oben: function (c, e) {
      var i, p, a; c.globalCompositeOperation = 'lighter';
      for (i = 0; i < blitze.length; i++) { p = blitze[i]; a = p.l * p.l; c.fillStyle = 'rgba(' + p.f + ',' + (.34 * a).toFixed(3) + ')'; for (var k = 0; k < 5; k++) c.fillRect(p.x - (14 - k * 2) + 2 * Math.sin(e.T * 9 + k), kante + .6 + k * 1.1, 28 - k * 4, .7); }
      if (wasser) for (i = 0; i < 4; i++) { a = Math.max(0, Math.sin(e.T * 1.3 + i * 1.9)); a = Math.pow(a, 8); if (a > .03) { var x = wasser.x - 27 + i * 18, y = wasser.y - 8 + (i * 7) % 13, r = 5 * a; e.licht(c, x, y, r * 1.3, '255,240,190', a); c.fillStyle = 'rgba(255,255,240,' + a + ')'; c.fillRect(x - r, y - .3, r * 2, .6); c.fillRect(x - .3, y - r, .6, r * 2); } }
    }
  };
});
