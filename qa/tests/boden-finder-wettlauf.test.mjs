import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Boden-Finder: Antworten zu einer frueheren Bodenart duerfen die Fragen
// Farbe und Optik nicht mehr fuellen (Befund 23.12.2026: Teppichboden
// waehlen, zurueck, Vinyl waehlen - spaete Teppichboden-Antwort stand unter
// Vinyl). Originale Methoden aus assets/tp-boden-finder.js, falsches DOM.
const require = createRequire(import.meta.url);
require('../../assets/tp-rollware-art.js');
require('../../assets/tp-raummass.js');
require('../../assets/tp-boden-finder.js');
const finder = globalThis.TPBodenFinder.logik;
const source = readFileSync(new URL('../../assets/tp-boden-finder.js', import.meta.url), 'utf8');

const warten = () => new Promise(r => setImmediate(r));

function hilfsfunktion(name) {
  return source.match(new RegExp(`\\n  (function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\})`))[1];
}

function knoten(tag, klasse, text) {
  return {
    tag, className: klasse || '', kinder: [], attr: {}, style: {}, hidden: false, disabled: false,
    classList: { add() {}, toggle() {} },
    _text: text == null ? '' : String(text),
    get textContent() { return this._text + this.kinder.map(k => k.textContent).join(''); },
    set textContent(v) { this._text = String(v); this.kinder = []; },
    set innerHTML(v) { this._html = v; },
    appendChild(k) { this.kinder.push(k); return k; },
    setAttribute(k, v) { this.attr[k] = v; },
    removeAttribute(k) { delete this.attr[k]; },
    addEventListener(typ, fn) { this['on' + typ] = fn; }
  };
}

function umgebung(holen) {
  const context = vm.createContext({ ...finder, holen, el: knoten, FARBFILTER: 'filter.v.t.shopify.color-pattern' });
  for (const name of ['werteVon', 'namenVon', 'oderListe', 'enthaelt', 'umschalten', 'optikBild', 'dekorBild']) {
    vm.runInContext(hilfsfunktion(name), context);
  }
  vm.runInContext('var DEKORE = {};', context);
  return name => vm.runInContext(`(${source.match(new RegExp(`Finder\\.prototype\\.${name} = (function \\([^)]*\\) \\{[\\s\\S]*?\\n  \\});`))[1]})`, context);
}

function offen() {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

function elemente() {
  const cache = {};
  return sel => (cache[sel] ||= knoten('div'));
}

const farbAntwort = (...namen) => ({
  filter: { 'filter.v.t.shopify.color-pattern': { werte: namen.map(n => ({ value: n.toLowerCase(), label: n, count: 3 })) } }
});
const optikAntwort = (...namen) => ({
  filter: { 'filter.optik': { werte: namen.map(n => ({ value: n.toLowerCase(), label: n, count: 2 })) } }
});
const namenIn = ziel => ziel.kinder.map(k => k.kinder[1].textContent);

function aufbau() {
  const anfragen = [];
  const methode = umgebung(() => { throw new Error('holen nicht erwartet'); });
  const q = elemente();
  const self = {
    s: { art: { url: '/collections/teppichboden', wort: 'Teppichböden', optik_filter: 'filter.optik' }, farben: [], optiken: [], zimmer: [] },
    q, frageNr: 0, gezeigt: [], gezaehlt: 0, fehler: 0,
    zeige(schritt) { this.gezeigt.push(schritt); },
    zaehlerZeigen() { this.gezaehlt++; },
    fehlerZeigen() { this.fehler++; }
  };
  self.daten = () => {
    const d = offen();
    anfragen.push(d);
    return d.promise;
  };
  self.zeigeFarbe = methode('zeigeFarbe');
  self.zeigeOptik = methode('zeigeOptik');
  return { self, anfragen, q };
}

test('zeigeFarbe: spaete Antwort der vorigen Bodenart wird verworfen', async () => {
  const { self, anfragen, q } = aufbau();
  self.zeigeFarbe();                                   // Teppichboden
  self.s.art = { url: '/collections/vinylboden', wort: 'Vinylböden' };
  self.zeigeFarbe();                                   // zurueck, Vinyl
  anfragen[1].resolve(farbAntwort('Eiche', 'Grau'));
  await warten();
  anfragen[0].resolve(farbAntwort('Rot', 'Blau', 'Beige'));
  await warten();
  assert.deepEqual(namenIn(q('[data-bf-farben]')), ['Eiche', 'Grau']);
});

test('zeigeFarbe: spaete Antwort ohne Farbfilter springt nicht mehr weiter, wenn der Schritt gewechselt hat', async () => {
  const { self, anfragen, q } = aufbau();
  self.zeigeFarbe();
  self.frageNr++;                                      // zeige('art') nach Zurueck
  anfragen[0].resolve({ filter: {} });
  await warten();
  assert.deepEqual(self.gezeigt, []);
  assert.equal(q('[data-bf-farben]').kinder.length, 0);
});

test('zeigeFarbe: spaeter Fehler der vorigen Bodenart zeigt keine Fehlermeldung', async () => {
  const { self, anfragen } = aufbau();
  self.zeigeFarbe();
  self.zeigeFarbe();
  anfragen[1].resolve(farbAntwort('Eiche'));
  anfragen[0].reject(new Error('Netz'));
  await warten();
  assert.equal(self.fehler, 0);
});

test('zeigeOptik: spaete Antwort der vorigen Bodenart wird verworfen', async () => {
  const { self, anfragen, q } = aufbau();
  self.zeigeOptik();
  self.s.art = { url: '/collections/vinylboden', wort: 'Vinylböden', optik_filter: 'filter.optik' };
  self.zeigeOptik();
  anfragen[1].resolve(optikAntwort('Holz', 'Stein'));
  await warten();
  anfragen[0].resolve(optikAntwort('Kurzflor', 'Hochflor', 'Velours'));
  await warten();
  const namen = q('[data-bf-optiken]').kinder.map(k => k.kinder[1].kinder[0].textContent);
  assert.deepEqual(namen, ['Holz', 'Stein']);
});

test('Normalfall: eine Antwort fuellt Farben und Optiken wie bisher', async () => {
  const { self, anfragen, q } = aufbau();
  self.zeigeFarbe();
  anfragen[0].resolve(farbAntwort('Beige', 'Grau'));
  await warten();
  assert.deepEqual(namenIn(q('[data-bf-farben]')), ['Beige', 'Grau']);
  assert.equal(self.gezaehlt, 1);
  self.zeigeOptik();
  anfragen[1].resolve(optikAntwort('Kurzflor'));
  await warten();
  assert.equal(q('[data-bf-optiken]').kinder.length, 1);
  // Farbantwort ohne Farbfilter ueberspringt die Frage weiterhin.
  self.zeigeFarbe();
  anfragen[2].resolve({ filter: {} });
  await warten();
  assert.deepEqual(self.gezeigt, ['optik']);
});

test('zeige() macht offene Fragen-Antworten ungueltig (frageNr und zaehlNr)', () => {
  const zeige = source.match(/Finder\.prototype\.zeige = function \(schritt, zurueck\) \{[\s\S]*?\n  \};/)[0];
  assert.match(zeige, /this\.frageNr = \(this\.frageNr \|\| 0\) \+ 1;/);
  assert.match(zeige, /this\.zaehlNr = \(this\.zaehlNr \|\| 0\) \+ 1;/);
});

// Kundentest 29.12.2026: Wer in Frage 3 nur den Raum waehlte, kam mit "Weiter" nicht weiter.
test('zeigeOptik: nur ein Raum gewaehlt gibt "Weiter" frei, abgewaehlt sperrt wieder', async () => {
  const { self, anfragen, q } = aufbau();
  self.s.art.raum_filter = 'filter.raum';
  const antwort = optikAntwort('Velours');
  antwort.filter['filter.raum'] = { label: 'Raum', werte: [{ value: 'wohnen', label: 'Wohnzimmer', count: 2 }] };
  const weiter = q('[data-bf-weiter="optik"]');
  self.zeigeOptik();
  anfragen[0].resolve(antwort);
  await warten();
  assert.equal(weiter.disabled, true);
  const [chip] = q('[data-bf-zimmer]').kinder;
  chip.onclick();
  assert.equal(weiter.disabled, false);
  chip.onclick();
  assert.equal(weiter.disabled, true);
  // Zurueck und wieder vor: Der gewaehlte Raum haelt den Knopf frei.
  chip.onclick();
  self.zeigeOptik();
  anfragen[1].resolve(antwort);
  await warten();
  assert.equal(weiter.disabled, false);
  // Velours an und wieder aus: Der Raum allein reicht weiter.
  const optik = q('[data-bf-optiken]').kinder.at(-1);
  optik.onclick();
  optik.onclick();
  assert.equal(weiter.disabled, false);
});

test('waText nennt den gewaehlten Raum', () => {
  const s = { art: { titel: 'Teppichboden' }, farben: [], optiken: [], zimmer: [{ value: 'w', label: 'Wohnzimmer' }], zimmerName: 'Raum' };
  const self = { s, raum: () => null, raumText: () => '', preisText: () => '' };
  const waText = umgebung(() => {})('waText');
  assert.match(waText.call(self), /^Hallo, ich suche Teppichboden, Raum: Wohnzimmer\. /);
  s.zimmer = [];
  assert.match(waText.call(self), /^Hallo, ich suche Teppichboden\. /);
});
