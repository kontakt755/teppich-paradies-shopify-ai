/* Saison-Banner Fruehling (hell, dunkle Schrift): Kirschzweige im Wind, Bluetenblaetter, Wiese mit Tulpen,
   Narzissen und Margeriten, Huegel im Morgendunst, Schmetterlinge und Schwalben. */
tpSaison('fruehling', function () {
  var blueten = [], falter = [], bluete = [], zweige = [], blatt, voegel = [];
  function malBluete(g, r, f) { for (var i = 0; i < 5; i++) { g.save(); g.rotate(i * 1.2566); var v = g.createRadialGradient(0, -r * .1, 0, 0, -r * .5, r * .75); v.addColorStop(0, f[0]); v.addColorStop(.45, f[1]); v.addColorStop(1, f[2]); g.fillStyle = v; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-r * .62, -r * .3, -r * .5, -r, -r * .1, -r * .96); g.lineTo(0, -r * .86); g.lineTo(r * .1, -r * .96); g.bezierCurveTo(r * .5, -r, r * .62, -r * .3, 0, 0); g.fill(); g.restore(); }
    g.strokeStyle = '#d6447a'; g.lineWidth = r * .05; for (i = 0; i < 9; i++) { var a = i * .698; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * r * .36, Math.sin(a) * r * .36); g.stroke(); g.fillStyle = '#f7c948'; g.beginPath(); g.arc(Math.cos(a) * r * .38, Math.sin(a) * r * .38, r * .055, 0, 7); g.fill(); } }
  function zweig(e, w, h, saat) { /* Zweig haengt von oben links; wird rechts gespiegelt und bewegt sich als Ganzes */
    var o = e.blatt(w, h, e.D * 1.25), g = o.g, z = e.zufall(saat), B = [], i, q; g.lineCap = 'round'; o.w = w; o.h = h;
    function ast(x, y, a, l, d, t) { var n = 7, i; for (i = 0; i < n; i++) { var x2 = x + Math.cos(a) * l / n, y2 = y + Math.sin(a) * l / n; g.strokeStyle = '#6b4636'; g.lineWidth = d * (1 - i / n * .6); g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke(); g.strokeStyle = 'rgba(190,140,110,.55)'; g.lineWidth = d * .3 * (1 - i / n * .6); g.beginPath(); g.moveTo(x, y - d * .22); g.lineTo(x2, y2 - d * .22); g.stroke(); x = x2; y = y2; a += z(-.17, .15) - (y > h * .45 ? .1 : 0); if (i > 0 && z() < .85) B.push([x + z(-2.5, 2.5), y + z(-2, 3)]); if (t && i > 0 && i % 2) ast(x, y, a + (z() < .5 ? -1 : 1) * z(.4, .8), l * z(.26, .44), d * .5, t - 1); } B.push([x, y]); }
    ast(-4, 1, .16, w * .7, h * .1, 2); ast(-3, h * .05, .5, w * .42, h * .07, 1);
    for (i = 0; i < B.length; i++) { q = B[i]; var r = z(.09, .165) * h; g.globalAlpha = 1; if (z() < .2) { g.fillStyle = '#8fbf5a'; g.beginPath(); g.ellipse(q[0] + r, q[1] + r * .6, r * .7, r * .28, z(-.6, .9), 0, 7); g.fill(); } g.drawImage(bluete[(z() * 3) | 0], q[0] - r, q[1] - r, r * 2, r * 2); }
    /* Raender weich auslaufen lassen, falls ein Trieb laenger wird als die Flaeche */
    g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; var v = g.createLinearGradient(w * .88, 0, w, 0); v.addColorStop(0, '#000'); v.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = v; g.fillRect(0, 0, w, h); return o;
  }
  function blume(g, x, b, h, z) {
    var t = z(), k = h * .3, i, f; g.strokeStyle = '#4b8a35'; g.lineWidth = Math.max(.6, h * .07); g.beginPath(); g.moveTo(x, b); g.quadraticCurveTo(x + h * .05, b - h * .5, x, b - h + k * .5); g.stroke();
    g.fillStyle = '#5d9c3f'; g.beginPath(); g.moveTo(x, b); g.quadraticCurveTo(x - h * .3, b - h * .3, x - h * .2, b - h * .62); g.quadraticCurveTo(x - h * .08, b - h * .3, x, b); g.fill();
    if (t < .5) { f = [['#e6335a', '#ff7d92'], ['#f2a01e', '#ffd25c'], ['#d64a9a', '#ff9bd0'], ['#f4f0ea', '#ffffff']][(z() * 4) | 0]; g.fillStyle = f[0]; g.beginPath(); g.moveTo(x - k * .7, b - h - k * .1); g.quadraticCurveTo(x - k * .9, b - h + k * 1.1, x, b - h + k * 1.2); g.quadraticCurveTo(x + k * .9, b - h + k * 1.1, x + k * .7, b - h - k * .1); g.lineTo(x + k * .3, b - h + k * .3); g.lineTo(x, b - h - k * .25); g.lineTo(x - k * .3, b - h + k * .3); g.fill(); g.fillStyle = f[1]; g.beginPath(); g.ellipse(x - k * .15, b - h + k * .55, k * .24, k * .55, .1, 0, 7); g.fill(); }
    else { f = t < .75 ? ['#ffffff', '#f4b321'] : ['#ffd83f', '#f08a1c']; g.fillStyle = f[0]; for (i = 0; i < 8; i++) { g.beginPath(); g.ellipse(x + Math.cos(i * .785) * k * .62, b - h + k * .4 + Math.sin(i * .785) * k * .56, k * .42, k * .2, i * .785, 0, 7); g.fill(); } g.fillStyle = f[1]; g.beginPath(); g.arc(x, b - h + k * .4, k * .34, 0, 7); g.fill(); }
  }
  return {
    saat: 17,
    start: function (e) {
      var i, n = e.mob ? 16 : 44; bluete = [['#e8729a', '#fbc3d4', '#fff0f4'], ['#de5f8c', '#f7a9c1', '#fddbe5'], ['#ee93b0', '#fde0e8', '#ffffff']].map(function (f) { var o = e.blatt(24, 24, 2.5); o.g.translate(12, 12); malBluete(o.g, 11.5, f); return o; });
      blatt = e.blatt(12, 12, 3); blatt.g.translate(6, 6); var v = blatt.g.createLinearGradient(0, -5, 0, 5); v.addColorStop(0, '#ffe3ec'); v.addColorStop(1, '#ee8fae'); blatt.g.fillStyle = v; blatt.g.beginPath(); blatt.g.moveTo(0, 5); blatt.g.bezierCurveTo(-5, 1, -4, -5, -.6, -4.4); blatt.g.lineTo(0, -3.4); blatt.g.lineTo(.6, -4.4); blatt.g.bezierCurveTo(4, -5, 5, 1, 0, 5); blatt.g.fill();
      blueten.length = falter.length = voegel.length = 0; for (i = 0; i < n; i++) blueten.push({ x: e.R(0, e.W), y: e.R(0, e.H), r: e.R(1.7, 3.5), v: e.R(6, 13), p: e.R(0, 6), w: e.R(1, 2.2) });
      for (i = 0; i < (e.mob ? 1 : 3); i++) falter.push({ x: e.W * (.2 + i * .3), p: i * 2.1, f: [['#f39a1d', '#8a3d0b'], ['#4a90d9', '#173a6b'], ['#fff3b8', '#c79a2a']][i], v: [9, -7, 8][i] });
      for (i = 0; i < 3; i++) voegel.push({ x: e.W * .55 + i * 17, y: 8 + (i % 2) * 4, p: i });
      var frei = e.zonen[0] ? e.zonen[0].w : 0, w = e.mob ? 92 : frei < 60 ? 120 : Math.min(300, frei + 90), h = e.mob || frei < 60 ? e.ty0 + 2 : 36; zweige = [zweig(e, w, h, 3), zweig(e, w, h, 29)];
    },
    hinten: function (g, e) {
      var i, z = e.z, x, y; e.himmel(g, e, [[0, '#a9d8f2'], [.5, '#d3edf6'], [.78, '#f6f3e2'], [1, '#fde9c9']]);
      e.licht(g, e.W * .5, e.H + 4, e.mob ? 120 : 300, '255,236,180', .55);
      for (i = 0; i < e.W / 170 + 1; i++) { x = z(0, e.W); y = z(6, 16); e.wolke(g, x, y, z(44, 90), z(9, 13), '255,255,255', .8, z); }
      e.huegel(g, e, e.welle(e.H - 14, 4, 160, 1), [[0, '#b9dcc3'], [1, '#d6ebc4']], e.H - 19); e.huegel(g, e, e.welle(e.H - 11, 3, 110, 4), [[0, '#9ccf94'], [1, '#bfe09a']], e.H - 15);
    },
    mitte: function (c, e, dt) { for (var i = 0; i < voegel.length; i++) { var p = voegel[i]; p.x += 15 * dt; if (p.x > e.W + 20) p.x = -20 - i * 14; var y = p.y + 2 * Math.sin(e.T * .9 + p.p); e.vogel(c, p.x, y, e.mob ? 2.4 : 3.4, Math.sin(e.T * 7 + p.p), 'rgba(48,66,92,' + (.8 - .6 * e.imText(p.x, y)) + ')', 1.1); } },
    vorn: function (g, e) {
      var z = e.z, x, i, f = e.welle(e.H - 8, 2.4, 120, 0), v = e.welle(e.H - 4.5, 1.6, 80, 2), max = e.H - e.ty1 - 4, h, d;
      for (x = 0; x < e.W; x += z(9, 48)) { h = z(5, Math.min(9, max)); g.fillStyle = '#7a5a48'; g.fillRect(x - .3, f(x) - h * .4, .7, h * .5); for (i = 0; i < 9; i++) { g.fillStyle = ['#f6b3c8', '#fbd3df', '#ec94b0', '#a9d27c'][(z() * 3.4) | 0]; g.beginPath(); g.arc(x + z(-h * .32, h * .32), f(x) - h * .62 + z(-h * .26, h * .26), h * z(.12, .22), 0, 7); g.fill(); } }
      e.huegel(g, e, f, [[0, '#8ecb62'], [1, '#5fa945']], e.H - 11);
      for (x = -2; x < e.W + 2; x += .9) { h = z(2, 5.5); g.strokeStyle = ['#4f9a3a', '#6db54c', '#8fcf5f', '#3f8733'][(z() * 4) | 0]; g.lineWidth = z(.5, .9); g.beginPath(); g.moveTo(x, e.H); g.quadraticCurveTo(x, e.H - h, x + z(-2, 2), v(x) - h * .55); g.stroke(); }
      /* Blumen in Gruppen: viel an den Seiten, wenig unter dem Text */
      for (x = 2; x < e.W; x += z(3, 8)) { d = .5 + .5 * Math.sin(x * .02 + 1) + .4 * Math.sin(x * .053); var frei = !e.imText(x, e.ty1 - 4); if (!frei && d < .72) continue; if (z() < .25) continue; h = frei && !e.mob ? z(10, 21) : z(6, Math.min(11, max + 1)); blume(g, x, e.H + 1, h, z); }
    },
    oben: function (c, e, dt) {
      var i, p, a, s, k, D = e.D, co, si, wind = 7 + 6 * Math.sin(e.T * .4); 
      for (i = 0; i < 2; i++) { a = (i ? -1 : 1) * (.012 * Math.sin(e.T * .9 + i) + .008 * Math.sin(e.T * 2.1)); co = Math.cos(a) * D; si = Math.sin(a) * D; c.setTransform(i ? -co : co, i ? -si : si, -si, co, i ? e.W * D : 0, -1 * D); c.drawImage(zweige[i], 0, 0, zweige[i].w, zweige[i].h); }
      for (i = 0; i < blueten.length; i++) { p = blueten[i]; a = e.T * p.w + p.p; p.y += p.v * (1 + .4 * Math.sin(a)) * dt; p.x += (wind + 7 * Math.cos(a)) * dt; if (p.y > e.H + 4) { p.y = -4; p.x = Math.random() < .6 ? (Math.random() < .5 ? e.R(0, e.W * .2) : e.R(e.W * .8, e.W)) : e.R(0, e.W); } if (p.x > e.W + 5) p.x = -5; s = Math.cos(a * 1.6); if (Math.abs(s) < .25) s = .25; k = a * .8; co = Math.cos(k) * D; si = Math.sin(k) * D; c.setTransform(co * s, si * s, -si, co, p.x * D, p.y * D); c.globalAlpha = .95 * (1 - .85 * e.imText(p.x, p.y)); c.drawImage(blatt, -p.r, -p.r, p.r * 2, p.r * 2); }
      c.setTransform(D, 0, 0, D, 0, 0); c.globalAlpha = 1;
      for (i = 0; i < falter.length; i++) { p = falter[i]; p.x += p.v * (1 + .6 * Math.sin(e.T * .8 + p.p)) * dt; if (p.x > e.W + 10) p.x = -10; else if (p.x < -10) p.x = e.W + 10; var y = (e.mob ? 9 : 11) + 4 * Math.sin(e.T * 1.1 + p.p) + 1.5 * Math.sin(e.T * 4 + p.p); s = .25 + .75 * Math.abs(Math.sin(e.T * 8 + p.p)); c.globalAlpha = 1 - .85 * e.imText(p.x, y);
        [-1, 1].forEach(function (q) { c.fillStyle = p.f[1]; c.beginPath(); c.ellipse(p.x + q * 2.6 * s, y - 1.6, 2.9 * s, 2.6, q * .5, 0, 7); c.ellipse(p.x + q * 2 * s, y + 1.7, 2.1 * s, 1.9, -q * .4, 0, 7); c.fill(); c.fillStyle = p.f[0]; c.beginPath(); c.ellipse(p.x + q * 2.4 * s, y - 1.5, 2.2 * s, 1.9, q * .5, 0, 7); c.ellipse(p.x + q * 1.8 * s, y + 1.6, 1.5 * s, 1.3, -q * .4, 0, 7); c.fill(); }); c.fillStyle = '#2b1c14'; c.beginPath(); c.ellipse(p.x, y, .55, 2.7, 0, 0, 7); c.fill(); }
      c.globalAlpha = 1;
    }
  };
});
