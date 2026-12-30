/* Nur Startseite: die Saison klingt hinter Kopf und Suche aus - ein Hauch Farbe und wenige Teilchen, die aus dem
   Banner herabfallen. Teilchen blenden vor Logo, Suche, Menue und Knoepfen weich aus (nie hart abgeschnitten).
   Haelt wie das Banner nach 5 Sekunden an, die Teilchen bleiben stehen (assets/tp-saison.js, DAUER_MS). */
(function () {
  var leiste = document.querySelector('.tp-tb[class*="tp-tb--"]'), kopf = document.getElementById('header-group');
  var inhalt = document.getElementById('MainContent') || document.querySelector('main');
  if (!leiste || !kopf || !inhalt || matchMedia('(prefers-reduced-data: reduce)').matches) return;
  /* ton = Farbhauch (RGB), f = Farben, art = Form, n = Menge Desktop, v = Fallen in px/s (negativ steigt) */
  var A = {
    winter: { ton: '120,170,215', f: ['#a9c8e4', '#c3daee', '#8fb6d9'], art: 'flocke', n: 46, v: 15 },
    weihnachten: { ton: '222,150,96', f: ['#a9c6e2', '#bdd3e8', '#e0ac4a'], art: 'flocke', gold: 2, n: 42, v: 13 },
    silvester: { ton: '140,110,200', f: ['#d9a53a', '#e2475a', '#4a90d9', '#3fa877', '#8d6bc4'], art: 'konfetti', n: 26, v: 20 },
    halloween: { ton: '150,80,150', f: ['#3a1a52'], art: 'maus', n: 6, v: 0 },
    herbst: { ton: '226,150,70', f: ['#d9731f', '#b8451c', '#e6a92f', '#96401a'], art: 'blatt', n: 20, v: 16 },
    sommer: { ton: '90,185,215', f: ['#f0b93a', '#f7d272'], art: 'funke', n: 26, v: -5 },
    valentin: { ton: '225,90,130', f: ['#e0466c', '#f08aa4', '#d9a53a'], art: 'herz', n: 16, v: -9 },
    fruehling: { ton: '140,200,130', f: ['#f29ab6', '#f7bccd', '#ec7fa2'], art: 'bluete', n: 22, v: 12 },
    ostern: { ton: '170,200,120', f: ['#f29ab6', '#7fc0e6', '#f0c03e', '#a98be0', '#86c886'], art: 'bluete', n: 20, v: 10 }
  }[leiste.className.split('tp-tb--')[1].split(' ')[0]];
  if (!A) return;

  var css = document.createElement('style');
  css.textContent = '#header-group{position:relative}.tp-hauch{position:absolute;left:0;width:100%;pointer-events:none;z-index:30}div.tp-hauch{mix-blend-mode:multiply;background:linear-gradient(180deg,rgba(' + A.ton + ',.26),rgba(' + A.ton + ',.07) 55%,rgba(' + A.ton + ',0))}#header-group:has(details[open]) .tp-hauch{display:none}';
  document.head.appendChild(css);
  /* Farbe multipliziert (Logo und Schrift behalten ihre Kraft), Teilchen liegen auf eigener Ebene */
  var ton = document.createElement('div'); ton.className = 'tp-hauch'; ton.setAttribute('aria-hidden', 'true'); kopf.appendChild(ton);
  var c = document.createElement('canvas'), x = c.getContext('2d'), ruhig = matchMedia('(prefers-reduced-motion: reduce)');
  c.className = 'tp-hauch'; c.setAttribute('aria-hidden', 'true'); kopf.appendChild(c);

  var W = 0, H = 0, D = 1, T = 0, P = [], frei = [], letzt = 0, bewegt = 0, raf = 0, sicht = true, DAUER_MS = 5000;
  function R(a, b) { return a + Math.random() * (b - a); }
  function lage() {
    var l = leiste.getBoundingClientRect(), h = Math.max(0, Math.round(inhalt.getBoundingClientRect().top - l.bottom));
    ton.style.top = c.style.top = leiste.offsetHeight + 'px'; ton.style.height = c.style.height = h + 'px';
    var b = c.getBoundingClientRect(); D = Math.min(2, devicePixelRatio || 1);
    if (b.width !== W || b.height !== H) {
      W = b.width; H = b.height; c.width = W * D; c.height = H * D; P = [];
      for (var i = 0, n = Math.round(A.n * (W < 768 ? .42 : 1)); i < n; i++) P.push({ x: R(0, W), y: R(0, H), r: R(.75, 1.25), v: R(.7, 1.3), p: R(0, 6), f: A.f[i % A.f.length], art: i % A.f.length === A.gold ? 'funke' : A.art });
    }
    frei = [].map.call(kopf.querySelectorAll('.header-logo__image, .tp-hs__input, .tp-hs__btn, .header-actions__action, summary, .menu-list__link'), function (e) { return e.getBoundingClientRect(); })
      .filter(function (r) { return r.width && r.bottom > b.top && r.top < b.bottom; }).map(function (r) { return [r.left - b.left, r.top - b.top, r.right - b.left, r.bottom - b.top]; });
    male(0);
  }
  /* 1 = frei, 0 = auf einem Bedienelement; 14 px weicher Uebergang */
  function luft(px, py) { var m = 1; frei.forEach(function (r) { var d = Math.max(r[0] - px, px - r[2], r[1] - py, py - r[3]) - 3; m = Math.min(m, d <= 0 ? 0 : d / 14); }); return m; }
  var FORM = {
    flocke: function (r, a) { r *= 3.4; x.rotate(a * .5); x.strokeStyle = x.fillStyle; x.lineCap = 'round'; x.lineWidth = r * .24; x.beginPath(); for (var i = 0; i < 6; i++) { var k = Math.cos(i * 1.047), s = Math.sin(i * 1.047), k2 = Math.cos(i * 1.047 + .5) * .82, s2 = Math.sin(i * 1.047 + .5) * .82, k3 = Math.cos(i * 1.047 - .5) * .82, s3 = Math.sin(i * 1.047 - .5) * .82; x.moveTo(0, 0); x.lineTo(k * r, s * r); x.moveTo(k * r * .5, s * r * .5); x.lineTo(k2 * r, s2 * r); x.moveTo(k * r * .5, s * r * .5); x.lineTo(k3 * r, s3 * r); } x.stroke(); },
    funke: function (r) { r *= 3.4; x.beginPath(); for (var i = 0; i < 8; i++) { var q = i % 2 ? r * .26 : r; x.lineTo(q * Math.cos(i * .785), q * Math.sin(i * .785)); } x.fill(); },
    konfetti: function (r, a) { x.rotate(a); x.scale(1, Math.max(.2, Math.abs(Math.cos(a * 1.7)))); x.fillRect(-r * 2.6, -r * 1.4, r * 5.2, r * 2.8); },
    bluete: function (r, a) { r *= 3.6; x.rotate(a * .6); x.scale(Math.max(.3, Math.abs(Math.cos(a))), 1); x.beginPath(); x.moveTo(0, r); x.bezierCurveTo(-r, r * .2, -r * .8, -r, -r * .12, -r * .88); x.lineTo(0, -r * .68); x.lineTo(r * .12, -r * .88); x.bezierCurveTo(r * .8, -r, r, r * .2, 0, r); x.fill(); },
    blatt: function (r, a) { r *= 5; x.rotate(a * .7); x.scale(Math.max(.25, Math.abs(Math.cos(a * 1.2))), 1); x.beginPath(); x.moveTo(0, -r); x.bezierCurveTo(r * .75, -r * .5, r * .6, r * .5, 0, r * .7); x.bezierCurveTo(-r * .6, r * .5, -r * .75, -r * .5, 0, -r); x.fill(); x.strokeStyle = 'rgba(90,30,8,.5)'; x.lineWidth = .7; x.beginPath(); x.moveTo(0, -r * .7); x.lineTo(0, r * 1.05); x.stroke(); },
    herz: function (r, a) { r *= 4; x.rotate(.2 * Math.sin(a)); x.beginPath(); x.moveTo(0, r * .92); x.bezierCurveTo(-r * .3, r * .62, -r, r * .2, -r, -r * .32); x.bezierCurveTo(-r, -r * .82, -r * .3, -r * 1.02, 0, -r * .46); x.bezierCurveTo(r * .3, -r * 1.02, r, -r * .82, r, -r * .32); x.bezierCurveTo(r, r * .2, r * .3, r * .62, 0, r * .92); x.fill(); },
    maus: function (r, a) { var s = r * 7, h = s * .55 * Math.sin(a * 9); x.beginPath(); x.moveTo(0, -s * .16); [1, -1].forEach(function (q) { x.moveTo(0, -s * .16); x.lineTo(q * s * .09, -s * .34); x.lineTo(q * s * .15, -s * .13); x.quadraticCurveTo(q * s * .5, -s * .34 - h * .7, q * s * 1.1, -h); x.quadraticCurveTo(q * s * .84, s * .02 - h * .55, q * s * .74, s * .2 - h * .5); x.quadraticCurveTo(q * s * .54, s * .02 - h * .2, q * s * .38, s * .26 - h * .1); x.quadraticCurveTo(q * s * .2, s * .1, 0, s * .36); }); x.fill(); }
  };
  function male(dt) {
    T += dt; x.setTransform(D, 0, 0, D, 0, 0); x.clearRect(0, 0, W, H);
    P.forEach(function (p) {
      var a = T * p.v + p.p; p.y += A.v * p.v * dt; p.x += (A.art === 'maus' ? 22 * p.v : 9 * Math.sin(a)) * dt; if (A.art === 'maus') p.y += 7 * Math.cos(a * 1.4) * dt;
      if (p.y > H + 8) { p.y = -8; p.x = R(0, W); } else if (p.y < -10) { p.y = H; p.x = R(0, W); } if (p.x > W + 16) p.x = -16; else if (p.x < -16) p.x = W + 16;
      var o = luft(p.x, p.y) * Math.min(1, (H - p.y) / 34) * (p.art === 'funke' ? .5 + .5 * Math.sin(a * 2) : .9); if (o < .03) return;
      x.save(); x.globalAlpha = o; x.fillStyle = p.f; x.translate(p.x, p.y); FORM[p.art](p.r, a); x.restore();
    });
  }
  function lauf(n) { raf = requestAnimationFrame(lauf); if (n - letzt < 30) return; /* hoechstens 30 Bilder je Sekunde */ var dt = letzt ? Math.min(.05, (n - letzt) / 1000) : 0; bewegt += letzt ? n - letzt : 0; letzt = n; male(dt); if (bewegt >= DAUER_MS) takt(); }
  function takt() { var an = los && sicht && !document.hidden && !ruhig.matches && bewegt < DAUER_MS; if (an && !raf) { letzt = 0; raf = requestAnimationFrame(lauf); } else if (!an && raf) { cancelAnimationFrame(raf); raf = 0; } }
  var ro = new ResizeObserver(lage); ro.observe(leiste); ro.observe(kopf);
  new IntersectionObserver(function (e) { sicht = e[e.length - 1].isIntersecting; takt(); }).observe(c);
  document.addEventListener('visibilitychange', takt); if (ruhig.addEventListener) ruhig.addEventListener('change', takt);
  /* Bewegung erst nach dem Laden der Seite, im Leerlauf (Hauptthread am Handy, Lighthouse 23.12.) */
  var los = false;
  function freigeben() { (window.requestIdleCallback || function (f) { return setTimeout(f, 200); })(function () { los = true; takt(); }, { timeout: 3000 }); }
  if (document.readyState === 'complete') freigeben(); else window.addEventListener('load', freigeben, { once: true });
  lage(); takt();
})();
