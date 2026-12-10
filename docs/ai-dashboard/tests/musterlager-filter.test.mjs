import test from 'node:test';
import assert from 'node:assert/strict';
import { filterWert, filtere, filterZahlen, passtZuFilter, sichtbareFilter } from '../lib/musterlager-filter.mjs';

const stufen = { a: 'rot', b: 'gelb', c: null, d: 'gelb', e: 'rot' };
const stufeVon = e => stufen[e.id];
const eintraege = [
  { id: 'a', ort: 'B1' },
  { id: 'b', ort: '' },
  { id: 'c', ort: 'B3', offeneBestellungen: [{ orderName: '#1' }] },
  { id: 'd', ort: '   ', offeneBestellungen: [] },
  { id: 'e' },
];

test('Zahlen am Chip sind genau die Zeilen des Filters', () => {
  const z = filterZahlen(eintraege, stufeVon);
  assert.deepEqual(z, { '': 5, gebraucht: 1, leer: 2, knapp: 2, ohnefach: 3 });
  for (const f of ['gebraucht', 'leer', 'knapp', 'ohnefach']) assert.equal(filtere(eintraege, f, stufeVon).length, z[f]);
});

test('Auswahl je Filter', () => {
  assert.deepEqual(filtere(eintraege, 'leer', stufeVon).map(e => e.id), ['a', 'e']);
  assert.deepEqual(filtere(eintraege, 'knapp', stufeVon).map(e => e.id), ['b', 'd']);
  assert.deepEqual(filtere(eintraege, 'gebraucht', stufeVon).map(e => e.id), ['c']);
  assert.deepEqual(filtere(eintraege, 'ohnefach', stufeVon).map(e => e.id), ['b', 'd', 'e'], 'leeres und nur aus Leerzeichen bestehendes Fach zaehlt als fehlend');
  assert.equal(filtere(eintraege, '', stufeVon).length, 5);
});

test('alter Wert ohnefach gilt weiter, Unbekanntes heisst alle', () => {
  assert.equal(filterWert('ohnefach'), 'ohnefach');
  assert.equal(filterWert('Quatsch'), '');
  assert.equal(filterWert(null), '');
  assert.equal(passtZuFilter({ id: 'x' }, 'Quatsch', stufeVon), true);
});

test('Chips mit 0 fallen weg, ausser Alle und dem gerade gewaehlten', () => {
  const z = { '': 9, gebraucht: 0, leer: 3, knapp: 0, ohnefach: 0 };
  assert.deepEqual(sichtbareFilter(z), ['', 'leer']);
  assert.deepEqual(sichtbareFilter(z, 'ohnefach'), ['', 'leer', 'ohnefach']);
});
