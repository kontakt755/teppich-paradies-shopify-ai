/*
  Produktbeschreibung einklappen (Teppichboden-UX 06.12.2026).
  Die Beschreibung kommt als fertiges HTML aus dem Produkt (div.pd-mehr mit
  h3-Abschnitten, darin "Alle N Farben" als lange Linkliste und "Haeufige
  Fragen" mit h4/p-Paaren). Ohne JavaScript bleibt alles offen sichtbar.
  Mit JavaScript wird jeder h3-Abschnitt ein <details> (zu), die Fragen darin
  je ein <details>. Nur Umgruppieren, der Text selbst bleibt unveraendert.
*/
(function () {
  function gruppieren(wurzel, kopfTag, klasse) {
    var kinder = Array.prototype.slice.call(wurzel.children);
    var aktuell = null;
    var neu = [];
    kinder.forEach(function (el) {
      if (el.tagName === kopfTag) {
        aktuell = document.createElement('details');
        aktuell.className = klasse;
        var summary = document.createElement('summary');
        summary.textContent = el.textContent.trim();
        aktuell.appendChild(summary);
        var inhalt = document.createElement('div');
        inhalt.className = klasse + '__inhalt';
        aktuell.appendChild(inhalt);
        neu.push(aktuell);
      } else if (aktuell) {
        aktuell.lastChild.appendChild(el);
      } else {
        neu.push(el);
      }
    });
    while (wurzel.firstChild) wurzel.removeChild(wurzel.firstChild);
    neu.forEach(function (el) { wurzel.appendChild(el); });
  }

  function start() {
    document.querySelectorAll('.pd-mehr:not([data-tp-akk])').forEach(function (box) {
      if (!box.querySelector(':scope > h3')) return;
      box.setAttribute('data-tp-akk', '1');
      gruppieren(box, 'H3', 'tp-besch-abschnitt');
      box.querySelectorAll('.tp-besch-abschnitt__inhalt').forEach(function (inhalt) {
        if (!inhalt.querySelector(':scope > h4')) return;
        gruppieren(inhalt, 'H4', 'tp-besch-frage');
        inhalt.classList.add('tp-besch-fragen');
      });
      // Linkliste der Farben als Chips markieren (Liste direkt im Abschnitt)
      box.querySelectorAll('.tp-besch-abschnitt__inhalt > ul').forEach(function (ul) {
        if (ul.children.length >= 8) ul.classList.add('tp-besch-chips');
      });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
