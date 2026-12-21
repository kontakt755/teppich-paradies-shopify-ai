// Die originalen Eingaben bleiben die einzige Quelle fuer Variante, Form und Preis.
(() => {
  function starten(root) {
    if (root.dataset.phase || !root.hasAttribute('data-tp-ek-bereit')) return;
    const q = sel => root.querySelector(sel);
    const eltern = root.parentElement;
    const picker = eltern.querySelector('[data-tp-farbwahl][data-product-id="' + root.dataset.tpAuswahl + '"]');
    const farben = Array.from(picker?.querySelectorAll('[data-farb-item] input') || []).filter(input => !input.disabled);
    const aktuell = () => farben.find(input => input.checked);
    const form = () => q('[data-formen] input:checked');
    const formen = q('[data-schritt="form"]');
    const masse = q('[data-schritt="masse"]');
    if (!aktuell() || !form() || !masse || formen.hidden || !q('[data-breite]')) return;

    const daten = JSON.parse(q('[data-tp-ek-daten]').textContent);
    const knopf = (text, klasse) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = klasse;
      b.textContent = text;
      return b;
    };
    const kopf = document.createElement('div');
    kopf.className = 'tp-wahl';
    kopf.innerHTML = '<div class="tp-wahl__foto" hidden><button type="button" aria-expanded="false" aria-label="Bild vergrößern"><img alt=""></button><button type="button" class="tp-wahl__wechsel">Struktur</button></div>' +
      '<div class="tp-wahl__farben"><div class="tp-wahl__kopf"><b>Farbe wählen</b><span></span></div><div class="tp-wahl__raster"></div></div>';
    const raster = kopf.querySelector('.tp-wahl__raster');
    const foto = kopf.querySelector('.tp-wahl__foto');
    const zoom = foto.firstElementChild;
    const bild = zoom.firstElementChild;
    const wechsel = foto.lastElementChild;
    const raum = q('[data-formbeispiel]');
    const alt = Array.from(eltern.children).find(e => e.localName === 'tp-farbauswahl' && e.dataset.host?.toLowerCase() === picker.localName);
    const optionen = new Map(Array.from(alt?.querySelectorAll('[data-tp-fa-option]') || [], option => [option.dataset.wert, option]));
    const swatch = input => optionen.get(input.value)?.querySelector('[data-tp-fa-bild] img') || input?.closest('[data-farb-item]')?.querySelector('img');
    let struktur = false;
    let ausgewaehlt = false;
    const auswahl = (name, ziel) => {
      const b = knopf('', 'tp-wahl__zeile');
      b.dataset.ziel = ziel;
      b.innerHTML = '<span></span><strong></strong><u></u>';
      b.setAttribute('aria-label', name + ' wählen');
      b.onclick = () => zeigen(ziel, true);
      kopf.append(b);
      return b;
    };
    const farbZeile = auswahl('Farbe', 'farbe');
    const formZeile = auswahl('Form', 'form');
    const massZeile = auswahl('Maße', 'mass');
    formen.after(massZeile);
    root.prepend(kopf);

    function zeile(b, nummer, text, fertig) {
      b.firstElementChild.textContent = fertig ? '✓' : nummer;
      b.querySelector('strong').textContent = text;
      b.lastElementChild.textContent = fertig ? 'Ändern' : '⌄';
      b.classList.toggle('ist-fertig', fertig);
      b.removeAttribute('aria-label');
    }

    function vergroessern(gross) {
      zoom.setAttribute('aria-expanded', String(gross));
      zoom.setAttribute('aria-label', gross ? 'Bild verkleinern' : 'Bild vergrößern');
    }
    zoom.onclick = () => vergroessern(zoom.getAttribute('aria-expanded') !== 'true');
    wechsel.onclick = () => { struktur = !struktur; aktualisieren(); };
    bild.onerror = () => { foto.hidden = true; };

    function aktualisieren() {
      const farbe = aktuell();
      const gewaehlt = form();
      if (!farbe || !gewaehlt) return;
      const name = gewaehlt.nextElementSibling.textContent.trim();
      const anfrage = q('[data-anfrage]')?.hidden === false;
      kopf.querySelector('.tp-wahl__kopf span').textContent = farbe.value;
      farben.forEach((input, i) => raster.children[i].setAttribute('aria-pressed', String(input.checked)));
      zeile(farbZeile, 1, farbe.value, true);
      zeile(formZeile, 2, ausgewaehlt ? name : 'Form wählen', ausgewaehlt);
      zeile(massZeile, 3, anfrage ? 'Angebot anfragen' : 'Maße eingeben', false);
      const variante = daten.varianten.find(v => v.optionen?.includes(farbe.value));
      const probe = swatch(farbe)?.src;
      // Auch bei einem Raumfoto als Variantenbild die flache Stoffprobe nutzen.
      const muster = probe?.includes('/cdn/') || probe?.includes('cdn.shopify.com/')
        ? probe.replace(/([?&])width=\d+/, '$1width=480')
        : probe || variante?.bild;
      formen.querySelectorAll('pattern image').forEach(image => {
        if (muster) image.setAttribute('href', muster);
        else image.removeAttribute('href');
      });
      // Freigegebene Beispiele sind an die exakte Farbvariante gebunden.
      const beispiel = raum?.dataset.auswahl === gewaehlt.value && raum.dataset[gewaehlt.value];
      const quelle = (!struktur && beispiel) || muster;
      wechsel.hidden = !(beispiel && muster);
      wechsel.textContent = struktur ? 'Im Raum' : 'Struktur';
      if (quelle && bild.getAttribute('src') !== quelle) {
        bild.alt = farbe.value + (struktur || !beispiel ? ' – Struktur' : ' – ' + name);
        bild.src = quelle;
        vergroessern(false);
        foto.hidden = false;
      } else if (!quelle) foto.hidden = true;
    }

    function zeigen(phase, fokus) {
      if (phase === 'mass') ausgewaehlt = true;
      root.dataset.phase = phase;
      aktualisieren();
      const ziel = phase === 'farbe' ? kopf.querySelector('.tp-wahl__farben') : phase === 'form' ? formen :
        (q('[data-anfrage]')?.hidden === false ? q('[data-anfrage]') : masse);
      if (fokus && ziel) {
        ziel.tabIndex = -1;
        ziel.focus({ preventScroll: true });
        const rect = ziel.getBoundingClientRect();
        if (rect.top < 90 || rect.bottom > innerHeight - 55) ziel.scrollIntoView({ block: 'center' });
      }
    }

    farben.forEach(input => {
      const b = knopf('', 'tp-wahl__farbe');
      b.title = input.value;
      b.setAttribute('aria-label', input.value);
      const probe = swatch(input);
      if (probe) {
        const bildchen = probe.cloneNode();
        bildchen.alt = '';
        b.append(bildchen);
      }
      else b.textContent = input.value;
      b.disabled = input.disabled;
      b.onclick = () => {
        input.click();
        if (!input.checked) return;
        struktur = false;
        zeigen(ausgewaehlt ? 'mass' : 'form', true);
      };
      raster.append(b);
    });
    if (farben.length >= 12) {
      const suche = document.createElement('details');
      suche.className = 'tp-wahl__option';
      suche.innerHTML = '<summary>Farbe suchen</summary><input type="search" aria-label="Farbname oder Nummer" placeholder="Farbname oder Nummer"><p role="status"></p>';
      const filtern = () => {
        const begriff = suche.open ? suche.querySelector('input').value.trim().toLowerCase() : '';
        let anzahl = 0;
        farben.forEach((input, i) => {
          const text = optionen.get(input.value)?.dataset.suchtext || input.value;
          const passt = text.toLowerCase().includes(begriff);
          raster.children[i].hidden = !passt;
          if (passt) anzahl++;
        });
        raster.classList.toggle('filtert', !!begriff);
        suche.querySelector('p').textContent = anzahl ? '' : 'Keine passende Farbe gefunden.';
      };
      suche.addEventListener('input', filtern);
      suche.addEventListener('toggle', filtern);
      raster.before(suche);
    }
    if (farben.length > 21) {
      const mehr = knopf('Alle ' + farben.length + ' Farben', 'tp-wahl__mehr');
      raster.classList.add('ist-kurz');
      mehr.onclick = () => { raster.classList.remove('ist-kurz'); mehr.remove(); };
      raster.after(mehr);
    }
    // Die vorhandenen Konturen mit derselben Farbprobe wie in der Auswahl fuellen.
    if (q('[data-formen-mehr]') && q('[data-formen] input[value="organisch"]')) {
      formen.querySelectorAll('.tp-ek__form').forEach(label => {
        const haupt = ['rechteck', 'rund', 'oval', 'organisch'];
        label.classList.toggle('tp-ek__form--weitere', !haupt.includes(label.querySelector('input').value));
      });
    }
    const ns = 'http://www.w3.org/2000/svg';
    formen.querySelectorAll('.tp-ek__form-karte svg').forEach((svg, i) => {
      const pattern = document.createElementNS(ns, 'pattern');
      const image = document.createElementNS(ns, 'image');
      pattern.id = root.id + '-stoff-' + i;
      pattern.setAttribute('width', '1');
      pattern.setAttribute('height', '1');
      pattern.setAttribute('patternContentUnits', 'objectBoundingBox');
      image.setAttribute('width', '1');
      image.setAttribute('height', '1');
      image.setAttribute('preserveAspectRatio', 'none');
      pattern.append(image);
      svg.prepend(pattern);
      svg.style.fill = 'url(#' + pattern.id + ')';
    });
    let pfeiltaste = false;
    formen.addEventListener('click', event => {
      if (!event.target.matches('input[type="radio"]')) return;
      struktur = false;
      // Erst den normalen change-Handler rechnen lassen. Pfeiltasten bleiben im Raster.
      // Auch Safari-Klicks vom Label und Aktivierungen mit Vorlesehilfe haben detail 0.
      if (!pfeiltaste) setTimeout(() => zeigen('mass', true), 0);
    });
    formen.addEventListener('keydown', event => {
      pfeiltaste = event.key.startsWith('Arrow');
      if (pfeiltaste) setTimeout(() => { pfeiltaste = false; }, 0);
      if (event.target.matches('input') && ['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        event.target.click();
      }
    });
    root.addEventListener('change', () => queueMicrotask(aktualisieren));
    picker.addEventListener('change', () => queueMicrotask(aktualisieren));
    if (raum) new MutationObserver(aktualisieren).observe(raum, { attributes: true, attributeFilter: ['data-auswahl'] });
    const groessen = q('[data-groessen-wrap]');
    if (groessen) {
      const details = document.createElement('details');
      details.className = 'tp-wahl__option';
      details.innerHTML = '<summary>Größenvorschläge und weitere Maße</summary>';
      groessen.before(details);
      details.append(groessen);
      if (new URLSearchParams(location.search).has('masse')) details.open = true;
    }
    const kante = q('[data-schritt="kante"]');
    if (kante) {
      const details = document.createElement('details');
      details.className = 'tp-wahl__option';
      details.innerHTML = '<summary>Kante ändern · Gekettelt</summary>';
      kante.before(details);
      details.append(kante);
      const vergleichen = () => {
        if (!root.isConnected) return;
        zeigen('mass', false);
        details.open = true;
        details.scrollIntoView({ block: 'center' });
      };
      eltern.querySelectorAll('a[href="#tp-ek-kanten"]').forEach(link => link.addEventListener('click', vergleichen));
      window.addEventListener('hashchange', () => {
        if (location.hash === '#tp-ek-kanten') vergleichen();
      });
      if (location.hash === '#tp-ek-kanten') requestAnimationFrame(vergleichen);
    }
    const preis = document.createElement('div');
    preis.className = 'tp-wahl__beispielpreis';
    massZeile.after(preis);
    const summe = q('[data-summe]');
    const beispielpreis = () => {
      const b = q('[data-breite]').value;
      const l = q('[data-laenge]')?.value;
      const rund = form()?.value === 'rund';
      const wert = summe?.textContent.trim();
      preis.hidden = !b || (!rund && !l) || !wert || wert === '–' || q('[data-rechnung]')?.hidden || q('[data-konfig]').hidden;
      if (preis.hidden) return;
      const betrag = document.createElement('strong');
      betrag.textContent = wert;
      const label = root.hasAttribute('data-tp-ek-vorbelegt') ? 'Beispiel ' : 'Ihr Maß ';
      preis.replaceChildren(label + (rund ? 'Ø ' + b : b + ' × ' + l) + ' cm', betrag);
    };
    if (summe) {
      const observer = new MutationObserver(beispielpreis);
      observer.observe(summe, { childList: true, subtree: true, characterData: true });
      observer.observe(root, { attributes: true, attributeFilter: ['data-phase'] });
    }
    const params = new URLSearchParams(location.search);
    const direkt = ['breite','laenge','masse','form'].some(key => params.has(key)) ||
      q('[data-anfrage-status]') || location.hash === '#tp-ek-kanten' || q('[data-breite]').value && !root.hasAttribute('data-tp-ek-vorbelegt');
    zeigen(direkt ? 'mass' : farben.length === 1 ? 'form' : 'farbe', false);
    picker.classList.add('tp-wahl-alt');
    alt?.classList.add('tp-wahl-alt');
    const schritt = Array.from(eltern.children).find(e => e.classList.contains('tp-step') && e.textContent.includes('Farbe'));
    schritt?.classList.add('tp-wahl-alt');
  }
  const init = () => document.querySelectorAll('[data-tp-auswahl-id]').forEach(script => {
    const root = script.closest('[data-tp-ek]');
    if (!root) return;
    root.dataset.tpAuswahl = script.dataset.tpAuswahlId;
    starten(root);
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  document.addEventListener('shopify:section:load', init);
})();
