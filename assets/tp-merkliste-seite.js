/**
 * Seite /pages/merkliste (Werkbank w-583).
 *
 * Zeigt die im Browser gemerkten Produkte (window.TPMerkliste, assets/
 * tp-merkliste.js), die bestellten Muster und - bei einem geteilten Link
 * (?m=ID,ID) - die Liste des Absenders zum Uebernehmen.
 *
 * Karten kommen wie bei "Zuletzt angesehen" ueber die Section Rendering API:
 * die Suche id:1 OR id:2 wird mit der Section-Gruppe zuletzt_angesehen
 * gerendert, die Karten tragen damit Preis, Titelkuerzung und EUR/m2 aus den
 * gewohnten Bloecken. Hier steckt keine eigene Preislogik.
 */
(function () {
  'use strict';

  var wurzel = document.querySelector('[data-tp-ml]');
  if (!wurzel) return;
  var api = window.TPMerkliste;
  var marke = document.querySelector('[data-tp-merkliste-karten]');
  var abschnittId = marke ? marke.getAttribute('data-tp-merkliste-karten') : '';
  var suchUrl = wurzel.getAttribute('data-search-url') || '/search';
  // Je Abruf hoechstens so viele IDs, wie sections/tp-zuletzt-angesehen.liquid
  // im Karten-Modus ausgibt (limit: 4). Mehr IDs je Abruf lieferten nur einen
  // Teil der Karten, und der Rest wuerde als "nicht mehr verkaeuflich" geloescht.
  var TEIL = 4;

  var el = {
    leer: wurzel.querySelector('[data-tp-ml-leer]'),
    meine: wurzel.querySelector('[data-tp-ml-meine]'),
    meineListe: wurzel.querySelector('[data-tp-ml-meine-liste]'),
    teilen: wurzel.querySelector('[data-tp-ml-teilen]'),
    status: wurzel.querySelector('[data-tp-ml-status]'),
    muster: wurzel.querySelector('[data-tp-ml-muster]'),
    musterListe: wurzel.querySelector('[data-tp-ml-muster-liste]'),
    geteilt: wurzel.querySelector('[data-tp-ml-geteilt]'),
    geteiltListe: wurzel.querySelector('[data-tp-ml-geteilt-liste]'),
    uebernehmen: wurzel.querySelector('[data-tp-ml-uebernehmen]'),
  };

  function geteilteIds() {
    var roh = new URLSearchParams(window.location.search).get('m') || '';
    return roh.split(',').filter(function (id, i, a) {
      return /^\d{4,20}$/.test(id) && a.indexOf(id) === i;
    }).slice(0, api.maximum);
  }

  // Fehlerstand je Aufruf: Ein spaeterer Abruf (etwa fuer die Muster) darf den
  // Fehler eines noch laufenden nicht zuruecksetzen - sonst wuerden intakte
  // Produkte als "nicht mehr verkaeuflich" geloescht.
  function karten(ids) {
    if (!abschnittId) return Promise.resolve({ lis: [], fehler: true });
    var fehler = false;
    var stuecke = [];
    for (var i = 0; i < ids.length; i += TEIL) stuecke.push(ids.slice(i, i + TEIL));
    return Promise.all(stuecke.map(function (stueck) {
      var url = new URL(suchUrl, window.location.origin);
      url.searchParams.set('q', stueck.map(function (id) { return 'id:' + id; }).join(' OR '));
      url.searchParams.set('type', 'product');
      url.searchParams.set('section_id', abschnittId);
      return fetch(url, { headers: { Accept: 'text/html' } })
        .then(function (antwort) { if (!antwort.ok) fehler = true; return antwort.ok ? antwort.text() : ''; })
        .catch(function () { fehler = true; return ''; });
    })).then(function (texte) {
      var nachId = {};
      texte.forEach(function (text) {
        var dok = new DOMParser().parseFromString(text, 'text/html');
        // Ohne Kartencontainer ist es keine leere Suche, sondern eine kaputte Antwort.
        if (!dok.querySelector('[data-tp-za-karten]')) fehler = true;
        dok.querySelectorAll('[data-tp-za-karten] > li[data-product-id]').forEach(function (li) {
          nachId[li.getAttribute('data-product-id')] = li;
        });
      });
      return { lis: ids.map(function (id) { return nachId[id]; }).filter(Boolean), fehler: fehler };
    });
  }

  function saeubern(li) {
    li.querySelectorAll('a[href]').forEach(function (a) {
      try {
        var u = new URL(a.getAttribute('href'), window.location.origin);
        ['_pos', '_sid', '_ss'].forEach(function (n) { u.searchParams.delete(n); });
        a.setAttribute('href', u.pathname + u.search + u.hash);
      } catch (e) { /* Link bleibt */ }
    });
  }

  // Gemerkte Variante und Mass: Die drei Produktlinks der Karte oeffnen genau
  // diese Auswahl, darunter steht das Mass. Kein Preis: Den rechnet nur der
  // Konfigurator, die Karte zeigt weiter ihren Ab-Preis.
  function auswahlZeigen(li, id) {
    var auswahl = new URLSearchParams(api.auswahl(id));
    if (!auswahl.toString()) return;
    li.querySelectorAll('a[href]').forEach(function (a) {
      if (!/^(productCardLink|cardGalleryLink|productTitleLink)$/.test(a.getAttribute('ref') || '')) return;
      var u = new URL(a.getAttribute('href'), window.location.origin);
      auswahl.forEach(function (wert, name) { u.searchParams.set(name, wert); });
      a.setAttribute('href', u.pathname + u.search + u.hash);
    });
    var breite = auswahl.get('breite');
    var laenge = auswahl.get('laenge');
    var rund = auswahl.get('form') === 'rund';
    if (!breite || (!laenge && !rund)) return; // andere Formen mit einem Mass: nur der Link
    var zeile = document.createElement('p');
    zeile.className = 'tp-ml__mass';
    zeile.textContent = 'Ihr Maß: ' + (rund ? 'Ø ' + breite : breite + ' × ' + laenge) + ' cm';
    li.appendChild(zeile);
  }

  // Laufnummer je Liste: Nur die Antwort auf den juengsten Abruf darf zeichnen
  // und loeschen, eine verspaetete aeltere wird verworfen.
  var laeufe = { p: 0, m: 0, g: 0 };

  function fuellen(liste, ids, art) {
    var lauf = ++laeufe[art];
    return karten(ids).then(function (r) {
      if (lauf !== laeufe[art]) return { n: 0, fehler: true, veraltet: true };
      // Waehrend des Abrufs entfernte Produkte nicht wieder anzeigen.
      var lis = art === 'p' ? r.lis.filter(function (li) { return api.hat(li.getAttribute('data-product-id')); }) : r.lis;
      var neu = lis.map(function (li) {
        saeubern(li);
        var id = li.getAttribute('data-product-id');
        if (art === 'p') auswahlZeigen(li, id);
        var knopf = document.createElement('button');
        knopf.type = 'button';
        knopf.className = 'tp-ml__weg';
        knopf.setAttribute('data-tp-ml-weg', id);
        knopf.setAttribute('data-art', art);
        knopf.textContent = 'Entfernen';
        li.appendChild(knopf);
        return li;
      });
      liste.replaceChildren.apply(liste, neu);
      return { n: neu.length, fehler: r.fehler };
    });
  }

  function zeigen(knoten, an) {
    if (knoten) knoten.hidden = !an;
  }

  var gerendertP = '';
  var gerendertM = '';

  function aufbauen() {
    var geteilt = geteilteIds();
    var meine = api.liste();
    var muster = api.muster();

    zeigen(el.geteilt, geteilt.length > 0);
    if (geteilt.length > 0 && el.geteiltListe && el.geteiltListe.getAttribute('data-ids') !== geteilt.join(',')) {
      el.geteiltListe.setAttribute('data-ids', geteilt.join(','));
      fuellen(el.geteiltListe, geteilt, 'g').then(function (r) {
        if (r.n === 0 && !r.veraltet) zeigen(el.geteilt, false);
      });
    }

    var schluesselP = meine.join(',');
    if (schluesselP !== gerendertP) {
      gerendertP = schluesselP;
      if (meine.length > 0) {
        fuellen(el.meineListe, meine, 'p').then(function (r) {
          // Nicht mehr verkaeufliche Produkte aus der Liste nehmen.
          if (r.n < meine.length && !r.fehler) {
            var vorhanden = [];
            el.meineListe.querySelectorAll('[data-product-id]').forEach(function (li) { vorhanden.push(li.getAttribute('data-product-id')); });
            meine.forEach(function (id) { if (vorhanden.indexOf(id) === -1 && api.hat(id)) api.entfernen(id, 'p'); });
          }
          zeigen(el.leer, api.liste().length === 0 && geteilt.length === 0);
        });
      } else {
        laeufe.p += 1;
        el.meineListe.replaceChildren();
      }
    }
    zeigen(el.meine, meine.length > 0);
    zeigen(el.leer, meine.length === 0 && muster.length === 0 && geteilt.length === 0);

    var schluesselM = muster.join(',');
    if (schluesselM !== gerendertM) {
      gerendertM = schluesselM;
      if (muster.length > 0) fuellen(el.musterListe, muster, 'm');
      else { laeufe.m += 1; el.musterListe.replaceChildren(); }
    }
    zeigen(el.muster, muster.length > 0);
  }

  function ansagen(text) {
    if (!el.status) return;
    el.status.textContent = text;
    window.setTimeout(function () { if (el.status.textContent === text) el.status.textContent = ''; }, 4000);
  }

  // Der entfernte Knopf verschwindet mit seiner Zeile; Fokus auf den naechsten
  // (sonst vorherigen) Entfernen-Knopf, ohne Eintraege auf die Ueberschrift.
  function fokusNachEntfernen(knopf) {
    var alle = Array.prototype.slice.call(wurzel.querySelectorAll('[data-tp-ml-weg]'));
    var i = alle.indexOf(knopf);
    var ziel = alle[i + 1] || alle[i - 1] || null;
    return function () {
      if (document.activeElement && document.activeElement !== document.body) return;
      var z = ziel && ziel.isConnected ? ziel : wurzel.querySelector('h1');
      if (!z) return;
      if (z.tagName === 'H1') z.setAttribute('tabindex', '-1');
      z.focus();
    };
  }

  wurzel.addEventListener('click', function (ereignis) {
    var weg = ereignis.target.closest('[data-tp-ml-weg]');
    if (weg) {
      var art = weg.getAttribute('data-art');
      var id = weg.getAttribute('data-tp-ml-weg');
      var li = weg.closest('li');
      var nachher = fokusNachEntfernen(weg);
      if (art === 'g') { if (li) li.remove(); nachher(); return; }
      api.entfernen(id, art);
      if (li) li.remove();
      nachher();
      ansagen('Entfernt');
      return;
    }
    if (ereignis.target.closest('[data-tp-ml-teilen]')) {
      var link = window.location.origin + window.location.pathname + '?m=' + api.liste().join(',');
      if (navigator.share) {
        navigator.share({ title: 'Meine Merkliste bei Teppich Paradies', url: link }).catch(function () {});
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(function () { ansagen('Link kopiert'); }, function () { ansagen(link); });
      } else {
        ansagen(link);
      }
      return;
    }
    if (ereignis.target.closest('[data-tp-ml-uebernehmen]')) {
      api.hinzufuegen(geteilteIds());
      window.history.replaceState(null, '', window.location.pathname);
      if (el.geteiltListe) el.geteiltListe.removeAttribute('data-ids');
      ansagen('Auf Ihre Merkliste übernommen');
      aufbauen();
    }
  });

  // Herz einer Karte ausgeschaltet: Karte aus der eigenen Liste nehmen.
  document.addEventListener('tp-merkliste:change', function () {
    el.meineListe.querySelectorAll('li[data-product-id]').forEach(function (li) {
      if (!api.hat(li.getAttribute('data-product-id'))) li.remove();
    });
    // Nur reine Entfernungen gelten als schon gezeichnet. Kam etwas hinzu
    // (Uebernehmen, anderer Tab), zeichnet aufbauen() die Liste neu.
    var neu = api.liste();
    var alt = gerendertP.split(',');
    if (neu.every(function (id) { return alt.indexOf(id) !== -1; })) gerendertP = neu.join(',');
    aufbauen();
  });

  // Muster, die im Warenkorb liegen, aber noch nicht gemerkt sind (anderer Weg ins Warenkorb).
  fetch('/cart.js', { headers: { Accept: 'application/json' } })
    .then(function (a) { return a.json(); })
    .then(function (warenkorb) {
      (warenkorb.items || []).slice().reverse().forEach(function (pos) {
        var id = pos.properties && pos.properties._Quellprodukt_ID;
        if (id && api.muster().indexOf(String(id)) === -1) api.musterMerken(id);
      });
    })
    .catch(function () {});

  aufbauen();
})();
