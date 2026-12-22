/* Saison-Banner Herbst: goldene Stunde ueber Huegelwald, tiefe Sonne, grosse Baeume in Rot und Gold,
   Blaetter, die sich im Fallen drehen, ziehende Wildgaense, Kuerbisse am Feldrand. */
tpSaison('herbst', function () {
  var blaetter = [], sorten = [], gaense, sonne, FARB = ['#e2601b', '#f0a02c', '#b93a18', '#f4c447', '#8f3414', '#cf7a1f'];
  function ahorn(g, r) { /* Ahornblatt aus halbem Umriss, gespiegelt */
    var h = [[0, -1], [.12, -.66], [.3, -.76], [.26, -.44], [.5, -.56], [.56, -.4], [.92, -.36], [.76, -.12], [.86, 0], [.44, .28], [.5, .42], [.08, .36]], i;
    g.beginPath(); g.moveTo(0, -r); h.forEach(function (q) { g.lineTo(q[0] * r, q[1] * r); }); g.lineTo(.03 * r, r * .95); g.lineTo(-.03 * r, r * .95); for (i = h.length - 1; i >= 0; i--) g.lineTo(-h[i][0] * r, h[i][1] * r); g.fill();
    g.strokeStyle = 'rgba(80,24,4,.45)'; g.lineWidth = r * .07; g.beginPath(); g.moveTo(0, r * .5); g.lineTo(0, -r * .8); g.moveTo(0, r * .2); g.lineTo(r * .6, -r * .28); g.moveTo(0, r * .2); g.lineTo(-r * .6, -r * .28); g.stroke();
  }
  function buche(g, r) { g.beginPath(); g.moveTo(0, -r); g.bezierCurveTo(r * .75, -r * .5, r * .6, r * .5, 0, r * .75); g.bezierCurveTo(-r * .6, r * .5, -r * .75, -r * .5, 0, -r); g.fill(); g.strokeStyle = 'rgba(80,24,4,.45)'; g.lineWidth = r * .07; g.beginPath(); g.moveTo(0, -r * .8); g.lineTo(0, r); for (var i = -1; i < 2; i++) { g.moveTo(0, i * r * .32 + r * .15); g.lineTo(r * .36, i * r * .32 - r * .1); g.moveTo(0, i * r * .32 + r * .15); g.lineTo(-r * .36, i * r * .32 - r * .1); } g.stroke(); }
  function baum(g, x, b, h, z, f) { /* Krone aus vielen Tupfen: Schatten unten links, Licht oben rechts */
    var i, a, q, kr = h * .34, ky = b - h * .66, l; g.strokeStyle = '#3a1d10'; g.lineCap = 'round'; g.lineWidth = h * .075; g.beginPath(); g.moveTo(x, b); g.quadraticCurveTo(x - h * .02, b - h * .3, x + h * .01, ky); g.stroke();
    g.lineWidth = h * .032; g.beginPath(); g.moveTo(x, b - h * .34); g.lineTo(x - kr * .7, ky - kr * .1); g.moveTo(x, b - h * .4); g.lineTo(x + kr * .7, ky - kr * .2); g.stroke();
    for (l = 0; l < 3; l++) for (i = 0; i < h * (l ? 2.6 : 3.4); i++) { a = z(0, 6.28); q = Math.sqrt(z()) * kr; g.fillStyle = f[l]; g.globalAlpha = l ? .85 : 1; g.beginPath(); g.ellipse(x + Math.cos(a) * q * 1.12 + (l - 1) * kr * .2, ky + Math.sin(a) * q * .86 - (l - 1) * kr * .22, h * z(.022, .05), h * z(.018, .036), a, 0, 7); g.fill(); } g.globalAlpha = 1;
  }
  function kuerbis(g, x, b, r) { [-.66, .66, -.34, .34, 0].forEach(function (q) { var v = g.createRadialGradient(x + q * r + r * .1, b - r * 1.05, r * .05, x + q * r, b - r * .65, r * .9); v.addColorStop(0, '#ffc063'); v.addColorStop(.5, '#e5771a'); v.addColorStop(1, '#91360a'); g.fillStyle = v; g.beginPath(); g.ellipse(x + q * r, b - r * .66, r * .42, r * .68, 0, 0, 7); g.fill(); }); g.fillStyle = '#5b6a2c'; g.fillRect(x - r * .09, b - r * 1.62, r * .2, r * .36); }
  return {
    saat: 5,
    start: function (e) {
      var i, n = e.mob ? 24 : 76; blaetter.length = 0; sorten.length = 0;
      FARB.forEach(function (f, i) { var o = e.blatt(26, 26, 2); o.g.translate(13, 13); o.g.fillStyle = f; (i % 3 === 2 ? buche : ahorn)(o.g, 11.5); sorten.push(o); });
      for (i = 0; i < n; i++) { var t = i % 7 === 0 ? 2 : i % 2; blaetter.push({ t: t, x: e.R(0, e.W), y: e.R(0, e.H), r: [2.6, 4.2, 6.4][t] * e.R(.85, 1.15) * (e.mob ? .9 : 1), v: [7, 11, 16][t] * e.R(.8, 1.2), p: e.R(0, 6), w: e.R(.8, 1.9), s: (Math.random() * sorten.length) | 0 }); }
      gaense = { x: e.W * .55, y: 8 };
    },
    hinten: function (g, e) {
      var P = e.plaetze(70), b = P[1], z = e.z, x, i; sonne = { x: b.x - (b.gross ? 10 : 0), y: e.H - (b.gross ? 21 : 10), r: b.gross ? 11 : 6 };
      e.himmel(g, e, [[0, '#4a1c14'], [.35, '#672713'], [.72, '#863917'], [.84, '#d9812c'], [1, '#f6bd5c']]);
      e.licht(g, sonne.x, sonne.y, b.gross ? 92 : 48, '255,176,70', .75); e.licht(g, sonne.x, sonne.y, sonne.r * 2.6, '255,226,150', .9); g.fillStyle = '#fff2c4'; g.beginPath(); g.arc(sonne.x, sonne.y, sonne.r * .8, 0, 7); g.fill();
      for (i = 0; i < 5; i++) { x = z(0, e.W); g.fillStyle = 'rgba(255,186,110,.14)'; g.beginPath(); g.ellipse(x, z(5, 14), z(50, 120), z(1, 2.2), 0, 0, 7); g.fill(); }
      e.huegel(g, e, e.welle(e.H - 13, 3, 170, 1), [[0, '#cf7630'], [1, '#eba550']], e.H - 17);
    },
    mitte: function (c, e, dt) {
      gaense.x -= 13 * dt; if (gaense.x < -60) { gaense.x = e.W + 50; gaense.y = e.R(6, 10); } var i, n = e.mob ? 5 : 9, r, s = e.mob ? 2 : 2.7;
      for (i = 0; i < n; i++) { r = Math.ceil(i / 2) * (i % 2 ? 1 : -1); var x = gaense.x + Math.abs(r) * 7.5, y = gaense.y + r * 1.75 + .5 * Math.sin(e.T + i); e.vogel(c, x, y, s, Math.sin(e.T * 6.5 - Math.abs(r) * .7), 'rgba(42,14,8,' + (.9 - .6 * e.imText(x, y)) + ')', 1); }
    },
    vorn: function (g, e) {
      var z = e.z, P = e.plaetze(70), a = P[0], b = P[1], f = e.welle(e.H - 9, 2.6, 120, 4), v = e.welle(e.H - 4.5, 1.8, 90, 1), x, h, i, max = e.H - e.ty1 - 4;
      /* Huegelwald: runde Kronen und Fichten, nach vorn dunkler und satter */
      function krone(x, y, h, f) { var i, q, r = h * .3; g.fillStyle = '#4a2410'; g.fillRect(x - .35, y - h * .4, .7, h * .42); [[0, 0, 1], [-.85, .35, .78], [.85, .3, .8], [.1, -.62, .8]].forEach(function (q, i) { g.fillStyle = f; g.beginPath(); g.arc(x + q[0] * r, y - h * .62 + q[1] * r, r * q[2], 0, 7); g.fill(); }); g.fillStyle = 'rgba(255,206,112,.38)'; for (i = 0; i < 5; i++) { g.beginPath(); g.arc(x + z(-.3, 1.2) * r, y - h * .62 + z(-1.1, .1) * r, r * z(.16, .34), 0, 7); g.fill(); } }
      [[['#cd6b2e', '#e08c38', '#b45a2c', '#d8a040'], 5, 8, 3.6], [['#9c3514', '#d2691f', '#7e2c14', '#c98f28', '#b84a18'], 6, 12, 5]].forEach(function (r, n) {
        for (x = -4; x < e.W + 4; x += r[3] * z(.6, 1.5)) { var dichte = .5 + .5 * Math.sin(x * .017 + n * 2) + .3 * Math.sin(x * .05); if (n && dichte < .3) continue; h = Math.min(max, z(r[1], r[2]) * (.6 + .4 * Math.min(1, dichte))); var y = f(x) + 2 + n; if (z() < .22) { g.fillStyle = n ? '#3f3a1c' : '#8a6a34'; g.beginPath(); g.moveTo(x, y - h * 1.15); g.lineTo(x + h * .25, y); g.lineTo(x - h * .25, y); g.fill(); } else krone(x, y, h, r[0][(z() * r[0].length) | 0]); }
        if (!n) { g.fillStyle = e.verlauf(g, e.H - 22, e.H - 6, [[0, 'rgba(250,186,104,0)'], [1, 'rgba(250,186,104,.5)']]); g.fillRect(0, e.H - 22, e.W, 22); }
      });
      e.huegel(g, e, v, [[0, '#8a3f16'], [1, '#4a1d0c']], e.H - 7);
      for (x = 0; x < e.W * 1.6; x++) { g.fillStyle = FARB[(z() * 6) | 0]; g.globalAlpha = z(.5, 1); var lx = z(0, e.W); g.beginPath(); g.ellipse(lx, v(lx) + z(.4, 5), z(.7, 1.7), z(.4, .8), z(-.6, .6), 0, 7); g.fill(); } g.globalAlpha = 1;
      var ROT = ['#8c2411', '#cf4a19', '#f08a35'], GELB = ['#9a4e10', '#e0931f', '#f8cf5c'];
      if (a.gross) { baum(g, a.x - 34, v(a.x - 34) + 1.5, 47, z, ROT); baum(g, a.x + 4, v(a.x + 4) + 1.5, 34, z, GELB); baum(g, a.x + 32, v(a.x + 32) + 1, 22, z, ROT); } else { baum(g, a.x - 14, v(a.x - 14) + 1.5, a.h, z, ROT); baum(g, a.x + 2, v(a.x + 2) + 1, a.h * .72, z, GELB); }
      if (b.gross) { baum(g, b.x + 38, v(b.x + 38) + 1.5, 45, z, GELB); baum(g, b.x + 12, v(b.x + 12) + 1, 23, z, ROT); kuerbis(g, b.x - 37, v(b.x - 37) + 3, 5.4); kuerbis(g, b.x - 47, v(b.x - 47) + 3.2, 3.8); } else { baum(g, b.x + 15, v(b.x + 15) + 1.5, b.h, z, GELB); kuerbis(g, b.x - 10, v(b.x - 10) + 2.4, 3.2); }
    },
    oben: function (c, e, dt) {
      var i, p, a, k, s, co, si, wind = 9 + 7 * Math.sin(e.T * .33) + 4 * Math.sin(e.T * .9);
      c.globalCompositeOperation = 'lighter'; e.licht(c, sonne.x, sonne.y, sonne.r * 3.4, '255,190,90', .14 + .05 * Math.sin(e.T * .7)); c.globalCompositeOperation = 'source-over';
      for (i = 0; i < blaetter.length; i++) {
        p = blaetter[i]; a = e.T * p.w + p.p; p.y += p.v * (1 + .5 * Math.sin(a * 1.3)) * dt; p.x += (wind * (.5 + .3 * p.t) + 9 * Math.cos(a * 1.3)) * dt;
        if (p.y > e.H + 7) { p.y = -7; p.x = e.R(-30, e.W); } if (p.x > e.W + 9) p.x = -9;
        k = a * .9; s = Math.cos(a * 1.7); if (Math.abs(s) < .16) s = .16; co = Math.cos(k) * e.D; si = Math.sin(k) * e.D; /* s kippt das Blatt, dadurch wirkt es raeumlich */
        c.setTransform(co, si, -si * s, co * s, p.x * e.D, p.y * e.D); c.globalAlpha = [.75, .95, 1][p.t] * (1 - .8 * e.imText(p.x, p.y)); c.drawImage(sorten[p.s], -p.r, -p.r, p.r * 2, p.r * 2);
      }
      c.setTransform(e.D, 0, 0, e.D, 0, 0); c.globalAlpha = 1;
    }
  };
});
