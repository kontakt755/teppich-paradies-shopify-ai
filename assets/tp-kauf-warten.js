/*
 * Kaufklick, waehrend eine andere Variante laedt - fuer die Kaufwege mit eigenem
 * /cart/add.js (Laengenzuschnitt, Konfigurator, Pakete). Den normalen Kaufknopf
 * regelt assets/product-form.js nach denselben Regeln.
 *
 * Bis 24.12.2026 sendeten diese Rechner im Ladefenster die vorige Variante, z. B.
 * den Laeufer 90 cm statt 120 cm oder die Teppichfliese in der falschen Farbe.
 * Jetzt wird der Klick gemerkt und nach dem Laden genau einmal ausgefuehrt. Er
 * verfaellt, wenn der Kunde umwaehlt oder noch ein Mass aendert, beim Verlassen der
 * Seite und nach 20 Sekunden.
 *
 * Aufruf als letzte Pruefung vor dem Senden:
 *   if (window.TPKaufWarten && window.TPKaufWarten.merken(produktId, {
 *     knopf,          Kaufknopf des Rechners
 *     rechnen(),      neu rechnen und anzeigen
 *     preis(),        angezeigter Gesamtpreis
 *     kaufen(),       derselbe Kauf wie beim Klick
 *     gescheitert()   Fehlertext zeigen; zurueckgeben, wenn er noch angesagt werden soll
 *   })) return;
 */
(function (global) {
  'use strict';
  if (global.TPKaufWarten) return;

  // Kostet die geladene Variante anders als beim Klick angezeigt: true = trotzdem
  // kaufen (Warenkorb und Kasse zeigen den Preis), false = Kunde klickt noch einmal.
  var BEI_ANDEREM_PREIS_KAUFEN = true;
  var HOECHSTENS_MS = 20000;
  var WARTET = 'Wird hinzugefügt …';

  /** Je Produkt: { laedt, keine, neuLaden, timer, wunsch } */
  var staende = {};
  function stand(produktId) {
    var id = String(produktId || '');
    return (staende[id] = staende[id] || {});
  }

  var ansage = document.createElement('div');
  ansage.className = 'visually-hidden';
  ansage.setAttribute('role', 'status');
  document.body.appendChild(ansage);

  // Die Rechner beschriften ihren Knopf bei jeder Eingabe neu. Solange gewartet
  // wird, bleibt der Wartetext stehen; gemerkt wird, was danach dort stehen soll.
  function warteText(schrift) {
    var vorher = schrift.textContent;
    schrift.textContent = WARTET;
    var beobachter = new MutationObserver(function () {
      if (schrift.textContent === WARTET) return;
      vorher = schrift.textContent;
      schrift.textContent = WARTET;
    });
    beobachter.observe(schrift, { childList: true, characterData: true, subtree: true });
    return function () {
      beobachter.disconnect();
      if (schrift.textContent === WARTET) schrift.textContent = vorher;
    };
  }

  function verwerfen(z) {
    var w = z.wunsch;
    if (!w) return;
    z.wunsch = null;
    clearTimeout(w.timer);
    w.zurueck.forEach(function (f) { f(); });
    w.o.knopf.removeAttribute('aria-busy');
    ansage.textContent = '';
  }

  function gescheitert(z) {
    var o = z.wunsch.o;
    verwerfen(z);
    ansage.textContent = o.gescheitert() || '';
  }

  function fertig(z) {
    z.laedt = false;
    z.neuLaden = null;
    var w = z.wunsch;
    if (!w) return;
    // Uhrzeit statt nur Timer: der steht, solange das Handy schlaeft.
    if (z.keine || Date.now() > w.bis) return gescheitert(z);
    w.o.rechnen();
    var anders = w.o.preis() !== w.preis;
    verwerfen(z);
    if (anders && !BEI_ANDEREM_PREIS_KAUFEN) return;
    w.o.kaufen();
  }

  function merken(produktId, o) {
    var z = stand(produktId);
    if (!z.laedt) {
      // Die Kombination gibt es nicht: der Rechner haelt noch die vorige Variante.
      if (z.keine) ansage.textContent = o.gescheitert() || '';
      return !!z.keine;
    }
    if (z.wunsch) return true;

    var w = { o: o, preis: o.preis(), bis: Date.now() + HOECHSTENS_MS };
    w.timer = setTimeout(function () { gescheitert(z); }, HOECHSTENS_MS);
    o.knopf.classList.remove('is-error');
    w.zurueck = [warteText(o.knopf)];
    // Die klebende Leiste spiegelt die Rechner in .tp-kaufweg selbst, den Paketrechner nicht.
    var leiste = o.knopf.closest('.tp-paket-auswahl') && document.querySelector(
      'sticky-add-to-cart[data-product-id="' + produktId + '"] [ref="addToCartButton"] .add-to-cart-text__content > span:first-child');
    if (leiste) w.zurueck.push(warteText(leiste));
    o.knopf.setAttribute('aria-busy', 'true');
    ansage.textContent = WARTET;
    z.wunsch = w;

    // Laden gescheitert oder haengend: neu versuchen (assets/variant-picker.js).
    var neuLaden = z.neuLaden;
    z.neuLaden = null;
    if (neuLaden) neuLaden();
    return true;
  }

  document.addEventListener('variant:selected', function (e) {
    var waehler = e.target;
    // Karten in Empfehlungen melden ihr variant:update nicht nach aussen.
    if (!waehler || !waehler.dataset || !waehler.dataset.productId || waehler.closest('product-card, quick-add-dialog')) return;
    var z = stand(waehler.dataset.productId);
    clearTimeout(z.timer);
    verwerfen(z); // ein gemerkter Klick galt der vorigen Auswahl
    z.laedt = true;
    z.keine = false;
    z.neuLaden = null;
  });

  document.addEventListener('variant:update', function (e) {
    var detail = e.detail || {};
    var z = stand(detail.data && detail.data.productId);
    if (!z.laedt) return;
    z.keine = !(detail.resource && detail.resource.id);
    clearTimeout(z.timer);
    // Danach haben auch die Rechner die neue Variante uebernommen.
    z.timer = setTimeout(function () { fertig(z); }, 0);
  });

  document.addEventListener('tp:variante-ladefehler', function (e) {
    var z = stand(e.detail.productId);
    if (!z.laedt) return;
    z.neuLaden = e.detail.neuLaden;
    if (z.wunsch && !e.detail.haengt) gescheitert(z);
  });

  // Der Kunde aendert nach dem Klick noch etwas (Regel in assets/variant-picker.js).
  document.addEventListener('tp:kauf-eingabe', function (e) {
    var bereich = e.target.closest('.shopify-section, dialog, product-card');
    Object.keys(staende).forEach(function (id) {
      var w = staende[id].wunsch;
      if (w && w.o.knopf.closest('.shopify-section, dialog, product-card') === bereich) verwerfen(staende[id]);
    });
  });

  // Aus dem Zurueck-Speicher heraus darf kein alter Klick mehr kaufen.
  global.addEventListener('pagehide', function () {
    Object.keys(staende).forEach(function (id) { verwerfen(staende[id]); });
  });

  global.TPKaufWarten = { merken: merken };
})(window);
