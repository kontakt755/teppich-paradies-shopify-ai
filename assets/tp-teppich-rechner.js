/*
  Mass-Rechner der Kategorieseite "Teppich nach Mass" (sections/tp-teppiche-hero.liquid,
  Einstellung "rechner"). Der Kunde gibt Breite und Laenge ein; darunter erscheinen alle
  Qualitaeten der Kollektion mit dem Preis fuer genau dieses Mass, guenstigste zuerst.
  Qualitaeten, die das Mass nicht hergeben, stehen ausgegraut am Ende.

  Warum eine eigene Liste statt das Raster umzusortieren: Horizon laedt hoechstens
  36 Karten je Seite und den Rest per Endlos-Scroll nach - ein Sortieren der geladenen
  Karten waere nie vollstaendig. Die Daten aller Teppiche kommen deshalb als JSON aus
  snippets/tp-teppich-rechner-daten.liquid (nachgeladen, siehe laden()); das normale Raster (#ResultsList) wird nur
  ausgeblendet, solange ein Mass gilt.

  Gerechnet wird mit assets/tp-masstepich-rechnung.js - derselben Formel wie im
  Konfigurator (Material je 0,01 m2 plus Kettelung je 0,01 lfm, Mindestpreis hebt die
  Materialmenge an). Je Teppich zaehlt die guenstigste Farbe, die das Mass hergibt; der
  Link oeffnet genau diese Farbe mit eingetragenem Mass (?variant=&breite=&laenge=).

  Laeuft eine zentral gesteuerte Aktion, steht der Preis schon nach Abzug da - der Betrag,
  den der Warenkorb berechnet (TPMass.aktionAbzugCent) -, der volle Preis als Streichpreis
  daneben. Shopify rechnet den Rabatt je Warenkorbzeile:
    - Teppich (Flaeche): nur wenn er in der Aktion ist (Daten "aktion" je Teppich aus
      snippets/tp-aktion-laufend: prozent|JJJJ-MM-TT|promille|service).
    - Kettelservice und Pauschale: sobald die Aktion die Servicezeilen trifft (Daten
      "service_promille" aus snippets/tp-aktion-service) - auch bei Teppichen, die selbst
      nicht in der Aktion sind (cart.js 2026-12-05).
  Ohne Aktion aendert sich nichts.

  Ausbau 2026-12-06 (Inhaber):
    - "+ Weiteres Maß": bis fuenf Masse; je Teppich die guenstigste Farbe, die alle Masse
      hergibt, Preis zusammen und je Mass ein Link (preisFuerMasse ruft je Mass preisFuer).
    - Schnellauswahl Farbrichtung und Art (Auswahlfelder im Formular): die Art waehlt ueber
      die Gruppe "g" der Daten, die Farbrichtung holt die Daten mit Shopify-Farbfilter.
    - Filterleiste der Seite (main-collection, ?filter.…): gilt auch fuer die Liste; die
      Liste steht unter der Leiste. Ohne Mass zeigt die Seite bei aktivem Filter das
      normale Raster statt der Gruppenreihen (Klasse tp-filter-aktiv).
*/
(function () {
  'use strict';

  var SPEICHER = 'tp-teppich-mass';
  var SPEICHER_WAHL = 'tp-teppich-mass-wahl';
  var MIN_CM = 50;
  var MAX_EINGABE_CM = 2000;

  function euro(cent) {
    var e = cent / 100;
    var ganz = Math.round(e) === e;
    return e.toLocaleString('de-DE', { minimumFractionDigits: ganz ? 0 : 2, maximumFractionDigits: 2 }) + ' €';
  }

  function zahl(input) {
    var roh = String(input.value || '').trim();
    if (!roh) return { wert: 0, fehler: '' };
    // Komma oder Punkt: auf ganze Zentimeter aufrunden wie der Konfigurator der
    // Produktseite, aber sichtbar ("200,5 → 201 cm"). Vorher lehnte nur diese
    // Seite "200,5" ab (Rundgang 2026-10-26).
    if (/^\d+[.,]\d+$/.test(roh)) {
      var dezimal = parseFloat(roh.replace(',', '.'));
      var auf = Math.ceil(dezimal);
      return { wert: auf, fehler: '', dezimal: true, gerundet: auf !== dezimal ? roh.replace('.', ',') : '' };
    }
    var n = parseInt(roh, 10);
    if (!(n > 0) || String(n) !== roh.replace(/^0+/, '')) return { wert: 0, fehler: 'Bitte nur Zahlen in Zentimetern eingeben.' };
    return { wert: n, fehler: '' };
  }

  function massPruefen(inW, inL) {
    var b = zahl(inW);
    var l = zahl(inL);
    var f = b.fehler || l.fehler;
    if (!f && (!b.wert || !l.wert)) f = 'Bitte Breite und Länge in Zentimetern eingeben.';
    if (!f && (b.wert < MIN_CM || l.wert < MIN_CM)) f = 'Beide Seiten mindestens ' + MIN_CM + ' cm.';
    if (!f && (b.wert > MAX_EINGABE_CM || l.wert > MAX_EINGABE_CM)) f = 'Bitte ein Maß bis ' + MAX_EINGABE_CM + ' cm eingeben.';
    var gerundet = [];
    if (b.gerundet) gerundet.push(b.gerundet + ' → ' + b.wert + ' cm');
    if (l.gerundet) gerundet.push(l.gerundet + ' → ' + l.wert + ' cm');
    return { w: b.wert, l: l.wert, fehler: f, dezimal: !!(b.dezimal || l.dezimal), hinweis: gerundet.length ? 'aufgerundet: ' + gerundet.join(', ') : '' };
  }

  function lesenGespeichert() {
    try {
      var s = JSON.parse(sessionStorage.getItem(SPEICHER) || 'null');
      if (s && s.w >= MIN_CM && s.l >= MIN_CM) {
        if (Array.isArray(s.mehr)) s.mehr = s.mehr.filter(function (m) { return m && m.w >= MIN_CM && m.l >= MIN_CM && m.w <= MAX_EINGABE_CM && m.l <= MAX_EINGABE_CM; });
        return s;
      }
    } catch (e) { /* ohne Speicher geht es auch */ }
    return null;
  }

  // Mass aus der Adresse (?breite=&laenge=, z. B. von den Format-Seiten
  // sections/tp-format-seite.liquid). Geht vor dem gespeicherten Mass.
  function lesenAusAdresse(suche) {
    var sp = new URLSearchParams(suche);
    var teile = [sp.get('breite') || '', sp.get('laenge') || ''];
    if (!/^\d{2,4}$/.test(teile[0]) || !/^\d{2,4}$/.test(teile[1])) return null;
    var w = Number(teile[0]);
    var l = Number(teile[1]);
    if (w < MIN_CM || l < MIN_CM || w > MAX_EINGABE_CM || l > MAX_EINGABE_CM) return null;
    return { w: w, l: l };
  }

  // Nach dem ersten Lesen raus aus der Adresse: ab dann gilt der Speicher, sonst kaeme
  // das Mass beim Neuladen oder Zurueck gegen spaetere Eingaben des Kunden wieder.
  // Nicht auf Kollektionen, die es per snippets/tp-mass-weitergabe noch weitergeben.
  function adresseBereinigen() {
    if (document.querySelector('[data-tp-mass-weitergabe]')) return;
    var ziel = new URL(window.location.href);
    ziel.searchParams.delete('breite');
    ziel.searchParams.delete('laenge');
    window.history.replaceState(window.history.state, '', ziel.pathname + ziel.search + ziel.hash);
  }

  // Ein Mass: { w, l } wie bisher; weitere Masse unter "mehr".
  function speichern(masse) {
    try {
      if (masse && masse.length) {
        var s = { w: masse[0].w, l: masse[0].l };
        if (masse.length > 1) s.mehr = masse.slice(1).map(function (m) { return { w: m.w, l: m.l }; });
        sessionStorage.setItem(SPEICHER, JSON.stringify(s));
      } else sessionStorage.removeItem(SPEICHER);
    } catch (e) { /* ohne Speicher geht es auch */ }
  }

  // Laenge, die ein Stueck von der gemeinsamen Rolle braucht (wie
  // TPMass.rollenZuschnitt): gegen die Rollenbreite, bei Cover 10 cm breiter
  // als das groesste Kundenmass f.w.
  function rollenVerbrauch(t, f, w, l) {
    if (t.laengs === true) return l;
    return Math.max(w, l) <= (t.zs_rolle || f.w) ? Math.min(w, l) : Math.max(w, l);
  }

  // Preis eines Teppichs fuer w x l: guenstigste Farbe, die das Mass hergibt.
  // Ergebnis: summe = angezeigter Preis (bei zentraler Aktion nach Abzug), alt = Streichpreis.
  // servicePromille: Satz, mit dem die laufende Aktion Kettelservice und Pauschale reduziert.
  function preisFuer(M, t, kettel, w, l, pauschale, servicePromille) {
    var kurz = Math.min(w, l);
    var lang = Math.max(w, l);
    var flaeche = M.flaecheM2(w, l);
    // Kettelung als eigene Zeile nur ohne kante_inkl (service.kante_inklusive):
    // sonst steckt sie im m2-Preis - dieselbe Regel wie im Konfigurator.
    var mitKettel = M.kettelSeparat(t.art, t.kante_inkl);
    if (mitKettel && !(kettel > 0)) return { passt: false, grund: 'preis' };
    // Art "fertig": Pauschale je Teppich (Pflicht) und Gewichtsgrenze fuer den Paketversand -
    // dieselben Regeln wie im Konfigurator (blocks/tp-einfass-konfigurator.liquid).
    // Die Pauschale nur mit "pauschale_ja" aus den Daten: die Vorlage einfassung hat kein
    // pauschale_produkt (Premium-Teppiche, Issue 2929), wie in snippets/tp-teppich-ab-preis.
    var istFertig = t.art === 'fertig' && t.pauschale_ja === true;
    if (istFertig && !(pauschale > 0)) return { passt: false, grund: 'preis' };
    if (t.max_kg > 0 && t.kg_qm > 0 && flaeche * t.kg_qm > t.max_kg + 1e-9) return { passt: false, grund: 'mass' };
    var kanteEinheiten = mitKettel ? M.kanteEinheiten(M.umfangM('rechteck', w, l)) : 0;
    var kanteCent = mitKettel ? kanteEinheiten * kettel : 0;
    var pauschaleCent = istFertig ? pauschale : 0;
    var kettelCent = kanteCent + pauschaleCent;
    // Mindestpreis wie M.rechnung: nur die Kante zaehlt mit, die Pauschale liegt nicht darin.
    var rest = Math.max(0, (t.mindest || 0) - kanteCent);
    // Zentrale Aktion des Teppichs: Abrechnungssatz in Promille und ob der Rabatt auch
    // Kettelservice und Pauschale trifft. Leer = keine Aktion, dann kein Abzug.
    var aktion = String(t.aktion || '').split('|');
    var promille = parseInt(aktion[2], 10) || 0;
    // Servicezeilen (Kettelservice je 0,01 lfm, Pauschale je Teppich) haengen nicht am
    // Teppich: Shopify reduziert sie, sobald die Aktion sie trifft. Der Abzug ist je Farbe
    // derselbe; aktionAbzugCent rechnet ihn mit Menge 0 fuer die Flaeche.
    var promilleService = Math.max(Number(servicePromille) || 0, aktion[3] === 'ja' ? promille : 0);
    var abzugService = M.aktionAbzugCent({
      menge: 0, preisCent: 0, kanteEinheiten: kanteEinheiten, kettelCent: mitKettel ? kettel : 0,
      pauschaleCent: pauschaleCent, promille: promilleService, service: true
    });
    var besteW = 0;
    var best = null;
    (t.farben || []).forEach(function (f) {
      if (!f || !(f.p > 0)) return;
      if (f.w > besteW) besteW = f.w;
      if (!(f.w > 0) || !(t.max_l > 0)) return;
      // Gerichtete Restrolle ("laengs"): Breite quer zur Rolle, kein Drehen.
      if (t.laengs === true ? (w > f.w || l > t.max_l) : (kurz > f.w || lang > t.max_l)) return;
      // Zuschnitt aus gemeinsamem Rollenbestand: "zs_max" ist die laengste noch
      // lieferbare Laenge.
      if (typeof t.zs_max === 'number' && rollenVerbrauch(t, f, w, l) > t.zs_max) return;
      var menge = M.mengeMitMindestpreis(flaeche, f.p, rest);
      var voll = menge * f.p + kettelCent;
      // Abzug auf die Flaeche wie im Konfigurator (assets/tp-einfass-konfigurator.js): nicht
      // bei eigenem Streichpreis der Farbe (kein Doppelrabatt); kostet der Rollenzuschnitt
      // eine Einheit ("zs"), steht sie in der Zuschnittzeile ausserhalb der Aktion.
      var abzug = abzugService + (promille > 0 && !(f.alt > f.p)
        ? M.aktionAbzugCent({
          menge: Math.max(0, menge - (t.zs === true ? 1 : 0)), preisCent: f.p,
          promille: promille, service: false
        })
        : 0);
      var summe = voll - abzug;
      if (!best || summe < best.summe) {
        var alt = 0;
        if (f.alt > f.p) {
          var mengeAlt = M.mengeMitMindestpreis(flaeche, f.alt, rest);
          var summeAlt = mengeAlt * f.alt + kettelCent;
          // Wie im Konfigurator: greift beim alten Preis der Mindestpreis, kein Streichpreis.
          if (mengeAlt === M.mengeHundertstelM2(flaeche) && summeAlt > voll) alt = summeAlt;
        }
        // Aktionsabzug ohne eigenen Streichpreis: der volle Preis steht durchgestrichen daneben.
        if (!alt && abzug > 0) alt = voll;
        best = { summe: summe, alt: alt, variante: f.id, mindest: menge > M.mengeHundertstelM2(flaeche) };
      }
    });
    if (best) {
      best.passt = true;
      return best;
    }
    return { passt: false, grund: 'mass', maxKurz: besteW, maxLang: typeof t.zs_max === 'number' ? Math.min(t.max_l, t.zs_max) : t.max_l };
  }

  // Mehrere Masse (Knopf "+ Weiteres Maß", Inhaber 2026-12-06): Preis je Teppich fuer alle
  // Masse zusammen, in einer Farbe, die alle Masse hergibt - die guenstigste. Gerechnet wird
  // je Mass und Farbe mit preisFuer, also mit derselben Formel wie bei einem Mass; bei
  // einem Mass ist das Ergebnis genau das von preisFuer.
  function preisFuerMasse(M, t, kettel, masse, pauschale, servicePromille) {
    if (masse.length === 1) {
      var einzeln = preisFuer(M, t, kettel, masse[0].w, masse[0].l, pauschale, servicePromille);
      if (einzeln.passt) einzeln.teile = [{ w: masse[0].w, l: masse[0].l, summe: einzeln.summe }];
      return einzeln;
    }
    var best = null;
    (t.farben || []).forEach(function (f) {
      if (!f) return;
      var nurFarbe = Object.assign({}, t, { farben: [f] });
      // Alle Stuecke kommen von derselben Rolle: zusammen muss es reichen.
      if (typeof t.zs_max === 'number' && masse.reduce(function (n, m) { return n + rollenVerbrauch(t, f, m.w, m.l); }, 0) > t.zs_max) return;
      var teile = [];
      var summe = 0;
      var altSumme = 0;
      var mitAlt = false;
      var mindest = false;
      for (var i = 0; i < masse.length; i++) {
        var r = preisFuer(M, nurFarbe, kettel, masse[i].w, masse[i].l, pauschale, servicePromille);
        if (!r.passt) return;
        teile.push({ w: masse[i].w, l: masse[i].l, summe: r.summe });
        summe += r.summe;
        if (r.alt > 0) mitAlt = true;
        altSumme += r.alt > 0 ? r.alt : r.summe;
        if (r.mindest) mindest = true;
      }
      if (!best || summe < best.summe) best = { passt: true, summe: summe, alt: mitAlt ? altSumme : 0, variante: f.id, mindest: mindest, teile: teile };
    });
    if (best) return best;
    for (var j = 0; j < masse.length; j++) {
      var grund = preisFuer(M, t, kettel, masse[j].w, masse[j].l, pauschale, servicePromille);
      if (!grund.passt) return grund;
    }
    return { passt: false, grund: typeof t.zs_max === 'number' ? 'rolle' : 'farbe' };
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function datenLesen(text) {
    var daten = JSON.parse(text);
    if (!daten || !Array.isArray(daten.teppiche) || !daten.teppiche.every(function (t) {
      // Das Liquid-Snippet schliesst beide Arrays mit null ab, damit keine
      // nachgestellten Kommata entstehen. Das ist ein gueltiger Leerplatz.
      return t === null || (typeof t === 'object' && !Array.isArray(t) && Array.isArray(t.farben) && t.farben.every(function (f) {
        return f === null || (typeof f === 'object' && !Array.isArray(f));
      }));
    })) throw new Error('Ungueltige Rechner-Daten');
    return daten;
  }

  // Art der Schnellauswahl: Gruppe "g" der Daten; "kurzflor" ist keine Gruppe, sondern
  // Flor bis 5 mm (Florklasse des Inhabers 07.10.2026). Die Florhoehe steht in der
  // Qualitaetszeile aus snippets/tp-teppich-qualitaet ("Polyamid · Velours · 4,7 mm Flor");
  // ohne Angabe gehoert der Teppich nicht dazu - nichts wird geraten.
  function florMm(t) {
    var m = /([\d]+(?:,\d+)?) mm Flor/.exec(String(t.qualitaet || ''));
    return m ? parseFloat(m[1].replace(',', '.')) : 0;
  }
  function passtArt(t, art) {
    if (!art) return true;
    if (art === 'kurzflor') { var mm = florMm(t); return mm > 0 && mm <= 5; }
    return t.g === art;
  }

  function masstext(masse) {
    return masse.map(function (m) { return m.w + ' × ' + m.l; }).join(', ') + ' cm';
  }

  // Shopify-Filter der Seite (Filterleiste von main-collection, ?filter.…) plus Farbrichtung
  // der Schnellauswahl. Die Farbrichtung ersetzt einen Farbfilter der Leiste, sonst
  // verknuepfte Shopify beide mit "oder".
  // Raum (Inhaber 2026-12-06) ist der Shopify-Filter "Zimmer" (Metafeld custom.zimmer,
  // Metaobjekte); er ersetzt ebenso einen Zimmerfilter der Leiste.
  var FARBFILTER = 'filter.v.t.shopify.color-pattern';
  var RAUMFILTER = 'filter.p.m.custom.zimmer';
  function anfrageFilter(suche, farbIds, raumIds) {
    raumIds = raumIds || [];
    var sp = new URLSearchParams();
    new URLSearchParams(suche || '').forEach(function (wert, name) {
      if (name.indexOf('filter.') !== 0) return;
      if (farbIds.length && name === FARBFILTER) return;
      if (raumIds.length && name === RAUMFILTER) return;
      sp.append(name, wert);
    });
    farbIds.forEach(function (id) { sp.append(FARBFILTER, 'gid://shopify/TaxonomyValue/' + id); });
    raumIds.forEach(function (id) { sp.append(RAUMFILTER, 'gid://shopify/Metaobject/' + id); });
    return sp.toString();
  }

  // Weitere Datenquellen: seit 2026-12-07 die Seiten 2 ff. derselben Kollektion (JAB und
  // Vorwerk stehen jetzt in teppich-nach-mass, zusammen mehr als 100 Teppiche).
  // data-tp-rechner-zusatz traegt ihre Datenadressen (dieselbe Ansicht teppiche-rechner),
  // durch Komma getrennt. Faellt eine aus, rechnet die Liste ohne sie weiter.
  function zusatzQuellen(datenEl) {
    return String(datenEl.getAttribute('data-tp-rechner-zusatz') || '').split(',').filter(Boolean);
  }
  function textHolen(url) {
    return fetch(url, { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    });
  }
  function mitFilter(url, filter) {
    return filter ? url + (url.indexOf('?') < 0 ? '?' : '&') + filter : url;
  }
  // Teppiche der Zusatzquellen an die Hauptdaten haengen (je Produkt einmal).
  function zusammenfuehren(daten, zusatzTexte) {
    var ids = {};
    daten.teppiche.forEach(function (t) { if (t) ids[t.id] = true; });
    var dazu = [];
    var gesamt = Number(daten.gesamt) || 0;
    zusatzTexte.forEach(function (text) {
      if (!text) return;
      var z;
      try { z = datenLesen(text); } catch (e) { return; }
      // Seiten derselben Kollektion tragen dieselbe Gesamtzahl: nicht addieren.
      gesamt = Math.max(gesamt, Number(z.gesamt) || 0);
      z.teppiche.forEach(function (t) {
        if (!t || ids[t.id]) return;
        ids[t.id] = true;
        dazu.push(t);
      });
    });
    var liste = daten.teppiche.filter(Boolean).concat(dazu);
    liste.push(null);
    daten.teppiche = liste;
    daten.gesamt = gesamt;
    return daten;
  }
  function zusatzHolen(urls, filter) {
    return Promise.all(urls.map(function (u) {
      return textHolen(mitFilter(u, filter)).catch(function () { return null; });
    }));
  }

  function hatSeitenFilter(suche) {
    var ja = false;
    new URLSearchParams(suche || '').forEach(function (_, name) { if (name.indexOf('filter.') === 0) ja = true; });
    return ja;
  }

  function init(root) {
    if (root.getAttribute('data-tp-rechner-bereit')) return true;
    var M = window.TPMass;
    var datenEl = root.querySelector('[data-tp-rechner-daten]');
    if (!M || !datenEl) return;
    var daten;
    try { daten = datenLesen(datenEl.textContent); } catch (e) { return false; }
    var teppiche = (daten.teppiche || []).filter(Boolean);
    if (!teppiche.length) {
      // Diese Kategorie zeigt alle Qualitaeten in Gruppen statt auf Rasterseiten.
      // Alte direkte ?page=2-Links waehlen dennoch die leere zweite Seite aller
      // 100er-Paginationsbloecke. Nur dann zur gefuellten Seite zurueckkehren;
      // andere Filter, Sortierung und das Fragment bleiben im URL-Objekt erhalten.
      var ziel = new URL(window.location.href);
      if (Number(ziel.searchParams.get('page')) > 1 && Number(daten.gesamt) > 0) {
        ziel.searchParams.delete('page');
        window.location.replace(ziel.toString());
      }
      return;
    }
    var form = root.querySelector('[data-tp-rechner]');
    var inW = root.querySelector('[data-tp-rechner-breite]');
    var inL = root.querySelector('[data-tp-rechner-laenge]');
    var fehler = root.querySelector('[data-tp-rechner-fehler]');
    var ergebnis = root.querySelector('[data-tp-rechner-ergebnis]');
    var liste = root.querySelector('[data-tp-rechner-liste]');
    var zusammenfassung = root.querySelector('[data-tp-rechner-summe]');
    var status = root.querySelector('[data-tp-rechner-status]');
    var loeschen = root.querySelectorAll('[data-tp-rechner-loeschen]');
    var mehrListe = root.querySelector('[data-tp-rechner-mehr]');
    var plus = root.querySelector('[data-tp-rechner-plus]');
    if (!form || !inW || !inL || !ergebnis || !liste) return;
    var quelle = datenEl.getAttribute('data-tp-rechner-quelle') || '';
    var cache = {};
    var lauf = 0;
    var aktuell = null; // zuletzt gerechnete Masse { masse, hinweis }

    function fehlerZeigen(text) {
      fehler.textContent = text || '';
      fehler.hidden = !text;
    }

    // Fehler am Feld: das Massepaar mit dem Fehler markieren, auf die Fehlerzeile
    // verweisen und den Fokus dorthin setzen (Vorlage Einfass-Konfigurator).
    var markiert = [];
    function felderMarkieren(felder) {
      markiert.forEach(function (f) {
        f.removeAttribute('aria-invalid');
        if (f.getAttribute('aria-describedby') === fehler.id) f.removeAttribute('aria-describedby');
      });
      markiert = (felder || []).filter(Boolean);
      if (!markiert.length) return;
      if (!fehler.id) fehler.id = 'tp-rechner-fehler-' + Math.random().toString(36).slice(2, 8);
      markiert.forEach(function (f) {
        f.setAttribute('aria-invalid', 'true');
        if (!f.getAttribute('aria-describedby')) f.setAttribute('aria-describedby', fehler.id);
      });
      markiert[0].focus();
    }

    function ergebnisVerbergen() {
      lauf++;
      aktuell = null;
      ergebnis.hidden = true;
      if (status) status.textContent = '';
      document.documentElement.classList.remove('tp-rechner-aktiv');
    }

    // ---- Schnellauswahl Farbrichtung und Art (Auswahlfelder im Formular) ----
    function gewaehlt(name) {
      var feld = root.querySelector('[data-tp-rechner-wahl="' + name + '"]');
      return feld ? feld.options[feld.selectedIndex] || null : null;
    }
    function farbIds() {
      var r = gewaehlt('farbe');
      var ids = r ? String(r.getAttribute('data-tp-farben') || '') : '';
      return ids ? ids.split(',').filter(Boolean) : [];
    }
    function raumIds() {
      var r = gewaehlt('raum');
      var ids = r ? String(r.getAttribute('data-tp-raeume') || '') : '';
      return ids ? ids.split(',').filter(Boolean) : [];
    }
    function artWahl() {
      var r = gewaehlt('art');
      return r ? String(r.value || '') : '';
    }
    function auswahlAktiv() {
      return !!(farbIds().length || raumIds().length || artWahl() || hatSeitenFilter(window.location.search));
    }

    // ---- Weitere Masse ----
    var MAX_MASSE = 5;
    function zusatzZeilen() { return mehrListe ? mehrListe.querySelectorAll('[data-tp-rechner-zusatz]') : []; }
    function plusAktualisieren() {
      var n = zusatzZeilen().length;
      if (plus) plus.hidden = n + 1 >= MAX_MASSE;
      form.classList[n ? 'add' : 'remove']('tp-tep-rechner--mehrere');
      Array.prototype.forEach.call(zusatzZeilen(), function (z, i) {
        var nr = i + 2;
        z.setAttribute('aria-label', 'Maß ' + nr);
        var weg = z.querySelector('[data-tp-rechner-weg]');
        if (weg) weg.setAttribute('aria-label', 'Maß ' + nr + ' entfernen');
      });
    }
    function zusatzFeld(art, text) {
      var label = el('label', 'tp-tep-rechner__feld');
      label.appendChild(el('span', 'tp-tep-sr', text));
      var input = el('input');
      input.type = 'text';
      input.setAttribute('inputmode', 'numeric');
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('placeholder', text);
      input.setAttribute('data-tp-zusatz-' + art, '');
      label.appendChild(input);
      return { label: label, input: input };
    }
    function zusatzAnlegen(w, l) {
      if (!mehrListe || zusatzZeilen().length + 1 >= MAX_MASSE) return null;
      var zeile = el('div', 'tp-tep-rechner__zeile tp-tep-rechner__zeile--mehr');
      zeile.setAttribute('role', 'group');
      zeile.setAttribute('data-tp-rechner-zusatz', '');
      var b = zusatzFeld('breite', 'Breite');
      var mal = el('span', 'tp-tep-rechner__mal', '×');
      mal.setAttribute('aria-hidden', 'true');
      var lg = zusatzFeld('laenge', 'Länge');
      var weg = el('button', 'tp-tep-rechner__weg', '×');
      weg.type = 'button';
      weg.setAttribute('data-tp-rechner-weg', '');
      weg.addEventListener('click', function () {
        var naechste = zeile.nextSibling || null;
        mehrListe.removeChild(zeile);
        plusAktualisieren();
        var fokus = naechste && naechste.querySelector ? naechste.querySelector('input') : null;
        (fokus || (plus && !plus.hidden ? plus : inW)).focus();
        if (aktuell && form.requestSubmit) form.requestSubmit();
      });
      if (w) b.input.value = w;
      if (l) lg.input.value = l;
      zeile.appendChild(b.label);
      zeile.appendChild(mal);
      zeile.appendChild(lg.label);
      zeile.appendChild(weg);
      mehrListe.appendChild(zeile);
      plusAktualisieren();
      return b.input;
    }
    function zusatzLeeren() {
      Array.prototype.forEach.call(zusatzZeilen(), function (z) { mehrListe.removeChild(z); });
      plusAktualisieren();
    }

    function zuruecksetzen() {
      inW.value = '';
      inL.value = '';
      zusatzLeeren();
      fehlerZeigen('');
      speichern([]);
      ergebnisVerbergen();
      while (liste.firstChild) liste.removeChild(liste.firstChild);
    }

    // Alle Masse lesen: erstes Mass wie bisher, weitere nur, wenn eine Seite ausgefuellt ist.
    function masseLesen() {
      var erstes = massPruefen(inW, inL);
      if (erstes.fehler) return { fehler: erstes.fehler, felder: [inW, inL] };
      var masse = [{ w: erstes.w, l: erstes.l }];
      var hinweise = erstes.hinweis ? [erstes.hinweis] : [];
      var dezimal = erstes.dezimal;
      var zeilen = zusatzZeilen();
      for (var i = 0; i < zeilen.length; i++) {
        var zb = zeilen[i].querySelector('[data-tp-zusatz-breite]');
        var zl = zeilen[i].querySelector('[data-tp-zusatz-laenge]');
        if (!String(zb.value || '').trim() && !String(zl.value || '').trim()) continue;
        var m = massPruefen(zb, zl);
        if (m.fehler) return { fehler: 'Maß ' + (i + 2) + ': ' + m.fehler, felder: [zb, zl] };
        if (m.dezimal) { zb.value = String(m.w); zl.value = String(m.l); }
        if (m.hinweis) hinweise.push(m.hinweis);
        masse.push({ w: m.w, l: m.l });
      }
      return { masse: masse, dezimal: dezimal, erstes: erstes, hinweis: hinweise.join('; ') };
    }

    function preisZeile(r) {
      var preis = el('span', 'tp-tep-rechner__preis');
      preis.appendChild(el('span', 'tp-tep-rechner__ab', 'ab'));
      preis.appendChild(el('span', 'tp-tep-rechner__betrag', euro(r.summe)));
      if (r.alt > 0) {
        var s = el('s', 'tp-tep-rechner__alt', euro(r.alt));
        s.setAttribute('aria-label', 'statt ' + euro(r.alt));
        preis.appendChild(s);
      }
      return preis;
    }

    // Bei mehreren Massen geht die ganze Liste als ?masse=350x350,250x280 mit: der
    // Konfigurator (assets/tp-einfass-konfigurator.js) zeigt sie als "Ihre Maße" und traegt
    // nach jedem Warenkorb das naechste ein. breite/laenge = das Mass, das zuerst im Feld steht.
    function produktUrl(t, variante, w, l, masse) {
      var url = t.url + (t.url.indexOf('?') < 0 ? '?' : '&');
      if (variante) url += 'variant=' + encodeURIComponent(variante) + '&';
      url += 'breite=' + w + '&laenge=' + l;
      if (masse && masse.length > 1) url += '&masse=' + masse.map(function (m) { return m.w + 'x' + m.l; }).join(',');
      return url;
    }

    function karte(t, r, masse) {
      var w = masse[0].w;
      var l = masse[0].l;
      var mehrere = masse.length > 1;
      var li = el('li', 'tp-tep-rechner__karte' + (r.passt ? '' : ' tp-tep-rechner__karte--passt-nicht'));
      var a = el('a', 'tp-tep-rechner__link');
      a.href = produktUrl(t, r.passt ? r.variante : null, w, l, masse);
      var bild = el('span', 'tp-tep-rechner__bild');
      if (t.bild) {
        var img = el('img');
        img.src = t.bild;
        img.alt = '';
        img.loading = 'lazy';
        img.width = 600;
        img.height = 600;
        bild.appendChild(img);
      }
      a.appendChild(bild);
      var text = el('span', 'tp-tep-rechner__text');
      text.appendChild(el('span', 'tp-tep-rechner__titel', t.titel));
      if (t.qualitaet) text.appendChild(el('span', 'tp-tep-rechner__qualitaet', t.qualitaet));
      // Pauschale nur nennen, wo preisFuer sie rechnet (Daten "pauschale_ja").
      var kante = t.art === 'ketteln' ? 'inkl. Kettelung' : t.art === 'fertig' && t.pauschale_ja === true ? 'inkl. Einfassung und Pauschale' : 'inkl. Einfassung';
      if (r.passt) {
        text.appendChild(preisZeile(r));
        text.appendChild(el('span', 'tp-tep-rechner__grund',
          (mehrere ? masse.length + ' Teppiche zusammen, ' : w + ' × ' + l + ' cm, ') + kante +
          (r.mindest ? ' · Mindestpreis' : '')));
      } else if (r.grund === 'mass') {
        text.appendChild(el('span', 'tp-tep-rechner__grund',
          r.maxKurz > 0 && r.maxLang > 0 ? 'Nur bis ' + r.maxKurz + ' × ' + r.maxLang + ' cm' : 'Dieses Maß ist hier nicht möglich'));
      } else if (r.grund === 'rolle') {
        text.appendChild(el('span', 'tp-tep-rechner__grund', 'Restrolle reicht nicht für alle Maße'));
      } else if (r.grund === 'farbe') {
        text.appendChild(el('span', 'tp-tep-rechner__grund', 'Nicht alle Maße in einer Farbe'));
      } else {
        text.appendChild(el('span', 'tp-tep-rechner__grund', 'Preis im Konfigurator'));
      }
      a.appendChild(text);
      li.appendChild(a);
      // Je Mass ein eigener Link: die Produktseite konfiguriert einen Teppich je Warenkorbzeile.
      if (mehrere && r.passt && r.teile) {
        var ul = el('ul', 'tp-tep-rechner__teile');
        ul.setAttribute('role', 'list');
        r.teile.forEach(function (teil) {
          var tli = el('li');
          var ta = el('a', 'tp-tep-rechner__teil');
          ta.href = produktUrl(t, r.variante, teil.w, teil.l, masse);
          ta.appendChild(el('span', null, teil.w + ' × ' + teil.l + ' cm'));
          ta.appendChild(el('span', 'tp-tep-rechner__teil-preis', euro(teil.summe)));
          tli.appendChild(ta);
          ul.appendChild(tli);
        });
        li.appendChild(ul);
      }
      return li;
    }

    function anwenden(bestand, masse, scrollen, hinweis) {
      var art = artWahl();
      var auswahl = bestand.filter(function (t) { return passtArt(t, art); });
      var passend = [];
      var andere = [];
      auswahl.forEach(function (t) {
        var r = preisFuerMasse(M, t, daten.kettel, masse, daten.pauschale, daten.service_promille);
        (r.passt ? passend : andere).push({ t: t, r: r });
      });
      passend.sort(function (a, b) { return a.r.summe - b.r.summe; });
      while (liste.firstChild) liste.removeChild(liste.firstChild);
      passend.concat(andere).forEach(function (x) { liste.appendChild(karte(x.t, x.r, masse)); });

      if (zusammenfassung) {
        var mt = masstext(masse) + (hinweis ? ' (' + hinweis + ')' : '');
        var ihre = auswahlAktiv() ? ' Ihrer Auswahl' : '';
        var text;
        if (!auswahl.length) text = 'Keine Qualität passt zu Ihrer Auswahl. Wählen Sie bei Farbe, Art oder Raum „Alle“.';
        else if (masse.length > 1) text = passend.length
          ? passend.length + ' von ' + auswahl.length + ' Qualitäten' + ihre + ' gibt es in allen ' + masse.length + ' Maßen (' + mt + ') – zusammen ab ' + euro(passend[0].r.summe) + ', günstigste zuerst.'
          : 'Für alle ' + masse.length + ' Maße (' + mt + ') passt keine Qualität' + ihre + '. Probieren Sie kleinere Maße oder rufen Sie uns an.';
        else text = passend.length
          ? passend.length + ' von ' + auswahl.length + ' Qualitäten' + ihre + ' gibt es in ' + mt + ' – ab ' + euro(passend[0].r.summe) + ', günstigste zuerst.'
          : 'Für ' + mt + ' passt keine Qualität' + ihre + '. Probieren Sie ein kleineres Maß oder rufen Sie uns an.';
        zusammenfassung.textContent = text;
        if (status) status.textContent = text;
      }
      // Querverweise auf JAB, Vorwerk und Sisal mit Bordüre (snippets/tp-mass-querverweise)
      // nehmen das (erste) Mass mit; die Zielkollektion gibt es an die Produktseite weiter.
      ergebnis.querySelectorAll('[data-tp-mass-link]').forEach(function (link) {
        var basis = link.getAttribute('data-tp-mass-link');
        link.href = basis + (basis.indexOf('?') < 0 ? '?' : '&') + 'breite=' + masse[0].w + '&laenge=' + masse[0].l;
      });
      ergebnis.hidden = false;
      document.documentElement.classList.add('tp-rechner-aktiv');
      speichern(masse);
      if (scrollen) {
        var reduziert = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var ziel = ergebnis.getAttribute('data-tp-rechner-scrollziel') && document.querySelector(ergebnis.getAttribute('data-tp-rechner-scrollziel'));
        (ziel || ergebnis).scrollIntoView({ behavior: reduziert ? 'auto' : 'smooth', block: 'start' });
      }
    }

    // Mit Filter (Leiste oder Farbrichtung) kommen die Daten gefiltert von Shopify
    // (dieselbe Ansicht mit ?filter.…), sonst gilt der schon geladene Bestand.
    // Zusatzquellen sind seit 2026-12-07 weitere Seiten derselben Kollektion, die
    // Filter gelten dort also genauso.
    function holen(filter) {
      if (!cache[filter]) {
        var zusatz = zusatzQuellen(datenEl);
        cache[filter] = Promise.all([textHolen(mitFilter(quelle, filter)), zusatzHolen(zusatz, filter)])
          .then(function (texte) { return zusammenfuehren(datenLesen(texte[0]), texte[1]).teppiche.filter(Boolean); })
          .catch(function (e) { delete cache[filter]; throw e; });
      }
      return cache[filter];
    }

    function rechnen(masse, scrollen, hinweis) {
      var nr = ++lauf;
      aktuell = { masse: masse, hinweis: hinweis };
      var filter = anfrageFilter(window.location.search, farbIds(), raumIds());
      if (!filter) { anwenden(teppiche, masse, scrollen, hinweis); return; }
      root.setAttribute('aria-busy', 'true');
      holen(filter).then(function (bestand) {
        if (nr !== lauf) return;
        root.removeAttribute('aria-busy');
        anwenden(bestand, masse, scrollen, hinweis);
      }).catch(function () {
        if (nr !== lauf) return;
        root.removeAttribute('aria-busy');
        ergebnisVerbergen();
        fehlerZeigen('Die Preise konnten gerade nicht geladen werden. Bitte gleich noch einmal versuchen.');
      });
    }

    function neuRechnen() {
      if (aktuell) rechnen(aktuell.masse, false, aktuell.hinweis);
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var gelesen = masseLesen();
      fehlerZeigen(gelesen.fehler);
      felderMarkieren(gelesen.fehler ? gelesen.felder : null);
      if (gelesen.fehler) {
        // Das alte Ergebnis nicht neben der Fehlermeldung stehen lassen: es nannte
        // weiter das vorige Mass (Rundgang 2026-10-26). Das Raster kommt zurueck.
        ergebnisVerbergen();
        return;
      }
      // Im Feld steht danach das Mass, mit dem gerechnet wird (wie auf der Produktseite).
      if (gelesen.dezimal) {
        inW.value = String(gelesen.erstes.w);
        inL.value = String(gelesen.erstes.l);
      }
      rechnen(gelesen.masse, true, gelesen.hinweis);
    });
    if (plus) {
      plus.addEventListener('click', function () {
        var neu = zusatzAnlegen();
        if (neu) neu.focus();
      });
    }
    // Schnellauswahl: steht schon ein Ergebnis, gilt die Wahl sofort.
    root.querySelectorAll('[data-tp-rechner-wahl]').forEach(function (r) {
      r.addEventListener('change', function () {
        auswahlSpeichern();
        neuRechnen();
      });
    });
    // "oder alle Qualitaeten ansehen": Mass verwerfen, der Link springt dann zum normalen Raster.
    root.querySelectorAll('[data-tp-rechner-alle]').forEach(function (link) {
      link.addEventListener('click', function () { zuruecksetzen(); });
    });
    loeschen.forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        zuruecksetzen();
        inW.focus();
      });
    });
    // Filterleiste (Horizon, main-collection): neue Filter gelten auch fuer die Mass-Liste.
    document.addEventListener('filter:update', function () { neuRechnen(); });
    if (window.addEventListener) window.addEventListener('popstate', function () { neuRechnen(); });

    function auswahlSpeichern() {
      try {
        sessionStorage.setItem(SPEICHER_WAHL, JSON.stringify({ farbe: (gewaehlt('farbe') || {}).value || '', art: artWahl(), raum: (gewaehlt('raum') || {}).value || '' }));
      } catch (e) { /* ohne Speicher geht es auch */ }
    }
    function auswahlLesen() {
      try {
        var s = JSON.parse(sessionStorage.getItem(SPEICHER_WAHL) || 'null');
        if (!s) return;
        ['farbe', 'art', 'raum'].forEach(function (name) {
          if (!s[name]) return;
          var feld = root.querySelector('[data-tp-rechner-wahl="' + name + '"]');
          if (!feld) return;
          var i = Array.prototype.findIndex.call(feld.options, function (o) { return o.value === s[name]; });
          if (i > -1) feld.selectedIndex = i;
        });
      } catch (e) { /* ohne Speicher geht es auch */ }
    }

    // Arten ohne Treffer entfernen (nie ein Filter ins Leere). Nicht nur hidden:
    // Safari zeigt ausgeblendete option-Elemente trotzdem an.
    var artFeld = root.querySelector('[data-tp-rechner-wahl="art"]');
    Array.prototype.slice.call(artFeld ? artFeld.options : []).forEach(function (o) {
      if (o.value && !teppiche.some(function (t) { return passtArt(t, o.value); })) artFeld.removeChild(o);
    });

    // Ergebnis direkt unter die Filterleiste der Seite (main-collection) setzen: so stehen
    // Filter und Liste zusammen. Ohne Filterleiste bleibt es im Einstieg.
    var raster = document.querySelector('results-list');
    var rasterSektion = raster && raster.closest('.shopify-section');
    if (rasterSektion && rasterSektion.parentNode) {
      var ablage = document.createElement('div');
      ablage.className = 'tp-tep tp-tep-rechner__ablage';
      rasterSektion.parentNode.insertBefore(ablage, rasterSektion.nextSibling);
      ablage.appendChild(ergebnis);
      if (rasterSektion.id) ergebnis.setAttribute('data-tp-rechner-scrollziel', '#' + rasterSektion.id);
    }

    // Zurueck vom Produkt: das zuletzt gerechnete Mass steht wieder da.
    // Auch eine erst teilweise eingegebene oder wieder geloeschte Eingabe gehoert
    // dem Kunden. Ein spaeter Fetch darf sie nicht durch den Speicher ersetzen.
    var bearbeitet = root.getAttribute('data-tp-rechner-bearbeitet') || inW.value || inL.value;
    var ausAdresse = bearbeitet ? null : lesenAusAdresse(window.location.search);
    var alt = bearbeitet ? null : (ausAdresse || lesenGespeichert());
    if (!bearbeitet) auswahlLesen();
    if (alt) {
      inW.value = alt.w;
      inL.value = alt.l;
      var masse = [{ w: alt.w, l: alt.l }];
      if (!ausAdresse && Array.isArray(alt.mehr)) {
        alt.mehr.forEach(function (m) {
          if (zusatzAnlegen(m.w, m.l)) masse.push({ w: m.w, l: m.l });
        });
      }
      rechnen(masse, !!ausAdresse);
    }
    if (ausAdresse) adresseBereinigen();
    plusAktualisieren();
    root.setAttribute('data-tp-rechner-bereit', '1');
    return true;
  }

  // Daten nachladen (data-tp-rechner-quelle): Inline im Hero kosteten sie die ganze Seite
  // je Teppich rund 5 ms Renderzeit. Wer vorher schon rechnet, wird nach dem Laden bedient.
  // Eine ?page=-Angabe geht mit, damit der Ruecksprung alter ?page=2-Links (init) weiter greift.
  function laden(root, abgeschickt) {
    var datenEl = root.querySelector('[data-tp-rechner-daten]');
    var quelle = datenEl && datenEl.getAttribute('data-tp-rechner-quelle');
    if (!quelle || datenEl.textContent.trim()) { init(root); return; }
    if (root.getAttribute('data-tp-rechner-laedt')) return;
    root.setAttribute('data-tp-rechner-laedt', '1');
    var form = root.querySelector('[data-tp-rechner]');
    if (form && !root.getAttribute('data-tp-rechner-beobachtet')) {
      root.setAttribute('data-tp-rechner-beobachtet', '1');
      form.addEventListener('input', function () { root.setAttribute('data-tp-rechner-bearbeitet', '1'); });
    }
    var wartet = !!abgeschickt;
    function frueh(e) { e.preventDefault(); wartet = true; }
    if (form) form.addEventListener('submit', frueh);
    // Seit 2026-12-07 zeigt die Seite ein normales Raster mit 24 Teppichen je Seite
    // (?page=2 ist dort eine echte Seite). Die Rechnerdaten lesen deshalb immer ab
    // Seite 1 ihrer eigenen 100er-Bloecke; die weiteren Bloecke sind die Zusatzquellen.
    var zusatz = zusatzQuellen(datenEl);
    Promise.all([textHolen(quelle), zusatzHolen(zusatz, '')])
      .then(function (texte) {
        var text = texte[0];
        var daten = datenLesen(text);
        if (texte[1].some(Boolean)) text = JSON.stringify(zusammenfuehren(daten, texte[1]));
        datenEl.textContent = text;
        if (!init(root)) throw new Error('Rechner nicht bereit');
        if (form) form.removeEventListener('submit', frueh);
        if (wartet && form) {
          if (form.requestSubmit) form.requestSubmit();
          else form.dispatchEvent(new Event('submit', { cancelable: true }));
        }
      })
      .catch(function () {
        // Kein stilles Neuladen der Seite per Formular: Hinweis zeigen, naechster Versuch beim Absenden.
        root.removeAttribute('data-tp-rechner-laedt');
        datenEl.textContent = '';
        if (form) {
          form.removeEventListener('submit', frueh);
          form.addEventListener('submit', function erneut(e) {
            e.preventDefault();
            form.removeEventListener('submit', erneut);
            laden(root, true);
          });
        }
        if (wartet) wartetNachFehler(root);
      });
  }

  function wartetNachFehler(root) {
    var fehler = root.querySelector('[data-tp-rechner-fehler]');
    if (!fehler || root.getAttribute('data-tp-rechner-bereit')) return;
    fehler.textContent = 'Die Preise konnten gerade nicht geladen werden. Bitte gleich noch einmal versuchen.';
    fehler.hidden = false;
  }

  function alle() { document.querySelectorAll('[data-tp-rechner-root]').forEach(function (r) { laden(r); }); }
  // Preisdaten (147 KB) erst nach dem Laden holen, damit sie das Heldenbild nicht bremsen;
  // wer vorher ins Formular greift, loest das Laden sofort aus (laden ist idempotent).
  function spaeter() {
    document.querySelectorAll('[data-tp-rechner-root]').forEach(function (r) {
      var f = r.querySelector('[data-tp-rechner]');
      if (f) f.addEventListener('submit', function (e) { if (!r.getAttribute('data-tp-rechner-laedt') && !r.getAttribute('data-tp-rechner-bereit')) { e.preventDefault(); laden(r, true); } }, { once: true });
      ['pointerdown', 'focusin', 'keydown'].forEach(function (t) {
        r.addEventListener(t, function () { laden(r); }, { capture: true, once: true });
      });
    });
    if (document.readyState === 'complete') setTimeout(alle, 0);
    else window.addEventListener('load', function () { setTimeout(alle, 0); }, { once: true });
  }
  // Filterleiste (main-collection): mit aktivem Filter zeigt die Seite das gefilterte Raster
  // statt der Gruppenreihen (assets/tp-mass-finder.css). Den Anfangszustand setzt
  // sections/tp-teppiche-hero.liquid schon beim Rendern, hier folgen Aenderungen ohne Neuladen.
  function filterKlasse(suche) {
    if (!document.querySelector('[data-tp-rechner-root]')) return;
    var html = document.documentElement;
    if (hatSeitenFilter(suche)) html.classList.add('tp-filter-aktiv');
    else html.classList.remove('tp-filter-aktiv');
  }
  document.addEventListener('filter:update', function (e) {
    var q = e && e.detail && e.detail.queryParams;
    filterKlasse(q ? '?' + q.toString() : window.location.search);
  });
  if (window.addEventListener) window.addEventListener('popstate', function () { filterKlasse(window.location.search); });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', spaeter);
  else spaeter();
  document.addEventListener('shopify:section:load', alle);
})();
