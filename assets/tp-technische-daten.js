/*
  Technische Daten auf der Produktseite: jede Angabe genau einmal (#3013).

  Zwei Quellen: die Tabelle im Produkttext (.pd-specs, vom Import) und der
  Block tp-produktinfo-tabelle (Metafelder). Der Block ist die gepflegte
  Quelle. Zeilen des Produkttexts wandern in die Blocktabelle:

  - Merkmal steht schon im Block (auch unter anderem Namen, z. B.
    "Verfuegbare Breiten" = "Rollenbreite", "Polmaterial" = "Material"):
    die Zeile entfaellt. Ist der Text nur ausfuehrlicher ("100 % Polyamid
    (PA 6)" statt "Polyamid"), ersetzt er den Wert im Block.
  - Merkmal fehlt im Block: die Zeile wird angehaengt. Steht dieselbe
    Bezeichnung im Produkttext zweimal, wird daraus eine Zeile.

  Reine Funktionen oben (Tests: qa/tests/tp-technische-daten.test.mjs), DOM unten.
*/
(function (root) {
  'use strict';

  // Bezeichnung im Produkttext -> Anfang der Bezeichnung im Block.
  var GLEICH = {
    'material': ['fasermaterial', 'material'],
    'polmaterial': ['fasermaterial', 'material'],
    'fasermaterial': ['fasermaterial', 'material'],
    'faser': ['fasermaterial', 'material'],
    'rückenausstattung': ['rücken'],
    'polhöhe': ['florhöhe'],
    'gesamtdicke': ['gesamthöhe'],
    'gesamtstärke': ['gesamthöhe'],
    'nutzungsklassen': ['nutzungsklasse'],
    'brandverhalten': ['brandklasse'],
    'trittschall': ['trittschallverbesserung'],
    'breite': ['rollenbreite'],
    'breiten': ['rollenbreite'],
    'verfügbare breite': ['rollenbreite'],
    'verfügbare breiten': ['rollenbreite'],
    'nennbreite': ['rollenbreite'],
    'rollenbreiten': ['rollenbreite'],
    'poleinsatzgewicht': ['poleneinsatzgewicht'],
    'poleinsatz': ['poleneinsatzgewicht'],
    'polgewicht': ['poleneinsatzgewicht']
  };

  function label(text) {
    return String(text == null ? '' : text).replace(/ /g, ' ').replace(/\s+/g, ' ').trim().replace(/:$/, '').toLowerCase();
  }

  // Werte vergleichbar machen: "ca. 6 mm" = "6 mm", "400 cm und 500 cm" =
  // "400 cm / 500 cm" = "400 cm, 500 cm", "Klasse 32" = "32",
  // "nicht geeignet" = "Nein", "geeignet" = "Ja".
  function norm(text) {
    return String(text == null ? '' : text).toLowerCase().replace(/ /g, ' ')
      .replace(/\bca\.?\s*/g, '').replace(/\bklasse\b/g, '')
      .replace(/\bnicht geeignet\b/g, 'nein').replace(/\bgeeignet\b/g, 'ja')
      .replace(/\bund\b/g, ',').replace(/\s*\/\s*/g, ',').replace(/\s*,\s*/g, ',')
      .replace(/\s+/g, ' ').trim();
  }

  function blockIndex(blockZeilen, specLabel) {
    var ziele = (GLEICH[specLabel] || []).concat([specLabel]);
    for (var z = 0; z < ziele.length; z++) {
      for (var i = 0; i < blockZeilen.length; i++) {
        if (label(blockZeilen[i].label).indexOf(ziele[z]) === 0) return i;
      }
    }
    return -1;
  }

  // blockZeilen / specZeilen: [{ label, wert }] in Seitenreihenfolge.
  // -> { ersetzen: [{ index, wert }], neu: [{ label, wert }] }
  function abgleich(blockZeilen, specZeilen) {
    var ersetzen = [];
    var neu = [];
    (specZeilen || []).forEach(function (s) {
      var l = label(s.label);
      var w = String(s.wert == null ? '' : s.wert).replace(/\s+/g, ' ').trim();
      if (!l || !w) return;
      var i = blockIndex(blockZeilen || [], l);
      if (i !== -1) {
        var nb = norm(blockZeilen[i].wert);
        var ns = norm(w);
        var schon = ersetzen.some(function (e) { return e.index === i; });
        if (!schon && nb && ns !== nb && ns.indexOf(nb) !== -1) ersetzen.push({ index: i, wert: w });
        return;
      }
      var da = neu.filter(function (n) { return label(n.label) === l; })[0];
      if (!da) { neu.push({ label: String(s.label).replace(/\s+/g, ' ').trim(), wert: w }); return; }
      var teile = da.wert.split(' · ').map(norm);
      if (teile.indexOf(norm(w)) === -1) da.wert += ' · ' + w;
    });
    return { ersetzen: ersetzen, neu: neu };
  }

  root.TPTechnischeDaten = { abgleich: abgleich, norm: norm };
})(typeof window !== 'undefined' ? window : globalThis);

// DOM-Anbindung - nur im Browser.
if (typeof document !== 'undefined') (function () {
  'use strict';

  function zellText(zelle) {
    var k = zelle.cloneNode(true);
    Array.prototype.forEach.call(k.querySelectorAll('details'), function (d) { d.remove(); });
    return k.textContent.replace(/\s+/g, ' ').trim();
  }

  function bereinigen() {
    var tab = document.querySelector('[data-tp-technische-daten] table');
    var specs = document.querySelectorAll('.pd-specs');
    if (!tab || !specs.length) return;
    var zeilen = Array.prototype.filter.call(tab.querySelectorAll('tr'), function (tr) {
      return tr.querySelector('th') && tr.querySelector('td');
    });
    var vorlage = zeilen[0];
    var specZeilen = [];
    Array.prototype.forEach.call(specs, function (sp) {
      Array.prototype.forEach.call(sp.querySelectorAll('tr'), function (tr) {
        var z = tr.querySelectorAll('th, td');
        if (z.length >= 2) specZeilen.push({ label: z[0].textContent, wert: z[1].textContent });
      });
    });
    // Ohne Blockzeile gibt es keine Vorlage: Produkttext unveraendert lassen.
    if (!vorlage) return;
    var plan = window.TPTechnischeDaten.abgleich(zeilen.map(function (tr) {
      return { label: tr.querySelector('th').textContent, wert: zellText(tr.querySelector('td')) };
    }), specZeilen);

    plan.ersetzen.forEach(function (e) {
      var td = zeilen[e.index].querySelector('td');
      Array.prototype.slice.call(td.childNodes).forEach(function (n) {
        if (!(n.nodeType === 1 && n.tagName === 'DETAILS')) td.removeChild(n);
      });
      td.insertBefore(document.createTextNode(e.wert), td.firstChild);
    });
    plan.neu.forEach(function (n) {
      var tr = vorlage.cloneNode(true);
      tr.querySelector('th').textContent = n.label;
      tr.querySelector('td').textContent = n.wert;
      tab.appendChild(tr);
    });
    Array.prototype.forEach.call(specs, function (sp) {
      var karte = sp.closest('.pd-card');
      (sp.closest('.rte-table-wrapper') || sp).remove();
      if (karte && karte.isConnected && !karte.textContent.trim()) karte.remove();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bereinigen);
  else bereinigen();
})();
