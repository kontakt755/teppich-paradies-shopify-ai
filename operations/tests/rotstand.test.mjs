// Vortagesstand der roten Probleme auf "Heute" (#2241). Nur erfundene IDs, Ablage im Temp-Ordner.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { merkeRot, leseRotstand, RotstandFehler } from '../lib/rotstand.mjs';

const datei = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rotstand-')), 'heute-rotstand.json');
const tag = t => new Date(`${t}T10:00:00Z`);

test('erster Tag: nichts ist neu; am Folgetag ist neu, was gestern nicht rot war', () => {
  const d = datei();
  assert.deepEqual(merkeRot(d, ['a', 'b'], { jetzt: tag('2026-11-17') }), { vortag: null, neu: [], seit: { a: 0, b: 0 } });
  merkeRot(d, ['c'], { jetzt: tag('2026-11-17') });
  assert.deepEqual(leseRotstand(d).tage['2026-11-17'], ['a', 'b', 'c'], 'Vereinigung des Tages');
  assert.deepEqual(merkeRot(d, ['a', 'c', 'x'], { jetzt: tag('2026-11-18') }), { vortag: '2026-11-17', neu: ['x'], seit: { a: 1, c: 1, x: 0 } });
  // Im Laufe des Tages bleibt der Vergleich beim Vortag, nicht beim eigenen Tag.
  assert.deepEqual(merkeRot(d, ['x', 'y'], { jetzt: tag('2026-11-18') }).neu, ['x', 'y']);
});

test('Wochenende: Montag vergleicht mit dem letzten Tag mit Eintrag; nach 35 Tagen faellt Altes weg', () => {
  const d = datei();
  merkeRot(d, ['a'], { jetzt: tag('2026-11-13') });
  assert.deepEqual(merkeRot(d, ['a', 'b'], { jetzt: tag('2026-11-16') }), { vortag: '2026-11-13', neu: ['b'], seit: { a: 3, b: 0 } });
  for (let i = 0; i < 40; i++) merkeRot(d, ['z'], { jetzt: new Date(Date.parse('2026-11-20T10:00:00Z') + i * 864e5) });
  assert.equal(Object.keys(leseRotstand(d).tage).length, 35);
});

test('Lesefehler-Regel: fehlende Datei leer, kaputtes JSON ist ein Fehler und wird nie ueberschrieben', () => {
  const d = datei();
  assert.deepEqual(leseRotstand(d), { tage: {} });
  fs.writeFileSync(d, '{kaputt');
  assert.throws(() => merkeRot(d, ['a']), /beschädigt/);
  assert.equal(fs.readFileSync(d, 'utf8'), '{kaputt');
  fs.writeFileSync(d, '[]');
  assert.throws(() => leseRotstand(d), /unbekanntes Format/);
});

test('Eingabe: keine Liste oder zu viele IDs werden abgelehnt', () => {
  assert.throws(() => merkeRot(datei(), null), RotstandFehler);
  assert.throws(() => merkeRot(datei(), Array.from({ length: 501 }, (_, i) => `id${i}`)), RotstandFehler);
});

test('Rotdauer: Luecke bricht die Reihe, Wochenende ohne Eintrag nicht', () => {
  const d = datei();
  merkeRot(d, ['a', 'b'], { jetzt: tag('2026-11-12') });
  merkeRot(d, ['a'], { jetzt: tag('2026-11-13') });
  merkeRot(d, ['b'], { jetzt: tag('2026-11-16') }); // b war am 13. nicht rot
  const r = merkeRot(d, ['a', 'b'], { jetzt: tag('2026-11-17') });
  assert.equal(r.seit.b, 1, 'b: Reihe beginnt am 16.');
  assert.equal(r.seit.a, 0, 'a fehlte am 16., erst am 17. wieder rot');
});
