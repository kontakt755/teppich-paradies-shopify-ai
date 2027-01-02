/*
  Raummass-Helfer auf der Produktseite (2026-10-02).

  Zwei kleine Helfer, die vor die bestehenden, getesteten Rechner gesetzt
  werden und nur deren Eingabefelder befuellen - sie rechnen keine Preise
  und legen nichts in den Warenkorb:

  - Rollenware (snippets/tp-raummass-rolle.liquid, im Block
    tp-rollware-rechner): Raumbreite und Raumlaenge eingeben, der Helfer
    schlaegt ein Bestellmass mit Zugabe vor (empfohlen) und eines
    zentimetergenau ohne Zugabe. "Uebernehmen" setzt Art, Rollenbreite bzw.
    Raumbreite und Laenge im Rechner.
  - Paketware (snippets/tp-raummass-paket.liquid, im Block paket-auswahl):
    mehrere Raeume (oder Teilflaechen) als Breite x Laenge, Summe in m²,
    "Uebernehmen" schreibt die Summe in das Flaechenfeld.

  Regeln:
  - Zugabe 10 cm je gemessener Seite - die untere Grenze der Spanne aus
    content/ratgeber/teppichboden/teppichboden-richtig-ausmessen.html. Bei
    Meterware kommt die Breite von der Rolle, die Zugabe gilt dort nur der
    Laenge.
  - Meterware: jede Rolle, jede der zwei Ausrichtungen; quer muss in die
    Rolle passen.
  - Empfohlen wird das guenstigste Stueck mit Zugabe, ueber die echten
    Variantenpreise der gewaehlten Farbe (Preisabfrage root.tpRwcPreis im
    Rollenware-Rechner, gleiche Abrechnung wie die Preisbox). Raummass lohnt
    sich nur, wenn (Breite + Zugabe) x Raummass-Preis unter Rollenbreite x
    Meterware-Preis liegt - bei schmalen Raeumen, nicht bei breiten.
  - Raummass: nur wenn die Farbe es anbietet; quer <= maxRaum (groesste Rolle
    minus Zuschnitt-Zugabe, kommt aus TPRollwareArt). Quer ist die kuerzere
    Seite, die noch passt.
  - Passt nichts in eine Bahn: keine Uebernahme, Hinweis auf Naht/Beratung.

  Reine Funktionen oben (Tests: qa/tests/raummass.test.mjs), DOM unten.
*/
(function (root) {
  'use strict';

  var ZUGABE_CM = 10;
  var MIN_CM = 50;
  var MAX_CM = 5000;

  // Finder-Uebergabe ist immer ein vollstaendiges Paar ganzer Zentimeter.
  // Keine Einheit erraten und unvollstaendige/doppelte Werte nicht nutzen.
  function finderRaum(suche) {
    var p = new URLSearchParams(suche);
    var werte = ['tp_raum_b', 'tp_raum_l'].map(function (name) {
      var alle = p.getAll(name);
      if (alle.length !== 1 || !/^\d+$/.test(alle[0])) return 0;
      var cm = Number(alle[0]);
      return Number.isInteger(cm) && cm >= MIN_CM && cm <= MAX_CM ? cm : 0;
    });
    return werte[0] && werte[1] ? { breite: werte[0], laenge: werte[1] } : null;
  }

  // "350", "350 cm", "3,5 m", "3.5m" -> cm (ganze Zahl). Dieselbe Regel wie
  // im Laengenfeld des Rechners (ART.parseMass): ohne Einheit sind es immer
  // Zentimeter, Meter nur mit "m". Keine Heuristik "kleine Zahl = Meter"
  // mehr (#3014): sie widersprach der Beschriftung "cm" und las 20 als
  // 20 m, 30 aber als Fehler. ohneEinheit: fuer den Hinweis "meinten Sie m?".
  function leseCm(text) {
    var s = String(text == null ? '' : text).trim().toLowerCase().replace(/\s+/g, '');
    if (s === '') return { cm: 0, leer: true };
    var m = s.match(/^(\d+(?:[.,]\d+)?)(cm|m)?$/);
    if (!m) return { cm: 0, fehler: true };
    var n = parseFloat(m[1].replace(',', '.'));
    var cm = Math.round(m[2] === 'm' ? n * 100 : n);
    if (cm < MIN_CM || cm > MAX_CM) return { cm: cm, fehler: true, bereich: true, ohneEinheit: !m[2] };
    return { cm: cm };
  }

  // Fehlertext der Raumhilfe. Steht eine kleine Zahl ohne Einheit im Feld
  // ("3,5"), nennt die Meldung genau die Eingabe, die als Meter gilt.
  function fehlerText(texte) {
    var basis = 'Bitte Maße zwischen ' + MIN_CM + ' und ' + MAX_CM + ' cm eingeben, zum Beispiel 350.';
    for (var i = 0; i < (texte || []).length; i++) {
      var roh = String(texte[i] == null ? '' : texte[i]).trim();
      var r = leseCm(roh);
      if (r.fehler && r.bereich && r.ohneEinheit && r.cm > 0 && r.cm < MIN_CM) {
        return basis + ' Für Meter bitte „' + roh + ' m“ schreiben.';
      }
    }
    return basis;
  }

  // Dieselbe Eingabe als Meter gelesen, in cm ("3,5" -> 350), fuer den antippbaren
  // Vorschlag: Die Zifferntastatur am Handy kennt kein "m" (#3692). 0 = keiner.
  // Nur mit Komma/Punkt oder unter 10: "45" sind kaum 45 m.
  function meterVorschlag(text) {
    var r = leseCm(text);
    if (!r.bereich || !r.ohneEinheit || r.cm >= MIN_CM) return 0;
    if (!/[.,]/.test(text) && r.cm >= 10) return 0;
    var alsMeter = leseCm(text + 'm');
    return alsMeter.fehler ? 0 : alsMeter.cm;
  }

  function m2(breiteCm, laengeCm) {
    return Math.round(breiteCm * laengeCm / 100) / 100;
  }

  // Laengengrenzen des Rechners (data-min-/data-max-laenge-cm): kuerzer wird
  // auf die Mindestlaenge angehoben, laenger gibt es nicht (0). Ohne Grenzen
  // bleibt die Laenge, wie sie ist.
  function inGrenzen(laenge, grenzen) {
    var g = grenzen || {};
    var cm = Math.max(laenge, g.min > 0 ? g.min : 0);
    return g.max > 0 && cm > g.max ? 0 : cm;
  }

  // Raumlaenge plus Zugabe. Passt der Raum, nur die Zugabe nicht mehr ganz,
  // wird sie auf die verfuegbare Laenge gekuerzt statt das Stueck zu streichen.
  function mitZugabe(raum, z, grenzen) {
    var max = grenzen && grenzen.max > 0 ? grenzen.max : 0;
    return max && raum <= max ? Math.min(raum + z, max) : raum + z;
  }

  // Alle Meterware-Stuecke fuer Raum b x l: jede Rolle, beide Ausrichtungen,
  // quer muss in die Rolle passen. Zugabe z nur auf die Laenge - die Breite
  // kommt von der Rolle.
  function meterKandidaten(b, l, rollen, z, grenzen) {
    var out = [];
    (rollen || []).forEach(function (rolle) {
      [[b, l, false], [l, b, true]].forEach(function (o) {
        if (o[0] > rolle) return;
        var roh = mitZugabe(o[1], z, grenzen);
        var laenge = inGrenzen(roh, grenzen);
        if (!laenge) return;
        var k = { art: 'meter', breite: rolle, laenge: laenge, gedreht: o[2], m2: m2(rolle, laenge),
          // Reserve quer: Rollenbreite minus Raumseite. Die Zugabe z steckt nur
          // in der Laenge; quer bleibt, was die Rolle uebrig laesst (0 bei
          // 400er Raum aus 400er Rolle).
          reserveQuer: rolle - o[0] };
        // roh: Laenge vor dem Anheben, fuer die Aufteilung auf schmale Rollen.
        if (laenge > roh) { k.angehoben = true; k.roh = roh; }
        if (roh < o[1] + z) k.gekuerzt = true;
        out.push(k);
      });
    });
    return out;
  }

  // Raummass b x l, Zugabe z auf beide Seiten. Kuerzere Seite quer, wenn sie
  // passt, sonst die laengere. Die Flaeche ist in beiden Lagen gleich.
  // nurGedreht: true/false erzwingt die Lage (Musterrichtung), sonst frei.
  function raummass(b, l, maxRaum, z, nurGedreht, grenzen) {
    if (!(maxRaum > 0)) return null;
    var kurz = Math.min(b, l);
    var lang = Math.max(b, l);
    var opts = typeof nurGedreht === 'boolean'
      ? [nurGedreht ? [l, b] : [b, l]]
      : [[kurz, lang], [lang, kurz]];
    for (var i = 0; i < opts.length; i++) {
      var quer = opts[i][0] + z;
      if (quer <= maxRaum) {
        var roh = mitZugabe(opts[i][1], z, grenzen);
        var laenge = inGrenzen(roh, grenzen);
        if (!laenge) continue;
        var k = { art: 'raum', breite: quer, laenge: laenge, gedreht: opts[i][0] !== b, m2: m2(quer, laenge) };
        if (laenge > roh) k.angehoben = true;
        if (roh < opts[i][1] + z) k.gekuerzt = true;
        return k;
      }
    }
    return null;
  }

  // Kosten je Stueck: mit Preisabfrage der echte Betrag (0 = gibt es nicht),
  // ohne die Flaeche als Ersatz. Guenstigstes zuerst; bei Gleichstand
  // Meterware (kein Nachschnitt), dann die kleinere Flaeche.
  function bewerte(liste, preis) {
    return liste.filter(Boolean).map(function (k) {
      k.preis = typeof preis === 'function' ? preis(k.art, k.breite, k.laenge) : 0;
      k._kosten = typeof preis === 'function' ? k.preis : k.m2;
      return k;
    }).filter(function (k) { return k._kosten > 0; }).sort(function (x, y) {
      if (Math.abs(x._kosten - y._kosten) > 0.005) return x._kosten - y._kosten;
      if (x.art !== y.art) return x.art === 'meter' ? -1 : 1;
      return x.m2 - y.m2;
    });
  }

  // Raummass lohnt nur, wenn es spuerbar schmaler ist als eine Rolle, die den
  // Raum ohnehin abdeckt. Gibt der Kunde (fast) die volle Rollenbreite an
  // (400 x 500 oder 395 x 500 bei 400er-Rolle), ist Raummass sinnlos und
  // faellt weg (Inhaber 2026-10-02). Toleranz: ZUGABE_CM.
  function raumSinnvoll(k, z, rollen) {
    if (!k || k.art !== 'raum') return true;
    var quer = k.breite - z;
    return !(rollen || []).some(function (r) { return r >= quer && r <= k.breite + ZUGABE_CM; });
  }
  function nurSinnvoll(liste, z, rollen) {
    return liste.filter(function (k) { return raumSinnvoll(k, z, rollen); });
  }

  // Dasselbe Meterware-Stueck aus schmaleren Rollen: n Bahnen nebeneinander,
  // ohne mehr Material als das eine Stueck. Bestellt wird die schmale Rolle
  // in n-facher Laenge. Leichter zu tragen, dafuer mit Naht.
  function teilung(k, b, l, rollen, preis, grenzen) {
    if (!k || k.art !== 'meter') return null;
    var quer = k.gedreht ? l : b;
    var schmal = (rollen || []).filter(function (w) { return w < k.breite; }).sort(function (x, y) { return y - x; });
    for (var i = 0; i < schmal.length; i++) {
      var w = schmal[i];
      var n = Math.ceil(quer / w);
      // Die Mindestlaenge gilt fuer die eine Bestellzeile, nicht je Bahn.
      var bahn = Math.ceil(inGrenzen(n * (k.roh || k.laenge), grenzen) / n);
      if (n >= 2 && n * w <= k.breite && bahn && inGrenzen(n * bahn, grenzen)) {
        var t = { art: 'meter', breite: w, laenge: n * bahn, bahnen: n, bahnLaenge: bahn,
          gedreht: k.gedreht, m2: m2(w, n * bahn), reserveQuer: n * w - quer };
        t.preis = typeof preis === 'function' ? preis('meter', t.breite, t.laenge) : 0;
        if (typeof preis === 'function' && !(t.preis > 0)) continue;
        return t;
      }
    }
    return null;
  }

  // Quer zu wenig Reserve (unter der Zugabe z): Wand und Naht lassen sich
  // nicht mehr anpassen (Bodenleger, Paket SHOP-FIX-G 2026-12-23). Der
  // Vorschlag bleibt, er wird nur ehrlich beschriftet.
  function knapp(k, z) {
    return !!(k && typeof k.reserveQuer === 'number' && k.reserveQuer < z);
  }

  // Guenstigstes Stueck mit voller Reserve quer, wenn die Empfehlung knapp
  // ist - meist die naechstbreitere Rolle oder gedreht. null, wenn es fuer
  // dieses Produkt keins gibt. liste: bewertete Kandidaten mit Zugabe.
  function mitReserve(empfohlen, liste, z) {
    if (!knapp(empfohlen, z)) return null;
    // Gekuerzte Stuecke haben laengs keine volle Zugabe: keine Reserve-Loesung.
    return (liste || []).filter(function (k) { return k !== empfohlen && !knapp(k, z) && !k.gekuerzt; })[0] || null;
  }

  // Raum breiter als jede Rolle: guenstigste Loesung aus 2 Stuecken
  // nebeneinander (Inhaber 2026-10-03). Breiten duerfen verschieden sein
  // (400 + 200), bei gleichem Preis gewinnen gleiche Breiten - verschiedene
  // Rollen koennen aus verschiedenen Chargen kommen (Farbabweichung).
  // nurGedreht: true/false erzwingt die Lage (Dielenrichtung), sonst beide.
  // -> { stuecke: [{breite, laenge}, ...], gedreht, gemischt, m2, preis }
  function zweiStuecke(b, l, rollen, z, preis, nurGedreht, grenzen) {
    var lagen = typeof nurGedreht === 'boolean' ? [nurGedreht] : [false, true];
    var best = null;
    var liste = (rollen || []).filter(function (w) { return w > 0; }).sort(function (x, y) { return y - x; });
    lagen.forEach(function (gedreht) {
      var quer = gedreht ? l : b;
      var bahn = (gedreht ? b : l) + z;
      for (var i = 0; i < liste.length; i++) {
        for (var j = i; j < liste.length; j++) {
          var w1 = liste[i], w2 = liste[j];
          if (w1 >= quer) continue;            // passt schon in ein Stueck
          if (w1 + w2 < quer) continue;
          // Gleiche Breiten werden als eine Laenge bestellt, verschiedene einzeln.
          var entlang = w1 === w2 ? Math.ceil(inGrenzen(2 * bahn, grenzen) / 2) : inGrenzen(bahn, grenzen);
          if (!entlang) continue;
          // Aufrunden auf ganze cm je Stueck darf die Obergrenze nicht reissen.
          if (w1 === w2 && !inGrenzen(2 * entlang, grenzen)) continue;
          var p1 = typeof preis === 'function' ? preis('meter', w1, entlang) : m2(w1, entlang);
          var p2 = typeof preis === 'function' ? preis('meter', w2, entlang) : m2(w2, entlang);
          if (!(p1 > 0) || !(p2 > 0)) continue;
          var k = {
            stuecke: [{ art: 'meter', breite: w1, laenge: entlang }, { art: 'meter', breite: w2, laenge: entlang }],
            gedreht: gedreht, gemischt: w1 !== w2, m2: m2(w1 + w2, entlang),
            // Reserve quer fuer beide Waende und den Nahtschnitt (0 bei 400 + 200
            // fuer 600 cm). Die Zugabe z steckt nur in der Laenge.
            reserveQuer: w1 + w2 - quer,
            preis: typeof preis === 'function' ? Math.round((p1 + p2) * 100) / 100 : 0,
            _k: p1 + p2
          };
          if (!best || k._k < best._k - 0.005 || (Math.abs(k._k - best._k) <= 0.005 && best.gemischt && !k.gemischt)) best = k;
        }
      }
    });
    if (best) {
      delete best._k;
      best.stuecke.forEach(function (st) { st.gedreht = best.gedreht; st.m2 = m2(st.breite, st.laenge); });
    }
    return best;
  }

  // Dielenrichtung, solange der Kunde nichts waehlt: entlang der laengeren
  // Raumseite - dann liegt die kuerzere quer und es reicht am ehesten ein Stueck.
  function autoRichtung(b, l) {
    return l >= b ? 'laenge' : 'breite';
  }

  function gleich(x, y) {
    return !!(x && y && x.art === y.art && x.breite === y.breite && x.laenge === y.laenge);
  }

  // Vorschlaege fuer die Rollenware-Seite (Inhaber 2026-10-02: nicht pauschal
  // Raummass, sondern den Weg, der fuer diesen Raum guenstiger ist).
  // eingabe: { breite, laenge, rollen: [400, 500], raum: bool, maxRaum,
  //            preis: function (art, breiteCm, laengeCm) -> EUR }
  // -> { empfohlen, alternative, genau, naht, raumM2 }
  //   empfohlen   - guenstigstes Stueck mit Zugabe (Meterware oder Raummass)
  //   alternative - guenstigstes Stueck der jeweils anderen Art, mit Zugabe
  //   genau       - zentimetergenau ohne Zugabe (Raummass, sonst Meterware
  //                 mit exakter Laenge), nur wenn es sich von beiden unterscheidet
  //
  // Mit eingabe.richtung ('laenge' | 'breite', Dielenoptik) wird nicht
  // gedreht: das Muster laeuft entlang der Rollenlaenge, also muss die
  // geschnittene Laenge in der gewuenschten Raumrichtung liegen. Dann gilt
  // die guenstigste Rolle in dieser Richtung; die guenstigste Loesung in der
  // anderen Richtung kommt als andereRichtung mit (ohne alternative).
  function rolleVorschlag(eingabe) {
    var b = eingabe.breite;
    var l = eingabe.laenge;
    var rollen = (eingabe.rollen || []).filter(function (w) { return w > 0; }).sort(function (a, c) { return a - c; });
    var z = typeof eingabe.zugabe === 'number' ? eingabe.zugabe : ZUGABE_CM;
    var preis = eingabe.preis;
    var gr = { min: eingabe.minLaenge, max: eingabe.maxLaenge };
    if (eingabe.richtung === 'laenge' || eingabe.richtung === 'breite') {
      return mitRichtung(b, l, rollen, z, preis, eingabe);
    }

    var mit = bewerte(meterKandidaten(b, l, rollen, z, gr).concat(
      nurSinnvoll(eingabe.raum ? [raummass(b, l, eingabe.maxRaum, z, undefined, gr)] : [], z, rollen)), preis);
    var empfohlen = mit[0] || null;
    var alternative = empfohlen ? mit.filter(function (k) { return k.art !== empfohlen.art; })[0] || null : null;
    var reserve = mitReserve(empfohlen, mit, z);

    var ohne = bewerte(nurSinnvoll(eingabe.raum ? [raummass(b, l, eingabe.maxRaum, 0, undefined, gr)] : [], 0, rollen), preis)[0] ||
      bewerte(meterKandidaten(b, l, rollen, 0, gr), preis)[0] || null;
    // Auf die Mindestlaenge angehoben ist nicht "genau Ihre Masse".
    var genau = (!ohne || ohne.angehoben || gleich(ohne, empfohlen) || gleich(ohne, alternative)) ? null : ohne;

    [empfohlen, alternative, genau, reserve].forEach(function (k) { if (k) delete k._kosten; });
    return {
      empfohlen: empfohlen,
      alternative: alternative,
      genau: genau,
      mitReserve: reserve,
      teilung: teilung(empfohlen, b, l, rollen, preis, gr),
      zwei: (!empfohlen && !ohne) ? zweiStuecke(b, l, rollen, z, preis, undefined, gr) : null,
      naht: !empfohlen && !ohne,
      raumM2: m2(b, l)
    };
  }

  function inRichtung(b, l, rollen, z, preis, eingabe, gedreht) {
    var gr = { min: eingabe.minLaenge, max: eingabe.maxLaenge };
    var meter = meterKandidaten(b, l, rollen, z, gr).filter(function (k) { return k.gedreht === gedreht; });
    var raum = nurSinnvoll(eingabe.raum ? [raummass(b, l, eingabe.maxRaum, z, gedreht, gr)] : [], z, rollen);
    return bewerte(meter.concat(raum), preis);
  }

  function mitRichtung(b, l, rollen, z, preis, eingabe) {
    var gedreht = eingabe.richtung === 'breite';
    var gr = { min: eingabe.minLaenge, max: eingabe.maxLaenge };
    var hier = inRichtung(b, l, rollen, z, preis, eingabe, gedreht);
    var dort = inRichtung(b, l, rollen, z, preis, eingabe, !gedreht);
    var empfohlen = hier[0] || null;
    var ohne = inRichtung(b, l, rollen, 0, preis, eingabe, gedreht)[0] || null;
    var genau = (!ohne || ohne.angehoben || gleich(ohne, empfohlen)) ? null : ohne;
    var andere = dort[0] || null;
    var reserve = mitReserve(empfohlen, hier, z);
    [empfohlen, genau, andere, reserve].forEach(function (k) { if (k) delete k._kosten; });
    return {
      empfohlen: empfohlen,
      alternative: null,
      genau: genau,
      mitReserve: reserve,
      andereRichtung: andere,
      teilung: teilung(empfohlen || andere, b, l, rollen, preis, gr),
      zwei: empfohlen ? null : zweiStuecke(b, l, rollen, z, preis, gedreht, gr),
      richtung: eingabe.richtung,
      naht: !empfohlen,
      raumM2: m2(b, l)
    };
  }

  // Raumliste -> Summe m², auf 0,01 aufgerundet: kaufmaennisch gerundet
  // fehlte am Rand ein Gebinde (1,67 x 5,99 m = 10,0033 m² bei 10 m² je
  // Gebinde, Issue 3571). summe ist eine ganze Zahl cm², die Teilung braucht
  // deshalb keine Toleranz. Leere Zeilen zaehlen nicht, eine fehlerhafte
  // Zeile macht die Summe ungueltig.
  function summeRaeume(zeilen) {
    var summe = 0;
    var gueltig = 0;
    var fehler = false;
    (zeilen || []).forEach(function (z) {
      var b = leseCm(z.breite);
      var l = leseCm(z.laenge);
      if (b.leer && l.leer) return;
      if (b.fehler || l.fehler || b.leer || l.leer) { fehler = true; return; }
      summe += b.cm * l.cm;
      gueltig++;
    });
    return { m2: Math.ceil(summe / 100) / 100, raeume: gueltig, fehler: fehler };
  }

  // Nummern der Zeilen (1, 2, ...), in denen weder Breite noch Laenge steht.
  // summeRaeume ueberspringt sie still - der Helfer sagt es dem Kunden
  // (Shop-Analyse 13.10.: "Raum 2" blieb leer, Uebernehmen war trotzdem aktiv).
  function leereRaeume(zeilen) {
    var out = [];
    (zeilen || []).forEach(function (z, i) {
      if (leseCm(z.breite).leer && leseCm(z.laenge).leer) out.push(i + 1);
    });
    return out;
  }

  function fmtZahl(n, stellen) {
    return Number(n).toLocaleString('de-DE', { minimumFractionDigits: stellen, maximumFractionDigits: stellen });
  }

  // "22,4" / "23" - ohne angehaengte Nullen, hoechstens 2 Stellen.
  function fmtKurz(n) {
    return Number(n).toLocaleString('de-DE', { maximumFractionDigits: 2 });
  }

  // Flaechenzeile eines Vorschlags (Shop-Analyse 13.10.): weicht die
  // berechnete Menge (volle m²) vom Zuschnitt ab, stehen beide da - sonst
  // passt "22,40 m² · 1.285,70 €" nicht zum m²-Preis.
  // berechnet: Zahl (ein Stueck) oder Liste (Stuecke, jedes einzeln gerundet).
  function flaecheText(zuschnittM2, berechnet) {
    var liste = Array.isArray(berechnet) ? berechnet : [berechnet];
    var summe = Math.round(liste.reduce(function (a, c) { return a + (c > 0 ? c : 0); }, 0) * 100) / 100;
    if (!(summe > 0) || liste.some(function (c) { return !(c > 0); }) || Math.abs(summe - zuschnittM2) < 0.005) {
      return fmtZahl(zuschnittM2, 2) + ' m²';
    }
    return fmtKurz(zuschnittM2) + ' m² Zuschnitt · berechnet ' + fmtKurz(summe) + ' m²';
  }

  // Erklaerung zu mehreren einzeln gerundeten Stuecken: "14 + 10 = 24 m²".
  function stueckeRundungText(berechnet) {
    if (!Array.isArray(berechnet) || berechnet.length < 2 || berechnet.some(function (c) { return !(c > 0); })) return '';
    var summe = Math.round(berechnet.reduce(function (a, c) { return a + c; }, 0) * 100) / 100;
    return 'Jedes Stück wird einzeln auf volle m² aufgerundet: ' +
      berechnet.map(fmtKurz).join(' + ') + ' = ' + fmtKurz(summe) + ' m² berechnet.';
  }

  // Warnung fuer einen knappen Vorschlag (siehe knapp), sonst ''.
  // k: Stueck (reserveQuer, breite), Bahnen (bahnen) oder Zwei-Stuecke-
  // Loesung (stuecke). besser: Stueck mit Reserve (mitReserve) oder null.
  function reserveText(k, z, besser) {
    if (!knapp(k, z)) return '';
    var r = Math.max(0, k.reserveQuer);
    var mehrteilig = !!(k.stuecke || k.bahnen > 1);
    if (mehrteilig) {
      var summe = k.stuecke ? k.stuecke.reduce(function (a, st) { return a + st.breite; }, 0) : k.bahnen * k.breite;
      return 'Achtung: Zusammen sind die Stücke nur ' + summe + ' cm breit – ' +
        (r ? 'nur ' + r + ' cm Reserve' : 'keine Reserve') + ' für Wände und Nahtschnitt. ' +
        'Bitte lassen Sie sich beraten oder vereinbaren Sie ein Aufmaß.';
    }
    var t = 'Achtung: In der Breite ' + (r
      ? 'bleiben nur ' + r + ' cm Reserve (Rolle ' + k.breite + ' cm).'
      : 'bleibt keine Reserve – die Rolle (' + k.breite + ' cm) ist genau so breit wie Ihr Raum.') +
      ' Wände sind selten ganz gerade: bitte genau nachmessen oder beraten lassen.';
    // besser undefined: kein Zusatz (Nebenvorschlag), null: es gibt keins.
    if (besser === undefined) return t;
    if (!besser) return t + ' Breiter gibt es diesen Boden nicht aus einem Stück.';
    return t + ' Mit Reserve: ' + (besser.art === 'raum' ? 'Raummaß ' : 'Meterware ') +
      besser.breite + ' × ' + besser.laenge + ' cm' + (besser.art === 'meter' && besser.breite > k.breite ? ' von der breiteren Rolle' : '') +
      (besser.gedreht ? ', quer zum Raum verlegt' : '') + '.';
  }

  // Hinweis "Noch nicht uebernommen" (Text nach der Marke) oder '' = keiner.
  // cur: Bestellmass im Rechner {art, breite, laenge}; angebote: Vorschlaege
  // der Raumhilfe; gemerkt: beim Uebernehmen gemerkter Raum {b, l, stueck}
  // (data-raum-*), raum: aktuelle Eingabe {b, l} oder null (leer/fehlerhaft).
  // Der gemerkte Raum zaehlt nur, solange sein Stueck im Rechner steht -
  // dann rechnet die Leiste damit; weicht die Eingabe ab, muss das sichtbar
  // sein, auch wenn das Bestellmass gleich bleibt (Codex-Review #3489).
  function entwurfText(cur, angebote, gemerkt, raum) {
    if (!cur) return '';
    var liste = angebote || [];
    var passt = liste.some(function (v) { return v.art === cur.art && v.breite === cur.breite && v.laenge === cur.laenge; });
    if (liste.length && !passt) {
      return cur.breite > 0 && cur.laenge > 0
        ? 'Aktuelles Bestellmaß: ' + (cur.art === 'raum' ? 'Raummaß ' : 'Meterware ') + fmtZahl(cur.breite, 0) + ' × ' + fmtZahl(cur.laenge, 0) + ' cm'
        : 'Im Rechner ist noch kein Bestellmaß eingetragen.';
    }
    var g = gemerkt || {};
    var inGebrauch = g.b > 0 && g.l > 0 && g.stueck === cur.art + ':' + cur.breite + ':' + cur.laenge;
    if (inGebrauch && (!raum || raum.b !== g.b || raum.l !== g.l)) {
      return 'Ihr Bestellmaß gehört noch zum Raum ' + fmtZahl(g.b, 0) + ' × ' + fmtZahl(g.l, 0) + ' cm. Neue Raummaße gelten erst nach „Übernehmen“.';
    }
    return '';
  }

  root.TPRaummass = {
    entwurfText: entwurfText,
    ZUGABE_CM: ZUGABE_CM,
    knapp: knapp,
    reserveText: reserveText,
    leseCm: leseCm,
    fehlerText: fehlerText,
    meterVorschlag: meterVorschlag,
    finderRaum: finderRaum,
    rolleVorschlag: rolleVorschlag,
    autoRichtung: autoRichtung,
    zweiStuecke: zweiStuecke,
    summeRaeume: summeRaeume,
    leereRaeume: leereRaeume,
    flaecheText: flaecheText,
    stueckeRundungText: stueckeRundungText,
    fmtZahl: fmtZahl
  };
})(typeof window !== 'undefined' ? window : globalThis);

// DOM-Anbindung - nur im Browser.
if (typeof document !== 'undefined') (function () {
  'use strict';
  var RM = window.TPRaummass;

  function feuer(el, typ) {
    el.dispatchEvent(new Event(typ, { bubbles: true }));
  }

  // Nur die Raumhilfe vorbereiten. Die vorhandenen Uebernehmen-Knoepfe
  // bestimmen weiterhin Bestellmass/Flaeche; restaurierte Eingaben behalten.
  function finderVorfuellen(box, breite, laenge) {
    var raum = RM.finderRaum(window.location.search);
    if (!raum || breite.value.trim() || laenge.value.trim()) return false;
    breite.value = String(raum.breite);
    laenge.value = String(raum.laenge);
    box.open = true;
    var hinweis = box.querySelector('[data-rm-finder]');
    if (hinweis) hinweis.hidden = false;
    return true;
  }

  // Knopf "3,50 m × 4,50 m übernehmen": schreibt die Felder in cm um. Nur der Tipp des
  // Kunden rechnet um. Der Fokus bleibt im Feld, damit beim Tippen nichts verrutscht.
  function meterKnopf(knopf) {
    if (!knopf) return function () {};
    var offen = [];
    var stand = [];
    var frist;
    function zeigen(felder) {
      offen = felder;
      if (offen.length) {
        knopf.textContent = offen.map(function (f) { return RM.fmtZahl(RM.meterVorschlag(f.value) / 100, 2) + '\u00a0m'; }).join(' × ') + ' übernehmen';
      }
      knopf.hidden = !offen.length;
    }
    knopf.addEventListener('mousedown', function (e) { e.preventDefault(); });
    knopf.addEventListener('click', function () {
      var felder = offen;
      if (!felder.length) return;
      felder.forEach(function (f) { f.value = String(RM.meterVorschlag(f.value)); });
      var ziel = felder.indexOf(document.activeElement) === -1 ? felder[0] : document.activeElement;
      ziel.focus({ preventScroll: true });
      feuer(ziel, 'input');
    });
    return function (felder) {
      var alle = felder.filter(function (f) { return RM.meterVorschlag(f.value); });
      if (alle.length === stand.length && alle.every(function (f, i) { return f === stand[i].feld && f.value === stand[i].wert; })) return;
      stand = alle.map(function (f) { return { feld: f, wert: f.value }; });
      clearTimeout(frist);
      // "3" kann der Anfang von "350" sein: ohne Komma erst nach einer Tipppause.
      zeigen(alle.filter(function (f) { return /[.,]/.test(f.value); }));
      if (offen.length < alle.length) frist = setTimeout(function () { zeigen(alle); }, 700);
    };
  }

  // ---- Rollenware -------------------------------------------------------
  function initRolle(box) {
    if (box.getAttribute('data-tp-rm-init') === '1') return;
    if (box.hasAttribute('data-rm-nur-finder')) {
      if (!RM.finderRaum(window.location.search)) return;
      box.hidden = false;
    }
    var rechner = box.closest('.tp-kaufweg');
    if (!rechner) return;
    box.setAttribute('data-tp-rm-init', '1');

    var bIn = box.querySelector('[data-rm-breite]');
    var lIn = box.querySelector('[data-rm-laenge]');
    var aus = box.querySelector('[data-rm-ergebnis]');
    var fehler = box.querySelector('[data-rm-fehler]');
    var zeigeMeter = meterKnopf(box.querySelector('[data-rm-meter]'));
    // Dielenoptik (snippet setzt data-rm-muster): der Kunde waehlt die
    // Laufrichtung ueber zwei kleine Bilder. Bis dahin gilt RM.autoRichtung -
    // entlang der laengeren Seite, die kuerzere liegt quer, ein Stueck reicht.
    var muster = box.hasAttribute('data-rm-muster');
    var richtungWahl = null;
    function richtung(b, l) {
      if (!muster) return null;
      return richtungWahl || RM.autoRichtung(b, l);
    }
    function richtungVon(v) { return v.gedreht ? 'Raumbreite' : 'Raumlänge'; }

    // Raum von oben (Breite waagerecht, Laenge senkrecht), darueber die Bahn
    // mit Dielen in Laufrichtung; der Ueberstand ist aufgehellt.
    var skizzeNr = 0;
    var NS = 'http://www.w3.org/2000/svg';
    function el(parent, name, attrs, text) {
      var n = document.createElementNS(NS, name);
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      if (text) n.textContent = text;
      parent.appendChild(n);
      return n;
    }
    // kompakt: kleines Auswahlbild ohne Beschriftung.
    function skizze(b, l, v, kompakt) {
      skizzeNr++;
      // Bahnen/Stuecke nebeneinander: gleiche Breiten (bahnen) oder eine Liste
      // verschiedener Breiten (stuecke, Zwei-Stuecke-Loesung).
      var breiten = [];
      if (v.stuecke) v.stuecke.forEach(function (st) { breiten.push(st.breite); });
      else for (var bi = 0; bi < (v.bahnen || 1); bi++) breiten.push(v.breite);
      var n = breiten.length;
      var entlang = v.stuecke ? v.stuecke[0].laenge : (v.bahnLaenge || v.laenge);
      var quer = breiten.reduce(function (a, c) { return a + c; }, 0);
      var bh = v.gedreht ? entlang : quer;         // Bahn waagerecht
      var bv = v.gedreht ? quer : entlang;         // Bahn senkrecht
      var W = kompakt ? 140 : 300;
      var s = kompakt ? Math.min(124 / Math.max(b, bh), 124 / Math.max(l, bv))
        : Math.min(230 / Math.max(b, bh), 170 / Math.max(l, bv));
      var H = Math.round(Math.max(l, bv) * s + (kompakt ? 16 : 50));
      var cx = kompakt ? W / 2 : 40 + 115;
      var cy = (kompakt ? 8 : 22) + Math.max(l, bv) * s / 2;
      var rx = cx - b * s / 2, ry = cy - l * s / 2, rw = b * s, rh = l * s;
      var bx = cx - bh * s / 2, by = cy - bv * s / 2, bw = bh * s, bhh = bv * s;
      var svg = el(document.createDocumentFragment(), 'svg', { 'class': 'tp-rm__skizze', viewBox: '0 0 ' + W + ' ' + H, role: 'img',
        'aria-label': 'Skizze: Raum ' + b + ' × ' + l + ' cm, ' + (n > 1 ? n + ' Stücke ' + breiten.join(' + ') + ' × ' + entlang : 'Bahn ' + v.breite + ' × ' + entlang) + ' cm' });
      var clipId = 'tp-rm-clip-' + skizzeNr;
      var defs = el(svg, 'defs', {});
      el(el(defs, 'clipPath', { id: clipId }), 'rect', { x: bx, y: by, width: bw, height: bhh });
      el(svg, 'rect', { x: bx, y: by, width: bw, height: bhh, fill: 'rgba(29,107,71,.10)' });
      var g = el(svg, 'g', { 'clip-path': 'url(#' + clipId + ')', stroke: 'rgba(29,107,71,.45)', 'stroke-width': 1 });
      var pw = Math.max(4, 20 * s);           // Dielenbreite ~20 cm
      var pl = 150 * s;                        // Dielenlaenge ~150 cm
      var senkrecht = !v.gedreht;              // Muster entlang der Schnittlaenge
      var i, j, off;
      var fischgrat = rechner.getAttribute('data-muster') === 'fischgrat';
      if (fischgrat) {
        // Zickzack-Spalten (Breite 2 Dielen) entlang der Laufrichtung.
        var sp = 2 * pw;
        var pfad = '';
        if (senkrecht) {
          for (i = 0; bx + i * sp < bx + bw; i++) {
            var x0 = bx + i * sp;
            el(g, 'line', { x1: x0, y1: by, x2: x0, y2: by + bhh });
            for (j = by - pw; j < by + bhh + pw; j += pw) pfad += 'M' + x0 + ' ' + j + 'L' + (x0 + pw) + ' ' + (j + pw) + 'L' + (x0 + sp) + ' ' + j;
          }
        } else {
          for (i = 0; by + i * sp < by + bhh; i++) {
            var y0 = by + i * sp;
            el(g, 'line', { x1: bx, y1: y0, x2: bx + bw, y2: y0 });
            for (j = bx - pw; j < bx + bw + pw; j += pw) pfad += 'M' + j + ' ' + y0 + 'L' + (j + pw) + ' ' + (y0 + pw) + 'L' + j + ' ' + (y0 + sp);
          }
        }
        el(g, 'path', { d: pfad, fill: 'none' });
      } else if (senkrecht) {
        for (i = 0; bx + i * pw <= bx + bw; i++) {
          el(g, 'line', { x1: bx + i * pw, y1: by, x2: bx + i * pw, y2: by + bhh });
          off = (i % 3) * pl / 3;
          for (j = by - off; j < by + bhh; j += pl) el(g, 'line', { x1: bx + i * pw, y1: j, x2: bx + (i + 1) * pw, y2: j });
        }
      } else {
        for (i = 0; by + i * pw <= by + bhh; i++) {
          el(g, 'line', { x1: bx, y1: by + i * pw, x2: bx + bw, y2: by + i * pw });
          off = (i % 3) * pl / 3;
          for (j = bx - off; j < bx + bw; j += pl) el(g, 'line', { x1: j, y1: by + i * pw, x2: j, y2: by + (i + 1) * pw });
        }
      }
      // Ueberstand aufhellen: Bahn minus Raum.
      el(svg, 'path', { d: 'M' + bx + ' ' + by + 'h' + bw + 'v' + bhh + 'h' + (-bw) + 'z M' + rx + ' ' + ry + 'v' + rh + 'h' + rw + 'v' + (-rh) + 'z',
        'fill-rule': 'evenodd', style: 'fill: var(--color-background, #fff); fill-opacity: .6' });
      el(svg, 'rect', { x: bx, y: by, width: bw, height: bhh, fill: 'none', stroke: '#1d6b47', 'stroke-width': 1.5, 'stroke-dasharray': '5 3' });
      var naht = 0;
      for (i = 1; i < n; i++) {
        naht += breiten[i - 1] * s;
        if (v.gedreht) el(svg, 'line', { x1: bx, y1: by + naht, x2: bx + bw, y2: by + naht, stroke: '#1d6b47', 'stroke-width': 2.5 });
        else el(svg, 'line', { x1: bx + naht, y1: by, x2: bx + naht, y2: by + bhh, stroke: '#1d6b47', 'stroke-width': 2.5 });
      }
      el(svg, 'rect', { x: rx, y: ry, width: rw, height: rh, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 });
      var halo = 'paint-order: stroke; stroke: var(--color-background, #fff); stroke-width: 4px; stroke-linejoin: round';
      // Bei mehreren Bahnen sitzt die Mitte auf der Naht - dann mittig in Bahn 1.
      var tx = cx, ty = cy;
      if (n > 1) {
        if (v.gedreht) ty = by + breiten[0] * s / 2; else tx = bx + breiten[0] * s / 2;
      }
      if (kompakt) return svg;
      el(svg, 'text', { x: tx, y: ty + 4, 'font-size': 12, 'font-weight': 700, fill: '#1d6b47', 'text-anchor': 'middle', style: halo },
        (senkrecht ? '↕' : '↔') + ' Laufrichtung');
      el(svg, 'text', { x: rx + rw / 2, y: Math.min(ry, by) - 6, 'font-size': 11, fill: 'currentColor', 'text-anchor': 'middle' }, 'Raumbreite ' + b + ' cm');
      var lx = Math.min(rx, bx) - 8;
      el(svg, 'text', { x: lx, y: ry + rh / 2, 'font-size': 11, fill: 'currentColor', 'text-anchor': 'middle',
        transform: 'rotate(-90 ' + lx + ' ' + (ry + rh / 2) + ')' }, 'Raumlänge ' + l + ' cm');
      el(svg, 'text', { x: cx, y: H - 6, 'font-size': 11, fill: 'currentColor', 'text-anchor': 'middle' },
        n > 1 ? breiten.join(' + ') + ' × ' + entlang + ' cm · Naht grün'
          : 'gestrichelt: Bahn ' + v.breite + ' × ' + entlang + ' cm, Überstand hell');
      return svg;
    }

    function rollen() {
      var r = [];
      rechner.querySelectorAll('input[name^="tp-rwc-width-"]').forEach(function (i) {
        if (!i.disabled && !i.hidden) r.push(parseFloat(i.value));
      });
      return r.filter(function (w) { return w > 0; });
    }
    function raumMoeglich() {
      var karte = rechner.querySelector('[data-art-card-raum]');
      var radio = rechner.querySelector('input[name^="tp-rwc-art-"][value="raum"]');
      return !!(karte && !karte.hidden && radio && !radio.disabled);
    }
    function maxRaum(r) {
      var ART = window.TPRollwareArt;
      return ART ? ART.maxRaumBreite(r) : 0;
    }

    function uebernehmen(v, offenLassen) {
      if (muster) richtungWahl = v.gedreht ? 'breite' : 'laenge';
      // Raummass fuer den Leisten-Vorschlag im Rechner (Umfang des Raums,
      // nicht des Teppichstuecks). Vor den Events setzen.
      var rb = RM.leseCm(bIn.value), rl = RM.leseCm(lIn.value);
      // Mit dem Stueck: der Rechner nimmt den Raum nur, solange genau dieses
      // Stueck eingestellt ist (aendert der Kunde das Mass, rechnet er neu).
      if (rb.cm > 0 && rl.cm > 0 && !rb.fehler && !rl.fehler) {
        rechner.setAttribute('data-raum-b', String(rb.cm));
        rechner.setAttribute('data-raum-l', String(rl.cm));
        rechner.setAttribute('data-raum-stueck', v.art + ':' + v.breite + ':' + v.laenge);
      }
      // Bahnen: der Rechner schreibt daraus den Vermerk "Zuschnitt" in die
      // Warenkorbzeile. Vor den Events setzen, damit er es gleich sieht.
      if (v.bahnen || v.zuschnittText) {
        rechner.setAttribute('data-bahnen', String(v.bahnen || 1));
        rechner.setAttribute('data-bahn-laenge', String(v.bahnLaenge || v.laenge));
        rechner.setAttribute('data-bahn-breite', String(v.breite));
        if (v.zuschnittText) rechner.setAttribute('data-zuschnitt-text', v.zuschnittText);
        else rechner.removeAttribute('data-zuschnitt-text');
      } else {
        rechner.removeAttribute('data-bahnen');
        rechner.removeAttribute('data-bahn-laenge');
        rechner.removeAttribute('data-bahn-breite');
        rechner.removeAttribute('data-zuschnitt-text');
      }
      var art = rechner.querySelector('input[name^="tp-rwc-art-"][value="' + v.art + '"]');
      if (art && !art.disabled) { art.checked = true; feuer(art, 'change'); }
      if (v.art === 'meter') {
        var chip = rechner.querySelector('input[name^="tp-rwc-width-"][value="' + v.breite + '"]');
        if (chip && !chip.disabled) { chip.checked = true; feuer(chip, 'change'); }
      } else {
        var wb = rechner.querySelector('[data-wunsch-input]');
        if (wb) { wb.value = String(v.breite); feuer(wb, 'input'); }
      }
      var len = rechner.querySelector('[data-length-input]');
      if (len) { len.value = String(v.laenge); feuer(len, 'input'); }
      if (!offenLassen) box.removeAttribute('open');
      var ziel = rechner.querySelector('.tp-rwc-masse') || len;
      if (ziel && ziel.scrollIntoView) ziel.scrollIntoView({ block: 'center', behavior: (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth' });
      // Fokus auf das uebernommene Laengenfeld statt an den Seitenanfang.
      if (!offenLassen && len && !box.contains(len)) len.focus({ preventScroll: true });
    }

    function euro(n) { return RM.fmtZahl(n, 2) + ' €'; }

    // Berechnete m² eines Stuecks, gerundet wie die Preisbox (0 = unbekannt).
    function berechnet(breite, laenge, art) {
      return typeof rechner.tpRwcBerechnetM2 === 'function' ? rechner.tpRwcBerechnetM2(breite, laenge, art) : 0;
    }

    // Entwurf (Shop-Analyse 13.10.): Die Empfehlung ist erst nach
    // "Uebernehmen" das Bestellmass. Bis dahin steht ueber den Vorschlaegen,
    // was der Rechner gerade in den Warenkorb legen wuerde. Passt das
    // Rechner-Mass zu einem der Vorschlaege, verschwindet der Hinweis.
    var angebote = [];
    var entwurf = document.createElement('p');
    entwurf.className = 'tp-rm__entwurf';
    entwurf.setAttribute('role', 'status');
    entwurf.setAttribute('data-rm-entwurf', '');
    entwurf.hidden = true;
    function entwurfZeigen() {
      var cur = typeof rechner.tpRwcBestellmass === 'function' ? rechner.tpRwcBestellmass() : null;
      var rb = RM.leseCm(bIn.value), rl = RM.leseCm(lIn.value);
      var text = entwurf.parentNode ? RM.entwurfText(cur, angebote, {
        b: Number(rechner.getAttribute('data-raum-b')) || 0,
        l: Number(rechner.getAttribute('data-raum-l')) || 0,
        stueck: rechner.getAttribute('data-raum-stueck') || ''
      }, rb.cm > 0 && rl.cm > 0 && !rb.fehler && !rl.fehler ? { b: rb.cm, l: rl.cm } : null) : '';
      if (!text) { entwurf.hidden = true; return; }
      entwurf.textContent = '';
      var marke = document.createElement('strong');
      marke.textContent = 'Noch nicht übernommen.';
      entwurf.appendChild(marke);
      entwurf.appendChild(document.createTextNode(' ' + text));
      entwurf.hidden = false;
    }
    // Aenderungen im Rechner selbst (Laenge, Breite, Art) - nach dessen
    // eigenen Handlern lesen.
    ['input', 'change'].forEach(function (typ) {
      rechner.addEventListener(typ, function (e) {
        if (e.target && box.contains(e.target)) return;
        setTimeout(entwurfZeigen, 0);
      });
    });

    // knopf: Beschriftung des Uebernehmen-Knopfs; primaer = Empfehlung.
    // raum: {b, l} -> Raumskizze mit Dielen (nur Dielenoptik).
    // warn: Warnkasten (reserveBox) unter dem Text oder null.
    function zeile(titel, v, text, knopf, primaer, raum, warn) {
      var div = document.createElement('div');
      div.className = 'tp-rm__vorschlag' + (primaer ? ' tp-rm__vorschlag--empfohlen' : '');
      var kopf = document.createElement('p');
      kopf.className = 'tp-rm__titel';
      kopf.textContent = titel;
      var mass = document.createElement('p');
      mass.className = 'tp-rm__mass';
      mass.textContent = (v.art === 'meter' ? 'Meterware ' : 'Raummaß ') + RM.fmtZahl(v.breite, 0) + ' × ' + RM.fmtZahl(v.laenge, 0) + ' cm';
      var preis = document.createElement('p');
      preis.className = 'tp-rm__preis';
      preis.textContent = RM.flaecheText(v.m2, berechnet(v.breite, v.laenge, v.art)) + (v.preis > 0 ? ' · ' + euro(v.preis) : '');
      angebote.push(v);
      var info = document.createElement('p');
      info.className = 'tp-rm__info';
      info.textContent = text + (v.gedreht && !muster ? ' Quer zum Raum verlegt.' : '');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tp-rm__knopf' + (primaer ? ' tp-rm__knopf--primaer' : '');
      btn.textContent = knopf;
      btn.addEventListener('click', function () { uebernehmen(v); });
      div.appendChild(kopf);
      div.appendChild(mass);
      div.appendChild(preis);
      if (raum) div.appendChild(skizze(raum.b, raum.l, v));
      div.appendChild(info);
      if (warn) div.appendChild(warn);
      div.appendChild(btn);
      return div;
    }

    function erklaerung(v, z) {
      if (v.angehoben) return 'Auf die Mindestlänge von ' + RM.fmtZahl(v.laenge, 0) + ' cm angehoben.';
      if (v.gekuerzt) return 'Mehr als ' + RM.fmtZahl(v.laenge, 0) + ' cm Länge sind nicht verfügbar, die Zugabe ist deshalb kleiner als ' + z + ' cm. Bitte genau nachmessen.';
      return v.art === 'meter'
        ? (RM.knapp(v, z) ? 'Inkl. ' + z + ' cm Zugabe in der Länge.' : 'Inkl. ' + z + ' cm Zugabe zum Anpassen an die Wand.')
        : 'Inkl. je ' + z + ' cm Zugabe an Breite und Länge.';
    }

    // Warnkasten, wenn quer zu wenig Reserve bleibt (RM.reserveText). Gibt es
    // ein Stueck mit Reserve, laesst es sich direkt uebernehmen.
    function reserveBox(k, besser) {
      var text = RM.reserveText(k, RM.ZUGABE_CM, besser);
      if (!text) return null;
      var p = document.createElement('p');
      p.className = 'tp-rm__reserve';
      p.setAttribute('data-rm-reserve', '');
      p.appendChild(document.createTextNode(text + (besser ? ' ' : '')));
      if (besser) {
        angebote.push(besser);
        var so = document.createElement('button');
        so.type = 'button';
        so.className = 'tp-rm__link';
        so.textContent = 'Mit Reserve übernehmen';
        so.addEventListener('click', function () { uebernehmen(besser); });
        p.appendChild(so);
      }
      return p;
    }

    // Passt der Raum in eine Rolle, scheitert es an der verfuegbaren Laenge.
    var ZU_LANG = 'Für diesen Raum reicht die verfügbare Länge nicht. Rufen Sie uns an – wir suchen eine Lösung mit Ihnen.';
    function passtQuer(b, l, r) { return r.length > 0 && Math.min(b, l) <= Math.max.apply(null, r); }

    var mehrOffen = false;

    // Bahnen aus schmaleren Rollen (z. B. 2 x 200 statt 1 x 400): fuer Kunden,
    // die eine breite Rolle nicht ins Haus oder die Treppe hoch bekommen.
    // Wird das breite Stueck auf die Mindestlaenge angehoben, koennen schmale
    // Rollen guenstiger sein. Dann steht die Ersparnis dabei.
    function teilungSpart(e, t) {
      var d = e && t && e.preis > 0 && t.preis > 0 ? e.preis - t.preis : 0;
      return d >= 0.01 ? d : 0;
    }
    function teilungsText(t, e) {
      return 'Wir liefern ' + t.bahnen + ' einzelne Rollen à ' + t.breite + ' × ' + t.bahnLaenge +
        ' cm – leichter zu tragen' + (teilungSpart(e, t) ? ' und ' + euro(teilungSpart(e, t)) + ' günstiger' : '') + '. Beim Verlegen entsteht eine Naht.';
    }
    function teilungsZeile(t, e) {
      return zeile(t.bahnen + ' schmale Rollen statt einer breiten', t, teilungsText(t, e), 'Diese Variante übernehmen', false, null, reserveBox(t));
    }

    function mehrBox(weitere) {
      if (!weitere.length) return;
      var mehr = document.createElement('details');
      mehr.className = 'tp-rm__mehr';
      mehr.open = mehrOffen;
      mehr.addEventListener('toggle', function () { mehrOffen = mehr.open; });
      var sum = document.createElement('summary');
      sum.innerHTML = '<span class="tp-rm__mehr-auf">Andere Möglichkeiten anzeigen</span><span class="tp-rm__mehr-zu">Andere Möglichkeiten ausblenden</span> (' + weitere.length + ') <span class="tp-rm__mehr-pfeil" aria-hidden="true">▾</span>';
      mehr.appendChild(sum);
      var liste = document.createElement('div');
      liste.className = 'tp-rm__mehr-liste';
      weitere.forEach(function (k) { liste.appendChild(k); });
      mehr.appendChild(liste);
      aus.appendChild(mehr);
    }

    function raumZeile(v) {
      var p = document.createElement('p');
      p.className = 'tp-rm__raum';
      p.textContent = 'Raumfläche: ' + RM.fmtZahl(v.raumM2, 2) + ' m². Preise für die gewählte Farbe, ohne Zubehör.';
      aus.appendChild(p);
    }

    // Raum breiter als jede Rolle: 2 Stuecke (Inhaber 2026-10-03).
    function zweiBlock(zw, b, l) {
      var div = document.createElement('div');
      div.className = 'tp-rm__vorschlag tp-rm__vorschlag--empfohlen';
      var t = function (cls, text, tag) {
        var n = document.createElement(tag || 'p'); n.className = cls; n.textContent = text; div.appendChild(n); return n;
      };
      t('tp-rm__titel', 'Ihr Bestellmaß – 2 Stücke');
      zw.stuecke.forEach(function (st, i) {
        t('tp-rm__mass tp-rm__mass--stueck', 'Stück ' + (i + 1) + ': ' + RM.fmtZahl(st.breite, 0) + ' × ' + RM.fmtZahl(st.laenge, 0) + ' cm');
      });
      // Anzeige wie im Warenkorb: verschiedene Breiten = zwei Zeilen, jede
      // einzeln gerundet; gleiche Breiten = eine Zeile ueber die Gesamtlaenge.
      var st1 = zw.stuecke[0], st2 = zw.stuecke[1];
      var zwBer, zwPreis = zw.preis;
      if (zw.gemischt) {
        zwBer = [berechnet(st1.breite, st1.laenge), berechnet(st2.breite, st2.laenge)];
        angebote.push(st1, st2);
      } else {
        zwBer = berechnet(st1.breite, 2 * st1.laenge);
        var einZeile = typeof rechner.tpRwcPreis === 'function' ? rechner.tpRwcPreis('meter', st1.breite, 2 * st1.laenge) : 0;
        if (einZeile > 0) zwPreis = Math.round(einZeile * 100) / 100;
        angebote.push({ art: 'meter', breite: st1.breite, laenge: 2 * st1.laenge });
      }
      t('tp-rm__preis', 'Zusammen ' + RM.flaecheText(zw.m2, zwBer) + (zwPreis > 0 ? ' · ' + euro(zwPreis) : ''));
      div.appendChild(skizze(b, l, { stuecke: zw.stuecke, gedreht: zw.gedreht, breite: zw.stuecke[0].breite, laenge: zw.stuecke[0].laenge }));
      t('tp-rm__info', (!passtQuer(b, l, rollen()) ? 'Ihr Raum ist breiter als die breiteste Rolle.'
        : (muster ? 'In dieser Richtung ist Ihr Raum breiter als die breiteste Rolle.' : 'Aus einem Stück reicht die verfügbare Länge nicht.')) + ' Die Stücke werden nebeneinander verlegt, dazwischen entsteht eine Naht. Inkl. ' + RM.ZUGABE_CM + ' cm Zugabe in der Länge.');
      var zwWarn = reserveBox(zw);
      if (zwWarn) div.appendChild(zwWarn);
      var rundung = zw.gemischt && Math.abs(zwBer[0] + zwBer[1] - zw.m2) >= 0.005 ? RM.stueckeRundungText(zwBer) : '';
      if (rundung) t('tp-rm__info', rundung);
      if (zw.gemischt) {
        t('tp-rm__hinweis tp-rm__charge', 'Hinweis: Bei zwei verschiedenen Rollenbreiten kann es zu leichten Farbabweichungen (Charge) kommen.');
        var w1 = zw.stuecke[0], w2 = zw.stuecke[1];
        [w1, w2].forEach(function (st, i) {
          var anderes = i === 0 ? w2 : w1;
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'tp-rm__knopf' + (i === 0 ? ' tp-rm__knopf--primaer' : '');
          btn.textContent = 'Stück ' + (i + 1) + ' übernehmen';
          btn.addEventListener('click', function () {
            uebernehmen({ art: 'meter', breite: st.breite, laenge: st.laenge, gedreht: zw.gedreht,
              zuschnittText: 'Stück ' + (i + 1) + ' von 2 (zusammen mit ' + anderes.breite + ' × ' + anderes.laenge + ' cm)' }, true);
            btn.textContent = '✓ Stück ' + (i + 1) + ' im Rechner';
          });
          div.appendChild(btn);
        });
        t('tp-rm__info', 'Bitte beide Stücke nacheinander in den Warenkorb legen.');
      } else {
        var ok = document.createElement('button');
        ok.type = 'button';
        ok.className = 'tp-rm__knopf tp-rm__knopf--primaer';
        ok.textContent = 'Maß übernehmen';
        ok.addEventListener('click', function () {
          uebernehmen({ art: 'meter', breite: zw.stuecke[0].breite, laenge: 2 * zw.stuecke[0].laenge, bahnen: 2,
            bahnLaenge: zw.stuecke[0].laenge, gedreht: zw.gedreht });
        });
        div.appendChild(ok);
      }
      aus.appendChild(div);
    }

    // Dielenoptik: zwei kleine Bilder zur Wahl der Laufrichtung, darunter nur
    // das Bestellmass (Inhaber 2026-10-02: so einfach wie moeglich).
    function zeigeMuster(b, l, r, vorschlag) {
      var wahl = { laenge: vorschlag('laenge'), breite: vorschlag('breite') };
      var hat = function (ri) { return !!(wahl[ri].empfohlen || wahl[ri].zwei); };
      var aktiv = richtung(b, l);
      // Lieber die Richtung mit einem Stueck, solange der Kunde nicht gewaehlt hat.
      if (!richtungWahl && !wahl[aktiv].empfohlen && wahl[aktiv === 'laenge' ? 'breite' : 'laenge'].empfohlen) {
        aktiv = aktiv === 'laenge' ? 'breite' : 'laenge';
      }
      if (!hat(aktiv)) aktiv = aktiv === 'laenge' ? 'breite' : 'laenge';
      var v = wahl[aktiv];
      if (!hat(aktiv)) {
        var p = document.createElement('p');
        p.className = 'tp-rm__info tp-rm__hinweis';
        p.textContent = passtQuer(b, l, r) ? ZU_LANG : 'Ihr Raum ist auf beiden Seiten breiter als ' + RM.fmtZahl(Math.max.apply(null, r) / 100, 0) +
          ' m. Das geht nur mit Naht – rufen Sie uns an, wir planen das mit Ihnen.';
        aus.appendChild(p);
        return;
      }
      var frage = document.createElement('p');
      frage.className = 'tp-rm__frage';
      frage.textContent = 'Wie sollen die Dielen liegen?';
      aus.appendChild(frage);
      var leiste = document.createElement('div');
      leiste.className = 'tp-rm__wahl';
      ['laenge', 'breite'].forEach(function (ri) {
        var k = wahl[ri].empfohlen;
        var zw = !k ? wahl[ri].zwei : null;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tp-rm__wahlkarte' + (ri === aktiv ? ' is-aktiv' : '');
        btn.setAttribute('aria-pressed', ri === aktiv ? 'true' : 'false');
        var bild = k || (zw ? { stuecke: zw.stuecke, gedreht: zw.gedreht, breite: zw.stuecke[0].breite, laenge: zw.stuecke[0].laenge }
          : { art: 'meter', breite: Math.max.apply(null, r), laenge: (ri === 'laenge' ? l : b), gedreht: ri === 'breite' });
        btn.appendChild(skizze(b, l, bild, true));
        var t = document.createElement('span');
        t.className = 'tp-rm__wahl-text';
        t.textContent = ri === 'laenge' ? 'Dielen ↕' : 'Dielen ↔';
        var pr = document.createElement('span');
        pr.className = 'tp-rm__wahl-preis';
        pr.textContent = k ? (k.preis > 0 ? euro(k.preis) : RM.fmtZahl(k.m2, 2) + ' m²')
          : (zw ? '2 Stücke' + (zw.preis > 0 ? ' · ' + euro(zw.preis) : '') : 'nicht möglich');
        btn.appendChild(t);
        btn.appendChild(pr);
        if (!k && !zw) { btn.disabled = true; btn.className += ' is-aus'; }
        btn.addEventListener('click', function () { richtungWahl = ri; rechnen(); });
        leiste.appendChild(btn);
      });
      aus.appendChild(leiste);

      if (!v.empfohlen) { zweiBlock(v.zwei, b, l); return; }
      var e = v.empfohlen;
      var div = document.createElement('div');
      div.className = 'tp-rm__vorschlag tp-rm__vorschlag--empfohlen';
      var kopf = document.createElement('p');
      kopf.className = 'tp-rm__titel';
      kopf.textContent = 'Ihr Bestellmaß';
      var mass = document.createElement('p');
      mass.className = 'tp-rm__mass';
      mass.textContent = RM.fmtZahl(e.breite, 0) + ' × ' + RM.fmtZahl(e.laenge, 0) + ' cm';
      var preis = document.createElement('p');
      preis.className = 'tp-rm__preis';
      preis.textContent = RM.flaecheText(e.m2, berechnet(e.breite, e.laenge, e.art)) + (e.preis > 0 ? ' · ' + euro(e.preis) : '');
      angebote.push(e);
      if (v.teilung) angebote.push(v.teilung);
      var info = document.createElement('p');
      info.className = 'tp-rm__info';
      info.textContent = erklaerung(e, RM.ZUGABE_CM);
      var ok = document.createElement('button');
      ok.type = 'button';
      ok.className = 'tp-rm__knopf tp-rm__knopf--primaer';
      ok.textContent = 'Maß übernehmen';
      ok.addEventListener('click', function () { uebernehmen(e); });
      [kopf, mass, preis, info, reserveBox(e, v.mitReserve), ok].forEach(function (n) { if (n) div.appendChild(n); });
      aus.appendChild(div);

      if (v.teilung) {
        var t2 = document.createElement('p');
        t2.className = 'tp-rm__teilung';
        t2.appendChild(document.createTextNode('Lieber ' + v.teilung.bahnen + ' schmale Rollen à ' + v.teilung.breite +
          ' cm? Leichter zu tragen' + (teilungSpart(e, v.teilung) ? ', ' + euro(teilungSpart(e, v.teilung)) + ' günstiger' : '') + ', mit Naht. '));
        var so = document.createElement('button');
        so.type = 'button';
        so.className = 'tp-rm__link';
        so.textContent = 'So bestellen';
        so.addEventListener('click', function () { uebernehmen(v.teilung); });
        t2.appendChild(so);
        aus.appendChild(t2);
        var tWarn = reserveBox(v.teilung);
        if (tWarn) aus.appendChild(tWarn);
      }
    }

    function rechnen() {
      angebote = [];
      rechnenInhalt();
      // Hinweis immer oben (versteckt, wenn nichts offen ist): auch ohne
      // Vorschlaege (Feld leer/fehlerhaft) kann ein gemerkter Raum abweichen.
      aus.insertBefore(entwurf, aus.firstChild);
      entwurfZeigen();
    }

    function feldStatus(feld, ungueltig) {
      if (ungueltig) feld.setAttribute('aria-invalid', 'true');
      else feld.removeAttribute('aria-invalid');
    }

    function rechnenInhalt() {
      var b = RM.leseCm(bIn.value);
      var l = RM.leseCm(lIn.value);
      aus.innerHTML = '';
      fehler.hidden = true;
      // Screenreader: das fehlerhafte Feld meldet sich selbst, die Meldung
      // haengt per aria-describedby an beiden Feldern (Liquid).
      feldStatus(bIn, b.fehler);
      feldStatus(lIn, l.fehler);
      zeigeMeter([bIn, lIn]);
      // Ein fehlerhaftes Feld meldet sich sofort, auch wenn das andere noch
      // leer ist (#3014: Breite 0 blieb ohne Fehlerzeile).
      if (b.fehler || l.fehler) {
        fehler.textContent = RM.fehlerText([b.fehler ? bIn.value : '', l.fehler ? lIn.value : '']);
        fehler.hidden = false;
        return;
      }
      if (b.leer || l.leer) return;
      var r = rollen();
      var basis = {
        breite: b.cm, laenge: l.cm, rollen: r, raum: raumMoeglich(), maxRaum: maxRaum(r),
        minLaenge: Number(rechner.getAttribute('data-min-laenge-cm')) || 0,
        maxLaenge: Number(rechner.getAttribute('data-max-laenge-cm')) || 0,
        preis: typeof rechner.tpRwcPreis === 'function' ? rechner.tpRwcPreis : null
      };
      if (muster) {
        zeigeMuster(b.cm, l.cm, r, function (ri) {
          var e = {}; Object.keys(basis).forEach(function (k) { e[k] = basis[k]; });
          e.richtung = ri;
          return RM.rolleVorschlag(e);
        });
        return;
      }
      var v = RM.rolleVorschlag(basis);
      if (v.naht && v.zwei) { zweiBlock(v.zwei, b.cm, l.cm); return; }
      if (v.naht) {
        var p = document.createElement('p');
        p.className = 'tp-rm__info';
        p.textContent = passtQuer(b.cm, l.cm, r) ? ZU_LANG : 'Ihr Raum ist auf beiden Seiten breiter als die breiteste Rolle (' + RM.fmtZahl(Math.max.apply(null, r), 0) + ' cm). Dann braucht es zwei Bahnen mit Naht – rufen Sie uns an, wir planen die Aufteilung mit Ihnen.';
        aus.appendChild(p);
        return;
      }
      var z = RM.ZUGABE_CM;
      var e = v.empfohlen;
      var alt = v.alternative;
      if (e) {
        var warum = erklaerung(e, z);
        if (alt && alt.preis > 0 && e.preis > 0 && alt.preis - e.preis >= 0.01) {
          warum += ' ' + euro(alt.preis - e.preis) + ' günstiger als ' + (alt.art === 'meter' ? 'Meterware' : 'Raummaß') + '.';
        }
        aus.appendChild(zeile(teilungSpart(e, v.teilung) ? 'Empfohlen – aus einem Stück' : 'Empfohlen – günstigster Weg', e, warum, 'Dieses Maß übernehmen', true, null,
          reserveBox(e, v.mitReserve)));
      }
      // Nur die Empfehlung steht offen (Inhaber 2026-10-02: eine Entscheidung,
      // nicht drei). Alternative und zentimetergenau liegen aufklappbar
      // darunter; der Zustand bleibt beim Weitertippen erhalten.
      var weitere = [];
      if (alt) {
        weitere.push(zeile(alt.art === 'raum' ? 'Raummaß' : 'Meterware', alt,
          alt.art === 'raum' ? 'Nur so breit wie nötig, höherer m²-Preis.' : 'Volle Rollenbreite, günstigerer m²-Preis.',
          'Stattdessen übernehmen', false, null, reserveBox(alt)));
      }
      if (v.teilung) weitere.push(teilungsZeile(v.teilung, e));
      if (v.genau) {
        weitere.push(zeile('Zentimetergenau – ohne Zugabe', v.genau,
          'Genau Ihre Maße – nur, wenn Sie sehr exakt gemessen haben.', 'Ohne Zugabe übernehmen', false));
      }
      if (weitere.length) {
        var mehr = document.createElement('details');
        mehr.className = 'tp-rm__mehr';
        mehr.open = mehrOffen;
        mehr.addEventListener('toggle', function () { mehrOffen = mehr.open; });
        var sum = document.createElement('summary');
        sum.innerHTML = '<span class="tp-rm__mehr-auf">Andere Möglichkeiten anzeigen</span><span class="tp-rm__mehr-zu">Andere Möglichkeiten ausblenden</span> (' + weitere.length + ') <span class="tp-rm__mehr-pfeil" aria-hidden="true">▾</span>';
        mehr.appendChild(sum);
        var liste = document.createElement('div');
        liste.className = 'tp-rm__mehr-liste';
        weitere.forEach(function (k) { liste.appendChild(k); });
        mehr.appendChild(liste);
        aus.appendChild(mehr);
      }
      // Kein einziges Stueck (#3014: es stand nur "Raumflaeche" da).
      if (!angebote.length) {
        var nichts = document.createElement('p');
        nichts.className = 'tp-rm__info tp-rm__hinweis';
        nichts.textContent = 'Für diese Maße können wir kein Bestellmaß aus einem Stück vorschlagen. Bitte prüfen Sie die Eingabe – oder rufen Sie uns an, wir planen es mit Ihnen.';
        aus.appendChild(nichts);
      }
      var raum = document.createElement('p');
      raum.className = 'tp-rm__raum';
      raum.textContent = 'Raumfläche: ' + RM.fmtZahl(v.raumM2, 2) + ' m². Preise für die gewählte Farbe, ohne Zubehör.';
      aus.appendChild(raum);
    }

    // Neue Raummasse ohne "Uebernehmen" aendern den Rechner nicht: der
    // gemerkte Raum gehoert weiter zum eingestellten Stueck (Codex-Review
    // #3489: sonst zeigte die Leiste 16 m und bestellt wurden 20 m).
    [bIn, lIn].forEach(function (f) { f.addEventListener('input', rechnen); });
    // Farbwechsel aendert Rollen und Raummass-Verfuegbarkeit.
    document.addEventListener('change', function (e) {
      if (e.target && e.target.name && e.target.name.indexOf('tp-rwc-') === 0) return;
      setTimeout(rechnen, 200);
    });
    if (finderVorfuellen(box, bIn, lIn)) {
      // Das defer-Asset kann vor der auf DOMContentLoaded wartenden
      // Rechner-Initialisierung laufen. Erst mit echten Rollen/Preisen zeigen.
      if (typeof rechner.tpRwcPreis === 'function') rechnen();
      else document.addEventListener('DOMContentLoaded', rechnen, { once: true });
    }
  }

  // ---- Paketware --------------------------------------------------------
  function initPaket(box) {
    if (box.getAttribute('data-tp-rm-init') === '1') return;
    var comp = box.closest('.tp-paket-auswahl');
    var sqm = comp && comp.querySelector('[data-sqm-input]');
    if (!sqm) return;
    box.setAttribute('data-tp-rm-init', '1');

    var liste = box.querySelector('[data-rm-liste]');
    var vorlage = box.querySelector('[data-rm-zeile-vorlage]');
    var add = box.querySelector('[data-rm-add]');
    var summeEl = box.querySelector('[data-rm-summe]');
    var fehler = box.querySelector('[data-rm-fehler]');
    var ok = box.querySelector('[data-rm-uebernehmen]');
    var zeigeMeter = meterKnopf(box.querySelector('[data-rm-meter]'));
    var nr = 0;

    function neueZeile() {
      nr++;
      var z = vorlage.content.firstElementChild.cloneNode(true);
      z.querySelectorAll('[data-rm-id]').forEach(function (el) {
        var basis = el.getAttribute('data-rm-id');
        el.id = basis + '-' + nr;
      });
      z.querySelectorAll('label[data-rm-for]').forEach(function (el) {
        el.setAttribute('for', el.getAttribute('data-rm-for') + '-' + nr);
      });
      var name = z.querySelector('[data-rm-name]');
      if (name) name.textContent = 'Raum ' + nr;
      var weg = z.querySelector('[data-rm-weg]');
      weg.addEventListener('click', function () {
        z.remove();
        if (!liste.children.length) neueZeile();
        rechnen();
      });
      z.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', rechnen); });
      liste.appendChild(z);
      return z;
    }

    function zeilen() {
      var out = [];
      liste.querySelectorAll('[data-rm-zeile]').forEach(function (z) {
        out.push({ breite: z.querySelector('[data-rm-b]').value, laenge: z.querySelector('[data-rm-l]').value });
      });
      return out;
    }

    // Leere Zusatzraeume zaehlen nicht mit - das steht dann sichtbar da
    // (Shop-Analyse 13.10.). Die Summe selbst bleibt unveraendert.
    var leerHinweis = document.createElement('p');
    leerHinweis.className = 'tp-rm__info tp-rm__leer';
    leerHinweis.setAttribute('data-rm-leer', '');
    leerHinweis.hidden = true;
    fehler.parentNode.insertBefore(leerHinweis, fehler);

    var letzte = null;
    function rechnen() {
      var zz = zeilen();
      var s = RM.summeRaeume(zz);
      letzte = s;
      fehler.hidden = !s.fehler;
      if (s.fehler) {
        // Nur bei einer halb leeren Zeile fehlt etwas; sonst nennt fehlerText die Grenzen und die Meter-Schreibweise.
        var halb = zz.some(function (z) { return !z.breite.trim() !== !z.laenge.trim(); });
        fehler.textContent = halb
          ? 'Bitte jede Zeile mit Breite und Länge ausfüllen (z. B. 350 oder 3,5 m).'
          : RM.fehlerText(zz.reduce(function (t, z) { return t.concat(z.breite, z.laenge); }, []));
      }
      // Vorschlag fuer die erste Zeile mit einer Meterzahl, danach kommt die naechste.
      var meterZeile = Array.prototype.filter.call(liste.querySelectorAll('[data-rm-zeile]'), function (z, i) {
        return RM.meterVorschlag(zz[i].breite) || RM.meterVorschlag(zz[i].laenge);
      })[0];
      zeigeMeter(meterZeile ? Array.prototype.slice.call(meterZeile.querySelectorAll('input')) : []);
      var leer = s.raeume ? RM.leereRaeume(zz) : [];
      var namen = [];
      liste.querySelectorAll('[data-rm-zeile]').forEach(function (z, i) {
        if (leer.indexOf(i + 1) !== -1) {
          var n = z.querySelector('[data-rm-name]');
          namen.push(n && n.textContent ? n.textContent : 'Raum ' + (i + 1));
        }
      });
      leerHinweis.hidden = !namen.length;
      if (namen.length) {
        leerHinweis.textContent = (namen.length > 1 ? namen.slice(0, -1).join(', ') + ' und ' + namen[namen.length - 1] : namen[0]) + (namen.length > 1 ? ' sind' : ' ist') +
          ' noch leer und ' + (namen.length > 1 ? 'werden' : 'wird') + ' nicht mitgerechnet.';
      }
      summeEl.textContent = s.raeume
        ? RM.fmtZahl(s.m2, 2) + ' m²' + (s.raeume > 1 ? ' aus ' + s.raeume + ' Flächen' : '')
        : '–';
      ok.disabled = s.fehler || !s.raeume;
    }

    add.addEventListener('click', function () {
      var z = neueZeile();
      var f = z.querySelector('input');
      if (f) f.focus();
      rechnen();
    });
    ok.addEventListener('click', function () {
      if (!letzte || letzte.fehler || !letzte.raeume) return;
      sqm.value = RM.fmtZahl(letzte.m2, 2);
      // input rechnet, blur normalisiert - dieselben Wege wie beim Tippen.
      feuer(sqm, 'input');
      sqm.dispatchEvent(new Event('blur'));
      box.removeAttribute('open');
      if (sqm.scrollIntoView) sqm.scrollIntoView({ block: 'center', behavior: (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth' });
      // Fokus auf das uebernommene Flaechenfeld statt an den Seitenanfang.
      if (!box.contains(sqm)) sqm.focus({ preventScroll: true });
    });

    var erste = neueZeile();
    finderVorfuellen(box, erste.querySelector('[data-rm-b]'), erste.querySelector('[data-rm-l]'));
    rechnen();
    add.disabled = false;
  }

  function alle() {
    document.querySelectorAll('[data-tp-rm-rolle]').forEach(initRolle);
    document.querySelectorAll('[data-tp-rm-paket]').forEach(initPaket);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', alle);
  else alle();
  document.addEventListener('shopify:section:load', alle);
  document.addEventListener('shopify:block:select', alle);
})();
