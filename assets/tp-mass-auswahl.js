/*
  Kaufweg der Vorlage einfassung (Teppich nach Mass): kleine Helfer ueber dem
  Konfigurator. Rechnung, Variante, Warenkorb und Pruefung bleiben allein in
  assets/tp-einfass-konfigurator.js; ohne dieses Skript ist alles bedienbar.

  - Groessenvorschlaege tragen den Endpreis aus der Serverausgabe
    (blocks/tp-mass-preisbeispiele). Hier wird nichts gerechnet.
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

    // ---- Groessenvorschlaege mit Endpreis ----
    const groessen = q('[data-groessen]');
    // Nach einem Farbwechsel, bis die Serverausgabe dieser Farbe da ist
    // (assets/tp-mass-kaufangaben.js verwirft veraltete Antworten): der Preis bleibt leer,
    // nie der alte. Die Zeile behaelt ihre Hoehe, damit nichts springt.
    let wartet = false;
    function preise() {
      if (!groessen) return;
      const liste = new Map();
      section.querySelectorAll('[data-tp-mass-neu] tr').forEach((zeile) => {
        const link = zeile.querySelector('a[href*="breite="]');
        const wert = zeile.querySelector('td strong')?.textContent.trim();
        if (!link || !wert) return;
        const sp = new URL(link.href, location.href).searchParams;
        liste.set(sp.get('breite') + 'x' + sp.get('laenge'), wert);
      });
      // Eigene Masse des Kunden (mehrere Raeume) sind keine Vorschlaege.
      const eigene = !!groessen.querySelector('[data-eigen]');
      // Die Serverpreise gelten fuers Rechteck; andere Formen koennen einen Zuschlag haben.
      const eckig = form() === 'rechteck';
      groessen.querySelectorAll('button[data-w]').forEach((knopf) => {
        const wert = !eigene && eckig ? liste.get(knopf.dataset.w + 'x' + knopf.dataset.l) : '';
        let feld = knopf.querySelector('.tp-ek__groesse-preis');
        knopf.hidden = !eigene && eckig && liste.size > 0 && !wert;
        if (!wert) {
          feld?.remove();
          return;
        }
        if (!feld) {
          feld = document.createElement('span');
          feld.className = 'tp-ek__groesse-preis';
          knopf.append(feld);
        }
        const text = wartet ? '\u00a0' : wert;
        if (feld.textContent !== text) feld.textContent = text;
      });
      groessen.classList.toggle('mit-preis', !!groessen.querySelector('.tp-ek__groesse-preis'));
    }
    if (groessen) new MutationObserver(preise).observe(groessen, { childList: true });
    section.querySelectorAll('[data-tp-mass-neu]').forEach((el) => new MutationObserver(() => {
      wartet = false;
      preise();
    }).observe(el, { childList: true }));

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
    function struktur() {
      const probe = section.querySelector('[data-farb-item] input:checked')?.closest('[data-farb-item]')?.querySelector('img');
      const quelle = probe?.currentSrc || probe?.src || '';
      stoffQuelle = quelle;
      const setzen = (da) => {
        if (stoffQuelle !== quelle) return;
        stoffe.forEach(({ svg, bild, id }) => {
          if (da) bild.setAttribute('href', quelle);
          svg.style.fill = da ? 'url(#' + id + ')' : '';
        });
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
      preise();
      struktur();
      formbild(springen);
    };
    // Der Konfigurator setzt data-auswahl beim Rechnen: nur bei genau dieser Farbvariante.
    if (raum) new MutationObserver(() => formbild(true)).observe(raum, { attributes: true, attributeFilter: ['data-auswahl'] });
    formen?.addEventListener('change', () => queueMicrotask(() => alles(true)));
    document.addEventListener('tp:farbe-wechsel', () => {
      wartet = true;
      queueMicrotask(() => alles(false));
    });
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
