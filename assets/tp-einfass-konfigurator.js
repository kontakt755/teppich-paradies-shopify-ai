/*
  Bedienung und Vorschau fuer blocks/tp-einfass-konfigurator.liquid.
  Gerechnet wird ausschliesslich mit window.TPMass
  (assets/tp-masstepich-rechnung.js). Fail closed: fehlen Daten, Rechenkern
  oder eine gueltige Variante, bleibt der Warenkorb-Knopf verborgen.
*/
(function () {
  'use strict';

  // Variante aus Horizons variant:update fuer dieses Produkt: ihre ID, oder
  // 'keine', wenn es die gewaehlte Kombination nicht gibt. Meldungen ohne
  // oder mit fremder Produkt-ID aendern nichts (bisher bleibt). Gleiche Regel
  // wie TPLaengenZuschnitt.variantVonHorizon (dort getestet).
  function variantVonHorizon(e, produktId, bisher) {
    var det = e && e.detail;
    var pid = det && det.data ? det.data.productId : null;
    if (!pid || !produktId || String(pid) !== String(produktId)) return bisher;
    return det.resource && det.resource.id ? String(det.resource.id) : 'keine';
  }

  var ART = { cover: 'Cover', ketteln: 'Gekettelt', einfassband: 'Einfassband', paspelband: 'Paspelband', fertig: 'Fertig eingefasst', raummass: 'Raummaß' };
  // Vergroesserung in der Kantenlupe und Rand, damit die Kachel auch die
  // aussen liegende Cover-Kontur (stroke-width 9) noch mit abdeckt.
  var LUPE_ZOOM = 3.4;
  var MUSTER_RAND = 12;
  /*
    Produktfotos zeigen den Belag nicht randlos: sie haben weissen Hintergrund,
    einen Schlagschatten und oft die sichtbare Kante des fotografierten Stuecks.
    Voll eingepasst entsteht daraus ein Teppich im Teppich - der fremde Rahmen
    laeuft mitten durch die Flaeche des Kunden. Deshalb wird nur die Mitte des
    Fotos genommen: das Bild wird ueber die Flaeche hinaus vergroessert und
    zentriert, der Rand faellt heraus. Uebrig bleibt reines Material.
  */
  var MATERIAL_ZOOM = 1.9;
  var KANTE = {
    cover: 'Kante umgeschlagen, mit Vlies',
    ketteln: 'Garn Ton in Ton',
    einfassband: 'ca. 3 cm breit',
    paspelband: 'ca. 1 cm breit',
    fertig: 'vom Hersteller eingefasst',
    raummass: 'ohne Einfassung'
  };
  // Formen, die die Festpreis-Zeile kennt (apps/tp-festpreis/src/festpreis.mjs, FORMEN).
  var FESTPREIS_FORMEN = ['rechteck', 'rund', 'oval', 'oval-gerade', 'halbrund', 'viertelkreis', 'abgerundete-ecken', 'dreieck', 'sechseck', 'achteck'];
  var FORM = { rechteck: 'Rechteck', rund: 'Rund', oval: 'Oval', 'oval-gerade': 'Oval mit geraden Seiten', halbrund: 'Halbrund', viertelkreis: 'Viertelkreis', 'abgerundete-ecken': 'Abgerundete Ecken', dreieck: 'Dreieck', sechseck: 'Sechseck', achteck: 'Achteck', organisch: 'Organische Form', schablone: 'Schablone', skizze: 'Skizze' };
  // Formen, die es nur auf Anfrage gibt, mit eigenem Text.
  var ANFRAGE = {
    organisch: {
      titel: 'Teppich in organischer Form', wort: 'Skizze',
      text: 'Schicken Sie uns eine Skizze oder ein Foto mit den wichtigsten Maßen. Wir melden uns mit einem Angebot.'
    },
    schablone: {
      titel: 'Teppich nach Schablone', wort: 'Schablone',
      text: 'Schicken Sie uns ein Foto Ihrer Schablone mit den wichtigsten Maßen. Wir melden uns mit einem Angebot.'
    },
    skizze: {
      titel: 'Teppich nach Skizze', wort: 'Skizze',
      text: 'Zeichnen Sie die Form mit Maßen auf und schicken Sie uns ein Foto. Wir melden uns mit einem Angebot.'
    }
  };
  // Beschriftung des ersten Felds und was bei einer Form ":Anfrage" zu nennen ist,
  // je Eingabeart (TPMass.eingabe).
  var MASSWORT = { seiten: 'Breite', durchmesser: 'Durchmesser', radius: 'Radius', breite: 'Breite' };
  var ANFRAGE_MASSE = { seiten: 'Breite und Länge', durchmesser: 'den Durchmesser', radius: 'den Radius', breite: 'die Breite der geraden Seite' };
  // Formen mit nur einem Durchmesser: Anzeige "Ø d", nur eine Masslinie.
  var DURCHMESSER = { rund: true, sechseck: true, achteck: true };
  // Raumansicht: Rundungen per border-radius, gerade Schraegen per clip-path.
  var RAUM_RADIUS = { rund: '50%', oval: '50%', 'oval-gerade': '999px', halbrund: '50% 50% 0 0 / 100% 100% 0 0', viertelkreis: '0 100% 0 0' };
  var RAUM_SCHNITT = {
    dreieck: 'polygon(0 0, 0 100%, 100% 100%)',
    sechseck: 'polygon(100% 50%, 75% 93.3%, 25% 93.3%, 0 50%, 25% 6.7%, 75% 6.7%)',
    achteck: 'polygon(29.3% 0, 70.7% 0, 100% 29.3%, 100% 70.7%, 70.7% 100%, 29.3% 100%, 0 70.7%, 0 29.3%)'
  };

  // Mass fuer Anzeige ohne "cm": "Ø 200", "Radius 150", "200 × 300".
  function massAnzeige(f, w, l) {
    if (DURCHMESSER[f]) return 'Ø ' + w;
    if (f === 'viertelkreis') return 'Radius ' + w;
    return w + ' × ' + l;
  }

  // Angaben fuer den Anfrageweg; null, wenn die Form einen Preis hat.
  function anfrageDaten(f, liste, M) {
    if (ANFRAGE[f]) return ANFRAGE[f];
    if (!FORM[f] || liste.indexOf(f) < 0) return null;
    return {
      titel: 'Teppich auf Anfrage: ' + FORM[f], wort: null,
      text: 'Nennen Sie uns ' + ANFRAGE_MASSE[M.eingabe(f)] + '. Wir melden uns mit einem Angebot.'
    };
  }
  // Beliebte Groessen als Abkuerzung - nur, was in die Grenzen des Produkts passt.
  var GROESSEN = {
    eckig: [[160, 230], [200, 300], [250, 350], [300, 400]],
    matte: [[40, 60], [50, 80], [60, 90], [60, 100], [100, 150]],
    rund: [160, 200, 240]
  };
  var BAND_CM = { einfassband: 3, paspelband: 1 };
  var BEISPIEL = { w: 200, l: 300 };
  // Kaufweg (Inhaber 2026-12-04): Das Einstiegsmass steht schon in den Feldern,
  // damit Preis, Lieferzeit und Kaufknopf sofort da sind. Es ist dasselbe Mass,
  // fuer das der ab-Preis im Seitenkopf gilt (snippets/tp-teppich-ab-preis):
  // Teppich 80 x 150 cm, Matte 60 x 90 cm.
  var VORBELEGUNG = { teppich: { w: 80, l: 150 }, matte: { w: 60, l: 90 } };
  // Meter statt Zentimeter eingegeben ("2,5") oder das Komma vom Feld verschluckt.
  var METER_HINWEIS = 'Bitte in Zentimetern ohne Komma eingeben, zum Beispiel 250 für 2,50 m.';
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var zaehler = 0;

  // Shopify nennt bei 422 den Grund (Menge, Bestand); sonst bleibt es bei "erneut versuchen".
  // Nur Fokus: Schliesst der Kunde das Warenkorb-Fenster (Escape, Knopf), geht der Fokus
  // zurueck auf den Kaufknopf; sonst landet er auf dem Seitenanfang. Ist der Knopf noch
  // gesperrt (Bestaetigung laeuft), wartet das Skript bis er wieder frei ist.
  function fokusNachWarenkorb(fenster, knopf) {
    if (!fenster || !knopf || typeof fenster.addEventListener !== 'function') return;
    function zurueck() {
      var aktiv = document.activeElement;
      // Noch im geschlossenen Fenster zaehlt als verloren; hat der Kunde schon woanders hin gewechselt, bleibt es dort.
      if (aktiv && aktiv !== document.body && aktiv !== document.documentElement && !fenster.contains(aktiv)) return true;
      if (knopf.disabled) return false;
      knopf.focus();
      return true;
    }
    fenster.addEventListener('dialog:close', function () {
      if (zurueck() || typeof MutationObserver !== 'function') return;
      var beobachter = new MutationObserver(function () { if (zurueck()) { beobachter.disconnect(); clearTimeout(frist); } });
      var frist = setTimeout(function () { beobachter.disconnect(); }, 8000);
      beobachter.observe(knopf, { attributes: true, attributeFilter: ['disabled'] });
    }, { once: true });
  }

  function ablehnung(r) {
    return r.json().catch(function () { return {}; }).then(function (d) {
      var err = new Error('add');
      err.grund = r.status === 422 && d && typeof d.description === 'string' ? d.description : '';
      throw err;
    });
  }
  if (typeof window !== 'undefined') window.TPEinfassAblehnung = ablehnung;
  // Festpreis-Zeile zuerst; lehnt Shopify sie ab (z. B. 422 "Kann Variante nicht
  // finden": ein eben erst angelegter Artikel ist an der Storefront noch nicht
  // kaufbar, Issue 3078), gehen sofort die bisherigen Zeilen in den Warenkorb -
  // der Kunde sieht keinen Fehler, der Preis ist derselbe (die Festpreis-Zeile
  // gilt nur, wenn sie genau den angezeigten Preis traegt). Nur bei einer
  // eindeutigen Ablehnung (4xx): bricht die Verbindung ab oder meldet der Shop
  // einen Serverfehler (5xx, z. B. 502/504), ist offen, ob die Zeile schon
  // liegt - dann kein zweiter Versuch, sonst laege der Teppich doppelt.
  function legenMitRueckfall(senden, festpreis, bisher) {
    if (!festpreis) return senden(bisher).then(function (r) { return { antwort: r, festpreis: false }; });
    return senden(festpreis).then(function (r) {
      if (r.ok) return { antwort: r, festpreis: true };
      if (!(r.status >= 400 && r.status < 500)) return { antwort: r, festpreis: true };
      return senden(bisher).then(function (r2) { return { antwort: r2, festpreis: false }; });
    });
  }
  if (typeof window !== 'undefined') window.TPEinfassLegen = legenMitRueckfall;
  // Festpreis-Artikel vorab anlegen (Issue 3078, Inhaber 2026-12-14): Ein eben
  // angelegter Artikel ist an der Storefront rund 10 s lang nicht kaufbar. Darum
  // fragt der Rechner den Dienst schon, wenn der Kunde sein Mass eingegeben hat
  // und kurz nicht mehr tippt - beim Tipp auf "In den Warenkorb" ist der Artikel
  // dann meist kaufbar und die Antwort liegt schon vor. Jedes Mass nur einmal,
  // hoechstens `max` Masse je Seitenaufruf (jede Anfrage kann einen Artikel anlegen).
  function vorabPlaner(opt) {
    var speicher = {};
    var zahl = 0;
    var uhr = null;
    return {
      // schluessel leer = gerade nichts vorab anzulegen (laufende Wartezeit endet)
      melden: function (schluessel, anfrage) {
        if (uhr !== null) { opt.clearTimeout(uhr); uhr = null; }
        if (!schluessel || speicher[schluessel] || zahl >= opt.max) return;
        uhr = opt.setTimeout(function () {
          uhr = null;
          if (speicher[schluessel] || zahl >= opt.max) return;
          zahl += 1;
          fragen(schluessel, anfrage);
        }, opt.pauseMs);
      },
      // Beim Kauf: Wartezeit beenden und genau eine Anfrage je Mass - die laufende
      // oder fertige Vorab-Anfrage, sonst jetzt eine neue (zaehlt nicht zur Grenze).
      sofort: function (schluessel, anfrage) {
        if (uhr !== null) { opt.clearTimeout(uhr); uhr = null; }
        return speicher[schluessel] || fragen(schluessel, anfrage);
      },
      holen: function (schluessel) { return speicher[schluessel] || null; }
    };
    // Eine leere Antwort (Dienst zu langsam, Fehler) bleibt nicht liegen: der Kauf fragt dann neu.
    function fragen(schluessel, anfrage) {
      var v = opt.frage(anfrage);
      speicher[schluessel] = v;
      v.then(function (r) { if (!r && speicher[schluessel] === v) delete speicher[schluessel]; });
      return v;
    }
  }
  if (typeof window !== 'undefined') window.TPEinfassVorab = vorabPlaner;
  // Antwort oder null nach `ms`: Der Kauf wartet ab dem Tipp hoechstens so lange auf
  // den Dienst, auch wenn die Vorab-Anfrage gerade erst laeuft.
  function mitFrist(versprechen, ms, uhrSetzen) {
    return new Promise(function (fertig) {
      var offen = true;
      var ende = function (r) { if (offen) { offen = false; fertig(r); } };
      uhrSetzen(function () { ende(null); }, ms);
      versprechen.then(ende, function () { ende(null); });
    });
  }
  if (typeof window !== 'undefined') window.TPEinfassFrist = mitFrist;
  // Grund unter dem Knopf; die leere Live-Region steht schon vorher im DOM, damit sie vorgelesen wird.
  function grundFeld(knopf) {
    if (!knopf.parentNode) return null;
    var p = knopf.parentNode.querySelector('[data-add-grund]');
    if (!p) {
      p = document.createElement('p');
      p.className = 'tp-ek__grund';
      p.setAttribute('data-add-grund', '');
      p.setAttribute('role', 'status');
      p.setAttribute('aria-live', 'polite');
      p.hidden = true;
      knopf.insertAdjacentElement('afterend', p);
    }
    return p;
  }
  function grundZeigen(knopf, text) {
    var p = grundFeld(knopf);
    if (!p) return;
    p.textContent = text || '';
    p.hidden = !text;
    // Kam der Klick ueber die Kaufleiste unten, liegt der Hinweis sonst ausserhalb des Bildschirms.
    var lage = p.getBoundingClientRect();
    if (text && (lage.top < 0 || lage.bottom > window.innerHeight)) p.scrollIntoView({ block: 'center' });
  }

  function fmt(n, d) {
    var s = d == null ? 2 : d;
    return Number(n).toLocaleString('de-DE', { minimumFractionDigits: s, maximumFractionDigits: s });
  }
  function euro(cent) { return fmt(cent / 100) + ' €'; }
  // Bandfarben mit Nummer (Farbkarte des Konfektionaers) oder nur mit Namen
  // (Herstellerfarben aus service.bandfarben, z. B. Vorwerk Sand/Anthrazit/Schwarz).
  function bandText(b, trenner) { return [b.nr, b.name].filter(Boolean).join(trenner); }
  function leeren(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function musterFarbeAktualisieren(produktId, variante) {
    document.querySelectorAll('[data-tp-ek-muster]').forEach(function (link) {
      if (String(link.getAttribute('data-tp-ek-muster')) !== String(produktId)) return;
      var index = Number(link.getAttribute('data-tp-ek-muster-farbindex'));
      if (!Number.isInteger(index) || index < 0) return;
      var farbe = variante && Array.isArray(variante.optionen) ? String(variante.optionen[index] || '') : '';
      if (farbe === 'Default Title' || /^opc-/i.test(farbe)) farbe = '';
      var url = new URL(link.href, window.location.href);
      if (farbe) url.searchParams.set('farbe', farbe);
      else url.searchParams.delete('farbe');
      link.href = url.pathname + url.search + url.hash;
    });
  }

  function svgEl(name, attrs, parent) {
    var el = document.createElementNS(SVG_NS, name);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(el);
    return el;
  }

  // Umriss der Form in der Box x/y/pw/ph - dieselbe Form fuer Flaeche, Kante und
  // Zeichnung. eckePx: Eckradius im Zeichnungsmassstab.
  function formElement(f, x, y, pw, ph, attrs, parent, eckePx) {
    function el(name, a) { return svgEl(name, Object.assign(a, attrs), parent); }
    var r = x + pw, u = y + ph, cx = x + pw / 2, cy = y + ph / 2;
    if (f === 'rund') return el('circle', { cx: cx, cy: cy, r: pw / 2 });
    if (f === 'oval') return el('ellipse', { cx: cx, cy: cy, rx: pw / 2, ry: ph / 2 });
    var d = '';
    if (f === 'halbrund') d = 'M' + x + ' ' + u + ' A' + pw / 2 + ' ' + ph + ' 0 0 1 ' + r + ' ' + u + ' Z';
    else if (f === 'viertelkreis') d = 'M' + x + ' ' + u + ' V' + y + ' A' + pw + ' ' + ph + ' 0 0 1 ' + r + ' ' + u + ' Z';
    else if (f === 'dreieck') d = 'M' + x + ' ' + y + ' V' + u + ' H' + r + ' Z';
    else if (f === 'sechseck') {
      // Gleichseitig, der Durchmesser misst von Ecke zu Ecke ueber die volle Breite.
      var h = (pw / 2) * 0.866;
      d = 'M' + r + ' ' + cy + ' L' + (cx + pw / 4) + ' ' + (cy + h) + ' H' + (cx - pw / 4) + ' L' + x + ' ' + cy +
        ' L' + (cx - pw / 4) + ' ' + (cy - h) + ' H' + (cx + pw / 4) + ' Z';
    } else if (f === 'achteck') {
      var a = pw * 0.2929;
      d = 'M' + (x + a) + ' ' + y + ' H' + (r - a) + ' L' + r + ' ' + (y + a) + ' V' + (u - a) + ' L' + (r - a) + ' ' + u +
        ' H' + (x + a) + ' L' + x + ' ' + (u - a) + ' V' + (y + a) + ' Z';
    }
    if (d) return el('path', { d: d });
    var rx = f === 'oval-gerade' ? Math.min(pw, ph) / 2 : f === 'abgerundete-ecken' ? Math.min(eckePx || 0, pw / 2, ph / 2) : 2;
    return el('rect', { x: x, y: y, width: pw, height: ph, rx: rx });
  }

  function init(root) {
    if (root.getAttribute('data-tp-ek-bereit')) return;
    root.setAttribute('data-tp-ek-bereit', '1');
    var M = window.TPMass;
    var datenEl = root.querySelector('[data-tp-ek-daten]');
    if (!M || !datenEl) return;

    var d;
    try { d = JSON.parse(datenEl.textContent); } catch (e) { return; }
    var art = d.art;
    var rollenRichtung = d.rollenrichtung || '';
    if (rollenRichtung && rollenRichtung !== 'laengs') return;
    if (art === 'raummass' && rollenRichtung !== 'laengs') return;
    var varianten = (d.varianten || []).filter(Boolean);
    if (!ART[art] || !varianten.length || !(d.max_breite_cm > 0) || !(d.max_laenge_cm > 0)) return;

    var uid = 'tp-ek-' + (++zaehler);
    // Groesste Breite: je Farbe aus den Rollenbreiten des Teppichbodens (Liquid liefert
    // sie an der Variante), sonst der Wert ueber alle Farben. Wird in rechnen() nach der
    // Variantenwahl neu gesetzt.
    var maxW = d.max_breite_cm;
    var groessenMaxW = null;
    var groessenHaken = null;
    var maxL = d.max_laenge_cm;
    // Kleinste Seite und Wort in den Kundentexten (Matten nach Mass, 15.10.):
    // ohne Angabe wie bisher 50 cm und "Teppich".
    var minCm = Number(d.min_seite_cm) > 0 ? Math.round(Number(d.min_seite_cm)) : 50;
    // Matten (service.produktwort = Matte) bekommen eigene Woerter und Fussmatten-Groessen.
    // Matten werden nur zugeschnitten: kein "eingefasst" in Anzeige, Warenkorb und
    // Bestellung, keine umlaufende Kante (die Lieferantenuebersicht liest beides).
    var W = art === 'raummass'
      ? { dieser: 'Dieser Zuschnitt', plural: 'Zuschnitte', eckig: GROESSEN.eckig, art: 'Raummaß', kante: 'ohne Einfassung', rundum: '' }
      : d.wort === 'matte'
      ? { dieser: 'Diese Matte', plural: 'Matten', eckig: GROESSEN.matte, art: 'Zugeschnitten', kante: 'ohne Einfassung', rundum: '' }
      : { dieser: 'Dieser Teppich', plural: 'Teppiche', eckig: GROESSEN.eckig, art: ART[art], kante: KANTE[art], rundum: ' rundum' };
    var eckigVorschlaege = W.eckig;
    var mindestCent = parseInt(d.mindestpreis_cent, 10) || 0;
    // Preis je 0,01 laufendem Meter Kante. Ohne Service-Produkt wird die Kante
    // nicht getrennt berechnet - die Bandarten rechnen alles ueber den m2-Preis.
    // service.kante_inklusive: die Kettelung steckt im m2-Preis. Dann nie eine
    // Kettelzeile und kein TP-005-Abbruch - Liquid liefert in dem Fall ohnehin
    // kettel = null und kettel_service_failed = false, hier nur doppelt gesichert.
    var kanteInklusive = d.art === 'ketteln' && d.kante_inklusive === true;
    var kettel = (!kanteInklusive && d.kettel && d.kettel.id && parseInt(d.kettel.price, 10) > 0) ? d.kettel : null;
    // TP-005: true nur, wenn der Merchant ein Kettelservice-Produkt
    // konfiguriert hat, dessen Variante aber gerade nicht verfuegbar/bepreist
    // ist - anders als "kein Service konfiguriert" (kettel bleibt dann null,
    // legitimer Inklusivpreis). Sperrt unten den Kauf statt den Teppich
    // stillschweigend ohne die gewaehlte Kettelung anzubieten.
    var kettelServiceFailed = !kanteInklusive && !!d.kettel_service_failed;
    // Art "fertig" (Wunschmass vom Hersteller): feste Pauschale je Teppich als
    // eigene Warenkorbzeile (Menge 1) unter derselben _Gruppe. Ist sie
    // konfiguriert, aber nicht kaufbar, wird der Kauf gesperrt (wie TP-005).
    var pauschale = (d.pauschale && d.pauschale.id && parseInt(d.pauschale.price, 10) > 0) ? d.pauschale : null;
    var pauschaleFailed = !!d.pauschale_failed;
    var pauschaleCent = pauschale ? parseInt(pauschale.price, 10) : 0;
    // Versandgrenze nach Gewicht: kg je m2 des Produkts, Hoechstgewicht je Teppich.
    var kgProQm = Number(d.kg_pro_qm) > 0 ? Number(d.kg_pro_qm) : 0;
    var maxKg = Number(d.max_gewicht_kg) > 0 ? Number(d.max_gewicht_kg) : 0;
    // Rollenbreiten der Meterware in cm, nur fuer die interne Warenkorbzeile.
    var rollen = (d.rollen || []).map(Number).filter(function (n) { return n > 0; });
    // Formzuschlag (Metafeld service.formzuschlag, Regel im Rechenkern): eigene
    // Warenkorbzeile des versteckten Serviceprodukts "Formzuschlag" zu genau
    // 0,01 EUR je Einheit, Menge = Zuschlag in Cent. Fehlt das Produkt, ist es
    // nicht kaufbar oder kostet es nicht genau 1 Cent, ist jede Form mit
    // faelligem Zuschlag nur auf Anfrage - nie ohne Zuschlag im Warenkorb.
    var formzuschlag = d.formzuschlag == null ? null : d.formzuschlag;
    var fzProdukt = d.formzuschlag_produkt || null;
    var fzProduktOk = !!(fzProdukt && fzProdukt.id && fzProdukt.available === true && parseInt(fzProdukt.price, 10) === 1);
    // Zentral gesteuerte Aktion (automatischer Rabatt im Warenkorb) - fuer den Hinweis,
    // dass der Aktionsrabatt nicht fuer den Zuschlag gilt.
    var aktionLaeuft = d.aktion_laufend === true;
    // Abrechnungssatz der Aktion: der Preis steht schon nach Abzug da, der volle
    // Preis als Streichpreis (Inhaber 2026-12-04). Gerechnet wie im Warenkorb.
    var aktionPromille = aktionLaeuft ? (parseInt(d.aktion_promille, 10) || 0) : 0;
    var aktionService = d.aktion_service === true;
    // Teppich selbst nicht in der Aktion, der Rabatt trifft aber die Servicezeilen
    // (Kettelservice, Pauschale) - Shopify rechnet je Warenkorbzeile. Satz aus
    // snippets/tp-aktion-service; ohne das zeigte die Seite mehr, als der
    // Warenkorb berechnet (Velory 90 x 140: 151,66 gegen 137,86 EUR, 05.12.2026).
    var servicePromille = parseInt(d.aktion_service_promille, 10) || 0;
    // Formen, die dieses Produkt nur auf Anfrage anbietet - dazu jede Form, deren
    // Zuschlagsregel ungueltig ist oder deren Zuschlag ohne Serviceprodukt fiele.
    var anfrageFormen = (d.anfrage_formen || []).filter(Boolean);
    (d.formen || []).forEach(function (f) {
      if (f && anfrageFormen.indexOf(f) < 0 && !M.zuschlagKaufbar(formzuschlag, f, fzProduktOk)) anfrageFormen.push(f);
    });
    // Gemeinsamer Rollenbestand: je Teppich eine Variante des Bundles
    // "Zuschnitt von der Rolle" (Komponente = Rollenware). Alle Varianten
    // kosten gleich viel: 0 EUR oder genau eine Einheit (0,01 m2) des
    // Massprodukts (Inhaber 2026-10-14: 0,57 EUR, damit nie ein 0-EUR-Auftrag
    // entsteht). Dann geht der Teppich mit einer Einheit weniger in den
    // Warenkorb, der Endpreis bleibt centgenau gleich. Fail closed: genau eine
    // Rollenbreite, einheitlicher Preis, mindestens eine Variante; ein Preis
    // ungleich Einheitspreis sperrt unten in rechnen().
    var zuschnitt = d.zuschnitt || null;
    var zsVarianten = zuschnitt ? (zuschnitt.varianten || []).filter(Boolean) : [];
    var zsRolle = rollen.length === 1 ? rollen[0] : 0;
    var zsPreisCent = zsVarianten.length ? parseInt(zsVarianten[0].price, 10) : NaN;
    var zuschnittFailed = !!zuschnitt && (zuschnitt.failed === true || !zsVarianten.length || !(zsRolle > 0) ||
      !(zsPreisCent >= 0) || zsVarianten.some(function (v) { return parseInt(v.price, 10) !== zsPreisCent; }));
    var zsMaxCm = 0;
    zsVarianten.forEach(function (v) { if (v.available === true && Number(v.cm) > zsMaxCm) zsMaxCm = Number(v.cm); });
    var mitBand = !!BAND_CM[art];
    // service.bandfarbe_fest: der Hersteller arbeitet das Band in einer festen
    // Farbe. Dann waehlt der Kunde nichts, der Kauf haengt an keiner Bandwahl
    // und die Property "Bandfarbe" ist dieser Wert. Leer: Auswahl wie bisher.
    var bandFest = mitBand && typeof d.band_fest === 'string' ? d.band_fest.trim() : '';
    var bandWahl = mitBand && !bandFest;
    var baender = bandWahl ? (d.baender || []).filter(function (b) { return b && b.art === art && /^#[0-9a-f]{6}$/i.test(b.hex); }) : [];
    if (bandWahl && !baender.length) return;

    var q = function (s) { return root.querySelector(s); };
    var konfig = q('[data-konfig]');
    var anfrage = q('[data-anfrage]');
    var inBreite = q('[data-breite]');
    var inLaenge = q('[data-laenge]');
    var laengeTeile = root.querySelectorAll('[data-feld-laenge]');
    var labelBreite = q('[data-label-breite]');
    var groessen = q('[data-groessen]');
    var groessenWrap = q('[data-groessen-wrap]');
    var groessenLabel = q('[data-groessen-label]');
    var groessenLabelText = groessenLabel ? groessenLabel.textContent : '';
    var plusMass = q('[data-plus-mass]');
    var grenzen = q('[data-grenzen]');
    var fehler = q('[data-fehler]');
    var vorschau = q('[data-vorschau]');
    if (vorschau && window.innerWidth > 749) vorschau.open = true;
    var svg = q('[data-svg]');
    var buehne = q('[data-buehne]');
    var raumbild = q('[data-raumbild]');
    var kulisse = q('[data-kulisse]');
    var bodenEbene = q('[data-boden]');
    var teppich = q('[data-teppich]');
    var raeumeBox = q('[data-raeume]');
    var ansichtBox = root.querySelector('.tp-ek__ansicht');
    var legende = q('[data-legende]');
    var rechnung = q('[data-rechnung]');
    var cta = q('[data-cta]');
    // Nur Anzeige: sichtbarer Platzhalter fuer den verborgenen Kaufknopf und die
    // Meldungen zu Lieferbarkeit und Service beim Kaufknopf (siehe rechnen()).
    var ctaHinweis = q('[data-cta-hinweis]');
    var serviceHinweis = q('[data-service-hinweis]');
    // Komma oder Punkt getippt: Zahlenfelder verwerfen das Zeichen je nach Browser.
    var kommaGetippt = { breite: false, laenge: false };
    var resetTimer;
    grundFeld(cta);
    var warenkorb = q('[data-warenkorb]');
    var band = null;
    var bandNameLeer = q('[data-band-name]') ? q('[data-band-name]').textContent : '';
    var massUrlZuletzt = window.location.href;
    // Am Handy legt das Warenkorbfenster einen eigenen Verlaufseintrag an
    // (assets/cart-drawer.js) und geht beim Schliessen zurueck. Was in dieser Zeit in die
    // Adresse geschrieben wurde (naechstes Mass), steht dann nicht mehr darin.
    var massUrlImKorbfenster = false;
    var target = null;
    var stand = null;
    var vorbelegt = false;
    // Vorlage einfassung (Benutzer 2026-12-23): leere Massfelder, kein Beispielmass und
    // keine festen Groessen - sonst wirkt es, als gaebe es nur diese Masse.
    var klappweg = !!(root.dataset && root.dataset.tpKlappweg !== undefined);
    // Erst nach einer eigenen Masseingabe wird der Festpreis-Artikel vorab angelegt (festpreisVorab).
    var massEingegeben = false;
    var vorMass = null;
    // Waehrend der Warenkorb-Aufruf laeuft, darf rechnen() den Knopf nicht
    // wieder freigeben - sonst legt ein zweiter Klick eine zweite Zeile an.
    var inFlight = false;
    // "Nicht hinzugefügt" steht am Knopf, bis der Kunde etwas aendert oder erneut tippt (#3692).
    var fehlerSteht = false;
    var gewaehlt = null;
    var groessenForm = null;
    var eigeneMasse = [];
    // Raumansicht: Liste aus dem Block, Massstab aus den Einstellungen.
    var raeume = (d.raeume || []).filter(Boolean);
    var raum = raeume.length ? raeume[0].key : null;
    var ansicht = raeume.length ? 'raum' : 'plan';
    var bodenProzent = Number(d.boden_prozent) > 0 ? Number(d.boden_prozent) : 34;
    var raumBreiteCm = Number(d.raum_breite_cm) > 0 ? Number(d.raum_breite_cm) : 420;
    var formSchritt = q('[data-schritt="form"]');
    var formSchrittAus = formSchritt ? formSchritt.hidden : true;
    // Kantenkacheln (snippets/tp-einfass-kanten): jede Einfassart ein eigenes Produkt.
    // Ohne Daten bleibt alles wie bisher.
    var kd = null;
    var kdEl = q('[data-kanten-daten]');
    if (kdEl) {
      try { kd = JSON.parse(kdEl.textContent); } catch (e) { kd = null; }
    }
    var kantenListe = kd ? (kd.kanten || []).filter(Boolean) : [];
    var kantenHinweis = q('[data-kanten-hinweis]');

    // Regel 1/5: Farben ohne freigegebene Variante gar nicht erst anbieten. Die
    // Farbwahl ist ein eigener Theme-Block und kennt die Freigabe nicht.
    if (varianten.some(function (v) { return Array.isArray(v.optionen); })) {
      var erlaubt = {};
      varianten.forEach(function (v) { (v.optionen || []).forEach(function (o) { erlaubt[String(o)] = true; }); });
      document.querySelectorAll('input[name^="color-swatch-"]').forEach(function (input) {
        if (erlaubt[input.value]) return;
        var label = input.closest('label');
        if (label) label.style.display = 'none';
        input.disabled = true;
      });
    }

    // ---- Mehrere Masse (Inhaber 2026-12-06) ----
    // Aus dem Mass-Rechner kommen alle Masse als ?masse=350x350,250x280 (erstes = breite/laenge).
    // "+ Weiteres Maß" merkt das eingetragene Mass und leert die Felder fuer das naechste.
    // Jedes Mass geht einzeln in den Warenkorb (dieselbe Warenkorblogik wie bisher);
    // danach traegt der Konfigurator das naechste offene Mass ein.
    function eigeneMasseLesen() {
      var roh = new URLSearchParams(window.location.search).get('masse') || '';
      var liste = [];
      roh.split(',').forEach(function (teil) {
        var m = /^(\d{2,4})x(\d{2,4})$/.exec(teil.trim());
        if (!m || liste.length >= 5) return;
        var w = Number(m[1]), l = Number(m[2]);
        if (w < minCm || l < minCm || w > 2000 || l > 2000) return;
        if (!liste.some(function (x) { return x.w === w && x.l === l; })) liste.push({ w: w, l: l, fertig: false });
      });
      return liste.length > 1 ? liste : [];
    }
    // Erledigt: in diesem Seitenaufruf gekauft (Farbe egal, die Liste laeuft einmal durch)
    // oder als dieser Teppich in dieser Farbe und Form schon im Warenkorb (/cart.js).
    // Band und Eckradius zaehlen mit (Issue 3589). Solange noch kein Band gewaehlt ist,
    // wird ohne Band verglichen - wie vor der Aenderung.
    var imKorb = {};
    function massImKorb(m) {
      var liste = target ? imKorb[target.id + '|' + FORM[form()] + '|' + m.w + 'x' + m.l] : null;
      if (!liste) return false;
      var b = mitBand ? bandFest || (band ? bandText(band, ' ') : null) : null;
      var r = form() === 'abgerundete-ecken' ? String(parseInt(eckradius(), 10) || '') : '';
      return liste.some(function (z) { return (b === null || z.band === b) && z.radius === r; });
    }
    function istFertig(m) { return m.fertig || massImKorb(m); }
    function eigeneMasseUrl() {
      if (!window.history || typeof window.history.replaceState !== 'function') return;
      var url = new URL(window.location.href);
      if (eigeneMasse.length > 1) url.searchParams.set('masse', eigeneMasse.map(function (m) { return m.w + 'x' + m.l; }).join(','));
      else url.searchParams.delete('masse');
      try { window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash); } catch (e) {}
      korbfensterMerken();
    }
    function eigeneMasseNeu() {
      groessenForm = null;
      eigeneMasseUrl();
    }
    function eingetragenesMass() {
      var w = lesen(inBreite).wert;
      var l = inLaenge ? lesen(inLaenge).wert : 0;
      return w > 0 && l > 0 ? { w: w, l: l } : null;
    }
    function eigenesMassMerken(m, fertig) {
      var da = eigeneMasse.filter(function (x) { return x.w === m.w && x.l === m.l; })[0];
      if (da) { if (fertig) da.fertig = true; return; }
      if (eigeneMasse.length >= 5) return;
      eigeneMasse.push({ w: m.w, l: m.l, fertig: !!fertig });
    }
    // Nach dem Warenkorb: aktuelles Mass abhaken, naechstes offenes eintragen.
    function naechstesMass() {
      if (M.eingabe(form()) !== 'seiten' || !eigeneMasse.length) return false;
      var jetzt = eingetragenesMass();
      if (jetzt) eigenesMassMerken(jetzt, true);
      var offen = eigeneMasse.filter(function (x) { return !istFertig(x); })[0];
      eigeneMasseNeu();
      if (!offen) return false;
      vorbelegungEnde(false);
      inBreite.value = String(offen.w);
      if (inLaenge) inLaenge.value = String(offen.l);
      return true;
    }
    // Nach Browser-Zurueck kennt die Adresse nur die Liste (?masse=), nicht, was schon
    // im Warenkorb liegt - sonst kam ein gekauftes Mass wieder als naechstes dran
    // (Doppelkauf). Darum mit /cart.js abgleichen: Hauptzeilen dieses Teppichs mit genau
    // dieser Farbe, Form und diesem Mass gelten als erledigt. Die Festpreis-Zeile traegt
    // eine eigene Variante; die gewaehlte steht in _Quellvariante (apps/tp-festpreis).
    // Aeltere Zeilen ohne diese Angabe: Farbe hinter dem Namen in _Zuschnitt. Fehlt der
    // Warenkorb oder passt nichts eindeutig, bleibt alles wie bisher.
    function korbMasse(korb) {
      var da = {};
      korb.items.forEach(function (z) {
        var p = (z && z.properties) || {};
        var m = /^(\d{2,4}) × (\d{2,4}) cm$/.exec(p['Maße'] || p['_Maße'] || '');
        // Pauschale und Servicezeilen ("Zu Teppich") sind kein eigener Teppich.
        if (!m || p['Zu Teppich'] || p['_Zu Teppich']) return;
        var zs = String(p._Zuschnitt || '');
        var quelle = String(p._Quellvariante || '');
        var angaben = { band: String(p.Bandfarbe || p._Bandfarbe || ''), radius: String(parseInt(p.Eckradius || p._Eckradius, 10) || '') };
        varianten.forEach(function (v) {
          var festpreis = quelle ? quelle === String(v.id)
            : !!d.produkt && zs.indexOf([d.produkt, v.farbe].filter(Boolean).join(' · ') + ' · ') === 0;
          var eigen = String(z.product_id) === String(d.produkt_id) ? String(z.id) === String(v.id) : festpreis;
          var key = v.id + '|' + (p.Form || p._Form) + '|' + Number(m[1]) + 'x' + Number(m[2]);
          if (eigen) (da[key] = da[key] || []).push(angaben);
        });
      });
      return da;
    }
    function eigeneMasseAbgleichen() {
      if (eigeneMasse.length < 2 || typeof window.fetch !== 'function') return;
      window.fetch('/cart.js', { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (korb) {
          if (!korb || !Array.isArray(korb.items)) return;
          var vorher = eigeneMasse.map(istFertig).join();
          imKorb = korbMasse(korb);
          if (eigeneMasse.map(istFertig).join() === vorher) return;
          // Kaufbestaetigung laeuft noch: Ihr Ende schaltet selbst weiter (naechstesMass).
          // Jetzt schon weiterzuschalten, hakte dort ein nie gekauftes Mass ab.
          if (cta.classList.contains('is-done')) return;
          // Kauf laeuft oder wartet auf die neue Variante (assets/tp-kauf-warten.js): Er gilt dem
          // angezeigten Mass. Danach rechnet der Kaufweg selbst neu und zeigt die Haken.
          if (cta.getAttribute('aria-busy') === 'true') return;
          // Steht im Feld noch das schon gekaufte Mass aus der Adresse (Kunde hat nichts
          // getippt), kommt das naechste offene hinein - wie nach einem Kauf.
          var jetzt = eingetragenesMass();
          var offen = eigeneMasse.filter(function (x) { return !istFertig(x); })[0];
          if (offen && jetzt && massImKorb(jetzt) && !massEingegeben && !inFlight && M.eingabe(form()) === 'seiten') {
            vorbelegungEnde(false);
            inBreite.value = String(offen.w);
            if (inLaenge) inLaenge.value = String(offen.l);
          }
          rechnen();
        })
        // Warenkorb nicht lesbar: kein Haken, alles bleibt wie ohne Abgleich.
        .catch(function () { return null; });
    }
    // Die eigene Kachel ist schon gewaehlt: ihr Link traegt die Variante vom
    // Seitenaufruf und wuerde Farbe und Mass zuruecksetzen.
    root.querySelectorAll('.tp-ek__kante.is-aktiv').forEach(function (a) {
      if (a && typeof a.addEventListener === 'function') a.addEventListener('click', function (e) { e.preventDefault(); });
    });
    if (plusMass && typeof plusMass.addEventListener === 'function') {
      plusMass.addEventListener('click', function () {
        var m = eingetragenesMass();
        if (!m) {
          fehler.textContent = 'Bitte zuerst Breite und Länge eintragen, dann das nächste Maß hinzufügen.';
          fehler.hidden = false;
          inBreite.focus();
          return;
        }
        eigenesMassMerken(m, false);
        if (eigeneMasse.length >= 5) plusMass.hidden = true;
        vorbelegungEnde(false);
        inBreite.value = '';
        if (inLaenge) inLaenge.value = '';
        eigeneMasseNeu();
        rechnen();
        inBreite.focus();
      });
    }

    function form() {
      if (art === 'raummass') return 'rechteck';
      var c = root.querySelector('input[name^="tp-ek-form-"]:checked');
      return c ? c.value : 'rechteck';
    }

    // Eckradius in cm (nur Form "abgerundete Ecken"), reine Auftragsangabe.
    function eckradius() {
      var c = root.querySelector('input[name^="tp-ek-radius-"]:checked');
      return c ? c.value : '';
    }

    // Nur Varianten aus der Freigabeliste. Die Farbwahl meldet ihre Variante
    // per tp:farbe-wechsel; sonst gilt ?variant= - eine fremde ID fuehrt zu
    // keiner Auswahl statt zu einer geratenen.
    function aktuelleVariante() {
      var ausUrl = new URLSearchParams(window.location.search).get('variant');
      var id = gewaehlt || ausUrl || String(d.selected_id || '');
      var v = varianten.filter(function (x) { return String(x.id) === String(id); })[0];
      if (v) return v;
      if (gewaehlt || ausUrl) return null;
      return varianten.filter(function (x) { return x.available; })[0] || null;
    }

    // Ohne Farbwahl (Restrolle, nur eine Farbe) entfaellt Schritt "Farbe".
    function nummerieren() {
      var n = parseInt(d.erster_schritt, 10) || 2;
      root.querySelectorAll('[data-schritt]').forEach(function (s) {
        if (s.hidden || (s.closest('[data-konfig]') && konfig.hidden)) return;
        var num = s.querySelector('.tp-step-heading__number');
        if (num) num.textContent = String(n++);
      });
    }

    function groessenAufbauen(f) {
      // Haken haengen an Farbe und Form: nach einem Wechsel stimmen sie sonst nicht mehr.
      var haken = eigeneMasse.map(istFertig).join();
      if (!groessen || (groessenForm === f && groessenMaxW === maxW && groessenHaken === haken)) return;
      groessenForm = f;
      groessenHaken = haken;
      groessenMaxW = maxW;
      // Hat eine Kachel den Tastaturfokus, bekommt ihn nach dem Neuaufbau die mit demselben Mass.
      var aktiv = document.activeElement;
      var fokusMass = aktiv && aktiv !== groessen && groessen.contains(aktiv) ? aktiv.getAttribute('data-w') + 'x' + aktiv.getAttribute('data-l') : null;
      leeren(groessen);
      var passt = function (form, w, l) { return !M.pruefeMasse({ form: form, w: w, l: l, minW: minCm, minL: minCm, maxW: maxW, maxL: maxL, richtung: rollenRichtung }).length; };
      var liste = [];
      if (f === 'rund') liste = GROESSEN.rund.filter(function (x) { return x >= minCm && x <= maxW; });
      if (f === 'durchmesser') liste = GROESSEN.rund.filter(function (x) { return passt('sechseck', x); });
      liste = liste.map(function (x) { return [x, x]; });
      // Radius und Halbrund bekommen keine Vorschlaege.
      if (f === 'eckig') liste = eckigVorschlaege.filter(function (p) { return passt('rechteck', p[0], p[1]); });
      if (klappweg) liste = [];
      // Eigene Masse (mehrere Raeume) ersetzen beim Rechteck die Vorschlaege.
      var eigene = f === 'eckig' && eigeneMasse.length > 0;
      if (eigene) liste = eigeneMasse.map(function (m) { return [m.w, m.l, istFertig(m)]; });
      if (groessenLabel) groessenLabel.textContent = eigene ? 'Ihre Maße – nacheinander in den Warenkorb' : groessenLabelText;
      if (plusMass) plusMass.hidden = f !== 'eckig' || eigeneMasse.length >= 5;
      if (groessenLabel) groessenLabel.hidden = liste.length === 0;
      if (groessenWrap) groessenWrap.hidden = liste.length === 0 && (klappweg || f !== 'eckig');
      liste.forEach(function (p) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'tp-ek__groesse' + (p[2] ? ' is-fertig' : '');
        b.textContent = (p[2] ? '✓ ' : '') + (f === 'eckig' ? p[0] + ' × ' + p[1] : 'Ø ' + p[0]);
        if (p[2]) b.setAttribute('aria-label', p[0] + ' × ' + p[1] + ' cm, schon im Warenkorb');
        b.setAttribute('data-w', p[0]);
        b.setAttribute('data-l', p[1]);
        // Eigenes Mass des Kunden, kein Vorschlag (assets/tp-mass-auswahl.js)
        if (eigene) b.setAttribute('data-eigen', '');
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', function () {
          vorbelegungEnde(false);
          inBreite.value = p[0];
          if (inLaenge) inLaenge.value = p[1];
          rechnen();
        });
        groessen.appendChild(b);
        if (fokusMass === p[0] + 'x' + p[1]) { try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); } }
      });
    }

    function baenderAufbauen() {
      var box = q('[data-baender]');
      if (!box) return;
      baender.forEach(function (b) {
        var label = document.createElement('label');
        label.className = 'tp-ek__band';
        label.title = bandText(b, ' · ');
        var input = document.createElement('input');
        input.type = 'radio';
        input.name = uid + '-band';
        input.value = b.nr || b.name;
        input.checked = band === b;
        input.setAttribute('aria-label', bandText(b, ' '));
        var punkt = document.createElement('span');
        punkt.style.background = b.hex;
        label.appendChild(input);
        label.appendChild(punkt);
        box.appendChild(label);
        if (band === b && q('[data-band-name]')) q('[data-band-name]').textContent = bandText(b, ' · ');
        input.addEventListener('change', function () {
          band = b;
          var name = q('[data-band-name]');
          if (name) name.textContent = bandText(b, ' · ');
          rechnen();
        });
      });
    }

    // wert: ganze cm (aufgerundet), 0 = nichts Brauchbares. komma: "250,5" in
    // einem number-Feld (badInput). ungueltig: etwas eingegeben, aber keine
    // positive Zahl ("0", "-5") - das ist keine leere Eingabe und bekommt eine
    // Meldung statt eines stillen, verborgenen Knopfs.
    function lesen(input) {
      if (!input) return { wert: 0, komma: false, ungueltig: false };
      var komma = !!(input.validity && input.validity.badInput);
      var roh = parseFloat(input.value);
      var leer = String(input.value || '').trim() === '';
      return { wert: roh > 0 ? Math.ceil(roh) : 0, komma: komma, ungueltig: !komma && !leer && !(roh > 0) };
    }

    // Berechnet und bestellt werden schon immer ganze Zentimeter. Beim
    // Verlassen auch im Feld das tatsaechlich verwendete Mass anzeigen.
    function massFeldAbschliessen(input) {
      var mass = lesen(input);
      // Unsinnig lange Zahlen bleiben stehen, wie sie getippt wurden - String() schriebe
      // sonst "1.1e+39" ins Feld. Die Massmeldung nennt die Grenze.
      if (mass.komma || mass.ungueltig || !mass.wert || !Number.isFinite(mass.wert) || mass.wert > 99999) return;
      if (input.value !== String(mass.wert)) {
        input.value = String(mass.wert);
        rechnen();
      }
    }

    // Nur Anzeige - an Pruefung, Preis und Sperre aendern die drei Helfer nichts.
    // Meter statt Zentimeter: ein zu kleiner Wert mit Nachkommastelle ("2,5") oder
    // ein getipptes Komma, solange kein brauchbares Mass im Feld steht.
    function meterVerdacht(input, schluessel, min) {
      if (!input) return false;
      var roh = parseFloat(input.value);
      var leer = String(input.value || '') === '' && !(input.validity && input.validity.badInput);
      if (roh >= min || leer) { kommaGetippt[schluessel] = false; return false; }
      if (roh > 0 && roh !== Math.floor(roh)) return true;
      return kommaGetippt[schluessel] === true;
    }

    // Kein gueltiges Mass: die Preisbox bleibt stehen und zeigt einen Strich statt
    // eines alten Preises; Rechenzeile, Streichpreis und Hinweise zum alten Mass weg.
    function preisLeeren() {
      var summeFeld = q('[data-summe]');
      if (summeFeld) summeFeld.textContent = '–';
      preisTitel('Ihr Preis erscheint hier, sobald Ihr Maß eingetragen ist.');
      if (klappweg) rechnung.setAttribute('data-leer', '');
      ['[data-summe-alt]', '[data-rechenzeile]', '[data-uvp-ersparnis]', '[data-zuschlag-hinweis]', '[data-rund-hinweis]', '[data-mindest-hinweis]'].forEach(function (sel) {
        var el = q(sel);
        if (el) el.hidden = true;
      });
      rechnung.hidden = false;
    }

    // Beschriftung neben dem Preis (nur Vorlage einfassung).
    function preisTitel(text) {
      var titel = klappweg ? q('[data-summe-label]') : null;
      if (titel) titel.textContent = text;
    }

    // Platzhalter an der Stelle des verborgenen Kaufknopfs: sagt, was fehlt.
    function hinweisKnopf(text) {
      if (!ctaHinweis) return;
      if (text) ctaHinweis.textContent = text;
      ctaHinweis.hidden = !text;
    }

    /*
      Eine Kachel, nie mehrere. patternUnits userSpaceOnUse wiederholt die Kachel,
      sobald die gefuellte Flaeche groesser ist als width/height - genau so entstand
      das Kachelraster statt einer zusammenhaengenden Teppichflaeche. Deshalb wird
      die Kachel hier auf den Bereich gelegt, den sie fuellen soll (x/y/w/h), und ist
      damit deckungsgleich mit ihm. 'slice' skaliert das Bild seitenverhaeltnistreu
      auf, schneidet den Ueberstand ab und verzerrt dadurch nichts.

      Fuer die Lupe wird bewusst eine groessere Kachel auf den kleinen Kreisbereich
      gelegt: auch das ist genau eine Kachel, nur staerker vergroessert.
    */
    function muster(defs, id, x, y, breite, hoehe, zoom) {
      if (!target || !target.bild) return '#d9d4cb';
      // Groesser rendern und auf die Flaeche zentrieren: der Ausschnitt bleibt
      // die Bildmitte, die Kachel selbst bleibt genau eine.
      var z = zoom || 1;
      var bw = breite * z, bh = hoehe * z;
      var pat = svgEl('pattern', {
        id: id, patternUnits: 'userSpaceOnUse',
        x: x - (bw - breite) / 2, y: y - (bh - hoehe) / 2, width: bw, height: bh
      }, defs);
      var img = svgEl('image', {
        x: 0, y: 0, width: bw, height: bh,
        preserveAspectRatio: 'xMidYMid slice'
      }, pat);
      img.setAttribute('href', target.bild);
      img.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', target.bild);
      return 'url(#' + id + ')';
    }

    // Weicher Schlagschatten: laesst den Zuschnitt auf dem Boden liegen statt
    // als Flaeche im Nichts zu schweben.
    function schatten(defs) {
      var f = svgEl('filter', { id: uid + '-schatten', x: '-20%', y: '-20%', width: '140%', height: '150%' }, defs);
      svgEl('feDropShadow', { dx: 0, dy: 4, stdDeviation: 5, 'flood-color': '#2b2622', 'flood-opacity': 0.24 }, f);
      return 'url(#' + uid + '-schatten)';
    }

    /*
      Bemassung wie in einer technischen Zeichnung: duenne Hilfslinien, kurze
      Anschlagstriche, die Zahl auf der Linie und in normaler Staerke. Die
      fette Beschriftung von vorher zog den Blick vom Produkt weg - gemessen
      wird hier der Teppich, nicht der Text.
    */
    function masslinie(x1, y1, x2, y2, text) {
      var ink = 'currentColor';
      var senkrecht = x1 === x2;
      var g = svgEl('g', { opacity: 0.62 }, svg);
      svgEl('line', { x1: x1, y1: y1, x2: x2, y2: y2, stroke: ink, 'stroke-width': 0.9 }, g);
      if (senkrecht) {
        svgEl('line', { x1: x1 - 3.5, y1: y1, x2: x1 + 3.5, y2: y1, stroke: ink, 'stroke-width': 0.9 }, g);
        svgEl('line', { x1: x1 - 3.5, y1: y2, x2: x1 + 3.5, y2: y2, stroke: ink, 'stroke-width': 0.9 }, g);
        var ym = (y1 + y2) / 2;
        var t = svgEl('text', { x: x1 - 9, y: ym, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 500, 'letter-spacing': 0.2, fill: ink, transform: 'rotate(-90 ' + (x1 - 9) + ' ' + ym + ')' }, g);
        t.textContent = text;
      } else {
        svgEl('line', { x1: x1, y1: y1 - 3.5, x2: x1, y2: y1 + 3.5, stroke: ink, 'stroke-width': 0.9 }, g);
        svgEl('line', { x1: x2, y1: y1 - 3.5, x2: x2, y2: y1 + 3.5, stroke: ink, 'stroke-width': 0.9 }, g);
        var t2 = svgEl('text', { x: (x1 + x2) / 2, y: y1 - 7, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 500, 'letter-spacing': 0.2, fill: ink }, g);
        t2.textContent = text;
      }
    }

    // Masslinien je Form: oben die Breite (oder Durchmesser/Radius), links die
    // Hoehe. Beim Halbrund steht dort die echte Tiefe (halbe Breite).
    function formMasse(f, w, l, x, y, pw, ph, obenY, linksX) {
      var einMass = M.eingabe(f) !== 'seiten';
      var radius = f === 'viertelkreis' ? 'Radius ' + w + ' cm' : '';
      masslinie(x, obenY, x + pw, obenY, DURCHMESSER[f] ? 'Ø ' + w + ' cm' : radius || (einMass ? w : l) + ' cm');
      if (DURCHMESSER[f]) return;
      masslinie(linksX, y, linksX, y + ph, radius || (f === 'halbrund' ? fmt(w / 2, w % 2 ? 1 : 0) : w) + ' cm');
    }

    // Lupe unten rechts: die Kante in Nahaufnahme.
    function lupe(defs) {
      var lx = 314, ly = 204, r = 36, ky = ly + 8;
      var clip = svgEl('clipPath', { id: uid + '-lupe' }, defs);
      svgEl('circle', { cx: lx, cy: ly, r: r }, clip);
      var g = svgEl('g', { 'clip-path': 'url(#' + uid + '-lupe)' }, svg);
      svgEl('rect', { x: lx - r, y: ly - r, width: 2 * r, height: 2 * r, fill: '#efece6' }, g);
      var lupeMaterial = muster(defs, uid + '-gross', lx - r, ly - r, 2 * r, 2 * r, LUPE_ZOOM);
      svgEl('rect', { x: lx - r, y: ly - r, width: 2 * r, height: ky - (ly - r), fill: lupeMaterial }, g);
      if (art === 'cover') {
        svgEl('rect', { x: lx - r, y: ky - 12, width: 2 * r, height: 12, fill: 'rgba(0,0,0,.22)' }, g);
        svgEl('line', { x1: lx - r, y1: ky - 12, x2: lx + r, y2: ky - 12, stroke: 'rgba(255,255,255,.7)', 'stroke-width': 1.2 }, g);
        svgEl('rect', { x: lx - r, y: ky, width: 2 * r, height: 3, fill: 'rgba(0,0,0,.18)' }, g);
      } else if (art === 'ketteln') {
        // Nahaufnahme der Wicklung: dicht stehende Garnschlingen ueber der
        // Materialkante, in derselben Handschrift wie die Kante in der Flaeche.
        svgEl('rect', { x: lx - r, y: ky - 8, width: 2 * r, height: 8, fill: 'rgba(0,0,0,.10)' }, g);
        for (var x = lx - r; x < lx + r; x += 3) {
          svgEl('line', { x1: x, y1: ky - 8, x2: x + 1.6, y2: ky, stroke: 'rgba(0,0,0,.34)', 'stroke-width': 1.7, 'stroke-linecap': 'round' }, g);
        }
        svgEl('line', { x1: lx - r, y1: ky, x2: lx + r, y2: ky, stroke: 'rgba(0,0,0,.30)', 'stroke-width': 0.9 }, g);
      } else {
        var hoehe = art === 'einfassband' ? 11 : 4;
        if (!band && bandFest) {
          // Feste Bandfarbe, z. B. Ton in Ton: Band aus dem Material, leicht abgesetzt.
          svgEl('rect', { x: lx - r, y: ky - hoehe, width: 2 * r, height: hoehe, fill: lupeMaterial }, g);
          svgEl('rect', { x: lx - r, y: ky - hoehe, width: 2 * r, height: hoehe, fill: 'rgba(0,0,0,.2)' }, g);
        } else {
          svgEl('rect', { x: lx - r, y: ky - hoehe, width: 2 * r, height: hoehe, fill: band ? band.hex : 'rgba(255,255,255,.65)' }, g);
          if (!band) svgEl('rect', { x: lx - r, y: ky - hoehe, width: 2 * r, height: hoehe, fill: 'none', stroke: 'rgba(0,0,0,.35)', 'stroke-dasharray': '4 3' }, g);
        }
        if (art === 'einfassband') svgEl('line', { x1: lx - r, y1: ky - hoehe + 2, x2: lx + r, y2: ky - hoehe + 2, stroke: 'rgba(255,255,255,.55)', 'stroke-dasharray': '3 2' }, g);
      }
      svgEl('circle', { cx: lx, cy: ly, r: r, fill: 'none', stroke: '#fff', 'stroke-width': 2.5 }, svg);
      svgEl('circle', { cx: lx, cy: ly, r: r + 1.25, fill: 'none', stroke: 'rgba(0,0,0,.14)', 'stroke-width': 0.9 }, svg);
    }

    /*
      Raumansicht. Das Foto (oder ersatzweise eine gezeichnete Kulisse) liefert
      nur die Umgebung; der Teppich selbst wird aus der aktuellen Auswahl
      aufgebaut - Textur der Variante, Mass aus den Feldern, Kante aus der Art.
      Damit gilt die Ansicht fuer jedes Produkt, das diesen Block verwendet,
      ohne ein einziges fertiges Raumbild je Farbe.
    */
    function raumDaten() {
      for (var i = 0; i < raeume.length; i++) if (raeume[i].key === raum) return raeume[i];
      return null;
    }

    function kulisseZeichnen() {
      if (!kulisse) return;
      leeren(kulisse);
      var hy = 240 * (bodenProzent / 100);
      svgEl('rect', { x: 0, y: 0, width: 360, height: 240, fill: raum === 'kinderzimmer' ? '#f8f1e7' : '#efe9df' }, kulisse);
      svgEl('rect', { x: 0, y: hy, width: 360, height: 240 - hy, fill: '#e3d8c8' }, kulisse);
      // Dielen laufen auf den Fluchtpunkt zu und machen die Tiefe lesbar.
      for (var px = -120; px < 480; px += 40) {
        svgEl('line', { x1: px, y1: 240, x2: 180 + (px - 180) * 0.34, y2: hy, stroke: 'rgba(132,91,47,.18)', 'stroke-width': 1 }, kulisse);
      }
      svgEl('line', { x1: 0, y1: hy, x2: 360, y2: hy, stroke: 'rgba(132,91,47,.28)', 'stroke-width': 1.2 }, kulisse);
      if (raum === 'esszimmer') {
        svgEl('ellipse', { cx: 180, cy: hy + 6, rx: 78, ry: 17, fill: '#9a704c' }, kulisse);
        svgEl('rect', { x: 118, y: hy - 22, width: 20, height: 28, rx: 4, fill: '#b88c63' }, kulisse);
        svgEl('rect', { x: 222, y: hy - 22, width: 20, height: 28, rx: 4, fill: '#b88c63' }, kulisse);
      } else if (raum === 'schlafzimmer') {
        svgEl('rect', { x: 76, y: hy - 48, width: 208, height: 48, rx: 5, fill: '#dce1df' }, kulisse);
        svgEl('rect', { x: 89, y: hy - 38, width: 74, height: 20, rx: 4, fill: '#f5f3ee' }, kulisse);
        svgEl('rect', { x: 197, y: hy - 38, width: 74, height: 20, rx: 4, fill: '#f5f3ee' }, kulisse);
      } else if (raum === 'kinderzimmer') {
        svgEl('circle', { cx: 86, cy: hy - 28, r: 18, fill: '#e8c76b' }, kulisse);
        svgEl('rect', { x: 196, y: hy - 40, width: 84, height: 40, rx: 6, fill: '#a8c8c2' }, kulisse);
      } else if (raum === 'flur') {
        svgEl('rect', { x: 112, y: hy - 62, width: 136, height: 62, rx: 3, fill: '#e2dbd0' }, kulisse);
        svgEl('rect', { x: 128, y: hy - 52, width: 104, height: 52, fill: '#d0c1af' }, kulisse);
      } else {
        svgEl('rect', { x: 44, y: hy - 46, width: 272, height: 46, rx: 10, fill: '#e8e1d5' }, kulisse);
        svgEl('rect', { x: 58, y: hy - 33, width: 90, height: 33, rx: 8, fill: '#d6cbbd' }, kulisse);
        svgEl('rect', { x: 212, y: hy - 33, width: 90, height: 33, rx: 8, fill: '#d6cbbd' }, kulisse);
      }
    }

    function raumZeichnen(f, w, l) {
      if (!buehne || !teppich || !raum) return;
      var r = raumDaten();
      var foto = r && r.bild;
      if (raumbild) {
        if (foto) { raumbild.src = foto; raumbild.alt = 'Beispielraum ' + r.label; }
        raumbild.hidden = !foto;
      }
      if (kulisse) kulisse.style.display = foto ? 'none' : '';
      if (!foto) kulisseZeichnen();

      if (bodenEbene) bodenEbene.style.setProperty('--tp-ek-horizont', bodenProzent + '%');
      // Waagerechte Ausdehnung im Raum ist die lange Seite, wie in der Zeichnung.
      var einMass = M.eingabe(f) !== 'seiten';
      var quer = einMass ? w : l;
      var tief = einMass ? l : w;
      var breiteProzent = Math.max(8, Math.min(86, (quer / raumBreiteCm) * 100));
      teppich.style.setProperty('--tp-ek-breite', breiteProzent.toFixed(2) + '%');
      teppich.style.setProperty('--tp-ek-seiten', (quer / tief).toFixed(3));
      teppich.style.setProperty('--tp-ek-liegt', (bodenProzent + (100 - bodenProzent) * 0.52).toFixed(1) + '%');
      var ecke = Number(eckradius()) || 0;
      teppich.style.setProperty('--tp-ek-radius', f === 'abgerundete-ecken'
        ? (ecke / quer * 100).toFixed(1) + '% / ' + (ecke / tief * 100).toFixed(1) + '%'
        : RAUM_RADIUS[f] || '2px');
      teppich.style.setProperty('--tp-ek-schnitt', RAUM_SCHNITT[f] || 'none');
      teppich.style.setProperty('--tp-ek-textur', target && target.bild ? 'url("' + target.bild + '")' : 'none');

      if (BAND_CM[art]) {
        // Bandbreite im gleichen Massstab wie der Teppich, Untergrenze fuer Sichtbarkeit.
        var proCm = (buehne.clientWidth || 360) / raumBreiteCm;
        teppich.setAttribute('data-tp-kante', 'band');
        teppich.style.setProperty('--tp-ek-bandbreite', Math.max(2, BAND_CM[art] * proCm).toFixed(1) + 'px');
        teppich.style.setProperty('--tp-ek-bandfarbe', band ? band.hex : (bandFest ? 'rgba(0,0,0,.22)' : 'rgba(255,255,255,.75)'));
      } else {
        teppich.setAttribute('data-tp-kante', art);
        teppich.style.removeProperty('--tp-ek-bandbreite');
        teppich.style.removeProperty('--tp-ek-bandfarbe');
      }
    }

    function ansichtSetzen(wahl) {
      ansicht = raeume.length ? wahl : 'plan';
      if (ansichtBox) {
        ansichtBox.hidden = !raeume.length;
        ansichtBox.querySelectorAll('button').forEach(function (b) {
          b.setAttribute('aria-pressed', b.getAttribute('data-ansicht') === ansicht ? 'true' : 'false');
        });
      }
      // Umschalten ueber eine eigene Klasse: das hidden-Attribut verliert gegen
      // die display-Regeln des Themes, die Ansicht bliebe dann stumm leer.
      if (buehne) buehne.classList.toggle('is-aus', ansicht !== 'raum');
      if (raeumeBox) raeumeBox.classList.toggle('is-aus', ansicht !== 'raum');
      if (svg) svg.classList.toggle('is-aus', ansicht === 'raum');
    }

    function raeumeAufbauen() {
      if (!raeumeBox || !raeume.length) return;
      raeume.forEach(function (r) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = r.label;
        b.setAttribute('aria-pressed', r.key === raum ? 'true' : 'false');
        b.addEventListener('click', function () {
          raum = r.key;
          raeumeBox.querySelectorAll('button').forEach(function (el) {
            el.setAttribute('aria-pressed', el === b ? 'true' : 'false');
          });
          rechnen();
        });
        raeumeBox.appendChild(b);
      });
      if (ansichtBox) {
        ansichtBox.querySelectorAll('button').forEach(function (b) {
          b.addEventListener('click', function () { ansichtSetzen(b.getAttribute('data-ansicht')); });
        });
      }
    }

    // Legende: Rechteck, Rund und Oval erkennt man am Mass bzw. an der Zeichnung wie
    // bisher; die uebrigen Formen werden genannt, der Eckradius mit.
    function formZusatz(f) {
      if (f === 'rechteck' || f === 'rund' || f === 'oval') return '';
      return FORM[f] + (f === 'abgerundete-ecken' ? ', Eckradius ' + eckradius() + ' cm' : '');
    }

    function zeichnen(f, w, l, beispiel) {
      leeren(svg);
      if (art === 'ketteln') {
        // Eine neutrale Draufsicht statt eines vergroesserten Kantenfotos.
        // Erst gueltige Eingaben duerfen eine konkrete Form und Masse zeigen.
        if (beispiel) { vorschau.hidden = true; return; }
        var einMassSchema = M.eingabe(f) !== 'seiten';
        var breit = einMassSchema ? w : l, hoch = einMassSchema ? l : w;
        var massstab = Math.min(240 / breit, 140 / hoch);
        var pwSchema = breit * massstab, phSchema = hoch * massstab;
        var xSchema = 78 + (240 - pwSchema) / 2;
        var ySchema = 52 + (140 - phSchema) / 2;
        var outline = { fill: '#d8d2c7', stroke: '#777168', 'stroke-width': 2.2, 'stroke-dasharray': '1 2' };
        formElement(f, xSchema, ySchema, pwSchema, phSchema, outline, svg, Number(eckradius()) * massstab);
        formMasse(f, w, l, xSchema, ySchema, pwSchema, phSchema, 32, 54);
        legende.textContent = ['Ihr Maß', formZusatz(f), massAnzeige(f, w, l) + ' cm', W.art + W.rundum, band ? band.name : ''].filter(Boolean).join(' · ');
        vorschau.hidden = false;
        return;
      }
      var einMass = M.eingabe(f) !== 'seiten';
      var horiz = einMass ? w : l, hoehe = einMass ? l : w;
      var s = Math.min(270 / horiz, 170 / hoehe);
      var pw = horiz * s, ph = hoehe * s;
      var x = 46 + (270 - pw) / 2, y = 44 + (170 - ph) / 2;
      var defs = svgEl('defs', {}, svg);
      var fuellung = muster(defs, uid + '-muster',
        x - MUSTER_RAND, y - MUSTER_RAND, pw + 2 * MUSTER_RAND, ph + 2 * MUSTER_RAND,
        MATERIAL_ZOOM);

      function umriss(extra) {
        return formElement(f, x, y, pw, ph, extra || {}, svg, Number(eckradius()) * s);
      }

      /*
        Das Produkt ist immer zu sehen, auch bevor Masse eingegeben sind: der
        Kunde soll den Belag beurteilen koennen, nicht eine blasse Platzhalter-
        flaeche. Frueher lag der Beispielzustand auf 40 % Deckkraft und sah
        nach Fehler aus. Was fehlt, sagt jetzt der Hinweis unter der Flaeche.
      */
      /*
        Die Kante darf nicht breiter wirken als sie ist. Bei einem Laeufer
        80 x 2000 cm ist die kurze Seite nur rund 30 px hoch - eine feste
        Naht von 4,5 px entspraeche dort etwa 15 cm Kettelrand. Deshalb an der
        schmalen Seite mitskalieren, mit einer Untergrenze, damit die Kante
        bei grossen Teppichen nicht verschwindet.
      */
      var schmal = Math.min(pw, ph);
      function kantePx(basis) {
        return Math.max(1.6, Math.min(basis, schmal * 0.13));
      }

      umriss({ fill: fuellung, filter: schatten(defs) });
      if (art === 'cover') {
        umriss({ fill: 'none', stroke: fuellung, 'stroke-width': kantePx(9) });
        umriss({ fill: 'none', stroke: 'rgba(0,0,0,.22)', 'stroke-width': kantePx(9) });
        umriss({ fill: 'none', stroke: 'rgba(255,255,255,.55)', 'stroke-width': 1 });
      } else if (art === 'ketteln') {
        /*
          Kettelung ist kein Strichrand, sondern Garn, das dicht um die Kante
          gewickelt ist - Ton in Ton mit dem Belag. Deshalb erst ein Streifen
          aus dem Material selbst, darauf die feine Wicklung und aussen eine
          duenne Abgrenzung. Die grobe gestrichelte Linie von vorher las sich
          wie eine Schnittmarkierung, nicht wie eine fertige Kante.
        */
        var kn = kantePx(4.5);
        umriss({ fill: 'none', stroke: fuellung, 'stroke-width': kn });
        umriss({ fill: 'none', stroke: 'rgba(0,0,0,.17)', 'stroke-width': kn, 'stroke-dasharray': '0.9 1.7', 'stroke-linecap': 'butt' });
        umriss({ fill: 'none', stroke: 'rgba(255,255,255,.28)', 'stroke-width': kn * 0.31, 'stroke-dasharray': '0.9 1.7' });
        umriss({ fill: 'none', stroke: 'rgba(0,0,0,.26)', 'stroke-width': 0.8 });
      } else if (art === 'raummass') {
        umriss({ fill: 'none', stroke: 'rgba(0,0,0,.22)', 'stroke-width': 0.8 });
      } else {
        var px = Math.min(kantePx(art === 'einfassband' ? 11 : 5), Math.max(art === 'einfassband' ? 6 : 3, BAND_CM[art] * s * 2));
        if (!band && bandFest) {
          // Feste Bandfarbe: das Band aus dem Material, leicht abgesetzt - keine
          // gestrichelte "noch waehlen"-Kante, denn es gibt nichts zu waehlen.
          umriss({ fill: 'none', stroke: fuellung, 'stroke-width': px });
          umriss({ fill: 'none', stroke: 'rgba(0,0,0,.2)', 'stroke-width': px });
        } else {
          umriss(band
            ? { fill: 'none', stroke: band.hex, 'stroke-width': px }
            : { fill: 'none', stroke: 'rgba(0,0,0,.35)', 'stroke-width': 2, 'stroke-dasharray': '6 4' });
        }
      }

      formMasse(f, w, l, x, y, pw, ph, 28, 28);
      // Der Chip benennt, was gerade zu sehen ist - eigenes Mass oder Beispiel.
      // Beim Dreieck und Viertelkreis ist oben rechts keine Flaeche: Chip nach unten links.
      var tw = beispiel ? 104 : 88, tx = x + pw / 2 - tw / 2, ty = y + 8;
      if (f === 'dreieck' || f === 'viertelkreis') { tx = x + 8; ty = y + ph - 29; }
      svgEl('rect', { x: tx, y: ty, width: tw, height: 21, rx: 10.5, fill: 'rgba(255,255,255,.90)' }, svg);
      var tb = svgEl('text', { x: tx + tw / 2, y: ty + 14.5, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 600, fill: beispiel ? '#3b3733' : '#244d31' }, svg);
      tb.textContent = beispiel ? 'Beispielmaß' : 'Ihr Maß';
      if (!beispiel && art !== 'raummass') lupe(defs);

      /*
        Die Legende beantwortet, was der Kunde gerade konfiguriert: welches
        Produkt, welche Farbe, welches Mass, welche Kante. Vorher stand dort
        nur die Kantenart - das Produkt selbst kam gar nicht vor.
      */
      var teile = [];
      if (d.produkt) teile.push(d.produkt);
      var farbe = target ? [target.farbnummer, target.farbe].filter(Boolean).join(' ') : '';
      if (farbe) teile.push(farbe);
      if (formZusatz(f)) teile.push(formZusatz(f));
      teile.push(massAnzeige(f, w, l) + ' cm');
      // Herstellerbaender (service.bandfarben): Breite nicht belegt - keine cm-Angabe.
      teile.push(W.art + (band ? ' ' + bandText(band, ' ') : '') + ' (' + (d.band_hersteller ? 'schmales Band' : W.kante) + ')');
      if (!band && bandFest) teile.push('Bandfarbe: ' + bandFest);
      legende.textContent = teile.join(' · ');
      raumZeichnen(f, w, l);
      vorschau.hidden = false;
    }

    function anfrageZeigen(f) {
      var info = anfrageDaten(f, anfrageFormen, M);
      var istAnfrage = !!info;
      konfig.hidden = istAnfrage;
      if (anfrage) anfrage.hidden = !istAnfrage;
      if (!istAnfrage || !anfrage) return;
      q('[data-anfrage-titel]').textContent = info.titel;
      q('[data-anfrage-text]').textContent = info.text;
      var farbe = target ? [target.farbe, target.farbnummer].filter(Boolean).join(' ') : '';
      q('[data-anfrage-form]').value = FORM[f] + ' · ' + W.art;
      q('[data-anfrage-farbe]').value = farbe;
      var wa = q('[data-whatsapp]');
      if (wa) {
        var text = 'Hallo, ich interessiere mich für „' + d.produkt + '“' + (farbe ? ' in Farbe ' + farbe : '') +
          ' (' + FORM[f] + '). ' + (info.wort ? 'Ein Foto meiner ' + info.wort + ' schicke ich mit.' : 'Meine Maße schicke ich mit.');
        wa.href = 'https://wa.me/' + encodeURIComponent(wa.getAttribute('data-wa')) + '?text=' + encodeURIComponent(text);
      }
    }

    /*
      Kantenkacheln auf Farbe und Mass bringen: Link mit der Variante derselben
      Farbe (service.basisvariante) und den Massen, Preis je m2 und - bei gueltigem
      Mass - der Endpreis genau dieser Kante (TPMass.summeCent, dieselbe Rechnung
      wie unten). Passt das Mass nicht (Cover ist 10 cm schmaler als die Rolle),
      sagt die Kachel das, statt einen Preis zu zeigen.
    */
    function kantenAktualisieren(mass, nurPreise) {
      if (!kd || !kantenListe.length) return;
      var basisId = target ? kd.eigen[String(target.id)] : null;
      var rolleCm = target && Number(target.max_breite_cm) > 0
        ? Number(target.max_breite_cm) + (art === 'cover' ? 10 : 0) : 0;
      var kettelK = parseInt(kd.kettel_cent, 10) || 0;
      // Gezeichnete Kacheln zeigen die Kante auf dem Foto der gewaehlten Farbe.
      if (target && target.bild) {
        root.querySelectorAll('.tp-ek__kante-bild--zeichnung').forEach(function (el) {
          el.style.setProperty('--tp-ek-textur', 'url("' + String(target.bild).replace(/"/g, '%22') + '")');
        });
      }
      root.querySelectorAll('[data-kante]').forEach(function (kachel) {
        var k = kantenListe[parseInt(kachel.getAttribute('data-kante'), 10)];
        var ziel = k && basisId && k.v ? k.v[basisId] : null;
        // Gibt es die Farbe dort nicht, gibt es auch keine Kachel - ausser der eigenen.
        kachel.hidden = !ziel && !(k && k.aktiv);
        if (!ziel) return;
        var preis = parseInt(ziel[1], 10);
        var m2 = kachel.querySelector('[data-kante-m2]');
        if (m2) m2.textContent = fmt(preis, 0) + ' €/m²';
        if (!k.aktiv) {
          var url = new URL(k.url, window.location.href);
          url.searchParams.set('variant', String(ziel[0]));
          url.searchParams.delete('breite');
          url.searchParams.delete('laenge');
          url.searchParams.delete('form');
          url.searchParams.delete('radius');
          // Ein nur vorbelegtes Mass wandert nicht in die Kantenlinks: dort gaelte es
          // als vom Kunden gesetzt (Codex-Review PR 2602). Die Kachelpreise rechnen damit.
          if (mass && !nurPreise) {
            url.searchParams.set('breite', String(mass.w));
            if (M.eingabe(mass.f) === 'seiten') url.searchParams.set('laenge', String(mass.l));
            url.searchParams.set('form', mass.f);
            if (mass.f === 'abgerundete-ecken') {
              var ecke = root.querySelector('input[name^="tp-ek-radius-"]:checked');
              if (ecke) url.searchParams.set('radius', ecke.value);
            }
          }
          url.hash = 'tp-ek-kanten';
          kachel.setAttribute('href', url.href);
        }
        var summe = kachel.querySelector('[data-kante-summe]');
        if (!summe) return;
        kachel.classList.remove('is-zu-gross');
        summe.textContent = '';
        if (mass) {
          var separat = k.art === 'ketteln' && !k.inkl;
          var maxWk = rolleCm > 0 ? M.maxBreiteCm(rolleCm, k.art) : 0;
          var probleme = M.pruefeMasse({ form: mass.f, w: mass.w, l: mass.l, maxW: maxWk, maxL: Number(k.max_l) || 0, minW: minCm, minL: minCm, richtung: rollenRichtung });
          // k.formen / k.anfrage: service.formen des Zielprodukts - dort nur auf
          // Anfrage oder gar nicht angebotene Form ohne Preis.
          // Formzuschlag des Zielprodukts (k.zuschlag): ungueltige Regel oder
          // faelliger Zuschlag ohne Serviceprodukt = nur auf Anfrage.
          var aufAnfrage = !!k.anfrage && k.anfrage.indexOf(mass.f) >= 0;
          var ohneForm = k.formen && k.formen.indexOf(mass.f) < 0;
          if (aufAnfrage) {
            summe.textContent = 'Auf Anfrage';
          } else if (ohneForm || probleme.length) {
            summe.textContent = ohneForm ? 'In dieser Form nicht möglich' : 'In diesem Maß nicht möglich';
            kachel.classList.add('is-zu-gross');
          } else if (!M.zuschlagKaufbar(k.zuschlag, mass.f, fzProduktOk)) {
            summe.textContent = 'Auf Anfrage';
          } else if (!separat || kettelK > 0) {
            // Endpreis inklusive Formzuschlag (aus dem berechneten Preis).
            var kr = M.rechnung({
              form: mass.f, w: mass.w, l: mass.l, radius: mass.r, preisCent: preis,
              mindestCent: parseInt(k.mindest_cent, 10) || 0, kettelCent: separat ? kettelK : 0,
              formzuschlag: k.zuschlag == null ? null : k.zuschlag
            });
            var kachelSumme = kr.gesperrt ? null : kr.summeCent;
            // Laeuft fuer das Zielprodukt eine Aktion, steht auch hier der Preis nach Abzug.
            // Material nur mit k.aktion (Teppich in der Aktion, ohne eigenen Streichpreis); die
            // Kettelung sinkt mit dem Servicesatz: Maximum aus zentralem Satz der Seite und Satz
            // der Aktion dieses Teppichs, wie beim Endpreis.
            var ka = String(k.aktion || '').split('|');
            var kachelServicePromille = Math.max(servicePromille, parseInt(k.aktion_service_promille, 10) || 0);
            if (kachelSumme !== null) {
              kachelSumme -= (parseInt(ka[2], 10) > 0
                ? M.aktionAbzugCent({ menge: kr.menge, preisCent: preis, promille: parseInt(ka[2], 10), service: false })
                : 0) + (separat
                ? M.aktionAbzugCent({
                  menge: 0, preisCent: 0, kanteEinheiten: kr.kanteEinheiten, kettelCent: kettelK, pauschaleCent: 0,
                  promille: kachelServicePromille, service: true
                })
                : 0);
            }
            summe.textContent = kachelSumme === null ? 'Auf Anfrage' : euro(kachelSumme);
          }
        }
        summe.hidden = !summe.textContent;
      });
      var basisLink = q('[data-kanten-basis]');
      if (basisLink && basisId) {
        var bu = new URL(basisLink.getAttribute('href'), window.location.href);
        bu.searchParams.set('variant', String(basisId));
        basisLink.setAttribute('href', bu.href);
      }
      if (kantenHinweis) {
        kantenHinweis.textContent = mass
          ? 'Endpreis für ' + massAnzeige(mass.f, mass.w, mass.l) + ' cm inklusive Kante. Ein Klick wechselt die Kante, Farbe und Maße bleiben.'
          : 'Nach Eingabe der Maße steht hier der Endpreis jeder Kante für Ihr Maß.';
      }
    }

    // Gueltiges Mass an den Befestigungs-Tipp melden (assets/tp-unterlage-vorschlag.js);
    // null, sobald kein bestellbares Mass vorliegt.
    // Vorbelegtes Mass: gilt, bis der Kunde selbst ein Mass eingibt, einen
    // Vorschlag anklickt oder die Form wechselt. Solange meldet der Konfigurator
    // kein Mass (Adresse, Unterlagen-Vorschlag) und der ab-Preis im Kopf bleibt
    // stehen; die Kaufleiste fuehrt weiter zum Massfeld (data-tp-ek-vorbelegt,
    // assets/sticky-add-to-cart.js) und legt nichts ungesehen in den Warenkorb.
    function vorbelegen() {
      if (klappweg || vorbelegt || art === 'raummass' || !inBreite || !inLaenge || inBreite.value || inLaenge.value) return;
      if (form() !== 'rechteck' || konfig.hidden) return;
      var v = d.wort === 'matte' ? VORBELEGUNG.matte : VORBELEGUNG.teppich;
      if (M.pruefeMasse({ form: 'rechteck', w: v.w, l: v.l, maxW: maxW, maxL: maxL, minW: minCm, minL: minCm, richtung: rollenRichtung }).length) return;
      inBreite.value = String(v.w);
      inLaenge.value = String(v.l);
      vorMass = v;
      vorbelegt = true;
      root.setAttribute('data-tp-ek-vorbelegt', '');
    }

    function vorbelegungEnde(felderLeeren) {
      if (!vorbelegt) return;
      vorbelegt = false;
      root.removeAttribute('data-tp-ek-vorbelegt');
      if (felderLeeren) {
        if (inBreite) inBreite.value = '';
        if (inLaenge) inLaenge.value = '';
      }
    }

    function massMelden(mass) {
      massUrlAktualisieren(mass);
      if (typeof root.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return;
      root.dispatchEvent(new CustomEvent('tp-ek:mass', { detail: mass }));
    }

    function massUrlAktualisieren(mass) {
      if (!d.produkt_url || !window.history || typeof window.history.replaceState !== 'function') return;
      var url = new URL(window.location.href);
      var produktUrl = new URL(d.produkt_url, url);
      if (!url.pathname.endsWith(produktUrl.pathname)) return;
      ['breite', 'laenge', 'form', 'radius', 'band'].forEach(function (key) { url.searchParams.delete(key); });
      if (mass && target) {
        url.searchParams.set('variant', String(target.id));
        url.searchParams.set('breite', String(mass.w));
        if (M.eingabe(mass.f) === 'seiten') url.searchParams.set('laenge', String(mass.l));
        url.searchParams.set('form', mass.f);
        if (mass.f === 'abgerundete-ecken') {
          var ecke = root.querySelector('input[name^="tp-ek-radius-"]:checked');
          if (ecke) url.searchParams.set('radius', ecke.value);
        }
        if (bandWahl && band) url.searchParams.set('band', bandText(band, ' '));
      }
      if (url.href !== window.location.href) {
        try { window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash); } catch (e) {}
        korbfensterMerken();
      }
      massUrlZuletzt = window.location.href;
    }
    function korbfensterMerken() {
      if (window.history.state && window.history.state.cartDrawerOpen) massUrlImKorbfenster = true;
    }

    function massAusUrl(ersetzen) {
      if (ersetzen) {
        if (inBreite) inBreite.value = '';
        if (inLaenge) inLaenge.value = '';
        var ersteForm = root.querySelector('input[name^="tp-ek-form-"]');
        if (ersteForm) ersteForm.checked = true;
        var ersteEcke = root.querySelector('input[name^="tp-ek-radius-"]');
        if (ersteEcke) ersteEcke.checked = true;
        if (bandWahl) band = null;
      }
      var sp = new URLSearchParams(window.location.search);
      var ausForm = sp.get('form');
      // Raummass gibt es nur als Rechteck: das Mass einer anderen Form bleibt draussen.
      if (art === 'raummass' && ausForm && ausForm !== 'rechteck') return;
      // Nur Formen mit eigenem Mass und nur, was das Produkt als Kachel anbietet.
      if (art !== 'raummass' && /^[a-z-]+$/.test(ausForm || '') && !/^(organisch|schablone|skizze)$/.test(ausForm)) {
        var formInput = root.querySelector('input[name^="tp-ek-form-"][value="' + ausForm + '"]');
        if (formInput) formInput.checked = true;
        // Bietet das Produkt die Form nicht an, darf ihr Mass nicht als Rechteck
        // bestellbar werden (Review PR 2418).
        else return;
      }
      var ausRadius = sp.get('radius');
      if (/^(10|20|30)$/.test(ausRadius || '')) {
        var radiusInput = root.querySelector('input[name^="tp-ek-radius-"][value="' + ausRadius + '"]');
        if (radiusInput) radiusInput.checked = true;
      }
      if (bandWahl && !band) {
        band = baender.filter(function (b) { return bandText(b, ' ') === sp.get('band'); })[0] || null;
      }
      if (ersetzen && bandWahl) {
        root.querySelectorAll('input[name="' + uid + '-band"]').forEach(function (input) {
          input.checked = !!band && input.value === (band.nr || band.name);
        });
        if (q('[data-band-name]')) q('[data-band-name]').textContent = band ? bandText(band, ' · ') : bandNameLeer;
      }
      function cm(key) {
        var raw = sp.get(key) || '';
        var n = /^\d+$/.test(raw) ? Number(raw) : 0;
        // Kategorie-Uebermasse bis 2000 cm wie bisher zur vorhandenen Masswarnung durchlassen.
        return Number.isSafeInteger(n) && n >= minCm && n <= Math.max(2000, maxW, maxL) ? n : 0;
      }
      var uw = cm('breite');
      var ul = cm('laenge');
      if (inBreite && !inBreite.value && uw) inBreite.value = String(uw);
      if (inLaenge && !inLaenge.value && ul) inLaenge.value = String(ul);
    }

    function rechnen() {
      target = aktuelleVariante();
      musterFarbeAktualisieren(d.produkt_id, target);
      // Laufende Wartezeit der Vorab-Anlage endet; nur eine gueltige Rechnung startet sie neu.
      if (vorab) vorab.melden('', null);
      if (fehlerSteht && !inFlight) {
        fehlerSteht = false;
        cta.classList.remove('is-error');
        grundZeigen(cta, '');
      }
      // Stehen andere Werte in den Feldern (Adresse, Zurueck-Navigation), ist es kein vorbelegtes Mass mehr.
      if (vorbelegt && (inBreite.value !== String(vorMass.w) || inLaenge.value !== String(vorMass.l))) vorbelegungEnde(false);
      maxW = (target && Number(target.max_breite_cm) > 0) ? Number(target.max_breite_cm) : d.max_breite_cm;
      var f = form();
      var beispiel = q('[data-formbeispiel]');
      if (beispiel && beispiel.dataset?.formbeispiel) {
        beispiel.dataset.auswahl = target && String(target.id) === beispiel.dataset.formbeispiel ? f : '';
      }
      // Fail closed: fremde oder nicht freigegebene Variante - weder Angebot noch Anfrage.
      if (formSchritt) formSchritt.hidden = !target || formSchrittAus;
      if (!target) {
        konfig.hidden = true;
        if (anfrage) anfrage.hidden = true;
        stand = null;
        massMelden(null);
        return;
      }
      anfrageZeigen(f);
      nummerieren();
      if (anfrageDaten(f, anfrageFormen, M)) { stand = null; massMelden(null); return; }

      var rund = f === 'rund';
      var eingabeArt = M.eingabe(f);
      var einMass = eingabeArt !== 'seiten';
      var massWort = MASSWORT[eingabeArt];
      laengeTeile.forEach(function (el) { el.hidden = einMass; });
      labelBreite.textContent = massWort;
      var radiusBox = q('[data-radius]');
      if (radiusBox) radiusBox.hidden = f !== 'abgerundete-ecken';
      // Kleinstes und groesstes Mass des ersten Felds.
      var feld = einMass && !rund
        ? M.masseGrenzen(f, { minW: minCm, minL: minCm, maxW: maxW, maxL: maxL, richtung: rollenRichtung })
        : { min: minCm, max: maxW };
      // Geprueft wird nicht Breite gegen maxW, sondern kuerzere Seite gegen maxW
      // und laengere gegen maxL (pruefeMasse, tp-masstepich-rechnung.js). Das
      // alte "bis 390 × 500 cm" las sich wie eine feste Zuordnung Breite/Laenge
      // und liess 500 × 390 unmoeglich aussehen, obwohl es zulaessig ist.
      var einMassGrenzen = 'Möglich: ' + (DURCHMESSER[f] ? 'Ø' : massWort) + ' ' + feld.min + ' bis ' + feld.max + ' cm' +
        (f === 'halbrund' ? ' (gerade Seite), die Tiefe ist die halbe Breite' : '');
      grenzen.textContent = rund
        ? 'Möglich: Ø ' + minCm + ' bis ' + maxW + ' cm'
        : einMass ? einMassGrenzen
        : rollenRichtung === 'laengs' ? 'Möglich: Breite bis ' + maxW + ' cm, Länge bis ' + maxL + ' cm.'
        : klappweg ? 'Möglich: ' + minCm + ' bis ' + maxW + ' cm, die längere Seite bis ' + maxL + ' cm'
        : 'Möglich: kürzere Seite bis ' + maxW + ' cm, längere bis ' + maxL + ' cm (Reihenfolge egal)';
      groessenAufbauen(rund ? 'rund' : !einMass ? 'eckig' : eingabeArt === 'durchmesser' ? 'durchmesser' : 'keine');

      var b = lesen(inBreite);
      // Bei einem Mass ist die zweite Seite die der Box (umschliessendes Rechteck).
      var l = einMass ? { wert: b.wert ? M.boxCm(f, b.wert).l : 0, komma: false, ungueltig: false } : lesen(inLaenge);
      // Vorlage einfassung: "= 2,00 m" unter dem Feld - wer Meter statt Zentimeter tippt, sieht es sofort.
      [['[data-echo-breite]', b.wert], ['[data-echo-laenge]', einMass ? 0 : l.wert]].forEach(function (e) {
        var echo = klappweg ? q(e[0]) : null;
        if (!echo) return;
        echo.hidden = false;
        echo.textContent = e[1] > 0 && e[1] <= 99999 ? '= ' + fmt(e[1] / 100) + ' m' : '';
      });
      if (groessen) {
        groessen.querySelectorAll('button').forEach(function (btn) {
          var aktiv = +btn.getAttribute('data-w') === b.wert && (einMass || +btn.getAttribute('data-l') === l.wert);
          btn.setAttribute('aria-pressed', aktiv ? 'true' : 'false');
        });
      }
      var fehlerListe = [];
      if (b.komma || l.komma) fehlerListe.push('Bitte ganze Zentimeter ohne Komma eingeben, zum Beispiel 250.');
      if (b.ungueltig) fehlerListe.push(massWort + ' mindestens ' + feld.min + ' cm.');
      if (l.ungueltig) fehlerListe.push('Länge mindestens ' + minCm + ' cm.');
      var eingegeben = b.wert > 0 && (einMass || l.wert > 0);
      // Rundgang 06.11. (NM-06): ein zu kurzes Einzelmass sofort melden, nicht erst,
      // wenn auch das zweite Mass steht (dann prueft pruefeMasse unten). Nicht
      // waehrend das Feld noch den Fokus hat - "2" auf dem Weg zu "250" ist kein Fehler.
      if (!eingegeben && !fehlerListe.length) {
        var aktiv = document.activeElement;
        if (b.wert > 0 && b.wert < feld.min && aktiv !== inBreite) fehlerListe.push(massWort + ' mindestens ' + feld.min + ' cm.');
        if (!einMass && l.wert > 0 && l.wert < minCm && aktiv !== inLaenge) fehlerListe.push('Länge mindestens ' + minCm + ' cm.');
      }
      var eingabeFehler = fehlerListe.length > 0;
      var massFehler = eingabeFehler;
      if (eingegeben && !fehlerListe.length) {
        fehlerListe = M.pruefeMasse({ form: f, w: b.wert, l: l.wert, maxW: maxW, maxL: maxL, minW: minCm, minL: minCm, maxKg: maxKg, kgProQm: kgProQm, richtung: rollenRichtung });
        // Der Eckradius passt hoechstens in die halbe kuerzere Seite.
        var eckeMax = Math.floor(Math.min(b.wert, l.wert) / 2);
        if (f === 'abgerundete-ecken' && !fehlerListe.length && Number(eckradius()) > eckeMax) {
          fehlerListe = ['Bei diesem Maß ist der Eckradius höchstens ' + eckeMax + ' cm.'];
        }
        massFehler = fehlerListe.length > 0;
      }
      // Bis hierher stehen nur Massfehler in der Liste; was folgt, sind Liefer- und
      // Servicemeldungen (getrennte Anzeige weiter unten).
      var massAnzahl = fehlerListe.length;
      if (!target.available)fehlerListe.push('Diese Farbe ist derzeit nicht lieferbar.');
      // TP-005: unabhaengig von Mass-/Farbzustand sichtbar - ein ausgefallener
      // konfigurierter Service ist kein Eingabefehler des Kunden.
      if (kettelServiceFailed) fehlerListe.push('Die Kettelung ist aktuell nicht verfügbar. Bitte kurz bei uns melden.');
      if (pauschaleFailed) fehlerListe.push(W.dieser + ' ist aktuell nicht bestellbar. Bitte kurz bei uns melden.');
      // Zuschnitt mit Preis: nur genau eine Einheit des gewaehlten Massprodukts,
      // sonst stimmte der Endpreis nicht mehr (fail closed).
      var zsPreisFalsch = !!zuschnitt && !zuschnittFailed && zsPreisCent > 0 &&
        !!target && parseInt(target.price, 10) !== zsPreisCent;
      if (zuschnittFailed || zsPreisFalsch) fehlerListe.push(W.dieser + ' ist aktuell nicht bestellbar. Bitte kurz bei uns melden.');
      // Restbestand der Rolle: erst nach gueltiger Eingabe pruefen, sonst
      // stuende die Meldung schon vor dem ersten Mass da.
      var zs = null;
      if (zuschnitt && !zuschnittFailed && eingegeben && !fehlerListe.length) {
        zs = M.rollenZuschnitt(f, b.wert, l.wert, zsRolle, zsVarianten, rollenRichtung);
        if (!zs || !zs.ausreichend) {
          fehlerListe.push(zsMaxCm > 0
            ? 'Für dieses Maß reicht die Rolle nicht mehr: noch ' + fmt(zsMaxCm / 100) + ' m Rollenlänge (' + fmt(zsRolle / 100) + ' m breit) verfügbar.'
            : 'Diese Rolle ist ausverkauft.');
          // "Reicht nicht mehr" haengt am Mass und steht deshalb am Feld.
          if (zsMaxCm > 0) massAnzahl = fehlerListe.length;
        }
      }
      // Anzeige getrennt: Massfehler direkt am Feld, je Meldung eine Zeile; Liefer-
      // und Servicemeldungen beim Kaufknopf. fehlerListe bleibt, wie sie ist - an ihr
      // haengt unten die Sperre.
      var massZeilen = fehlerListe.slice(0, massAnzahl);
      var serviceZeilen = fehlerListe.slice(massAnzahl);
      var meterHinweis = meterVerdacht(inBreite, 'breite', feld.min) || (!einMass && meterVerdacht(inLaenge, 'laenge', minCm));
      // Steht ein gueltiges Mass da, braucht es den Hinweis nicht mehr.
      if (meterHinweis && eingegeben && !massZeilen.length) meterHinweis = false;
      if (meterHinweis) massZeilen = [METER_HINWEIS];
      fehler.textContent = massZeilen.join('\n');
      // Vor der ersten Eingabe keine Meldung: Massfehler gibt es erst, wenn etwas
      // eingegeben ist oder die Eingabe selbst das Problem ist (Komma, 0, negativ).
      fehler.hidden = !massZeilen.length;
      if (serviceHinweis) {
        serviceHinweis.textContent = serviceZeilen.join('\n');
        serviceHinweis.hidden = !serviceZeilen.length;
      }
      // Screenreader: das Feld selbst meldet ein ungueltiges Mass, die Meldung
      // haengt per aria-describedby am Feld (Liquid). Nur Massfehler, nicht
      // Liefer- oder Servicefehler.
      // Paket C: nur das Feld markieren, das den Fehler traegt. Jede Seite wird
      // fuer sich gegen die Grenzen gehalten (die andere auf dem Mindestmass);
      // passt jede fuer sich und nur die Kombination nicht (beide Seiten zu
      // lang, Gewicht, Eckradius), gilt der Fehler beiden Feldern. Reine
      // Anzeige fuer Vorleseprogramme - an fehlerListe aendert das nichts.
      var seiteFalsch = function (x, w, l) {
        if (x.komma || x.ungueltig) return true;
        if (!(x.wert > 0)) return false;
        return M.pruefeMasse({ form: f, w: w, l: l, maxW: maxW, maxL: maxL, minW: minCm, minL: minCm, richtung: rollenRichtung }).length > 0;
      };
      var breiteFalsch = seiteFalsch(b, b.wert, einMass ? l.wert : minCm) || (b.wert > 0 && b.wert < feld.min);
      var laengeFalsch = !einMass && seiteFalsch(l, minCm, l.wert);
      var beideFalsch = !breiteFalsch && !laengeFalsch;
      var zeigtMassFehler = (massFehler || meterHinweis) && !fehler.hidden;
      if (inBreite) inBreite.setAttribute('aria-invalid', zeigtMassFehler && (breiteFalsch || beideFalsch) ? 'true' : 'false');
      if (inLaenge) inLaenge.setAttribute('aria-invalid', zeigtMassFehler && (laengeFalsch || beideFalsch) ? 'true' : 'false');

      // TP-005: ein ausgefallener konfigurierter Kettelservice macht die
      // Konfiguration ungueltig - stand bleibt null (unten), rechnung/cta
      // bleiben verborgen, hinzufuegen() kann also nicht auslösen.
      var gueltig = eingegeben && !fehlerListe.length && !!target && target.available &&
        parseInt(target.price, 10) > 0 && !kettelServiceFailed && !pauschaleFailed && !zuschnittFailed &&
        (!zuschnitt || !!(zs && zs.ausreichend));
      var startpreis = document.querySelector('[data-tp-mass-startpreis]');
      // Der ab-Preis weicht dem Endpreis; ein Preis je m2 (Kante inklusive) bleibt stehen.
      if (startpreis) startpreis.hidden = gueltig && !vorbelegt && !startpreis.querySelector('[data-tp-ab-m2-cent]');
      zeichnen(f, gueltig ? b.wert : BEISPIEL.w, gueltig ? l.wert : (einMass ? M.boxCm(f, BEISPIEL.w).l : BEISPIEL.l), !gueltig);
      // Die Kacheln rechnen mit jedem eingegebenen Mass, auch wenn es nur fuer diese
      // Kante nicht passt - dann zeigen sie, welche Kante es kann.
      kantenAktualisieren(eingegeben && !eingabeFehler ? { f: f, w: b.wert, l: l.wert, r: f === 'abgerundete-ecken' ? Number(eckradius()) || 0 : 0 } : null, vorbelegt);
      massMelden(gueltig && !vorbelegt ? { f: f, w: b.wert, l: l.wert } : null);

      var bandFehlt = bandWahl && !band;
      if (!gueltig) {
        stand = null;
        // Der Kaufknopf bleibt verborgen und gesperrt (Sicherung). Sichtbar sind die
        // Preisbox mit Strich und der Platzhalter, der sagt, was fehlt - ausser eine
        // Liefer- oder Servicemeldung erklaert es schon.
        preisLeeren();
        cta.hidden = true;
        grundZeigen(cta, '');
        cta.disabled = true;
        // Fehlt bei zwei Seiten nur eine, nennt der Knopf sie; er fuehrt zum leeren Feld.
        var fehlt = eingabeArt === 'seiten' && !b.wert !== !l.wert ? (b.wert ? 'Länge' : 'Breite') : '';
        hinweisKnopf(serviceZeilen.length ? '' : massZeilen.length ? 'Bitte Maße prüfen' : fehlt ? 'Bitte ' + fehlt + ' eingeben' : !eingegeben ? (klappweg ? 'Bitte ' + (b.wert > 0 ? 'Länge' : massWort) + ' eingeben' : 'Bitte Maße eingeben') : '');
        return;
      }

      var flaeche = M.abrechnungsflaecheM2(f, b.wert, l.wert);
      // Angezeigt und in den Warenkorb geschrieben wird, was abgerechnet wird:
      // die Flaeche aufgerundet auf 0,01 m2 (201 x 301 cm -> 6,06 m2).
      var abgerechnet = M.mengeHundertstelM2(flaeche) / 100;
      var preis = parseInt(target.price, 10);
      var radius = f === 'abgerundete-ecken' ? Number(eckradius()) || 0 : 0;
      var kante = M.umfangM(f, b.wert, l.wert, radius);
      // Eine Rechnung fuer alles (Rechenkern): Die Kante wird zentimetergenau
      // abgerechnet (Preis je 0,01 lfm, eigene Warenkorbzeile), der Mindestpreis
      // gilt fuer den Auftrag (die Kante zaehlt mit, nur der Rest hebt die
      // Materialmenge an), der Formzuschlag kommt obendrauf - berechnet aus dem
      // Variantenpreis, der wirklich berechnet wird (der Streichpreis nennt
      // denselben Zuschlag).
      var rg = M.rechnung({
        form: f, w: b.wert, l: l.wert, radius: radius, preisCent: preis,
        mindestCent: mindestCent, kettelCent: kettel ? parseInt(kettel.price, 10) : 0,
        pauschaleCent: pauschaleCent, formzuschlag: formzuschlag
      });
      var kantenEinheiten = kettel ? rg.kanteEinheiten : 0;
      var kettelCent = rg.kettelCent;
      var menge = rg.menge;
      var zuschlagCent = rg.zuschlagCent;
      // Doppelt gesichert (die Form steht dann schon in anfrageFormen): ungueltige
      // Regel oder Zuschlag ohne Serviceprodukt - kein Preis, kein Kauf.
      if (rg.gesperrt || (zuschlagCent > 0 && !fzProduktOk)) {
        stand = null;
        preisLeeren();
        cta.hidden = true;
        cta.disabled = true;
        hinweisKnopf('');
        return;
      }
      var summe = rg.summeCent;
      var mindest = menge > M.mengeHundertstelM2(flaeche);
      var masse = rund ? 'Ø ' + b.wert + ' cm' : b.wert + ' × ' + l.wert + ' cm';

      // Die Kundenansicht zeigt nur den Endpreis; die Aufschluesselung ist entfernt.
      var rh = q('[data-rund-hinweis]');
      if (rh) {
        rh.hidden = f === 'rechteck';
        // Wortlaut Inhaber 2026-12-14 (Issue 3017): gilt nur, wenn die Kante als
        // eigene Zeile nach ihrer echten Kontur berechnet wird (rg.kettelCent).
        // Sonst steckt sie im Flaechenpreis - dort bleibt der Text aus dem Block.
        if (typeof rh.tpTextOhneKante !== 'string') rh.tpTextOhneKante = rh.textContent;
        rh.textContent = rg.kettelCent > 0
          ? 'Den Teppichboden berechnen wir bei dieser Form als umschließendes Rechteck – so viel wird zugeschnitten. Die Kante berechnen wir nach ihrer tatsächlichen Länge.'
          : rh.tpTextOhneKante;
      }
      // Ist der Mindestpreis genau eine ganze Flaeche zum m2-Preis (Hersteller: Vorwerk 3 m2,
      // JAB 1 m2), heisst er so - das versteht der Kunde besser als ein Betrag.
      var preisM2Cent = preis * 100;
      var minM2 = preisM2Cent > 0 ? mindestCent / preisM2Cent : 0;
      var minFlaeche = !kettel && !pauschale && minM2 >= 1 && Math.abs(minM2 - Math.round(minM2)) < 1e-9 ? Math.round(minM2) : 0;
      var mh = q('[data-mindest-hinweis]');
      if (mh) {
        mh.hidden = !mindest;
        if (mindest) {
          mh.textContent = minFlaeche
            ? W.plural + ' unter ' + fmt(minFlaeche, 0) + ' m² berechnet der Hersteller mit ' + fmt(minFlaeche, 0) + ' m².'
            : 'Mindestpreis ' + euro(mindestCent) + ' für kleine ' + W.plural + '.';
        }
      }
      // Material- und Serviceabzug getrennt (Codex-Review 05.12.2026): Die Flaeche
      // bekommt den Abzug nur, wenn der Teppich in der Aktion ist und keinen eigenen
      // Streichpreis traegt. Die Servicezeilen bekommen ihn, sobald der Rabatt sie
      // trifft - auch bei eigenem Streichpreis und bei Teppichen ausserhalb der Aktion.
      // Laufen zwei Aktionen zugleich, gilt fuer den Service der hoehere Satz - wie
      // preisFuer in assets/tp-teppich-rechner.js.
      var materialPromille = (aktionPromille > 0 && !(parseInt(target.compare_at_price, 10) > preis)) ? aktionPromille : 0;
      var kettelEinzel = kettel ? parseInt(kettel.price, 10) : 0;
      var aktionAbzug = (materialPromille > 0
        ? M.aktionAbzugCent({
          // Kostet der Rollenzuschnitt eine Einheit, steht sie in der Zuschnittzeile
          // (nicht in der Aktion) - die Hauptzeile hat dann eine Einheit weniger.
          menge: Math.max(0, menge - (zuschnitt && zsPreisCent > 0 ? 1 : 0)), preisCent: preis,
          promille: materialPromille, service: false
        })
        : 0) + M.aktionAbzugCent({
          menge: 0, preisCent: 0, kanteEinheiten: kantenEinheiten, kettelCent: kettelEinzel, pauschaleCent: pauschaleCent,
          promille: Math.max(servicePromille, aktionService ? aktionPromille : 0), service: true
        });
      q('[data-summe]').textContent = euro(summe - aktionAbzug);
      var rz = q('[data-rechenzeile]');
      if (rz) {
        // Mit Aktionsabzug passt "m² × €/m²" nicht mehr zum Endpreis - dann nur der Preis.
        var zeile = !aktionAbzug && !kettel && !pauschale && !zuschlagCent && (!mindest || minFlaeche > 0);
        rz.hidden = !zeile;
        rz.textContent = !zeile ? ''
          : mindest ? fmt(minFlaeche) + ' m² × ' + fmt(preis, 0) + ' €/m² (Mindestfläche)'
          : fmt(abgerechnet) + ' m² × ' + fmt(preis, 0) + ' €/m²' + (f !== 'rechteck' ? ' (umschließendes Rechteck)' : '');
      }
      // Aktion: derselbe Teppich zum alten Variantenpreis, dieselbe Rechnung. Liquid liefert
      // compare_at_price nur bei aktiver Aktion. Greift beim alten Preis der Mindestpreis,
      // gibt es keinen Streichpreis - die Rundung ergaebe sonst einen Cent-"Rabatt".
      // Der Formzuschlag ist in beiden Summen derselbe: der Rabatt gilt nicht fuer ihn.
      var summeAlt = q('[data-summe-alt]');
      var streichpreisSichtbar = false;
      if (summeAlt) {
        var preisAlt = parseInt(target.compare_at_price, 10);
        var zeigen = false;
        if (aktionAbzug > 0) {
          summeAlt.textContent = euro(summe);
          summeAlt.setAttribute('aria-label', 'statt ' + euro(summe));
          zeigen = true;
        } else if (preisAlt > preis) {
          var mengeAlt = M.mengeMitMindestpreis(flaeche, preisAlt, Math.max(0, mindestCent - kettelCent));
          var altSumme = mengeAlt * preisAlt + kettelCent + pauschaleCent + zuschlagCent;
          if (mengeAlt === M.mengeHundertstelM2(flaeche) && altSumme > summe) {
            summeAlt.textContent = euro(altSumme);
            summeAlt.setAttribute('aria-label', 'statt ' + euro(altSumme));
            zeigen = true;
          }
        }
        summeAlt.hidden = !zeigen;
        streichpreisSichtbar = zeigen;
      }
      // Kettelteppich aus Restrolle: Ersparnis der Ware gegenueber der UVP der Rolle,
      // nur fuer die echte Flaeche (ohne Mindestpreis, Kettelkante, Zuschlag), auch
      // waehrend einer Aktion (Benutzer 2026-12-06: UVP soll sichtbar sein).
      var uvpZeile = q('[data-uvp-ersparnis]');
      if (uvpZeile) {
        var uvpM2Cent = parseInt(d.uvp_m2_cent, 10) || 0;
        var uvpEinheiten = M.mengeHundertstelM2(flaeche);
        // Gegen den Warenpreis, den der Kunde zahlt: laeuft eine Aktion auf den Teppich,
        // nach ihrem Abzug (gerechnet wie im Warenkorb).
        var uvpWareCent = uvpEinheiten * preis - (materialPromille > 0
          ? M.aktionAbzugCent({ menge: uvpEinheiten, preisCent: preis, promille: materialPromille, service: false })
          : 0);
        var uvpSparCent = Math.round(uvpEinheiten * uvpM2Cent / 100 - uvpWareCent);
        // Nur ohne Streichpreis daneben und wenn UVP x Flaeche ueber dem Endpreis liegt
        // (Inhaber 2026-12-08, w-581): zwei Vergleichsbasen nebeneinander und eine UVP-Summe
        // unter dem Endpreis waeren fuer Kunden nicht nachvollziehbar.
        var uvpSummeCent = Math.round(uvpEinheiten * uvpM2Cent / 100);
        var uvpZeigen = uvpM2Cent > 0 && uvpSparCent > 0 && !streichpreisSichtbar && uvpSummeCent > summe - aktionAbzug;
        uvpZeile.hidden = !uvpZeigen;
        uvpZeile.textContent = uvpZeigen
          ? 'statt UVP ' + euro(uvpM2Cent) + '/m² · bei ' + fmt(uvpEinheiten / 100) + '\u00a0m² sparen Sie ' + euro(uvpSparCent)
          : '';
      }
      // Nur den Endpreis zeigen. Bei Aktionen die eingeschraenkte Rabattbasis nennen.
      var zh = q('[data-zuschlag-hinweis]');
      if (zh) {
        zh.hidden = !(aktionLaeuft && zuschlagCent > 0);
        zh.textContent = zh.hidden ? '' : 'Der Aktionsrabatt gilt nur für den Teppich, nicht für den zusätzlichen Formzuschnitt.';
      }
      rechnung.hidden = false;
      preisTitel('Ihr Preis für ' + masse);
      if (klappweg) rechnung.removeAttribute('data-leer');

      stand = {
        form: f, w: b.wert, l: l.wert, flaeche: abgerechnet, menge: menge,
        kante: kante, kantenEinheiten: kantenEinheiten, masse: masse, mindest: mindest,
        zuschnitt: zs, radius: f === 'abgerundete-ecken' ? eckradius() : '',
        zuschlagCent: zuschlagCent,
        // Angezeigter Endpreis in Cent - die Festpreis-Zeile muss genau ihn treffen.
        endCent: summe - aktionAbzug
      };
      cta.hidden = false;
      hinweisKnopf('');
      cta.disabled = inFlight || bandFehlt;
      // Der Preis steht direkt darueber unter "Ihr Preis" - im Knopf waere er doppelt (Inhaber 2026-09-20).
      // Gleiche Schrift nicht neu schreiben: Rundet das Feld beim Tipp auf den Knopf auf (300.5),
      // meldet Safari sonst keinen Klick (qa/tests/tp-einfass-erster-klick.test.mjs).
      var knopfText = bandFehlt ? 'Bitte Bandfarbe wählen' : 'In den Warenkorb';
      if (!inFlight && cta.textContent !== knopfText) cta.textContent = knopfText;
      festpreisVorab();
    }

    // Der Lieferschein kennt line_item.properties nicht - das Feld ist dort NIL
    // (belegt am 2026-09-16, siehe domains/shopify/benachrichtigungen/
    // bestelldokumente.md). Was mit ins Paket soll, muss Auftragsdaten sein:
    // order.attributes. Die Zeile traegt ihre Zuschnittangabe selbst
    // (_Zuschnitt unter ihrer _Gruppe); assets/tp-zuschnitt-abgleich.js macht
    // daraus genau ein Attribut "Zuschnitt <Gruppe>" je Zeile und raeumt
    // Attribute entfernter Zeilen ab. Solange beides nicht passt, sperrt
    // snippets/tp-cart-gruppe.liquid den Checkout. Die Rollenbreite bleibt
    // bewusst draussen - sie ist eine interne Angabe fuer die Werkstatt.
    function zuschnittAbgleichen() {
      if (window.TPZuschnitt) return window.TPZuschnitt.abgleichen();
      return Promise.reject(new Error('Abgleich-Skript fehlt'));
    }

    // Festpreis-Zeile (docs/weiterentwicklung/kasse-festpreis-zeile.md): Statt
    // Teppich (Menge in 0,01 m2) plus Kettelservice (Menge in 0,01 lfm) kommt ein
    // Artikel mit dem fertigen Preis und Menge 1 in den Warenkorb - die Kasse
    // zeigt dann eine Zeile. Den Artikel legt der Server an (apps/tp-festpreis),
    // er rechnet aus Shopify-Daten selbst nach. Rueckfall auf die bisherigen
    // Zeilen (Ergebnis null), wenn die Adresse fehlt, die Konfiguration nicht zu
    // Stufe 1 gehoert, der Server nicht in 4 s antwortet oder sein Preis nicht
    // genau der angezeigte ist. Der Kauf bleibt immer moeglich.
    // Gilt die Festpreis-Zeile fuer die aktuelle Eingabe ueberhaupt (Stufe 1)?
    function festpreisMoeglich() {
      if (!d.festpreis_url || !d.handle || !stand || !target) return false;
      // Stufe 3: alle Formen mit Preis (Formzuschlag steckt im Festpreis); Anfrageformen kommen nie hierher.
      if (d.art !== 'ketteln' || FESTPREIS_FORMEN.indexOf(stand.form) < 0) return false;
      // Eine Rolle darf nur durch ein bestätigtes Bestandsbundle ersetzt werden.
      if (stand.zuschnitt && (d.rollen_bundle !== true || !stand.zuschnitt.ausreichend ||
        !stand.zuschnitt.variante || !(stand.zuschnitt.variante.cm > 0))) return false;
      // Mit Zuschlag nur, wenn das Serviceprodukt kaufbar ist (der Rechner rechnet ihn sonst nicht).
      if (stand.zuschlagCent > 0 && !fzProduktOk) return false;
      return typeof window.fetch === 'function' && typeof window.AbortController === 'function';
    }
    // Eckradius nur bei abgerundeten Ecken (der Dienst nimmt nur 10, 20, 30).
    function festpreisRadius() { return stand.form === 'abgerundete-ecken' ? parseInt(stand.radius, 10) || 0 : 0; }
    function festpreisSchluessel() { return target.id + '|' + stand.form + '|' + stand.w + '|' + stand.l + '|' + festpreisRadius() + (stand.zuschnitt ? '|rolle:' + stand.zuschnitt.variante.cm : ''); }
    function festpreisAnfrageDaten() {
      var anfrage = { produkt: d.handle, variante: String(target.id), form: stand.form, w: stand.w, l: stand.l };
      if (stand.form === 'abgerundete-ecken') anfrage.radius = festpreisRadius();
      if (stand.zuschnitt) anfrage.zuschnittCm = Number(stand.zuschnitt.variante.cm);
      return anfrage;
    }
    // Antwort des Dienstes oder null (kein ok, Fehler, laenger als 4 s).
    function festpreisFragen(anfrage) {
      var abbruch = new AbortController();
      var uhr = setTimeout(function () { abbruch.abort(); }, 4000);
      return fetch(d.festpreis_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(anfrage),
        signal: abbruch.signal
      })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (r) { clearTimeout(uhr); return r && r.ok === true && r.variante > 0 ? r : null; })
        .catch(function () { clearTimeout(uhr); return null; });
    }
    var vorab = vorabPlaner({
      frage: festpreisFragen, max: 3, pauseMs: 2000,
      setTimeout: function (f, ms) { return setTimeout(f, ms); },
      clearTimeout: function (u) { clearTimeout(u); }
    });
    // Nach jeder Rechnung: Hat der Kunde selbst ein Mass eingegeben (kein nur
    // vorbelegtes, keines aus der Adresse) und ist es kaufbar, den Artikel vorab anlegen lassen.
    function festpreisVorab() {
      var bereit = massEingegeben && !vorbelegt && !inFlight && festpreisMoeglich() && target.available && !(bandWahl && !band);
      if (bereit) vorab.melden(festpreisSchluessel(), festpreisAnfrageDaten());
      else vorab.melden('', null);
    }

    function festpreisZeile(zeilen, p) {
      var nichts = Promise.resolve(null);
      if (!festpreisMoeglich()) return nichts;
      // Nur Teppich, dazu hoechstens je einmal Kettelservice und Formzuschlag; jede weitere Zeile heisst
      // Rueckfall. Die Zusatzzeilen entfallen: Kante und Zuschlag stecken im Festpreis.
      var rolle = stand.zuschnitt && stand.zuschnitt.variante;
      var rollenDa = 0;
      var kettelDa = 0;
      var zuschlagDa = 0;
      for (var zi = 1; zi < zeilen.length; zi++) {
        if (d.kettel && zeilen[zi].id === d.kettel.id) kettelDa++;
        else if (fzProdukt && zeilen[zi].id === fzProdukt.id) zuschlagDa++;
        else if (rolle && zeilen[zi].id === rolle.id && zeilen[zi].quantity === 1) rollenDa++;
        else return nichts;
      }
      if (rollenDa !== (rolle ? 1 : 0) || (rolle && String(rolle.cm) !== p._Rollenzuschnitt)) return nichts;
      if (kettelDa > 1 || zuschlagDa > 1 || (zuschlagDa === 1) !== (stand.zuschlagCent > 0)) return nichts;
      var soll = stand.endCent;
      var anfrage = festpreisAnfrageDaten();
      // Eine Anfrage je Mass (laufende oder fertige Vorab-Anfrage, sonst neu) und
      // ab dem Tipp hoechstens 4 s Wartezeit bis zum Rueckfall.
      var antwort = mitFrist(vorab.sofort(festpreisSchluessel(), anfrage), 4000, function (f, ms) { return setTimeout(f, ms); });
      return antwort.then(function (r) {
        if (!r || r.preisCent !== soll) return null;
        if (rolle) {
          if (r.zuschnittCm !== anfrage.zuschnittCm || !r.properties ||
            String(r.properties._RollenverbrauchCm) !== String(anfrage.zuschnittCm) ||
            r.properties._Rollenzuschnitt) return null;
        } else if (r.zuschnittCm != null || (r.properties && r.properties._RollenverbrauchCm)) return null;
        var props = {};
        // Alle Angaben versteckt (Unterstrich): Name, Farbe und Mass stehen schon im
        // Artikel ("Sand Hell · 200 × 300 cm, gekettelt"). Warenkorb und Kasse zeigen
        // dann nur diese eine Zeile (Benutzer 2026-12-11); Bestellmail und Control
        // Center lesen die versteckten Angaben.
        Object.keys(p).forEach(function (k) { props[k.charAt(0) === '_' ? k : '_' + k] = p[k]; });
        // Der Zuschlag steckt im Festpreis; ohne Zuschlagzeile darf die Zeile ihn nicht als Pflicht nennen.
        delete props['_Formzuschlag'];
        if (rolle) delete props['_Rollenzuschnitt'];
        Object.keys(r.properties || {}).forEach(function (k) { if (k.charAt(0) === '_') props[k] = String(r.properties[k]); });
        return { id: r.variante, quantity: 1, properties: props };
      });
    }

    function zuschnittText(p) {
      var teile = [d.produkt];
      if (target && target.farbe) teile.push(target.farbe);
      // Ohne die Form saehe ein ovaler Teppich auf dem Lieferschein wie ein Rechteck aus.
      if (p['Form'] && p['Form'] !== FORM.rechteck) teile.push(p['Form']);
      if (p['Maße']) teile.push(p['Maße']);
      if (p['Eckradius']) teile.push('Eckradius ' + p['Eckradius']);
      if (p['Einfassung']) teile.push(p['Einfassung']);
      if (p['Bandfarbe']) teile.push('Band ' + p['Bandfarbe']);
      if (p['Fläche (abgerechnet)']) teile.push(p['Fläche (abgerechnet)']);
      return teile.filter(Boolean).join(' · ');
    }

    function ladefehler() {
      cta.textContent = 'Nicht hinzugefügt – erneut versuchen';
      cta.classList.add('is-error');
      clearTimeout(resetTimer);
      fehlerSteht = true;
      return cta.textContent;
    }

    function hinzufuegen() {
      if (inFlight) return;
      if (fehlerSteht) rechnen();
      // Eine andere Variante laedt noch: erst danach kaufen (assets/tp-kauf-warten.js).
      if (window.TPKaufWarten && window.TPKaufWarten.merken(d.produkt_id, {
        knopf: cta, rechnen: rechnen, kaufen: hinzufuegen, gescheitert: ladefehler,
        preis: function () { return (root.querySelector('[data-summe]') || cta).textContent; }
      })) return;
      if (!stand || !target || !target.available || (bandWahl && !band)) return;
      // Genau die Laenge, die als Menge der Kettelzeile abgerechnet wird.
      var kanteText = fmt(M.kanteEinheiten(stand.kante) / 100) + ' m';
      var p = {
        'Einfassung': W.art,
        'Form': FORM[stand.form],
        'Maße': stand.masse,
        // Bei angewandtem Mindestpreis ist die Warenkorbmenge groesser als die
        // gewuenschte Flaeche - die Property nennt beides, damit Admin-Menge
        // und Zeile zusammenpassen (50 x 50: 0,69 m² statt 0,25 m²).
        'Fläche (abgerechnet)': stand.mindest
          ? fmt(stand.menge / 100) + ' m² (Mindestpreis, gewünscht ' + fmt(stand.flaeche) + ' m²)'
          : fmt(stand.flaeche) + ' m²',
        'Kante umlaufend': kanteText
      };
      if (stand.radius) p['Eckradius'] = stand.radius + ' cm';
      if (d.wort === 'matte') delete p['Kante umlaufend'];
      if (art === 'raummass') {
        p.Art = 'Raummaß';
        p.Einfassung = 'ohne Einfassung';
        delete p['Kante umlaufend'];
      }
      if (target.farbnummer) p['Farbnummer'] = target.farbnummer;
      if (mitBand) p['Bandfarbe'] = bandFest || bandText(band, ' ');
      if (art === 'ketteln') p['Garn'] = 'Ton in Ton';
      if (kanteInklusive) p['Kettelung'] = 'im m²-Preis enthalten';
      if (art === 'cover') p['Vlies'] = 'inklusive';
      if (stand.mindest) p['Mindestpreis'] = 'angewendet';

      var menge = stand.menge;
      // Kostet der Zuschnitt eine Einheit (0,57 EUR), traegt er diese Einheit
      // des Teppichs: eine weniger in der Hauptzeile, Summe unveraendert. Die
      // Property "Fläche (abgerechnet)" nennt weiter die volle Flaeche.
      var zsEinheit = zuschnitt && zsPreisCent > 0 ? 1 : 0;
      if (zsEinheit) {
        if (menge <= zsEinheit || parseInt(target.price, 10) !== zsPreisCent) {
          // Sollte rechnen() schon abfangen; falls nicht, sichtbar sperren.
          fehler.textContent = W.dieser + ' ist aktuell nicht bestellbar. Bitte kurz bei uns melden.';
          fehler.hidden = false;
          cta.disabled = true;
          return;
        }
        menge -= zsEinheit;
        p['_Einheit im Zuschnitt'] = String(zsEinheit);
      }

      // Erklaerung fuer die Kasse (Codex-Analyse 10.12.): Shopify zeigt dort die
      // Rechenmenge ("599", "1000") und den Bundle-Bestandteil ("15 x ... Restposten").
      // Sichtbare Eigenschaften stehen in der Kasse unter der Position; im Warenkorb
      // blendet snippets/cart-products sie aus (dort stehen eigene Hinweise).
      p['Erklärung'] = 'Anzahl ' + menge + ' = ' + fmt(menge / 100) + ' m²'
        + (zsEinheit ? ' (dazu 0,01 m² in der Zuschnittzeile)' : '') + ' – ein Teppich';

      // Keine Rollenbreite an der Bestellung: bestellt wird das Fertigmass, ob aus
      // Rollenbreite oder Raummass geschnitten wird, entscheidet der Lieferant
      // (Inhaber 2026-10-14).

      // Jede Konfiguration bekommt eine eigene Gruppenkennung; an ihr haengt
      // das Zuschnitt-Attribut. Mit Kettelung teilen sich Teppich und Kante
      // die Kennung, bleiben im Warenkorb aber zwei nachvollziehbare Zeilen.
      var gruppe = 'K' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      p['_Gruppe'] = gruppe;
      p['_Zuschnitt'] = zuschnittText(p);
      var zeilen = [{ id: target.id, quantity: menge, properties: p }];
      var gesamtMenge = menge;
      if (kettel && stand.kantenEinheiten > 0) {
        zeilen.push({
          id: kettel.id,
          quantity: stand.kantenEinheiten,
          properties: {
            'Zu Teppich': d.produkt,
            'Farbe': target.farbe || '',
            'Kante umlaufend': kanteText,
            'Erklärung': 'Anzahl ' + stand.kantenEinheiten + ' = ' + kanteText + ' Kante – gehört zum Teppich darüber',
            '_Gruppe': gruppe
          }
        });
        gesamtMenge += stand.kantenEinheiten;
      }
      if (pauschale) {
        zeilen.push({
          id: pauschale.id,
          quantity: 1,
          properties: { 'Zu Teppich': d.produkt, 'Farbe': target.farbe || '', 'Maße': stand.masse, '_Gruppe': gruppe }
        });
        gesamtMenge += 1;
      }
      // Formzuschlag: Serviceprodukt zu 0,01 EUR, Menge = Zuschlag in Cent. Die
      // Hauptzeile nennt ihn in _Formzuschlag (wie _Rollenzuschnitt), damit
      // Warenkorb und Bestellmail eine fehlende oder zu kleine Zeile erkennen.
      if (stand.zuschlagCent > 0) {
        if (!fzProduktOk) return;
        p['_Formzuschlag'] = String(stand.zuschlagCent);
        zeilen.push({
          id: fzProdukt.id,
          quantity: stand.zuschlagCent,
          properties: {
            'Zu Teppich': d.produkt, 'Farbe': target.farbe || '', 'Form': FORM[stand.form],
            'Erklärung': 'Anzahl ' + stand.zuschlagCent + ' = ' + euro(stand.zuschlagCent) + ' Formzuschlag – gehört zum Teppich darüber',
            '_Gruppe': gruppe
          }
        });
        gesamtMenge += stand.zuschlagCent;
      }
      // Gemeinsamer Rollenbestand: die Bundle-Variante bucht den Verbrauch im
      // Checkout von der Rollenware ab. Die Hauptzeile nennt ihn ebenfalls
      // (_Rollenzuschnitt), damit Warenkorb und interne Mail eine fehlende
      // oder zu kleine Zuschnittzeile erkennen.
      if (zuschnitt) {
        var zsStand = stand.zuschnitt;
        if (!zsStand || !zsStand.ausreichend || !zsStand.variante) return;
        p['_Rollenzuschnitt'] = String(zsStand.variante.cm);
        zeilen.push({
          id: zsStand.variante.id,
          quantity: 1,
          properties: {
            'Zu Teppich': d.produkt,
            'Rollenzuschnitt': zsStand.variante.cm + ' cm',
            'Erklärung': 'nur die Abbuchung von unserer Rolle (' + zsStand.variante.cm + ' cm) – kein weiterer Teppich',
            '_Gruppe': gruppe
          }
        });
        gesamtMenge += 1;
      }
      // Shopify zeigt die zuletzt angelegte Zeile oben. Umgekehrt senden, damit
      // der Teppich vor seinem Kettelservice/Zuschnitt steht - sonst stand die
      // eingerueckte Kante als erste Position ueber dem Teppich.
      var koerper = zeilen.length > 1 ? { items: zeilen.slice().reverse() } : zeilen[0];

      clearTimeout(resetTimer);
      grundZeigen(cta, '');
      cta.classList.remove('is-error');
      inFlight = true;
      cta.disabled = true;
      cta.textContent = 'Wird hinzugefügt …';
      warenkorb.hidden = true;

      cta.setAttribute('aria-busy', 'true');
      var frist;
      var senden = function (k) {
        return fetch('/cart/add.js', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(k),
          signal: frist
        });
      };

      festpreisZeile(zeilen, p)
        .then(function (fp) {
          var legen = function (signal) {
            frist = signal;
            return legenMitRueckfall(senden, fp, koerper).then(function (erg) {
              if (erg.festpreis) gesamtMenge = 1;
              return erg.antwort;
            });
          };
          // Ungewisse Antwort: erst im Warenkorb nachsehen (assets/tp-einlegen.js).
          return typeof TPEinlegen === 'function' ? TPEinlegen(koerper, legen) : legen();
        })
        .then(function (r) {
          if (!r.ok) return ablehnung(r);
          return r.json();
        })
        .then(function (item) {
          // Messung (snippets/tp-funnel-events.liquid): nur dieser Zugang, egal wie spaet.
          document.dispatchEvent(new CustomEvent('tp:rechner-warenkorb', { detail: { rechner: 'einfassung' } }));
          // Erst wenn das Zuschnitt-Attribut nachweislich steht, geht der
          // Warenkorb auf. Schlaegt es fehl, bleibt der Artikel im Warenkorb,
          // der Checkout ist serverseitig gesperrt und der Kunde sieht es.
          return zuschnittAbgleichen().then(
            function () { return { item: item, ok: true }; },
            function () { return { item: item, ok: false }; }
          );
        })
        .then(function (erg) {
          // Fenster erst mit fertigem Inhalt oeffnen, sonst steht dort kurz "leer".
          return (window.TPWarenkorbAbschnitte ? window.TPWarenkorbAbschnitte() : Promise.resolve(null)).then(function (sections) {
            erg.sections = sections;
            return erg;
          });
        })
        .then(function (erg) {
          var item = erg.item;
          inFlight = false;
          cta.setAttribute('aria-busy', 'false');
          if (!erg.ok) {
            cta.textContent = 'Im Warenkorb – Zuschnittangabe nicht gespeichert, bitte im Warenkorb erneut abgleichen';
            cta.classList.add('is-error');
          } else {
            cta.textContent = 'Im Warenkorb';
            cta.classList.add('is-done');
          }
          warenkorb.hidden = false;
          document.dispatchEvent(new CustomEvent('cart:update', {
            bubbles: true,
            detail: { resource: item, sourceId: root.id, data: { itemCount: gesamtMenge, source: 'product-form-component', sections: erg.sections || undefined } }
          }));
          var drawer = document.querySelector('cart-drawer-component');
          if (drawer && typeof drawer.open === 'function') {
            fokusNachWarenkorb(drawer, cta);
            // Nur Fokus: Der Kaufknopf bleibt nach dem Kauf 3 s gesperrt ("Im Warenkorb"). Schliesst der
            // Kunde das Fenster schon vorher (Escape am Desktop), kann der gesperrte Knopf den Fokus
            // nicht annehmen und er laege bis zu 3 s auf BODY. Darum die Bestaetigung beim Schliessen beenden.
            if (erg.ok) {
              drawer.addEventListener('dialog:close', function () {
                if (!cta.classList.contains('is-done')) return;
                clearTimeout(resetTimer);
                cta.classList.remove('is-done', 'is-error');
                naechstesMass();
                rechnen();
              }, { once: true });
            }
            drawer.open();
          }
          // Neu rechnen statt alten Text zurueck: Eingaben koennen sich
          // inzwischen geaendert haben. Die Fehlermeldung bleibt laenger stehen.
          resetTimer = setTimeout(function () { cta.classList.remove('is-done', 'is-error'); if (erg.ok) naechstesMass(); rechnen(); }, erg.ok ? 3000 : 8000);
        })
        .catch(function (err) {
          inFlight = false;
          cta.setAttribute('aria-busy', 'false');
          var grund = err && err.grund;
          rechnen(); // Knopf wieder frei, mit dem Stand der Felder
          if (err && err.knopf) warenkorb.hidden = false;
          // Waehrend des Sendens geleert oder ungueltig geworden: Der naechste Schritt geht vor.
          if (!stand || cta.disabled) return;
          cta.textContent = grund ? err.knopf || 'Nicht hinzugefügt' : 'Nicht hinzugefügt – erneut versuchen';
          cta.classList.add('is-error');
          if (grund) grundZeigen(cta, grund);
          fehlerSteht = true;
        });
    }

    eigeneMasse = eigeneMasseLesen();
    massAusUrl();
    raeumeAufbauen();
    ansichtSetzen(ansicht);
    baenderAufbauen();
    root.addEventListener('change', function (e) {
      if (e.target && e.target.name && /^tp-ek-(form|radius)-/.test(e.target.name)) {
        // Das vorbelegte Mass gilt nur fuer das Rechteck: andere Formen haben andere Felder.
        if (/^tp-ek-form-/.test(e.target.name)) vorbelegungEnde(true);
        rechnen();
      }
    });
    [inBreite, inLaenge].forEach(function (i) {
      if (!i) return;
      // Zuerst der Merker fuer die Vorab-Anlage, dann die Rechnung.
      i.addEventListener('input', function () { massEingegeben = true; });
      i.addEventListener('input', function () { vorbelegungEnde(false); rechnen(); });
      i.addEventListener('blur', function () {
        massFeldAbschliessen(i);
        // Zu kurzes Einzelmass: Meldung jetzt, wo das Feld den Fokus verliert (rechnen oben)
        var w = lesen(i).wert;
        if (w > 0 && w < minCm) rechnen();
      });
    });
    cta.addEventListener('click', hinzufuegen);
    // Platzhalter-Knopf: fuehrt zum ersten leeren oder beanstandeten Massfeld.
    if (ctaHinweis) {
      ctaHinweis.addEventListener('click', function () {
        var ziel = [inBreite, inLaenge].filter(function (i) {
          return i && !i.closest('[hidden]') && (i.value === '' || i.getAttribute('aria-invalid') === 'true');
        })[0] || inBreite;
        if (!ziel) return;
        ziel.focus();
        if (typeof ziel.scrollIntoView === 'function') ziel.scrollIntoView({ block: 'center' });
      });
    }
    // Komma oder Punkt im Massfeld merken (Anzeige des Zentimeter-Hinweises). Das Feld
    // verwirft das Zeichen je nach Browser ohne input-Ereignis, deshalb neu anzeigen.
    [[inBreite, 'breite'], [inLaenge, 'laenge']].forEach(function (paar) {
      var feldEl = paar[0];
      if (!feldEl) return;
      var merken = function () { kommaGetippt[paar[1]] = true; setTimeout(rechnen, 0); };
      feldEl.addEventListener('keydown', function (e) { if (e.key === ',' || e.key === '.') merken(); });
      feldEl.addEventListener('beforeinput', function (e) { if (typeof e.data === 'string' && /[.,]/.test(e.data)) merken(); });
    });
    // "Weitere Formen": zeigt alle Formkacheln (sonst sind nur die
    // fuenf Hauptformen zu sehen). Der Knopf entfaellt danach.
    var formenBox = q('[data-formen]');
    var formenMehr = q('[data-formen-mehr]');
    if (formenBox && formenMehr) {
      formenMehr.addEventListener('click', function () {
        formenBox.classList.add('is-offen');
        var erste = formenBox.querySelector('.tp-ek__form--weitere input');
        formenMehr.remove();
        if (erste) erste.focus();
      });
    }
    document.addEventListener('tp:farbe-wechsel', function (e) {
      gewaehlt = e.detail && e.detail.variantId ? String(e.detail.variantId) : null;
      rechnen();
    });
    // Farbwahlen ohne eigenes Event schreiben nur ?variant= in die URL.
    document.addEventListener('change', function (e) {
      if (!root.contains(e.target)) setTimeout(rechnen, 120);
    });
    // Horizon-Variantenwahl (Breite, Staerke ...) meldet ihre Variante per
    // variant:update - die gilt, auch wenn vorher die Farbwahl eine gemeldet
    // hat (sonst blieb nach Farbe -> Breite die alte Breite im Warenkorb).
    // Keine Variante (Kombination gibt es nicht) = keine Auswahl. Meldungen
    // anderer Produkte (Schnellkauf, Empfehlungen) zaehlen nicht.
    document.addEventListener('variant:update', function (e) {
      gewaehlt = variantVonHorizon(e, d.produkt_id, gewaehlt);
      setTimeout(rechnen, 60);
    });
    // Auch ein Sprunglink (#bewertungen) meldet popstate: Unterscheidet sich nur der Anker, bleiben
    // die Felder stehen - halbe Eingaben, Form ohne Mass und Einstiegsmass stehen nicht in der Adresse.
    window.addEventListener('popstate', function () { if (massUrlImKorbfenster) { massUrlImKorbfenster = false; eigeneMasseUrl(); rechnen(); return; } gewaehlt = null; if (window.location.href.split('#')[0] !== massUrlZuletzt.split('#')[0]) massAusUrl(true); rechnen(); });

    // Nach dem Absenden des Anfrageformulars laedt die Seite neu - die
    // Erfolgs- oder Fehlermeldung steht im Anfragebereich, also dorthin.
    var anfrageMeldung = anfrageStatus(root);
    if (anfrageMeldung) {
      var r = ['skizze', 'schablone'].concat(anfrageFormen).map(function (f) {
        return root.querySelector('input[name^="tp-ek-form-"][value="' + f + '"]');
      }).filter(Boolean)[0];
      if (r) r.checked = true;
    }
    rechnen();
    // Erst nach dem ersten Lauf: Variante, Grenzen und Anfrage-Formen stehen dann fest.
    vorbelegen();
    if (vorbelegt) rechnen();
    if (anfrageMeldung) setTimeout(function () {
      anfrageMeldung.focus({ preventScroll: true });
      anfrageMeldung.scrollIntoView({ block: 'center' });
    }, 80);
    // Mehrere Masse: erledigte aus dem Warenkorb abhaken (Neuladen und Zurueck-Speicher).
    eigeneMasseAbgleichen();
    window.addEventListener('pageshow', function (e) { if (e.persisted) eigeneMasseAbgleichen(); });

    // Nach dem Wechsel per Kantenkachel (#tp-ek-kanten) dort weitermachen, wo der
    // Kunde war - das Theme springt beim Laden sonst an den Seitenanfang.
    if (window.location.hash === '#tp-ek-kanten') {
      var kantenZiel = document.getElementById('tp-ek-kanten');
      if (kantenZiel) setTimeout(function () { kantenZiel.scrollIntoView({ block: 'start' }); }, 80);
    }
  }

  // Shopify haengt contact_posted=true nach JEDEM Kontaktformular an. Die Meldung
  // gilt nur, wenn dieses Formular in den letzten 15 Minuten abgeschickt wurde.
  // Rueckgabe: die sichtbar gemachte Meldung oder null.
  function anfrageStatus(root) {
    var MARKE = 'tp_ek_gesendet';
    var formular = root.querySelector('.tp-ek__formular');
    if (!formular) return null;
    formular.addEventListener('submit', function () {
      try { sessionStorage.setItem(MARKE, String(Date.now())); } catch (e) { /* gesperrter Speicher */ }
    });
    var meldung = root.querySelector('[data-anfrage-status]');
    if (!meldung) return null;
    var alter = NaN;
    try {
      alter = Date.now() - Number(sessionStorage.getItem(MARKE) || NaN);
      sessionStorage.removeItem(MARKE);
    } catch (e) { /* gesperrter Speicher */ }
    if (!(alter >= 0 && alter < 15 * 60 * 1000)) return null;
    meldung.hidden = false;
    return meldung;
  }

  function alle() { document.querySelectorAll('[data-tp-ek]').forEach(init); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', alle);
  else alle();
  document.addEventListener('shopify:block:select', alle);
  document.addEventListener('shopify:section:load', alle);
})();
