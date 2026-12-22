/* Saison-Banner Valentinstag: tiefes Rosenrot mit Licht-Bokeh, Buendel glaenzender Herzballons,
   schwebende Herzen in drei Tiefen, Rosenblaetter und Goldstaub. */
tpSaison('valentin', function () {
  var herzen = [], blaetter = [], staub = [], bild = [], ballon = [], rosenblatt;
  function pfad(g, r) { g.beginPath(); g.moveTo(0, r * .92); g.bezierCurveTo(-r * .3, r * .62, -r, r * .2, -r, -r * .32); g.bezierCurveTo(-r, -r * .82, -r * .3, -r * 1.02, 0, -r * .46); g.bezierCurveTo(r * .3, -r * 1.02, r, -r * .82, r, -r * .32); g.bezierCurveTo(r, r * .2, r * .3, r * .62, 0, r * .92); }
  function glanzherz(e, f) { /* Folienballon: Verlauf, Lichtkante, Spiegelung */
    var o = e.blatt(64, 64, 2), g = o.g, r = 27, v; g.translate(32, 33); pfad(g, r); v = g.createRadialGradient(-r * .4, -r * .5, r * .05, 0, 0, r * 1.25); v.addColorStop(0, f[0]); v.addColorStop(.35, f[1]); v.addColorStop(.8, f[2]); v.addColorStop(1, f[3]); g.fillStyle = v; g.fill(); g.save(); g.clip();
    v = g.createLinearGradient(r * .2, 0, r, r * .5); v.addColorStop(0, 'rgba(255,255,255,0)'); v.addColorStop(.75, 'rgba(255,220,230,.0)'); v.addColorStop(1, 'rgba(255,230,238,.55)'); g.fillStyle = v; g.fillRect(-r, -r, r * 2, r * 2);
    g.fillStyle = 'rgba(255,255,255,.62)'; g.beginPath(); g.ellipse(-r * .56, -r * .42, r * .13, r * .27, .6, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.ellipse(r * .42, -r * .52, r * .2, r * .08, .5, 0, 7); g.fill(); g.restore(); g.fillStyle = f[3]; g.beginPath(); g.moveTo(0, r * .86); g.lineTo(r * .1, r * 1.06); g.lineTo(-r * .1, r * 1.06); g.fill(); return o;
  }
  function weichherz(e, farbe, unscharf) { var o = e.blatt(64, 64, 1), g = o.g; g.translate(32, 32); if (unscharf) { g.shadowColor = 'rgba(' + farbe + ',1)'; g.shadowBlur = unscharf; g.shadowOffsetX = 200; g.translate(-200, 0); g.fillStyle = '#000'; } else g.fillStyle = 'rgb(' + farbe + ')'; pfad(g, 18); g.fill(); return o; }
  return {
    saat: 37,
    start: function (e) {
      var i, t, n = e.mob ? [4, 7, 4] : [15, 22, 10]; herzen.length = blaetter.length = staub.length = ballon.length = 0;
      bild = [weichherz(e, '255,120,150', 9), weichherz(e, '255,170,190', 3), weichherz(e, '255,205,215', 0)];
      n.forEach(function (m, t) { for (i = 0; i < m; i++) herzen.push({ t: t, x: e.R(0, e.W), y: e.R(0, e.H), r: [11, 5, 2.6][t] * e.R(.75, 1.35), v: [4, 8, 12][t] * e.R(.8, 1.2), p: e.R(0, 6) }); });
      rosenblatt = e.blatt(16, 16, 3); var g = rosenblatt.g, v = g.createRadialGradient(6, 5, 1, 8, 8, 8); v.addColorStop(0, '#ff8ba0'); v.addColorStop(.6, '#d9264c'); v.addColorStop(1, '#8c0c2a'); g.fillStyle = v; g.beginPath(); g.moveTo(8, 15); g.bezierCurveTo(1, 12, 0, 3, 5, 1.6); g.quadraticCurveTo(8, 2.8, 11, 1.6); g.bezierCurveTo(16, 3, 15, 12, 8, 15); g.fill();
      for (i = 0; i < (e.mob ? 5 : 17); i++) blaetter.push({ x: e.R(0, e.W), y: e.R(0, e.H), r: e.R(2.4, 4.4), v: e.R(7, 13), p: e.R(0, 6), w: e.R(.7, 1.5) });
      for (i = 0; i < (e.mob ? 12 : 44); i++) staub.push({ x: e.R(0, e.W), y: e.R(0, e.H), p: e.R(0, 6), s: e.R(.8, 2.4), r: e.R(1, 2.2) });
      var ROT = ['#ffc0c8', '#f03a58', '#c00f33', '#7c0420'], ROSA = ['#fff0f4', '#ff9ab4', '#ef5f88', '#b42a58'], GOLD = ['#fffbe2', '#f7d482', '#dca23e', '#8f5a12'], P = e.plaetze(80);
      P.forEach(function (p, n) { (p.gross ? [[-30, 25, 11, ROSA], [30, 27, 10, GOLD], [-13, 15, 12.5, ROT], [14, 14, 11.5, ROSA], [1, 30, 13.5, ROT]] : [[-9, e.ty1 + 6, 4.6, ROSA], [8, e.ty1 + 6.5, 4.2, n ? GOLD : ROT], [-1, e.ty1 + 8, 5, ROT]]).forEach(function (q, i) { ballon.push({ x: p.x + (n ? -1 : 1) * q[0], y: q[1] * (p.gross ? e.H / 60 : 1), r: q[2], b: glanzherz(e, q[3]), p: i * 1.3 + n, fx: p.x }); }); });
    },
    hinten: function (g, e) {
      var i, z = e.z, x, y, r, v; e.himmel(g, e, [[0, '#4a0a24'], [.5, '#6e1034'], [.8, '#93204a'], [1, '#bb3f62']]);
      for (i = 0; i < e.W / 150 + 1; i++) e.licht(g, z(0, e.W), z(0, e.H), z(50, 120), i % 3 ? '232,60,110' : '255,150,110', .3);
      /* Bokeh: scharf begrenzte, zarte Lichtkreise wie hinter einem Objektiv */
      for (i = 0; i < e.W / 22; i++) { x = z(0, e.W); y = z(-4, e.H + 4); r = z(3, 11); v = (1 - .75 * e.imText(x, y)); g.globalAlpha = z(.05, .17) * v; g.fillStyle = ['#ffb4c4', '#ffd9a0', '#ff8fae'][i % 3]; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.globalAlpha *= 1.4; g.strokeStyle = '#ffe0e6'; g.lineWidth = .6; g.stroke(); } g.globalAlpha = 1;
    },
    vorn: function () {},
    oben: function (c, e, dt) {
      var i, p, a, x, y, s, k, co, si, D = e.D; c.globalCompositeOperation = 'lighter';
      for (i = 0; i < staub.length; i++) { p = staub[i]; p.y -= 3 * dt; if (p.y < -2) p.y = e.H + 2; a = Math.sin(e.T * p.s + p.p); if (a > .15) e.licht(c, p.x + 3 * Math.sin(e.T * .4 + p.p), p.y, p.r * (1 + a * .5), '255,214,140', a * .9 * (1 - .8 * e.imText(p.x, p.y))); } c.globalCompositeOperation = 'source-over';
      for (i = 0; i < herzen.length; i++) { p = herzen[i]; p.y -= p.v * dt; p.x += 5 * Math.sin(e.T * .7 + p.p) * dt; if (p.y < -p.r * 2) { p.y = e.H + p.r * 2; p.x = e.R(0, e.W); } a = .16 * Math.sin(e.T * .9 + p.p); s = p.r * 1.78 * (1 + .05 * Math.sin(e.T * 3 + p.p)); co = Math.cos(a) * D; si = Math.sin(a) * D; c.setTransform(co, si, -si, co, p.x * D, p.y * D); c.globalAlpha = [.42, .62, .85][p.t] * (1 - .82 * e.imText(p.x, p.y)); c.drawImage(bild[p.t], -s, -s, s * 2, s * 2); }
      for (i = 0; i < blaetter.length; i++) { p = blaetter[i]; a = e.T * p.w + p.p; p.y += p.v * (1 + .45 * Math.sin(a * 1.4)) * dt; p.x += (4 + 8 * Math.cos(a * 1.4)) * dt; if (p.y > e.H + 5) { p.y = -5; p.x = e.R(0, e.W); } s = Math.cos(a * 1.5); if (Math.abs(s) < .22) s = .22; k = a * .7; co = Math.cos(k) * D; si = Math.sin(k) * D; c.setTransform(co * s, si * s, -si, co, p.x * D, p.y * D); c.globalAlpha = 1 - .85 * e.imText(p.x, p.y); c.drawImage(rosenblatt, -p.r, -p.r, p.r * 2, p.r * 2); }
      c.setTransform(D, 0, 0, D, 0, 0); c.globalAlpha = 1; c.lineWidth = .6;
      for (i = 0; i < ballon.length; i++) { p = ballon[i]; x = p.x + 1.6 * Math.sin(e.T * .7 + p.p); y = p.y + 1.7 * Math.sin(e.T * .9 + p.p * 1.7); c.strokeStyle = 'rgba(255,226,190,.6)'; c.beginPath(); c.moveTo(x, y + p.r * .95); c.quadraticCurveTo(x + 2 * Math.sin(e.T + p.p), e.H - 8, p.fx, e.H + 6); c.stroke(); }
      for (i = 0; i < ballon.length; i++) { p = ballon[i]; x = p.x + 1.6 * Math.sin(e.T * .7 + p.p); y = p.y + 1.7 * Math.sin(e.T * .9 + p.p * 1.7); a = .07 * Math.sin(e.T * .8 + p.p); s = p.r * 1.19; co = Math.cos(a) * D; si = Math.sin(a) * D; c.setTransform(co, si, -si, co, x * D, y * D); c.drawImage(p.b, -s, -s, s * 2, s * 2); }
      c.setTransform(D, 0, 0, D, 0, 0);
    }
  };
});
