// Direkte Weiterleitung fuer freigegebene Suchbegriffe (w-760).
// Die Liste und das Ziel kommen aus snippets/tp-suche-umleitung.liquid (data-ziel);
// hier wird nur die Adresse gebaut und gewechselt.
//
// - location.replace: die Trefferseite steht nicht im Verlauf, "Zurueck" fuehrt
//   hinter die Suche, keine Schleife.
// - Die volle Trefferliste bleibt erreichbar: mit ?tp_voll=1 (so verlinkt
//   "Alle Ergebnisse anzeigen") und bei Filter, Sortierung oder Seitenwechsel
//   greift die Weiterleitung nie.
// - Werbe- und Messparameter (utm_*, gclid, ...) wandern mit; nur die
//   Suchparameter bleiben zurueck.
// - Gewechselt wird erst nach dem Laden der Seite, damit Shopifys Suchmessung
//   (search_submitted) noch ausgeloest werden kann. Ohne JavaScript bleibt die
//   normale Suche.
(function (global) {
  const SUCHPARAMETER = /^(q|type|tp_voll|page|sort_by|view|section_id|options\[.*\]|resources\[.*\])$/;

  /**
   * @param {string} ziel - Zieladresse (relativ)
   * @param {string} suche - location.search der Trefferseite
   * @returns {string} neue Adresse oder '' (nicht weiterleiten)
   */
  function umleitungsUrl(ziel, suche) {
    if (!ziel || ziel.charAt(0) !== '/' || ziel.charAt(1) === '/') return '';
    const quelle = new URLSearchParams(suche || '');
    for (const schluessel of quelle.keys()) {
      if (schluessel === 'tp_voll' || schluessel === 'page' || schluessel === 'sort_by' || schluessel.indexOf('filter.') === 0) return '';
    }
    const rest = new URLSearchParams();
    quelle.forEach((wert, schluessel) => {
      if (!SUCHPARAMETER.test(schluessel)) rest.append(schluessel, wert);
    });
    const text = rest.toString();
    return text ? ziel + (ziel.indexOf('?') === -1 ? '?' : '&') + text : ziel;
  }

  function start() {
    const skript = document.currentScript;
    const ziel = skript && skript.dataset ? skript.dataset.ziel : '';
    const url = umleitungsUrl(ziel, global.location.search);
    if (!url) return;
    const los = () => global.setTimeout(() => global.location.replace(url), 300);
    if (document.readyState === 'complete') los();
    else global.addEventListener('load', los, { once: true });
  }

  global.tpSucheUmleitung = { umleitungsUrl };
  start();
})(typeof window !== 'undefined' ? window : globalThis);
