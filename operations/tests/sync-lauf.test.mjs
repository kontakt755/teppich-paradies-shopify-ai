import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setzeSyncMerker, loescheSyncMerker, leseSyncMerker, syncLaeuft, warteAufSyncPause, SYNC_MERKER, MERKER_VERALTET_MS } from '../lib/sync-lauf.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-sync-lauf-'));

test('Merker setzen, lesen, nur den eigenen loeschen', () => {
  const dir = tmp();
  assert.equal(leseSyncMerker(dir), null);
  assert.equal(setzeSyncMerker(dir, { pid: 4242, jetzt: () => Date.parse('2026-12-23T15:08:51Z') }), true);
  assert.deepEqual(leseSyncMerker(dir), { pid: 4242, seit: '2026-12-23T15:08:51.000Z' });
  assert.equal(loescheSyncMerker(dir, { pid: 1 }), false, 'fremder Merker bleibt');
  assert.ok(fs.existsSync(path.join(dir, SYNC_MERKER)));
  assert.equal(loescheSyncMerker(dir, { pid: 4242 }), true);
  assert.equal(fs.existsSync(path.join(dir, SYNC_MERKER)), false);
});

test('syncLaeuft: nur mit lebendem Prozess und nicht zu alt; unlesbarer Merker zaehlt nicht', () => {
  const dir = tmp();
  const t0 = Date.parse('2026-12-23T15:08:51Z');
  setzeSyncMerker(dir, { pid: 4242, jetzt: () => t0 });
  assert.equal(syncLaeuft(dir, { jetzt: () => t0 + 60_000, lebt: () => true }), true);
  assert.equal(syncLaeuft(dir, { jetzt: () => t0 + 60_000, lebt: () => false }), false, 'Prozess tot: liegengeblieben');
  assert.equal(syncLaeuft(dir, { jetzt: () => t0 + MERKER_VERALTET_MS + 1, lebt: () => true }), false, 'zu alt');
  setzeSyncMerker(dir);
  assert.equal(syncLaeuft(dir), true, 'echter Prozess (dieser Test) lebt');
  fs.writeFileSync(path.join(dir, SYNC_MERKER), '{kaputt');
  assert.equal(syncLaeuft(dir, { lebt: () => true }), false);
});

test('warteAufSyncPause: wartet bis der Lauf endet, hoechstens maxMs, und blockiert nie dauerhaft', async () => {
  const dir = tmp();
  let t = 0;
  const jetzt = () => t;
  setzeSyncMerker(dir, { pid: 7, jetzt });
  let runden = 0;
  const w = await warteAufSyncPause(dir, { jetzt, lebt: () => true, pruefMs: 2000, warten: async (ms) => { t += ms; runden += 1; if (runden === 3) loescheSyncMerker(dir, { pid: 7 }); } });
  assert.deepEqual(w, { gewartetMs: 6000, zeitlimit: false });

  setzeSyncMerker(dir, { pid: 7, jetzt });
  const start = t;
  const z = await warteAufSyncPause(dir, { jetzt, lebt: () => true, maxMs: 5000, pruefMs: 2000, warten: async (ms) => { t += ms; } });
  assert.deepEqual(z, { gewartetMs: 5000, zeitlimit: true });
  assert.equal(t - start, 5000);

  const ohne = tmp();
  assert.deepEqual(await warteAufSyncPause(ohne, { jetzt, warten: async () => { throw new Error('nicht warten'); } }), { gewartetMs: 0, zeitlimit: false });
});
