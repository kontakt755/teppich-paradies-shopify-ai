/*
  Rechenkern fuer Raummass und Teppiche nach Mass.
  Reine Funktionen ohne DOM: dieselbe Datei rechnet im Shop
  (blocks/tp-rollware-rechner.liquid, blocks/tp-einfass-konfigurator.liquid)
  und in den Tests (qa/tests/masstepich-rechnung.test.mjs). Preise kommen nie
  von hier - abgerechnet wird immer Variantenpreis x Menge durch Shopify.
*/
(function (root) {
  'use strict';

  var EPS = 1e-9;

  function flaecheM2(wCm, lCm) {
    return (wCm * lCm) / 10000;
  }

  // Formen, die nicht ueber zwei Seiten (Breite und Laenge) eingegeben werden.
  // Das eine Mass steht immer in w. Alle anderen Formen: 'seiten'.
  var EIN_MASS = {
    rund: 'durchmesser', sechseck: 'durchmesser', achteck: 'durchmesser',
    viertelkreis: 'radius', halbrund: 'breite'
  };
  var MASSWORT = { durchmesser: 'Durchmesser', radius: 'Radius', breite: 'Breite' };

  function eingabe(form) {
    return Object.prototype.hasOwnProperty.call(EIN_MASS, form) ? EIN_MASS[form] : 'seiten';
  }

  // Umschliessendes Rechteck in cm. Halbrund: w ist die gerade Seite, die Tiefe
  // die aufgerundete Haelfte.
  function boxCm(form, wCm, lCm) {
    var art = eingabe(form);
    if (art === 'seiten') return { b: wCm, l: lCm };
    return { b: wCm, l: art === 'breite' ? Math.ceil(wCm / 2) : wCm };
  }

  // Abgerechnet wird das Material, aus dem das Stueck geschnitten wird: jede
  // Form nach dem umschliessenden Rechteck.
  function abrechnungsflaecheM2(form, wCm, lCm) {
    var box = boxCm(form, wCm, lCm);
    return flaecheM2(box.b, box.l);
  }

  function echteFlaecheM2(form, wCm, lCm) {
    if (form === 'rund') return Math.PI * Math.pow(wCm / 200, 2);
    if (form === 'oval') return Math.PI * (wCm / 200) * (lCm / 200);
    return flaecheM2(wCm, lCm);
  }

  // Laenge der Kante in Metern, je Form die echte Kontur (Ellipse nach
  // Ramanujan). Dieselben Formeln naehert die interne Bestellmail ganzzahlig
  // (domains/shopify/benachrichtigungen/interne-bestellmail-block.liquid,
  // operations/lib/resolve.mjs). radiusCm: Eckradius, nur bei abgerundeten Ecken.
  function umfangM(form, wCm, lCm, radiusCm) {
    if (form === 'rund') return (Math.PI * wCm) / 100;
    if (form === 'oval') {
      var a = wCm / 200;
      var b = lCm / 200;
      return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
    }
    // Zwei gerade Seiten und an den Enden zusammen ein Kreis mit der kurzen Seite.
    if (form === 'oval-gerade') {
      return (2 * Math.abs(lCm - wCm) + Math.PI * Math.min(wCm, lCm)) / 100;
    }
    // Bogen plus gerade Seite.
    if (form === 'halbrund') return ((Math.PI * wCm) / 2 + wCm) / 100;
    // Gleichseitig, d von Ecke zu Ecke: sechs Seiten zu d/2.
    if (form === 'sechseck') return (3 * wCm) / 100;
    // Regelmaessig, d von Seite zu Seite: Seite = d x tan(pi/8).
    if (form === 'achteck') return (8 * wCm * Math.tan(Math.PI / 8)) / 100;
    // Rechtwinklig: beide Katheten plus Hypotenuse.
    if (form === 'dreieck') return (wCm + lCm + Math.sqrt(wCm * wCm + lCm * lCm)) / 100;
    // Viertelbogen plus zwei Radien.
    if (form === 'viertelkreis') return ((Math.PI * wCm) / 2 + 2 * wCm) / 100;
    var box = boxCm(form, wCm, lCm);
    var rechteck = 2 * (box.b + box.l);
    // Vier Viertelbogen statt der Ecken: je Ecke 2R gerade weg, pi R / 2 Bogen dazu.
    if (form === 'abgerundete-ecken') {
      var r = Math.min(Number(radiusCm) > 0 ? Number(radiusCm) : 0, Math.min(box.b, box.l) / 2);
      return (rechteck - (8 - 2 * Math.PI) * r) / 100;
    }
    return rechteck / 100;
  }

  // Warenkorbmenge bei Preis pro m2: volle Quadratmeter, aufgerundet.
  function mengeVolleM2(areaM2) {
    return Math.max(1, Math.ceil(areaM2 - EPS));
  }

  // Warenkorbmenge bei Preis pro 0,01 m2.
  function mengeHundertstelM2(areaM2) {
    return Math.max(1, Math.ceil(areaM2 * 100 - EPS));
  }

  // Raummass-Preis je m2: Meterware-Preis plus Aufschlag, auf Cent gerundet.
  function raummassPreis(m2Preis, prozent) {
    return Math.round(m2Preis * (1 + prozent / 100) * 100) / 100;
  }

  // Beim Cover wird die Kante umgeschlagen - das Stueck muss 10 cm schmaler
  // als die Rolle sein.
  function maxBreiteCm(rollenbreiteCm, einfassung) {
    return einfassung === 'cover' ? rollenbreiteCm - 10 : rollenbreiteCm;
  }

  // Kleinste Rolle, aus der sich die Breite schneiden laesst.
  function rolleFuer(wCm, rollen) {
    var sortiert = rollen.slice().sort(function (a, b) { return a - b; });
    for (var i = 0; i < sortiert.length; i++) {
      if (wCm <= sortiert[i] + EPS) return sortiert[i];
    }
    return null;
  }

  function rollenAnzahl(areaM2, deckungM2) {
    if (!(deckungM2 > 0)) return 0;
    return Math.max(1, Math.ceil(areaM2 / deckungM2 - EPS));
  }

  // Kleinstes und groesstes Mass einer Ein-Mass-Form (ausser Rund): dieselben
  // Grenzen wie beim Rechteck, angewandt auf die Box. max 0 = ohne Grenze.
  // o: { minW, minL, maxW, maxL, richtung } in cm
  function masseGrenzen(form, o) {
    var halb = eingabe(form) === 'breite';
    var minW = o.minW || 50;
    var minL = o.minL || 50;
    // Halbrund: w misst quer, die Tiefe (w/2) muss die Mindestseite halten.
    var min = halb ? Math.max(minW, 2 * minL) : Math.max(minW, minL);
    var tiefeJeW = halb ? 2 : 1;
    var grenzen = [];
    if (o.richtung === 'laengs') {
      // w liegt quer zur Rolle, die Tiefe entlang.
      if (o.maxW) grenzen.push(o.maxW);
      if (o.maxL) grenzen.push(tiefeJeW * o.maxL);
    } else {
      // kurze Seite (Tiefe) in die Rolle, lange Seite (w) hoechstens maxL.
      if (o.maxW) grenzen.push(tiefeJeW * o.maxW);
      if (o.maxL) grenzen.push(o.maxL);
    }
    return { min: min, max: grenzen.length ? Math.min.apply(null, grenzen) : 0 };
  }

  function gewichtMeldung(o) {
    return 'Höchstens ' + o.maxKg + ' kg Versandgewicht – bei dieser Qualität bis ca. ' +
      String(Math.floor((o.maxKg / o.kgProQm) * 100) / 100).replace('.', ',') + ' m².';
  }

  // Hinweis zum Masstausch bei fester Zuschnittrichtung (w-526): nur wenn das
  // Stueck andersherum in Breite und Laenge passt, sonst ''.
  function tauschHinweis(w, l, minW, maxW, minL, maxL) {
    if (!(maxW > 0) || !(w > maxW) || !(l >= minW && l <= maxW)) return '';
    if (!(w >= minL) || (maxL > 0 && w > maxL)) return '';
    return 'Andersherum passt es: Breite ' + l + ' cm, Länge ' + w + ' cm. Bitte prüfen, ob die Florrichtung so passt.';
  }

  // o: { form, w, l, maxW, maxL, minW, minL } in cm
  // Rechteck und Oval werden quer oder laengs aus der Rolle geschnitten:
  // entscheidend ist, dass die kuerzere Seite in die Rolle passt (maxW) und
  // die laengere hoechstens maxL misst. 500 x 300 aus der 400er-Rolle geht.
  function pruefeMasse(o) {
    var f = [];
    var minW = o.minW || 50;
    var minL = o.minL || 50;
    if (!(o.w > 0)) return ['Bitte Maße eingeben.'];
    if (o.richtung && o.richtung !== 'laengs') return ['Die Zuschnittrichtung ist nicht verfügbar.'];
    if (o.form === 'rund') {
      if (o.w < minW) f.push('Durchmesser mindestens ' + minW + ' cm.');
      if (o.maxW && o.w > o.maxW) f.push('Durchmesser höchstens ' + o.maxW + ' cm.');
      if (o.richtung === 'laengs' && o.maxL && o.w > o.maxL) f.push('Durchmesser höchstens ' + o.maxL + ' cm entlang der Rolle.');
      return f;
    }
    if (eingabe(o.form) !== 'seiten') {
      var wort = MASSWORT[eingabe(o.form)];
      var g = masseGrenzen(o.form, o);
      if (o.w < g.min) f.push(wort + ' mindestens ' + g.min + ' cm.');
      if (g.max && o.w > g.max) f.push(wort + ' höchstens ' + g.max + ' cm.');
      if (!f.length && o.maxKg > 0 && gewichtKg(o.form, o.w, o.l, o.kgProQm) > o.maxKg + EPS) f.push(gewichtMeldung(o));
      return f;
    }
    if (!(o.l > 0)) return ['Bitte die Länge eingeben.'];
    var kurz = Math.min(o.w, o.l);
    var lang = Math.max(o.w, o.l);
    if (o.w < minW) f.push('Breite mindestens ' + minW + ' cm.');
    if (o.l < minL) f.push('Länge mindestens ' + minL + ' cm.');
    if (o.richtung === 'laengs') {
      if (o.maxW && o.w > o.maxW) f.push('Breite höchstens ' + o.maxW + ' cm quer zur Rolle.');
      if (o.maxL && o.l > o.maxL) f.push('Länge höchstens ' + o.maxL + ' cm entlang der Rolle.');
      var tausch = tauschHinweis(o.w, o.l, minW, o.maxW, minL, o.maxL);
      if (tausch) f.push(tausch);
    } else if (o.maxW && kurz > o.maxW) {
      f.push('Eine Seite darf höchstens ' + o.maxW + ' cm messen.');
    } else if (o.maxL && lang > o.maxL) {
      f.push('Die längere Seite darf höchstens ' + o.maxL + ' cm messen.');
    }
    var kg = gewichtKg(o.form, o.w, o.l, o.kgProQm);
    if (!f.length && o.maxKg > 0 && kg > o.maxKg + EPS) {
      f.push(gewichtMeldung(o));
    }
    return f;
  }

  // Versandgewicht nach der abgerechneten Flaeche (Lieferantenangabe kg/m2).
  // Ohne kg/m2 gibt es keine Gewichtsgrenze (0).
  function gewichtKg(form, wCm, lCm, kgProQm) {
    if (!(kgProQm > 0)) return 0;
    return abrechnungsflaecheM2(form, wCm, lCm) * kgProQm;
  }

  // Kante in 0,01-lfm-Einheiten. Shopify rechnet ganze Mengen mal
  // Variantenpreis; mit dem Preis je 0,01 lfm geht jede Kantenlaenge
  // zentimetergenau auf - 12,10 m sind 1210 Einheiten, nichts wird
  // aufgerundet (Entscheidung des Inhabers 2026-09-13).
  function kanteEinheiten(kanteM) {
    return kanteM > 0 ? Math.round(kanteM * 100) : 0;
  }

  // Wird die Kante als eigene Kettelservice-Zeile berechnet? Nur bei Ketteln und
  // nur, wenn der m2-Preis die Kettelung nicht schon enthaelt
  // (Produkt-Metafeld service.kante_inklusive = true).
  function kettelSeparat(art, kanteInklusive) {
    return art === 'ketteln' && kanteInklusive !== true;
  }

  // Menge in 0,01-m2-Einheiten inklusive Mindestpreis (alles in Cent).
  function mengeMitMindestpreis(areaM2, preisJeEinheitCent, mindestCent) {
    var menge = mengeHundertstelM2(areaM2);
    if (mindestCent > 0 && preisJeEinheitCent > 0 && menge * preisJeEinheitCent < mindestCent) {
      menge = Math.ceil(mindestCent / preisJeEinheitCent - EPS);
    }
    return menge;
  }

  /*
    Formzuschlag je Produkt (Metafeld service.formzuschlag, Typ json):
      {"rund_oval": Z, "sonder": Z, "anfrage": Z}
      Z = {"fest_cent": n} | {"prozent": n} | {"je_lfm_cent": n}, n ganze Zahl >= 0
    Rechteck hat nie einen Zuschlag. Fehlt das Metafeld oder die Gruppe, gibt es
    keinen (bisheriges Verhalten). Ein vorhandener, aber ungueltiger Eintrag
    (unbekannte Gruppe oder Art, negativ, keine ganze Zahl) sperrt die Form -
    nie kostenlos (fail closed). "anfrage" wird nur gespeichert, nie berechnet.
  */
  var ZUSCHLAG_GRUPPE = {
    rund: 'rund_oval', oval: 'rund_oval',
    'oval-gerade': 'sonder', halbrund: 'sonder', viertelkreis: 'sonder', 'abgerundete-ecken': 'sonder',
    dreieck: 'sonder', sechseck: 'sonder', achteck: 'sonder',
    organisch: 'anfrage', schablone: 'anfrage', skizze: 'anfrage'
  };
  var ZUSCHLAG_GRUPPEN = ['rund_oval', 'sonder', 'anfrage'];
  var ZUSCHLAG_ARTEN = ['fest_cent', 'prozent', 'je_lfm_cent'];

  function zuschlagGruppe(form) {
    return Object.prototype.hasOwnProperty.call(ZUSCHLAG_GRUPPE, form) ? ZUSCHLAG_GRUPPE[form] : null;
  }

  // Ein Eintrag Z -> { art, wert } oder null (ungueltig).
  function zuschlagEintrag(z) {
    if (!z || typeof z !== 'object' || Array.isArray(z)) return null;
    var keys = Object.keys(z);
    if (keys.length !== 1 || ZUSCHLAG_ARTEN.indexOf(keys[0]) < 0) return null;
    var n = z[keys[0]];
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return null;
    return { art: keys[0], wert: n };
  }

  // roh: Metafeldwert (Objekt oder JSON-Text). Ergebnis { ok: true, regel: null |
  // { art, wert } } oder { ok: false } (Form nicht kaufbar).
  function zuschlagRegel(roh, form) {
    var gruppe = zuschlagGruppe(form);
    if (!gruppe) return { ok: true, regel: null };
    if (roh == null || roh === '') return { ok: true, regel: null };
    var obj = roh;
    if (typeof roh === 'string') {
      try { obj = JSON.parse(roh); } catch (e) { return { ok: false }; }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false };
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) {
      if (ZUSCHLAG_GRUPPEN.indexOf(keys[i]) < 0) return { ok: false };
    }
    if (!Object.prototype.hasOwnProperty.call(obj, gruppe)) return { ok: true, regel: null };
    var eintrag = zuschlagEintrag(obj[gruppe]);
    if (!eintrag) return { ok: false };
    return { ok: true, regel: gruppe === 'anfrage' ? null : eintrag };
  }

  // Darf die Form mit dieser Regel in den Warenkorb? Nein bei ungueltiger
  // Regel und bei einem Zuschlag ueber 0 ohne kaufbares Serviceprodukt.
  function zuschlagKaufbar(roh, form, produktOk) {
    var r = zuschlagRegel(roh, form);
    if (!r.ok) return false;
    return !(r.regel && r.regel.wert > 0 && !produktOk);
  }

  // Kaufmaennisch auf ganze Cent: zaehler / 100, ,5 rundet auf (zaehler >= 0).
  function hundertstelRunden(zaehler) {
    return Math.floor((zaehler + 50) / 100);
  }

  // regel: { art, wert }; o: { basisCent (Material + Kettelung nach Mindestpreis),
  // kanteEinheiten (abgerechnete Kante in 0,01 lfm) }
  function zuschlagCent(regel, o) {
    if (!regel) return 0;
    if (regel.art === 'fest_cent') return regel.wert;
    if (regel.art === 'prozent') return hundertstelRunden(Math.max(0, o.basisCent || 0) * regel.wert);
    if (regel.art === 'je_lfm_cent') return hundertstelRunden(Math.max(0, o.kanteEinheiten || 0) * regel.wert);
    return 0;
  }

  // Endpreis eines Teppichs nach Mass in Cent mit allen Teilen - dieselbe
  // Rechnung wie der Konfigurator: Flaeche in 0,01 m2 mal Variantenpreis,
  // Kettelung (nur wenn separat) je 0,01 lfm, Mindestpreis fuer den Auftrag
  // (die Kante zaehlt mit, nur der Rest hebt die Materialmenge an),
  // Pauschale je Teppich, Formzuschlag obendrauf (nicht im Mindestpreis, aus
  // dem berechneten Variantenpreis - wie die Bestellpruefung, Review PR 2419).
  // o: { form, w, l, radius, preisCent, mindestCent, kettelCent, pauschaleCent,
  //      formzuschlag }
  function rechnung(o) {
    var flaeche = abrechnungsflaecheM2(o.form, o.w, o.l);
    var einheitenKante = kanteEinheiten(umfangM(o.form, o.w, o.l, o.radius));
    var kanteCent = o.kettelCent > 0 ? einheitenKante * o.kettelCent : 0;
    var mindestRest = Math.max(0, (o.mindestCent || 0) - kanteCent);
    var menge = mengeMitMindestpreis(flaeche, o.preisCent, mindestRest);
    var regel = zuschlagRegel(o.formzuschlag, o.form);
    var materialCent = menge * o.preisCent;
    var pauschaleCent = o.pauschaleCent || 0;
    var zuschlag = 0;
    if (regel.ok && regel.regel) {
      zuschlag = zuschlagCent(regel.regel, { basisCent: materialCent + kanteCent, kanteEinheiten: einheitenKante });
    }
    return {
      gesperrt: !regel.ok,
      menge: menge,
      materialCent: materialCent,
      kanteEinheiten: einheitenKante,
      kettelCent: kanteCent,
      pauschaleCent: pauschaleCent,
      zuschlagCent: zuschlag,
      summeCent: materialCent + kanteCent + pauschaleCent + zuschlag
    };
  }

  // Abzug einer zentral gesteuerten Aktion in Cent - so, wie Shopify den
  // automatischen Rabatt im Warenkorb rechnet: je Einheit der Zeile auf den Cent
  // abgerundet (0,88 EUR x 19,1 % = 16,8 -> 16 Cent je 0,01 m2). Die Menge ist die
  // der Rechnung zum vollen Preis (Mindestpreis schon enthalten). Servicezeilen
  // (Kettelservice je 0,01 lfm, Pauschale je Teppich) nur, wenn der Rabatt sie
  // trifft; der Formzuschlag (1 Cent je Einheit) bekommt nie einen Abzug.
  // o: { menge, preisCent, kanteEinheiten, kettelCent, pauschaleCent, promille, service }
  function aktionAbzugCent(o) {
    var p = Number(o && o.promille) || 0;
    if (!(p > 0) || p >= 1000) return 0;
    function je(cent) { return Math.floor(((Number(cent) || 0) * p) / 1000 + 1e-9); }
    var abzug = (Number(o.menge) || 0) * je(o.preisCent);
    if (o.service === true) {
      abzug += (Number(o.kanteEinheiten) || 0) * je(o.kettelCent) + je(o.pauschaleCent);
    }
    return abzug;
  }

  // Nur der Endpreis; null, wenn die Form wegen ungueltiger Zuschlagsregel
  // nicht kaufbar ist.
  function summeCent(o) {
    var r = rechnung(o);
    return r.gesperrt ? null : r.summeCent;
  }

  // Gemeinsamer Rollenbestand (Sonderposten mit begrenzter Rolle): wie viel
  // laufende Rolle der Zuschnitt verbraucht, und welche Variante des
  // versteckten Bundles "Zuschnitt von der Rolle" diesen Verbrauch im Checkout
  // vom Bestand der Rollenware abbucht. Gleiche Regel wie
  // operations/lib/rollenverbrauch.mjs: passt die laengere Seite quer in die
  // Rolle, wird nur die kuerzere abgeschnitten (2 x 3 m aus 4 m: 2 m),
  // sonst die laengere. Jede Form nach dem umschliessenden Rechteck.
  // varianten: [{ id, cm, available }] - genommen wird die kleinste Variante,
  // die den Verbrauch deckt (Bundle-Raster 25 cm = 1 m2 bei 4 m Breite).
  // Ergebnis null = Mass passt nicht auf die Rolle.
  function rollenZuschnitt(form, wCm, lCm, rollenbreiteCm, varianten, richtung) {
    var box = boxCm(form, Number(wCm), Number(lCm));
    var w = box.b;
    var l = box.l;
    var rb = Number(rollenbreiteCm);
    if (!(w > 0) || !(l > 0) || !(rb > 0)) return null;
    if (richtung && richtung !== 'laengs') return null;
    var kurz = Math.min(w, l);
    var lang = Math.max(w, l);
    if (richtung === 'laengs' ? w > rb + EPS : kurz > rb + EPS) return null;
    var verbrauch = richtung === 'laengs' ? l : (lang <= rb + EPS ? kurz : lang);
    var passend = null;
    (varianten || []).forEach(function (v) {
      var cm = v ? Number(v.cm) : 0;
      if (!(cm > 0) || cm + EPS < verbrauch) return;
      if (!passend || cm < Number(passend.cm)) passend = v;
    });
    return {
      verbrauchCm: verbrauch,
      variante: passend,
      ausreichend: !!(passend && passend.available === true)
    };
  }

  root.TPMass = {
    summeCent: summeCent,
    rechnung: rechnung,
    aktionAbzugCent: aktionAbzugCent,
    zuschlagGruppe: zuschlagGruppe,
    zuschlagRegel: zuschlagRegel,
    zuschlagKaufbar: zuschlagKaufbar,
    zuschlagCent: zuschlagCent,
    rollenZuschnitt: rollenZuschnitt,
    eingabe: eingabe,
    boxCm: boxCm,
    masseGrenzen: masseGrenzen,
    flaecheM2: flaecheM2,
    abrechnungsflaecheM2: abrechnungsflaecheM2,
    echteFlaecheM2: echteFlaecheM2,
    umfangM: umfangM,
    kanteEinheiten: kanteEinheiten,
    kettelSeparat: kettelSeparat,
    mengeVolleM2: mengeVolleM2,
    mengeHundertstelM2: mengeHundertstelM2,
    raummassPreis: raummassPreis,
    maxBreiteCm: maxBreiteCm,
    rolleFuer: rolleFuer,
    rollenAnzahl: rollenAnzahl,
    pruefeMasse: pruefeMasse,
    gewichtKg: gewichtKg,
    mengeMitMindestpreis: mengeMitMindestpreis
  };
})(typeof window !== 'undefined' ? window : globalThis);
