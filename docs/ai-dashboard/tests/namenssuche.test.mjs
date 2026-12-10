import test from 'node:test';
import assert from 'node:assert/strict';
import { hoechstensEinFehler, woerterPassen } from '../lib/namenssuche.mjs';
import { sucheKunden } from '../../../operations/lib/kundensuche.mjs';

// Nur erfundene Namen.
test('hoechstensEinFehler: eingefuegt, weggelassen, ersetzt, vertauscht', () => {
  assert.equal(hoechstensEinFehler('jana', 'jaana'), true);
  assert.equal(hoechstensEinFehler('jaana', 'jana'), true);
  assert.equal(hoechstensEinFehler('mayer', 'meyer'), true);
  assert.equal(hoechstensEinFehler('kreuz', 'kruez'), true);
  assert.equal(hoechstensEinFehler('mayer', 'maier1'), false);
  assert.equal(hoechstensEinFehler('jana', 'jonas'), false);
});

test('woerterPassen: jedes Wort, Reihenfolge egal, ein Tippfehler ab vier Buchstaben', () => {
  const felder = ['#1120', 'Jaana Tannhuber', 'Oranienburg'];
  assert.equal(woerterPassen(felder, 'Jana Tannhuber'), true);
  assert.equal(woerterPassen(felder, 'tannhuber jaana'), true);
  assert.equal(woerterPassen(felder, '1120'), true);
  assert.equal(woerterPassen(felder, '1121'), false, 'Ziffern bleiben exakt');
  assert.equal(woerterPassen(felder, 'Tannhu Jaa'), true, 'Teilwort');
  assert.equal(woerterPassen(felder, 'Jona Tannhuber'), false, 'zwei Fehler');
  assert.equal(woerterPassen(felder, 'Jana Tannhuber', { ungefaehr: false }), false);
  assert.equal(woerterPassen(felder, ''), false);
});

test('sucheKunden: aehnlich geschriebener Name kommt nach den genauen Treffern', () => {
  const auftrag = (id, name, email, datum) => ({ id, name: `#${id}`, datum, positionen: [], details: { kunde: { name, email, telefon: '–' } } });
  const modell = { auftraege: [auftrag(1, 'Jaana Tannhuber', 'j@beispiel.test', '2026-11-01'), auftrag(2, 'Jana Tannhuber', 'x@beispiel.test', '2026-10-01')] };
  const namen = sucheKunden(modell, 'Jana Tannhuber').map(k => k.kunde.name);
  assert.deepEqual(namen, ['Jana Tannhuber', 'Jaana Tannhuber']);
  assert.deepEqual(sucheKunden(modell, 'Jonas Tannhuber').map(k => k.kunde.name), []);
});
