import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const skript = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/teppiche/verify-import-snapshot.mjs');

function lauf(t, dateien) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-schnappschuss-'));
  t.after(() => fs.rmSync(privat, { recursive: true, force: true }));
  const ordner = path.join(privat, 'lieferantendaten/domains/lieferanten/teppiche');
  fs.mkdirSync(ordner, { recursive: true });
  for (const [name, inhalt] of Object.entries(dateien)) fs.writeFileSync(path.join(ordner, name), JSON.stringify(inhalt));
  return spawnSync(process.execPath, [skript], { encoding: 'utf8', env: { ...process.env, TP_PRIVAT_DIR: privat } });
}

const mini = { write_status: 'dry-run snapshot; no Shopify mutation', image_sets: {}, items: [{ source: 'base', sku: 'TEST-1' }] };

test('fehlende Dateien: klare Meldung, Exit 2, kein PASS und kein Stacktrace', (t) => {
  const r = lauf(t, {});
  assert.equal(r.status, 2);
  assert.match(r.stderr, /NICHT GEPRUEFT: import-snapshot-2026-09\.json, draft-product-groups-2026-09\.json fehlt/);
  assert.doesNotMatch(r.stdout + r.stderr, /PASS|\n\s+at /);
});

test('fehlt nur die Gruppendatei, gilt der Lauf nicht als bestanden', (t) => {
  const r = lauf(t, { 'import-snapshot-2026-09.json': mini });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /NICHT GEPRUEFT: draft-product-groups-2026-09\.json fehlt/);
});

test('liest vom privaten Ort und meldet abweichende Daten mit Exit 1', (t) => {
  const r = lauf(t, { 'import-snapshot-2026-09.json': mini, 'draft-product-groups-2026-09.json': { products: [] } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /expected 660 items, found 1/);
  assert.doesNotMatch(r.stdout, /PASS/);
});
