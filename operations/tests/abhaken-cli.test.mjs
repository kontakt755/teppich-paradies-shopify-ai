import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../scripts/abhaken.mjs';
import { verarbeiteAbhaken } from '../lib/abhaken-befehle.mjs';

const lauf = async (argv, { dienst = true, ablehnen = false } = {}) => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'abhaken-cli-'));
  const zeilen = [];
  const schritte = [];
  const p = main(argv, { privat, aus: s => zeilen.push(s), warteMs: dienst ? 5_000 : 30, taktMs: 10, herkunft: 'cli-test' });
  if (dienst) {
    await verarbeiteAbhaken({
      privat,
      auftraege: [{ name: '#1335', id: 'o1' }],
      setzeSchritt: async ({ schritt }) => { if (ablehnen) throw new Error('gesperrt'); schritte.push(schritt); return { positionen: 1 }; },
      setzeHaken: () => {},
    });
  }
  const code = await p;
  fs.rmSync(privat, { recursive: true, force: true });
  return { code, text: zeilen.join('\n'), schritte };
};

test('bestellt wird ueber den Dienst eingetragen', async () => {
  const r = await lauf(['#1335 bestellt']);
  assert.equal(r.code, 0);
  assert.deepEqual(r.schritte, ['bestellt']);
  assert.match(r.text, /✓ #1335: als bestellt vermerkt/);
});

test('Ablehnung des Dienstes gibt Exit 1', async () => {
  const r = await lauf(['#1335 bestellt'], { ablehnen: true });
  assert.equal(r.code, 1);
  assert.match(r.text, /gesperrt/);
});

test('unbekannter Befehl legt nichts ab', async () => {
  const r = await lauf(['#1335 raus'], { dienst: false });
  assert.equal(r.code, 2);
});

test('ohne Dienst Exit 3', async () => {
  const r = await lauf(['#1335 bestellt'], { dienst: false });
  assert.equal(r.code, 3);
});
