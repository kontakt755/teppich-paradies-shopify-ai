/* Saison-Banner, gemeinsame Grundlage fuer alle Anlaesse (Szenen: assets/tp-saison-NAME.js).
   Eine Szene liefert bis zu vier Ebenen, von hinten nach vorn:
     hinten(g, e)     einmal gemalt: Himmel, Ferne
     mitte(c, e, dt)  je Bild: was hinter der Landschaft lebt (Polarlicht, Feuerwerk, Voegel)
     vorn(g, e)       einmal gemalt: Landschaft und grosse Motive
     oben(c, e, dt)   je Bild: Licht, Rauch, Schnee, Blaetter
   e: W, H, T (Sekunden), mob, zonen (frei von Text), ty0/ty1 (Textzeile oben/unten), z (fester Zufall).
   Haelt nach 5 Sekunden Bewegung an, das Bild bleibt stehen (Inhaber 29.12.2026, WCAG 2.2.2).
   Steht still bei "Bewegung reduzieren", im Hintergrund-Tab und ausserhalb des Bildes.
   Bewegt sich erst nach dem Laden der Seite (im Leerlauf) und hoechstens mit 30 Bildern je Sekunde:
   mit 60 Bildern ab Seitenstart kostete die Leiste am Handy 2,3 bis 3,0 s Hauptthread (Lighthouse 23.12.). */
(function () {
  var PI2 = Math.PI * 2, RM = matchMedia('(prefers-reduced-motion: reduce)');
  var BILD_MS = 30; /* Mindestabstand zweier Bilder: bei 60 und 120 Hz genau 30 Bilder je Sekunde */
  var DAUER_MS = 5000; /* so lange bewegt sich ein Banner je Seitenaufruf; Pausen (verdeckt, weggescrollt) zaehlen nicht */
  /* erst nach "load" und im Leerlauf freigeben; bis dahin steht das erste Bild still */
  var geladen = false, wartend = [];
  function nachLaden(f) { if (geladen) f(); else wartend.push(f); }
  function freigeben() {
    (window.requestIdleCallback || function (f) { return setTimeout(f, 200); })(function () {
      geladen = true; wartend.splice(0).forEach(function (f) { f(); });
    }, { timeout: 3000 });
  }
  if (document.readyState === 'complete') freigeben(); else window.addEventListener('load', freigeben, { once: true });

  /* fester Zufall: die Landschaft sieht nach jedem Neuzeichnen gleich aus */
  function zufall(s) { return function (a, b) { s = (s * 16807) % 2147483647; var r = s / 2147483647; return a === undefined ? r : a + r * (b - a); }; }
  function R(a, b) { return a + Math.random() * (b - a); }
  function blatt(w, h, d) { var o = document.createElement('canvas'); o.width = Math.ceil(w * d); o.height = Math.ceil(h * d); var g = o.getContext('2d'); g.scale(d, d); o.g = g; return o; }

  var schein = {}; /* weiche Lichtpunkte, je Farbe einmal gemalt; farbe als 'r,g,b' */
  function licht(c, x, y, r, farbe, a) {
    var s = schein[farbe];
    if (!s) {
      s = schein[farbe] = blatt(64, 64, 1);
      var v = s.g.createRadialGradient(32, 32, 0, 32, 32, 32);
      v.addColorStop(0, 'rgba(' + farbe + ',1)'); v.addColorStop(.25, 'rgba(' + farbe + ',.55)'); v.addColorStop(.6, 'rgba(' + farbe + ',.13)'); v.addColorStop(1, 'rgba(' + farbe + ',0)');
      s.g.fillStyle = v; s.g.fillRect(0, 0, 64, 64);
    }
    c.globalAlpha = a < 0 ? 0 : a > 1 ? 1 : a; c.drawImage(s, x - r, y - r, r * 2, r * 2); c.globalAlpha = 1;
  }
  function verlauf(g, y0, y1, stufen) { var v = g.createLinearGradient(0, y0, 0, y1); stufen.forEach(function (s) { v.addColorStop(s[0], s[1]); }); return v; }
  function himmel(g, e, stufen) { g.fillStyle = verlauf(g, 0, e.H, stufen); g.fillRect(0, 0, e.W, e.H); }
  /* weiche Welle aus drei Sinus: Grundlinie jeder Huegelkette */
  function welle(basis, hub, lang, ph) { return function (x) { return basis + hub * (Math.sin(x / lang + ph) * .6 + Math.sin(x / lang * 2.3 + ph * 2.1) * .28 + Math.sin(x / lang * 5.1 + ph * 3.7) * .12); }; }
  function huegel(g, e, f, stufen, y0) {
    g.beginPath(); g.moveTo(0, e.H); for (var x = 0; x <= e.W + 4; x += 4) g.lineTo(x, f(x)); g.lineTo(e.W, e.H); g.closePath();
    g.fillStyle = verlauf(g, y0, e.H, stufen); g.fill();
  }
  /* Tanne mit haengenden, gezackten Aesten; o: a dunkel, b hell, schnee (Farbe oder leer) */
  function tanne(g, x, b, h, o) {
    var n = h > 26 ? 8 : h > 13 ? 6 : 4, i, k, w = h * .3, z = zufall(Math.round(x * 13 + h * 7) + 1);
    g.fillStyle = o.stamm || '#23170f'; g.fillRect(x - h * .022, b - h * .1, h * .044, h * .11);
    for (i = n - 1; i >= 0; i--) {
      var y0 = b - h + h * .82 * Math.pow(i / n, 1.05), y1 = b - h + h * .95 * (i + 1.25) / (n + .25), hw = w * Math.pow((i + 1) / n, .9), dy = (y1 - y0), zack = n;
      var v = g.createLinearGradient(x - hw, 0, x + hw, 0); v.addColorStop(0, o.a); v.addColorStop(.45, o.a); v.addColorStop(1, o.b);
      g.fillStyle = v; g.beginPath(); g.moveTo(x, y0);
      g.quadraticCurveTo(x - hw * .3, y0 + dy * .62, x - hw, y1);
      for (k = 1; k < zack; k++) { var q = k / zack; g.lineTo(x - hw + 2 * hw * q, y1 + dy * (k % 2 ? -.2 : .08) + dy * .1 * Math.sin(q * Math.PI)); }
      g.lineTo(x + hw, y1); g.quadraticCurveTo(x + hw * .3, y0 + dy * .62, x, y0); g.fill();
      if (o.schnee) {
        g.strokeStyle = o.schnee; g.lineCap = 'round';
        [-1, 1].forEach(function (s) {
          g.lineWidth = Math.max(.5, h * .026) * (s < 0 ? .8 : 1.1); g.beginPath();
          g.moveTo(x + s * hw * .22, y0 + dy * .42); g.quadraticCurveTo(x + s * hw * .5, y0 + dy * .72, x + s * hw * z(.8, .97), y1 - dy * .04); g.stroke();
        });
      }
    }
    if (o.schnee) { g.fillStyle = o.schnee; g.beginPath(); g.moveTo(x, b - h - h * .01); g.lineTo(x + w * .13, b - h * .93); g.lineTo(x - w * .13, b - h * .93); g.fill(); }
  }
  /* Haus: Giebelseite oder Traufseite, Fenster leuchten; o: wand, dach, licht, schnee */
  function haus(g, x, b, w, h, o) {
    var dh = o.giebel ? h * .55 : h * .45, wh = h - dh, i, n = Math.max(1, Math.round(w / 6));
    g.fillStyle = verlauf(g, b - wh, b, [[0, o.wand], [1, o.wand2 || o.wand]]); g.fillRect(x, b - wh, w, wh + 1);
    if (o.giebel) { g.beginPath(); g.moveTo(x, b - wh); g.lineTo(x + w / 2, b - h); g.lineTo(x + w, b - wh); g.fill(); }
    g.fillStyle = o.kamin || '#3a211c'; g.fillRect(x + w * .7, b - h - h * .08, Math.max(1.2, w * .1), dh * .7);
    if (o.giebel) {
      g.strokeStyle = o.dach; g.lineWidth = Math.max(1.2, h * .12); g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(x - w * .09, b - wh + h * .06); g.lineTo(x + w / 2, b - h); g.lineTo(x + w * 1.09, b - wh + h * .06); g.stroke();
    } else {
      g.fillStyle = o.dach; g.beginPath(); g.moveTo(x - w * .07, b - wh + .5); g.lineTo(x + w * .08, b - h); g.lineTo(x + w * .92, b - h); g.lineTo(x + w * 1.07, b - wh + .5); g.closePath(); g.fill();
    }
    g.fillStyle = o.licht;
    for (i = 0; i < n; i++) { var fw = Math.min(2.2, w / n * .42), fx = x + (i + .5) * w / n - fw / 2; if (!(o.dunkel && (i + Math.round(x)) % 3 === 0)) g.fillRect(fx, b - wh * .72, fw, wh * .42); }
    if (o.giebel && h > 11) g.fillRect(x + w / 2 - .8, b - wh - dh * .38, 1.6, 1.8);
  }
  /* Tier und Vogel als einfache, saubere Umrisse */
  function vogel(c, x, y, s, schlag, farbe, dicke) {
    c.strokeStyle = farbe; c.lineWidth = dicke || 1; c.lineCap = 'round'; c.beginPath();
    c.moveTo(x - s, y - s * .55 * schlag); c.quadraticCurveTo(x - s * .45, y - s * .5 * schlag - s * .12, x, y);
    c.quadraticCurveTo(x + s * .45, y - s * .5 * schlag - s * .12, x + s, y - s * .55 * schlag); c.stroke();
  }

  /* Schoenwetterwolke: flacher Boden, aufgetuermte Mitte, viele weiche Ballen */
  function wolke(g, x, y, w, h, farbe, a, z) {
    for (var i = 0, n = 34; i < n; i++) {
      var u = i / (n - 1) * 2 - 1, k = 1 - u * u, r = h * (.55 + .6 * k), px = x + u * w / 2 + z(-2, 2), py = y - h * .7 * k * z(0, 1), v = g.createRadialGradient(px, py, 0, px, py, r);
      v.addColorStop(0, 'rgba(' + farbe + ',' + a * .3 + ')'); v.addColorStop(.55, 'rgba(' + farbe + ',' + a * .2 + ')'); v.addColorStop(1, 'rgba(' + farbe + ',0)'); g.fillStyle = v; g.fillRect(px - r, py - r, r * 2, r * 2);
    }
  }

  var HILFE = { wolke: wolke, zufall: zufall, R: R, blatt: blatt, licht: licht, verlauf: verlauf, himmel: himmel, welle: welle, huegel: huegel, tanne: tanne, haus: haus, vogel: vogel, PI2: PI2 };

  function buehne(bar, szene) {
    var host = bar.querySelector('.tp-tb__saison'); if (!host) return;
    var cv = document.createElement('canvas'), c = cv.getContext('2d'); if (!c) return;
    host.appendChild(cv);
    var e = { W: 0, H: 0, T: 0, mob: false, zonen: [], ty0: 0, ty1: 0, D: 1 }, hi, vo, raf = 0, letzt = 0, bewegt = 0, sicht = true, text = [], stand = '';
    for (var k in HILFE) e[k] = HILFE[k];

    /* Hoehe der Schrift selbst, nicht des Kastens: am Handy haben Links groessere Tippflaechen.
       Startwerte weit aussen: ist die Leiste weggescrollt, sind alle Koordinaten negativ */
    function zeile(n) { var w = document.createTreeWalker(n, 4), r = document.createRange(), o = 1e6, u = -1e6, q; while (w.nextNode()) { r.selectNodeContents(w.currentNode); q = r.getBoundingClientRect(); if (q.width) { o = Math.min(o, q.top); u = Math.max(u, q.bottom); } } return [o, u]; }
    /* wo steht Text? daraus die freien Zonen; am Handy liegen alle Aussagen uebereinander */
    function zonen() {
      var b = bar.getBoundingClientRect(), p = 0; text = []; e.zonen = []; e.ty0 = e.H; e.ty1 = 0;
      bar.querySelectorAll('.tp-tb__item, .tp-tb__tel').forEach(function (n) {
        var q = n.getBoundingClientRect(); if (!q.width) return;
        var h = zeile(n); if (h[1] < h[0]) h = [q.top, q.bottom]; /* kein Textknoten messbar: der Kasten zaehlt */
        /* immer innerhalb der Leiste, sonst rechnen die Szenen mit negativen Hoehen (22.12.: Tab fror ein) */
        var o = Math.max(0, Math.min(e.H, h[0] - b.top)), u = Math.max(0, Math.min(e.H, h[1] - b.top));
        text.push({ l: q.left - b.left, r: q.right - b.left, o: o, u: u }); e.ty0 = Math.min(e.ty0, o); e.ty1 = Math.max(e.ty1, u);
      });
      text.sort(function (a, b2) { return a.l - b2.l; });
      text.forEach(function (t) { if (t.l - p > 8) e.zonen.push({ l: p, r: t.l - 8, w: t.l - 8 - p }); p = Math.max(p, t.r + 8); });
      if (e.W - p > 0) e.zonen.push({ l: p, r: e.W, w: e.W - p });
    }
    /* 0 = frei, 1 = mitten im Text; 7 px weicher Rand */
    e.imText = function (x, y) {
      for (var i = 0, m = 0; i < text.length; i++) {
        var t = text[i], d = Math.max(t.l - x, x - t.r, t.o + 2 - y, y - t.u + 2);
        if (d < 7) m = Math.max(m, d <= 0 ? 1 : 1 - d / 7);
      }
      return m;
    };
    /* Zwei Plaetze fuer grosse Motive: die breitesten freien Zonen, sonst klein am Rand unter der Textzeile.
       breit = noetige Breite; Ergebnis {x, h (erlaubte Hoehe), gross, l, r}, links vor rechts */
    e.plaetze = function (breit) {
      var g = e.zonen.filter(function (z) { return z.w >= breit; }).sort(function (a, b2) { return b2.w - a.w; }).slice(0, 2)
        .map(function (z) { return { x: (z.l + z.r) / 2, l: z.l, r: z.r, w: z.w, h: e.H - 5, gross: true }; });
      var klein = e.H - e.ty1 - 1, rand = [e.W * .09, e.W * .91].map(function (x) { return { x: x, l: x - 20, r: x + 20, w: 40, h: klein, gross: false }; });
      if (!g.length) g = rand;
      else if (g.length < 2) g.push(g[0].x > e.W / 2 ? rand[0] : rand[1]);
      return g.sort(function (a, b2) { return a.x - b2.x; });
    };

    function bild(dt) {
      e.T += dt; c.setTransform(e.D, 0, 0, e.D, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      c.drawImage(hi, 0, 0, e.W, e.H); if (szene.mitte) { szene.mitte(c, e, dt); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; }
      c.drawImage(vo, 0, 0, e.W, e.H); if (szene.oben) szene.oben(c, e, dt);
    }
    function bauen() { /* nur neu malen, wenn sich Groesse oder Textlage geaendert hat */
      var w = bar.clientWidth, h = bar.clientHeight, s; if (!w || !h) return;
      e.W = w; e.H = h; e.mob = w < 768; e.D = Math.min(2, window.devicePixelRatio || 1); zonen();
      s = [w, h, e.D].concat(text.map(function (t) { return [t.l, t.r, t.o, t.u].map(Math.round); })).join(); if (s === stand) return; stand = s;
      cv.width = w * e.D; cv.height = h * e.D;
      hi = blatt(w, h, e.D); vo = blatt(w, h, e.D); e.z = zufall(szene.saat || 7);
      if (szene.start) szene.start(e); szene.hinten(hi.g, e); szene.vorn(vo.g, e);
      for (var i = 0; i < 40; i++) if (szene.oben) { e.T += .1; szene.oben(c, e, .1); } /* Teilchen verteilen, ehe das erste Bild steht */
      bild(0);
    }
    function lauf(n) {
      raf = requestAnimationFrame(lauf); if (n - letzt < BILD_MS) return; /* hoechstens 30 Bilder je Sekunde */
      var dt = letzt ? Math.min(.05, (n - letzt) / 1000) : 0; bewegt += letzt ? n - letzt : 0; letzt = n; bild(dt);
      if (bewegt >= DAUER_MS) takt();
    }
    function takt() {
      var an = geladen && sicht && !document.hidden && !RM.matches && bewegt < DAUER_MS;
      if (an && !raf) { letzt = 0; raf = requestAnimationFrame(lauf); } else if (!an && raf) { cancelAnimationFrame(raf); raf = 0; }
    }
    var ro = new ResizeObserver(bauen), liste = bar.querySelector('.tp-tb__list'); ro.observe(bar); if (liste) ro.observe(liste);
    new IntersectionObserver(function (x) { sicht = x[x.length - 1].isIntersecting; takt(); }).observe(bar);
    document.addEventListener('visibilitychange', takt); if (RM.addEventListener) RM.addEventListener('change', takt);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(bauen);
    bauen(); nachLaden(takt);
    bar.tpSaison = { e: e, bild: bild };
  }

  window.tpSaison = function (name, szene) {
    [].forEach.call(document.querySelectorAll('.tp-tb--' + name), function (bar) { buehne(bar, szene()); });
  };
})();
