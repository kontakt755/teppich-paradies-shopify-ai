import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mitZeitstempel } from '../lib/zeitstempel.mjs';

// Dienste, deren Protokoll ohne Uhrzeit war (Paket BETRIEB-ALARM, 23.12.2026): Ursachen liessen sich nur ueber
// Dateizeiten rekonstruieren. Geprueft wird der Einstieg, den launchd startet.
const wurzel = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const lies = datei => fs.readFileSync(path.join(wurzel, datei), 'utf8');

test('mitZeitstempel setzt die Uhrzeit vor jede Zeile', () => {
  const zeilen = [];
  const p = mitZeitstempel({ log: t => zeilen.push(t), error: t => zeilen.push(t) }, () => new Date('2026-12-23T16:09:27Z'));
  p.log('Lauf'); p.error('Throttled');
  assert.deepEqual(zeilen, ['2026-12-23T16:09:27.000Z Lauf', '2026-12-23T16:09:27.000Z Throttled']);
});

test('Preisfilter und Sammeldatei protokollieren mit Uhrzeit', () => {
  const preisfilter = lies('scripts/preisfilter-abgleich.mjs');
  assert.match(preisfilter, /const aus = deps\.aus \|\| mitZeitstempel\(console\)\.log;/);
  assert.match(preisfilter, /mitZeitstempel\(console\)\.error\(`Fehler:/);
  const sammel = lies('operations/scripts/zahlung-sammeldatei.mjs');
  const einstieg = sammel.slice(sammel.lastIndexOf('if (process.argv[1] === fileURLToPath(import.meta.url))'));
  assert.match(einstieg, /const protokoll = mitZeitstempel\(console\);/);
  assert.doesNotMatch(einstieg, /console\.(log|error)\(/, 'keine Zeile ohne Uhrzeit im Einstieg');
});
