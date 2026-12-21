/* Ratgeber-Magazin: Heft zum Blaettern ueber der Ratgeber-Seite.
   Seite 0 ist der Inhalt, Seite 1..n entspricht den Nummern im Verzeichnis.
   Der Text wird erst beim Aufschlagen von der Artikelseite geholt. */
(() => {
  const toc = document.querySelector('.tp-mg__toc');
  if (!toc || !window.HTMLDialogElement) return;
  const links = [...toc.querySelectorAll('[data-mag-url]')];
  const N = links.length;
  if (!N) return;
  const el = (tag, klasse, text) => {
    const e = document.createElement(tag);
    if (klasse) e.className = klasse;
    if (text) e.textContent = text;
    return e;
  };
  const heft = el('dialog', 'tp-heft');
  heft.setAttribute('aria-label', 'Das Bodenmagazin');
  heft.innerHTML = '<div class="tp-heft__buehne"></div><div class="tp-heft__leiste"><button type="button" data-h="zu" aria-label="Heft schließen">✕</button><button type="button" data-h="zurueck" aria-label="Zurück">‹</button><button type="button" data-h="inhalt">Inhalt</button><span></span><button type="button" data-h="weiter" aria-label="Weiter">›</button></div>';
  document.body.append(heft);
  const buehne = heft.firstChild;
  const nr = heft.querySelector('span');
  const speicher = new Map();
  let n = 0;

  const inhalt = () => {
    const s = el('div', 'tp-heft__text');
    s.append(el('h2', '', 'Inhalt'));
    const kopie = toc.cloneNode(true);
    kopie.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
    kopie.hidden = false;
    const suche = el('input', 'tp-heft__suche');
    suche.type = 'search';
    suche.placeholder = 'Thema suchen, z. B. Fleck';
    suche.setAttribute('aria-label', 'Im Heft suchen');
    const leer = el('p', '', 'Dazu gibt es noch keinen Beitrag.');
    leer.hidden = true;
    const norm = (t) => t.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss');
    const fuell = 'wie was wo ich im in am an der die das den dem ein eine mit auf aus und oder fur zu kann man mein meine bei vom von ist es'.split(' ');
    suche.addEventListener('input', () => {
      const woerter = norm(suche.value).split(/[^a-z0-9]+/).filter((v) => v.length > 1 && !fuell.includes(v))
        .map((v) => (/rein|putz|saub|wisch/.test(v) ? ['rein', 'pfleg'] : /fleck|wein|kaffee|kaugummi|wachs/.test(v) ? ['fleck'] : /^(aus)?mess/.test(v) ? ['mess'] : /^bad|nass|feucht/.test(v) ? [' bad', 'feucht'] : [v.length > 5 ? v.slice(0, -2) : v]));
      let treffer = 0;
      kopie.querySelectorAll('section').forEach((gruppe) => {
        let zahl = 0;
        gruppe.querySelectorAll('li').forEach((li) => {
          const text = ' ' + norm(li.dataset.text || li.textContent);
          li.hidden = !woerter.every((a) => a.some((v) => text.includes(v)));
          if (!li.hidden) zahl += 1;
        });
        gruppe.hidden = !zahl;
        treffer += zahl;
      });
      leer.hidden = treffer > 0;
    });
    s.append(suche, leer, kopie);
    return s;
  };

  const beitrag = (i) => {
    const link = links[i - 1];
    const s = el('div', 'tp-heft__text');
    const bild = link.querySelector('img');
    if (bild) {
      const gross = el('img', 'tp-heft__bild');
      gross.alt = '';
      const src = new URL(bild.src);
      if (src.searchParams.has('width')) src.searchParams.set('width', '1100');
      src.searchParams.delete('height');
      gross.src = src.href;
      s.append(gross);
    }
    s.append(el('h2', '', link.querySelector('.tp-mg__name').dataset.titel || link.querySelector('.tp-mg__name').textContent));
    const rumpf = el('div', 'tp-heft__rumpf');
    rumpf.textContent = 'Seite wird aufgeschlagen …';
    s.append(rumpf);
    const url = link.getAttribute('href');
    if (!speicher.has(url)) {
      speicher.set(url, fetch(url + location.search).then((r) => {
        if (!r.ok) throw new Error(r.status);
        return r.text();
      }));
    }
    speicher.get(url).then((html) => {
      const d = new DOMParser().parseFromString(html, 'text/html');
      const text = d.querySelector('.tp-rg-body');
      if (!text) throw new Error('leer');
      const kurz = d.querySelector('.tp-rg-kurz');
      text.querySelectorAll('script').forEach((e) => e.remove());
      text.querySelectorAll('table').forEach((t) => {
        const koepfe = [...t.querySelectorAll('thead th')].map((th) => th.textContent);
        t.querySelectorAll('tbody tr').forEach((tr) => [...tr.cells].forEach((td, k) => { if (koepfe[k]) td.dataset.l = koepfe[k]; }));
        const huelle = el('div', 'tp-heft__tabelle');
        t.replaceWith(huelle);
        huelle.append(t);
      });
      const label = kurz && kurz.querySelector('.tp-rg-kurz__label');
      if (label) label.textContent = 'Das Wichtigste';
      /* Der erste Absatz wiederholt meist die Kurzantwort */
      const erster = text.firstElementChild;
      if (kurz && erster && erster.tagName === 'P' && erster.nextElementSibling && erster.nextElementSibling.tagName === 'H2') erster.remove();
      rumpf.replaceChildren(...(kurz ? [kurz] : []), text);
      const passend = [...d.querySelectorAll('.tp-rg-passend .tp-rg-cta__link')];
      if (passend.length) {
        const kasten = el('nav', 'tp-heft__passend');
        kasten.append(el('h2', '', 'Passend dazu'));
        passend.forEach((c) => {
          const a = el('a', '', (c.querySelector('.tp-rg-cta__titel') || c).textContent.trim());
          a.href = c.getAttribute('href');
          kasten.append(a);
        });
        rumpf.append(kasten);
      }
      const telefon = document.querySelector('[data-telefon]')?.dataset.telefon;
      if (telefon) {
        const hilfe = el('p', 'tp-heft__hilfe', 'Noch eine Frage? Rufen Sie uns an: ');
        const nummer = el('a', '', telefon);
        nummer.href = 'tel:' + telefon.replace(/[^0-9+]/g, '');
        hilfe.append(nummer);
        rumpf.append(hilfe);
      }
      if (i < N) {
        const w = el('button', 'tp-heft__naechste', 'Weiter: ' + links[i].querySelector('.tp-mg__name').textContent + ' ›');
        w.type = 'button';
        w.dataset.h = 'weiter';
        rumpf.append(w);
      }
    }).catch(() => {
      speicher.delete(url);
      const a = el('a', '', 'Beitrag als eigene Seite öffnen');
      a.href = url;
      rumpf.replaceChildren(el('p', '', 'Der Beitrag ließ sich gerade nicht laden.'), a);
    });
    return s;
  };

  const zeige = (ziel) => {
    const neu = Math.max(0, Math.min(N, ziel));
    const vor = neu >= n;
    const seite = el('div', 'tp-heft__seite ' + (vor ? 'tp-heft__seite--vor' : 'tp-heft__seite--zurueck'));
    seite.append(neu === 0 ? inhalt() : beitrag(neu));
    buehne.replaceChildren(seite);
    n = neu;
    history.replaceState(history.state, '', n ? '#seite-' + n : '#heft');
    nr.textContent = n === 0 ? 'Inhalt' : n + ' / ' + N;
    heft.querySelector('.tp-heft__leiste [data-h="zurueck"]').disabled = n === 0;
    heft.querySelector('.tp-heft__leiste [data-h="weiter"]').disabled = n === N;
  };
  const schliessen = () => {
    if (heft.open) heft.close();
    document.documentElement.style.overflow = '';
  };
  const auf = (i) => {
    if (!heft.open) {
      history.pushState({ heft: true }, '', '#heft');
      heft.showModal();
      document.documentElement.style.overflow = 'hidden';
    }
    zeige(i);
  };
  const zu = () => (history.state && history.state.heft ? history.back() : schliessen());
  addEventListener('popstate', schliessen);
  const sprung = location.hash.match(/^#(?:heft|seite-(\d+))$/);
  if (sprung) {
    history.replaceState(null, '', location.pathname + location.search);
    auf(Number(sprung[1] || 0));
  }
  heft.addEventListener('cancel', (e) => { e.preventDefault(); zu(); });

  document.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    if (e.target.closest('[data-heft-start]')) { e.preventDefault(); auf(0); return; }
    const frage = e.target.closest('a[data-heft-seite]');
    if (frage) {
      const i = links.findIndex((a) => a.pathname === frage.pathname);
      if (i >= 0) { e.preventDefault(); auf(i + 1); }
      return;
    }
    const zeile = e.target.closest('a[data-mag-url]');
    if (zeile) {
      const i = links.findIndex((a) => a.getAttribute('href') === zeile.getAttribute('href'));
      if (i >= 0) { e.preventDefault(); auf(i + 1); }
      return;
    }
    const knopf = e.target.closest('.tp-heft [data-h]');
    if (knopf) {
      const was = knopf.dataset.h;
      if (was === 'zu') zu();
      else zeige(was === 'inhalt' ? 0 : n + (was === 'weiter' ? 1 : -1));
      return;
    }
    const verweis = e.target.closest('.tp-heft__rumpf a[href^="/blogs/"]');
    if (verweis) {
      const i = links.findIndex((a) => verweis.pathname === a.pathname);
      if (i >= 0) { e.preventDefault(); zeige(i + 1); }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!heft.open) return;
    if (e.key === 'ArrowRight') zeige(n + 1);
    if (e.key === 'ArrowLeft') zeige(n - 1);
  });
  let x = 0;
  let y = 0;
  let aus = false;
  heft.addEventListener('touchstart', (e) => {
    x = e.touches[0].clientX;
    y = e.touches[0].clientY;
    aus = e.touches.length > 1 || !!e.target.closest('.tp-heft__tabelle');
  }, { passive: true });
  heft.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - x;
    const dy = e.changedTouches[0].clientY - y;
    if (!aus && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) zeige(n + (dx < 0 ? 1 : -1));
  }, { passive: true });
})();
