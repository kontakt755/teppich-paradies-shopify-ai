import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setzeAnfrage, leseAlle } from '../lib/lieferzeitanfragen.mjs';

function tmpDatei() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tp-lieferzeitanfragen-')), 'lieferzeitanfragen.json');
}

test('fehlende Datei heisst: nichts angefragt', () => {
  assert.deepEqual(leseAlle(tmpDatei()), {});
});

test('Anfrage setzen, lesen und zuruecknehmen', () => {
  const d = tmpDatei();
  const jetzt = new Date('2026-12-08T10:00:00Z');
  const r = setzeAnfrage(d, 'gid://shopify/Order/1', { angefragt: true, weg: 'beide', von: 'Lena', jetzt });
  assert.deepEqual(r.lieferzeitAnfrage, { zeit: jetzt.toISOString(), von: 'Lena', weg: 'beide', antwort: null });
  assert.deepEqual(Object.keys(leseAlle(d)), ['gid://shopify/Order/1']);
  assert.equal(setzeAnfrage(d, 'gid://shopify/Order/1', { angefragt: false }).lieferzeitAnfrage, null);
  assert.deepEqual(leseAlle(d), {});
});

test('Antwort nachtragen behaelt Zeitpunkt und Setzer der Anfrage', () => {
  const d = tmpDatei();
  setzeAnfrage(d, 'x', { angefragt: true, weg: 'direkt', von: 'Lena', jetzt: new Date('2026-12-08T10:00:00Z') });
  const r = setzeAnfrage(d, 'x', { angefragt: true, weg: 'direkt', antwort: '  Rückmeldung:   2 Wochen ', von: 'Ahmet', jetzt: new Date('2026-12-10T09:00:00Z') });
  assert.equal(r.lieferzeitAnfrage.zeit, '2026-12-08T10:00:00.000Z');
  assert.equal(r.lieferzeitAnfrage.von, 'Lena');
  assert.equal(r.lieferzeitAnfrage.antwort, 'Rückmeldung: 2 Wochen');
  assert.equal(r.lieferzeitAnfrage.geaendertVon, 'Ahmet');
});

test('unbekannter Weg und zu lange Antwort werden abgelehnt', () => {
  const d = tmpDatei();
  assert.throws(() => setzeAnfrage(d, 'x', { angefragt: true, weg: 'irgendwie' }), /Unbekannter Weg/);
  assert.throws(() => setzeAnfrage(d, 'x', { angefragt: true, weg: 'beide', antwort: 'a'.repeat(201) }), /zu lang/);
  assert.deepEqual(leseAlle(d), {});
});

test('beschaedigte Datei wirft statt alle Anfragen zu verlieren', () => {
  const d = tmpDatei();
  fs.writeFileSync(d, '{kaputt');
  assert.throws(() => leseAlle(d), /beschädigt/);
  assert.throws(() => setzeAnfrage(d, 'x', { angefragt: true }), /beschädigt/);
});

test('ohne Bestellung keine Anfrage', () => {
  assert.throws(() => setzeAnfrage(tmpDatei(), '  ', { angefragt: true }), /Keine Bestellung/);
});
