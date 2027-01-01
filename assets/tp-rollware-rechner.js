/*
 * Rollenware-Rechner (Teppichboden, Vinyl von der Rolle, Restrollen).
 * Ausgelagert aus blocks/tp-rollware-rechner.liquid (Paket F, Shop-Qualitaet 2027):
 * vorher rund 95 KB Inline-Skript in jeder Produktseite, jetzt einmal geladen
 * und vom Browser zwischengespeichert. Logik unveraendert; die frueheren
 * Liquid-Werte kommen als tpRcCfg aus dem Block:
 *   id, pid, maxLaengeCm, minLaengeCm, bestandGefuehrt
 * Braucht window.TPRollwareArt (assets/tp-rollware-art.js, vorher geladen).
 */
window.tpRwcInit = function (tpRcCfg) {
  var TP_RC_ID = tpRcCfg.id;
  var pid = tpRcCfg.pid;
  var root = document.getElementById('tp-rwc-' + TP_RC_ID);
  var dataEl = document.querySelector('[data-rwc-data-' + TP_RC_ID + ']');
  if (!root || !dataEl) return;

  var data;
  try {
    data = JSON.parse(dataEl.textContent);
  } catch (e) {
    return;
  }
  var options = data.options || [];
  var variants = (data.variants || []).filter(function (v) { return v !== null; });

  var ART = window.TPRollwareArt;
  if (!ART) return;
  var wIdx = ART.findWidthOption(options);
  if (!variants.length) return;

  var fallbackWidthCm = parseFloat(data.fallback_width_cm) || 0;
  // true = Variantenpreis ist der Preis pro 0,01 m², Menge in 0,01-m²-Einheiten
  var cmExact = data.cm_exact === true;
  if (wIdx === -1 && fallbackWidthCm <= 0) return;

  // Begrenzte Rolle: gleiche Art-Karten und Eingaben wie bei Wunschmass,
  // aber ein Angebot ohne Shopify-Varianten-ID. Solange die gemeinsame
  // Reservierung fehlt, darf dieser Zweig niemals /cart/add.js erreichen.
  var raumAnfrage = data.raummass_anfrage === true && wIdx === -1 &&
    variants.length === 1 && !cmExact && fallbackWidthCm > 0;
  // Restrolle: Raummass hier im Rechner, abgerechnet ueber das versteckte
  // Raummass-Produkt in 0,01-m2-Einheiten, der Bestand geht ueber eine Variante
  // des Zuschnitt-Bundles von der Rolle ab (wie im Einfass-Konfigurator). Der
  // Zuschnitt traegt genau eine Einheit des Stuecks, sonst kein Angebot.
  var restRaum = (!raumAnfrage && data.rest_raum && wIdx === -1 && variants.length === 1 &&
    !cmExact && fallbackWidthCm > 0) ? data.rest_raum : null;
  var restZuschnitte = restRaum ? (restRaum.zuschnitt || []).filter(Boolean) : [];
  if (restRaum && (!restZuschnitte.length || !(restRaum.price > 0) || !(restRaum.max_laenge_cm > 0) ||
    restZuschnitte.some(function (z) { return z.price !== restRaum.price; }))) restRaum = null;
  var raumFest = raumAnfrage || !!restRaum;
  var raumAngebot = raumAnfrage ? Object.assign({}, variants[0], {
    id: null, quote_only: true, einfassen: "", kettelung: false,
    price: Math.round(Number(variants[0].price) * 1.35 / 100) * 100,
    compare_at_price: 0
  }) : restRaum ? Object.assign({}, variants[0], {
    id: restRaum.id, rest_raum: true, einfassen: "", kettelung: false,
    price: restRaum.price * 100,
    compare_at_price: 0
  }) : null;
  function raumMoeglich(v) {
    return v && (v.quote_only === true || v.rest_raum === true)
      ? raumFest && v === raumAngebot && v.available === true && v.price > 0
      : ART.wunschOk(v, wIdx);
  }
  // Einheiten (0,01 m2) des Stuecks, mindestens der Mindestpreis.
  function restRaumMenge(wCm, lenCm) {
    var mindest = restRaum.mindest_cent > 0 ? Math.ceil(restRaum.mindest_cent / restRaum.price - 1e-9) : 0;
    return Math.max(Math.round((wCm * lenCm) / 100), mindest);
  }
  // Kleinste kaufbare Bundle-Variante, die die Laenge deckt (Schnitt laengs).
  function restZuschnittFuer(lenCm) {
    var passend = null;
    if (!(lenCm <= restRaum.max_laenge_cm)) return null;
    restZuschnitte.forEach(function (z) {
      if (z.available === true && z.cm >= lenCm && (!passend || z.cm < passend.cm)) passend = z;
    });
    return passend;
  }
  // Groesste Laenge, fuer die restZuschnittFuer ein Bundle findet (0 = keine).
  function restRaumMaxCm() {
    var max = 0;
    restZuschnitte.forEach(function (z) { if (z.available === true && z.cm > max) max = z.cm; });
    return Math.min(max, restRaum.max_laenge_cm);
  }

  var widths;
  if (wIdx !== -1) {
    widths = ART.numericWidths(variants, wIdx);
    if (!widths.length) return;
  } else {
    // Kein separates Rollenbreite-Produktoption vorhanden (z.B. nur eine
    // Breite im Sortiment) - feste Breite aus dem rollenbreite-Metafeld
    // uebernehmen, kein Auswahlfeld noetig.
    widths = [fallbackWidthCm];
  }

  root.style.display = '';


  // Breiten-Chips einmal fuer alle Rollenbreiten anlegen. Welche davon die
  // gewaehlte Farbe wirklich hat, blendet syncArtUi() bei jedem Rechnen ein
  // oder aus - eine Farbe mit nur der 400er-Rolle darf keine 500 anbieten.
  // Auch eine einzige Breite bekommt ihren Chip: als kraeftige Angabe, ohne
  // Schrittnummer. Vorher stand sie als graue Textzeile da und ging unter.
  var seg = root.querySelector('[data-width-seg]');
  var chipByWidth = {};
  widths.forEach(function (w, i) {
    var id = 'tp-rwc-w-' + TP_RC_ID + '-' + w;
    var input = document.createElement('input');
    input.type = 'radio';
    input.name = 'tp-rwc-width-' + TP_RC_ID;
    input.id = id;
    input.value = w;
    if (i === 0) input.checked = true;
    var label = document.createElement('label');
    label.className = 'tp-rwc-opt';
    label.setAttribute('for', id);
    label.textContent = w + ' cm';
    seg.appendChild(input);
    seg.appendChild(label);
    chipByWidth[w] = { input: input, label: label };
  });

  var artField = root.querySelector('[data-art-field]');
  var artRaumCard = root.querySelector('[data-art-card-raum]');
  var artRadios = root.querySelectorAll('input[name="tp-rwc-art-' + TP_RC_ID + '"]');
  var artSubMeter = root.querySelector('[data-art-sub-meter]');
  var artSubRaum = root.querySelector('[data-art-sub-raum]');
  var artTitleMeter = root.querySelector('[data-art-title-meter]');
  var artTitleRaum = root.querySelector('[data-art-title-raum]');
  var widthField = root.querySelector('[data-width-field]');
  var widthStep = root.querySelector('[data-width-step]');
  var widthLabel = root.querySelector('[data-width-label]');
  var wunschBox = root.querySelector('[data-wunsch-box]');
  var wunschInput = root.querySelector('[data-wunsch-input]');
  var wunschHint = root.querySelector('[data-wunsch-hint]');
  var wunschError = root.querySelector('[data-wunsch-error]');
  var meterTipp = root.querySelector('[data-meter-tipp]');
  // Block-Einstellung meterware_tipp_anzeigen: nur ein ausdrueckliches true
  // zeigt den Hinweis. Fehlt die Einstellung (aelteres Template), bleibt er aus.
  var meterTippAn = data.meter_tipp === true;
  var lengthNumber = root.querySelector('[data-length-step] .tp-step-heading__number');
  var WUNSCH_MIN_CM = 50;
  // Breiten, die es fuer die gewaehlte Farbe gibt - gesetzt von syncArtUi().
  var farbBreiten = widths.slice();
  function maxFarbBreite() { return farbBreiten.length ? farbBreiten[farbBreiten.length - 1] : 0; }
  // Raummass endet 5 cm unter der groessten Rolle - siehe ZUGABE_CM im Asset.
  function maxRaumBreite() { return ART.maxRaumBreite(farbBreiten); }
  function selectedMeterWidth() {
    var c = root.querySelector('input[name="tp-rwc-width-' + TP_RC_ID + '"]:checked');
    return c && !c.disabled ? parseFloat(c.value) : (farbBreiten[0] || widths[0]);
  }

  function artMode() {
    var r = root.querySelector('input[name="tp-rwc-art-' + TP_RC_ID + '"]:checked');
    return r && r.value === 'raum' ? 'raum' : 'meter';
  }
  function setArt(mode) {
    artRadios.forEach(function (r) { r.checked = (r.value === mode); });
  }

  var lengthInput = root.querySelector('[data-length-input]');
  var lengthEcho = root.querySelector('[data-length-echo]');
  var wunschEcho = root.querySelector('[data-wunsch-echo]');
  var summeZeilen = root.querySelector('[data-summe-zeilen]');
  // K5: Zeilen der Zusammenfassung schreiben - [Text, Betrag in EUR].
  function zeigeSumme(zeilen) {
    if (!summeZeilen) return;
    while (summeZeilen.firstChild) summeZeilen.removeChild(summeZeilen.firstChild);
    zeilen.forEach(function (z) {
      var row = document.createElement('div');
      var dt = document.createElement('dt');
      var dd = document.createElement('dd');
      dt.textContent = z[0];
      dd.textContent = (z[1] < 0 ? '−' : '') + fmt(Math.abs(z[1])) + ' €';
      row.appendChild(dt);
      row.appendChild(dd);
      summeZeilen.appendChild(row);
    });
  }

  // Eingabe-Einheit der Massfelder: immer cm (K3). ART.parseMass liest eine
  // Zahl ohne Einheit damit als Zentimeter.
  var einheitAktiv = 'cm';
  function zeigeGegenprobe(el, wort, input) {
    if (!el) return;
    var p = ART.parseMass(input ? input.value : '', einheitAktiv);
    var ok = !p.fehler && p.cm > 0;
    // Tippt der Kunde die Einheit mit ("3,99 m"), zeigt das Feld genau diese
    // Einheit an - sonst stuende "3,99 m" neben einem "cm".
    var unitEl = input && input.parentNode ? input.parentNode.querySelector('[data-mass-unit]') : null;
    if (unitEl) unitEl.textContent = p.fehler ? einheitAktiv : p.einheit;
    // geschuetztes Leerzeichen vor der Einheit, damit "cm"/"m" nie allein umbricht
    el.textContent = ok ? wort + ' ' + ART.massGegenprobe(p.cm).replace(/ (cm|m)(?=\s|$)/g, '\u00a0$1') : '';
    el.hidden = !ok;
  }
  // Knopf "4,50 m übernehmen" unter dem Massfeld (#3692). Der Fokus bleibt beim Tipp
  // im Feld: Sonst schoebe die Meldung beim Verlassen den Knopf unter dem Finger weg.
  function meterKnopf(knopf, input) {
    if (!knopf || !input) return function () {};
    var wert = 0;
    var frist;
    function zeigen() {
      knopf.textContent = ART.massAlsM(wert) + '\u00a0m übernehmen';
      knopf.hidden = false;
    }
    knopf.addEventListener('mousedown', function (e) { e.preventDefault(); });
    knopf.addEventListener('click', function () {
      if (!wert) return;
      input.value = String(wert);
      input.focus({ preventScroll: true });
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return function (cm) {
      if (cm === wert) return;
      wert = cm;
      clearTimeout(frist);
      knopf.hidden = true;
      if (!cm) return;
      // "3" kann der Anfang von "350" sein: ohne Komma erst nach einer Tipppause.
      if (/[.,]/.test(input.value)) zeigen();
      else frist = setTimeout(zeigen, 700);
    };
  }
  var zeigeMeterLaenge = meterKnopf(root.querySelector('[data-length-meter]'), lengthInput);
  var zeigeMeterBreite = meterKnopf(root.querySelector('[data-wunsch-meter]'), wunschInput);
  var errMin = root.querySelector('[data-error-min]');
  var errMax = root.querySelector('[data-error-max]');
  var errComma = root.querySelector('[data-error-comma]');
  // Wert aus Liquid (tp_rc_max_laenge_cm), damit der Hinweis in
  // snippets/tp-formular dieselbe Zahl nennt.
  var MAX_LENGTH_CM = tpRcCfg.maxLaengeCm;
  // Mindestbestelllaenge in cm, 0 = keine (siehe tp_rc_min_laenge_cm).
  var MIN_BESTELL_CM = tpRcCfg.minLaengeCm;
  var mindestHint = root.querySelector('[data-mindest-hint]');
  var mindestHintBasis = mindestHint ? mindestHint.textContent : '';
  var errStock = root.querySelector('[data-error-stock]');
  var piece = root.querySelector('[data-piece]');
  var tagW = root.querySelector('[data-tag-width]');
  var tagL = root.querySelector('[data-tag-length]');
  var calcBox = root.querySelector('[data-calc]');
  var headlinePrice = document.querySelector('product-price[data-tp-rollware-headline][data-product-id="' + pid + '"]');
  var drawFigure = root.querySelector('[data-draw]');
  var formulaArea = root.querySelector('[data-formula-area]');
  var formulaRound = root.querySelector('[data-formula-round]');
  var formulaPrice = root.querySelector('[data-formula-price]');
  var outTotal = root.querySelector('[data-total]');
  var aktionZeile = root.querySelector('[data-aktion-zeile]');
  var aktionProzent = Number(data.aktion_prozent) || 0;
  var uvpErsparnis = root.querySelector('[data-uvp-ersparnis]');
  var cta = root.querySelector('[data-cta]');
  var ctaHint = root.querySelector('[data-cta-hint]');
  // Mass, das schon im Warenkorb liegt und nach dem Hinweis bewusst ein
  // zweites Mal bestellt werden darf (siehe liegtSchonImKorb).
  var doppeltFreigabe = '';
  var messRaum = root.querySelector('[data-mess-raum]');
  var messLaenge = root.querySelector('[data-mess-laenge]');
  var cartLink = root.querySelector('[data-cart-link]');
  var musterLink = root.querySelector('[data-muster-link]');
  // K7: Farbname (alle Optionen ausser der Breite) in die Musterbeschriftung.
  // Ohne Farboption (Default Title) gilt die Farbe aus dem Liquid (Tag); ist
  // auch die leer, bleibt die Beschriftung ohne {farbe} und der Link wie er ist.
  function updateMuster() {
    if (!musterLink || !target) return;
    var name = target.options.filter(function (_, i) { return i !== wIdx; }).join(' ');
    if (!name || name === 'Default Title') name = musterLink.getAttribute('data-muster-fallback-farbe') || '';
    if (!name) {
      musterLink.textContent = musterLink.getAttribute('data-muster-ohne-farbe') || 'Kostenloses Muster bestellen';
      return;
    }
    musterLink.textContent = (musterLink.getAttribute('data-muster-vorlage') || '').replace('{farbe}', name);
    var musterUrl = new URL(musterLink.href, window.location.origin);
    musterUrl.searchParams.set('farbe', name);
    musterLink.href = musterUrl.toString();
  }
  var widthSeg = root.querySelector('[data-width-seg]');
  // Paket 7: Meldung am leeren Laengenfeld (nur Anzeige, siehe Markup).
  var errLeer = root.querySelector('[data-error-leer]');
  if (errLeer && lengthInput && typeof lengthInput.addEventListener === 'function') {
    lengthInput.addEventListener('input', function () { errLeer.hidden = true; });
  }

  // Rot markiert wird erst, wenn der Kunde den Kauf versucht hat - nicht schon
  // beim Laden. Ein Formular, das sofort rot ist, bevor irgendetwas eingegeben
  // wurde, liest sich als Fehler des Shops.
  function markInvalid(el, on) {
    if (!el) return;
    el.classList.toggle('is-invalid', !!on);
    if (el.tagName === 'INPUT' || el.tagName === 'SELECT') {
      if (on) el.setAttribute('aria-invalid', 'true');
      else el.removeAttribute('aria-invalid');
    }
  }

  // Fehlerfeld zeigen, dann fokussieren. focus() allein scrollt nicht, wenn
  // das Feld knapp unter der Oberkante liegt - dann bliebe es unter dem
  // klebenden Kopf verdeckt (Live-Gegenprobe w-061). Mittig steht es auch
  // sicher ueber der klebenden Kaufleiste unten.
  function zeigeFehlerfeld(el) {
    if (!el) return;
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center' });
      if (typeof el.focus === 'function') el.focus({ preventScroll: true });
    } else if (typeof el.focus === 'function') {
      el.focus();
    }
  }

  function clearInvalid() {
    markInvalid(lengthInput, false);
    markInvalid(wunschInput, false);
    markInvalid(widthSeg, false);
    if (holzBox) {
      markInvalid(holzBox.querySelector('[data-holz-meter]'), false);
      markInvalid(holzBox.querySelector('[data-holz-variante]'), false);
    }
    if (ctaHint) { ctaHint.textContent = ''; ctaHint.hidden = true; }
    if (errLeer) errLeer.hidden = true;
  }

  // Dasselbe Mass noch einmal in den Warenkorb (Rundgang 2026-10-26, #20):
  // Shopify fasst gleiche Zeilen zusammen und verdoppelt still die Menge -
  // die Kundin zahlt zwei Stuecke, die Zeile nannte nur eines. Verglichen
  // werden Variante, Art und beide Masse, nicht _Gruppe: mit Zubehoer
  // entsteht eine zweite Zeile, doppelt bestellt waere das Stueck trotzdem.
  // Faellt /cart.js aus, geht der Kauf ohne Hinweis weiter wie bisher.
  function massSignatur(variantId, p) {
    p = p || {};
    return [String(variantId), p['Art'] || '', p['Ihre Breite'] || p['Rollenbreite'] || p['Maße'] || '', p['Gewünschte Länge'] || ''].join('|');
  }
  function liegtSchonImKorb(sig) {
    return fetch('/cart.js', { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (korb) {
        if (!korb) return null;
        return !!(korb.items && korb.items.some(function (it) {
          return massSignatur(it.variant_id, it.properties) === sig;
        }));
      })
      .catch(function () { return null; }); // nicht lesbar
  }

  // Welches Pflichtfeld fehlt? Reihenfolge wie im Formular, damit der Fokus
  // nach oben springt und nicht ueber ein noch leeres Feld hinweg.
  function fehlendesFeld() {
    var raum = artMode() === 'raum';
    if (raum) {
      var wRaw = wunschInput ? wunschInput.value.trim() : '';
      if (!wRaw || ART.pruefeBreite(selectedWidth(), WUNSCH_MIN_CM, maxRaumBreite())) {
        return { el: wunschInput, feld: 'breite' };
      }
    } else if (!selectedWidth()) {
      return { el: widthSeg, feld: 'breite' };
    }
    var len = getEffectiveLengthCm();
    if (!lengthInput.value.trim() || len === -1 || len < 100 || len > MAX_LENGTH_CM) {
      return { el: lengthInput, feld: 'laenge' };
    }
    return null;
  }

  var target = null;
  // Waehrend der Warenkorb-Aufruf laeuft, darf calculate() den Button nicht
  // wieder scharf machen - sonst legt ein zweiter Klick nach einer
  // Eingabeaenderung eine zweite Zeile in den Warenkorb.
  var inFlight = false;

  function norm(s) { return String(s).toLowerCase().replace(/\s/g, ''); }
  function fmt(n) { return n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  // Flaeche im Button: ganze Quadratmeter ohne Nachkommastellen ("7 m²"),
  // krumme mit zwei ("6,66 m²") - sonst stuende dort "7,00 m²".
  function fmtArea(n) { return Number.isInteger(n) ? String(n) : fmt(n); }

  // TP-004: kaufmaennische Hundertstel-Rundung direkt aus den ganzzahligen
  // cm-Massen statt ueber den Umweg (w*len/10000)*100. Dieser Umweg macht aus
  // exakten Halbwerten (z.B. 250x333 cm -> 832,5) durch zwei verkettete
  // Gleitkommaoperationen 832,4999999999999 und rundet dann faelschlich ab.
  // Eine einzelne Division zweier ganzer Zahlen ist an .5-Grenzwerten exakt
  // (dyadischer Bruch), weil IEEE754-Division auf den naechsten darstellbaren
  // Wert rundet - ist dieser Wert exakt darstellbar, ist das Ergebnis exakt.
  function roundedHundredthsQty(wCm, lenCm) {
    return Math.round((wCm * lenCm) / 100);
  }

  // Preisabfrage fuer den Raummass-Helfer (snippets/tp-raummass.liquid):
  // Betrag in EUR fuer ein Stueck der gewaehlten Farbe, abgerechnet wie in
  // der Preisbox (0,01 m² oder volle m²). 0 = gibt es nicht.
  root.tpRwcPreis = function (art, wCm, lenCm) {
    if (!(wCm > 0) || !(lenCm > 0)) return 0;
    // Feste Rollenbreite ohne Breitenoption: wie im Hauptrechner verwenden.
    // Ohne Anfrageangebot gibt es hier kein Raummass; fremde Rollenbreiten bleiben ausgeschlossen.
    if (wIdx === -1 && (art === 'raum' ? !raumFest : wCm !== fallbackWidthCm)) return 0;
    var v = art === 'raum' ? raumVariant() : variantFor(baseOptions(), byWidth(wCm));
    if (art === 'raum' && !raumMoeglich(v)) return 0;
    var rate = rateOf(v);
    if (!(rate > 0)) return 0;
    var qty = cmExact ? roundedHundredthsQty(wCm, lenCm) : Math.ceil((wCm * lenCm) / 10000);
    if (v && v.quote_only) return Math.round(wCm * lenCm / 10000 * rate * 100) / 100;
    if (v && v.rest_raum) return restZuschnittFuer(lenCm) ? restRaumMenge(wCm, lenCm) * restRaum.price / 100 : 0;
    return (cmExact ? qty / 100 : qty) * rate;
  };

  // Fuer die Anzeige im Raummass-Helfer (Shop-Analyse 13.10.): berechnete
  // Menge in m² wie in der Preisbox gerundet, und das Mass, das gerade im
  // Rechner steht (= das, was in den Warenkorb ginge). Rechnet keinen Preis.
  root.tpRwcBerechnetM2 = function (wCm, lenCm, art) {
    if (!(wCm > 0) || !(lenCm > 0)) return 0;
    if (art === 'raum' && restRaum) return restRaumMenge(wCm, lenCm) / 100;
    return cmExact ? roundedHundredthsQty(wCm, lenCm) / 100 : Math.ceil((wCm * lenCm) / 10000);
  };
  root.tpRwcBestellmass = function () {
    var mass = { art: artMode(), breite: selectedWidth() || 0, laenge: getEffectiveLengthCm() || 0 };
    var bahnen = bahnenAktiv();
    if (bahnen) mass.zuschnitt = { anzahl: bahnen.n, breite: mass.breite, laenge: bahnen.laenge, text: bahnen.text };
    return mass;
  };

  // Im Raummass-Modus ist die Breite die eigene Eingabe, sonst die Rolle.
  function selectedWidth() {
    if (wIdx === -1 && !raumFest) return widths[0];
    if (artMode() === 'raum') {
      // Ganze cm aus cm- oder m-Eingabe. Eine absurd grosse Zahl bleibt
      // "zu breit" (pruefeBreite meldet es), statt als leer zu gelten.
      var p = ART.parseMass(wunschInput && wunschInput.value, einheitAktiv);
      if (p.fehler === 'zu_gross') return 9999999;
      return p.cm > 0 ? p.cm : 0;
    }
    var c = root.querySelector('input[name="tp-rwc-width-' + TP_RC_ID + '"]:checked');
    return c ? parseFloat(c.value) : (farbBreiten[0] || widths[0]);
  }

  function baseOptions() {
    var f = document.querySelector('form[action*="/cart/add"] input[name="id"]') ||
            document.querySelector('form[action*="/cart/add"] select[name="id"]');
    if (f && f.value) {
      var cur = variants.filter(function (v) { return String(v.id) === String(f.value); })[0];
      if (cur) return cur.options.slice();
    }
    // Auf Rollenware-Seiten gibt es kein /cart/add-Formular. Die Farbauswahl
    // meldet ihre Wahl deshalb nur ueber ?variant= in der URL. Ohne diese
    // Abfrage blieb hier immer die beim Seitenaufruf gerenderte Variante
    // stehen - der Kunde konnte eine Farbe waehlen und bekam trotzdem die
    // zuerst geladene in den Warenkorb.
    var fromUrl = new URLSearchParams(window.location.search).get('variant');
    if (fromUrl) {
      var byUrl = variants.filter(function (v) { return String(v.id) === String(fromUrl); })[0];
      if (byUrl) return byUrl.options.slice();
    }
    if (data.selected_options && data.selected_options.length) {
      return data.selected_options.slice();
    }
    var first = variants.filter(function (v) { return v.available; })[0] || variants[0];
    return first.options.slice();
  }

  // Variante zur gewaehlten Farbe (alle Optionen ausser der Breite), deren
  // Breitenwert das Praedikat erfuellt - eine Zahl oder "Wunschmaß".
  function variantFor(t, pred) {
    return variants.filter(function (v) {
      if (v.options.length !== t.length) return false;
      for (var i = 0; i < v.options.length; i++) {
        if (i === wIdx) {
          if (!pred(v.options[i])) return false;
        } else if (norm(v.options[i]) !== norm(t[i])) {
          return false;
        }
      }
      return true;
    })[0];
  }
  function byWidth(w) {
    return function (val) { return ART.toCm(val) === w; };
  }
  function findVariant(w) {
    var t = baseOptions();
    if (raumFest && artMode() === 'raum') return raumAngebot;
    if (wIdx !== -1 && artMode() === 'raum') return variantFor(t, ART.isWunsch);
    return variantFor(t, byWidth(w));
  }
  function raumVariant() {
    return raumFest ? raumAngebot : (wIdx === -1 ? null : variantFor(baseOptions(), ART.isWunsch));
  }
  // EUR je m² aus dem Variantenpreis - im cm-genauen Modus steht dort der
  // Preis je 0,01 m².
  function rateOf(v) {
    if (!v) return 0;
    return cmExact ? parseFloat(v.price) : parseFloat(v.price) / 100;
  }

  // Schritt 2 je Farbe neu entscheiden: welche Rollenbreiten es gibt, ob
  // Raummass angeboten wird, und wie die Schritte heissen und zaehlen.
  //   Raummass moeglich      -> Art-Karten als Schritt 2, Laenge ist 3
  //   nur Meterware, >1 Breite -> "Waehlen Sie Ihre Breite" als Schritt 2
  //   nur Meterware, 1 Breite  -> Chip mit Label "Rollenbreite", Laenge ist 2
  // Vergleichspreis je m² aus compare_at_price derselben Variante, in
  // derselben Einheit wie rateOf(). Nur wenn er wirklich hoeher ist - ein
  // gleich hoher oder fehlender Vergleichspreis ist kein Streichpreis.
  function compareRateOf(v) {
    // compare_at_price ist hier schon 0, wenn tp-rabatt-sichtbar nicht "ja" sagt.
    var alt = v ? parseFloat(v.compare_at_price) || 0 : 0;
    if (!v || !(alt > parseFloat(v.price))) return 0;
    return cmExact ? alt : alt / 100;
  }

  // Zentrale Aktion (snippets/tp-aktion-laufend): Kopfpreis und Art-Karten
  // zeigen den Preis nach Abzug, der bisherige Preis wird zum Streichpreis
  // (Wunsch 2026-11-06: Kunden sollen die 15 % nicht selbst rechnen). Nur
  // Anzeige - gerechnet wird weiter mit rateOf(), abgezogen im Warenkorb vom
  // automatischen Shopify-Rabatt. Rundung wie dort: Abzug je Einheit der
  // Variante (m² bzw. 0,01 m²) auf den Cent abgerundet (aktionAbzugJe).
  function aktionAbzugJe(cent) {
    return Math.floor(cent * aktionProzent / 100);
  }
  function anzeigeRate(v) {
    var rate = rateOf(v);
    var alt = compareRateOf(v);
    if (aktionProzent > 0 && rate > 0) {
      alt = rate; // Referenz immer der aktuelle Preis, wie in price_custom
      var cent = Math.round(parseFloat(v.price));
      var neu = cent - aktionAbzugJe(cent);
      rate = cmExact ? neu : neu / 100;
    }
    return { rate: rate, alt: alt };
  }

  // Der Kopfpreis muss denselben Zuschnitt wie die Rechnung zeigen. Der
  // Theme-Preisblock aktualisiert sich sonst nur beim Varianten-Picker, nicht
  // beim Wechsel zwischen Meterware und Raummaß in diesem Rechner.
  function syncHeadlinePrice(v) {
    if (!headlinePrice || !v) return;
    var current = headlinePrice.querySelector('.price-with-unit__current');
    var compare = headlinePrice.querySelector('.price-with-unit__compare');
    var badge = headlinePrice.querySelector('[data-tp-rollware-rabatt]');
    var uvp = headlinePrice.querySelector('[data-tp-uvp-kopf]');
    if (uvp) uvp.hidden = String(v.id) !== uvp.dataset.variante;
    var anzeige = anzeigeRate(v);
    var rate = anzeige.rate;
    var oldRate = anzeige.alt;
    if (current) current.textContent = fmt(rate) + '\u00a0€/m²';
    if (compare) {
      compare.hidden = !(oldRate > rate);
      if (!compare.hidden) compare.textContent = fmt(oldRate) + '\u00a0€/m²';
    }
    if (badge) {
      var prozent = oldRate > rate ? Math.round((oldRate - rate) * 100 / oldRate) : 0;
      badge.hidden = prozent <= 0 || prozent < (Number(badge.dataset.minProzent) || 10);
      if (!badge.hidden) badge.textContent = '−' + prozent + '\u00a0%';
    }
  }

  // K1: Titel "Meterware · 65,90 55,90 €/m²" - der Streichpreis steht wie
  // bei der Meterware auch beim Raummass, beide aus der Variante selbst.
  function artTitel(el, name, rate, cmpRate) {
    if (!el) return;
    while (el.firstChild) el.removeChild(el.firstChild);
    el.appendChild(document.createTextNode(name));
    if (rate > 0) {
      var preis = document.createElement('span');
      preis.className = 'tp-rwc-art-preis';
      if (cmpRate > rate) {
        var alt = document.createElement('s');
        alt.className = 'tp-rwc-art-streich';
        alt.textContent = fmt(cmpRate);
        preis.appendChild(alt);
        preis.appendChild(document.createTextNode(' '));
        // Neuer Preis rot (Inhaber 2026-09-28), Farbe in snippets/tp-gestaltung
        var neu = document.createElement('span');
        neu.className = 'tp-preis-neu';
        neu.textContent = fmt(rate) + '\u00a0€/m²';
        preis.appendChild(neu);
      } else {
        preis.appendChild(document.createTextNode(fmt(rate) + '\u00a0€/m²'));
      }
      el.appendChild(preis);
    }
  }

  function syncArtUi() {
    if (wIdx === -1 && !raumFest) {
      if (artField) artField.hidden = true;
      if (widthField) widthField.hidden = widths.length < 2;
      syncMassSchritt(false, widths);
      syncBreiteFest(false, widths);
      if (widthStep) widthStep.hidden = true;
      if (widthLabel) widthLabel.hidden = false;
      if (wunschBox) wunschBox.hidden = true;
      if (lengthNumber) lengthNumber.textContent = '2';
      return;
    }
    var t = baseOptions();
    farbBreiten = [];
    widths.forEach(function (w) {
      var has = !!variantFor(t, byWidth(w));
      var chip = chipByWidth[w];
      if (chip) { chip.input.hidden = !has; chip.label.hidden = !has; chip.input.disabled = !has; }
      if (has) farbBreiten.push(w);
    });
    var checked = root.querySelector('input[name="tp-rwc-width-' + TP_RC_ID + '"]:checked');
    if ((!checked || checked.disabled) && farbBreiten.length) {
      chipByWidth[farbBreiten[0]].input.checked = true;
    }

    var rv = raumVariant();
    var raumOk = raumMoeglich(rv);
    if (artRaumCard) artRaumCard.hidden = !raumOk;
    artRadios.forEach(function (r) { if (r.value === 'raum') r.disabled = !raumOk; });
    if (!raumOk && artMode() === 'raum') setArt('meter');
    var raum = artMode() === 'raum';

    // Preise auf den Karten kommen aus den echten Variantenpreisen - die
    // Meterware-Karte von der gewaehlten Rolle, nicht immer von der kleinsten.
    var meterV = variantFor(t, byWidth(selectedMeterWidth()));
    // Preis im Titel der Karte; die Unterzeile erklaert in einem Satz und nennt das Fachwort.
    var meterAnzeige = anzeigeRate(meterV);
    var raumAnzeige = raumOk ? anzeigeRate(rv) : { rate: 0, alt: 0 };
    artTitel(artTitleMeter, 'Ganze Rollenbreite', meterAnzeige.rate, meterAnzeige.alt);
    artTitel(artTitleRaum, 'Auf Ihre Breite zugeschnitten', raumAnzeige.rate, raumAnzeige.alt);
    if (artSubMeter) artSubMeter.textContent = 'Meterware: Das Stück ist immer ' + breitenText(farbBreiten) + ' breit. Sie nennen nur die Länge und schneiden den Rand selbst ab.';
    if (artSubRaum) artSubRaum.textContent = raumAnfrage
      ? 'Raummaß auf Anfrage: Sie nennen Breite und Länge, wir melden uns mit einem Angebot.'
      : 'Raummaß: Sie nennen Breite und Länge. Wir schneiden beides auf den Zentimeter zu.';
    syncArtZeile(raum, raum ? 'Auf Ihre Breite zugeschnitten' : 'Ganze Rollenbreite', raum ? raumAnzeige.rate : meterAnzeige.rate);

    var multi = farbBreiten.length > 1;
    if (artField) artField.hidden = !raumOk;
    // Eine einzige Rollenbreite ist keine Wahl: sie steht im Satz unter der Ueberschrift.
    if (widthField) widthField.hidden = raum || !multi;
    syncMassSchritt(raum, farbBreiten);
    syncBreiteFest(raum, farbBreiten);
    if (widthStep) widthStep.hidden = !(!raumOk && multi);
    if (widthLabel) widthLabel.hidden = false;
    if (lengthNumber) lengthNumber.textContent = (raumOk || multi) ? '3' : '2';
    if (wunschBox) wunschBox.hidden = !raum;
    if (raum && wunschHint) {
      var maxRaum = maxRaumBreite();
      wunschHint.textContent = maxRaum >= WUNSCH_MIN_CM
        ? 'Breite von ' + WUNSCH_MIN_CM + ' bis ' + maxRaum + ' cm.'
        : 'Für diese Farbe ist kein Raummaß verfügbar.';
    }
  }

  // "4 m" bzw. "4 oder 5 m"
  function breitenText(liste) {
    return liste.map(function (w) { return (w / 100).toLocaleString('de-DE'); }).join(', ').replace(/, ([^ ]+)$/, ' oder $1') + '\u00a0m';
  }

  // Schritt "Mass" in Alltagssprache (Benutzer 2026-12-23): Die Ueberschrift nennt, was
  // einzutragen ist, der Satz darunter, was schon feststeht. Nur Anzeige.
  function syncMassSchritt(raum, breiten) {
    var schritt = root.querySelector('[data-length-step]');
    var titel = schritt && schritt.querySelector('.tp-step-heading__label');
    var satz = schritt && schritt.querySelector('[data-mass-satz]');
    if (!titel || !satz) return;
    var eine = breiten.length === 1;
    // Ganze Rolle mit fester Laenge: nichts einzugeben, die Ueberschrift aus dem HTML bleibt.
    // Bei nur einer Breite ist die Breitenwahl ausgeblendet, dann nennt sie der Satz.
    if (lengthInput.readOnly || !breiten.length) {
      satz.hidden = raum || !eine;
      satz.textContent = satz.hidden ? '' : 'Die Rolle ist ' + breitenText(breiten) + ' breit.';
      return;
    }
    titel.textContent = raum ? 'Geben Sie Ihr Maß ein' : eine ? 'Geben Sie Ihre Länge ein' : 'Breite wählen, Länge eingeben';
    var fett = document.createElement('strong');
    fett.textContent = raum ? 'Jedes Maß ist möglich.' : eine ? 'Sie bestimmen nur die Länge.' : 'Die Länge bestimmen Sie.';
    satz.textContent = raum ? '' : eine ? 'Die Breite steht fest. ' : 'Die Rolle ist ' + breitenText(breiten) + ' breit. ';
    satz.appendChild(fett);
    if (raum) satz.appendChild(document.createTextNode(' Wir schneiden auf den Zentimeter genau zu.'));
    satz.hidden = false;
  }

  // Eine einzige Rollenbreite steht als festes Feld neben der Laenge (Benutzer 2026-12-23).
  function syncBreiteFest(raum, breiten) {
    var fest = root.querySelector('[data-breite-fest]');
    var wert = fest && fest.querySelector('[data-breite-fest-wert]');
    var label = root.querySelector('[data-laenge-label]');
    if (!wert || !label) return;
    fest.hidden = raum || breiten.length !== 1;
    wert.textContent = fest.hidden ? '' : String(breiten[0]);
    label.textContent = fest.hidden || lengthInput.readOnly ? 'Länge des Stücks' : 'Ihre Länge';
  }

  // "Ihr Stueck: 4,00 m breit x 3,50 m lang = 14 m²" ersetzt bei fester Breite die
  // Gegenprobe "Laenge = 350 cm = 3,50 m". Nicht bei Bahnen: das ist nicht ein Stueck.
  function zeigeStueck(w, len) {
    var el = root.querySelector('[data-stueck]');
    var fest = root.querySelector('[data-breite-fest]');
    if (!el || !fest) return;
    el.hidden = fest.hidden || !(w > 0 && len > 0) || !!bahnenAktiv();
    el.textContent = el.hidden ? '' : ('Ihr Stück: ' + fmt(w / 100) + ' m breit × ' + fmt(len / 100) + ' m lang = ' +
      fmtArea(Math.round(w * len / 100) / 100) + ' m²').replace(/ (m²?)(?=\s|$)/g, '\u00a0$1');
    if (!el.hidden && lengthEcho) lengthEcho.hidden = true;
  }

  // Kopf der Aufklappzeile "Zuschnitt": Symbol, Name, Preis und ein kurzer Satz zur Wahl.
  function syncArtZeile(raum, name, rate) {
    var zeile = root.querySelector('[data-art-zeile]');
    var kopf = zeile && zeile.querySelector('[data-klapp-name]');
    if (!kopf) return;
    var karte = root.querySelector('label[for="tp-rwc-art-' + (raum ? 'r' : 'm') + '-' + TP_RC_ID + '"] .tp-rwc-art-icon');
    var bild = zeile.querySelector('[data-klapp-bild]');
    if (bild && karte) bild.innerHTML = karte.innerHTML;
    kopf.textContent = name;
    zeile.querySelector('[data-klapp-zusatz]').textContent = (rate > 0 ? fmt(rate) + '\u00a0€/m² · ' : '') +
      (raum ? 'nach Maß' : breitenText(farbBreiten) + ' breit');
  }

  // Im Raummass sagen, wenn dasselbe Stueck als Meterware der naechsten Rolle
  // weniger kostet - gerechnet aus beiden Variantenpreisen, mit Wechsel-Knopf.
  function updateMeterTipp(raum, w, len, rateRaum) {
    if (!meterTipp) return;
    if (!meterTippAn) { meterTipp.hidden = true; return; }
    if (!raum) { meterTipp.hidden = true; return; }
    var t = baseOptions();
    // TP-004: der Rundungs-Callback bekommt von ART.meterwareGuenstiger nur
    // die bereits ueber cm²/10000 gebildete Flaeche, nicht die rohen
    // cm-Masse - derselbe Gleitkomma-Umweg wie bei der Bestellmenge. Ohne
    // Zugriff auf die Ganzzahlmasse gleicht ein winziges Epsilon vor dem
    // Runden die dabei entstehende Unterschreitung exakter .5-Grenzwerte aus
    // (gleiches Muster wie die uebrigen "- 1e-9"-Stellen in dieser Datei),
    // statt ART.meterwareGuenstiger fuer diesen Preisvergleich umzubauen.
    var cmp = ART.meterwareGuenstiger(w, len, rateRaum, farbBreiten, function (rolle) {
      return rateOf(variantFor(t, byWidth(rolle)));
    }, cmExact ? function (a) { return Math.round(a * 100 + 1e-9) / 100; } : Math.ceil);
    if (cmp && raumFest) {
      cmp.totalRaum = restRaum ? restRaumMenge(w, len) * restRaum.price / 100 : Math.round(w * len / 10000 * rateRaum * 100) / 100;
      cmp.guenstiger = cmp.totalMeter < cmp.totalRaum;
    }
    if (!cmp || !cmp.guenstiger) { meterTipp.hidden = true; return; }
    while (meterTipp.firstChild) meterTipp.removeChild(meterTipp.firstChild);
    meterTipp.appendChild(document.createTextNode(
      'Günstiger als Meterware? Bei dieser Breite kostet die volle ' + cmp.rolle +
      '-cm-Rolle nur ' + fmt(cmp.totalMeter) + ' € statt ' + fmt(cmp.totalRaum) + ' €. '));
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tp-rwc-linkbtn';
    btn.textContent = 'Zu Meterware wechseln';
    btn.addEventListener('click', function () {
      setArt('meter');
      var chip = chipByWidth[cmp.rolle];
      if (chip) chip.input.checked = true;
      calculate();
    });
    meterTipp.appendChild(btn);
    meterTipp.hidden = false;
  }

  // Groesster Rahmen der Skizze. Auf dem Handy kleiner: dort ist der Platz
  // knapper, und der Rahmen bestimmt zugleich die feste Hoehe der Buehne
  // (siehe draw()). Als Funktion, damit ein Drehen des Geraets den Wert neu
  // holt - der Resize-Zuhoerer weiter unten zeichnet ohnehin neu.
  function drawMaxPx() {
    return window.matchMedia('(max-width: 749px)').matches ? 190 : 280;
  }
  var DRAW_MIN_PX = 40;
  var maxKnownWidth = widths.length ? Math.max.apply(null, widths) : 0;
  // Fester Referenzwert statt "längste aktuell gewählte Seite": so bleibt
  // 1 cm immer dieselbe Pixelgröße, unabhängig davon, welcher Wert gerade
  // geändert wurde. Breite ändern darf die Länge nicht mitverschieben (und
  // umgekehrt) - genau das war der Fehler an der alten Normierung.
  var REFERENCE_CM = Math.max(maxKnownWidth, 600);

  var stage = root.querySelector('[data-stage]');
  var serviceHint = root.querySelector('[data-service-hint]');

  function stageWidthPx() {
    if (!stage) return 280;
    var cs = getComputedStyle(stage);
    var padLeft = parseFloat(cs.paddingLeft) || 0;
    var padRight = parseFloat(cs.paddingRight) || 0;
    var raw = stage.clientWidth - padLeft - padRight;
    return raw > 0 ? raw : 280;
  }

  function draw(w, len) {
    var rolleSvg = root.querySelector('[data-rolle-svg]');
    if (rolleSvg) {
      var mitRolle = artMode() === 'raum';
      // <svg> kennt die Eigenschaft hidden nicht - nur das Attribut wirkt.
      if (mitRolle) rolleSvg.removeAttribute('hidden');
      else rolleSvg.setAttribute('hidden', '');
      if (stage) stage.hidden = mitRolle;
      if (mitRolle) {
        drawRolle(rolleSvg, w, len);
        return;
      }
    }
    var maxPx = drawMaxPx();
    // Die Buehne behaelt immer die Hoehe, die das Stueck hoechstens erreichen
    // kann. Ohne das wuchs sie mit der eingegebenen Laenge mit und schob beim
    // Tippen alles darunter nach unten - auf dem Handy um bis zu 187 px.
    // Das Stueck selbst bleibt massstaeblich und sitzt am unteren Rand.
    if (stage) stage.style.minHeight = maxPx + 'px';
    var stageW = Math.min(maxPx, stageWidthPx());
    var pxPerCm = stageW / REFERENCE_CM;

    var widthPx = Math.max(DRAW_MIN_PX, Math.min(stageW, Math.round(w * pxPerCm)));
    piece.style.width = widthPx + 'px';
    // Dielenoptik: eine Diele etwa 20 cm breit, massstaeblich zum Stueck.
    var muster = root.getAttribute('data-muster');
    if (muster === 'dielen' || muster === 'fischgrat') {
      var dpx = Math.max(5, Math.round(20 * pxPerCm));
      piece.style.setProperty('--tp-diele', dpx + 'px');
      if (muster === 'fischgrat') {
        // Fischgrat: Zickzack-Spalten entlang der Laenge (Laufrichtung).
        var fw = dpx * 2;
        var fsvg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + fw + '" height="' + fw + '">' +
          '<path d="M0 0L' + dpx + ' ' + dpx + 'L' + fw + ' 0M0 ' + fw + 'L' + dpx + ' ' + dpx + 'L' + fw + ' ' + fw + '" fill="none" stroke="rgba(29,107,71,.45)" stroke-width="1"/>' +
          '<path d="M0 0V' + fw + 'M' + fw + ' 0V' + fw + '" stroke="rgba(29,107,71,.3)" stroke-width="1"/></svg>';
        piece.style.backgroundImage = 'url("data:image/svg+xml,' + encodeURIComponent(fsvg) + '")';
      }
    }
    tagW.textContent = 'Breite ' + w + ' cm';

    if (!len) {
      piece.style.height = '120px';
      tagL.textContent = 'Länge – cm';
      return;
    }

    tagL.textContent = 'Länge ' + len + ' cm';
    var heightPx = Math.max(DRAW_MIN_PX, Math.min(maxPx, Math.round(len * pxPerCm)));
    piece.style.height = heightPx + 'px';
  }

  function getEffectiveLengthCm() {
    // Nachkommastellen aufrunden statt abschneiden: 150.7 wurde vorher still
    // zu 150, das Stueck waere also kuerzer als gemessen geworden. Aufrunden
    // ist die fuer den Kunden sichere Richtung.
    // Seit der cm/m-Eingabe liest ART.parseMass das Feld und liefert bereits
    // ganze, aufgerundete cm. Eine absurd grosse Zahl laeuft in die
    // Obergrenze (Beratungshinweis) und gilt nicht als leer.
    var p = ART.parseMass(lengthInput.value, einheitAktiv);
    if (p.fehler === 'zu_gross') return MAX_LENGTH_CM + 1;
    // Mindestbestelllaenge: kuerzere Laengen werden angehoben, nicht gesperrt.
    // Alles danach (Skizze, Preis, Menge, Zeileneigenschaften, Kaufleiste)
    // rechnet mit der angehobenen Laenge.
    return ART.mitMindestlaenge(p.cm, MIN_BESTELL_CM).cm;
  }

  // Ist die eingegebene Laenge kuerzer als die Mindestbestelllaenge? Dann
  // steht im Hinweis, was tatsaechlich geliefert und berechnet wird.
  // "8 m", "5,5 m", "4,35 m"
  function fmtMeter(cm) { return (cm / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' m'; }

  function laengeAngehoben() {
    var p = ART.parseMass(lengthInput.value, einheitAktiv);
    return p.fehler ? null : (ART.mitMindestlaenge(p.cm, MIN_BESTELL_CM).angehoben ? p.cm : null);
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  function svgEl(parent, name, attrs, text) {
    var el = document.createElementNS(SVG_NS, name);
    Object.keys(attrs).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  }

  // Rolle von oben: Ihr Stueck, Schnittkanten und der Rest, der bei uns bleibt.
  function drawRolle(svg, w, len) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var R = (w > 0 && ART.rolleFuer(w, farbBreiten)) || maxFarbBreite();
    var L = len > 0 ? len : 400;
    var x0 = 46;
    var y0 = 46;
    var sx = Math.min(240 / (L * 1.25), 150 / R);
    var sy = Math.max(sx, 70 / R);
    var rollH = R * sy;
    var pieceW = L * sx;
    var totalW = pieceW * 1.25;
    var ink = '#1d6b47';
    var defs = svgEl(svg, 'defs', {});
    var pat = svgEl(defs, 'pattern', { id: 'rwc-rest-' + TP_RC_ID, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
    svgEl(pat, 'line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: 'currentColor', 'stroke-opacity': '.28', 'stroke-width': 2 });

    svgEl(svg, 'rect', { x: x0, y: y0, width: totalW, height: rollH, fill: 'rgba(0,0,0,.05)', stroke: 'rgba(0,0,0,.28)', 'stroke-width': 1 });
    svgEl(svg, 'ellipse', { cx: x0 + totalW, cy: y0 + rollH / 2, rx: 9, ry: rollH / 2, fill: '#e9e5de', stroke: 'rgba(0,0,0,.28)', 'stroke-width': 1 });
    svgEl(svg, 'text', { x: x0 + totalW + 16, y: y0 + rollH / 2, 'font-size': 11, fill: 'currentColor', 'text-anchor': 'middle', transform: 'rotate(90 ' + (x0 + totalW + 16) + ' ' + (y0 + rollH / 2) + ')' }, 'Rolle ' + R + ' cm');

    if (!(w > 0) || w > maxFarbBreite()) {
      svgEl(svg, 'text', { x: x0 + totalW / 2, y: y0 + rollH / 2 + 4, 'font-size': 13, 'font-weight': 600, fill: 'currentColor', 'text-anchor': 'middle' }, 'Breite eingeben');
      return;
    }
    var ph = w * sy;
    if (R > w) {
      svgEl(svg, 'rect', { x: x0, y: y0 + ph, width: pieceW, height: rollH - ph, fill: 'url(#rwc-rest-' + TP_RC_ID + ')' });
      if (rollH - ph >= 16) {
        svgEl(svg, 'text', { x: x0 + pieceW / 2, y: y0 + ph + (rollH - ph) / 2 + 4, 'font-size': 11, fill: 'currentColor', 'text-anchor': 'middle' }, 'Rest bleibt bei uns');
      } else {
        // Duenner Reststreifen (z. B. 365 aus der 400-cm-Rolle): der Text passt
        // nicht hinein, steht deshalb direkt unter der Rolle. Nur Beschriftung.
        svgEl(svg, 'text', { x: x0, y: y0 + rollH + 15, 'font-size': 11, fill: 'currentColor', 'text-anchor': 'start' }, 'Rest bleibt bei uns');
      }
      svgEl(svg, 'line', { x1: x0 - 6, y1: y0 + ph, x2: x0 + pieceW + 6, y2: y0 + ph, stroke: ink, 'stroke-width': 1.5, 'stroke-dasharray': '5 3' });
    }
    svgEl(svg, 'rect', { x: x0, y: y0, width: pieceW, height: ph, fill: 'rgba(29,107,71,.16)', stroke: ink, 'stroke-width': 2 });
    svgEl(svg, 'line', { x1: x0 + pieceW, y1: y0 - 6, x2: x0 + pieceW, y2: y0 + rollH + 6, stroke: ink, 'stroke-width': 1.5, 'stroke-dasharray': '5 3' });
    svgEl(svg, 'text', { x: x0 + pieceW / 2, y: y0 + ph / 2 + 4, 'font-size': 12, 'font-weight': 700, fill: ink, 'text-anchor': 'middle' }, 'Ihr Stück');
    // Nur Beschriftung: die waagerechte Kante des Stuecks ist die Laenge
    // (pieceW = L * sx, entlang der abgerollten Bahn), die senkrechte die
    // Breite (ph = w * sy, quer zur Rolle). Beide Kanten tragen Wort und Wert.
    // Ist das Stueck sehr kurz gezeichnet, beginnt die Laengenangabe an der
    // linken Kante statt mittig - sonst liefe sie in die gedrehte
    // Breitenangabe links daneben.
    var lenMitte = pieceW >= 90;
    svgEl(svg, 'text', { x: lenMitte ? x0 + pieceW / 2 : x0, y: y0 - 12, 'font-size': 12, 'font-weight': 600, fill: ink, 'text-anchor': lenMitte ? 'middle' : 'start' }, 'Länge ' + (len > 0 ? len + ' cm' : '–'));
    svgEl(svg, 'text', { x: x0 - 14, y: y0 + ph / 2, 'font-size': 12, 'font-weight': 600, fill: ink, 'text-anchor': 'middle', transform: 'rotate(-90 ' + (x0 - 14) + ' ' + (y0 + ph / 2) + ')' }, 'Breite ' + w + ' cm');
  }

  var leisteBox = root.querySelector('[data-extra="leiste"]');
  var haftBox = root.querySelector('[data-extra="haft"]');
  var holzBox = root.querySelector('[data-extra="holz"]');
  var formulaExtras = root.querySelector('[data-formula-extras]');
  var zubehoerBox = root.querySelector('[data-zubehoer]');
  // Angebotskasten erst ab dieser berechneten Flaeche (Inhaber 2026-12-06).
  var angebotBox = root.querySelector('[data-rwc-angebot]');
  var ANGEBOT_AB_QM = 25;
  var leisteVarianten = (data.leiste || []).filter(function (v) { return v && parseFloat(v.price) > 0; });
  var holzVarianten = (data.holz || []).filter(function (v) { return v && parseFloat(v.price) > 0; });
  var holzLaenge = parseFloat(data.holz_laenge) || 0;
  // Breite der Haftunterlage steht im Variantentitel ("1 mm, 180 cm breit
  // (je lfm)"). Ohne erkennbare Breite faellt die Variante weg - lieber keine
  // Unterlage anbieten als eine geratene Menge berechnen.
  var haftVarianten = (data.haft || []).filter(Boolean).map(function (v) {
    var m = String(v.title || '').match(/(\d{2,3})\s*cm/);
    return m ? { id: v.id, title: v.title, price: parseFloat(v.price), breite: parseInt(m[1], 10) } : null;
  }).filter(function (v) { return v && v.breite > 0 && v.price > 0; });

  // Bahnen nebeneinander, jede in vollen Metern; abgerechnet je laufendem
  // Meter. Die Unterlage darf auch quer zum Teppich liegen (Inhaber
  // 2026-12-01): ueber alle Breiten und beide Richtungen gewinnt der
  // guenstigste Zuschnitt, bei Gleichstand der laengs liegende. Bei mehreren
  // Teppichbahnen (nurLaengs) ist die Raumform unbekannt: dort bleibt es laengs.
  function haftZuschnitt(varianten, w, len, nurLaengs) {
    if (!(w > 0 && len > 0)) return null;
    var beste = null;
    var kleinste = Infinity;
    (nurLaengs ? [false] : [false, true]).forEach(function (quer) {
      varianten.forEach(function (v) {
        var bahnen = Math.ceil((quer ? len : w) / v.breite - 1e-9);
        var meter = bahnen * Math.ceil((quer ? w : len) / 100 - 1e-9);
        var cent = Math.round(meter * v.price);
        if (cent < kleinste) {
          kleinste = cent;
          beste = { v: v, bahnen: bahnen, meter: meter, summe: cent / 100, quer: quer };
        }
      });
    });
    return beste;
  }

  // Antirutsch gehoert unter lose Teppiche, nicht unter raumgross verlegten
  // Teppichboden (Inhaber 2026-12-03, w-446): nur bis 12 m2 anbieten. Ohne
  // Masse bleibt sie sichtbar, bis die Flaeche feststeht.
  function haftGroesseOk(w, len) {
    if (!(w > 0 && len > 0)) return true;
    return (w * len) / 10000 <= 12 + 1e-9;
  }

  // Zusaetze nur fuer freigegebene Teppichboeden - dieselbe Freigabe wie
  // fuer das Einfassen, damit es genau eine Wahrheit gibt.
  function extrasAllowed() {
    return !!(target && target.einfassen === 'Verfügbar');
  }

  function farbeText() {
    if (!target) return '';
    var name = target.options.filter(function (_, i) { return i !== wIdx; }).join(' ');
    // Nummer nur anhaengen, wenn sie nicht schon im Optionsnamen steht
    // (sonst "Grau (075) (075)" in Warenkorb und Bestellung).
    if (!target.farbnummer) return name;
    if (name.indexOf('(' + target.farbnummer + ')') !== -1) return name;
    return name + ' (' + target.farbnummer + ')';
  }

  function updateExtras(w, len, area) {
    // leisteInvalid (TP-003): Kunde hat die Fußleiste ausdrücklich angehakt,
    // aber keine gültige Länge hinterlassen - unterscheidet sich von "gar
    // nicht gewählt" und darf die Bestellung nicht als reinen Teppichkauf
    // durchlassen. calculate() und der Klick-Handler sperren damit den
    // Warenkorb-Request, statt das Zubehör kommentarlos wegzulassen.
    var res = { items: [], sum: 0, lines: [], rows: [], leisteInvalid: false, leisteInvalidField: null, holzInvalid: false, holzInvalidField: null };
    var allowed = extrasAllowed();
    var geteilt = !!bahnenAktiv();
    // Raummass aus der Raumhilfe (tp-raummass.js setzt es bei "Uebernehmen"
    // samt dem uebernommenen Stueck): Umfang in cm fuer die Leisten-Vorschlaege.
    // Gilt nur, solange genau dieses Stueck im Rechner steht; sonst 0 =
    // unbekannt. Zwei Stuecke in zwei Warenkorbzeilen (Vermerk) werden nie
    // vorbelegt - sonst kaeme die Leiste fuer den Raum doppelt.
    var attr = function (n) { return root && root.getAttribute ? root.getAttribute(n) || '' : ''; };
    var raumB = parseInt(attr('data-raum-b'), 10);
    var raumL = parseInt(attr('data-raum-l'), 10);
    var bahnenInfo = bahnenAktiv();
    var zweiZeilen = !!(bahnenInfo && bahnenInfo.text);
    var raumCm = raumB > 0 && raumL > 0 && !zweiZeilen && attr('data-raum-stueck') === artMode() + ':' + w + ':' + len
      ? 2 * (raumB + raumL) : 0;
    if (leisteBox) {
      // Preisstufe aus dem Materialwert des gewaehlten Teppichbodens (siehe
      // leisteMaterial). Teurer als die hoechste Stufe: keine Leiste.
      var mat = leisteMaterial(w);
      var mitStufen = leisteStufen.liste.length > 0;
      var stufe = mitStufen ? leisteStufeFuer(mat.rate) : 0;
      var showL = allowed && leisteVarianten.length > 0 && !leisteStufen.unlesbar && (!mitStufen || stufe > 0);
      leisteBox.hidden = !showL;
      var sel = leisteBox.querySelector('[data-leiste-hoehe]');
      // Auswahl = Hoehen (Option 1). Jede Hoehe gibt es in jeder Stufe, die
      // Liste haengt also nicht an der gewaehlten Farbe.
      if (showL && sel && !sel.options.length) {
        var lGesehen = {};
        leisteVarianten.forEach(function (v) {
          var h = leisteHoehe(v);
          if (!h || lGesehen[h]) return;
          lGesehen[h] = true;
          var o = document.createElement('option');
          o.value = h;
          o.textContent = h;
          sel.appendChild(o);
        });
      }
      var an = showL && leisteBox.querySelector('[data-leiste-an]').checked;
      leisteBox.querySelector('[data-leiste-felder]').hidden = !an;
      var meterIn = leisteBox.querySelector('[data-leiste-meter]');
      var meterLabel = leisteBox.querySelector('[data-leiste-meter-label]');
      var raumHinweis = leisteBox.querySelector('[data-leiste-raumhinweis]');
      if (meterLabel) meterLabel.textContent = meterLabel.getAttribute(geteilt ? 'data-label-raum' : 'data-label-stueck');
      if (raumHinweis) raumHinweis.hidden = !geteilt;
      // Vorschlag: Umfang des Raums aus der Raumhilfe (die Leiste laeuft an
      // der Wand), sonst als Schaetzung der Umfang des Stuecks, aufgerundet.
      // Eigene Eingabe gewinnt.
      var nachRaum = raumCm > 0;
      var vorbelegt = meterIn && !meterIn.getAttribute('data-touched');
      if (vorbelegt && w > 0 && len > 0) {
        meterIn.value = nachRaum ? Math.ceil(raumCm / 100 - 1e-9) : geteilt ? '' : Math.ceil((2 * (w + len)) / 100);
      }
      // Eingabe mit Komma oder Punkt. Gefertigt wird in ganzen Streifen quer
      // ueber die Rolle (leisteStreifen), berechnet in vollen Metern.
      // Aufgerundet wird sichtbar, nicht still.
      var eingabe = parseFloat(String((meterIn && meterIn.value) || '').replace(',', '.')) || 0;
      var lz = leisteStreifen(eingabe, mat.rolleCm);
      var m = lz.meter;
      var lv = showL && sel ? leisteVariante(sel.value, stufe) : null;
      // TP-003 auch fuer die Hoehe: fehlt ihre Variante in dieser Stufe
      // (nicht lieferbar, Preis 0), haelt das den Kauf an, statt die
      // angehakte Leiste wegzulassen.
      res.leisteInvalid = an && (m <= 0 || !lv);
      if (res.leisteInvalid) res.leisteInvalidField = m <= 0 ? 'meter' : 'hoehe';
      var lHint = leisteBox.querySelector('[data-leiste-hint]');
      var lPreisEl = leisteBox.querySelector('[data-leiste-preis]');
      // K4: Preis fuer dieses Stueck - Umfang in ganzen Streifen mal Preis der
      // gewaehlten (sonst der ersten) Hoehe. Ohne Masse der Meterpreis.
      var lUmfangEl = leisteBox.querySelector('[data-leiste-umfang]');
      // Ohne gewaehlte Hoehe die erste - nie die einer anderen als der gewaehlten.
      var lPreisV = lv || (showL && !(sel && sel.value) ? leisteVariante(leisteHoehe(leisteVarianten[0]), stufe) : null);
      var lUmfang = !(w > 0 && len > 0) ? 0 : nachRaum ? Math.ceil(raumCm / 100 - 1e-9) : Math.ceil((2 * (w + len)) / 100 - 1e-9);
      var lMeterVorschlag = an ? m : geteilt && !nachRaum ? 0 : leisteStreifen(lUmfang, mat.rolleCm).meter;
      if (lPreisEl && lPreisV) {
        // Paket C: nicht angehakt steht der Betrag als Aufpreis ("+ ..."),
        // damit er nicht wie ein Teil der Summe darunter liest. Nur Anzeige.
        lPreisEl.textContent = lMeterVorschlag > 0
          ? (an ? '' : '+ ') + fmt(lMeterVorschlag * parseFloat(lPreisV.price) / 100) + ' €'
          : fmt(parseFloat(lPreisV.price) / 100) + ' € / m';
      } else if (lPreisEl) {
        lPreisEl.textContent = '';
      }
      if (lUmfangEl && !lPreisV) {
        lUmfangEl.textContent = showL ? 'Diese Höhe ist gerade nicht lieferbar' : '';
      } else if (lUmfangEl) {
        // Ohne Raummass ist der Vorschlag nur eine Schaetzung aus dem Stueck.
        lUmfangEl.textContent = lMeterVorschlag > 0
          ? (an ? '' : nachRaum ? 'Ihr Raum: Umfang ' + fmtMeter(raumCm) + ' · '
            : 'Schätzung (Umfang Ihres Stücks ' + lUmfang + ' m) · ') + lMeterVorschlag + ' m × ' + fmt(parseFloat(lPreisV.price) / 100) + ' €'
          : 'Preis je laufendem Meter';
      }
      if (an && lv && m > 0) {
        var lPreis = parseFloat(lv.price) / 100;
        var lHoehe = leisteHoehe(lv);
        var lProps = {
          'Zu Teppichboden': data.product_title,
          'Farbe wie Teppichboden': farbeText(),
          'Höhe': lHoehe,
          'Länge': m + ' m'
        };
        // Zuschnitt fuer die Fertigung: so viele Streifen quer ueber die Rolle.
        if (lz.streifen > 0) lProps['Zuschnitt'] = lz.streifen + ' Streifen à ' + fmtMeter(lz.rolleM * 100);
        res.items.push({ id: lv.id, quantity: m, properties: lProps });
        res.sum += m * lPreis;
        res.rows.push(['Fußleiste ' + lHoehe + ' · ' + m + ' m', m * lPreis]);
        res.lines.push('+ Fußleiste ' + lHoehe + ': ' + m + ' m × ' + fmt(lPreis) + ' € = ' + fmt(m * lPreis) + ' €');
        if (lHint) {
          var lText = lz.streifen > 0
            ? (m !== eingabe ? fmtMeter(eingabe * 100) + ' werden als ' : '') + lz.streifen + ' Streifen à ' +
              fmtMeter(lz.rolleM * 100) + ' = ' + m + ' m gefertigt und berechnet – wir schneiden quer über die ganze Rolle. '
            : (m !== eingabe ? fmtMeter(eingabe * 100) + ' werden als ' + m + ' volle Meter berechnet. ' : '');
          var lBasis = !vorbelegt ? ''
            : nachRaum ? 'Vorschlag nach Ihrem Raum (Umfang ' + fmtMeter(raumCm) + '). '
            : 'Vorschlag geschätzt aus dem Umfang Ihres Stücks – die Leiste läuft an der Wand, tragen Sie am besten Ihren Raumumfang ein. ';
          lHint.textContent = lBasis + lText + fmt(lPreis) + ' € je Meter inklusive Material, Farbe wie Ihr Teppichboden.';
        }
      } else if (lHint) {
        lHint.textContent = !an ? ''
          : res.leisteInvalidField === 'hoehe' ? 'Diese Höhe ist gerade nicht lieferbar. Bitte eine andere Höhe wählen.'
          : geteilt && raumHinweis ? raumHinweis.textContent
          : 'Bitte Höhe und Länge angeben. Vorschlag ist der Umfang Ihres Stücks.';
        if (geteilt && an && raumHinweis && res.leisteInvalidField === 'meter') raumHinweis.hidden = true;
      }
    }
    if (haftBox) {
      var showH = allowed && haftVarianten.length > 0 && haftGroesseOk(w, len);
      haftBox.hidden = !showH;
      var hAn = showH && haftBox.querySelector('[data-haft-an]').checked;
      var hHint = haftBox.querySelector('[data-haft-hint]');
      var hBasis = haftBox.querySelector('[data-haft-basis]');
      if (hBasis) hBasis.hidden = !geteilt;
      var hPreisEl = haftBox.querySelector('[data-haft-preis]');
      if (hPreisEl && haftVarianten.length) {
        hPreisEl.textContent = 'ab ' + fmt(Math.min.apply(null, haftVarianten.map(function (v) { return v.price; })) / 100) + ' € / m';
      }
      var hPreisSetzen = function (b) { if (hPreisEl && b) hPreisEl.textContent = (hAn ? '' : '+ ') + fmt(b.summe) + ' €'; };
      var beste = showH ? haftZuschnitt(haftVarianten, w, len, geteilt) : null;
      hPreisSetzen(beste);
      if (hHint) {
        hHint.textContent = beste
          ? beste.v.breite + ' cm breit · ' + beste.bahnen + (beste.bahnen === 1 ? ' Bahn' : ' Bahnen') + (beste.quer ? ' quer' : '') + ' = ' + beste.meter + ' lfm'
          : 'Von der Rolle, Preis je laufendem Meter';
      }
      if (hAn && beste) {
        var hProps = {
          'Zu Teppichboden': data.product_title,
          'Ausführung': beste.v.title,
          'Bahnen': String(beste.bahnen)
        };
        // Fuer Zuschnitt und Verlegung: die Bahnen liegen quer zum Teppich.
        if (beste.quer) hProps['Verlegung'] = 'quer zum Teppich';
        res.items.push({ id: beste.v.id, quantity: beste.meter, properties: hProps });
        res.sum += beste.summe;
        res.rows.push(['Haftunterlage · ' + beste.meter + ' m', beste.summe]);
        res.lines.push('+ Haftunterlage: ' + beste.meter + ' m × ' + fmt(beste.v.price / 100) + ' € = ' + fmt(beste.summe) + ' €');
      }
    }
    if (holzBox) {
      var showHolz = holzVarianten.length > 0 && holzLaenge > 0;
      holzBox.hidden = !showHolz;
      var holzAn = showHolz && holzBox.querySelector('[data-holz-an]').checked;
      holzBox.querySelector('[data-holz-felder]').hidden = !holzAn;
      var holzInput = holzBox.querySelector('[data-holz-meter]');
      var holzRaumCm = raumCm;
      var holzVorbelegt = holzInput && !holzInput.getAttribute('data-touched');
      if (holzVorbelegt && w > 0 && len > 0) {
        // Holzleisten werden in Leisten berechnet: der echte Umfang darf
        // vorher nicht auf volle Meter aufgerundet werden. Raum vor Stueck.
        // Zwei Stuecke in zwei Zeilen: nicht vorbelegen (wie die gekettelte Leiste).
        holzInput.value = zweiZeilen ? '' : String((holzRaumCm > 0 ? holzRaumCm : 2 * (w + len)) / 100).replace('.', ',');
      }
      var holzText = String((holzInput && holzInput.value) || '').trim();
      var holzMeter = /^\d+([,.]\d+)?$/.test(holzText) ? Number(holzText.replace(',', '.')) : 0;
      var holzSel = holzBox.querySelector('[data-holz-variante]');
      var holzV = holzVarianten.filter(function (v) { return String(v.id) === String(holzSel.value); })[0];
      var holzStangen = holzMeter > 0 ? Math.ceil(holzMeter / holzLaenge - 1e-9) : 0;
      var holzMeterOk = Number.isSafeInteger(holzStangen) && holzStangen > 0;
      var holzPreisOk = holzV && Number.isSafeInteger(holzStangen * holzV.price);
      var holzOk = holzAn && holzV && holzMeterOk && holzPreisOk;
      res.holzInvalid = holzAn && !holzOk;
      if (res.holzInvalid) res.holzInvalidField = !holzMeterOk || (holzV && !holzPreisOk) ? 'meter' : 'variante';
      if (holzMeterOk && (!holzV || holzPreisOk)) markInvalid(holzInput, false);
      if (holzV) markInvalid(holzSel, false);
      var holzPreis = holzBox.querySelector('[data-holz-preis]');
      if (holzPreis && showHolz) holzPreis.textContent = holzOk ? fmt(holzStangen * holzV.price / 100) + ' €' : 'ab ' + fmt(Math.min.apply(null, holzVarianten.map(function (v) { return v.price; })) / 100) + ' € / Leiste';
      var holzErgebnis = holzBox.querySelector('[data-holz-ergebnis]');
      if (holzErgebnis) holzErgebnis.textContent = holzOk ? holzStangen + (holzStangen === 1 ? ' Leiste' : ' Leisten') + ' à ' + fmt(holzLaenge) + ' m = ' + fmt(holzStangen * holzLaenge) + ' m' +
        (!holzVorbelegt ? '' : holzRaumCm > 0 ? ' · nach Ihrem Raumumfang' : ' · geschätzt aus dem Umfang Ihres Stücks') : (holzAn ? 'Bitte Länge und Farbe wählen.' : '');
      if (holzOk) {
        res.items.push({ id: holzV.id, quantity: holzStangen, properties: { 'Zu Bodenbelag': data.product_title } });
        res.sum += holzStangen * holzV.price / 100;
        res.rows.push(['Sockelleiste · ' + holzStangen + (holzStangen === 1 ? ' Leiste' : ' Leisten'), holzStangen * holzV.price / 100]);
        res.lines.push('+ Sockelleiste: ' + holzStangen + (holzStangen === 1 ? ' Leiste' : ' Leisten') + ' × ' + fmt(holzV.price / 100) + ' € = ' + fmt(holzStangen * holzV.price / 100) + ' €');
      }
    }
    if (formulaExtras) {
      while (formulaExtras.firstChild) formulaExtras.removeChild(formulaExtras.firstChild);
      res.lines.forEach(function (l) {
        var div = document.createElement('div');
        div.textContent = l;
        formulaExtras.appendChild(div);
      });
      formulaExtras.hidden = !res.lines.length;
    }
    if (typeof zubehoerBox !== 'undefined' && zubehoerBox) {
      zubehoerBox.hidden = !((leisteBox && !leisteBox.hidden) || (haftBox && !haftBox.hidden) || (holzBox && !holzBox.hidden));
    }
    return res;
  }

  // Gekettelte Fussleiste (Inhaber 2026-10-16): Meterpreis = 5,50 EUR
  // Fertigung + Hoehe x m²-Preis des Teppichbodens. Das Leistenprodukt fuehrt
  // dafuer je Hoehe (Option 1) Preisstufen (Option 2 "fuer Teppich bis
  // X €/m²"); die Preise sind mit der Obergrenze der Stufe gerechnet. Hier
  // wird nur die passende Stufe gewaehlt - Preise stehen allein in Shopify.
  // Fehlt Option 2 (altes Produkt mit nur der Hoehe), gilt der
  // Variantenpreis wie bisher.
  function leisteHoehe(v) {
    return v ? String((v.options && v.options[0]) || v.title || '') : '';
  }
  function leisteStufe(v) {
    var t = v && v.options && v.options[1];
    var mt = t ? String(t).match(/bis\s*(\d+)/i) : null;
    return mt ? parseInt(mt[1], 10) : 0;
  }
  // Stufen einmal beim Laden, aufsteigend. Traegt eine Variante eine zweite
  // Option ohne lesbares "bis <Zahl>" (umbenannt, vertippt), ist das Produkt
  // unlesbar: dann keine Leiste statt still der billigsten Stufe.
  var leisteStufen = (function () {
    var liste = [];
    var unlesbar = false;
    leisteVarianten.forEach(function (v) {
      var st = leisteStufe(v);
      if (st > 0) {
        if (liste.indexOf(st) === -1) liste.push(st);
      } else if (v.options && v.options.length > 1) {
        unlesbar = true;
      }
    });
    liste.sort(function (a, b) { return a - b; });
    return { liste: liste, unlesbar: unlesbar };
  })();
  // Kleinste Stufe, die den m²-Preis traegt; 0 = teurer als jede Stufe.
  function leisteStufeFuer(rate) {
    if (!(rate > 0)) return 0;
    for (var i = 0; i < leisteStufen.liste.length; i++) {
      if (rate <= leisteStufen.liste[i] + 1e-9) return leisteStufen.liste[i];
    }
    return 0;
  }
  function leisteVariante(hoehe, stufe) {
    return leisteVarianten.filter(function (v) {
      return leisteHoehe(v) === String(hoehe) && (!stufe || leisteStufe(v) === stufe);
    })[0] || null;
  }
  // Material kommt aus der Rolle, von der zugeschnitten wird: bei Meterware
  // die gewaehlte Breite, bei Raummass dieselbe Rolle wie "Aus Rolle" am
  // Teppichboden (ART.rolleFuer, mit Zugabe). Bewertet wird mit dem
  // Meterwarepreis dieser Rolle - der
  // Raummass-Aufschlag ist Zuschnitt, kein Material. Ohne passende Variante
  // zaehlt der Preis der gewaehlten (lieber eine Stufe zu hoch als zu tief).
  function leisteMaterial(w) {
    if (wIdx === -1) return { rolleCm: widths[0] || 0, rate: rateOf(target) };
    if (artMode() !== 'raum') return { rolleCm: w || 0, rate: rateOf(target) };
    var rolle = (w > 0 && ART.rolleFuer(w, farbBreiten)) || maxFarbBreite();
    var mv = rolle > 0 ? variantFor(baseOptions(), byWidth(rolle)) : null;
    return { rolleCm: rolle, rate: rateOf(mv) || rateOf(target) };
  }
  // Ganze Streifen quer ueber die Rolle: die Laenge steigt auf volle
  // Rollenbreiten (17 m aus der 4-m-Rolle = 5 Streifen = 20 m), berechnet
  // werden volle Meter. Ohne bekannte Rollenbreite volle Meter wie bisher.
  function leisteStreifen(eingabeM, rolleCm) {
    if (!(eingabeM > 0)) return { streifen: 0, meter: 0, rolleM: 0 };
    if (!(rolleCm > 0)) return { streifen: 0, meter: Math.ceil(eingabeM - 1e-9), rolleM: 0 };
    var n = Math.ceil((eingabeM * 100) / rolleCm - 1e-9);
    return { streifen: n, meter: Math.ceil((n * rolleCm) / 100 - 1e-9), rolleM: rolleCm / 100 };
  }

  var einfassBox = root.querySelector('[data-einfass-box]');
  function colorKey(v) {
    return v.options.filter(function (_, i) { return i !== wIdx; }).map(norm).join('|');
  }
  // Farbe per service.basisvariante: jede Variante derselben Farbe dieses
  // Produkts fuehrt zur passenden Variante des Einfassprodukts.
  function updateEinfassChips() {
    if (!einfassBox) return;
    var show = false;
    var key = target ? colorKey(target) : '';
    einfassBox.querySelectorAll('[data-einfass-ziel]').forEach(function (a) {
      var map = (data.einfass || {})[a.getAttribute('data-einfass-ziel')] || {};
      var ziel = null;
      if (extrasAllowed()) {
        Object.keys(map).forEach(function (basisId) {
          if (ziel || basisId === '_') return;
          var bv = variants.filter(function (v) { return String(v.id) === basisId; })[0];
          if (bv && colorKey(bv) === key) ziel = map[basisId];
        });
      }
      a.hidden = !ziel;
      if (ziel) {
        var u = new URL(a.getAttribute('href'), window.location.href);
        u.searchParams.set('variant', ziel);
        a.setAttribute('href', u.href);
        show = true;
      }
    });
    einfassBox.hidden = !show;
  }

  // Nummeriert die sichtbaren Schritte durch. Gezaehlt wird nur, was der Kunde
  // wirklich sieht: die Art-Karten sind Schritt 2, die Breitenwahl entfaellt im
  // Raummass, und die Zusaetze zaehlen weiter. Vorher blieb die Art
  // ungezaehlt - "Art" und "Laenge" trugen beide die 2.
  function renumberSteps() {
    // Vor dem Rechner steht die Farbwahl als eigener Block - die faellt weg,
    // wenn das Produkt keine Farboption hat. Feste 2 haette dann bei "2"
    // begonnen, ohne dass es je eine 1 gab. Gezaehlt wird deshalb hinter den
    // Schrittzeilen, die auf der Seite sichtbar vor dem Rechner stehen.
    var davor = 0;
    Array.prototype.forEach.call(document.querySelectorAll('.tp-step-heading'), function (el) {
      if (el.offsetParent === null || root.contains(el)) return;
      if (el.compareDocumentPosition(root) & Node.DOCUMENT_POSITION_FOLLOWING) davor++;
    });
    var n = davor + 1;
    function setNum(scope) {
      var el = scope && scope.querySelector('.tp-step-heading__number');
      if (el && el.offsetParent !== null) el.textContent = String(n++);
    }
    setNum(root.querySelector('[data-art-field]'));
    setNum(root.querySelector('[data-width-field]'));
    setNum(root.querySelector('[data-length-step]'));
    root.querySelectorAll('[data-extra]').forEach(function (x) { if (!x.hidden) setNum(x); });
    // Zubehoer als ein Schritt (w-096 E); updateExtras() hat ihn vorher ein- oder ausgeblendet.
    setNum(root.querySelector('[data-zubehoer]'));
  }

  // Bahnen aus dem Helfer: gilt nur, solange Meterware, Rolle und Gesamt-
  // laenge noch genau dazu passen.
  var bahnenHint = root.querySelector('[data-bahnen-hint]');
  function bahnenAktiv() {
    var n = parseInt(root.getAttribute('data-bahnen') || '', 10);
    var bl = parseInt(root.getAttribute('data-bahn-laenge') || '', 10);
    var bw = parseInt(root.getAttribute('data-bahn-breite') || '', 10);
    // data-zuschnitt-text: Stueck aus einer Zwei-Stuecke-Loesung (Inhaber
    // 2026-10-03), dann genuegt eine Bahn; der Text steht so im Vermerk.
    var text = root.getAttribute('data-zuschnitt-text') || '';
    if (!(n >= (text ? 1 : 2)) || !(bl > 0) || artMode() !== 'meter') return null;
    if (selectedWidth() !== bw || getEffectiveLengthCm() !== n * bl) return null;
    return { n: n, laenge: bl, text: text };
  }
  function bahnenLoeschen() {
    root.removeAttribute('data-bahnen');
    root.removeAttribute('data-bahn-laenge');
    root.removeAttribute('data-bahn-breite');
    root.removeAttribute('data-zuschnitt-text');
  }
  function zeigeBahnen() {
    if (!bahnenHint) return;
    var b = bahnenAktiv();
    bahnenHint.hidden = !b;
    if (!b) return;
    while (bahnenHint.firstChild) bahnenHint.removeChild(bahnenHint.firstChild);
    bahnenHint.appendChild(document.createTextNode(b.text ? b.text + '. '
      : 'Zuschnitt in ' + b.n + ' Bahnen à ' + b.laenge + ' cm – Sie erhalten ' + b.n + ' einzelne Rollen. '));
    if (b.text) return;
    var eins = document.createElement('button');
    eins.type = 'button';
    eins.className = 'tp-rwc-linkbtn';
    eins.textContent = 'Lieber als ein Stück';
    eins.addEventListener('click', function () { bahnenLoeschen(); calculate(); });
    bahnenHint.appendChild(eins);
  }

  function calculate() {
    // Die Freigabe fuer ein zweites Stueck desselben Masses gilt nur, solange
    // der Hinweis dazu steht - jede neue Eingabe fragt wieder nach.
    doppeltFreigabe = '';
    if (angebotBox) angebotBox.hidden = true;
    syncArtUi();
    zeigeBahnen();
    var w = selectedWidth();
    var raum = artMode() === 'raum';
    // Die Zugabe greift nur im Raummass - bei Meterware bekommt der Kunde die
    // volle Rollenbreite, ein Zugabe-Satz waere dort schlicht falsch.
    if (messRaum) messRaum.hidden = !raum;
    if (messLaenge) messLaenge.hidden = raum;
    var wErr = raum ? ART.pruefeBreite(w, WUNSCH_MIN_CM, maxRaumBreite()) : '';
    // Nicht lesbare Breite ("abc", "2,5,0", "-250"): ohne diese Pruefung
    // bliebe sie still "leer", ohne Meldung. Dieselbe Meldung wie bei der
    // Laenge. Ein Komma ist seit der cm/m-Eingabe kein Fehler mehr.
    var wFehler = (raum && wunschInput) ? ART.parseMass(wunschInput.value, einheitAktiv).fehler : '';
    var wBad = wFehler === 'ungueltig' || wFehler === 'negativ';
    if (wBad) wErr = errComma ? errComma.textContent : 'Bitte nur eine Zahl eingeben – zum Beispiel 250 (cm) oder 2,50 m.';
    // "3,60" ohne Einheit ist 4 cm: derselbe Meter-Hinweis wie bei der Laenge,
    // aber nur, wenn die Zahl in Metern eine moegliche Breite waere (nicht "49 m").
    var wAlsM = raum && wunschInput && !wBad && einheitAktiv !== 'm' && wErr && wErr !== 'leer' && w < WUNSCH_MIN_CM
      ? ART.parseMass(wunschInput.value, 'm').cm : 0;
    var wMeter = wAlsM >= WUNSCH_MIN_CM && wAlsM <= maxRaumBreite() ? ART.meterHinweis(wunschInput.value, WUNSCH_MIN_CM) : '';
    if (wMeter) wErr += ' ' + wMeter;
    zeigeMeterBreite(wMeter ? ART.meterVorschlag(wunschInput.value, WUNSCH_MIN_CM, maxRaumBreite()) : 0);
    if (raum && !wBad && wErr && wErr !== 'leer') {
      var tausch = ART.tauschHinweis(w, ART.parseMass(lengthInput.value, einheitAktiv).cm, WUNSCH_MIN_CM, maxRaumBreite(), 100, MAX_LENGTH_CM);
      if (tausch) wErr = 'Breiter als ' + maxRaumBreite() + ' cm geht nicht aus einem Stück. ' + tausch;
    }
    if (wunschError) {
      wunschError.textContent = (raum && wErr && wErr !== 'leer') ? wErr : '';
      wunschError.hidden = !wunschError.textContent;
    }
    if (wunschInput && !wErr) markInvalid(wunschInput, false);
    else if (wunschInput && wunschError && !wunschError.hidden) wunschInput.setAttribute('aria-invalid', 'true');
    var len = getEffectiveLengthCm();
    var blocked = (len === -1);
    var tooLong = len > MAX_LENGTH_CM;
    var valid = !blocked && !tooLong && len >= 100 && !wErr;
    // Das Stueck fuer die klebende Kaufleiste: Breite, sobald sie feststeht,
    // Laenge nur, wenn sie gueltig ist. Die Leiste rechnet nichts nach.
    root.setAttribute('data-tp-breite', w > 0 && !wErr ? String(w) : '');
    root.setAttribute('data-tp-laenge', valid && w > 0 ? String(len) : '');

    // Nicht lesbare Laenge bekommt eine klare Meldung statt einer stillen
    // Umdeutung. "150,7" und "3,5 m" sind gueltig (siehe ART.parseMass).
    var lenFehler = ART.parseMass(lengthInput.value, einheitAktiv).fehler;
    var badInput = lenFehler === 'ungueltig' || lenFehler === 'negativ';
    if (errComma) errComma.hidden = !badInput;
    zeigeGegenprobe(lengthEcho, 'Länge', lengthInput);
    // Zu lang: keine gruene Bestaetigung neben der roten Fehlermeldung.
    if (tooLong && lengthEcho) lengthEcho.hidden = true;
    // Unter 100 cm: keine gruene Gegenprobe ("Laenge = 3 cm" bei "2,5"),
    // sondern sofort der Hinweis, wie Meter einzugeben sind (#3014). Nur
    // Anzeige - Laenge, Preis und Warenkorb bleiben unveraendert.
    if (lengthEcho) {
      // Getippter Wert, nicht die auf die Mindestlaenge angehobene Laenge.
      var rohCm = ART.parseMass(lengthInput.value, einheitAktiv).cm;
      var kurzHinweis = ART.meterHinweis(lengthInput.value, 100);
      lengthEcho.classList.toggle('tp-rwc-gegen--hinweis', !!kurzHinweis);
      if (kurzHinweis) { lengthEcho.textContent = kurzHinweis; lengthEcho.hidden = false; }
      else if (rohCm > 0 && rohCm < 100) lengthEcho.hidden = true;
      zeigeMeterLaenge(ART.meterVorschlag(lengthInput.value, 100, MAX_LENGTH_CM));
    }
    if (mindestHint) {
      var eingabeKurz = laengeAngehoben();
      mindestHint.textContent = eingabeKurz
        ? 'Mindestbestellmenge ' + fmtMeter(MIN_BESTELL_CM) + ': Ihre ' + fmtMeter(eingabeKurz) + ' werden auf ' + fmtMeter(MIN_BESTELL_CM) + ' angehoben – so liefern und berechnen wir es.'
        : mindestHintBasis;
      mindestHint.classList.toggle('tp-rwc-note--angehoben', !!eingabeKurz);
    }
    zeigeGegenprobe(wunschEcho, 'Breite', raum ? wunschInput : null);
    if (wErr && wunschEcho) wunschEcho.hidden = true;

    // "0" oder "-5" sind keine leere Eingabe: dann Mindestlaenge zeigen.
    var lenEingegeben = String(lengthInput.value || '').trim() !== '';
    errMin.hidden = badInput || blocked || tooLong || !((len > 0 && len < 100) || (lenEingegeben && len === 0));
    // Entscheidung fuer snippets/tp-formular.liquid festhalten: die Ebene blendet
    // errMin bis zum Verlassen des Feldes aus und darf das nicht als Rechner-Stand lesen.
    errMin.dataset.tpRechner = errMin.hidden ? "0" : "1";
    if (errMax) {
      errMax.textContent = tpRcCfg.bestandGefuehrt
        ? 'Für diesen Sonderposten sind höchstens ' + (MAX_LENGTH_CM / 100).toLocaleString('de-DE') + ' m Länge verfügbar.'
        : 'Über ' + (MAX_LENGTH_CM / 100) + ' m Länge beraten wir Sie lieber persönlich – bitte kurz anrufen, damit Zuschnitt und Lieferung passen.';
      errMax.hidden = !tooLong;
    }
    // Ueber der Hoechstlaenge (50 m) bleibt der Angebotskasten stehen: Grossmengen
    // sind die wertvollsten Anfragen (Kundenreise 23.12., B3). Nicht bei Sonderposten
    // mit gefuehrtem Bestand - dort ist die Hoechstlaenge der Rest auf der Rolle.
    if (angebotBox && tooLong && !tpRcCfg.bestandGefuehrt && w > 0 && !wErr) angebotBox.hidden = false;

    target = findVariant(w);
    syncHeadlinePrice(target);
    var ok = !!(target && target.available) && (!raum || raumMoeglich(target));
    // Laenger als das Zuschnitt-Bundle reicht: nur als Meterware moeglich.
    var restZuLang = !!(raum && target && target.rest_raum && len > 0 && !restZuschnittFuer(len));
    if (restZuLang) ok = false;
    // Farbe nur als ganze Rolle (lieferant.wunschmass = false): der Knopf ist
    // per CSS weg, die Kaufleiste richtet sich aber nach aria-disabled.
    if (target && !serviceFor(target).wunschmass) ok = false;
    // Nur Anzeige: die Grenze schon vor der Eingabe am Laengenfeld nennen.
    var restGrenze = root.querySelector('[data-rest-raum-grenze]');
    if (restGrenze) {
      var restMaxCm = raum && restRaum ? Math.min(restRaumMaxCm(), MAX_LENGTH_CM) : 0;
      restGrenze.textContent = restMaxCm >= 100
        ? 'Als Raummaß bis ' + (restMaxCm / 100).toLocaleString('de-DE') + ' m Länge bestellbar, länger nur als Meterware.' : '';
      restGrenze.hidden = !restGrenze.textContent;
    }
    updateEinfassChips();
    updateMuster();

    if (blocked) {
      errStock.hidden = true;
    } else if (!target) {
      errStock.textContent = 'Diese Kombination ist nicht verfügbar.';
      errStock.hidden = false;
    } else if (!target.available) {
      errStock.textContent = 'Diese Breite ist derzeit nicht lieferbar.';
      errStock.hidden = false;
    } else if (restZuLang) {
      errStock.textContent = 'Für diese Länge reicht die Rolle als Raummaß nicht. Bitte kürzer wählen oder als Meterware bestellen.';
      errStock.hidden = false;
    } else {
      errStock.hidden = true;
    }

    zeigeStueck(w, valid && ok ? len : 0);
    draw(w, valid ? len : 0);

    // Vor der ersten Laengeneingabe zeigten Skizze und Rechenbox nur
    // Platzhalter ("L: - cm", "-"), was wie ein defekter Rechner aussah.
    // Beide bleiben deshalb verborgen, bis eine Laenge eingegeben ist -
    // dann erscheinen sie gemeinsam mit echten Werten.
    var hasLength = len > 0 && !wErr;
    calcBox.hidden = !hasLength;
    drawFigure.hidden = !hasLength;

    var extras;
    if (valid && target && ok) {
      var area = (w * len) / 10000;
      // Im cm-genauen Modus ist target.price der Preis pro 0,01 m² in Cent,
      // sonst der Preis pro m² in Cent.
      var rate = cmExact ? parseFloat(target.price) : parseFloat(target.price) / 100;
      // Menge fuer den Warenkorb: 0,01-m²-Einheiten (exakt, da alle
      // Rollenbreiten volle Meter sind) oder volle Quadratmeter (aufgerundet).
      // TP-004: aus den ganzzahligen cm-Massen (roundedHundredthsQty), nicht
      // aus der bereits gerundeten "area" - siehe Kommentar dort.
      var qty = cmExact ? roundedHundredthsQty(w, len) : Math.ceil(area);
      var billedArea = target.quote_only ? area : (cmExact ? qty / 100 : qty);
      var total = target.quote_only ? Math.round(billedArea * rate * 100) / 100 : billedArea * rate;
      var restMindest = false;
      if (target.rest_raum) {
        var restMenge = restRaumMenge(w, len);
        restMindest = restMenge > Math.round((w * len) / 100);
        billedArea = restMenge / 100;
        total = restMenge * restRaum.price / 100;
      }

      formulaArea.textContent = w + ' cm × ' + len + ' cm = ' + fmt(area) + ' m²';

      // Nur der aufrundende Modus braucht einen Hinweis - sonst stuende dort
      // eine Gleichung, die fuer den Kunden nicht aufgeht.
      if (formulaRound) {
        var isRounded = !target.quote_only && !target.rest_raum && !cmExact && qty > area + 0.0001;
        if (isRounded) {
          // Zugeschnitten wird das eingegebene Mass, nur die Abrechnung geht auf volle m².
          formulaRound.textContent = 'Berechnet wird in vollen m² – aufgerundet auf ' + qty + ' m². Zugeschnitten wird Ihr Maß ' + w + ' × ' + len + ' cm.';
        }
        formulaRound.hidden = !isRounded;
      }
      // Restrolle unter dem Mindestpreis (Issue 3015, Inhaber 2026-12-14): nur
      // Anzeige. Die Zeile nennt den Betrag, der abgerechnet wird (total, wie im
      // Warenkorb), statt einer zurueckgerechneten Flaeche; die echte Flaeche
      // steht in der Zeile darueber.
      formulaPrice.textContent = restMindest
        ? 'Mindestpreis für kleine Zuschnitte: ' + fmt(total) + ' €'
        : fmt(billedArea) + ' m² × ' + fmt(rate) + ' €/m² = ' + fmt(total) + ' €';
      if (angebotBox) angebotBox.hidden = !(billedArea >= ANGEBOT_AB_QM);

      extras = updateExtras(w, len, billedArea);
      // Eine Summe auf der Seite: Teppichboden plus gewaehlte Zusaetze. Die
      // Aufteilung in Zeilen sieht der Kunde im Warenkorb.
      // Aktion: nur Anzeige (Inhaber 2026-09-22). Shopify zieht den
      // prozentualen automatischen Rabatt je Einheit ab und rundet ihn auf den
      // Cent ab (Testwarenkorb 06.11.: 14 x 58,90 € -> 14 x 8,83 € = 123,62 €,
      // nicht 15 % der Summe = 123,69 €); hier dieselbe Rechnung fuer die
      // Hauptposition. Zubehoer
      // bleibt aussen vor - ob es in der Aktionskollektion liegt, weiss der
      // Rechner nicht, also verspricht er dafuer nichts.
      var aktionAbzug = 0;
      if (aktionProzent > 0) {
        var aktionEinheiten = target.rest_raum ? restMenge : qty;
        var aktionEinheitCent = Math.round(parseFloat(target.rest_raum ? restRaum.price : target.price));
        aktionAbzug = Math.round(aktionEinheiten * aktionAbzugJe(aktionEinheitCent)) / 100;
      }
      if (aktionZeile) {
        aktionZeile.hidden = !(aktionAbzug > 0);
        if (aktionAbzug > 0) aktionZeile.textContent = 'Aktion −' + aktionProzent + ' %: −' + fmt(aktionAbzug) + ' €';
      }
      // Unter dem Mindestpreis: echte Flaeche und das Wort, der Betrag daneben
      // ist der abgerechnete (nur Anzeige, wie formulaPrice oben).
      var summe = [[(data.produkt_art || 'Teppich') + ' · ' + (restMindest
        ? fmtArea(area) + ' m² · Mindestpreis'
        : fmtArea(billedArea) + ' m² × ' + fmt(rate) + ' €'), total]];
      if (aktionAbzug > 0) summe.push(['Aktion −' + aktionProzent + ' %', -aktionAbzug]);
      zeigeSumme(summe.concat(extras.rows));
      // Ersparnis gegenueber der UVP: nur Meterware, wie die UVP-Zeile im Kopf.
      // Raummass und Restzuschnitt haben keine UVP, dort bleibt die Zeile weg.
      if (uvpErsparnis) {
        var uvpRate = parseFloat(target.uvp_cent) || 0;
        uvpRate = cmExact ? uvpRate : uvpRate / 100;
        var uvpSpar = Math.round((uvpRate - rate) * billedArea * 100) / 100;
        var uvpZeigen = !raum && !target.rest_raum && !target.quote_only && aktionProzent === 0 && uvpRate > rate && uvpSpar > 0;
        uvpErsparnis.hidden = !uvpZeigen;
        if (uvpZeigen) uvpErsparnis.textContent = 'Bei ' + fmt(billedArea) + '\u00a0m² sparen Sie ' + fmt(uvpSpar) + '\u00a0€ gegenüber UVP';
      }
      outTotal.textContent = fmt(total - aktionAbzug + extras.sum) + ' €';
      if (!inFlight) {
        // TP-003: angehakte, aber unvollstaendige Fussleiste haelt den Kauf
        // an - der Button darf dann nicht so aussehen, als waere alles bereit.
        cta.textContent = target.quote_only ? 'Raummaß anfragen' : 'In den Warenkorb';
      }
      updateMeterTipp(raum, w, len, rate);
    } else {
      extras = updateExtras(w, 0, 0);
      updateMeterTipp(false);
      formulaArea.textContent = '– cm × – cm = –';
      formulaPrice.textContent = '–';
      zeigeSumme([]);
      if (uvpErsparnis) uvpErsparnis.hidden = true;
      if (formulaRound) formulaRound.hidden = true;
      outTotal.textContent = '–';
      // Die Beschriftung nennt das naechste fehlende Feld statt pauschal
      // "Laenge eingeben" - im Raummass-Modus fehlt oft zuerst die Breite.
      // Waehrend eines laufenden Warenkorb-Aufrufs bleibt "Wird hinzugefuegt" stehen.
      if (!inFlight) cta.textContent = raumAnfrage && raum ? 'Raummaß anfragen' : 'In den Warenkorb';
    }

    renumberSteps();

    // Der Button bleibt stehen. Bereit oder nicht steckt in aria-disabled (Ausnahme:
    // Hinweisknopf .ist-schritt, siehe unten) und
    // der Klasse - so bleibt er fokussierbar und sein Klick meldet, was fehlt.
    // Waehrend eines laufenden /cart/add.js sperrt der Klick-Handler den Knopf
    // (cta.tpGesperrt, aria-disabled, .is-busy); das darf calculate() nicht
    // ueberschreiben.
    // TP-003: eine angehakte, aber unvollstaendige Fussleiste darf den
    // Hauptkauf nicht kaufbereit erscheinen lassen - sonst faellt das
    // ausdruecklich gewaehlte Zubehoer beim Absenden kommentarlos weg.
    var ctaReady = !!(valid && ok) && !(extras && (extras.leisteInvalid || extras.holzInvalid));
    if (!cta.tpGesperrt) {
      // Der Kunde hat etwas geaendert: Die Meldung "Nicht hinzugefügt" ist erledigt.
      cta.classList.remove('is-error');
      cta.setAttribute('aria-disabled', ctaReady ? 'false' : 'true');
      cta.classList.toggle('is-incomplete', !ctaReady);
      cta.tpUnvollstaendig = !ctaReady;
    }
    // Sobald die Eingabe stimmt, verschwindet die rote Markierung von selbst -
    // der Kunde soll nicht erst erneut klicken muessen, um sie loszuwerden.
    if (ctaReady) { clearInvalid(); cta.removeAttribute('data-geklickt'); }
    // K6: Statuszeile unter dem gedaempften Knopf - was fehlt als Naechstes.
    var schritt = false;
    if (!ctaReady && !inFlight && ctaHint) {
      var fehltJetzt = fehlendesFeld();
      if (extras && extras.leisteInvalid) ctaHint.textContent = extras.leisteInvalidField === 'hoehe' ? 'Bitte eine lieferbare Fußleisten-Höhe wählen' : 'Bitte Fußleisten-Länge angeben';
      else if (extras && extras.holzInvalid) ctaHint.textContent = 'Bitte Länge und Farbe der Sockelleiste angeben';
      // Paket C: Die ausfuehrliche Meldung steht einmal, direkt am Feld
      // (wunschError, errComma, errMin, errMax). Hier nur der Verweis aufs
      // Feld - vorher stand derselbe Satz zweimal untereinander.
      else if (wErr && wErr !== 'leer') ctaHint.textContent = wunschError ? 'Bitte Breite prüfen' : wErr;
      else if (lenFehler === 'ungueltig' || lenFehler === 'negativ') ctaHint.textContent = 'Bitte Länge prüfen';
      else if (errMin.dataset.tpRechner === '1') ctaHint.textContent = 'Bitte Länge prüfen';
      else if (tooLong && errMax) ctaHint.textContent = 'Bitte Länge prüfen';
      else if (blocked) ctaHint.textContent = 'Bitte Länge prüfen';
      else if (fehltJetzt && fehltJetzt.feld === 'breite') ctaHint.textContent = 'Bitte Breite eingeben';
      else if (fehltJetzt) ctaHint.textContent = 'Bitte Länge eingeben';
      else ctaHint.textContent = 'Diese Farbe ist in dieser Breite derzeit nicht lieferbar';
      // Rundgang 2026-12-17 #10: Ein noch leeres Feld ("... eingeben") ist nur
      // ein grauer Hinweis (is-hinweis), bis der Kunde auf den Knopf tippt
      // (data-geklickt am Knopf, CSS). Echte Fehleingaben bleiben rot.
      var nurLeer = !!fehltJetzt && /eingeben$/.test(ctaHint.textContent);
      if (ctaHint.classList) ctaHint.classList.toggle('is-hinweis', nurLeer);
      // Fehlt nur ein Mass, sagt es der Knopf selbst; die Zeile darunter waere doppelt.
      schritt = nurLeer && !cta.tpGesperrt;
      if (schritt) cta.textContent = ctaHint.textContent;
      ctaHint.hidden = schritt;
    }
    cta.classList.toggle('ist-schritt', schritt);
    // Der Hinweisknopf fuehrt zum fehlenden Feld, ist also bedienbar. Kaufen kann er nicht:
    // Der Klick-Handler endet bei fehlendesFeld() vor dem Warenkorb.
    if (schritt) cta.setAttribute('aria-disabled', 'false');

    applyServiceState();
    merkeEingaben();
  }

  // Browser "Zurueck": Laenge, eigene Breite und Leistenmeter tragen
  // autocomplete="off", der Browser stellt sie nicht wieder her - die
  // Rollenbreite dagegen schon. Die Eingaben liegen deshalb am
  // Verlaufseintrag selbst (history.state): Sie kommen nur auf genau dieser
  // Seite zurueck, nie in einem frischen Aufruf.
  var MERK_SCHLUESSEL = 'tpRollware-' + TP_RC_ID;
  function merkeEingaben() {
    try {
      var hoehe = root.querySelector('[data-leiste-hoehe]');
      var stand = {
        art: artMode(),
        rolle: selectedMeterWidth(),
        // Mehrere Bahnen: Ohne die Aufteilung waere die Gesamtlaenge ein
        // einziges Stueck, also ein anderer Auftrag. Dann bleibt sie leer.
        laenge: bahnenAktiv() ? '' : lengthInput.value,
        breite: wunschInput ? wunschInput.value : '',
        hoehe: hoehe ? hoehe.value : ''
      };
      // Nur eigene Eingaben, der Vorschlag (Umfang) rechnet sich neu.
      [['leiste', leisteMeterInput], ['holz', holzMeterInput]].forEach(function (f) {
        if (f[1] && f[1].getAttribute('data-touched')) stand[f[0]] = f[1].value;
      });
      var alt = window.history.state;
      if (alt && JSON.stringify(alt[MERK_SCHLUESSEL]) === JSON.stringify(stand)) return;
      var neu = Object.assign({}, alt);
      neu[MERK_SCHLUESSEL] = stand;
      window.history.replaceState(neu, '');
    } catch (e) { /* Verlauf gesperrt oder zu viele Aufrufe: dann ohne Merken */ }
  }
  function gemerkteEingaben() {
    try { return (window.history.state || {})[MERK_SCHLUESSEL] || null; } catch (e) { return null; }
  }

  // Zuschnitt und Kettelung haengen an der gewaehlten Farbe, nicht am Produkt:
  // dieselbe Qualitaet kann in einer Farbe nur noch ueber den Zweitlieferanten
  // laufen, der keinen Zuschnitt anbietet. Die Werte kommen aus dem
  // Datenblock oben, damit der Farbwechsel ohne Neuladen auskommt.
  function serviceFor(variant) {
    var v = variant || findVariant(selectedWidth());
    return {
      wunschmass: !v || v.wunschmass !== false,
      kettelung: !v || v.kettelung !== false
    };
  }

  function applyServiceState() {
    var svc = serviceFor(target);

    // Ausgeblendet wird ueber eine Klasse am Wurzelelement, nicht ueber
    // hidden an den einzelnen Teilen. Sonst muesste diese Funktion beim
    // Zurueckschalten entscheiden, welches Teil wieder sichtbar werden darf -
    // und wuerde dabei den Button zeigen, bevor eine Laenge eingegeben ist.
    // So bleibt die Sichtbarkeit im Normalfall allein Sache von calculate().
    root.classList.toggle('tp-rwc-no-service', !svc.wunschmass);

    if (!serviceHint) return;
    if (svc.wunschmass) {
      serviceHint.hidden = true;
      return;
    }
    serviceHint.textContent = svc.kettelung
      ? 'Diese Farbe gibt es derzeit nur als ganze Rolle, nicht im Zuschnitt nach Wunschmaß. Rufen Sie uns an – wir prüfen, was für Ihren Raum möglich ist.'
      : 'Diese Farbe gibt es derzeit nur als ganze Rolle. Zuschnitt nach Wunschmaß und Kettelservice sind dafür nicht verfügbar. Rufen Sie uns an – wir prüfen, was für Ihren Raum möglich ist.';
    serviceHint.hidden = false;
  }

  root.addEventListener('change', function (e) {
    var el = e.target;
    if (el.name === 'tp-rwc-width-' + TP_RC_ID) calculate();
    if (el.name === 'tp-rwc-art-' + TP_RC_ID) calculate();
    if (el.hasAttribute && (el.hasAttribute('data-leiste-an') || el.hasAttribute('data-haft-an') || el.hasAttribute('data-leiste-hoehe') || el.hasAttribute('data-holz-an') || el.hasAttribute('data-holz-variante'))) calculate();
  });
  if (wunschInput) wunschInput.addEventListener('input', calculate);
  lengthInput.addEventListener('input', calculate);
  var leisteMeterInput = root.querySelector('[data-leiste-meter]');
  if (leisteMeterInput) {
    leisteMeterInput.addEventListener('input', function () {
      leisteMeterInput.setAttribute('data-touched', '1');
      calculate();
    });
  }
  var holzMeterInput = root.querySelector('[data-holz-meter]');
  if (holzMeterInput) holzMeterInput.addEventListener('input', function () {
    holzMeterInput.setAttribute('data-touched', '1');
    calculate();
  });

  if (drawFigure) drawFigure.addEventListener('toggle', function () {
    var len = getEffectiveLengthCm();
    draw(selectedWidth(), len >= 100 ? len : 0);
  });
  window.addEventListener('resize', function () {
    var w = selectedWidth();
    var len = getEffectiveLengthCm();
    draw(w, len >= 100 ? len : 0);
  });

  var farbTimer;
  document.addEventListener('change', function (e) {
    var form = e.target.closest && e.target.closest('form[action*="/cart/add"]');
    if (form) setTimeout(calculate, 100);

    // Farbwechsel: die Swatch-Auswahl schreibt ihre Variante in die URL, das
    // laeuft ohne Neuladen. Ohne dieses Nachrechnen bliebe der Rechner auf der
    // vorherigen Variante stehen - inklusive deren Preis.
    var swatch = e.target;
    if (swatch && swatch.name && swatch.name.indexOf('color-swatch') === 0) {
      clearTimeout(farbTimer);
      farbTimer = setTimeout(calculate, 120);
    }
  });

  // Rundgang R2 #76: Der Hinweis "Mehr dazu" erscheint bei Zeiger oder Fokus
  // (CSS) und liegt dann ueber Breite, Laenge und Fussleiste. Esc blendet ihn
  // aus (.is-zu), bis der Fokus den Knopf verlaesst oder der Zeiger neu
  // darauf zeigt. Ohne Esc aendert sich nichts.
  var tips = Array.prototype.slice.call(root.querySelectorAll('.tp-rwc-tip'));
  tips.forEach(function (tip) {
    tip.addEventListener('focusout', function (e) {
      if (!(e.relatedTarget instanceof Node && tip.contains(e.relatedTarget))) tip.classList.remove('is-zu');
    });
    tip.addEventListener('mouseenter', function () { tip.classList.remove('is-zu'); });
  });
  if (tips.length) document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    tips.forEach(function (tip) {
      if (tip.matches(':hover, :focus-within')) tip.classList.add('is-zu');
    });
  });

  // #3: Die Verlegeanfrage nimmt die schon eingegebenen Masse mit - die
  // Kontaktseite liest breite und laenge_cm (assets/tp-sample-request.js).
  // Dasselbe fuer den Angebotskasten (ab 25 m2). Gleiche Ausloeser wie
  // assets/tp-produktberatung.js (Farbe), auch "In neuem Tab oeffnen".
  [root.querySelector('[data-rwc-verlegung]'), angebotBox].forEach(function (link) {
    if (link) ['click', 'auxclick', 'contextmenu'].forEach(function (ausloeser) { link.addEventListener(ausloeser, function () {
      var ziel = new URL(link.getAttribute('href'), window.location.origin);
      // Masse eines frueheren Klicks zuerst weg, sonst gingen sie mit einer neuen Farbe mit.
      ziel.searchParams.delete('breite');
      ziel.searchParams.delete('laenge_cm');
      ziel.searchParams.delete('raum');
      // Gemessener Raum aus der Raumhilfe (vom Boden-Finder vorbelegt): der
      // Verleger braucht ihn auch, wenn noch kein Bestellmass uebernommen ist.
      if (link !== angebotBox) {
        var raumSeiten = ['breite', 'laenge'].map(function (seite) {
          var feld = root.querySelector('[data-rm-' + seite + ']');
          var mass = feld && window.TPRaummass ? window.TPRaummass.leseCm(feld.value) : { fehler: true };
          return !mass.fehler && mass.cm > 0 ? mass.cm : 0;
        });
        if (raumSeiten[0] && raumSeiten[1]) ziel.searchParams.set('raum', raumSeiten.join(' × ') + ' cm');
      }
      // Nur gueltige Masse - fehlendesFeld() prueft Breite und Laenge wie der Kaufknopf.
      // Ausnahme: laenger als erlaubt - genau dann zeigt der Angebotskasten sich (B3).
      var fehlt = fehlendesFeld();
      // Eine unlesbar grosse Zahl ("zu_gross") geht nicht mit, sie waere keine echte Laenge.
      // Nur fuer den Angebotskasten und nie bei Sonderposten mit gefuehrtem Bestand -
      // dort waere die Ueberlaenge nicht lieferbar.
      var zuLang = link === angebotBox && !tpRcCfg.bestandGefuehrt
        && !!fehlt && fehlt.feld === 'laenge' && getEffectiveLengthCm() > MAX_LENGTH_CM
        && ART.parseMass(lengthInput.value, einheitAktiv).fehler !== 'zu_gross';
      if (!fehlt || zuLang) {
        ziel.searchParams.set('breite', selectedWidth() + ' cm');
        ziel.searchParams.set('laenge_cm', String(getEffectiveLengthCm()));
      }
      link.href = ziel.pathname + ziel.search;
    }); });
  });

  cta.addEventListener('click', function () {
    // Gesperrt ist der Knopf nur waehrend eines laufenden Warenkorb-Aufrufs
    // und 3 s danach ("... m² hinzugefuegt").
    if (inFlight || cta.tpGesperrt) return;

    // Farbwechsel rechnet erst nach 120 ms nach (oben): Wer vorher tippt, bekaeme die
    // alte Farbe (Issue 3617). Nur bei anderer Variante, calculate() loescht doppeltFreigabe.
    if (findVariant(selectedWidth()) !== target) {
      var artUndBreite = artMode() + selectedWidth();
      calculate();
      // Die neue Farbe gibt es so nicht, der Rechner hat umgestellt: erst zeigen, nicht kaufen.
      if (artMode() + selectedWidth() !== artUndBreite) {
        clearTimeout(farbTimer); // das geplante Nachrechnen leerte den Hinweis sofort wieder
        if (ctaHint) {
          ctaHint.textContent = 'Ihre Angaben haben sich geändert. Bitte prüfen und noch einmal auf „In den Warenkorb“ tippen.';
          ctaHint.hidden = false;
        }
        // Kam der Klick ueber die Kaufleiste, steht der Hinweis sonst ausserhalb des Bildschirms.
        var knopfLage = cta.getBoundingClientRect();
        if (knopfLage.top < 0 || knopfLage.bottom > window.innerHeight) cta.scrollIntoView({ block: 'center' });
        return;
      }
    }

    // Vor der Feldpruefung: bei einer Farbe nur als ganze Rolle sind die
    // Felder ausgeblendet, der Klick kommt dann aus der Kaufleiste.
    if (target && !serviceFor(target).wunschmass) {
      applyServiceState();
      if (serviceHint && serviceHint.scrollIntoView) serviceHint.scrollIntoView({ block: 'center' });
      return;
    }

    // Rundgang R2 #76: Sperre ohne echtes disabled. Ein disabled-Knopf
    // verliert den Tastaturfokus; der Warenkorb-Dialog merkte sich dann
    // <body> als Ruecksprungziel, und nach Esc stand der Fokus am
    // Seitenanfang statt wieder auf "In den Warenkorb". aria-disabled sagt
    // Vorleseprogrammen und der Kaufleiste (assets/sticky-add-to-cart.js)
    // dasselbe wie disabled, .is-busy sieht aus wie :disabled.
    // Freigeben setzt aria-disabled nicht zurueck - das macht calculate().
    function sperren(an) {
      cta.tpGesperrt = an;
      cta.classList.toggle('is-busy', an);
      if (an) cta.setAttribute('aria-disabled', 'true');
      if (an) cta.classList.remove('is-error');
    }

    // Jeder Abbruchgrund bekommt eine sichtbare Antwort. Vorher kehrten alle
    // vier Pruefungen stumm zurueck - ein Klick tat dann schlicht nichts.
    var fehlt = fehlendesFeld();
    if (fehlt) {
      // Nach dem Klick ist der Hinweis auf das leere Feld rot (CSS, Rundgang 2026-12-17 #10).
      cta.setAttribute('data-geklickt', '');
      clearInvalid();
      markInvalid(fehlt.el, true);
      if (errLeer) errLeer.hidden = !(fehlt.el === lengthInput && !lengthInput.value.trim());
      if (ctaHint) {
        var lenRaw = lengthInput.value.trim();
        var breiteFehlt = fehlt.feld === 'breite';
        // Sind beide Felder leer, nennt die Meldung auch beide - sonst tippt
        // der Kunde die Breite ein und stoesst sofort auf die naechste Huerde.
        // Paket C: steht die Meldung schon am Feld, hier nur der Verweis.
        var fehlerText = breiteFehlt ? (wunschError && !wunschError.hidden ? 'Bitte Breite prüfen.' : '')
          : (!errMin.hidden || (errMax && !errMax.hidden) ? 'Bitte Länge prüfen.' : '');
        ctaHint.textContent = fehlerText || ((breiteFehlt && !lenRaw)
          ? 'Bitte Breite und Länge eingeben.'
          : (breiteFehlt ? 'Bitte Breite eingeben.' : 'Bitte Länge eingeben.'));
        // Nennt der Knopf den Schritt schon selbst, stuende derselbe Satz zweimal da.
        ctaHint.hidden = !fehlerText && cta.classList.contains('ist-schritt');
      }
      zeigeFehlerfeld(fehlt.el);
      return;
    }

    var w = selectedWidth();
    var len = getEffectiveLengthCm();
    var raumOrder = artMode() === 'raum';

    // Letzte Sperre vor dem Warenkorb: Verfuegbarkeit haengt an der Variante,
    // nicht an der Eingabe, und fehlendesFeld() prueft sie deshalb nicht mit.
    if (!target || !target.available) {
      if (ctaHint) {
        ctaHint.textContent = target
          ? 'Diese Breite ist derzeit nicht lieferbar. Bitte eine andere Breite wählen.'
          : 'Diese Kombination ist nicht verfügbar. Bitte Farbe oder Breite ändern.';
        ctaHint.hidden = false;
      }
      markInvalid(raumOrder ? wunschInput : widthSeg, true);
      return;
    }
    if (raumOrder && !raumMoeglich(target)) {
      if (ctaHint) {
        ctaHint.textContent = 'Für diese Breite ist kein Zuschnitt nach Raummaß möglich. Bitte rufen Sie uns kurz an.';
        ctaHint.hidden = false;
      }
      markInvalid(wunschInput, true);
      return;
    }
    clearInvalid();

    // Kein verkaufbarer Ersatzartikel und keine zweite Bestandquelle.
    // Vorhandene Kontaktvorbelegung uebernimmt Produkt und beide Masse.
    if (target.quote_only) {
      var anfrage = new URL('/pages/kontakt', window.location.origin);
      anfrage.searchParams.set('thema', 'angebot');
      anfrage.searchParams.set('produkt', data.product_title);
      anfrage.searchParams.set('handle', data.product_handle);
      anfrage.searchParams.set('variante', 'Raummaß · ' + fmt(rateOf(target)) + ' €/m²');
      anfrage.searchParams.set('breite', w + ' cm');
      anfrage.searchParams.set('laenge_cm', String(len));
      window.location.assign(anfrage.toString());
      return;
    }

    var area = (w * len) / 10000;
    // TP-004: siehe roundedHundredthsQty()-Kommentar weiter oben - derselbe
    // Wert wie in calculate(), damit Anzeige und tatsaechlicher Request nie
    // auseinanderlaufen.
    var qty = cmExact ? roundedHundredthsQty(w, len) : Math.ceil(area);
    var billedArea = cmExact ? qty / 100 : qty;

    // Im cm-genauen Modus steht im Shopify-Admin eine ungewohnt hohe Menge
    // (z.B. 666 statt 6,66 m²) mit sehr kleinem Stueckpreis. Die Flaeche
    // gehoert deshalb lesbar in die Zeileneigenschaften.
    // "Art" zuerst, damit Admin und Kunde sofort sehen, ob aus der vollen
    // Rolle oder zentimetergenau geschnitten wird - und aus welcher Rolle.
    var properties = raumOrder
      ? { 'Art': 'Raummaß', 'Ihre Breite': w + ' cm', 'Aus Rolle': ART.rolleFuer(w, farbBreiten) + ' cm', 'Gewünschte Länge': len + ' cm' }
      : { 'Art': 'Meterware', 'Rollenbreite': w + ' cm', 'Gewünschte Länge': len + ' cm' };
    properties[cmExact ? 'Fläche' : 'Fläche (aufgerundet)'] = fmt(billedArea) + ' m²';
    var angehobenVon = laengeAngehoben();
    if (angehobenVon) properties['Mindestbestellmenge'] = fmtMeter(MIN_BESTELL_CM) + ' (eingegeben ' + fmtMeter(angehobenVon) + ')';
    var bahnen = bahnenAktiv();
    if (bahnen) properties['Zuschnitt'] = bahnen.text || (bahnen.n + ' Bahnen à ' + bahnen.laenge + ' cm, einzeln gerollt');
    // Farbnummer (intern) mitgeben - siehe domains/shopify/farbverwaltung.md.
    // Unterstrich-Property sieht nur der Admin, "Farbnummer" auch der Kunde im Warenkorb.
    // Restrolle: dieselben Zeilen wie im Einfass-Konfigurator, damit Warenkorb-
    // sperre, Bestellmail und Control Center den Zuschnitt erkennen. Die
    // Hauptzeile hat eine Einheit weniger, die traegt die Zuschnittzeile.
    var restZeile = null;
    if (target.rest_raum) {
      var restStueck = restRaumMenge(w, len);
      var restZs = restZuschnittFuer(len);
      if (!restZs || restStueck <= 1) {
        if (ctaHint) {
          ctaHint.textContent = 'Für diese Länge reicht die Rolle als Raummaß nicht. Bitte kürzer wählen oder als Meterware bestellen.';
          ctaHint.hidden = false;
        }
        return;
      }
      var restMass = w + ' × ' + len + ' cm';
      var restMitMindest = restStueck > Math.round((w * len) / 100);
      billedArea = restStueck / 100;
      qty = restStueck - 1;
      properties = {
        'Art': 'Raummaß',
        'Einfassung': 'ohne Einfassung',
        'Form': 'Rechteck',
        'Maße': restMass,
        'Fläche (abgerechnet)': restMitMindest
          ? fmt(billedArea) + ' m² (Mindestpreis, gewünscht ' + fmt(area) + ' m²)'
          : fmt(area) + ' m²',
        '_Einheit im Zuschnitt': '1',
        '_Rollenzuschnitt': String(restZs.cm)
      };
      if (restMitMindest) properties['Mindestpreis'] = 'angewendet';
      if (angehobenVon) properties['Mindestbestellmenge'] = fmtMeter(MIN_BESTELL_CM) + ' (eingegeben ' + fmtMeter(angehobenVon) + ')';
      properties['_Zuschnitt'] = [restRaum.produkt, restMass, 'ohne Einfassung', properties['Fläche (abgerechnet)']].join(' · ');
      restZeile = { id: restZs.id, quantity: 1, properties: { 'Zu Teppich': restRaum.produkt, 'Rollenzuschnitt': restZs.cm + ' cm' } };
    }
    if (target.farbnummer) properties['Farbnummer'] = target.farbnummer;
    if (target.farbe_intern) properties['_Farbe intern'] = target.farbe_intern;

    // Zusaetze gehen im selben Aufruf mit und tragen dieselbe _Gruppe wie der
    // Teppichboden. Ohne Zusaetze bleibt der Aufruf exakt wie bisher.
    var extras = updateExtras(w, len, billedArea);

    // TP-003: letzte Sperre direkt vor dem Request. Eine angehakte, aber
    // unvollstaendige Fussleiste darf nie kommentarlos entfallen - lHint
    // traegt bereits den passenden Hinweistext aus updateExtras().
    if (extras.leisteInvalid) {
      var leisteFeld = leisteBox.querySelector(extras.leisteInvalidField === 'hoehe' ? '[data-leiste-hoehe]' : '[data-leiste-meter]');
      zeigeFehlerfeld(leisteFeld);
      return;
    }
    if (extras.holzInvalid) {
      var holzFeld = holzBox.querySelector('[data-holz-meter]');
      var holzFarbe = holzBox.querySelector('[data-holz-variante]');
      var holzFehlerFeld = extras.holzInvalidField === 'meter' ? holzFeld : holzFarbe;
      markInvalid(holzFehlerFeld, true);
      zeigeFehlerfeld(holzFehlerFeld);
      return;
    }

    var payload = { id: target.id, quantity: qty, properties: properties };
    var zusatzZeilen = restZeile ? extras.items.concat([restZeile]) : extras.items;
    if (zusatzZeilen.length) {
      var gruppe = (restZeile ? 'K' + Math.random().toString(36).slice(2, 5) : 'T') + Date.now().toString(36);
      properties['_Gruppe'] = gruppe;
      zusatzZeilen.forEach(function (it) { it.properties['_Gruppe'] = gruppe; });
      // Shopify stellt neue Zeilen im Warenkorb in umgekehrter Request-Reihenfolge
      // dar. Hauptprodukt zuletzt senden, damit es im Dialog vor Zubehoer steht.
      payload = { items: zusatzZeilen.concat([{ id: target.id, quantity: qty, properties: properties }]) };
    }
    var addedCount = qty + zusatzZeilen.reduce(function (sum, it) { return sum + it.quantity; }, 0);

    // Erster Klick auf ein Mass, das schon im Warenkorb liegt: nicht
    // hinzufuegen, sondern fragen. Erst der zweite Klick bestellt ein
    // weiteres Stueck (doppeltFreigabe, zurueckgesetzt in calculate).
    // Ist ein Versuch noch ungeklaert, sieht senden() selbst nach (assets/tp-einlegen.js).
    var massSig = massSignatur(target.id, properties);
    if (doppeltFreigabe !== massSig && !(typeof TPEinlegen === 'function' && TPEinlegen.ungeklaert(payload))) {
      inFlight = true;
      sperren(true);
      cta.textContent = 'Wird hinzugefügt …';
      // Aendert der Kunde waehrend der Pruefung etwas, ist das Paket veraltet:
      // dann nichts senden, der Knopf steht mit dem neuen Mass wieder bereit.
      var standVorher = eingabeStand();
      liegtSchonImKorb(massSig).then(function (schon) {
        inFlight = false;
        sperren(false);
        if (eingabeStand() !== standVorher) {
          calculate();
          if (ctaHint) {
            ctaHint.textContent = 'Ihre Angaben haben sich geändert. Bitte prüfen und noch einmal auf „In den Warenkorb“ tippen.';
            ctaHint.hidden = false;
          }
          return;
        }
        if (!schon) { senden(schon === false ? 0 : undefined); return; }
        calculate();
        doppeltFreigabe = massSig;
        if (ctaHint) {
          ctaHint.textContent = 'Dieses Maß (' + w + ' × ' + len + ' cm) liegt schon im Warenkorb. Brauchen Sie ein zweites Stück, tippen Sie noch einmal auf „In den Warenkorb“.';
          ctaHint.hidden = false;
        }
        cartLink.hidden = false;
        // Kam der Klick ueber die Kaufleiste unten, steht der Hinweis sonst
        // ausserhalb des Bildschirms.
        var lage = cta.getBoundingClientRect();
        if (lage.top < 0 || lage.bottom > window.innerHeight) cta.scrollIntoView({ block: 'center' });
        // Rundgang R2 #76: Der Knopf der Kaufleiste ist waehrend der Pruefung
        // disabled und verliert dabei den Fokus (er stand danach auf <body>).
        // Dann zurueck auf den Kaufknopf hier - der naechste Druck auf Enter
        // bestellt das zweite Stueck. Steht der Fokus woanders, bleibt er dort.
        var aktiv = document.activeElement;
        if (!aktiv || aktiv === document.body) cta.focus({ preventScroll: true });
      });
      return;
    }
    doppeltFreigabe = '';
    senden();

    // Alles, was in die Warenkorbzeilen eingeht: Farbe, Mass, Zubehoer.
    function eingabeStand() {
      var felder = Array.prototype.map.call(root.querySelectorAll('input, select'), function (f) {
        return (f.type === 'checkbox' || f.type === 'radio') ? (f.checked ? '1' : '0') : f.value;
      });
      var aktuell = findVariant(selectedWidth());
      return [artMode(), selectedWidth(), getEffectiveLengthCm(), aktuell && aktuell.id].concat(felder).join('|');
    }

    // vorher: Menge dieses Masses im Warenkorb, falls bekannt
    function senden(vorher) {
    inFlight = true;
    sperren(true);
    cta.textContent = 'Wird hinzugefügt …';
    cartLink.hidden = true;

    var legen = function (signal) {
      return fetch('/cart/add.js', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: signal
      });
    };
    // Ungewisse Antwort: erst im Warenkorb nachsehen (assets/tp-einlegen.js).
    (typeof TPEinlegen === 'function' ? TPEinlegen(payload, legen, vorher) : legen())
      .then(function (r) {
        // Shopify nennt bei 422 den Grund (z. B. Mengengrenze je Bestellung);
        // ohne ihn sah der Kunde nur "erneut versuchen" und kam nie weiter.
        if (!r.ok) {
          return r.json().catch(function () { return {}; }).then(function (d) {
            var err = new Error('add failed');
            // Nur 422 ist eine echte Ablehnung (Menge, Bestand); 429/5xx bleiben "erneut versuchen".
            err.grund = r.status === 422 && d && typeof d.description === 'string' ? d.description : '';
            throw err;
          });
        }
        return r.json();
      })
      .then(function (addedItem) {
        // Messung (snippets/tp-funnel-events.liquid): nur dieser Zugang, egal wie spaet.
        document.dispatchEvent(new CustomEvent('tp:rechner-warenkorb', { detail: { rechner: 'rollware' } }));
        // Restrolle: Zuschnitt-Attribut vor dem Oeffnen abgleichen. Scheitert es,
        // sperrt der Warenkorb den Checkout und bietet den Abgleich selbst an.
        if (!restZeile || !window.TPZuschnitt) return addedItem;
        return window.TPZuschnitt.abgleichen().then(function () { return addedItem; }, function () { return addedItem; });
      })
      .then(function (addedItem) {
        // Fenster erst mit fertigem Inhalt oeffnen, sonst steht dort kurz "leer".
        return (window.TPWarenkorbAbschnitte ? window.TPWarenkorbAbschnitte() : Promise.resolve(null)).then(function (sections) {
          return { addedItem: addedItem, sections: sections };
        });
      })
      .then(function (erg) {
        var addedItem = erg.addedItem;
        inFlight = false;
        // billedArea statt qty: im cm-genauen Modus ist qty die Menge in
        // 0,01-m2-Einheiten und wuerde "666 m2" statt "6,66 m2" melden.
        cta.textContent = fmtArea(billedArea) + ' m² hinzugefügt';
        cta.classList.add('is-done');
        cartLink.hidden = false;

        // Der native Cart-Update-Event fehlt bei diesem eigenen fetch-Aufruf
        // (kein product-form-component) - ohne ihn bleibt die Warenkorb-Bubble
        // im Header bis zum naechsten Seitenwechsel auf dem alten Stand.
        //
        // itemCount muss die tatsaechlich hinzugefuegte Menge sein: cart-icon.js
        // rechnet bei source 'product-form-component' currentCartCount + itemCount
        // und legt das Ergebnis in sessionStorage ab. Mit der frueher fest
        // verdrahteten 1 zaehlte der Header pro Kauf nur um eins hoch, waehrend
        // der Warenkorb um qty Quadratmeter wuchs - nach 8 m² stand dort 9 statt
        // 8, und der Wert driftete mit jedem weiteren Kauf weiter auseinander.
        // Die Theme-eigene product-form.js uebergibt hier ebenfalls die Menge.
        document.dispatchEvent(new CustomEvent('cart:update', {
          bubbles: true,
          detail: {
            resource: addedItem,
            sourceId: 'tp-rwc-' + TP_RC_ID,
            data: { itemCount: addedCount, source: 'product-form-component', sections: erg.sections || undefined }
          }
        }));

        var tpRwcDrawer = document.querySelector('cart-drawer-component');
        if (tpRwcDrawer && typeof tpRwcDrawer.open === 'function') {
          // Rundgang R2 #76: Kam der Kauf ueber die klebende Kaufleiste, ist
          // deren Knopf waehrend der Sperre disabled. Der Dialog kennt dann
          // kein Ruecksprungziel, und der Fokus fiele beim Schliessen auf
          // <body> (direkt nach dem Schliessen steht er noch im geschlossenen
          // Dialog). Dann zurueck auf den Kaufknopf im Rechner. Gerollt wird
          // nur bei Tastaturbedienung (:focus-visible) - mit der Maus aendert
          // sich nichts.
          tpRwcDrawer.addEventListener('dialog:close', function () {
            var aktiv = document.activeElement;
            if (aktiv && aktiv !== document.body && !tpRwcDrawer.contains(aktiv)) return;
            cta.focus({ preventScroll: true });
            try {
              if (cta.matches(':focus-visible')) cta.scrollIntoView({ block: 'center' });
            } catch (e) { /* Browser ohne :focus-visible: Fokus steht trotzdem */ }
          }, { once: true });
          tpRwcDrawer.open();
        }

        // Neu rechnen statt alten Text zuruecksetzen: hat der Kunde inzwischen
        // die Laenge geaendert, stuende sonst 3 s lang die alte Flaeche im Button.
        setTimeout(function () {
          cta.classList.remove('is-done');
          sperren(false);
          // Nach der Sperre den Zustand neu bestimmen, sonst bliebe
          // aria-disabled auf dem Stand von vor dem Warenkorb-Aufruf stehen.
          calculate();
        }, 3000);
      })
      .catch(function (err) {
        inFlight = false;
        var grund = err && err.grund;
        var tel = ctaHint ? ctaHint.getAttribute('data-tel') : '';
        // Knopf sofort wieder frei. Die Meldung bleibt, bis der Kunde etwas aendert oder
        // erneut tippt (calculate, #3692) - vorher war sie nach 3 s weg.
        sperren(false);
        calculate();
        if (err && err.knopf) cartLink.hidden = false;
        // Waehrend des Sendens geleert oder ungueltig geworden: Der naechste Schritt geht vor.
        if (cta.tpUnvollstaendig) return;
        cta.textContent = grund ? err.knopf || 'Nicht hinzugefügt' : 'Nicht hinzugefügt – erneut versuchen';
        cta.classList.add('is-error');
        if (grund && ctaHint) {
          ctaHint.textContent = grund + (tel ? ' Wir helfen gern telefonisch: ' + tel + '.' : ' Schreiben Sie uns gern über das Kontaktformular.');
          ctaHint.hidden = false;
        }
      });
    }
  });

  // Eine direkt geoeffnete Varianten-URL ist eine ausdrueckliche Auswahl:
  // Wunschmaß startet im Raummaß, eine Rollenvariante mit ihrer Rollenbreite.
  // Sonst fiel der Rechner stets auf Meterware/erste Breite zurueck, waehrend
  // der serverseitige Kopfpreis bereits die URL-Variante zeigte.
  if (wIdx !== -1) {
    var initialOptions = baseOptions();
    if (ART.isWunsch(initialOptions[wIdx])) {
      setArt('raum');
    } else {
      var initialWidth = ART.toCm(initialOptions[wIdx]);
      if (chipByWidth[initialWidth]) chipByWidth[initialWidth].input.checked = true;
    }
  }
  var gemerkt = gemerkteEingaben();
  if (gemerkt) {
    setArt(gemerkt.art === 'raum' ? 'raum' : 'meter');
    if (chipByWidth[gemerkt.rolle]) chipByWidth[gemerkt.rolle].input.checked = true;
    if (!lengthInput.value) lengthInput.value = gemerkt.laenge || '';
    if (wunschInput && !wunschInput.value) wunschInput.value = gemerkt.breite || '';
    [['leiste', leisteMeterInput], ['holz', holzMeterInput]].forEach(function (f) {
      if (!f[1] || typeof gemerkt[f[0]] !== 'string') return;
      f[1].value = gemerkt[f[0]];
      f[1].setAttribute('data-touched', '1');
    });
  }
  calculate();
  // Die Hoehen der Fussleiste legt erst calculate() an.
  var hoeheFeld = gemerkt && gemerkt.hoehe ? root.querySelector('[data-leiste-hoehe]') : null;
  if (hoeheFeld && hoeheFeld.value !== gemerkt.hoehe &&
    Array.prototype.some.call(hoeheFeld.options, function (o) { return o.value === gemerkt.hoehe; })) {
    hoeheFeld.value = gemerkt.hoehe;
    calculate();
  }

  // Der Browser stellt Formularfelder nach dem ersten Rechnen wieder her, ohne
  // dass der Rechner davon erfaehrt: 500 cm war gewaehlt, die Laengen-Knoepfe
  // zeigten noch die Preise der 400er-Rolle. Das kann auch erst nach pageshow
  // geschehen, deshalb rechnet erst der naechste Takt (setTimeout 0) neu.
  // pageshow kommt auch aus dem Zurueck-Speicher (bfcache). Laeuft dann gerade
  // ein Warenkorb-Aufruf oder dessen Rueckmeldung, rechnet dieser am Ende
  // selbst neu.
  window.addEventListener('pageshow', function () {
    setTimeout(function () {
      if (!inFlight && !cta.tpGesperrt) calculate();
    }, 0);
  });
  // Zurueck/Vor innerhalb der Seite: Der erreichte Eintrag kann aeltere Eingaben tragen
  // (Kopie des Warenkorb-Fensters, assets/cart-drawer.js). Es gilt, was sichtbar ist.
  window.addEventListener('popstate', merkeEingaben);
};
