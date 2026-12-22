/* Saison-Banner Ostern (hell, dunkle Schrift): Ostermorgen mit Sonnenstrahlen, Wiese, grosse bemalte Eier in Nestern,
   zwei Hasen (einer hoppelt, einer sitzt), Krokusse, tanzende Pollen. */
tpSaison('ostern', function () {
  var pollen = [], hase, strahl, sitz, FE = [['#f59ab5', '#fff'], ['#7fc4e8', '#fff7c9'], ['#ffd257', '#f0764c'], ['#a98be0', '#ffe27a'], ['#8fd08a', '#fff'], ['#ff9d6b', '#fff3d6']];
  function ei(g, x, b, r, n, dreh) {
    var f = FE[n % 6], i, k, m = n % 4; g.save(); g.translate(x, b - r * .95); g.rotate(dreh || 0);
    function form() { g.beginPath(); g.moveTo(0, -r * 1.32); g.bezierCurveTo(r * .72, -r * 1.3, r, -r * .1, r * .92, r * .32); g.bezierCurveTo(r * .82, r * .95, -r * .82, r * .95, -r * .92, r * .32); g.bezierCurveTo(-r, -r * .1, -r * .72, -r * 1.3, 0, -r * 1.32); }
    form(); g.fillStyle = f[0]; g.fill(); g.clip(); g.fillStyle = g.strokeStyle = f[1];
    if (m === 0) { g.lineWidth = r * .2; [-.62, 0, .5].forEach(function (y, j) { g.beginPath(); for (k = -5; k <= 5; k++) g.lineTo(k * r * .22, y * r + (k % 2 ? .13 : -.13) * r); g.stroke(); }); }
    else if (m === 1) { g.fillRect(-r, -r * .3, r * 2, r * .42); g.fillStyle = f[0]; for (k = -3; k <= 3; k++) { g.beginPath(); g.arc(k * r * .32, -r * .09, r * .11, 0, 7); g.fill(); } g.fillStyle = f[1]; g.fillRect(-r, -r * .62, r * 2, r * .12); g.fillRect(-r, r * .34, r * 2, r * .12); }
    else if (m === 2) for (i = 0; i < 16; i++) { g.beginPath(); g.arc(((i * 7) % 5 - 2) * r * .4 + (i % 2) * r * .1, (Math.floor(i / 4) - 2) * r * .5 + r * .1, r * .12, 0, 7); g.fill(); }
    else { g.lineWidth = r * .13; [-.75, -.35, .1, .5].forEach(function (y) { g.beginPath(); g.moveTo(-r, y * r); g.quadraticCurveTo(0, y * r + r * .28, r, y * r); g.stroke(); }); }
    var v = g.createRadialGradient(-r * .4, -r * .65, r * .1, 0, -r * .1, r * 1.35); v.addColorStop(0, 'rgba(255,255,255,.7)'); v.addColorStop(.3, 'rgba(255,255,255,.1)'); v.addColorStop(.62, 'rgba(60,20,60,.02)'); v.addColorStop(1, 'rgba(60,20,60,.42)'); g.fillStyle = v; g.fillRect(-r * 1.2, -r * 1.5, r * 2.4, r * 3); g.restore();
  }
  function malHase(g, s, sprung) { /* s = Hoehe des Koerpers, Blick nach rechts, Nullpunkt = Boden Mitte */
    var FELL = '#b98a62', HELL = '#ecd3b8', DUNKEL = '#8f6441', y = sprung ? -s * .05 : 0; g.lineCap = 'round';
    function oval(x, yy, a, b, d, f) { g.fillStyle = f; g.beginPath(); g.ellipse(x * s, yy * s + y, a * s, b * s, d, 0, 7); g.fill(); }
    if (sprung) { oval(-.72, -.24, .3, .1, .55, DUNKEL); oval(.62, -.2, .28, .075, -.35, DUNKEL); }
    oval(.42, -1.36, .1, .4, -.42, DUNKEL); oval(-.62, -.5, .17, .16, 0, '#fff8ee');
    oval(-.12, -.5, .56, .42, -.12, FELL); oval(-.3, -.42, .36, .36, 0, FELL); oval(.1, -.28, .4, .16, -.05, HELL);
    if (sprung) oval(.42, -.14, .27, .075, -.2, FELL); else { oval(.3, -.1, .22, .085, 0, HELL); oval(-.24, -.09, .32, .1, 0, DUNKEL); }
    oval(.46, -.86, .29, .25, .15, FELL); oval(.6, -.77, .16, .13, .1, HELL); oval(.27, -1.36, .105, .42, -.18, FELL); oval(.285, -1.34, .05, .3, -.18, '#f0aeb0');
    oval(.53, -.92, .045, .055, 0, '#2a1a12'); g.fillStyle = '#fff'; g.beginPath(); g.arc(.545 * s, -.94 * s + y, .016 * s, 0, 7); g.fill(); oval(.74, -.82, .035, .028, 0, '#d9686f'); oval(.44, -.76, .06, .04, 0, 'rgba(240,150,140,.5)');
  }
  return {
    saat: 19,
    start: function (e) {
      var i, s = Math.min(9, (e.H - 5.5 - e.ty1) / 2.05); pollen.length = 0; for (i = 0; i < (e.mob ? 14 : 38); i++) pollen.push({ x: e.R(0, e.W), y: e.R(0, e.H), r: e.R(1, 2.6), p: e.R(0, 6), v: e.R(2, 6) });
      hase = [0, 1].map(function (q) { var o = e.blatt(s * 2.4, s * 2.1, e.D * 1.5); o.g.translate(s * 1.1, s * 2); malHase(o.g, s, q); return o; }); hase.s = s; hase.x = e.W * .22; strahl = null;
    },
    hinten: function (g, e) {
      var i, a, z = e.z, P = e.plaetze(70), sx = P[1].x + (P[1].gross ? 14 : 0), sy = e.H - 15, v;
      e.himmel(g, e, [[0, '#cfc6f2'], [.38, '#ecd8ee'], [.68, '#fde6d6'], [1, '#fff3c6']]);
      strahl = { x: sx, y: sy }; v = g.createRadialGradient(sx, sy, 4, sx, sy, e.mob ? 210 : 560); v.addColorStop(0, 'rgba(255,240,180,.85)'); v.addColorStop(1, 'rgba(255,240,200,0)'); g.fillStyle = v;
      for (i = 0; i < 26; i++) { a = Math.PI + i / 26 * Math.PI + z(-.03, .03); g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + Math.cos(a) * e.W, sy + Math.sin(a) * e.W); g.lineTo(sx + Math.cos(a + .055) * e.W, sy + Math.sin(a + .055) * e.W); g.fill(); }
      e.licht(g, sx, sy, 52, '255,238,170', 1); g.fillStyle = '#fffbe4'; g.beginPath(); g.arc(sx, sy, e.mob ? 7 : 11, 0, 7); g.fill();
      for (i = 0; i < e.W / 190 + 1; i++) { var x = z(0, e.W), y = z(5, 14); e.wolke(g, x, y, z(50, 100), z(7, 10), '255,250,252', .7, z); }
      e.huegel(g, e, e.welle(e.H - 13, 4, 170, 2), [[0, '#c4dfb8'], [1, '#dcebb4']], e.H - 18);
    },
    vorn: function (g, e) {
      var z = e.z, x, i, h, f = e.welle(e.H - 8.5, 2.6, 130, 1), P = e.plaetze(70), a = P[0], b = P[1], max = e.H - e.ty1 - 4;
      e.huegel(g, e, e.welle(e.H - 11, 2.6, 100, 5), [[0, '#a6d488'], [1, '#b9de8a']], e.H - 14); e.huegel(g, e, f, [[0, '#8fce62'], [1, '#5fae48']], e.H - 11);
      for (x = 0; x < e.W; x += z(2, 9)) { h = f(x) + z(0, 3); g.fillStyle = ['#fff', '#ffe27a', '#d9b6f2', '#fff'][(z() * 4) | 0]; g.beginPath(); g.arc(x, h, z(.45, .85), 0, 7); g.fill(); }
      function nest(x, r, anz, n0) { for (i = 0; i < anz; i++) { var q = i - (anz - 1) / 2, r2 = r * (i % 2 ? .84 : 1); ei(g, x + q * r * 1.75, e.H - 2.6 + (i % 2), r2, n0 + i, q * .13); } for (x -= r * anz, i = x; i < x + r * anz * 2; i += .6) { h = z(2.4, r * .95 + 1); g.strokeStyle = ['#4f9a3a', '#79bd4c', '#9ad662'][(z() * 3) | 0]; g.lineWidth = z(.5, .95); g.beginPath(); g.moveTo(i, e.H + 1); g.quadraticCurveTo(i + z(-1, 1), e.H - h * .6, i + z(-2.4, 2.4), e.H - h); g.stroke(); } }
      sitz = { x: b.x - (b.gross ? 30 : 14) }; /* sitzender Hase rechts neben dem Nest */
      g.save(); g.translate(sitz.x, f(sitz.x) + 2.5); malHase(g, b.gross ? 15 : 8, 0); g.restore();
      for (x = 60; x < e.W; x += z(120, 260)) if (Math.min(Math.abs(x - a.x), Math.abs(x - b.x)) > (a.gross ? 90 : 60)) nest(x, Math.min(4.6, max * .38), 2 + ((z() * 2) | 0), (z() * 6) | 0);
      if (a.gross) nest(a.x - 4, 10, 4, 0); else nest(a.x, 4.8, 3, 0); if (b.gross) nest(b.x + 22, 9, 3, 3); else nest(b.x + 14, 4.4, 2, 3);
      for (x = -2; x < e.W + 2; x += 1.1) { h = z(1.6, 4.6); g.strokeStyle = ['#4f9a3a', '#79bd4c', '#9ad662', '#3f8733'][(z() * 4) | 0]; g.lineWidth = z(.5, .9); g.beginPath(); g.moveTo(x, e.H + 1); g.quadraticCurveTo(x, e.H - h * .6, x + z(-1.8, 1.8), e.H - h); g.stroke(); }
    },
    oben: function (c, e, dt) {
      /* Hoppeln in kurzen Saetzen, dazwischen Pause */
      var z = e.T % 6.4, s = hase.s, i, p, a, sp = 0, y = 0; if (z < 3.2) { a = z / .8 % 1; if (a < .62) { sp = 1; a /= .62; y = -Math.sin(a * Math.PI) * s * .45; hase.x += s * 3.4 * dt; } } if (hase.x > e.W + s * 2) hase.x = -s * 2;
      p = e.H - 5.5 + y; c.globalAlpha = .22; c.fillStyle = '#1f4a1c'; c.beginPath(); c.ellipse(hase.x, e.H - 5.2, s * .7, 1.3, 0, 0, 7); c.fill(); c.globalAlpha = 1; c.drawImage(hase[sp], hase.x - s * 1.1, p - s * 2, s * 2.4, s * 2.1);
      c.globalCompositeOperation = 'lighter'; e.licht(c, strahl.x, strahl.y, 60, '255,230,150', .16 + .06 * Math.sin(e.T * .8)); c.globalCompositeOperation = 'source-over';
      for (i = 0; i < pollen.length; i++) { p = pollen[i]; p.y -= p.v * dt; p.x += (4 + 5 * Math.sin(e.T * .7 + p.p)) * dt; if (p.y < -3) { p.y = e.H; p.x = e.R(0, e.W); } if (p.x > e.W + 4) p.x = -4; e.licht(c, p.x, p.y, p.r * 1.6, i % 3 ? '255,255,255' : '255,214,90', (.5 + .5 * Math.sin(e.T * 1.4 + p.p)) * (1 - .8 * e.imText(p.x, p.y))); }
    }
  };
});
