import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { standAus } from '../lib/ads-beobachtung.mjs';

const gut = (extra = {}) => ({ datenBis: '2026-12-24', messung: { zustand: 'ok' }, kampagnen: [{ name: 'Search A', kosten14: 10, kaeufe14: 0 }], ...extra });

test('standAus: nur Kampagnen ueber 150 Euro ohne einen Kauf werden gemeldet', () => {
  const s = standAus(gut({ kampagnen: [
    { name: 'genau an der Grenze', kosten14: 150, kaeufe14: 0 },
    { name: 'darueber', kosten14: 150.01, kaeufe14: 0 },
    { name: 'mit Kauf', kosten14: 900, kaeufe14: 1 },
  ] }), new Date('2026-12-25T09:00:00Z'));
  assert.deepEqual(s.ohneKauf.map(k => k.name), ['darueber']);
  assert.equal(s.kampagnen.length, 3);
  assert.equal(s.geprueftAm, '2026-12-25T09:00:00.000Z');
});

test('standAus: unvollstaendige Angaben werden abgelehnt statt als "alles gut" abgelegt', () => {
  assert.throws(() => standAus(null), /datenBis.*messung.*kampagnen/);
  assert.throws(() => standAus(gut({ kampagnen: [] })), /kampagnen fehlt/);
  assert.throws(() => standAus(gut({ messung: { zustand: 'gestoert' } })), /messung.text/);
  assert.throws(() => standAus(gut({ kampagnen: [{ name: 'x', kosten14: '12', kaeufe14: null }] })), /kosten14.*kaeufe14/);
});

test('ads:status legt ab, zeigt an und laesst den alten Stand bei falscher Eingabe stehen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ads-status-'));
  const skript = fileURLToPath(new URL('../scripts/ads-status.mjs', import.meta.url));
  const lauf = (...a) => spawnSync(process.execPath, [skript, ...a], { encoding: 'utf8', env: { ...process.env, TP_PRIVAT_DIR: dir } });
  try {
    const ein = path.join(dir, 'ein.json');
    fs.writeFileSync(ein, JSON.stringify(gut()));
    assert.equal(lauf('--datei', ein).status, 0);
    const vorher = lauf().stdout;
    assert.equal(JSON.parse(vorher).datenBis, '2026-12-24');
    fs.writeFileSync(ein, JSON.stringify(gut({ datenBis: '' })));
    assert.equal(lauf('--datei', ein).status, 1);
    assert.equal(lauf('--quatsch').status, 1);
    assert.equal(lauf().stdout, vorher);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
