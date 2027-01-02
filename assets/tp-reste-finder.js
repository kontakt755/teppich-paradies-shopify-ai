/*
  Reste-Finder (sections/tp-reste-finder.liquid): Raummass eingeben, passende
  Restrollen mit dem Preis fuer das ganze Stueck sehen.

  Keine eigene Preisregel: Boden rechnet TPRaummass.rolleVorschlag mit der
  Abrechnung des Rollenrechners (volle m², assets/tp-rollware-rechner.js),
  Teppich rechnet TPMass.rechnung (assets/tp-masstepich-rechnung.js). Gezeigt
  wird immer Meterware in voller Rollenbreite; Raummass bietet die Produktseite.

  Uebergabe an die Produktseite: Rolle per ?tp_raum_b=&tp_raum_l= (wie der
  Boden-Finder), Kettelteppich per ?breite=&laenge=&form=rechteck.

  Reine Funktionen oben (Tests: qa/tests/tp-reste-finder.test.mjs), DOM unten.
*/
(function (root) {
  'use strict';

  function mitAktion(menge, cent, prozent) {
    return menge * (cent - (prozent > 0 ? Math.floor(cent * prozent / 100) : 0));
  }

  // Alle Rollen, die den Raum b x l in einem Stueck abdecken.
  function boden(rollen, b, l, RM) {
    return rollen.map(function (r) {
      var v = RM.rolleVorschlag({
        breite: b, laenge: l, rollen: [r.breite], raum: false, minLaenge: r.min, maxLaenge: r.max,
        preis: function (art, w, len) { return art === 'meter' ? Math.ceil(w * len / 10000) * r.preis / 100 : 0; }
      });
      var k = v.empfohlen;
      if (!k) return null;
      var qm = Math.ceil(k.breite * k.laenge / 10000);
      return {
        rolle: r, breite: k.breite, laenge: k.laenge, qm: qm,
        summe: mitAktion(qm, r.preis, r.aktion),
        ersparnis: r.uvp > r.preis ? qm * r.uvp - mitAktion(qm, r.preis, r.aktion) : 0,
        url: r.url + '?tp_raum_b=' + b + '&tp_raum_l=' + l
      };
    }).filter(Boolean);
  }

  // Gekettelter Teppich b x l: die Breite liegt quer zur Rolle; passt sie so
  // nicht, wird gedreht. Rechteck, wie im Konfigurator vorausgewaehlt.
  function teppich(rollen, kettel, kettelCent, b, l, M) {
    return rollen.map(function (r) {
      var k = kettel.filter(function (x) { return x.basis === r.id; })[0];
      if (!k) return null;
      var maxL = Math.min(k.max_l, r.rest);
      var lage = [[b, l], [l, b]].filter(function (o) {
        return o[0] <= k.max_b && o[1] <= maxL && Math.min(b, l) >= k.min;
      })[0];
      if (!lage) return null;
      var kante = k.kante_inkl ? 0 : kettelCent;
      var preis = M.rechnung({
        form: 'rechteck', w: lage[0], l: lage[1], preisCent: k.preis, kettelCent: kante, mindestCent: k.mindest
      });
      var abzug = M.aktionAbzugCent({
        menge: preis.menge, preisCent: k.preis, kanteEinheiten: preis.kanteEinheiten, kettelCent: kante,
        promille: k.promille, service: k.service
      });
      return {
        rolle: r, breite: lage[0], laenge: lage[1], summe: preis.summeCent - abzug, ersparnis: 0,
        url: k.url + '?breite=' + lage[0] + '&laenge=' + lage[1] + '&form=rechteck'
      };
    }).filter(Boolean);
  }

  function vorteil(t) { return t.rolle.uvp > t.rolle.preis ? 1 - t.rolle.preis / t.rolle.uvp : 0; }

  function sortiere(treffer, nach) {
    return treffer.slice().sort(function (x, y) {
      var d = nach === 'vorteil' ? vorteil(y) - vorteil(x) : nach === 'rest' ? y.rolle.rest - x.rolle.rest : 0;
      return d || x.summe - y.summe;
    });
  }

  root.TPResteFinder = { boden: boden, teppich: teppich, sortiere: sortiere };
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof document !== 'undefined') (function () {
  'use strict';
  var RF = window.TPResteFinder;
  var ZUERST = 4;
  var MERKER = 'tp_reste_mass';

  function euro(cent) { return (cent / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }); }
  function meter(cm) { return (cm / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function el(tag, klasse, text) {
    var e = document.createElement(tag);
    if (klasse) e.className = klasse;
    if (text) e.textContent = text;
    return e;
  }

  function zeile(t, art) {
    var li = el('li', 'tp-rf__treffer');
    var a = el('a', 'tp-rf__link');
    a.href = t.url;
    if (t.rolle.bild) {
      var img = el('img', 'tp-rf__bild');
      img.src = t.rolle.bild;
      img.alt = '';
      img.width = 120;
      img.height = 120;
      a.appendChild(img);
    }
    var mitte = el('span', 'tp-rf__mitte');
    mitte.appendChild(el('span', 'tp-rf__name', t.rolle.titel));
    mitte.appendChild(el('span', 'tp-rf__stueck', art === 'teppich'
      ? 'Teppich ' + meter(t.breite) + ' × ' + meter(t.laenge) + ' m, gekettelt'
      : 'Stück ' + meter(t.breite) + ' × ' + meter(t.laenge) + ' m'));
    mitte.appendChild(el('span', 'tp-rf__detail', (art === 'teppich' ? '' : t.qm + ' m² × ' + euro(t.summe / t.qm) + ' · ') +
      (t.rolle.material ? t.rolle.material + ' · ' : '') +
      'noch ' + (t.rolle.rest / 100).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' m auf der Rolle'));
    a.appendChild(mitte);
    var rechts = el('span', 'tp-rf__preis');
    rechts.appendChild(el('strong', '', euro(t.summe)));
    if (t.ersparnis > 0) rechts.appendChild(el('span', 'tp-rf__ersparnis', 'Sie sparen ' + euro(t.ersparnis) + ' ggü. UVP'));
    a.appendChild(rechts);
    li.appendChild(a);
    return li;
  }

  function init(box) {
    if (box.getAttribute('data-rf-init') === '1') return;
    var q = function (s) { return box.querySelector(s); };
    var form = q('[data-rf-form]');
    if (!form || !window.TPRaummass || !window.TPMass) return;
    box.setAttribute('data-rf-init', '1');
    var daten = JSON.parse(q('[data-rf-daten]').textContent);
    var rollen = daten.rollen.filter(Boolean);
    var kettel = daten.kettel.filter(Boolean);
    var bIn = q('[data-rf-b]');
    var lIn = q('[data-rf-l]');
    var fehler = q('[data-rf-fehler]');
    var material = q('[data-rf-material]');
    var sortierung = q('[data-rf-sortierung]');
    var liste = q('[data-rf-liste]');
    var mehr = q('[data-rf-mehr]');
    var alleZeigen = false;
    var mass = null;

    function art() { return box.querySelector('[data-rf-art]:checked').value; }

    function zeige() {
      if (!mass) return;
      var a = art();
      var alle = a === 'teppich'
        ? RF.teppich(rollen, kettel, daten.kettel_cent, mass.b, mass.l, window.TPMass)
        : RF.boden(rollen, mass.b, mass.l, window.TPRaummass);
      // Material nur aus den Treffern; eine Wahl ohne Treffer faellt auf "Alle".
      var sorten = alle.map(function (t) { return t.rolle.material; })
        .filter(function (m, i, s) { return m && s.indexOf(m) === i; }).sort();
      var gewaehlt = sorten.indexOf(material.value) >= 0 ? material.value : '';
      material.length = 1;
      sorten.forEach(function (m) { material.add(new Option(m, m)); });
      material.value = gewaehlt;

      var treffer = RF.sortiere(alle.filter(function (t) { return !gewaehlt || t.rolle.material === gewaehlt; }), sortierung.value);
      liste.textContent = '';
      treffer.slice(0, alleZeigen ? treffer.length : ZUERST).forEach(function (t) { liste.appendChild(zeile(t, a)); });
      mehr.hidden = alleZeigen || treffer.length <= ZUERST;
      mehr.textContent = 'Alle ' + treffer.length + ' passenden Reste zeigen';
      q('[data-rf-anzahl]').textContent = (treffer.length === 1 ? '1 Restrolle reicht' : treffer.length + ' Restrollen reichen') +
        ' für ' + (mass.b + ' × ' + mass.l + ' cm').replace(/ /g, '\u00a0');
      q('[data-rf-wahl]').hidden = !alle.length;
      q('[data-rf-leer]').hidden = treffer.length > 0;
      var hinweis = q('[data-rf-hinweis]');
      hinweis.hidden = !treffer.length;
      hinweis.textContent = a === 'teppich'
        ? 'Preis für den fertigen Teppich mit gekettelter Kante, inkl. MwSt., zzgl. Versandkosten.'
        : 'Ein Stück in voller Rollenbreite, Länge mit 10 cm Zugabe zum Anpassen, soweit die Rolle reicht. Berechnet werden volle m², inkl. MwSt., zzgl. Versandkosten. Auf Raummaß zuschneiden wir auf Wunsch, siehe Produktseite.';
      q('[data-rf-ergebnis]').hidden = false;
    }

    function pruefe(still) {
      var RM = window.TPRaummass;
      var b = RM.leseCm(bIn.value);
      var l = RM.leseCm(lIn.value);
      var ok = !b.leer && !l.leer && !b.fehler && !l.fehler;
      if (!still) {
        fehler.textContent = ok ? '' : RM.fehlerText([bIn.value, lIn.value]);
        fehler.hidden = ok;
        [[bIn, b], [lIn, l]].forEach(function (p) {
          if (p[1].leer || p[1].fehler) p[0].setAttribute('aria-invalid', 'true');
          else p[0].removeAttribute('aria-invalid');
        });
        if (!ok) (b.leer || b.fehler ? bIn : lIn).focus();
      }
      mass = ok ? { b: b.cm, l: l.cm } : null;
      if (!ok) q('[data-rf-ergebnis]').hidden = true;
      return ok;
    }

    function beschrifte() {
      var t = art() === 'teppich';
      q('[data-rf-label-b]').textContent = t ? 'Teppichbreite' : 'Raumbreite';
      q('[data-rf-label-l]').textContent = t ? 'Teppichlänge' : 'Raumlänge';
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      alleZeigen = false;
      if (!pruefe()) return;
      try { sessionStorage.setItem(MERKER, JSON.stringify({ b: bIn.value, l: lIn.value, art: art() })); } catch (err) {}
      zeige();
      q('[data-rf-anzahl]').focus({ preventScroll: true });
    });
    form.addEventListener('change', function (e) {
      if (!e.target.hasAttribute('data-rf-art')) return;
      beschrifte();
      alleZeigen = false;
      zeige();
    });
    [material, sortierung].forEach(function (s) { s.addEventListener('change', zeige); });
    mehr.addEventListener('click', function () {
      alleZeigen = true;
      zeige();
      var naechster = liste.children[ZUERST];
      if (naechster) naechster.querySelector('a').focus();
    });

    // Zurueck von der Produktseite: dieselben Masse und Treffer wieder zeigen.
    try {
      var alt = JSON.parse(sessionStorage.getItem(MERKER) || 'null');
      if (alt && !bIn.value && !lIn.value) {
        bIn.value = String(alt.b);
        lIn.value = String(alt.l);
        var radio = box.querySelector('[data-rf-art][value="' + (alt.art === 'teppich' ? 'teppich' : 'boden') + '"]');
        radio.checked = true;
      }
    } catch (err) {}
    beschrifte();
    if (pruefe(true)) zeige();
  }

  function alle() { document.querySelectorAll('[data-tp-reste-finder]').forEach(init); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', alle);
  else alle();
  document.addEventListener('shopify:section:load', alle);
})();
