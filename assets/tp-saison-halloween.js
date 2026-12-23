/* Saison-Banner Halloween: riesiger Mond mit ziehenden Wolken, Spukhaus mit flackernden Fenstern,
   knorriger Baum, Fledermaus-Schwarm, Bodennebel und wenige grosse, leuchtende Kuerbisse. */
tpSaison('halloween', function () {
  var maeuse = [], nebel, kuerbisse = [], fenster = [], mond, wolke;
  function kuerbis(g, x, b, r, gesicht) {
    var i, v, w; g.fillStyle = '#4d6a2a'; g.beginPath(); g.moveTo(x - r * .1, b - r * 1.42); g.quadraticCurveTo(x, b - r * 1.75, x + r * .3, b - r * 1.86); g.lineTo(x + r * .38, b - r * 1.7); g.quadraticCurveTo(x + r * .14, b - r * 1.62, x + r * .13, b - r * 1.38); g.fill();
    [-.72, .72, -.4, .4, 0].forEach(function (q) { w = r * (.52 - Math.abs(q) * .12); v = g.createRadialGradient(x + q * r - w * .2, b - r * 1.05, w * .1, x + q * r, b - r * .72, r * .95); v.addColorStop(0, '#ffb14a'); v.addColorStop(.5, '#ec7413'); v.addColorStop(1, '#8a2f05'); g.fillStyle = v; g.beginPath(); g.ellipse(x + q * r, b - r * .74, w, r * (.76 - Math.abs(q) * .1), 0, 0, 7); g.fill(); });
    if (!gesicht) return;
    g.fillStyle = '#ffe07a'; g.shadowColor = '#ffb020'; g.shadowBlur = r * .8; g.beginPath();
    [-1, 1].forEach(function (s) { g.moveTo(x + s * r * .62, b - r * 1.12); g.lineTo(x + s * r * .2, b - r * .84); g.lineTo(x + s * r * .6, b - r * .78); g.closePath(); });
    g.moveTo(x, b - r * .82); g.lineTo(x + r * .1, b - r * .64); g.lineTo(x - r * .1, b - r * .64); g.closePath();
    g.moveTo(x - r * .72, b - r * .6); for (i = 1; i < 7; i++) g.lineTo(x - r * .72 + i * r * .24, b - r * (i % 2 ? .4 : .5)); g.quadraticCurveTo(x, b + r * .02, x - r * .72, b - r * .6); g.fill(); g.shadowBlur = 0;
  }
  function ast(g, x, y, a, l, d, z) { if (l < 1.3) return; var x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l; g.lineWidth = d; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + .5) * l * .5, y + Math.sin(a + .5) * l * .5, x2, y2); g.stroke(); ast(g, x2, y2, a - z(.25, .75), l * z(.6, .78), d * .62, z); ast(g, x2, y2, a + z(.25, .8), l * z(.55, .75), d * .6, z); }
  function maus(c, x, y, s, f) { /* Fluegelschlag f -1..1 */
    var h = s * .55 * f; c.beginPath(); c.moveTo(x, y - s * .16); c.lineTo(x + s * .09, y - s * .34); c.lineTo(x + s * .15, y - s * .13);
    c.quadraticCurveTo(x + s * .5, y - s * .34 - h * .7, x + s * 1.1, y - h); c.quadraticCurveTo(x + s * .84, y + s * .02 - h * .55, x + s * .74, y + s * .2 - h * .5); c.quadraticCurveTo(x + s * .54, y + s * .02 - h * .2, x + s * .38, y + s * .26 - h * .1); c.quadraticCurveTo(x + s * .2, y + s * .1, x, y + s * .36);
    c.quadraticCurveTo(x - s * .2, y + s * .1, x - s * .38, y + s * .26 - h * .1); c.quadraticCurveTo(x - s * .54, y + s * .02 - h * .2, x - s * .74, y + s * .2 - h * .5); c.quadraticCurveTo(x - s * .84, y + s * .02 - h * .55, x - s * 1.1, y - h); c.quadraticCurveTo(x - s * .5, y - s * .34 - h * .7, x - s * .15, y - s * .13); c.lineTo(x - s * .09, y - s * .34); c.closePath(); c.fill();
  }
  function schwaden(e, hoch, farbe, dicht) { var o = e.blatt(420, hoch, 1), g = o.g, z = e.zufall(9), i, x, y, r, v; for (i = 0; i < dicht; i++) { x = z(0, 420); y = z(hoch * .45, hoch); r = z(hoch * .4, hoch * .95); [x, x - 420, x + 420].forEach(function (q) { v = g.createRadialGradient(q, 0, 0, q, 0, r); v.addColorStop(0, 'rgba(' + farbe + ',.2)'); v.addColorStop(1, 'rgba(' + farbe + ',0)'); g.save(); g.translate(0, y); g.scale(1, .55); g.fillStyle = v; g.fillRect(q - r, -r, r * 2, r * 2); g.restore(); }); } return o; }
  return {
    saat: 13,
    start: function (e) {
      var i, n = e.mob ? 7 : 16; maeuse.length = kuerbisse.length = fenster.length = 0;
      for (i = 0; i < n; i++) maeuse.push({ x: e.R(0, e.W), y: e.R(4, e.mob ? 11 : 15), s: e.R(3.4, 7.2) * (e.mob ? .8 : 1), v: e.R(12, 26), p: e.R(0, 6), f: e.R(9, 14) });
      nebel = schwaden(e, 26, '196,170,226', 26); wolke = schwaden(e, 20, '40,18,58', 22);
    },
    hinten: function (g, e) {
      var i, z = e.z, r, P = e.plaetze(70), a = P[0]; mond = { x: a.x + (a.gross ? 10 : -4), y: a.gross ? e.H * .43 : e.ty0 / 2, r: a.gross ? 21 : e.ty0 / 2 - 1 };
      e.himmel(g, e, [[0, '#1c0c33'], [.36, '#371a5c'], [.66, '#5c2468'], [.85, '#b04a34'], [1, '#f08a30']]);
      for (i = 0; i < e.W / 18; i++) { g.globalAlpha = z(.2, .8); g.fillStyle = '#ffe9d6'; r = z(.35, .9); g.fillRect(z(0, e.W), z(0, e.H * .5), r, r); } g.globalAlpha = 1;
      e.licht(g, mond.x, mond.y, mond.r * 3.4, '255,190,110', .5);
      r = g.createRadialGradient(mond.x - mond.r * .3, mond.y - mond.r * .35, mond.r * .1, mond.x, mond.y, mond.r); r.addColorStop(0, '#fff7dc'); r.addColorStop(.7, '#fbdc9c'); r.addColorStop(1, '#e7a95a'); g.fillStyle = r; g.beginPath(); g.arc(mond.x, mond.y, mond.r, 0, 7); g.fill();
      g.save(); g.clip(); [[-.35, -.2, .24], [.25, .1, .3], [-.1, .45, .18], [.45, -.45, .16], [-.55, .3, .13], [.05, -.55, .12]].forEach(function (q) { g.fillStyle = 'rgba(196,136,70,.3)'; g.beginPath(); g.ellipse(mond.x + q[0] * mond.r, mond.y + q[1] * mond.r, q[2] * mond.r, q[2] * mond.r * .8, .4, 0, 7); g.fill(); g.fillStyle = 'rgba(255,244,210,.35)'; g.beginPath(); g.ellipse(mond.x + (q[0] + .05) * mond.r, mond.y + (q[1] + .06) * mond.r, q[2] * mond.r * .7, q[2] * mond.r * .55, .4, 0, 7); g.fill(); }); g.restore();
      e.huegel(g, e, e.welle(e.H - 10, 3.5, 140, 1), [[0, '#6a2440'], [1, '#a8452f']], e.H - 14);
    },
    mitte: function (c, e, dt) {
      var i, p, x = -(e.T * 5 % 420); c.globalAlpha = .85; for (; x < e.W; x += 420) c.drawImage(wolke, x, mond.y - 6, 420, 20); c.globalAlpha = 1;
      for (i = 0; i < maeuse.length; i++) { p = maeuse[i]; p.x += p.v * dt; if (p.x > e.W + 12) { p.x = -12; p.y = e.R(4, e.mob ? 11 : 15); } var y = p.y + 2.4 * Math.sin(e.T * 1.4 + p.p); c.fillStyle = 'rgba(8,2,14,' + (1 - .6 * e.imText(p.x, y)) + ')'; maus(c, p.x, y, p.s, Math.sin(e.T * p.f + p.p)); }
    },
    vorn: function (g, e) {
      var z = e.z, P = e.plaetze(70), a = P[0], b = P[1], f = e.welle(e.H - 6, 2.4, 110, 2), x, i, h, S = '#120819', max = e.H - e.ty1 - 5; g.lineCap = 'round';
      e.huegel(g, e, f, [[0, '#1f0d29'], [1, '#0d0514']], e.H - 9); g.fillStyle = g.strokeStyle = S;
      /* Friedhof in lockeren Gruppen, dazwischen Zaun und kahle Baeume */
      for (x = 30; x < e.W; x += z(90, 190)) {
        for (i = 0; i < 3; i++) { h = z(3, Math.min(6, max)); var gx = x + i * z(8, 12), gy = f(gx) + 1; g.save(); g.translate(gx, gy); g.rotate(z(-.14, .14)); if (z() < .45) { g.fillRect(-.6, -h * 1.2, 1.2, h * 1.2); g.fillRect(-2, -h * .95, 4, 1.1); } else { g.beginPath(); g.moveTo(-2, 0); g.lineTo(-2, -h * .6); g.arc(0, -h * .6, 2, Math.PI, 0); g.lineTo(2, 0); g.fill(); } g.restore(); }
        gx = x + 44; g.lineWidth = .7; for (i = 0; i < 8; i++) { gy = f(gx + i * 3); g.beginPath(); g.moveTo(gx + i * 3, gy + 1); g.lineTo(gx + i * 3, gy - 4.4); g.stroke(); } g.beginPath(); g.moveTo(gx - 1, f(gx) - 3); g.lineTo(gx + 22, f(gx + 21) - 3); g.stroke();
        if (z() < .6) ast(g, x + 78, f(x + 78) + 1, -1.5, max * .42, 1.2, z);
      }
      /* Spukhaus auf der rechten Seite, Baum vor dem Mond links */
      var k = b.gross ? 1 : Math.min(.42, (e.H - 6 - e.ty1) / 38), hx = b.x + (b.gross ? 4 : 0), hb = f(hx) + 1; g.fillStyle = g.strokeStyle = '#0a0410';
      if (b.gross) { g.beginPath(); g.moveTo(hx - 52, e.H); g.quadraticCurveTo(hx - 24, hb - 5, hx, hb - 5); g.quadraticCurveTo(hx + 28, hb - 5, hx + 60, e.H); g.fill(); hb -= 4; }
      function dach(x, y, w, h) { g.beginPath(); g.moveTo(x - w / 2, y); g.quadraticCurveTo(x - w * .12, y - h * .35, x, y - h); g.quadraticCurveTo(x + w * .12, y - h * .35, x + w / 2, y); g.fill(); g.fillRect(x - .3, y - h - 2.6 * k, .6, 3 * k); }
      g.fillRect(hx - 13 * k, hb - 15 * k, 26 * k, 16 * k); dach(hx - 1 * k, hb - 14.5 * k, 30 * k, 10 * k); g.fillRect(hx + 8 * k, hb - 27 * k, 9 * k, 28 * k); dach(hx + 12.5 * k, hb - 26.5 * k, 13 * k, 13 * k); g.fillRect(hx - 20 * k, hb - 20 * k, 8 * k, 21 * k); dach(hx - 16 * k, hb - 19.5 * k, 11.5 * k, 10 * k); g.fillRect(hx - 6 * k, hb - 26 * k, 2.4 * k, 6 * k);
      g.fillStyle = '#ffb63e'; [[-9, -10], [-3.2, -10], [2.6, -10], [11.4, -22], [-17.2, -15], [11.4, -12]].forEach(function (q, n) { var fx = hx + q[0] * k, fy = hb + q[1] * k, w = 2.5 * k, hh = 4 * k; g.beginPath(); g.moveTo(fx, fy + hh); g.lineTo(fx, fy + w / 2); g.arc(fx + w / 2, fy + w / 2, w / 2, Math.PI, 0); g.lineTo(fx + w, fy + hh); g.fill(); fenster.push({ x: fx + w / 2, y: fy + hh / 2, r: 8 * k + 1, p: n * 1.7 }); });
      g.fillStyle = '#5a1f0c'; g.fillRect(hx - 1.6 * k, hb - 4.6 * k, 3.4 * k, 5.4 * k); g.strokeStyle = '#0a0410';
      if (b.gross) ast(g, hx - 38, f(hx - 38) + 1, -1.35, 8.5, 1.9, e.zufall(5));
      if (a.gross) { ast(g, a.x - 34, f(a.x - 34) + 2, -1.15, 13, 3, e.zufall(31)); } else ast(g, a.x + 15, f(a.x + 15) + 1, -1.7, 5, 1.3, e.zufall(8));
      [[a.x + (a.gross ? 30 : -14), a.gross ? 8 : 5], [a.x + (a.gross ? 47 : -25), a.gross ? 5 : 3.4], [b.x - (b.gross ? 24 : 18), b.gross ? 6.5 : 5]].forEach(function (q, n) { kuerbis(g, q[0], f(q[0]) + 2.6, q[1], 1); kuerbisse.push({ x: q[0], y: f(q[0]) + 2.6 - q[1] * .7, r: q[1], p: n * 2 }); });
    },
    oben: function (c, e) {
      var i, p, a, x; c.globalCompositeOperation = 'lighter';
      for (i = 0; i < fenster.length; i++) { p = fenster[i]; a = .42 + .22 * Math.sin(e.T * 5 + p.p) * Math.sin(e.T * 2.1 + p.p * 2); e.licht(c, p.x, p.y, p.r, '255,150,40', a); }
      for (i = 0; i < kuerbisse.length; i++) { p = kuerbisse[i]; a = .5 + .16 * Math.sin(e.T * 8 + p.p) * Math.sin(e.T * 3.1 + p.p); e.licht(c, p.x, p.y, p.r * 2.7, '255,140,30', a); e.licht(c, p.x, p.y + p.r * .9, p.r * 3.2, '255,110,20', a * .5); }
      c.globalCompositeOperation = 'source-over';
      for (x = -(e.T * 9 % 420); x < e.W; x += 420) c.drawImage(nebel, x, e.H - 17 + Math.sin(e.T * .4), 420, 26); c.globalAlpha = .7;
      for (x = -420 + (e.T * 6 % 420); x < e.W; x += 420) c.drawImage(nebel, x, e.H - 13, 420, 26); c.globalAlpha = 1;
    }
  };
});
