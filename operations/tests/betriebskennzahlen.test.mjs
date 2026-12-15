import assert from 'node:assert/strict';
import test from 'node:test';
import { diensteKennzahlen, freigabenKennzahlen, kennzahlZeile, kurzbericht, mitZeile } from '../lib/betriebskennzahlen.mjs';

const JETZT = new Date('2026-12-15T12:00:00Z');

test('Freigaben: Anzahl, aelter als 3 Tage, aelteste, ohne Datum', () => {
  const offen = [{ seit: '2026-12-15T08:00:00Z' }, { seit: '2026-12-10T08:00:00Z' }, { seit: '2026-11-20T08:00:00Z' }, {}, { seit: 'kaputt' }];
  assert.deepEqual(freigabenKennzahlen(offen, JETZT), { offen: 5, aelterAls3Tage: 2, aeltesteTage: 25, ohneDatum: 2 });
  assert.deepEqual(freigabenKennzahlen([], JETZT), { offen: 0, aelterAls3Tage: 0, aeltesteTage: 0, ohneDatum: 0 });
});

test('Dienste: ok, rot, stumm; ein roter und stummer Dienst zaehlt einmal als Problem', () => {
  const d = diensteKennzahlen([
    { id: 'a', ok: true, stumm: false }, { id: 'b', ok: false, stumm: false }, { id: 'c', ok: true, stumm: true }, { id: 'b2', ok: false, stumm: true },
  ]);
  assert.deepEqual(d, { gesamt: 4, ok: 1, rot: 2, stumm: 2, problem: ['b', 'b2', 'c'] });
});

test('mitZeile ersetzt denselben Tag, ordnet und kappt', () => {
  const z = (tag, offen = 0) => ({ tag, freigaben: { offen } });
  const r = mitZeile([z('2026-12-14', 1), z('2026-12-15', 2)], z('2026-12-15', 9));
  assert.deepEqual(r.map(x => [x.tag, x.freigaben.offen]), [['2026-12-14', 1], ['2026-12-15', 9]]);
  assert.equal(mitZeile([z('a'), z('b'), z('c')], z('d'), 2).length, 2);
});

test('Kurzbericht nennt Werte, Trend und Problemdienste, keine Namen von Personen', () => {
  const zeile = kennzahlZeile({ tag: '2026-12-15', offen: [{ seit: '2026-12-01T00:00:00Z' }], dienste: [{ id: 'postfach', ok: false, stumm: false }], jetzt: JETZT });
  const vorher = kennzahlZeile({ tag: '2026-12-14', offen: [{}, {}], dienste: [], jetzt: JETZT });
  const text = kurzbericht(zeile, vorher);
  assert.match(text, /Freigaben offen: 1 \(↓\)/);
  assert.match(text, /älter als 3 Tage: 1/);
  assert.match(text, /0 von 1 ok, 1 rot, 0 stumm \(postfach\)/);
});
