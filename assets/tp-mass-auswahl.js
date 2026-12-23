/*
  Kaufweg der Vorlage einfassung (Teppich nach Mass): kleine Helfer ueber dem
  Konfigurator. Rechnung, Variante, Warenkorb und Pruefung bleiben allein in
  assets/tp-einfass-konfigurator.js; ohne dieses Skript ist alles bedienbar.

  - Die zugeklappte Zeile "Form" nennt die gewaehlte Form mit Symbol.
  - Formkacheln zeigen die Struktur der gewaehlten Farbe.
  - Gibt es zur Farbe ein freigegebenes Raumbild der gewaehlten Form
    (snippets/tp-formbeispiel), steht es an erster Stelle der Produktgalerie.
  - Der Kantenvergleich oeffnet sich, wenn ein Link auf ihn zeigt.
  - Bei Anfrageformen (z. B. Organisch) bleiben Muster, Bewertung und Beratung
    sichtbar: sie stehen dann unter dem Anfrageformular.
*/
(() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const pfad = (url) => {
    try {
      return new URL(url, location.href).pathname;
    } catch {
      return '';
    }
  };

  function starten(root) {
    if (root.dataset.tpKaufweg) return;
    root.dataset.tpKaufweg = 'an';
    const q = (sel) => root.querySelector(sel);
    const section = root.closest('.shopify-section') || document;
    const form = () => q('[data-formen] input:checked')?.value || 'rechteck';

    // ---- Struktur der gewaehlten Farbe in den Formkacheln ----
    const formen = q('[data-formen]');
    const stoffe = [];
    let stoffQuelle = '';
    formen?.querySelectorAll('.tp-ek__form-karte svg').forEach((svg, i) => {
      const muster = document.createElementNS(SVG_NS, 'pattern');
      const bild = document.createElementNS(SVG_NS, 'image');
      muster.id = root.id + '-stoff-' + i;
      Object.entries({ width: '1', height: '1', patternContentUnits: 'objectBoundingBox' }).forEach(([k, v]) => muster.setAttribute(k, v));
      // Ausschnitt aus der Bildmitte: Farbfelder zeigen teils eine Teppichecke auf Holz.
      Object.entries({ x: '-0.9', y: '-0.6', width: '2.8', height: '2.8', preserveAspectRatio: 'xMidYMid slice' }).forEach(([k, v]) => bild.setAttribute(k, v));
      muster.append(bild);
      svg.prepend(muster);
      stoffe.push({ svg, bild, id: muster.id });
    });
    // Kopf der Aufklappzeile: Symbol (mit Farbstruktur) und Name der gewaehlten Form.
    const zeile = q('[data-form-zeile]');
    function zeileSetzen() {
      const karte = q('[data-formen] input:checked')?.nextElementSibling;
      const svg = karte?.querySelector('svg')?.cloneNode(true);
      const platz = zeile?.querySelector('[data-klapp-bild]');
      if (!svg || !platz) return;
      // Eigene Kennung: das Muster im zugeklappten Teil wird nicht gezeichnet.
      const muster = svg.querySelector('pattern');
      if (muster) muster.id += '-kopf';
      if (muster && svg.style.fill) svg.style.fill = 'url(#' + muster.id + ')';
      platz.replaceChildren(svg);
      zeile.querySelector('[data-klapp-name]').textContent = karte.querySelector(':scope > span')?.textContent.trim() || '';
    }
    function struktur() {
      const probe = section.querySelector('[data-farb-item] input:checked')?.closest('[data-farb-item]')?.querySelector('img');
      const quelle = probe?.currentSrc || probe?.src || '';
      stoffQuelle = quelle;
      zeileSetzen();
      const setzen = (da) => {
        if (stoffQuelle !== quelle) return;
        stoffe.forEach(({ svg, bild, id }) => {
          if (da) bild.setAttribute('href', quelle);
          svg.style.fill = da ? 'url(#' + id + ')' : '';
        });
        zeileSetzen();
      };
      if (!quelle) return setzen(false);
      // Erst nach dem Laden: ein fehlendes Bild soll die Form nicht mit einem Fehlersymbol fuellen.
      const laden = new Image();
      laden.onload = () => setzen(true);
      laden.onerror = () => setzen(false);
      laden.src = quelle;
    }

    // ---- Formbild in derselben Galerie ----
    const raum = q('[data-formbeispiel]');
    let getauscht = [];
    const galerie = () => section.querySelector('media-gallery');
    function zuruecksetzen() {
      getauscht.forEach(({ img, attr }) => {
        if (!img.isConnected) return;
        Object.entries(attr).forEach(([k, v]) => (v === null ? img.removeAttribute(k) : img.setAttribute(k, v)));
      });
      getauscht = [];
      galerie()?.removeAttribute('data-tp-formbild');
    }
    function formbild(springen) {
      const gewaehlt = form();
      const quelle = raum && raum.dataset.auswahl === gewaehlt ? raum.dataset[gewaehlt] || '' : '';
      const gal = galerie();
      if (!gal || gal.dataset.tpFormbild === quelle) return;
      zuruecksetzen();
      if (!quelle) return;
      // Erst laden, dann tauschen: nie eine leere Flaeche, bei Fehler bleibt das Original.
      const probe = new Image();
      probe.onload = () => {
        if (form() !== gewaehlt || raum.dataset.auswahl !== gewaehlt || galerie() !== gal) return;
        const erstes = gal.querySelector('slideshow-slide .product-media img, slideshow-slide img');
        if (!erstes) return;
        zuruecksetzen();
        const original = pfad(erstes.getAttribute('src'));
        const name = q('[data-formen] input:checked')?.nextElementSibling?.textContent.trim() || gewaehlt;
        gal.querySelectorAll('img').forEach((img) => {
          if (pfad(img.getAttribute('src')) !== original) return;
          const attr = {};
          ['src', 'srcset', 'sizes', 'alt', 'data-tp-form', 'data_max_resolution'].forEach((k) => (attr[k] = img.getAttribute(k)));
          getauscht.push({ img, attr });
          img.removeAttribute('srcset');
          // Sonst laedt das Zoomfenster die grosse Fassung des Originals nach (assets/zoom-dialog.js).
          img.removeAttribute('data_max_resolution');
          img.setAttribute('src', quelle);
          img.setAttribute('alt', raum.dataset.titel + ' – ' + name);
          img.setAttribute('data-tp-form', gewaehlt);
        });
        gal.dataset.tpFormbild = quelle;
        if (springen) gal.querySelector('slideshow-component')?.select?.(0);
      };
      probe.src = quelle;
    }

    // ---- Kantenvergleich ----
    const klappe = q('[data-kante-klappe]');
    const kanteOeffnen = () => {
      if (klappe && location.hash === '#tp-ek-kanten') klappe.open = true;
    };
    window.addEventListener('hashchange', kanteOeffnen);
    document.addEventListener('click', (e) => {
      if (klappe && e.target.closest?.('a[href$="#tp-ek-kanten"]')) klappe.open = true;
    });
    kanteOeffnen();

    // ---- Muster, Bewertung, Beratung: auch bei Anfrageformen da ----
    const fuss = q('[data-kaufweg-fuss]');
    const konfig = q('[data-konfig]');
    if (fuss && konfig) {
      const platz = document.createComment('kaufweg-fuss');
      fuss.before(platz);
      const fussSetzen = () => {
        const ziel = konfig.hidden ? q('[data-anfrage]') || konfig : platz;
        if (ziel.nextSibling !== fuss) ziel.after(fuss);
      };
      new MutationObserver(fussSetzen).observe(konfig, { attributes: true, attributeFilter: ['hidden'] });
      fussSetzen();
    }

    q('[data-breite]')?.setAttribute('enterkeyhint', 'next');
    q('[data-laenge]')?.setAttribute('enterkeyhint', 'done');

    const alles = (springen) => {
      struktur();
      formbild(springen);
    };
    // Der Konfigurator setzt data-auswahl beim Rechnen: nur bei genau dieser Farbvariante.
    if (raum) new MutationObserver(() => formbild(true)).observe(raum, { attributes: true, attributeFilter: ['data-auswahl'] });
    formen?.addEventListener('change', () => queueMicrotask(() => alles(true)));
    document.addEventListener('tp:farbe-wechsel', () => queueMicrotask(() => alles(false)));
    // Zurueck-Taste: der Konfigurator stellt die Form aus der Adresse ohne change wieder her.
    window.addEventListener('popstate', () => setTimeout(zeileSetzen, 0));
    // Farbwechsel holt die Galerie neu: das Formbild gehoert dann wieder an den Anfang.
    document.addEventListener('tp:galerie-aktualisiert', () => {
      getauscht = [];
      alles(false);
    });
    alles(false);
  }

  const init = () => document.querySelectorAll('.tp-kaufweg-neu').forEach(starten);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  document.addEventListener('shopify:section:load', init);
})();
