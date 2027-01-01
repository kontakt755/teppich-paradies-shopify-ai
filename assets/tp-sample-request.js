(function () {
  var params = new URLSearchParams(window.location.search);
  var root = document.querySelector('[data-tp-sample-request]');
  if (!root) return;

  var isSample = params.get('thema') === 'muster';
  var needsSampleProduct = params.get('thema') === 'musteranfrage' && !(params.get('produkt') || '').trim();
  if (isSample) {
    root.setAttribute('data-mode', 'sample');
  } else {
    anfrageVorbelegen(params);
  }
  // Auch eine unverbindliche allgemeine Musteranfrage braucht einen Belag.
  // Nur die Produktwahl zeigen; Versandadresse und Selbstbedienung bleiben
  // ausschliesslich dem bestehenden Mustermodus vorbehalten.
  if (needsSampleProduct) root.setAttribute('data-needs-product', 'true');
  var produktwahl = isSample || needsSampleProduct ? produktwahlEinrichten() : null;

  // Nach dem Absenden laedt Shopify die Seite neu. Den sichtbaren Ergebnistext
  // fokussieren, damit Fehler und Erfolg auch per Tastatur erreichbar sind.
  var result = root.querySelector('.tp-form-error');
  if (!result) result = root.querySelector(isSample ? '.tp-success--sample' : '.tp-success--generic');
  if (result) result.focus();
  // Jede Anfrage mit Thema (Reklamation, Verlegung, Angebot ...) springt zum
  // Formular: am Handy steht es rund 1.100 px unter Telefon und Zeiten.
  else if (!isSample && params.get('thema')) anfrageFokussieren();

  // Doppeltes Tippen schickte zwei gleiche Nachrichten (wie sections/tp-start-kontakt).
  // Shopifys Spamschutz haelt jedes Absenden an. Ist er schon am Formular, sendet
  // er selbst nach: Dann bleibt die Sperre, und stopImmediatePropagation haelt den
  // zweiten Klick auch von ihm fern. Laedt er noch, wurde nichts gesendet: Sperre auf.
  // Spaetestens nach 15 Sekunden geht es wieder, sonst waere der Knopf nach einem
  // abgebrochenen Laden bis zum Neuladen tot.
  var kontaktformular = root.querySelector('form.contact-form');
  if (kontaktformular) {
    var sperre = null;
    var freigeben = function () { clearTimeout(sperre); sperre = null; };
    kontaktformular.addEventListener('submit', function (event) {
      if (sperre) { event.preventDefault(); event.stopImmediatePropagation(); return; }
      if (event.defaultPrevented) return;
      var sendetNach = kontaktformular.hasAttribute('data-hcaptcha-bound');
      sperre = setTimeout(freigeben, 15000);
      setTimeout(function () { if (event.defaultPrevented && !sendetNach) freigeben(); }, 0);
    }, true);
    window.addEventListener('pageshow', function (event) { if (event.persisted) freigeben(); });
  }

  if (!isSample) return;

  // Nachricht ist bei einer Musteranfrage optional, bei der normalen
  // Kontaktanfrage bleibt sie Pflichtfeld (siehe data-message-field im
  // Standard-Markup, das unveraendert required bleibt ohne diesen Modus).
  var messageField = root.querySelector('[data-message-field]');
  if (messageField) messageField.required = false;

  var streetInput = root.querySelector('input[name="contact[Straße und Hausnummer]"]');
  var zipInput = root.querySelector('input[name="contact[PLZ]"]');
  var cityInput = root.querySelector('input[name="contact[Ort]"]');
  if (streetInput) streetInput.required = true;
  if (zipInput) zipInput.required = true;
  if (cityInput) cityInput.required = true;

  function setHiddenField(name, value) {
    var input = root.querySelector('[data-tp-hidden-field="' + name + '"]');
    if (input) input.value = value;
  }

  function anfrageFokussieren() {
    if (window.location.hash) return;
    var navigation = window.performance && typeof window.performance.getEntriesByType === 'function' && window.performance.getEntriesByType('navigation')[0];
    if (!navigation || navigation.type !== 'navigate') return;
    var hinweis = root.querySelector('[data-tp-anfrage-hinweis]');
    if (!hinweis || hinweis.hidden || !hinweis.textContent.trim() || hinweis.hasAttribute('data-tp-fokus-erledigt')) return;
    hinweis.setAttribute('data-tp-fokus-erledigt', '');

    var unterbrochen = false;
    var ereignisse = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    function unterbrechen() { unterbrochen = true; }
    ereignisse.forEach(function (name) {
      document.addEventListener(name, unterbrechen, { capture: true, passive: true });
    });

    window.requestAnimationFrame(function () {
      ereignisse.forEach(function (name) {
        document.removeEventListener(name, unterbrechen, true);
      });
      if (unterbrochen || window.location.hash || window.scrollX || window.scrollY) return;
      var aktiv = document.activeElement;
      if (aktiv && aktiv !== document.body && aktiv !== document.documentElement) return;
      if (!hinweis.isConnected || hinweis.hidden) return;
      hinweis.focus({ preventScroll: true });
      if (document.activeElement === hinweis) hinweis.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
  }

  setHiddenField('Betreff', 'Kostenlose Musteranfrage');

  var handle = params.get('produkt');
  if (!handle) return;

  fetch('/products/' + encodeURIComponent(handle) + '.js', { headers: { Accept: 'application/json' } })
    .then(function (response) {
      return response.ok ? response.json() : null;
    })
    .then(function (product) {
      if (!product) return;
      // Hat der Kunde inzwischen selbst etwas anderes eingetippt, gilt das.
      if (produktwahl && produktwahl.andereEingabe(product)) return;

      var introText = root.querySelector('[data-tp-intro]');
      if (introText) {
        introText.textContent = 'Wir senden Ihnen gerne ein Muster von ' + product.title + '.';
      }

      var nameEl = root.querySelector('[data-tp-product-name]');
      if (nameEl) nameEl.textContent = product.title;

      var imgEl = root.querySelector('[data-tp-product-image]');
      if (imgEl && product.featured_image) {
        imgEl.src = product.featured_image + (String(product.featured_image).indexOf('?') > -1 ? '&' : '?') + 'width=160';
        imgEl.alt = product.title;
        imgEl.hidden = false;
        imgEl.style.display = 'block';
      }

      setHiddenField('Produkt', product.title);
      setHiddenField('Produkt-Handle', product.handle);
      setHiddenField('Produkt-Link', window.location.origin + '/products/' + product.handle);
      if (produktwahl) produktwahl.uebernehmen(product);
    })
    .catch(function () {
      /* Produktdaten optional - Musteranfrage funktioniert auch ohne */
    });

  // Pflichtfeld "Produkt und Dekor" (Audit 13.10.2026): Ohne ?produkt= kam die
  // Musteranfrage bis dahin ohne Belag an - Name und Adresse waren Pflicht, der
  // Boden nicht. Das sichtbare Feld hat keinen name; sein Text landet in
  // contact[Produkt]. Wer aus der Vorschlagsliste (Shopify Predictive Search)
  // waehlt, belegt zusaetzlich Produkt-Handle und Produkt-Link - dieselben
  // Felder wie der Weg mit ?produkt=. Hat das Produkt einen Musterweg im
  // Konfigurator, steht der direkte Link darunter.
  function produktwahlEinrichten() {
    var box = root.querySelector('[data-tp-produktwahl]');
    var feld = box && box.querySelector('[data-tp-produktwahl-feld]');
    var liste = box && box.querySelector('[data-tp-produktwahl-liste]');
    if (!feld || !liste) return null;
    var direkt = box.querySelector('[data-tp-produktwahl-direkt]');
    var direktLink = box.querySelector('[data-tp-produktwahl-direkt-link]');

    feld.required = true;
    var gewaehlt = null;
    var timer = null;
    var anfrage = 0;

    // Beendet auch wartende und laufende Suchen: eine spaete Antwort oeffnete
    // die Liste sonst nach Auswahl, Escape oder Klick daneben wieder.
    function zuklappen() {
      clearTimeout(timer);
      anfrage++;
      liste.hidden = true;
      liste.innerHTML = '';
      feld.setAttribute('aria-expanded', 'false');
    }

    function direktZeigen(product) {
      if (!direkt || !direktLink) return;
      var ok = product && hatMusterweg(product);
      if (ok) direktLink.href = '/pages/muster?produkt=' + encodeURIComponent(product.handle);
      direkt.hidden = !ok;
    }

    function uebernehmen(product) {
      gewaehlt = product;
      feld.value = product.title;
      feld.setCustomValidity('');
      setHiddenField('Produkt', product.title);
      setHiddenField('Produkt-Handle', product.handle);
      setHiddenField('Produkt-Link', window.location.origin + '/products/' + product.handle);
      zuklappen();
      direktZeigen(product);
    }

    function zeigen(produkte) {
      liste.innerHTML = '';
      produkte.forEach(function (product) {
        var li = document.createElement('li');
        li.setAttribute('role', 'presentation');
        var knopf = document.createElement('button');
        knopf.type = 'button';
        knopf.className = 'tp-produktwahl__option';
        knopf.setAttribute('role', 'option');
        var bild = (product.featured_image && product.featured_image.url) || product.image;
        if (bild) {
          var img = document.createElement('img');
          img.src = bild + (bild.indexOf('?') === -1 ? '?' : '&') + 'width=80';
          img.alt = '';
          img.width = 40;
          img.height = 40;
          img.loading = 'lazy';
          knopf.appendChild(img);
        }
        var text = document.createElement('span');
        text.textContent = product.title;
        knopf.appendChild(text);
        knopf.addEventListener('click', function () {
          uebernehmen(product);
          feld.focus();
        });
        li.appendChild(knopf);
        liste.appendChild(li);
      });
      var offen = produkte.length > 0;
      liste.hidden = !offen;
      feld.setAttribute('aria-expanded', offen ? 'true' : 'false');
    }

    function suchen(q) {
      var nr = ++anfrage;
      var url = '/search/suggest.json?q=' + encodeURIComponent(q) +
        '&resources[type]=product&resources[limit]=10&resources[options][unavailable_products]=last';
      fetch(url, { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (daten) {
          if (nr !== anfrage) return;
          var produkte = (daten && daten.resources && daten.resources.results && daten.resources.results.products) || [];
          zeigen(produkte.filter(function (product) { return needsSampleProduct || hatMusterweg(product); }).slice(0, 6));
        })
        .catch(function () { if (nr === anfrage) zuklappen(); });
    }

    feld.addEventListener('input', function () {
      var text = feld.value.trim();
      feld.setCustomValidity(text.length >= 3 ? '' : 'Bitte nennen Sie Produkt und Dekor (mindestens 3 Zeichen).');
      // Freitext gilt immer; Handle/Link nur, solange der Text zur Auswahl passt.
      setHiddenField('Produkt', text);
      if (gewaehlt && text !== gewaehlt.title) {
        gewaehlt = null;
        setHiddenField('Produkt-Handle', '');
        setHiddenField('Produkt-Link', '');
        direktZeigen(null);
      }
      clearTimeout(timer);
      if (text.length < 2) { zuklappen(); return; }
      timer = setTimeout(function () { suchen(text); }, 250);
    });

    feld.addEventListener('keydown', function (event) {
      // Tab verlaesst das Feld: ohne Zuklappen fuehrte er erst durch alle Vorschlaege.
      if (event.key === 'Escape' || event.key === 'Tab') zuklappen();
      if (event.key === 'ArrowDown' && !liste.hidden) {
        var erster = liste.querySelector('button');
        if (erster) { event.preventDefault(); erster.focus(); }
      }
    });

    liste.addEventListener('keydown', function (event) {
      var knoepfe = Array.prototype.slice.call(liste.querySelectorAll('button'));
      var i = knoepfe.indexOf(document.activeElement);
      if (event.key === 'ArrowDown' && i < knoepfe.length - 1) { event.preventDefault(); knoepfe[i + 1].focus(); }
      if (event.key === 'ArrowUp') { event.preventDefault(); (i > 0 ? knoepfe[i - 1] : feld).focus(); }
      // Bei Tab geht der Browser danach vom Feld aus weiter.
      if (event.key === 'Escape' || event.key === 'Tab') { feld.focus(); zuklappen(); }
    });

    document.addEventListener('click', function (event) {
      if (!box.contains(event.target)) zuklappen();
    });

    var form = feld.form;
    if (form) {
      form.addEventListener('submit', function () {
        setHiddenField('Produkt', feld.value.trim());
      });
    }

    function andereEingabe(product) {
      var text = feld.value.trim();
      return text !== '' && text !== product.title;
    }

    return { uebernehmen: uebernehmen, andereEingabe: andereEingabe };
  }

  // Dieselbe Regel wie snippets/tp-musteroption und canSample in
  // assets/tp-sample-checkout-core.js (qa/tests/muster-produktwahl.test.mjs
  // prueft den Gleichlauf): Laminat, Parkett, Kork, Zubehoer und ohne-muster
  // haben keinen kostenlosen Musterweg.
  function hatMusterweg(product) {
    var typ = String(product.type || '').trim().toLowerCase();
    if (['laminat', 'parkett', 'kork'].indexOf(typ) !== -1) return false;
    var tags = Array.isArray(product.tags) ? product.tags : String(product.tags || '').split(',');
    return !tags.some(function (tag) {
      var name = String(tag || '').trim().toLowerCase();
      return name === 'zubehoer' || name === 'ohne-muster';
    });
  }

  // Anfragen von der Produktseite (#163): Verlegung, Angebot, Beratungstermin.
  // Reklamation (w-182) kommt von /pages/reklamation.
  // Bis 2026-09-27 kam ?produkt= hier an und wurde ignoriert - die Anfrage
  // erreichte uns ohne Produkt und ohne Betreff.
  function anfrageVorbelegen(params) {
    // musteranfrage: Laminat, Parkett, Kork (Muster kostenlos, aber nur auf
    // Anfrage, siehe blocks/tp-muster-cta) - Anfrage statt Musterkonfigurator.
    var themen = {
      verlegung: 'Verlegeanfrage',
      angebot: 'Angebotsanfrage',
      beratung: 'Beratungstermin',
      musteranfrage: 'Musteranfrage',
      maler: 'Maleranfrage',
      // Knopf "Anfrage" der Kontaktleiste am Handy: Betreff setzen und zum
      // Formular springen, die Nachricht schreibt der Kunde selbst.
      anfrage: 'Allgemeine Anfrage',
      reklamation: 'Reklamation'
    };
    var thema = params.get('thema');
    var betreff = themen[thema];
    var produkt = params.get('produkt');
    if (!betreff && !produkt) return;

    var root = document.querySelector('[data-tp-sample-request]');
    if (!root) return;

    function feld(name, value) {
      var input = root.querySelector('[data-tp-hidden-field="' + name + '"]');
      if (input && value) input.value = value;
    }

    feld('Betreff', betreff || 'Anfrage zum Produkt');
    feld('Produkt', produkt);
    // Verlegung und Angebot brauchen den Ort (Einzugsgebiet): PLZ einblenden,
    // freiwillig; das Telefonfeld ist immer sichtbar
    // (Rundgang 26.10.2026; ob die PLZ Pflicht wird, entscheidet der Inhaber).
    if (thema === 'verlegung' || thema === 'angebot' || thema === 'maler') root.setAttribute('data-anfrage-felder', '');
    // Reklamation: Feld Bestellnummer zeigen und freischalten. Freiwillig,
    // weil die Hinweise keine Voraussetzung fuer die Reklamation sind.
    if (thema === 'reklamation') {
      root.setAttribute('data-reklamation', '');
      var bestellnummer = root.querySelector('input[name="contact[Bestellnummer]"]');
      if (bestellnummer) bestellnummer.disabled = false;
    }
    var handle = params.get('handle');
    if (handle && /^[a-z0-9-]+$/.test(handle)) {
      feld('Produkt-Handle', handle);
      feld('Produkt-Link', window.location.origin + '/products/' + handle);
    }

    var hinweis = root.querySelector('[data-tp-anfrage-hinweis]');
    if (hinweis) {
      hinweis.textContent = (betreff || 'Anfrage') + (produkt ? ': ' + produkt : '');
      hinweis.hidden = false;
    }

    // Nachricht nur vorbelegen, wenn sie leer ist (nach einem Fehler steht
    // dort bereits der Text des Kunden).
    var nachricht = root.querySelector('[data-message-field]');
    if (nachricht && !nachricht.value && thema === 'reklamation') {
      nachricht.value = ['Ich möchte eine Reklamation melden.', 'Was ist nicht in Ordnung: ', 'Betroffene Ware und Maße: '].join('\n');
    } else if (nachricht && !nachricht.value && thema !== 'anfrage') {
      var zeilen = [];
      if (thema === 'angebot') zeilen.push('Bitte senden Sie mir ein Angebot' + (produkt ? ' für ' + produkt : '') + '.');
      else if (thema === 'beratung') zeilen.push('Ich möchte einen Beratungstermin vereinbaren' + (produkt ? ' zu ' + produkt : '') + '.');
      else if (thema === 'verlegung') zeilen.push('Ich interessiere mich für die Verlegung' + (produkt ? ' von ' + produkt : '') + '.');
      else if (thema === 'maler') zeilen.push('Ich interessiere mich für Malerarbeiten (Wände streichen, Boden und Wand aus einer Hand).');
      else if (thema === 'musteranfrage') zeilen.push('Ich interessiere mich für ein Muster' + (produkt ? ' von ' + produkt : '') + '. Bitte melden Sie sich zur Abstimmung.');
      var variante = params.get('variante');
      if (variante) zeilen.push('Variante: ' + variante);
      var breite = params.get('breite');
      var laenge = params.get('laenge_cm');
      if (breite || laenge) zeilen.push('Maße: ' + [breite ? 'Breite ' + breite : '', laenge ? 'Länge ' + laenge + ' cm' : ''].filter(Boolean).join(', '));
      var zuschnitt = params.get('zuschnitt');
      if (zuschnitt) zeilen.push('Zuschnitt: ' + zuschnitt);
      var raum = params.get('raum');
      if (raum) zeilen.push('Raum: ' + raum);
      zeilen.push('Fläche / Raum: ');
      nachricht.value = zeilen.join('\n');
    }
  }
})();
