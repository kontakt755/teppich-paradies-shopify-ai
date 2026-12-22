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
// - Zeitpunkt: gleich nach DOMContentLoaded, spaetestens FRIST_MS danach; kommt
//   load frueher, folgt der Wechsel kurz danach. Nicht auf load warten: auf
//   langsamen Handys liegt es Sekunden nach der ersten sichtbaren Karte.
// - Jede Kundenhandlung (Tippen, Taste, Scrollen, Mausrad) bricht die
//   Weiterleitung fuer diesen Aufruf ab. Dieses Skript startet erst nach dem
//   Laden der Seite (defer); was davor geschieht, merkt sich das kleine
//   Inline-Skript in sections/search-results.liquid (tpSucheHandlung).
// - Die Adresse wird erst beim Ausloesen neu geprueft: Filter und Sortierung
//   setzen facets.js/paginated-list.js per pushState ohne Neuladen.
// - Shopifys Suchmessung: das Ereignis search_submitted steht fertig im
//   Seitenquelltext (Web-Pixels-Loader im head) und wird vom Pixel-Bundle
//   veroeffentlicht, das asynchron nachlaedt. Dass es vor dem Wechsel noch
//   ausloest, ist nicht belegt (nur Ablauf aus der aufgezeichneten Seite);
//   darum die Frist. Nach dem Deploy in den Suchberichten pruefen.
//   Ohne JavaScript bleibt die normale Suche.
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

  const FRIST_MS = 800; // laengstens so lange nach DOMContentLoaded
  const NACH_LOAD_MS = 100; // wenn load frueher kommt
  const HANDLUNGEN = ['pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll'];

  function start() {
    const skript = document.currentScript;
    const ziel = skript && skript.dataset ? skript.dataset.ziel : '';
    if (global.tpSucheHandlung || !umleitungsUrl(ziel, global.location.search)) return;
    const pfad = global.location.pathname;
    const zeitgeber = [];
    let erledigt = false;

    const aufraeumen = () => {
      erledigt = true;
      zeitgeber.forEach((id) => global.clearTimeout(id));
      HANDLUNGEN.forEach((name) => global.removeEventListener(name, abbrechen, true));
    };
    const abbrechen = () => aufraeumen();
    const los = () => {
      if (erledigt) return;
      aufraeumen();
      const url = umleitungsUrl(ziel, global.location.search);
      if (!url || global.location.pathname !== pfad) return;
      global.location.replace(url);
    };
    const plane = (ms) => zeitgeber.push(global.setTimeout(los, ms));
    const nachDomFertig = () => {
      plane(FRIST_MS);
      if (document.readyState === 'complete') plane(NACH_LOAD_MS);
      else global.addEventListener('load', () => plane(NACH_LOAD_MS), { once: true });
    };

    HANDLUNGEN.forEach((name) => global.addEventListener(name, abbrechen, { capture: true, passive: true }));
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', nachDomFertig, { once: true });
    else nachDomFertig();
  }

  global.tpSucheUmleitung = { umleitungsUrl };
  start();
})(typeof window !== 'undefined' ? window : globalThis);
