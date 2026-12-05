/*
  Laeufer nach Mass (blocks/tp-laengen-zuschnitt.liquid, modus = laeufer):
  Einfassung und Bandfarbe als Auswahlkacheln statt als Auswahlliste - dieselbe
  Bediensprache wie Form und Kante beim Teppich nach Mass.

  Nur Anzeige. Die Auswahllisten ([data-einfassung], [data-bandfarbe]) bleiben
  im Dokument und sind weiter die einzige Quelle fuer assets/tp-laengen-zuschnitt.js
  (Preis, Sperre, Warenkorbzeilen). Dieses Skript spiegelt ihre Eintraege als
  Kacheln und traegt einen Klick als Wert samt change-Ereignis in die Liste
  zurueck. Faellt es aus, bleiben die Auswahllisten sichtbar und bedienbar.
*/
(function () {
  'use strict';

  var zaehler = 0;

  // "Baumwollband (+ 10,53 €)" -> Name und Zusatz; "ohne Einfassung – Schnittkanten offen" ebenso.
  function teile(text) {
    var t = String(text || '').trim();
    var klammer = t.match(/^(.*?)\s*\((.+)\)$/);
    if (klammer) return { name: klammer[1], zusatz: klammer[2] };
    var strich = t.split(' – ');
    if (strich.length === 2) return { name: strich[0], zusatz: strich[1] };
    return { name: t, zusatz: '' };
  }

  function gross(text) {
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  }

  function bauen(paar) {
    var select = paar.select;
    var box = paar.box;
    // Eine Kachel mit Fokus behaelt ihn ueber den Neuaufbau.
    var fokus = box.contains(document.activeElement) ? document.activeElement.value : null;
    box.textContent = '';
    var anzahl = 0;
    Array.prototype.forEach.call(select.options, function (option) {
      // "Bitte waehlen" ist keine Kachel: ohne Wahl ist keine Kachel markiert.
      if (!option.value) return;
      anzahl += 1;
      var label = document.createElement('label');
      label.className = 'tp-ek__form';
      var input = document.createElement('input');
      input.type = 'radio';
      input.name = paar.name;
      input.value = option.value;
      input.checked = select.value === option.value;
      var karte = document.createElement('span');
      karte.className = 'tp-ek__form-karte';
      var t = teile(option.textContent);
      var name = document.createElement('span');
      name.textContent = gross(t.name);
      karte.appendChild(name);
      if (t.zusatz) {
        var zusatz = document.createElement('span');
        zusatz.className = 'tp-lz__art-zusatz';
        // Der Aufpreis gilt je Laeufer (eine Einheit der Einfassung je Stueck).
        zusatz.textContent = /^\+/.test(t.zusatz) ? t.zusatz + ' je Läufer' : gross(t.zusatz);
        karte.appendChild(zusatz);
      }
      label.appendChild(input);
      label.appendChild(karte);
      box.appendChild(label);
      input.addEventListener('change', function () {
        if (!input.checked || select.value === option.value) return;
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      if (fokus !== null && fokus === option.value) input.focus();
    });
    box.hidden = anzahl === 0;
  }

  function einrichten(el) {
    if (el.getAttribute('data-tp-lz-kacheln')) return;
    var paare = [];
    Array.prototype.forEach.call(el.querySelectorAll('[data-kacheln]'), function (box) {
      var select = el.querySelector('select[data-' + box.getAttribute('data-kacheln') + ']');
      if (select) paare.push({ select: select, box: box, name: 'tp-lz-kachel-' + (++zaehler) });
    });
    if (!paare.length || typeof MutationObserver !== 'function') return;
    el.setAttribute('data-tp-lz-kacheln', '1');
    paare.forEach(function (paar) {
      bauen(paar);
      // Das Hauptskript baut die Listen neu auf (andere Breite, andere Einfassung).
      new MutationObserver(function () { bauen(paar); }).observe(paar.select, { childList: true });
      // Wert ohne Neuaufbau geaendert (z. B. durch die Liste selbst): Markierung nachziehen.
      paar.select.addEventListener('change', function () {
        Array.prototype.forEach.call(paar.box.querySelectorAll('input'), function (input) {
          input.checked = input.value === paar.select.value;
        });
      });
    });
    // Erst jetzt weichen die Auswahllisten den Kacheln (assets/tp-einfass-konfigurator.css
    // kennt die Klasse nicht; die Regel steht im Stylesheet des Blocks).
    el.classList.add('tp-lz--kacheln');
  }

  function alle() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-tp-lz]'), einrichten);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', alle);
  else alle();
  document.addEventListener('shopify:block:select', alle);
  document.addEventListener('shopify:section:load', alle);
})();
