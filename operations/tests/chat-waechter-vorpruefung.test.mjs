import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { entscheide, prMerkmal, ciStand, liesSitzungen, PFLICHT_STUNDEN } from '../scripts/chat-waechter-vorpruefung.mjs';

const jetzt = new Date('2026-12-03T12:00:00Z');
const vor = min => new Date(jetzt - min * 60_000).toISOString();
const stand = { letzterLauf: vor(30), vorpruefung: { letzterStart: vor(60), prMerkmal: '1:abc:B:gruen' } };

test('nichts bewegt, PRs gleich: NICHTS', () => {
  const r = entscheide({ stand, sitzungen: [{ title: 'alt', lastActivityAt: Date.parse(vor(90)) }], merkmal: '1:abc:B:gruen', jetzt });
  assert.equal(r.starten, false);
});

test('ein offener Chat bewegt: START', () => {
  const r = entscheide({ stand, sitzungen: [{ title: 'Neu', lastActivityAt: Date.parse(vor(5)) }], merkmal: '1:abc:B:gruen', jetzt });
  assert.equal(r.starten, true);
  assert.match(r.grund, /1 Chat\(s\) bewegt: „Neu“/);
  const fertig = { title: 'Fertig', lastActivityAt: Date.parse(vor(2)), turnOpenAt: Date.parse(vor(9)), lastTurnEdgeAt: Date.parse(vor(2)) };
  assert.equal(entscheide({ stand, sitzungen: [fertig], merkmal: '1:abc:B:gruen', jetzt }).starten, true, 'Zug beendet');
});

test('geplante, archivierte und gerade arbeitende Chats zaehlen nicht', () => {
  const sitzungen = [
    { title: 'Chat-Wächter', lastActivityAt: Date.parse(vor(1)), scheduledTaskId: 'chat-waechter' },
    { title: 'weg', lastActivityAt: Date.parse(vor(1)), isArchived: true },
    { title: 'arbeitet', lastActivityAt: Date.parse(vor(1)), turnOpenAt: Date.parse(vor(4)), lastTurnEdgeAt: Date.parse(vor(4)) - 50 },
  ];
  assert.equal(entscheide({ stand, sitzungen, merkmal: '1:abc:B:gruen', jetzt }).starten, false);
});

test('PRs geaendert: START', () => {
  assert.equal(entscheide({ stand, sitzungen: [], merkmal: '1:abc:B:laeuft', jetzt }).starten, true);
});

test('ohne Merkzettel oder nach Pflichtabstand: START', () => {
  assert.equal(entscheide({ stand: {}, sitzungen: [], merkmal: '', jetzt }).starten, true);
  const alt = { ...stand, vorpruefung: { ...stand.vorpruefung, letzterStart: vor(PFLICHT_STUNDEN * 60) } };
  assert.match(entscheide({ stand: alt, sitzungen: [], merkmal: '1:abc:B:gruen', jetzt }).grund, /Pflichtlauf/);
});

test('prMerkmal und ciStand', () => {
  assert.equal(ciStand([{ conclusion: 'SUCCESS' }, { state: 'SUCCESS' }]), 'gruen');
  assert.equal(ciStand([{ conclusion: 'FAILURE' }]), 'rot');
  assert.equal(ciStand([{ status: 'IN_PROGRESS', conclusion: '' }]), 'laeuft');
  assert.equal(prMerkmal([{ number: 9, headRefOid: 'b'.repeat(40), isDraft: true }, { number: 2, headRefOid: 'a'.repeat(40) }]),
    `2:${'a'.repeat(10)}:B:gruen,9:${'b'.repeat(10)}:E:gruen`);
});

test('liesSitzungen: nur geaenderte Dateien, fehlender Ordner wirft', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-'));
  const tief = path.join(dir, 'a', 'b');
  fs.mkdirSync(tief, { recursive: true });
  fs.writeFileSync(path.join(tief, 'local_1.json'), JSON.stringify({ title: 'X', lastActivityAt: 5 }));
  fs.writeFileSync(path.join(tief, 'anders.json'), '{}');
  assert.deepEqual(liesSitzungen(dir, 0).map(s => s.title), ['X']);
  assert.deepEqual(liesSitzungen(dir, Date.now() + 60_000), []);
  assert.throws(() => liesSitzungen(path.join(dir, 'fehlt'), 0));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('liesStand: kaputte stand.json gilt als kaputt, fehlende als leer (#2776)', async () => {
  const { liesStand } = await import('../scripts/chat-waechter-vorpruefung.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-stand-'));
  assert.deepEqual(liesStand(path.join(dir, 'fehlt.json')), { stand: {}, kaputt: false });
  fs.writeFileSync(path.join(dir, 'k.json'), '{"letzterLauf": "2026');
  assert.equal(liesStand(path.join(dir, 'k.json')).kaputt, true);
});
