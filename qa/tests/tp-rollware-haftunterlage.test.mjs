// Pruefung 2026-12-01: Die Haftunterlage wurde nur laengs gerechnet
// (400 x 350 cm: 16 lfm statt 12 lfm). Sie darf auch quer zum Teppich liegen
// (Inhaber 2026-12-01). Echte Funktion aus dem Block (vm).
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const rechner = (readFileSync(new URL('../../blocks/tp-rollware-rechner.liquid', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../../assets/tp-rollware-rechner.js', import.meta.url), 'utf8'));
const start = rechner.indexOf('  function haftZuschnitt(');
const ende = rechner.indexOf('\n  // Zusaetze nur fuer freigegebene', start);
assert.ok(start >= 0 && ende > start, 'haftZuschnitt nicht gefunden');
const context = vm.createContext({});
vm.runInContext(rechner.slice(start, ende), context);

const schmal = { id: 1, breite: 130, price: 2195 };
const breit = { id: 2, breite: 180, price: 3395 };
const kurz = (b) => b && { id: b.v.id, bahnen: b.bahnen, meter: b.meter, cent: Math.round(b.summe * 100), quer: b.quer };
const rechne = (varianten, w, len, nurLaengs) => kurz(context.haftZuschnitt(varianten, w, len, nurLaengs));

test('400 x 350 cm: quer gelegt sind es 12 statt 16 laufende Meter', () => {
  assert.deepEqual(rechne([schmal], 400, 350), { id: 1, bahnen: 3, meter: 12, cent: 26340, quer: true });
});

test('ist laengs guenstiger, bleibt es laengs', () => {
  assert.deepEqual(rechne([schmal], 250, 400), { id: 1, bahnen: 2, meter: 8, cent: 17560, quer: false });
});

test('bei gleichem Preis gewinnt die laengs liegende Unterlage', () => {
  assert.deepEqual(rechne([schmal], 200, 200), { id: 1, bahnen: 2, meter: 4, cent: 8780, quer: false });
});

test('von mehreren Breiten gewinnt die guenstigste ueber beide Richtungen', () => {
  // 180 cm laengs: 6 m = 203,70; 130 cm laengs: 9 m = 197,55; 130 cm quer: 8 m = 175,60.
  assert.deepEqual(rechne([breit, schmal], 360, 260), { id: 1, bahnen: 2, meter: 8, cent: 17560, quer: true });
});

test('bei mehreren Teppichbahnen bleibt die Unterlage laengs', () => {
  assert.deepEqual(rechne([schmal], 400, 350, true), { id: 1, bahnen: 4, meter: 16, cent: 35120, quer: false });
});

test('ohne Masse oder Varianten wird nichts berechnet', () => {
  assert.equal(rechne([schmal], 0, 350), null);
  assert.equal(rechne([schmal], 400, 0), null);
  assert.equal(rechne([], 400, 350), null);
});

// Inhaber 2026-12-03 (w-446): Antirutsch nur fuer lose Stuecke bis 12 m2.
test('Haftunterlage nur bis 12 m2 Flaeche', () => {
  assert.equal(context.haftGroesseOk(300, 400), true);
  assert.equal(context.haftGroesseOk(200, 300), true);
  assert.equal(context.haftGroesseOk(400, 301), false);
  assert.equal(context.haftGroesseOk(400, 450), false);
  assert.equal(context.haftGroesseOk(400, 0), true);
});
