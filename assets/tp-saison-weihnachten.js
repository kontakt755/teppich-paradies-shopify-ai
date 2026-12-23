/* Saison-Banner Weihnachten: Tannengirlande mit Kugeln und Lichtern, verschneites Dorf mit Kirche,
   grosser Lichterbaum mit Geschenken, goldener Rentierschlitten mit Funkenspur, leichter Schnee. */
tpSaison('weihnachten', function () {
  var lichter = [], fenster = [], schnee = [], funken = [], baum, schlitten, zug, ROT = '#c8202c', GOLD = '#f0c064';
  function kugel(g, x, y, r, f) {
    var v = g.createRadialGradient(x - r * .35, y - r * .4, r * .1, x, y, r); v.addColorStop(0, f[0]); v.addColorStop(.45, f[1]); v.addColorStop(1, f[2]);
    g.fillStyle = '#d9b25a'; g.fillRect(x - r * .2, y - r * 1.25, r * .4, r * .35); g.fillStyle = v; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,.75)'; g.beginPath(); g.ellipse(x - r * .35, y - r * .42, r * .22, r * .14, -.6, 0, 7); g.fill();
  }
  var KROT = ['#ff9a8e', '#cf1f2d', '#6d0710'], KGOLD = ['#fff3c4', '#e5ab3d', '#7e4d0c'];
  function geschenk(g, x, b, w, h, f, s) { g.fillStyle = f; g.fillRect(x, b - h, w, h); g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x + w * .72, b - h, w * .28, h); g.fillStyle = s; g.fillRect(x + w * .4, b - h, w * .2, h); g.fillRect(x, b - h * .62, w, h * .16); g.strokeStyle = s; g.lineWidth = .8; g.beginPath(); g.ellipse(x + w * .36, b - h - .9, w * .16, .9, .5, 0, 7); g.ellipse(x + w * .64, b - h - .9, w * .16, .9, -.5, 0, 7); g.stroke(); }
  /* ein Rentier im Sprung, s = Koerperlaenge */
  function ren(g, x, y, s, p) {
    g.beginPath(); g.moveTo(x - s * .5, y - s * .1); g.quadraticCurveTo(x, y - s * .24, x + s * .36, y - s * .14); g.lineTo(x + s * .56, y - s * .48); g.lineTo(x + s * .84, y - s * .4); g.lineTo(x + s * .8, y - s * .3); g.lineTo(x + s * .66, y - s * .28); g.lineTo(x + s * .46, y + s * .12); g.quadraticCurveTo(x, y + s * .16, x - s * .46, y + s * .12); g.closePath(); g.fill();
    g.lineWidth = s * .085; g.beginPath();
    g.moveTo(x + s * .4, y + s * .06); g.lineTo(x + s * (.62 + .1 * p), y + s * .22); g.lineTo(x + s * (.78 + .12 * p), y + s * .1); g.moveTo(x + s * .32, y + s * .08); g.lineTo(x + s * (.5 - .12 * p), y + s * .36);
    g.moveTo(x - s * .42, y + s * .06); g.lineTo(x - s * (.62 + .08 * p), y + s * .28); g.lineTo(x - s * (.84 + .06 * p), y + s * .3); g.moveTo(x - s * .34, y + s * .08); g.lineTo(x - s * (.42 - .16 * p), y + s * .4); g.stroke();
    g.lineWidth = s * .055; g.beginPath(); g.moveTo(x + s * .58, y - s * .46); g.quadraticCurveTo(x + s * .38, y - s * .62, x + s * .46, y - s * .88); g.moveTo(x + s * .47, y - s * .64); g.lineTo(x + s * .32, y - s * .74); g.moveTo(x + s * .62, y - s * .47); g.quadraticCurveTo(x + s * .56, y - s * .7, x + s * .72, y - s * .84); g.stroke();
  }
  function gespann(e, s, p) { /* Schlitten mit Weihnachtsmann und drei Rentieren, einfarbig Gold */
    var o = e.blatt(s * 9.4, s * 2.2, e.D * 1.5), g = o.g, y = s * 1.2; g.fillStyle = g.strokeStyle = GOLD; g.lineCap = g.lineJoin = 'round';
    for (var i = 0; i < 3; i++) ren(g, s * (4.35 + i * 1.75), y - (i % 2) * s * .08, s * 1.02, i % 2 ? 1 - p : p);
    g.lineWidth = s * .035; g.beginPath(); g.moveTo(s * 2.35, y + s * .02); g.quadraticCurveTo(s * 5, y - s * .28, s * 8.2, y - s * .1); g.stroke();
    g.beginPath(); g.moveTo(s * .35, y - s * .62); g.quadraticCurveTo(s * .42, y + s * .34, s * .9, y + s * .36); g.lineTo(s * 1.95, y + s * .36); g.quadraticCurveTo(s * 2.5, y + s * .3, s * 2.42, y - s * .22); g.quadraticCurveTo(s * 2.1, y + s * .06, s * 1.72, y - s * .02); g.lineTo(s * 1.02, y - s * .08); g.quadraticCurveTo(s * .78, y - s * .5, s * .35, y - s * .62); g.fill();
    g.lineWidth = s * .08; g.beginPath(); g.moveTo(s * .5, y + s * .62); g.lineTo(s * 2.3, y + s * .62); g.quadraticCurveTo(s * 2.78, y + s * .6, s * 2.7, y + s * .26); g.moveTo(s * .95, y + s * .36); g.lineTo(s * .95, y + s * .62); g.moveTo(s * 1.9, y + s * .36); g.lineTo(s * 1.9, y + s * .62); g.stroke();
    g.beginPath(); g.arc(s * .82, y - s * .42, s * .4, 0, 7); g.fill(); /* Sack */
    g.beginPath(); g.ellipse(s * 1.5, y - s * .26, s * .32, s * .38, 0, 0, 7); g.fill(); g.beginPath(); g.arc(s * 1.56, y - s * .74, s * .2, 0, 7); g.fill();
    g.beginPath(); g.moveTo(s * 1.36, y - s * .8); g.quadraticCurveTo(s * 1.4, y - s * 1.12, s * 1.16, y - s * 1.06); g.lineTo(s * 1.76, y - s * .84); g.fill(); g.lineWidth = s * .12; g.beginPath(); g.moveTo(s * 1.62, y - s * .36); g.lineTo(s * 2.06, y - s * .3); g.stroke();
    return o;
  }
  return {
    saat: 23,
    start: function (e) {
      var i, n = e.mob ? 34 : 90; lichter.length = fenster.length = schnee.length = funken.length = 0;
      for (i = 0; i < n; i++) schnee.push({ x: e.R(0, e.W), y: e.R(0, e.H), r: i % 9 ? e.R(.45, 1.15) : e.R(1.8, 2.6), g: !(i % 9), v: e.R(7, 16), p: e.R(0, 6) });
      var s = e.mob ? 5.6 : 7.6; schlitten = [gespann(e, s, 0), gespann(e, s, 1)]; zug = { x: e.W * .3, s: s, v: e.mob ? 20 : 34 };
    },
    hinten: function (g, e) {
      var i, z = e.z;
      e.himmel(g, e, [[0, '#14081a'], [.32, '#2c0c1c'], [.64, '#4c101d'], [.84, '#8c2b26'], [1, '#d27a45']]);
      for (i = 0; i < e.W / 16; i++) { g.globalAlpha = z(.2, .8); g.fillStyle = '#ffe9cf'; var r = z(.4, 1); g.fillRect(z(0, e.W), z(0, e.H * .6), r, r); }
      g.globalAlpha = 1;
      e.huegel(g, e, e.welle(e.H - 12, 3.5, 150, 2), [[0, '#7c3a3c'], [1, '#c98a68']], e.H - 16);
    },
    mitte: function (c, e, dt) {
      var i, p, s = zug.s, b = s * 9.4, y; zug.x += zug.v * dt; if (zug.x > e.W + 60) zug.x = -b - e.R(60, 260);
      y = (e.mob ? 4.4 : 5.2) + 1.5 * Math.sin(e.T * .8);
      if (dt && Math.random() < dt * 26) funken.push({ x: zug.x + s * .5, y: y + s * e.R(.6, 1.7), l: 1, r: e.R(.8, 2) });
      c.globalCompositeOperation = 'lighter';
      for (i = funken.length - 1; i >= 0; i--) { p = funken[i]; p.l -= dt * .5; p.y += 2.5 * dt; if (p.l <= 0) { funken.splice(i, 1); continue; } e.licht(c, p.x, p.y, p.r * (1 + p.l), '255,204,110', p.l * (1 - .7 * e.imText(p.x, p.y)) * (.6 + .4 * Math.sin(e.T * 12 + i))); }
      c.globalCompositeOperation = 'source-over'; p = schlitten[(e.T * 3.2 | 0) % 2]; c.globalAlpha = .96; c.drawImage(p, zug.x, y, b, s * 2.2);
    },
    vorn: function (g, e) {
      var z = e.z, x, i, P = e.plaetze(70), f = e.welle(e.H - 6.5, 2.2, 130, 0), v = e.welle(e.H - 3, 1.6, 95, 2), t, mitte = [];
      var W1 = { wand: '#6b3a2e', wand2: '#4a231d', dach: '#f3dfd6', licht: '#ffcf73', dunkel: 1 }, max = Math.max(0, e.H - e.ty1 - 5); /* nie negativ: sonst laeuft die Dorf-Schleife rueckwaerts und endet nicht */
      function dorf(x0, x1, hoch, o) {
        for (x = x0; x < x1;) {
          var h = z(.62, 1) * hoch, w = h * z(1, 1.7), gb = z() < .5; if (gb) w = h * z(.8, 1.05);
          if (z() < .2) { e.tanne(g, x + 3, f(x) + 1.5, h * 1.15, { a: '#1c2f27', b: '#30513d', schnee: '#f3e4dc' }); x += 7; continue; }
          e.haus(g, x, f(x + w / 2) + 1.5, w, h, { wand: o.wand, wand2: o.wand2, dach: o.dach, licht: o.licht, dunkel: 1, giebel: gb }); if (h > 7) fenster.push({ x: x + w / 2, y: f(x) - h * .25, p: z(0, 6) }); x += w + z(.5, 3);
        }
      }
      /* Dorfgruppen mit Luft dazwischen statt einer gleichmaessigen Reihe */
      for (x = e.W * .02 + z(0, 30); x < e.W;) { t = z(40, e.mob ? 80 : 120); mitte.push([x, x + t]); x += t + z(30, e.mob ? 60 : 130); }
      mitte.forEach(function (m) { dorf(m[0], m[1], Math.min(max, e.mob ? 9 : 11), W1); });
      e.huegel(g, e, f, [[0, '#f3e6e2'], [1, '#c9a7a8']], e.H - 9);
      for (x = 0; x < e.W; x += z(26, 90)) e.tanne(g, x, f(x) + 2, z(5, Math.min(max, 10)), { a: '#17302a', b: '#2f5a45', schnee: '#fbeee8' });
      e.huegel(g, e, v, [[0, '#fffaf6'], [1, '#e3cdca']], e.H - 5);
      /* Kirche mit Haeusern links, Lichterbaum rechts */
      var a = P[0], b = P[1], gr = a.gross, k = gr ? 1.5 : Math.min(.74, (e.H - 3 - e.ty1) / 28), kx = a.x + (gr ? 4 : 0), kb = v(kx) + .6;
      var H1 = { wand: '#8a5240', wand2: '#5c3026', dach: '#fff6f0', licht: '#ffd27a' }, H2 = { wand: '#74423a', wand2: '#4d2723', dach: '#fff6f0', licht: '#ffd27a', giebel: 1 };
      if (gr) e.tanne(g, kx - 36, kb, 26, { a: '#14302a', b: '#2f5f49', schnee: '#fff4ee' });
      e.haus(g, kx - 25 * k, kb, 14 * k, 9 * k, H1); e.haus(g, kx + 12 * k, kb, 10 * k, 10.5 * k, H2); if (gr) e.haus(g, kx + 24 * k, kb + .6, 13 * k, 8 * k, H1);
      e.haus(g, kx - 6 * k, kb, 16 * k, 11 * k, { wand: '#a4705a', wand2: '#6d3f33', dach: '#fff6f0', licht: '#ffdc8c' });
      g.fillStyle = e.verlauf(g, kb - 17 * k, kb, [[0, '#a4705a'], [1, '#754536']]); g.fillRect(kx - 9 * k, kb - 17 * k, 6 * k, 17 * k);
      g.fillStyle = '#fff6f0'; g.beginPath(); g.moveTo(kx - 10 * k, kb - 16.8 * k); g.lineTo(kx - 6 * k, kb - 27 * k); g.lineTo(kx - 2 * k, kb - 16.8 * k); g.fill();
      g.fillStyle = '#c99a8c'; g.beginPath(); g.moveTo(kx - 10 * k, kb - 16.8 * k); g.lineTo(kx - 6 * k, kb - 27 * k); g.lineTo(kx - 6.6 * k, kb - 16.8 * k); g.fill();
      g.strokeStyle = GOLD; g.lineWidth = .7; g.beginPath(); g.moveTo(kx - 6 * k, kb - 27 * k); g.lineTo(kx - 6 * k, kb - 30 * k); g.moveTo(kx - 7 * k, kb - 29 * k); g.lineTo(kx - 5 * k, kb - 29 * k); g.stroke();
      g.fillStyle = '#ffdc8c'; g.beginPath(); g.arc(kx - 6 * k, kb - 13.4 * k, 1.4 * k, 0, 7); g.fill(); g.fillRect(kx - 6.9 * k, kb - 9 * k, 1.8 * k, 3.6 * k);
      e.licht(g, kx, kb, 42 * k, '255,186,96', .3); fenster.push({ x: kx - 6 * k, y: kb - 13 * k, p: 1, g: 1 });
      var bh = b.gross ? Math.min(43, e.H - 16) : Math.min(15, b.h - 3.5), bx = b.x + (b.gross ? 4 : 0), bb = v(bx) + .4;
      e.licht(g, bx, bb - bh * .45, bh * .85, '255,170,80', .42);
      e.tanne(g, bx, bb, bh, { a: '#0e2f22', b: '#2c6b45', schnee: b.gross ? '' : '#fff4ee' });
      baum = { x: bx, b: bb, h: bh, l: [] };
      for (i = 0; i < (b.gross ? 34 : 9); i++) { t = z(.16, .9); x = bx + z(-1, 1) * bh * .27 * t; var ky = bb - bh + bh * .93 * t; if (b.gross && i % 3 === 0) kugel(g, x, ky, 1.7, i % 2 ? KROT : KGOLD); else baum.l.push({ x: x, y: ky, p: z(0, 6), f: ['255,214,130', '255,120,90', '255,240,205'][i % 3] }); }
      if (b.gross) { geschenk(g, bx - 21, bb + .6, 9, 7.5, ROT, GOLD); geschenk(g, bx - 11.5, bb + 1.2, 7, 5, '#f4e7da', ROT); geschenk(g, bx + 9, bb + 1, 10, 6, '#1f6b49', GOLD); geschenk(g, bx + 20, bb + .8, 6, 8, '#d79a34', '#fff4dd'); } else { geschenk(g, bx - 9, bb + .4, 4.5, 3.6, ROT, GOLD); geschenk(g, bx + 5, bb + .4, 4.5, 3, '#1f6b49', GOLD); }
      /* Girlande: an den Seiten dick, zur Mitte schlank; Nadeln Strich fuer Strich */
      var seg = e.mob ? 97.5 : 180, dick = function (x) { var d = Math.min(x, e.W - x) / (e.mob ? 46 : 150); return d < 1 ? 1 - d : 0; }, y0 = function (x) { var u = (x % seg) / seg; return .8 + 7 * dick(x) * .5 + (e.mob ? 2 : 3) * 4 * u * (1 - u); };
      for (x = -4; x < e.W + 4; x += .42) {
        var d = 2.1 + 5 * dick(x), y = y0(x), w = z(-1, 1);
        g.strokeStyle = ['#0c2a1d', '#17452e', '#236440', '#3b8757'][Math.min(3, (z() * 2.4 + (w < 0 ? 1.4 : 0)) | 0)]; g.lineWidth = z(.5, .95); g.beginPath(); g.moveTo(x, y + w * d * .3); g.lineTo(x + z(-2.6, 2.6), y + w * d); g.stroke();
      }
      for (x = seg / 2, i = 0; x < e.W; x += seg / 2, i++) if (i % 2) { d = e.mob ? 1.7 : 2.3; kugel(g, x, y0(x) + 2.6, d, KROT); kugel(g, x - d * 1.7, y0(x) + 1.7, d * .75, KGOLD); kugel(g, x + d * 1.7, y0(x) + 1.7, d * .75, KGOLD); }
      if (!e.mob) [16, 96].forEach(function (q, n) { [q, e.W - q].forEach(function (x) { kugel(g, x, y0(x) + 5.4 - n, 3 - n * .3, n % 2 ? KGOLD : KROT); }); });
      for (x = 5, i = 0; x < e.W; x += e.mob ? 13 : 17, i++) lichter.push({ x: x, y: y0(x) + 1.6 + 1.6 * Math.sin(i * 2.4), i: i });
    },
    oben: function (c, e, dt) {
      var i, p, a; c.globalCompositeOperation = 'lighter';
      for (i = 0; i < lichter.length; i++) { p = lichter[i]; a = .5 + .5 * Math.sin(e.T * 1.5 - p.i * .9); a = .45 + .55 * a * a; e.licht(c, p.x, p.y, 5.5 + 2 * a, '255,188,92', a * .75); e.licht(c, p.x, p.y, 1.7, '255,246,222', .6 + .4 * a); }
      for (i = 0; i < fenster.length; i++) { p = fenster[i]; e.licht(c, p.x, p.y, p.g ? 13 : 7, '255,170,80', .2 + .06 * Math.sin(e.T * 1.7 + p.p)); }
      for (i = 0; i < baum.l.length; i++) { p = baum.l[i]; a = .5 + .5 * Math.sin(e.T * 1.9 + p.p); e.licht(c, p.x, p.y, 3.4, p.f, .3 + .7 * a); e.licht(c, p.x, p.y, 1.1, '255,250,235', a); }
      var sx = baum.x, sy = baum.b - baum.h - .5, r = baum.h > 20 ? 4.4 : 2.2, w = .8 + .2 * Math.sin(e.T * 2.1); e.licht(c, sx, sy, r * 3.4 * w, '255,205,110', .8);
      c.globalCompositeOperation = 'source-over'; c.fillStyle = '#ffe9a8'; c.beginPath(); for (i = 0; i < 10; i++) { a = i * Math.PI / 5 - Math.PI / 2; w = i % 2 ? r * .45 : r; c.lineTo(sx + w * Math.cos(a), sy + w * Math.sin(a)); } c.fill();
      c.fillStyle = '#fff';
      for (i = 0; i < schnee.length; i++) { p = schnee[i]; p.y += p.v * dt; p.x += (3 * Math.sin(e.T * .3) + 4 * Math.sin(e.T * .8 + p.p)) * dt; if (p.y > e.H + 3) { p.y = -3; p.x = e.R(0, e.W); } a = 1 - .75 * e.imText(p.x, p.y); if (p.g) e.licht(c, p.x, p.y, p.r * 1.8, '255,244,236', .75 * a); else { c.globalAlpha = .8 * a; c.beginPath(); c.arc(p.x, p.y, p.r, 0, 7); c.fill(); } }
    }
  };
});
