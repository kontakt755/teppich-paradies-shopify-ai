// Knopf "Mit in den Warenkorb" der Unterlage (assets/tp-unterlage-vorschlag.js):
// Aendert sich das Mass und damit Variante oder Menge, darf weder "Im Warenkorb"
// noch eine alte Begruendung unter dem neuen Vorschlag stehen bleiben.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const CODE = readFileSync(new URL('../../assets/tp-unterlage-vorschlag.js', import.meta.url), 'utf8');

// Wie im Shop: Antirutsch-Unterlage als Rollenware, Preise in Cent.
const DATEN = { plaetze: [{ key: 'rolle', produkte: [{ key: 'rolle', art: 'rolle', varianten: [
  { id: 1, title: '1 mm, 80 cm breit (je lfm)', price: 890, available: true },
  { id: 2, title: '1 mm, 180 cm breit (je lfm)', price: 1700, available: true },
  { id: 3, title: '1 mm, 120 cm breit (je lfm)', price: 1150, available: true },
] }] }] };

function el(extra = {}) {
  const listeners = {};
  return {
    textContent: '', hidden: false, disabled: false, dataset: {}, attrs: {},
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    addEventListener(t, fn) { (listeners[t] ||= []).push(fn); },
    feuern(t, ev) { for (const fn of listeners[t] || []) fn(ev); },
    ...extra,
  };
}

function aufbau(antworten) {
  const klassen = new Set();
  const grund = el({ getBoundingClientRect: () => ({ top: 10, bottom: 20 }), scrollIntoView() {} });
  const huelle = { querySelector: (s) => (s === '[data-add-grund]' ? grund : null) };
  const knopf = el({
    parentNode: huelle,
    classList: { add: (c) => klassen.add(c), remove: (c) => klassen.delete(c), contains: (c) => klassen.has(c) },
    closest: () => knopf,
  });
  const text = el();
  const preis = el();
  const box = el({ querySelector: (s) => ({ '[data-uv-text]': text, '[data-uv-preis]': preis, '[data-uv-knopf]': knopf })[s] });
  const tipp = el({ querySelector: (s) => (s === '[data-unterlage-vorschlag="rolle"]' ? box : null) });
  const datenEl = el({ textContent: JSON.stringify(DATEN) });
  const block = el({ id: 'b1', querySelector: (s) => (s === '[data-tp-unterlage-daten]' ? datenEl : s === '.tp-ek__tipp' ? tipp : null) });
  const gemeldet = [];
  const document = {
    readyState: 'complete', activeElement: null, body: {},
    querySelectorAll: (s) => (s === '[data-tp-ek]' ? [block] : []),
    addEventListener() {},
    dispatchEvent: (ev) => gemeldet.push(ev),
  };
  const offen = [];
  const fetch = () => new Promise((fertig) => offen.push(() => fertig(antworten.shift())));
  class CustomEvent { constructor(type, init) { this.type = type; this.detail = init && init.detail; } }
  const timer = new Set();
  let nr = 0;
  const kontext = {
    document, fetch, CustomEvent, JSON, Promise, String, Math, Error,
    window: { innerHeight: 800 },
    setTimeout: () => { nr += 1; timer.add(nr); return nr; },
    clearTimeout: (id) => timer.delete(id),
  };
  kontext.window = Object.assign(kontext.window, kontext);
  vm.runInNewContext(CODE, kontext);
  const mass = (w, l) => block.feuern('tp-ek:mass', { detail: { f: 'rechteck', w, l } });
  const klick = () => tipp.feuern('click', { target: knopf });
  const antworten_ = async () => { while (offen.length) offen.shift()(); await new Promise((r) => setImmediate(r)); };
  return { knopf, grund, text, preis, klassen, mass, klick, antworten: antworten_, gemeldet };
}

const ok = (erg) => ({ ok: true, status: 200, json: async () => erg });
const abgelehnt = (beschreibung) => ({ ok: false, status: 422, json: async () => ({ description: beschreibung }) });

test('nach dem Hinzufuegen: neues Mass zeigt wieder "Mit in den Warenkorb" unter dem neuen Vorschlag', async () => {
  const t = aufbau([ok({ items: [{ id: 2, quantity: 4 }] })]);
  t.mass(200, 300);
  assert.deepEqual([t.knopf.dataset.id, t.knopf.dataset.menge], ['2', '4']);
  t.klick();
  await t.antworten();
  assert.equal(t.knopf.textContent, 'Im Warenkorb');
  assert.ok(t.klassen.has('is-done'));
  assert.equal(t.gemeldet.length, 1);
  t.mass(300, 400);
  assert.deepEqual([t.knopf.dataset.id, t.knopf.dataset.menge], ['2', '8']);
  assert.match(t.preis.textContent, /136,00/);
  assert.equal(t.knopf.textContent, 'Mit in den Warenkorb');
  assert.ok(!t.klassen.has('is-done'));
});

test('gleicher Vorschlag nach neuem Mass: "Im Warenkorb" bleibt stehen', async () => {
  const t = aufbau([ok({ items: [] })]);
  t.mass(200, 300);
  t.klick();
  await t.antworten();
  t.mass(300, 200);
  assert.deepEqual([t.knopf.dataset.id, t.knopf.dataset.menge], ['2', '4']);
  assert.equal(t.knopf.textContent, 'Im Warenkorb');
});

test('nach einer Ablehnung: neues Mass nimmt die alte Begruendung weg', async () => {
  const t = aufbau([abgelehnt('Es sind nur 3 verfuegbar.')]);
  t.mass(200, 300);
  t.klick();
  await t.antworten();
  assert.equal(t.grund.textContent, 'Es sind nur 3 verfuegbar.');
  assert.equal(t.grund.hidden, false);
  t.mass(300, 400);
  assert.equal(t.grund.textContent, '');
  assert.equal(t.grund.hidden, true);
  assert.equal(t.knopf.textContent, 'Mit in den Warenkorb');
});

test('Mass aendert sich waehrend der Anfrage: Ergebnis gilt nicht fuer den neuen Vorschlag, Warenkorb wird trotzdem gemeldet', async () => {
  const t = aufbau([ok({ items: [{ id: 2, quantity: 4 }] }), abgelehnt('Es sind nur 3 verfuegbar.')]);
  t.mass(200, 300);
  t.klick();
  t.mass(300, 400);
  assert.equal(t.knopf.textContent, 'Wird hinzugefügt …');
  await t.antworten();
  assert.equal(t.knopf.textContent, 'Mit in den Warenkorb');
  assert.ok(!t.klassen.has('is-done'));
  assert.equal(t.gemeldet.length, 1, 'cart:update fuer das alte Hinzufuegen');
  assert.equal(t.knopf.disabled, false);

  t.klick();
  t.mass(200, 300);
  await t.antworten();
  assert.equal(t.grund.hidden, true, 'keine alte Begruendung unter dem neuen Vorschlag');
  assert.equal(t.knopf.textContent, 'Mit in den Warenkorb');
});

test('gleiches Mass noch einmal gemeldet (Feld verlassen): die Knopfschrift wird nicht neu geschrieben', () => {
  // Safari meldet sonst keinen Klick, wenn der Kunde direkt aus dem Massfeld tippt.
  const t = aufbau([]);
  t.mass(200, 301);
  let schrift = t.knopf.textContent;
  let geschrieben = 0;
  Object.defineProperty(t.knopf, 'textContent', { get: () => schrift, set: (wert) => { geschrieben += 1; schrift = wert; } });
  t.mass(200, 301);
  assert.equal(geschrieben, 0);
  assert.equal(schrift, 'Mit in den Warenkorb');
});
