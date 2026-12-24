import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { aktualisierePackwerte, packhilfeHtml, packgewicht, rechnePackstueck } from '../ansichten/einkauf/packhilfe.mjs';

test('Bruttogewicht rundet auf 10g ohne kuenstliches Extragramm durch Binaerreste', () => {
  assert.equal(packgewicht(3.4 * 2 + 0.5), 7.3);
  assert.equal(packgewicht(7.301), 7.31);
  assert.equal(packgewicht(null), null);
});

test('neue Vorschlaege ersetzen automatische Werte, lassen bewusste Messkorrekturen stehen', () => {
  const r = aktualisierePackwerte({ laenge: '122', breite: '30', hoehe: '25', gewicht: '' },
    { laenge: 132, breite: 28, hoehe: 28, gewicht: 7.6 }, { laenge: '122', breite: '25', hoehe: '25' });
  assert.deepEqual(r.werte, { laenge: '132', breite: '30', hoehe: '28', gewicht: '7.6' });
});

test('unvollstaendige Neuberechnung entfernt alte automatische Zahlen statt sie plausibel stehenzulassen', () => {
  const r = aktualisierePackwerte({ laenge: '122', breite: '25', hoehe: '25', gewicht: '7.6' },
    { laenge: 122, breite: null, hoehe: null, gewicht: null }, { laenge: '122', breite: '25', hoehe: '25', gewicht: '7.6' });
  assert.deepEqual(r.werte, { laenge: '122', breite: '', hoehe: '', gewicht: '' });
});

test('ausdrueckliche Uebernahme ersetzt manuelle Abweichungen, auch unbekannte Werte bleiben leer', () => {
  const r = aktualisierePackwerte({ laenge: '80', breite: '25', hoehe: '25', gewicht: '5' },
    { laenge: 122, breite: 24, hoehe: 24, gewicht: null }, {}, true);
  assert.deepEqual(r.werte, { laenge: '122', breite: '24', hoehe: '24', gewicht: '' });
});

test('Artikeldaten sind escaped, fehlende Materialwerte und Verpackungsgewicht bleiben leer', () => {
  const html = packhilfeHtml([{ id: '\"><b>', titel: '<script>', farbe: '<img>', packhilfe: { breiteCm: 120, laengeCm: 170, form: 'rechteck', menge: 1 } }]);
  assert(!html.includes('<script>')); assert(!html.includes('<img>'));
  assert.match(html, /data-kh-feld="gewichtGm2" type="text" inputmode="decimal" value=""/);
  assert.match(html, /data-kh-option="verpackungKg"[^>]*value=""/);
  assert.match(html, /Gesamtgewicht fehlt/);
  assert(!html.includes('name="gemessen"'));
});

const teppich = { id: 'Beispiel', breiteCm: 200, laengeCm: 300, form: 'rechteck', menge: 1, gewichtGm2: 2500, dickeMm: 10 };

test('leeres Verpackungsgewicht wird aus Pappkern und Folie geschaetzt, eine Eingabe hat Vorrang', () => {
  // 2,5 kg/m² × 6 m² = 15 kg Ware + 2 m Rolle × 0,6 kg = 16,2 kg, wie in "Versand vorbereiten"
  const leer = rechnePackstueck([teppich], { kernCm: 0, zugabeCm: 2, verpackungKg: null }, '');
  assert.equal(leer.verpackungGeschaetztKg, 1.2);
  assert.equal(packgewicht(leer.r.bruttogewichtKg), 16.2);
  assert.equal(leer.r.laengeCm, 202, 'Masse bleiben unveraendert');
  for (const [eingabe, brutto] of [[0, 15], [3, 18]]) {
    const x = rechnePackstueck([teppich], { kernCm: 0, zugabeCm: 2, verpackungKg: eingabe }, String(eingabe));
    assert.equal(x.verpackungGeschaetztKg, null);
    assert.equal(x.r.bruttogewichtKg, brutto);
  }
});

test('ohne Gewicht oder Masse und bei unlesbarer Eingabe wird nichts geschaetzt', () => {
  const optionen = { kernCm: 0, zugabeCm: 2, verpackungKg: null };
  assert.equal(rechnePackstueck([{ ...teppich, gewichtGm2: null }], optionen, '').r.bruttogewichtKg, null);
  assert.equal(rechnePackstueck([{ ...teppich, breiteCm: null }], optionen, '').verpackungGeschaetztKg, null);
  const kaputt = rechnePackstueck([teppich], optionen, 'abc');
  assert.equal(kaputt.verpackungGeschaetztKg, null);
  assert.equal(kaputt.r.bruttogewichtKg, null);
  assert.equal(rechnePackstueck([], optionen, '').r.bruttogewichtKg, null);
});

test('Kettel-Dialog verlangt kein Wiegen der Rolle (Entscheidung 09.12.2026), Messen bleibt Pflicht', () => {
  const html = packhilfeHtml([{ id: 'a', farbe: 'Beige', packhilfe: {} }]);
  assert.doesNotMatch(html, /wiegen|gewogen und/i);
  const dialog = fs.readFileSync(new URL('../ansichten/einkauf/kettelversand.mjs', import.meta.url), 'utf8');
  assert.match(dialog, /name="gemessen" type="checkbox" required> Fertiges Packstück gemessen/);
  assert.doesNotMatch(dialog, /wiegen|gemessen und gewogen/i);
});
