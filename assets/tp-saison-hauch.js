/* Das Saison-Banner laeuft hinter Kopf und Suche weiter - gleiche Farben und Motive
   je Anlass. Nur Startseite, nie ueber Produktbildern, faengt keine Klicks. */
(function () {
  var leiste = document.querySelector('.tp-tb[class*="tp-tb--"]');
  if (!leiste || matchMedia('(prefers-reduced-data: reduce)').matches) return;
  var saison = leiste.className.split('tp-tb--')[1].split(' ')[0];
  /* t = Verlauf (RGB), f = Farben, form = Teilchen, v = Tempo (negativ steigt), kette = Girlande */
  var A = {
    weihnachten: { t: '74,28,22', f: ['#fff'], form: 'flocke', v: 1, kette: 'licht', stern: true },
    winter: { t: '23,42,67', f: ['#fff'], form: 'flocke', v: 1 },
    fruehling: { t: '47,111,134', f: ['#f4a9bd', '#f9c9d6', '#fff'], form: 'blatt', v: 1 },
    sommer: { t: '13,72,119', f: ['#3d6f8f'], form: 'moewe', v: 0 },
    herbst: { t: '120,70,25', f: ['#d9731f', '#a94f1d', '#e6b13c', '#8a3b17'], form: 'blatt', v: 1.2 },
    ostern: { t: '60,52,110', f: ['#f4b6c4', '#9fd0e8', '#f3d670', '#b9dca0'], form: 'ei', v: 0.7 },
    valentin: { t: '122,29,60', f: ['#d6335c', '#f26d8f', '#e6b13c'], form: 'herz', v: 0.8, menge: 0.12 },
    halloween: { t: '45,22,66', f: ['#1d1027', '#d9731f'], form: 'fledermaus', v: 0.25 },
    silvester: { t: '15,23,51', f: ['#e6b13c', '#e2475a', '#4aa3df', '#52b788', '#8d6bc4'], form: 'konfetti', v: 1.3 }
  }[saison];
  if (!A) return;
  var kopf = document.getElementById('header-group');
  if (!kopf) return;
  var css = document.createElement('style');
  css.textContent =
    '#header-group{position:relative}' +
    '.tp-hauch,.tp-hauch-cv{position:absolute;left:0;width:100%;pointer-events:none;z-index:30}' +
    '.tp-hauch{mix-blend-mode:multiply;background:linear-gradient(180deg,rgba(' + A.t + ',.22),rgba(' + A.t + ',.08) 45%,rgba(' + A.t + ',0))}' +
    '#header-group:has(details[open]) :is(.tp-hauch,.tp-hauch-cv){display:none}';
  document.head.appendChild(css);
  var schleier = document.createElement('div'), c = document.createElement('canvas');
  schleier.className = 'tp-hauch'; c.className = 'tp-hauch-cv';
  schleier.setAttribute('aria-hidden', 'true'); c.setAttribute('aria-hidden', 'true');
  kopf.appendChild(schleier); kopf.appendChild(c);
  var inhalt = document.getElementById('MainContent') || document.querySelector('main');
  function unter() {
    var o = leiste.offsetHeight, h = Math.max(0, inhalt.getBoundingClientRect().top - leiste.getBoundingClientRect().bottom) + 'px';
    schleier.style.top = c.style.top = o + 'px'; schleier.style.height = c.style.height = h;
  }
  unter(); var ro = new ResizeObserver(unter); ro.observe(leiste); ro.observe(document.body);
  var x = c.getContext('2d'), ruhig = matchMedia('(prefers-reduced-motion: reduce)');
  var FARBE = ['255,86,64', '255,196,84', '96,226,128', '255,236,200'];
  var W = 0, H = 0, flocken = [], sterne = [], t = 0, zuletzt = 0, raf = 0, sichtbar = true;
  function aufbau() {
    var r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), mob = innerWidth < 768;
    W = r.width; H = r.height; c.width = W * d; c.height = H * d; x.setTransform(d, 0, 0, d, 0, 0);
    flocken = []; sterne = [];
    for (var i = 0; i < Math.round((mob ? 30 : 75) * (A.form === 'flocke' ? 0.55 : A.form === 'fledermaus' ? 0.1 : A.form === 'moewe' ? 0.08 : A.menge || 0.25)); i++) flocken.push({ x: Math.random() * W, y: Math.random() * H, r: 1.2 + Math.random() * 2, v: 9 + Math.random() * 18, p: Math.random() * 6 });
    for (var j = 0; j < (mob ? 3 : 6); j++) sterne.push({ x: (j + 0.2 + Math.random() * 0.6) * W / (mob ? 3 : 6), y: 18 + Math.random() * H * 0.6, r: 3.5 + Math.random() * 3, p: Math.random() * 6 });
  }
  function licht(px, py, r, farbe, a) {
    var g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(' + farbe + ',' + a + ')'); g.addColorStop(1, 'rgba(' + farbe + ',0)');
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
  }
  function male(dt) {
    zeichne(dt);
  }
  function zeichne(dt) {
    var mob = innerWidth < 768, seg = mob ? 96 : 132, hang = mob ? 2 : 3, ab = mob ? 19 : 24;
    x.clearRect(0, 0, W, H);
    if (A.kette) {
      x.strokeStyle = 'rgba(40,20,14,.6)'; x.lineWidth = 1; x.beginPath();
      for (var px = 0; px <= W; px += 3) { var u = (px % seg) / seg; x.lineTo(px, 2 + hang * 4 * u * (1 - u)); }
      x.stroke();
      for (var i = 0, lx = ab / 2; lx < W; lx += ab, i++) {
        var p = (lx % seg) / seg, ly = 5 + hang * 4 * p * (1 - p), w = 0.5 + 0.5 * Math.sin(i * 0.62 - t * 4.2), b = 0.3 + 0.7 * w * w * w;
        if (A.kette === 'licht') {
          licht(lx, ly, 11, FARBE[i % 4], b * 0.8);
          x.fillStyle = 'rgba(' + FARBE[i % 4] + ',1)'; x.beginPath(); x.ellipse(lx, ly, 2.2, 3.2, 0, 0, 7); x.fill();
        } else { x.fillStyle = A.f[i % A.f.length]; form('herz', lx, ly + 2, 3 + b * 1.5, 0); }
      }
    }
    flocken.forEach(function (f, n) {
      if (A.form === 'moewe') { f.x += f.v * 1.3 * dt; if (f.x > W + 14) f.x = -14; }
      f.y += f.v * A.v * dt; f.x += Math.sin(t * 0.9 + f.p) * (A.form === 'fledermaus' ? 45 : 9) * dt;
      if (f.y > H + 6) { f.y = -6; f.x = Math.random() * W; }
      if (f.y < -6) { f.y = H + 6; f.x = Math.random() * W; }
      if (A.form === 'fledermaus') { f.x += (n % 2 ? 26 : -26) * dt; if (f.x > W + 12) f.x = -12; if (f.x < -12) f.x = W + 12; }
      x.globalAlpha = Math.max(0, Math.min(1, (H - f.y) / 30));
      x.fillStyle = A.f[n % (A.form === 'fledermaus' ? 1 : A.f.length)];
      x.shadowColor = 'rgba(70,45,60,.5)'; x.shadowBlur = 3;
      form(A.form, f.x, f.y, f.r * (A.form === 'flocke' ? 0.9 : 1.7), t * 1.5 + f.p);
    });
    x.shadowBlur = 0; x.globalAlpha = 1;
    if (A.stern) sterne.forEach(function (s) {
      var a = 0.55 + 0.45 * Math.sin(t * 1.4 + s.p), r = s.r * (0.85 + 0.25 * a);
      licht(s.x, s.y, r * 2.4, '255,196,84', a * 0.55);
      x.fillStyle = '#d99a1c'; x.globalAlpha = 0.65 + 0.35 * a; x.beginPath();
      for (var k = 0; k < 10; k++) { var w = k * Math.PI / 5 - Math.PI / 2, q = k % 2 ? r * 0.42 : r; x.lineTo(s.x + q * Math.cos(w), s.y + q * Math.sin(w)); }
      x.fill(); x.globalAlpha = 1;
    });
    frei.forEach(function (r) { x.clearRect(r[0], r[1], r[2], r[3]); });
  }
  /* Texte, Logo und Suche bleiben frei: dort wird die Ebene wieder geloescht */
  var frei = [];
  function messen() {
    var b = c.getBoundingClientRect();
    function rechtecke(q) {
      return [].slice.call(kopf.querySelectorAll(q)).map(function (e) { return e.getBoundingClientRect(); })
        .filter(function (r) { return r.width > 0 && r.bottom > b.top && r.top < b.bottom; });
    }
    var alle = rechtecke('.header-logo__image, .tp-hs__input, .tp-hs__btn, .header-actions__action, summary, .menu-list__link');
    frei = alle.map(function (r) {
      var luft = r.height > 30 ? 4 : 2, logo = r.width > 80 && r.width < 140 && r.height > 36, oben = logo ? -1 : 4;
      return [r.left - b.left - luft, r.top - b.top + oben, r.width + 2 * luft, r.height - 2 * oben];
    });
  }
  function ei(px, py, rx, ry, farbe, dreh) { x.fillStyle = farbe; x.beginPath(); x.ellipse(px, py, rx, ry, dreh || 0, 0, 7); x.fill(); }
  function eck(punkte, farbe) { x.fillStyle = farbe; x.beginPath(); punkte.forEach(function (p, i) { x[i ? 'lineTo' : 'moveTo'](p[0], p[1]); }); x.fill(); }
  function strich(p, farbe, w) { x.strokeStyle = farbe; x.lineWidth = w; x.lineCap = 'round'; x.beginPath(); x.moveTo(p[0], p[1]); x.quadraticCurveTo(p[2], p[3], p[4], p[5]); x.stroke(); }
  function form(art, px, py, r, dreh) {
    x.save(); x.translate(px, py); x.beginPath();
    if (art === 'moewe') { x.moveTo(-r, -r * 0.1); x.quadraticCurveTo(-r * 0.5, -r * (0.7 + 0.2 * Math.sin(dreh * 3)), 0, 0); x.quadraticCurveTo(r * 0.5, -r * (0.7 + 0.2 * Math.sin(dreh * 3)), r, -r * 0.1); x.strokeStyle = x.fillStyle; x.lineWidth = 1.4; x.stroke(); x.restore(); return; }
    if (art === 'blatt') { x.rotate(dreh); x.ellipse(0, 0, r, r * 0.5, 0, 0, 7); }
    else if (art === 'ei') { x.rotate(Math.sin(dreh) * 0.4); x.ellipse(0, 0, r * 0.7, r, 0, 0, 7); }
    else if (art === 'konfetti') { x.rotate(dreh); x.rect(-r * 0.7, -r * 0.3, r * 1.4, r * 0.6 * Math.abs(Math.cos(dreh)) + 1); }
    else if (art === 'herz') { x.moveTo(0, r); x.bezierCurveTo(-r * 1.6, -r * 0.2, -r * 0.6, -r * 1.3, 0, -r * 0.4); x.bezierCurveTo(r * 0.6, -r * 1.3, r * 1.6, -r * 0.2, 0, r); }
    else if (art === 'fledermaus') {
      var h = r * 0.6 * Math.sin(dreh * 5);
      x.moveTo(0, -r * 0.3); x.quadraticCurveTo(r, -r - h, r * 2, -h); x.quadraticCurveTo(r, -r * 0.1, 0, r * 0.5);
      x.quadraticCurveTo(-r, -r * 0.1, -r * 2, -h); x.quadraticCurveTo(-r, -r - h, 0, -r * 0.3);
    } else x.arc(0, 0, r, 0, 7);
    x.fill(); x.restore();
  }
  function lauf(n) {
    raf = 0; if (!sichtbar || document.hidden || ruhig.matches) return;
    var dt = zuletzt ? Math.min(0.05, (n - zuletzt) / 1000) : 0; zuletzt = n; t += dt; male(dt); raf = requestAnimationFrame(lauf);
  }
  function start() { if (!raf && sichtbar && !document.hidden && !ruhig.matches) { zuletzt = 0; raf = requestAnimationFrame(lauf); } }
  new ResizeObserver(function () { aufbau(); messen(); male(0); start(); }).observe(c);
  new IntersectionObserver(function (e) { sichtbar = e[0].isIntersecting; start(); }).observe(c);
  document.addEventListener('visibilitychange', start);
})();
