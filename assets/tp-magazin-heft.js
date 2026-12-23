/* Ratgeber-Magazin: Suche im Verzeichnis und das Heft zum Blaettern.
   Seite 0 ist der Inhalt, Seite 1..n entspricht den Nummern im Verzeichnis.
   Der Text einer Seite wird erst beim Aufschlagen von der Artikelseite geholt.
   Jede Heftseite traegt die echte Artikeladresse und meldet tp_ratgeber_heft_seite.
   Ohne dieses Skript bleibt die Uebersicht eine Seite mit echten Links. */
(() => {
  /* --- Suche: reine Funktionen (qa/tests/ratgeber-magazin.test.mjs) --- */
  const norm = (t) => String(t || '').toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss');
  const FUELL = 'wie was wo ich im in am an der die das den dem ein eine einen mit auf aus und oder fur zu kann man mein meine bei vom von ist es'.split(' ');
  const SYN = [
    [/^(aus)?mess/, ['mess']],
    [/rein|putz|saub|wisch/, ['rein', 'pfleg']],
    [/fleck|wein|kaffee|kaugummi|wachs/, ['fleck']],
    [/teppich/, ['teppich']],
    [/verleg/, ['verleg']],
    [/^bad|nass|feucht/, [' bad', 'feucht']],
  ];
  /* Eingabe -> Liste von Wortgruppen; jede Gruppe muss mit einem ihrer Staemme treffen */
  const suchwoerter = (eingabe) => norm(eingabe).split(/[^a-z0-9]+/)
    .filter((v) => v.length > 1 && !FUELL.includes(v))
    .map((v) => (SYN.find((s) => s[0].test(v)) || [0, [v.length > 5 ? v.slice(0, -2) : v]])[1]);
  const hat = (text, gruppe) => gruppe.some((v) => text.includes(v));
  const trifft = (text, woerter) => woerter.length > 0 && woerter.every((g) => hat(' ' + norm(text), g));
  const punkte = (titel, woerter) => woerter.reduce((s, g) => s + (hat(' ' + norm(titel), g) ? 10 : 0), 0);
  /* Shop-Suche mit dem eingegebenen Begriff (Enter oder "keine Treffer") */
  const shopsuche = (basis, eingabe) => basis + (basis.includes('?') ? '&' : '?') + 'type=article%2Cpage%2Cproduct&q=' + encodeURIComponent(String(eingabe || '').trim());
  /* Verlauf des Hefts, reine Logik ueber history/location (Test mit einer Attrappe):
     je Heftseite ein Eintrag mit der echten Artikeladresse, der Inhalt bleibt ein Anker der Uebersicht.
     tiefe = Schritte zurueck bis vor das Heft. */
  const verlauf = (h, ort, pfade, heim) => ({
    setze(n) {
      const st = h.state;
      h.pushState({ heft: true, tiefe: st && st.heft ? st.tiefe + 1 : 1 }, '', n > 0 ? pfade[n - 1] : heim + '#heft');
    },
    /* -1 = kein Hefteintrag (Heft zu), 0 = Inhalt, sonst die Seitenzahl laut Adresse */
    seite() { return h.state && h.state.heft ? pfade.indexOf(ort.pathname) + 1 : -1; },
    /* zurueck vor das Heft; false = es gibt keinen Hefteintrag */
    raus() {
      const st = h.state;
      if (!(st && st.heft)) return false;
      h.go(-(st.tiefe || 1));
      return true;
    },
  });
  if (typeof window !== 'undefined') window.tpMagazinSuche = { norm, suchwoerter, trifft, punkte, shopsuche, verlauf };
  if (typeof document === 'undefined') return;

  const start = () => {
  /* Nur eine Instanz: im Theme-Editor wird die Section neu gerendert */
  if (window.tpMagazinHeftEnde) window.tpMagazinHeftEnde();
  const ab = new AbortController();
  const signal = ab.signal;
  /* Adresse der Uebersicht ohne Anker: dorthin gehoert der Inhalt des Hefts */
  const heim = location.pathname + location.search;
  window.tpMagazinHeftEnde = () => {
    ab.abort();
    document.querySelectorAll('dialog.tp-heft').forEach((d) => { if (d.open) d.close(); d.remove(); });
    document.documentElement.style.overflow = '';
    if (history.state && history.state.heft) history.replaceState(null, '', heim);
  };
  const toc = document.querySelector('.tp-mg__toc');
  if (!toc) return;
  const links = [...toc.querySelectorAll('[data-mag-url]')];
  const N = links.length;
  if (!N) return;
  const el = (tag, klasse, text) => {
    const e = document.createElement(tag);
    if (klasse) e.className = klasse;
    if (text) e.textContent = text;
    return e;
  };
  const pfade = links.map((a) => a.pathname);
  const lauf = verlauf(history, location, pfade, heim);
  const nummer = (pfad) => pfade.indexOf(pfad) + 1;
  const slug = (a) => a.pathname.split('/').pop();

  /* Messung wie snippets/tp-lead-events.liquid: Shopify.analytics.publish filtert der Pixel selbst nach
     Einwilligung; in den dataLayer nur mit Analyse-Einwilligung (Customer Privacy API, ohne API kein Eintrag). */
  const melden = (name, daten) => {
    const d = { page: location.pathname, ...daten };
    try { if (localStorage.getItem('tpIntern') === '1') d.intern = '1'; } catch (e) { /* ohne Speicher keine Kennung */ }
    try { window.Shopify?.analytics?.publish?.(name, d); } catch (e) { /* Messung haelt das Heft nie auf */ }
    const eintragen = () => {
      try {
        const p = window.Shopify.customerPrivacy;
        if (!(p && typeof p.analyticsProcessingAllowed === 'function' && p.analyticsProcessingAllowed())) return;
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: name, ...d });
      } catch (e) { /* ohne Einwilligungs-API kein Eintrag */ }
    };
    try {
      if (window.Shopify?.customerPrivacy) eintragen();
      else window.Shopify?.loadFeatures?.([{ name: 'consent-tracking-api', version: '0.1' }], (fehler) => { if (!fehler) eintragen(); });
    } catch (e) { /* siehe oben */ }
  };

  /* Suche auf der Uebersicht: sofort filtern, Enter fuehrt zur Shop-Suche */
  const form = document.querySelector('[data-mag-suche]');
  if (form) {
    const feld = form.querySelector('input[type="search"]');
    const liste = document.querySelector('[data-mag-treffer]');
    const leer = document.querySelector('[data-mag-leer]');
    const themen = document.querySelector('[data-mag-themen]');
    const status = document.querySelector('[data-mag-status]');
    const shoplink = document.querySelector('[data-mag-shopsuche]');
    const basis = form.getAttribute('action');
    const eintraege = links.map((a) => a.closest('li'));
    const filtern = () => {
      const woerter = suchwoerter(feld.value);
      const aktiv = woerter.length > 0;
      const treffer = eintraege
        .filter((li) => trifft(li.dataset.text, woerter))
        .map((li) => ({ li, p: punkte(li.querySelector('.tp-mg__name').textContent, woerter) }))
        .sort((a, b) => b.p - a.p);
      liste.replaceChildren(...treffer.slice(0, 12).map((t) => t.li.cloneNode(true)));
      liste.hidden = !treffer.length;
      toc.hidden = aktiv;
      themen.hidden = aktiv;
      leer.hidden = !(aktiv && !treffer.length);
      if (shoplink) {
        shoplink.href = shopsuche(basis, feld.value);
        shoplink.textContent = 'Im ganzen Shop nach „' + feld.value.trim() + '“ suchen';
      }
      status.textContent = aktiv ? (treffer.length ? treffer.length + ' Beiträge gefunden' : 'Kein Beitrag gefunden') : '';
    };
    feld.addEventListener('input', filtern, { signal });
    form.addEventListener('submit', (e) => { if (!feld.value.trim()) e.preventDefault(); }, { signal });
    if (feld.value) filtern();
  }

  /* "Haeufig gefragt": Seitenverweis wie im gedruckten Heft */
  document.querySelectorAll('a[data-heft-seite] [data-antwort]').forEach((s) => {
    const i = nummer(s.closest('a').pathname);
    if (i > 0) s.textContent = 'Antwort auf Seite ' + i;
  });

  if (!window.HTMLDialogElement) return;
  const titel = (document.querySelector('.tp-mg__h1')?.lastChild?.textContent || 'Das Bodenmagazin').trim();
  const heft = el('dialog', 'tp-heft');
  heft.setAttribute('aria-label', titel);
  heft.innerHTML = '<div class="tp-heft__kopf"><div class="tp-heft__kopfin"><span class="tp-heft__marke"></span><span class="tp-heft__stand" aria-live="polite"></span><button type="button" class="tp-heft__zu" data-h="zu" aria-label="Heft schließen"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div><div class="tp-heft__fortschritt" aria-hidden="true"><span></span></div></div><div class="tp-heft__buehne"></div><div class="tp-heft__leiste"><div class="tp-heft__leistein"><button type="button" data-h="zurueck"><span aria-hidden="true">‹</span> Zurück</button><button type="button" data-h="inhalt">Inhalt</button><button type="button" data-h="weiter">Weiter <span aria-hidden="true">›</span></button></div></div>';
  heft.querySelector('.tp-heft__marke').textContent = titel;
  document.body.append(heft);
  const buehne = heft.querySelector('.tp-heft__buehne');
  const stand = heft.querySelector('.tp-heft__stand');
  const balken = heft.querySelector('.tp-heft__fortschritt span');
  const speicher = new Map();
  let n = 0;

  const inhalt = () => {
    const s = el('div', 'tp-heft__text tp-heft__text--inhalt');
    const h = el('h2', 'tp-heft__titel', 'Inhalt');
    h.tabIndex = -1;
    s.append(h);
    const kopie = toc.cloneNode(true);
    kopie.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
    kopie.hidden = false;
    const suche = el('input', 'tp-heft__suche');
    suche.type = 'search';
    suche.placeholder = 'Thema suchen, z. B. Fleck';
    suche.setAttribute('aria-label', 'Im Heft suchen');
    const leer = el('p', 'tp-heft__leer', 'Dazu gibt es noch keinen Beitrag. ');
    leer.setAttribute('role', 'status');
    const shop = el('a', '', 'Im ganzen Shop suchen');
    leer.append(shop);
    leer.hidden = true;
    suche.addEventListener('input', () => {
      const woerter = suchwoerter(suche.value);
      let treffer = 0;
      kopie.querySelectorAll('section').forEach((gruppe) => {
        let zahl = 0;
        gruppe.querySelectorAll('li').forEach((li) => {
          li.hidden = woerter.length > 0 && !trifft(li.dataset.text || li.textContent, woerter);
          if (!li.hidden) zahl += 1;
        });
        gruppe.hidden = !zahl;
        treffer += zahl;
      });
      leer.hidden = treffer > 0;
      shop.href = shopsuche(form ? form.getAttribute('action') : '/search', suche.value);
    });
    suche.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && suche.value.trim() && !leer.hidden) location.href = shop.href;
    });
    s.append(suche, leer, kopie);
    return s;
  };

  const beitrag = (i) => {
    const link = links[i - 1];
    const name = link.querySelector('.tp-mg__name');
    const blatt = el('article', 'tp-heft__blatt');
    const s = el('div', 'tp-heft__text');
    if (link.dataset.bild) {
      const gross = el('img', 'tp-heft__bild');
      gross.alt = link.dataset.alt || '';
      gross.decoding = 'async';
      gross.src = link.dataset.bild;
      blatt.append(gross);
    } else {
      /* Kein Bild: Aufmacher aus Seitenzahl und Thema statt Luecke oder Lueckenfueller-Bild */
      const typo = el('div', 'tp-heft__typo');
      typo.setAttribute('aria-hidden', 'true');
      typo.append(el('span', 'tp-heft__typothema', 'Seite'), el('span', 'tp-heft__typonr', String(i)));
      blatt.append(typo);
    }
    blatt.append(s);
    const kopf = el('header', 'tp-heft__artikelkopf');
    kopf.append(el('p', 'tp-heft__dach', [link.dataset.thema, link.dataset.min ? link.dataset.min + ' Min. Lesezeit' : ''].filter(Boolean).join(' · ')));
    const ganz = name.dataset.titel || name.textContent;
    const teil = ganz.indexOf(': ');
    const h = el('h2', 'tp-heft__titel', teil > 0 ? ganz.slice(0, teil) : ganz);
    h.tabIndex = -1;
    kopf.append(h);
    if (teil > 0) kopf.append(el('p', 'tp-heft__untertitel', ganz.slice(teil + 2)));
    s.append(kopf);
    const rumpf = el('div', 'tp-heft__rumpf');
    /* Klicks auf CTA-Links zaehlen wie auf der Artikelseite (tp_ratgeber_cta_klick), ort: heft */
    rumpf.dataset.tpRgOrt = 'heft';
    rumpf.append(el('p', 'tp-heft__laedt', 'Seite wird aufgeschlagen …'));
    s.append(rumpf);
    const url = link.getAttribute('href');
    if (!speicher.has(url)) {
      /* ohne location.search: Anzeigen-Parameter wuerden jeden Abruf am Cache vorbeifuehren */
      speicher.set(url, fetch(url, AbortSignal.timeout ? { signal: AbortSignal.timeout(10000) } : {}).then((r) => {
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
        huelle.tabIndex = 0; /* waagerecht scrollbar, also per Tastatur erreichbar */
        huelle.setAttribute('role', 'region');
        huelle.setAttribute('aria-label', 'Tabelle');
        t.replaceWith(huelle);
        huelle.append(t);
      });
      if (kurz) {
        kurz.removeAttribute('aria-labelledby');
        const label = kurz.querySelector('.tp-rg-kurz__label');
        if (label) { label.removeAttribute('id'); label.textContent = 'Das Wichtigste'; }
      }
      /* Der erste Absatz wiederholt meist die Kurzantwort */
      const erster = text.firstElementChild;
      if (kurz && erster && erster.tagName === 'P' && erster.nextElementSibling && erster.nextElementSibling.tagName === 'H2') erster.remove();
      rumpf.replaceChildren(...(kurz ? [kurz] : []), text);
      const passend = [...d.querySelectorAll('.tp-rg-passend .tp-rg-cta__link')];
      if (passend.length) {
        const kasten = el('nav', 'tp-heft__passend');
        kasten.setAttribute('aria-label', 'Passend dazu');
        kasten.append(el('h3', '', 'Passend dazu'));
        passend.forEach((c) => {
          const a = el('a', '', (c.querySelector('.tp-rg-cta__titel') || c).textContent.trim());
          a.href = c.getAttribute('href');
          a.dataset.tpRgCta = c.closest('[data-tp-rg-cta]')?.dataset.tpRgCta || '';
          kasten.append(a);
        });
        rumpf.append(kasten);
      }
      /* Echter Link zur Artikelseite: dort stehen Kaufbox, Produkte und Rechner (Wortlaut vorlaeufig) */
      const ganz = el('p', 'tp-heft__ganz');
      const zurSeite = el('a', '', 'Ganzen Beitrag öffnen');
      zurSeite.href = url;
      zurSeite.dataset.heftGanz = '';
      zurSeite.dataset.tpRgCta = 'beitrag';
      ganz.append(zurSeite);
      rumpf.append(ganz);
      const telefon = toc.closest('[data-telefon]')?.dataset.telefon;
      if (telefon) {
        const hilfe = el('p', 'tp-heft__hilfe', 'Noch eine Frage? Rufen Sie uns an: ');
        const tel = el('a', '', telefon);
        tel.href = 'tel:' + telefon.replace(/[^0-9+]/g, '');
        hilfe.append(tel);
        rumpf.append(hilfe);
      }
      if (i < N) {
        const ziel = links[i];
        const w = el('button', 'tp-heft__naechste');
        w.type = 'button';
        w.dataset.h = 'weiter';
        const klein = ziel.querySelector('img');
        if (klein) {
          const b = el('img');
          b.alt = '';
          b.loading = 'lazy';
          b.src = klein.currentSrc || klein.src;
          w.append(b);
        }
        const t = el('span', 'tp-heft__naechstetext');
        t.append(el('span', 'tp-heft__dach', 'Nächste Seite · ' + ziel.dataset.thema), el('span', 'tp-heft__naechstetitel', ziel.querySelector('.tp-mg__name').textContent));
        w.append(t, el('span', 'tp-heft__pfeil', '›'));
        w.lastChild.setAttribute('aria-hidden', 'true');
        rumpf.append(w);
      }
      rumpf.append(el('p', 'tp-heft__folio', titel + ' · Seite ' + i + ' von ' + N));
    }).catch(() => {
      speicher.delete(url);
      const a = el('a', '', 'Beitrag als eigene Seite öffnen');
      a.href = url;
      a.dataset.heftGanz = '';
      rumpf.replaceChildren(el('p', '', 'Der Beitrag ließ sich gerade nicht laden.'), a);
    });
    return blatt;
  };

  /* ausVerlauf: die Adresse steht schon (Zurueck/Vorwaerts), dann kommt kein neuer Eintrag dazu */
  const zeige = (ziel, ausVerlauf) => {
    const neu = Math.max(0, Math.min(N, ziel));
    /* Am Rand gibt es nichts zu blaettern: kein doppelter Eintrag im Verlauf */
    if (!ausVerlauf && neu === n && lauf.seite() === neu && buehne.firstChild) return;
    const vor = neu >= n;
    const seite = el('div', 'tp-heft__seite ' + (vor ? 'tp-heft__seite--vor' : 'tp-heft__seite--zurueck'));
    seite.append(neu === 0 ? inhalt() : beitrag(neu));
    buehne.replaceChildren(seite);
    n = neu;
    /* Echte Artikeladresse statt Anker der Uebersicht: geteilte Links und Neuladen fuehren auf die Artikelseite */
    if (!ausVerlauf) lauf.setze(n);
    if (n) melden('tp_ratgeber_heft_seite', { ziel: pfade[n - 1], seite: n });
    stand.textContent = n === 0 ? 'Inhalt · ' + N + ' Beiträge' : 'Seite ' + n + ' von ' + N;
    balken.style.width = (n / N) * 100 + '%';
    heft.querySelector('.tp-heft__leiste [data-h="zurueck"]').disabled = n === 0;
    heft.querySelector('.tp-heft__leiste [data-h="weiter"]').disabled = n === N;
    heft.querySelector('.tp-heft__leiste [data-h="inhalt"]').setAttribute('aria-current', n === 0 ? 'page' : 'false');
    /* Fokus auf die neue Ueberschrift: Vorleser sagen die Seite an, Pfeiltasten scrollen die Seite */
    seite.querySelector('.tp-heft__titel')?.focus({ preventScroll: true });
  };
  const schliessen = () => {
    if (heft.open) heft.close();
    document.documentElement.style.overflow = '';
  };
  const oeffnen = () => {
    if (heft.open) return;
    heft.showModal(); /* native Fokusfalle, Escape loest "cancel" aus, Fokus kehrt beim Schliessen zurueck */
    document.documentElement.style.overflow = 'hidden';
  };
  const auf = (i) => { oeffnen(); zeige(i); };
  /* Schliessen geht im Verlauf zurueck vor das Heft; popstate schliesst dann den Dialog */
  const zu = () => { if (!lauf.raus()) schliessen(); };
  /* Zurueck/Vorwaerts: das Heft folgt der Adresse (Artikelseite, Inhalt oder zu) */
  const abgleich = () => {
    const i = lauf.seite();
    if (i < 0) { schliessen(); return; }
    if (heft.open && i === n) return; /* stimmt schon, z. B. nach Rueckkehr aus dem Seitencache */
    oeffnen();
    zeige(i, true);
  };
  addEventListener('popstate', abgleich, { signal });
  addEventListener('pageshow', (e) => { if (e.persisted) abgleich(); }, { signal });
  heft.addEventListener('close', () => { document.documentElement.style.overflow = ''; });
  /* Alte Links /pages/ratgeber#heft/<handle> und #heft oeffnen weiter das Heft */
  const sprung = location.hash.match(/^#heft(?:\/([a-z0-9-]+))?$/);
  if (sprung) {
    history.replaceState(null, '', heim);
    auf(sprung[1] ? links.findIndex((a) => slug(a) === sprung[1]) + 1 : 0);
  }
  heft.addEventListener('cancel', (e) => { e.preventDefault(); zu(); });

  document.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    if (e.target.closest('[data-heft-start]')) { e.preventDefault(); auf(0); return; }
    const frage = e.target.closest('a[data-heft-seite]');
    if (frage) {
      const i = nummer(frage.pathname);
      if (i > 0) { e.preventDefault(); auf(i); }
      return;
    }
    const zeile = e.target.closest('a[data-mag-url]');
    if (zeile) {
      const i = nummer(zeile.pathname);
      if (i > 0) { e.preventDefault(); auf(i); }
      return;
    }
    const knopf = e.target.closest('.tp-heft [data-h]');
    if (knopf) {
      const was = knopf.dataset.h;
      if (was === 'zu') zu();
      else zeige(was === 'inhalt' ? 0 : n + (was === 'weiter' ? 1 : -1));
      return;
    }
    const verweis = e.target.closest('.tp-heft__rumpf a[href]:not([data-heft-ganz])');
    if (verweis && verweis.host === location.host && verweis.pathname.startsWith('/blogs/')) {
      const i = nummer(verweis.pathname);
      if (i > 0) { e.preventDefault(); zeige(i); }
    }
  }, { signal });
  document.addEventListener('keydown', (e) => {
    if (!heft.open || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable], .tp-heft__tabelle')) return;
    if (e.key === 'ArrowRight') zeige(n + 1);
    if (e.key === 'ArrowLeft') zeige(n - 1);
  }, { signal });
  let x = 0;
  let y = 0;
  let aus = false;
  heft.addEventListener('touchstart', (e) => {
    x = e.touches[0].clientX;
    y = e.touches[0].clientY;
    aus = e.touches.length > 1 || !!e.target.closest('.tp-heft__tabelle, input');
  }, { passive: true });
  heft.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - x;
    const dy = e.changedTouches[0].clientY - y;
    if (!aus && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) zeige(n + (dx < 0 ? 1 : -1));
  }, { passive: true });
  };
  start();
  document.addEventListener('shopify:section:load', (e) => { if (e.target.querySelector && e.target.querySelector('.tp-mg__toc')) start(); });
})();
