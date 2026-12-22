/* Saison-Banner Winter: Polarlicht als wehender Vorhang, Gebirge im Dunst, Waldrand,
   Blockhuette mit warmem Licht und Rauch, Hirsch auf der Lichtung, Schnee in drei Tiefen. */
tpSaison('winter', function () {
  var vorhang, schnee = [], rauch = [], huette, hirsch, boden;
  function kiefer(e, g, x, b, h) { e.tanne(g, x, b, h, { a: '#0d2b33', b: '#1f5257', schnee: '#e9f4ff' }); }
  function tier(g, x, b, s) { /* Hirsch, s = Hoehe bis zum Ruecken */
    g.fillStyle = g.strokeStyle = '#0a1a2b'; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(x - s * .62, b - s * .78); g.quadraticCurveTo(x - s * .1, b - s * .98, x + s * .38, b - s * .86);
    g.lineTo(x + s * .66, b - s * 1.34); g.lineTo(x + s * .98, b - s * 1.28); g.lineTo(x + s * .96, b - s * 1.17); g.lineTo(x + s * .76, b - s * 1.12);
    g.lineTo(x + s * .56, b - s * .56); g.quadraticCurveTo(x, b - s * .42, x - s * .56, b - s * .5); g.closePath(); g.fill();
    g.lineWidth = s * .09; [[-.5, -.56], [-.38, -.3], [.38, .32], [.5, .54]].forEach(function (q) { g.beginPath(); g.moveTo(x + q[0] * s, b - s * .58); g.lineTo(x + q[1] * s, b); g.stroke(); });
    g.lineWidth = s * .055; [[.68, -1], [.74, 1]].forEach(function (q) {
      var ax = x + q[0] * s, ay = b - s * 1.32, d = q[1];
      g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(ax + d * s * .34, ay - s * .16, ax + d * s * .26, ay - s * .62); g.stroke();
      g.beginPath(); g.moveTo(ax + d * s * .16, ay - s * .13); g.lineTo(ax + d * s * .06, ay - s * .42); g.moveTo(ax + d * s * .27, ay - s * .3); g.lineTo(ax + d * s * .46, ay - s * .52); g.stroke();
    });
  }
  return {
    saat: 11,
    start: function (e) {
      var i, x, y, g, n = e.mob ? [26, 16, 5] : [70, 42, 12];
      schnee.length = 0;
      n.forEach(function (m, t) { for (i = 0; i < m; i++) schnee.push({ t: t, x: e.R(0, e.W), y: e.R(0, e.H), r: [.55, 1.05, 2.6][t] * e.R(.8, 1.25), v: [7, 13, 21][t] * e.R(.8, 1.2), p: e.R(0, 6), f: e.R(.5, 1.3) }); });
      /* Vorhang: Lichtstreifen mit fester Koernung, je Spalte eigene Hoehe und Staerke */
      vorhang = e.blatt(e.W + 40, 46, 1); g = vorhang.g;
      for (x = 0; x < e.W + 40; x += 1.5) {
        var a = .5 + .28 * Math.sin(x * .021) + .22 * Math.sin(x * .057 + 1), f = .62 + .38 * Math.sin(x * .9) * Math.sin(x * .37 + 2), h = 20 + 22 * a;
        y = g.createLinearGradient(0, 46 - h, 0, 46);
        y.addColorStop(0, 'rgba(150,90,230,0)'); y.addColorStop(.35, 'rgba(110,120,235,' + .22 * a * f + ')'); y.addColorStop(.72, 'rgba(60,225,170,' + .6 * a * f + ')'); y.addColorStop(.93, 'rgba(150,255,205,' + .85 * a * f + ')'); y.addColorStop(1, 'rgba(120,255,200,0)');
        g.fillStyle = y; g.fillRect(x, 46 - h, 1.5, h);
      }
      rauch.length = 0; for (i = 0; i < 7; i++) rauch.push(i / 7);
    },
    hinten: function (g, e) {
      var i, x, z = e.z;
      e.himmel(g, e, [[0, '#050f20'], [.4, '#0b2039'], [.68, '#16385a'], [.86, '#4a7ba6'], [1, '#a8cbe6']]);
      for (i = 0; i < e.W / 11; i++) { g.globalAlpha = z(.25, .95); g.fillStyle = '#e6f0ff'; x = z(.4, 1.1); g.fillRect(z(0, e.W), z(0, e.H * .55), x, x); }
      g.globalAlpha = 1;
      /* Gebirge im Dunst: Lichtseite, Schattenseite, Schneekappe mit gezackter Unterkante */
      for (x = -30; x < e.W + 40; x += z(26, 58)) {
        var h = z(8, Math.min(17, e.H - 5 - e.ty1)), w = h * z(1.6, 2.2), t = e.H - 6 - h, u = e.H, k = z(.36, .5), n = z(-.1, .1), l;
        g.fillStyle = e.verlauf(g, t, u, [[0, '#86acd0'], [1, '#7ea9cf']]); g.beginPath(); g.moveTo(x, t); g.lineTo(x + w, u); g.lineTo(x - w, u); g.fill();
        g.fillStyle = e.verlauf(g, t, u, [[0, '#3d6690'], [1, '#6190b8']]); g.beginPath(); g.moveTo(x, t); g.lineTo(x + w * n, t + h * .5); g.lineTo(x + w * (n + .12), u); g.lineTo(x - w, u); g.fill();
        l = (u - t) * k; var q = w * k; /* Kappe folgt den Flanken */
        g.fillStyle = '#eef6ff'; g.beginPath(); g.moveTo(x, t); g.lineTo(x + q, t + l); g.lineTo(x + q * .62, t + l * .8); g.lineTo(x + q * .4, t + l * 1.12); g.lineTo(x + q * .12, t + l * .78); g.lineTo(x + q * n, t + l * .5); g.fill();
        g.fillStyle = '#a9c4e0'; g.beginPath(); g.moveTo(x, t); g.lineTo(x + q * n, t + l * .5); g.lineTo(x + q * .12, t + l * .78); g.lineTo(x - q * .2, t + l * 1.05); g.lineTo(x - q * .45, t + l * .78); g.lineTo(x - q, t + l); g.fill();
      }
      g.fillStyle = e.verlauf(g, e.H - 18, e.H, [[0, 'rgba(150,190,224,0)'], [1, 'rgba(176,210,238,.75)']]); g.fillRect(0, e.H - 18, e.W, 18);
    },
    mitte: function (c, e) {
      var x, i, s = 8, y; c.globalCompositeOperation = 'lighter';
      for (i = 0; i < 2; i++) {
        c.globalAlpha = i ? .5 : .85;
        for (x = 0; x < e.W; x += s) {
          y = (i ? -20 : -25) + 5 * Math.sin(x * .008 + e.T * .22 + i * 2.4) + 3 * Math.sin(x * .021 - e.T * .31 + i);
          var q = (x + 20 + 16 * Math.sin(e.T * .13 + i * 2 + x * .004)) | 0; if (i) q = e.W + 34 - q; if (q < 0) q = 0;
          c.drawImage(vorhang, q, 0, s, 46, x, y, s, 46);
        }
      }
    },
    vorn: function (g, e) {
      var z = e.z, x, h, P = e.plaetze(70), f = e.welle(e.H - 7, 2.6, 120, 1), v = e.welle(e.H - 3.5, 2, 90, 3), d = e.klein;
      /* Waldrand: dicht, in Gruppen, zweimal gestaffelt */
      [['#3b6488', 5, 8, 2.6], ['#17374f', 6, 11, 3.6]].forEach(function (r, i) {
        for (x = -4; x < e.W + 4; x += r[3] * z(.7, 1.3)) {
          var dichte = .5 + .5 * Math.sin(x * .013 + i * 2) + .35 * Math.sin(x * .041 + i); if (dichte < .22) continue;
          h = (r[1] + (r[2] - r[1]) * Math.min(1, dichte)) * z(.75, 1.15) * (e.mob ? .85 : 1);
          g.fillStyle = r[0]; g.beginPath(); g.moveTo(x, f(x) + 1.5 - h); g.lineTo(x + h * .24, f(x) + 2); g.lineTo(x - h * .24, f(x) + 2); g.fill();
        }
        if (!i) { g.fillStyle = e.verlauf(g, e.H - 20, e.H - 6, [[0, 'rgba(170,206,236,0)'], [1, 'rgba(170,206,236,.35)']]); g.fillRect(0, e.H - 20, e.W, 20); }
      });
      e.huegel(g, e, f, [[0, '#c6dcf0'], [1, '#7fa6cb']], e.H - 9);
      e.huegel(g, e, v, [[0, '#f6faff'], [.5, '#d3e4f4'], [1, '#a9c6e1']], e.H - 6);
      boden = v;
      /* Huette mit Lichtschein links, Lichtung mit Hirsch rechts */
      var a = P[0], b = P[1], hh = a.gross ? 17 : 10.5, hx = a.x + (a.gross ? 2 : 0), hb = v(hx) + .5;
      if (a.gross) { kiefer(e, g, hx - 32, hb - .5, 34); kiefer(e, g, hx + 31, hb, 27); kiefer(e, g, hx - 46, hb + 1, 24); kiefer(e, g, hx + 45, hb + .5, 17); } else { kiefer(e, g, hx - 15, hb, 14); kiefer(e, g, hx + 15, hb, 11); }
      e.haus(g, hx - hh * .8, hb, hh * 1.6, hh, { wand: '#5a3a26', wand2: '#3a2417', dach: '#f3f9ff', licht: '#ffd27a', kamin: '#6b4632' });
      e.licht(g, hx, hb + 1, hh * 1.9, '255,190,96', .5);
      huette = { x: hx + hh * .8 * .5, y: hb - hh * 1.06, fx: hx, fy: hb - hh * .35, h: hh };
      if (b.gross) { kiefer(e, g, b.x + 36, v(b.x + 36) + .5, 40); kiefer(e, g, b.x + 20, v(b.x + 20) + 1, 25); kiefer(e, g, b.x + 52, v(b.x + 52) + 1, 28); kiefer(e, g, b.x - 40, v(b.x - 40) + .5, 20); } else { kiefer(e, g, b.x + 12, v(b.x + 12), 14); kiefer(e, g, b.x + 21, v(b.x + 21), 10); }
      hirsch = b.gross ? 12 : 6.5; tier(g, b.x - (b.gross ? 12 : 4), v(b.x - (b.gross ? 12 : 4)) + .6, hirsch);
    },
    oben: function (c, e, dt) {
      var i, p, a, wind = 6 * Math.sin(e.T * .21) + 3 * Math.sin(e.T * .67);
      for (i = 0; i < rauch.length; i++) { a = rauch[i] = (rauch[i] + dt * .085) % 1; e.licht(c, huette.x + a * 9 + 2.5 * Math.sin(a * 6 + e.T * .5), huette.y - a * huette.h * 1.15, 1.8 + a * 5, '206,220,236', .34 * Math.sin(a * Math.PI)); }
      c.globalCompositeOperation = 'lighter'; e.licht(c, huette.fx, huette.fy, huette.h * 1.1, '255,176,80', .3 + .06 * Math.sin(e.T * 7) * Math.sin(e.T * 2.3)); c.globalCompositeOperation = 'source-over';
      c.fillStyle = '#fff';
      for (i = 0; i < schnee.length; i++) {
        p = schnee[i]; p.y += p.v * dt; p.x += (wind * (.4 + p.t * .5) + Math.sin(e.T * p.f + p.p) * (3 + p.t * 3)) * dt;
        if (p.y > e.H + 4) { p.y = -4; p.x = e.R(0, e.W); } if (p.x > e.W + 6) p.x = -6; else if (p.x < -6) p.x = e.W + 6;
        a = 1 - .72 * e.imText(p.x, p.y);
        if (p.t === 2) e.licht(c, p.x, p.y, p.r * 1.9, '236,245,255', .8 * a);
        else { c.globalAlpha = (p.t ? .92 : .6) * a; c.beginPath(); c.arc(p.x, p.y, p.r, 0, 7); c.fill(); }
      }
    }
  };
});
