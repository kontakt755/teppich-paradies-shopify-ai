/*
  "Auswahl teilen" im Masskonfigurator (w-586, snippets/tp-mass-teilen.liquid).

  Der Konfigurator haelt Farbe, Mass, Form, Eckradius und Band schon in der
  Adresse (assets/tp-einfass-konfigurator.js, massUrlAktualisieren) und liest sie
  beim Oeffnen wieder ein (massAusUrl). Hier wird daraus nur der Link gebaut:
  ausschliesslich diese Parameter, keine Werbe- oder Vorschau-Kennungen.
  Muss VOR tp-einfass-konfigurator.js geladen werden, sonst fehlt das erste
  Ereignis "tp-ek:mass" (Mass kam schon aus der Adresse).
*/
(function () {
  var FELDER = ['variant', 'breite', 'laenge', 'form', 'radius', 'band', 'masse'];

  function teilenLink(adresse) {
    var von = new URL(adresse);
    var ziel = new URL(von.pathname, von.origin);
    FELDER.forEach(function (feld) {
      var wert = von.searchParams.get(feld);
      if (wert) ziel.searchParams.set(feld, wert);
    });
    return ziel.toString();
  }

  function init(root) {
    var knopf = root.querySelector('[data-mass-teilen]');
    var status = root.querySelector('[data-mass-teilen-status]');
    if (!knopf || !status || knopf.getAttribute('data-bereit')) return;
    knopf.setAttribute('data-bereit', '1');

    function melden(text) { status.textContent = text; status.hidden = !text; }

    function kopieren(link) {
      function zeigen() { melden('Link zum Kopieren: ' + link); }
      if (!navigator.clipboard || !navigator.clipboard.writeText) { zeigen(); return; }
      navigator.clipboard.writeText(link).then(function () { melden('Link kopiert'); }, zeigen);
    }

    // Nur mit gueltigem Mass, und nur wenn es wirklich in der Adresse steht
    // (im Schnellkauf auf einer Kategorieseite schreibt der Konfigurator sie nicht).
    root.addEventListener('tp-ek:mass', function (e) {
      knopf.hidden = !(e.detail && new URLSearchParams(window.location.search).get('breite'));
      melden('');
    });

    knopf.addEventListener('click', function () {
      var link = teilenLink(window.location.href);
      melden('');
      if (!navigator.share) { kopieren(link); return; }
      navigator.share({ title: knopf.getAttribute('data-titel') || document.title, url: link }).catch(function (fehler) {
        // Selbst abgebrochen ist kein Fehler.
        if (!fehler || fehler.name !== 'AbortError') kopieren(link);
      });
    });
  }

  function alle() { document.querySelectorAll('[data-tp-ek]').forEach(init); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', alle);
  alle();
  document.addEventListener('shopify:block:select', alle);
  document.addEventListener('shopify:section:load', alle);
})();
