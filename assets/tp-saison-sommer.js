/* Saison-Banner Sommer: Meer mit Sonnenglitzern und Wellenschlag, grosse Sonne, Palmen im Wind,
   Segelboote am Horizont, Moewen, Sonnenschirm und Liegestuhl am Strand. */
tpSaison('sommer', function () {
  var glanz = [], moewen = [], boote = [], sonne, palmen = [], see, sand, tupfen;
  function wedel(c, x, y, l, a, f, wind) { /* Palmblatt: gebogene Rippe mit Fiedern */
    var i, n = Math.max(7, l / 1.7 | 0), px = x, py = y, w = a + wind; for (i = 1; i <= n; i++) { var t = i / n, b = w + (Math.cos(w) >= 0 ? 1 : -1) * t * t * 1.25, nx = px + Math.cos(b) * l / n, ny = py + Math.sin(b) * l / n, fl = l * .34 * Math.sin(Math.PI * Math.min(1, t * .85 + .12)); c.strokeStyle = f[i % 2]; c.lineWidth = Math.max(.7, l * .055); c.beginPath(); c.moveTo(px, py); c.lineTo(px + Math.cos(b + 1.05) * fl, py + Math.sin(b + 1.05) * fl); c.moveTo(px, py); c.lineTo(px + Math.cos(b - 1.05) * fl, py + Math.sin(b - 1.05) * fl + fl * .25); c.stroke(); c.strokeStyle = f[2]; c.lineWidth = Math.max(.6, l * .05); c.beginPath(); c.moveTo(px, py); c.lineTo(nx, ny); c.stroke(); px = nx; py = ny; }
  }
  function stamm(g, p) { var i, n = 16, x = p.x, y = p.b, d = p.h * .085; for (i = 0; i < n; i++) { var t = (i + 1) / n, nx = p.x + p.k * t * t, ny = p.b - p.h * t; g.strokeStyle = i % 2 ? '#7a4e2c' : '#a9713f'; g.lineCap = 'butt'; g.lineWidth = d * (1.15 - .5 * t); g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny - .3); g.stroke(); x = nx; y = ny; } p.kx = x; p.ky = y; }
  return {
    saat: 29,
    start: function (e) {
      var i; see = Math.max(e.H - (e.mob ? 16 : 20), Math.min(e.ty1 - 1, e.H - 11)); sand = e.H - (e.mob ? 4.5 : 6); glanz.length = moewen.length = boote.length = palmen.length = 0;
      for (i = 0; i < (e.mob ? 46 : 150); i++) glanz.push({ x: e.R(0, 1), y: Math.random(), p: e.R(0, 6), s: e.R(1, 3.2) });
      for (i = 0; i < (e.mob ? 2 : 5); i++) moewen.push({ x: e.R(0, e.W), y: e.R(5, 13), s: e.R(3, 5) * (e.mob ? .8 : 1), v: e.R(7, 13), p: e.R(0, 6) });
      [.34, .62].forEach(function (q, n) { boote.push({ x: e.W * q, s: Math.min(8, (sand - 3 - e.ty1) / 1.55) * (n ? .82 : 1), v: n ? -1.6 : 2.4, f: n ? '#ffe2b0' : '#ffffff', r: n ? '#e2574c' : '#1f4f86' }); });
    },
    hinten: function (g, e) {
      var P = e.plaetze(70), b = P[1], i, z = e.z, x, y; sonne = { x: b.x + (b.gross ? 6 : 6), y: b.gross ? e.H * .36 : e.ty0 / 2, r: b.gross ? 13 : e.ty0 / 2 - 2 };
      e.himmel(g, e, [[0, '#0a4f97'], [.4, '#1063aa'], [(see - 3) / e.H, '#1669ae'], [see / e.H, '#3f97c6'], [1, '#3f97c6']]);
      e.licht(g, sonne.x, sonne.y, b.gross ? 100 : 44, '255,214,110', .6);
      for (i = 0; i < e.W / 160 + 1; i++) { x = z(0, e.W); if (!e.imText(x, e.ty1 - 5)) e.wolke(g, x, see - 1, z(60, 130), z(5, 8), '255,255,255', .5, z); }
      for (i = 0; i < e.W / 300 + 1; i++) { x = z(0, e.W); y = z(4, 13); e.wolke(g, x, Math.min(y, e.ty0 - 5), z(46, 90), z(5, 8), '255,255,255', .5, z); }
    },
    mitte: function (c, e, dt) {
      var i, p, s, y, a = e.T * .05; c.save(); c.translate(sonne.x, sonne.y); c.rotate(a); c.globalCompositeOperation = 'lighter'; /* Strahlenkranz dreht langsam */
      for (i = 0; i < 14; i++) { c.rotate(e.PI2 / 14); s = sonne.r * (i % 2 ? 2.7 : 2.1) * (1 + .07 * Math.sin(e.T * 1.3 + i)); c.fillStyle = 'rgba(255,216,110,.2)'; c.beginPath(); c.moveTo(-sonne.r * .26, 0); c.lineTo(0, -s); c.lineTo(sonne.r * .26, 0); c.fill(); } c.restore();
      e.licht(c, sonne.x, sonne.y, sonne.r * 2.1, '255,226,130', .85); c.globalCompositeOperation = 'source-over'; p = c.createRadialGradient(sonne.x - sonne.r * .3, sonne.y - sonne.r * .3, 0, sonne.x, sonne.y, sonne.r); p.addColorStop(0, '#fffbe0'); p.addColorStop(.6, '#ffe07a'); p.addColorStop(1, '#ffbe3c'); c.fillStyle = p; c.beginPath(); c.arc(sonne.x, sonne.y, sonne.r, 0, 7); c.fill();
      for (i = 0; i < moewen.length; i++) { p = moewen[i]; p.x += p.v * dt; if (p.x > e.W + 10) p.x = -10; y = p.y + 2 * Math.sin(e.T * .7 + p.p); s = Math.sin(e.T * .5 + p.p) > .2 ? Math.sin(e.T * 6 + p.p) : .5; e.vogel(c, p.x, y, p.s, s, 'rgba(255,255,255,' + (.95 - .75 * e.imText(p.x, y)) + ')', 1.3); }
    },
    vorn: function (g, e) {
      var P = e.plaetze(70), a = P[0], b = P[1], z = e.z, x, i, s;
      g.fillStyle = e.verlauf(g, see, sand, [[0, '#1277ab'], [.45, '#17a0bb'], [1, '#6fdccb']]); g.fillRect(0, see, e.W, sand - see + 3); g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(0, see, e.W, .5);
      e.huegel(g, e, e.welle(sand, 1.2, 100, 1), [[0, '#fbe7b4'], [1, '#e6bd78']], sand - 1); for (i = 0; i < e.W / 3; i++) { g.fillStyle = z() < .5 ? 'rgba(190,140,80,.4)' : 'rgba(255,250,225,.7)'; g.fillRect(z(0, e.W), z(sand + 1.2, e.H), .7, .7); }
      /* Palmeninsel links; kleine Palme rechts nur, wo Platz ist */
      if (a.gross) { g.fillStyle = e.verlauf(g, sand - 4, e.H, [[0, '#fff0c4'], [1, '#e2b772']]); g.beginPath(); g.moveTo(a.x - 74, e.H); g.quadraticCurveTo(a.x - 30, sand - 7, a.x + 6, sand - 2.5); g.quadraticCurveTo(a.x + 40, sand + 1, a.x + 66, e.H); g.fill(); palmen.push({ x: a.x - 36, b: sand - 1, h: 34, k: 15, l: 23 }, { x: a.x - 42, b: sand, h: 22, k: -10, l: 16 }); } else palmen.push({ x: a.x - 16, b: sand + 2, h: a.h * .72, k: 5, l: a.h * .6 });
      palmen.forEach(function (p) { stamm(g, p); });
      function schirm(x, y, s) { g.save(); g.translate(x, y); g.rotate(-.2); g.fillStyle = '#f5efe2'; g.fillRect(-s * .04, -s * 1.5, s * .08, s * 1.6); for (var i = 0; i < 6; i++) { g.fillStyle = i % 2 ? '#fff8ea' : '#e2473f'; g.beginPath(); g.moveTo(0, -s * 1.72); g.quadraticCurveTo(-s + i * s * .34 + (i < 3 ? -s * .1 : 0), -s * 1.6, -s + i * s / 3, -s * .86); g.quadraticCurveTo(-s + (i + .5) * s / 3, -s * .74, -s + (i + 1) * s / 3, -s * .86); g.quadraticCurveTo(-s + (i + 1) * s * .34 + (i > 2 ? s * .1 : 0), -s * 1.6, 0, -s * 1.72); g.fill(); } g.restore(); }
      function liege(x, y, s) { g.strokeStyle = '#8a5a33'; g.lineWidth = s * .1; g.lineCap = 'round'; g.beginPath(); g.moveTo(x - s * .7, y); g.lineTo(x + s * .5, y - s * .55); g.moveTo(x + s * .6, y); g.lineTo(x - s * .35, y - s * .42); g.stroke(); g.strokeStyle = '#2f8fd0'; g.lineWidth = s * .16; g.beginPath(); g.moveTo(x - s * .95, y - s * .85); g.quadraticCurveTo(x - s * .2, y - s * .05, x + s * .55, y - s * .52); g.stroke(); }
      s = a.gross ? 10 : 5.4; x = a.x + (a.gross ? 24 : 6); schirm(x, sand + 1.5, s); liege(x + s * 1.25, sand + 2.5, s * .72);
      if (b.gross) { g.fillStyle = '#e8604c'; g.beginPath(); for (i = 0; i < 10; i++) { s = i % 2 ? 1.5 : 3.4; g.lineTo(b.x - 30 + s * Math.cos(i * .628 - 1.2), e.H - 3 + s * .6 * Math.sin(i * .628 - 1.2)); } g.fill(); }
      tupfen = e.welle(sand, 1.2, 100, 1);
    },
    oben: function (c, e, dt) {
      var i, p, x, y, a, h = sand - see, s;
      for (i = 0; i < boote.length; i++) { p = boote[i]; p.x += p.v * dt; if (p.x > e.W + 20) p.x = -20; if (p.x < -20) p.x = e.W + 20; s = p.s; y = sand - (i ? 5 : 3.4) + .5 * Math.sin(e.T * 1.1 + i); c.save(); c.translate(p.x, y); c.rotate(.05 * Math.sin(e.T * .9 + i)); if (p.v < 0) c.scale(-1, 1); c.fillStyle = p.f; c.beginPath(); c.moveTo(0, -s * 1.5); c.quadraticCurveTo(s * .75, -s * .7, s * .8, -s * .22); c.lineTo(0, -s * .22); c.fill(); c.fillStyle = p.r; c.beginPath(); c.moveTo(-s * .1, -s * 1.35); c.quadraticCurveTo(-s * .5, -s * .7, -s * .6, -s * .22); c.lineTo(-s * .1, -s * .22); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(-s * .8, -s * .14); c.lineTo(s * .95, -s * .14); c.quadraticCurveTo(s * .7, s * .22, s * .4, s * .22); c.lineTo(-s * .5, s * .22); c.fill(); c.restore(); }
      /* Glitzern: dicht unter der Sonne, sonst sparsam */
      c.fillStyle = '#fff8d8'; for (i = 0; i < glanz.length; i++) { p = glanz[i]; y = p.y * p.y; x = i % 3 ? sonne.x + (p.x - .5) * (24 + y * (e.mob ? 90 : 190)) : p.x * e.W; a = Math.sin(e.T * 2.4 + p.p * 7); if (a < .1) continue; c.globalAlpha = a * (i % 3 ? .9 : .5); c.fillRect(x, see + 1 + y * (h - 2), p.s * (.5 + y), .7); } c.globalAlpha = 1;
      /* Welle laeuft auf den Strand und zieht sich zurueck */
      a = .5 + .5 * Math.sin(e.T * .7); c.beginPath(); for (x = 0; x <= e.W; x += 6) c.lineTo(x, tupfen(x) - 2.2 + a * 2.2 + .7 * Math.sin(x * .07 + e.T * .6) + .4 * Math.sin(x * .19 - e.T)); c.strokeStyle = 'rgba(255,255,255,.88)'; c.lineWidth = 1.3; c.stroke(); c.strokeStyle = 'rgba(180,240,232,.5)'; c.lineWidth = 2.4; c.translate(0, -2.3); c.stroke(); c.translate(0, 2.3);
      for (i = 0; i < palmen.length; i++) { p = palmen[i]; c.lineCap = 'round'; for (var k = 0; k < 8; k++) { a = [2.75, .3, -2.75, -.3, -2.1, -1.05, 2.3, .85][k]; wedel(c, p.kx, p.ky, p.l * (k > 5 ? .74 : 1), a, k % 2 ? ['#2f8f43', '#46ab50', '#1c6b33'] : ['#227a3a', '#389747', '#155a2b'], .06 * Math.sin(e.T * 1.1 + k + i) + .03 * Math.sin(e.T * 2.7 + k)); } c.fillStyle = '#6b3f1e'; [-1, 1].forEach(function (q) { c.beginPath(); c.arc(p.kx + q * p.l * .06, p.ky + p.l * .07, p.l * .065, 0, 7); c.fill(); }); }
    }
  };
});
