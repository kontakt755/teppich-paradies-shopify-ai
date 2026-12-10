/**
 * Unterkategorien-Auswahl (snippets/tp-unterkategorien-leiste.liquid).
 *
 * Die Auswahl ist ein <details>-Element und klappt ohne JavaScript auf und zu.
 * Dieses Skript ergaenzt nur, was ein Dropdown sonst erwarten laesst:
 * Klick daneben und Escape schliessen es; Escape gibt den Fokus an den Knopf
 * zurueck. Seit 2026-12-10 ersetzt die Auswahl die seitlich wischbare Leiste,
 * die sich am PC mit der Maus nicht bewegen liess.
 */
(function () {
  'use strict';

  if (window.tpUkDropdown) return;
  window.tpUkDropdown = true;

  function offene() {
    return document.querySelectorAll('[data-tp-uk-dd][open]');
  }

  document.addEventListener('click', function (e) {
    offene().forEach(function (dd) {
      if (!dd.contains(e.target)) dd.removeAttribute('open');
    });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    offene().forEach(function (dd) {
      dd.removeAttribute('open');
      var knopf = dd.querySelector('summary');
      if (knopf && dd.contains(document.activeElement)) knopf.focus();
    });
  });
})();
