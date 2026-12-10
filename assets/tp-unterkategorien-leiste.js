/**
 * Aufklappbare Auswahlen (Benutzer 2026-12-10: nichts darf nur per Wischen
 * gehen, Seiten kurz und uebersichtlich halten).
 *
 * 1. [data-tp-uk-dd] - <details>-Auswahl auf allen Breiten (Unterkategorien,
 *    Kategorien im Kopf). Klappt ohne JavaScript; hier nur: Klick daneben und
 *    Escape schliessen, Escape gibt den Fokus an den Knopf zurueck.
 * 2. [data-tp-mdd] - Handy-Dropdown (Preisklassen, Filter "Unsere Arbeit"):
 *    am Handy zugeklappt hinter einem Knopf, am PC offen (CSS in
 *    assets/tp-dropdown.css). Ohne JavaScript bleibt die Liste offen.
 *    Der Knopf zeigt die aktuelle Wahl (aria-current / aria-pressed).
 */
(function () {
  'use strict';

  if (window.tpUkDropdown) return;
  window.tpUkDropdown = true;

  function name(el) {
    var n = el.querySelector('[data-tp-mdd-name]');
    if (n) return n.textContent.trim();
    for (var i = 0; i < el.childNodes.length; i++) {
      var k = el.childNodes[i];
      if (k.nodeType === 3 && k.nodeValue.trim()) return k.nodeValue.trim();
    }
    // Kachel ohne eigenen Text (Preisklassen): erstes Kind ist der Name.
    return el.firstElementChild ? el.firstElementChild.textContent.trim() : el.textContent.trim();
  }

  function wertSetzen(mdd) {
    var feld = mdd.querySelector('[data-tp-mdd-wert]');
    if (!feld) return;
    var aktiv = mdd.querySelector('.tp-mdd__inhalt [aria-current="true"], .tp-mdd__inhalt [aria-current="page"], .tp-mdd__inhalt [aria-pressed="true"]');
    feld.textContent = aktiv ? name(aktiv) : feld.getAttribute('data-tp-mdd-wert');
  }

  function setzeOffen(mdd, offen) {
    mdd.classList.toggle('is-offen', offen);
    var knopf = mdd.querySelector('[data-tp-mdd-knopf]');
    if (knopf) knopf.setAttribute('aria-expanded', offen ? 'true' : 'false');
  }

  function knopfSichtbar(mdd) {
    var knopf = mdd.querySelector('[data-tp-mdd-knopf]');
    return !!(knopf && knopf.offsetParent !== null);
  }

  function initMdd(mdd) {
    if (mdd.hasAttribute('data-tp-mdd-bereit')) return;
    mdd.setAttribute('data-tp-mdd-bereit', '1');
    mdd.classList.add('tp-mdd--js');
    wertSetzen(mdd);
  }

  function alle() {
    document.querySelectorAll('[data-tp-mdd]').forEach(initMdd);
  }

  document.addEventListener('click', function (e) {
    // Handy-Dropdown: Knopf auf und zu
    var knopf = e.target.closest && e.target.closest('[data-tp-mdd-knopf]');
    if (knopf) {
      var mdd = knopf.closest('[data-tp-mdd]');
      setzeOffen(mdd, !mdd.classList.contains('is-offen'));
      return;
    }
    // Auswahl in einem Handy-Dropdown: Wert nachziehen und schliessen
    var wahl = e.target.closest && e.target.closest('[data-tp-mdd] .tp-mdd__inhalt a, [data-tp-mdd] .tp-mdd__inhalt button');
    if (wahl) {
      var box = wahl.closest('[data-tp-mdd]');
      // Erst nach dem Klick-Handler der Seite lesen (der setzt aria-pressed).
      setTimeout(function () {
        wertSetzen(box);
        if (knopfSichtbar(box)) setzeOffen(box, false);
      }, 0);
    }
    document.querySelectorAll('[data-tp-uk-dd][open]').forEach(function (dd) {
      if (!dd.contains(e.target)) dd.removeAttribute('open');
    });
    document.querySelectorAll('[data-tp-mdd].is-offen').forEach(function (mdd) {
      if (!mdd.contains(e.target)) setzeOffen(mdd, false);
    });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('[data-tp-uk-dd][open]').forEach(function (dd) {
      dd.removeAttribute('open');
      var knopf = dd.querySelector('summary');
      if (knopf && dd.contains(document.activeElement)) knopf.focus();
    });
    document.querySelectorAll('[data-tp-mdd].is-offen').forEach(function (mdd) {
      setzeOffen(mdd, false);
      var knopf = mdd.querySelector('[data-tp-mdd-knopf]');
      if (knopf && mdd.contains(document.activeElement)) knopf.focus();
    });
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', alle);
  } else {
    alle();
  }
  document.addEventListener('shopify:section:load', alle);
})();
