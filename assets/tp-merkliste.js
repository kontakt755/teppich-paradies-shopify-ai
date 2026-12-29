/**
 * Merkliste ohne Kundenkonto (Werkbank w-583).
 *
 * Speicher: nur der Browser (localStorage "tp-merkliste"), kein Server, kein
 * Tracking. Inhalt: {"p":[Produkt-IDs],"m":[Produkt-IDs bestellter Muster],
 * "a":{Produkt-ID: Auswahl}}. Die Auswahl (Variante, Mass) ist optional und
 * steht in der Form, in der der Konfigurator sie in die Adresse schreibt und
 * daraus liest (assets/tp-einfass-konfigurator.js, massUrlAktualisieren).
 * Ohne localStorage (privates Fenster) bleibt die Liste bis zum Neuladen im
 * Speicher dieser Seite - nichts geht kaputt.
 *
 * Dieses Skript laeuft auf jeder Seite und tut vier Dinge:
 *  1. Herz-Knoepfe (button[data-tp-merken]) schalten und zeigen den Stand.
 *  2. Den dezenten Zugang im Kopf (a[data-tp-merk-kopf]) erst zeigen, wenn
 *     etwas gemerkt ist.
 *  3. Muster erkennen: Der Musterkonfigurator legt per fetch('/cart/add.js')
 *     Positionen mit _Quellprodukt_ID ab; das Skript liest nur mit (Aufruf
 *     wird unveraendert durchgereicht) und merkt das Ursprungsprodukt.
 *  4. Fuer die Seite /pages/merkliste (assets/tp-merkliste-seite.js) stellt es
 *     window.TPMerkliste bereit.
 */
(function () {
  'use strict';

  var KEY = 'tp-merkliste';
  var MAX = 40;
  var speicher = { p: [], m: [], a: {} };

  function sauber(liste) {
    var aus = [];
    (Array.isArray(liste) ? liste : []).forEach(function (wert) {
      var id = String(wert);
      if (/^\d{4,20}$/.test(id) && aus.indexOf(id) === -1 && aus.length < MAX) aus.push(id);
    });
    return aus;
  }

  /** Nur Variante und gueltiges Mass aus einer Adresse, sonst ''. */
  function auswahlAus(suche) {
    var von = new URLSearchParams(typeof suche === 'string' ? suche : '');
    var nach = new URLSearchParams();
    var nimm = function (name, muster) {
      var wert = von.get(name) || '';
      if (muster.test(wert)) nach.set(name, wert);
      return nach.has(name);
    };
    nimm('variant', /^\d{4,20}$/);
    if (nimm('breite', /^\d{2,4}$/)) {
      nimm('laenge', /^\d{2,4}$/);
      nimm('form', /^[a-z-]{1,40}$/);
      nimm('radius', /^(10|20|30)$/);
      nimm('band', /^.{1,80}$/);
    }
    return nach.toString();
  }

  function auswahlSauber(roh, ids) {
    var aus = {};
    ids.forEach(function (id) {
      var wert = roh && typeof roh === 'object' ? auswahlAus(roh[id]) : '';
      if (wert) aus[id] = wert;
    });
    return aus;
  }

  function laden() {
    try {
      var roh = JSON.parse(window.localStorage.getItem(KEY) || '{}');
      var p = sauber(roh.p);
      speicher = { p: p, m: sauber(roh.m), a: auswahlSauber(roh.a, p) };
    } catch (e) {
      /* gesperrt oder kaputt: leere Liste im Speicher */
    }
  }

  function sichern() {
    speicher.a = auswahlSauber(speicher.a, speicher.p);
    try {
      window.localStorage.setItem(KEY, JSON.stringify(speicher));
    } catch (e) {
      /* gesperrt: bleibt im Speicher der Seite */
    }
  }

  function melden() {
    abgleichen();
    document.dispatchEvent(new CustomEvent('tp-merkliste:change', { detail: { p: speicher.p.slice(), m: speicher.m.slice() } }));
  }

  function hat(id) {
    return speicher.p.indexOf(String(id)) !== -1;
  }

  function umschalten(id, suche) {
    id = String(id);
    var pos = speicher.p.indexOf(id);
    if (pos === -1) {
      speicher.p.unshift(id);
      speicher.p = speicher.p.slice(0, MAX);
      speicher.a[id] = auswahlAus(suche);
    } else {
      speicher.p.splice(pos, 1);
    }
    sichern();
    melden();
    return pos === -1;
  }

  // Der Kunde stellt auf der Produktseite etwas um, das Produkt ist schon gemerkt
  // (hier oder vorher auf der Karte): die gemerkte Auswahl zieht mit. Verglichen
  // wird mit der Adresse vor der ersten Bedienung. Wer eine Seite nur oeffnet,
  // aendert nichts.
  var letzteAuswahl = null;
  ['pointerdown', 'keydown'].forEach(function (typ) {
    document.addEventListener(typ, function () {
      if (letzteAuswahl === null) letzteAuswahl = auswahlAus(window.location.search);
    }, true);
  });

  function auswahlNachfuehren() {
    var knopf = document.querySelector('button[data-tp-merken-auswahl]');
    if (!knopf || letzteAuswahl === null) return;
    var neu = auswahlAus(window.location.search);
    if (neu === letzteAuswahl) return;
    letzteAuswahl = neu;
    var id = knopf.getAttribute('data-tp-merken');
    if (!hat(id)) return;
    var ziel = new URLSearchParams(neu);
    // Gerade kein gueltiges Mass (Feld geleert, halb getippt): das gemerkte bleibt.
    if (!ziel.has('breite')) {
      ziel = new URLSearchParams(speicher.a[id] || '');
      var variante = new URLSearchParams(neu).get('variant');
      if (variante) ziel.set('variant', variante);
    }
    speicher.a[id] = ziel.toString();
    sichern();
  }
  // Beide Ereignisse kommen, wenn die Adresse schon stimmt. tp-ek:mass steigt nicht
  // auf, deshalb in der Fangphase.
  document.addEventListener('variant:update', auswahlNachfuehren);
  document.addEventListener('tp-ek:mass', auswahlNachfuehren, true);

  function entfernen(id, art) {
    var liste = art === 'm' ? speicher.m : speicher.p;
    var pos = liste.indexOf(String(id));
    if (pos !== -1) liste.splice(pos, 1);
    sichern();
    melden();
  }

  function hinzufuegen(ids) {
    sauber(ids).forEach(function (id) {
      if (speicher.p.indexOf(id) === -1) speicher.p.push(id);
    });
    speicher.p = speicher.p.slice(0, MAX);
    sichern();
    melden();
  }

  function musterMerken(id) {
    id = String(id);
    if (!/^\d{4,20}$/.test(id)) return;
    var pos = speicher.m.indexOf(id);
    if (pos !== -1) speicher.m.splice(pos, 1);
    speicher.m.unshift(id);
    speicher.m = speicher.m.slice(0, MAX);
    sichern();
    melden();
  }

  /** Alle Knoepfe und den Kopf-Zugang auf den Stand bringen. */
  function abgleichen() {
    var knoepfe = document.querySelectorAll('button[data-tp-merken]');
    for (var i = 0; i < knoepfe.length; i++) {
      var knopf = knoepfe[i];
      var an = hat(knopf.getAttribute('data-tp-merken'));
      if (knopf.getAttribute('aria-pressed') !== String(an)) knopf.setAttribute('aria-pressed', String(an));
      var text = knopf.querySelector('[data-tp-merken-text]');
      var neuText = an ? 'Gemerkt' : 'Merken';
      if (text && text.textContent !== neuText) text.textContent = neuText; // nur bei Aenderung, sonst loest der Observer sich selbst aus
    }
    var kopf = document.querySelectorAll('a[data-tp-merk-kopf]');
    for (var j = 0; j < kopf.length; j++) {
      var n = speicher.p.length;
      kopf[j].hidden = n === 0;
      var zahl = kopf[j].querySelector('[data-tp-merk-zahl]');
      var neuZahl = n > 0 ? String(n) : '';
      if (zahl && zahl.textContent !== neuZahl) zahl.textContent = neuZahl;
      kopf[j].setAttribute('aria-label', 'Merkliste, ' + n + (n === 1 ? ' Produkt' : ' Produkte'));
    }
  }

  document.addEventListener('click', function (ereignis) {
    var knopf = ereignis.target && ereignis.target.closest ? ereignis.target.closest('button[data-tp-merken]') : null;
    if (!knopf) return;
    // Der Knopf liegt auf der Karte: nicht dem Kartenlink folgen.
    ereignis.preventDefault();
    ereignis.stopPropagation();
    // Nur der Knopf der Produktseite: Dort gehoert die Adresse zu diesem Produkt.
    var suche = knopf.getAttribute('data-tp-merken-auswahl') === null ? '' : window.location.search;
    var an = umschalten(knopf.getAttribute('data-tp-merken'), suche);
    var live = document.getElementById('tp-merken-live');
    if (live) live.textContent = an ? 'Zur Merkliste hinzugefügt' : 'Von der Merkliste entfernt';
  });

  // Karten, die per Filter oder "mehr laden" nachkommen.
  var wartet = false;
  new MutationObserver(function () {
    if (wartet) return;
    wartet = true;
    window.setTimeout(function () {
      wartet = false;
      abgleichen();
    }, 120);
  }).observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener('storage', function (ereignis) {
    if (ereignis.key === KEY) {
      laden();
      melden();
    }
  });

  // Muster: nur mitlesen, Aufruf unveraendert weitergeben.
  if (window.fetch) {
    var original = window.fetch;
    window.fetch = function (ziel, optionen) {
      var ids = [];
      try {
        var url = typeof ziel === 'string' ? ziel : ziel && ziel.url;
        if (url && /\/cart\/add/.test(url) && optionen && typeof optionen.body === 'string') {
          var daten = JSON.parse(optionen.body);
          (daten.items || []).forEach(function (position) {
            var id = position && position.properties && position.properties._Quellprodukt_ID;
            if (id) ids.push(id);
          });
        }
      } catch (e) {
        /* nie den Warenkorb stoeren */
      }
      var antwort = original.apply(this, arguments);
      // Erst merken, wenn der Warenkorb das Muster angenommen hat. Seitenzweig:
      // Das Ergebnis fuer den Aufrufer bleibt dasselbe Promise; er laeuft vor
      // dessen then und ist damit vor einer Weiterleitung gespeichert.
      if (ids.length && antwort && typeof antwort.then === 'function') {
        antwort.then(function (r) {
          if (r && r.ok) ids.forEach(function (id) { try { musterMerken(id); } catch (e) { /* nie den Warenkorb stoeren */ } });
        }, function () { /* Fehler meldet der Aufrufer */ });
      }
      return antwort;
    };
  }

  laden();
  window.TPMerkliste = {
    liste: function () { return speicher.p.slice(); },
    muster: function () { return speicher.m.slice(); },
    auswahl: function (id) { return speicher.a[String(id)] || ''; },
    hat: hat,
    umschalten: umschalten,
    entfernen: entfernen,
    hinzufuegen: hinzufuegen,
    musterMerken: musterMerken,
    abgleichen: abgleichen,
    maximum: MAX,
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', abgleichen);
  else abgleichen();
})();
