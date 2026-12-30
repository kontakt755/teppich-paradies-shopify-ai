import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Originale Finder-Methoden mit synthetischen Daten ausfuehren (wie in
// finder-raummass-uebergabe.test.mjs); nichts wird verschickt.
const require = createRequire(import.meta.url);
require('../../assets/tp-rollware-art.js');
require('../../assets/tp-raummass.js');
require('../../assets/tp-boden-finder.js');
const finder = globalThis.TPBodenFinder.logik;
const source = readFileSync(new URL('../../assets/tp-boden-finder.js', import.meta.url), 'utf8');

const warten = () => new Promise(r => setImmediate(r));

function umgebung(holen) {
  const context = vm.createContext({ ...finder, holen, stufeText: n => n + ' €/m²' });
  return name => vm.runInContext(`(${source.match(new RegExp(`Finder\\.prototype\\.${name} = (function \\([^)]*\\) \\{[\\s\\S]*?\\n  \\});`))[1]})`, context);
}

function offen() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

function elemente() {
  const cache = {};
  return sel => {
    if (!cache[sel]) cache[sel] = { textContent: '', hidden: false, setAttribute() {}, removeAttribute() {}, before() {}, after() {} };
    return cache[sel];
  };
}

const antwort = (titel) => ({
  anzahl: 1,
  produkte: [{ handle: titel, titel, auslauf: false }],
  karten: { [titel]: {} }
});

test('zeigeErgebnis: spaete Antwort zu einer frueheren Auswahl ueberschreibt die aktuellen Vorschlaege nicht', async () => {
  const anfragen = [];
  const methode = umgebung(url => {
    const d = offen();
    anfragen.push({ url, ...d });
    return d.promise;
  });
  let budget = 30;
  const q = elemente();
  const self = {
    s: { art: { url: '/collections/beispiel', wort: 'Böden' } },
    q, ergebnisNr: 0,
    raum: () => null, budgetQm: () => budget, rechnet: () => false, auswahl: () => ({}),
    zusammenfassungZeigen() {}, ergebnisMelden() {}, fehlerZeigen() {},
    kartenZeigen(ziel, produkte) { this.gezeigt = produkte.map(p => p.titel); },
    statusText: null
  };
  self.statusText = methode('statusText');
  self.zeigeErgebnis = methode('zeigeErgebnis');

  self.zeigeErgebnis();
  budget = 45;
  self.zeigeErgebnis();
  assert.equal(anfragen.length, 2);
  // Die 45er-Antwort kommt zuerst (Cache), die 30er erst danach.
  anfragen[1].resolve(antwort('Boden bis 45'));
  await warten();
  anfragen[0].resolve(antwort('Boden bis 30'));
  await warten();
  assert.deepEqual(self.gezeigt, ['Boden bis 45']);
  assert.match(q('[data-bf-status]').textContent, /bis 45/);
});

test('ergebnisGerechnet: veraltete Laufnummer aendert weder Karten noch Status', async () => {
  const methode = umgebung(async () => ({ pro_seite: 8 }));
  const liste = finder.preisEintraege([['beispiel', 2000, 2, 4000, 0]]);
  const q = elemente();
  let karten = 0;
  const self = {
    s: { art: { url: '/collections/beispiel', wort: 'Böden' } },
    q, ergebnisNr: 2,
    auswahl: () => ({}), preisListe: async () => ({ anzahl: 1, liste }),
    kartenLaden: async () => ({ zeigen: [{ handle: 'beispiel', titel: 'Alt' }], naechster: 1 }),
    kartenZeigen() { karten++; }, mehrAnbieten() { karten++; }, ergebnisMelden() {},
    raum: () => null, flaeche: () => null
  };
  await methode('ergebnisGerechnet').call(self, 30, 1);
  assert.equal(karten, 0);
  assert.equal(q('[data-bf-status]').textContent, '');
  // Aktuelle Laufnummer: Karten werden gezeigt.
  await methode('ergebnisGerechnet').call(self, 30, 2);
  assert.ok(karten > 0);
});

test('Weitere Vorschlaege: laufender Klick zur frueheren Liste haengt nichts an und blendet den Knopf nicht ein', async () => {
  const methode = umgebung(async () => ({}));
  const mehr = { hidden: false, disabled: false, onclick: null, focus() {} };
  const ziel = { children: [], lastElementChild: null };
  const laden = offen();
  let angehaengt = 0;
  const self = {
    ergebnisNr: 1,
    q: sel => sel === '[data-bf-mehr]' ? mehr : ziel,
    kartenLaden: () => laden.promise,
    kartenZeigen() { angehaengt++; }
  };
  self.mehrAnbieten = methode('mehrAnbieten');
  const eintraege = [{ pos: 0 }, { pos: 1 }, { pos: 2 }, { pos: 3 }, { pos: 4 }];
  self.mehrAnbieten(eintraege, 3, 8, () => '', 1);
  mehr.onclick();
  assert.equal(mehr.disabled, true);
  // Neue Auswahl: zeigeErgebnis zaehlt hoch und versteckt den Knopf.
  self.ergebnisNr = 2;
  mehr.hidden = true;
  laden.resolve({ zeigen: [{ handle: 'alt', titel: 'Alt' }], karten: {}, naechster: 4 });
  await warten();
  assert.equal(angehaengt, 0);
  assert.equal(mehr.hidden, true);
  // Die neue Liste gibt den Knopf wieder frei.
  self.mehrAnbieten(eintraege, 0, 8, () => '', 2);
  assert.equal(mehr.disabled, false);
  assert.equal(mehr.hidden, false);
});

test('zeigeAnfrage: selbst eingesetzte Raummasse folgen dem Finder, getippte bleiben stehen', () => {
  const methode = umgebung(async () => ({}));
  const q = elemente();
  let raum = '4,00 × 5,00 m';
  const self = {
    s: { art: null, farben: [], optiken: [], herkunft: 'bequem' },
    masseAuto: '',
    q: sel => sel === '.tp-bf-form' ? null : q(sel),
    raumText: () => raum, preisText: () => ''
  };
  const zeigeAnfrage = methode('zeigeAnfrage');
  const masse = q('[data-bf-masse]');
  masse.value = '';
  zeigeAnfrage.call(self);
  assert.equal(masse.value, '4,00 × 5,00 m');
  raum = '6,00 × 7,00 m';
  zeigeAnfrage.call(self);
  assert.equal(masse.value, '6,00 × 7,00 m');
  // Raumgroesse ganz entfernt: kein veralteter Wert bleibt stehen.
  raum = '';
  zeigeAnfrage.call(self);
  assert.equal(masse.value, '');
  // Vom Kunden getippt: bleibt.
  masse.value = 'Flur 2 x 3 m';
  raum = '6,00 × 7,00 m';
  zeigeAnfrage.call(self);
  assert.equal(masse.value, 'Flur 2 x 3 m');
});
