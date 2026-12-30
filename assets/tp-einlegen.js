/*
 * Einlegen ohne Doppelkauf fuer die Rechner mit eigenem /cart/add.js (Laengenzuschnitt,
 * Einfass-Konfigurator, Rollenware, Unterlage zum Mass, Pakete, Wunschmass-Teppich, Muster).
 *
 * Bricht das Netz ab, laeuft die Frist ab oder meldet der Shop 5xx, kann der Artikel
 * trotzdem im Warenkorb liegen. Bis 29.12.2026 bot der Knopf dann "erneut versuchen" an
 * und sendete blind noch einmal. Jetzt gilt der echte Warenkorb: gleich nach dem Fehler
 * und noch einmal vor jedem weiteren Senden derselben Zeilen (die Speicherung kann
 * nachziehen). Eine klare Ablehnung (4xx) geht unveraendert zurueck.
 *
 * TPEinlegen(koerper, legen, vorher) -> Promise<Response>
 *   koerper  Inhalt von /cart/add.js, eine Zeile oder { items }
 *   legen    sendet und gibt die Antwort zurueck; bekommt das Signal mit der Frist
 *   vorher   0, wenn vor dem Senden nichts davon im Warenkorb lag; sonst weglassen
 * Liegt es schon dort, kommt eine Erfolgsantwort zurueck, ohne dass gesendet wurde.
 * Sonst scheitert es wie bisher, oder mit err.knopf (Knopftext) und err.grund (Hinweis).
 *
 * TPEinlegen.ungeklaert(koerper): Ist ein Versuch mit diesen Zeilen noch offen? Dann klaert ihn
 * der naechste Klick; eine eigene Rueckfrage des Rechners ("liegt schon im Warenkorb") kommt
 * erst danach. Sonst gaelte die bewusste zweite Bestellung als der alte Versuch.
 */
(function (global) {
  'use strict';
  if (global.TPEinlegen) return;

  var FRIST_MS = 20000; // wie assets/product-form.js
  var NACHSEHEN_MS = 8000;

  /** Ungewisse Versuche dieser Seite, je Zeileninhalt: { gruppen, vorher, gesehen } */
  var offen = {};

  function zeilen(koerper) { return koerper.items || [koerper]; }
  function gruppe(koerper) { return (zeilen(koerper)[0].properties || {})._Gruppe || ''; }
  function frist(ms) { return global.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined; }

  // Variante und Angaben einer Zeile. _Gruppe zaehlt nicht: Sie ist bei jedem Klick neu.
  // Leere Angaben auch nicht, der Warenkorb muss sie nicht zurueckgeben.
  function inhalt(id, properties) {
    var p = properties || {};
    return JSON.stringify([String(id)].concat(Object.keys(p).filter(function (k) { return k !== '_Gruppe' && p[k] !== '' && p[k] != null; }).sort()
      .map(function (k) { return [k, String(p[k])]; })));
  }
  function schluessel(koerper) {
    return zeilen(koerper).map(function (z) { return z.quantity + 'x' + inhalt(z.id, z.properties); }).join('|');
  }

  function fehler(knopf, grund) {
    var err = new Error('add');
    err.knopf = knopf;
    err.grund = grund;
    return err;
  }

  // Zeilen aus dem Warenkorb, wenn der ungewisse Versuch dort liegt, sonst null. Mit _Gruppe
  // ist das eindeutig. Ohne sie legt Shopify gleiche Zeilen zusammen: Dann entscheidet die Menge
  // von vorher; ist sie unbekannt, sieht der Kunde nach und der naechste Klick sendet.
  function nachsehen(koerper, key) {
    return fetch('/cart.js', { headers: { Accept: 'application/json' }, cache: 'no-store', signal: frist(NACHSEHEN_MS) })
      .then(function (r) { if (!r.ok) throw new Error('cart'); return r.json(); })
      .then(function (korb) { return korb.items || []; })
      .catch(function () {
        throw fehler('Bitte erneut versuchen', 'Der Shop antwortet gerade nicht. Beim nächsten Versuch sehen wir zuerst nach, ob der Artikel schon im Warenkorb liegt.');
      })
      .then(function (items) {
        var versuch = offen[key];
        var da;
        if (versuch.gruppen.length) {
          da = items.filter(function (it) { return versuch.gruppen.indexOf((it.properties || {})._Gruppe) !== -1; });
        } else {
          // Shopify speichert alle Zeilen eines Aufrufs oder keine: Fehlt eine, fehlen alle.
          var gesendet = zeilen(koerper);
          var mengen = gesendet.map(function () { return 0; });
          da = items.filter(function (it) {
            var i = gesendet.findIndex(function (z) { return inhalt(it.variant_id, it.properties) === inhalt(z.id, z.properties); });
            if (i !== -1) mengen[i] += it.quantity;
            return i !== -1;
          });
          var reicht = function (vorher) {
            return gesendet.every(function (z, i) { return mengen[i] >= (vorher ? vorher[i] : 0) + z.quantity; });
          };
          if (!reicht()) { versuch.vorher = mengen; return null; }
          if (versuch.vorher && !reicht(versuch.vorher)) return null;
        }
        if (!da.length) return null;
        delete offen[key];
        if (versuch.gesehen || !(versuch.gruppen.length || versuch.vorher)) {
          throw fehler('Bitte Warenkorb prüfen', 'Dieser Artikel liegt im Warenkorb. Bitte prüfen Sie dort die Menge. Brauchen Sie ihn noch einmal, tippen Sie erneut auf den Knopf.');
        }
        return da;
      });
  }

  // Wie #netzfehlerMelden in product-form.js: Der Warenkorb holt seinen Stand neu.
  function melden(err) {
    document.dispatchEvent(new CustomEvent('cart:error', { bubbles: true, detail: { sourceId: 'tp-einlegen', data: {} } }));
    throw err;
  }

  // Hat der Kunde den Warenkorb inzwischen angesehen, kann der naechste Klick eine bewusste
  // zweite Bestellung sein: dann fragen statt bestaetigen.
  function gesehen() { Object.keys(offen).forEach(function (key) { offen[key].gesehen = true; }); }
  document.addEventListener('dialog:open', function (e) {
    if (e.target && e.target.querySelector && e.target.querySelector('cart-items-component')) gesehen();
  }, true);
  global.addEventListener('pageshow', function (e) { if (e.persisted) gesehen(); });

  function erfolg(daten) { return { ok: true, status: 200, json: function () { return Promise.resolve(daten); } }; }

  global.TPEinlegen = function (koerper, legen, vorher) {
    var key = schluessel(koerper);

    function ungewiss(weiter) {
      var versuch = offen[key] = offen[key] || { gruppen: [], vorher: vorher === 0 && zeilen(koerper).map(function () { return 0; }) };
      if (gruppe(koerper)) versuch.gruppen.push(gruppe(koerper));
      return nachsehen(koerper, key).then(function (da) {
        if (da) return erfolg({ items: da });
        return weiter();
      }).catch(melden);
    }

    return (offen[key] ? nachsehen(koerper, key).catch(melden) : Promise.resolve(null)).then(function (da) {
      if (da) return erfolg({ items: da });
      return legen(frist(FRIST_MS)).then(function (r) {
        if (r.status >= 500) throw new Error('add');
        if (!r.ok) return r;
        return r.json().then(erfolg);
      }).then(function (r) {
        if (r.ok) delete offen[key];
        return r;
      }, function (err) {
        return ungewiss(function () { throw err; });
      });
    });
  };
  global.TPEinlegen.ungeklaert = function (koerper) { return !!offen[schluessel(koerper)]; };
})(window);
