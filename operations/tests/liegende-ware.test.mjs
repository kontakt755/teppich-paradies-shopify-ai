import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { liegendeWare } from '../lib/liegende-ware.mjs';
import { nachlaufEintraege, schreibeNachlauf } from '../lib/bestell-nachlauf.mjs';
import { liegendMeldungen, liegendText } from '../scripts/sendungswaechter.mjs';

// Nur erfundene Daten. 02.11.2026 ist ein Montag.
const JETZT = new Date('2026-11-20T09:00:00Z');
const BESTELLT = '2026-11-02T10:00:00.000Z';
const kettel = { lineItemId: 'p1', titel: 'Test-Teppich', lieferant: 'lief-a', menge: 1, mengeBestellt: 1, istMuster: false, ausfuehrung: ['Gekettelt'] };
const zeile = (position = kettel, extra = {}) => ({ orderId: 'o1', orderName: '#1234', datum: BESTELLT, offen: true, testbestellung: false, storniert: false,
  auftrag: { id: 'o1', name: '#1234', details: {}, positionen: [position] }, ...extra });
const status = extra => ({ 'o1::p1': { orderId: 'o1', lineItemId: 'p1', status: 'bestellt', bestelltAm: BESTELLT, ...extra } });
const ABHOLUNG = { belegvermerke: { ab: { liefertermin: '2026-11-03', angaben: { art: 'abholung' } } } };
const arten = (statusAlle, extra = {}, z = zeile()) => liegendeWare({ bestellzeilen: [z], statusAlle, jetzt: JETZT, ...extra }).map(f => f.art);

test('Abholware ohne Bestaetigung wird gemeldet, nach "Ware da" oder Eingang beim Kettler nicht mehr als Abholung', () => {
  assert.deepEqual(arten(status(ABHOLUNG)), ['abholung-offen']);
  assert.deepEqual(arten(status({ ...ABHOLUNG, status: 'geliefert', geliefertAm: '2026-11-19T10:00:00.000Z' })), []);
  const kettelversand = { auftraege: { o1: { positionen: { p1: { angekommen: { am: '2026-11-19T10:00:00.000Z' } } } } } };
  assert.deepEqual(arten(status(ABHOLUNG), { kettelversand }), []);
});

test('Abholtag: erst nach zwei Werktagen', () => {
  const am = tag => status({ belegvermerke: { ab: { liefertermin: tag, angaben: { art: 'abholung' } } }, bestelltAm: '2026-11-18T10:00:00.000Z' });
  assert.deepEqual(arten(am('2026-11-19')), []);
  assert.deepEqual(arten(am('2026-11-18')), ['abholung-offen']);
});

test('Versand fehlt: Ware ueber uns oder Kettler, bis "raus" - auch wenn sie schon da ist', () => {
  assert.deepEqual(arten(status({})), ['versand-fehlt']);
  assert.deepEqual(arten(status({ status: 'geliefert', geliefertAm: BESTELLT })), ['versand-fehlt']);
  assert.deepEqual(arten(status({ status: 'raus' })), []);
  assert.deepEqual(arten(status({ bestelltAm: '2026-11-18T10:00:00.000Z' })), []);
});

test('Kein Alarm bei Direktversand, Muster, unbelegtem Weg, Selbstabholung des Kunden und Testbestellung', () => {
  const ohneKettel = { ...kettel, ausfuehrung: [] };
  assert.deepEqual(arten(status({ ueber: 'kunde' })), []);
  assert.deepEqual(arten(status({}), {}, zeile(ohneKettel)), []);
  assert.deepEqual(arten(status({}), {}, zeile({ ...kettel, istMuster: true })), []);
  assert.deepEqual(arten(status({}), {}, zeile(kettel, { testbestellung: true })), []);
  const z = zeile(); z.auftrag.details.versandart = 'Abholung im Laden';
  assert.deepEqual(arten(status({}), {}, z), []);
});

test('Nachlauf: die Rechnung des Lieferanten ist bei Abholware keine Entwarnung', () => {
  const beleg = { orderId: 'o1', lieferant: 'lief-a', rechnung: { art: 'rechnung', datum: '2026-11-05' }, ab: null, lieferschein: null };
  const r = nachlaufEintraege({ bestellzeilen: [zeile()], statusAlle: status(ABHOLUNG), belegZeilen: [beleg], jetzt: JETZT }).map(e => e.art);
  assert.ok(r.includes('abholung-offen'));
  assert.ok(!r.includes('geliefert'));
});

test('Telegram: je Fall einmal, ein alter Nachlauf vergisst nichts', () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-liegend-'));
  schreibeNachlauf(privat, [{ art: 'abholung-offen', nr: '1234', seit: BESTELLT, stufe: 'rot' }], { jetzt: JETZT, belege: true });
  const eins = liegendMeldungen(privat, {}, JETZT);
  assert.match(liegendText(eins.neu), /#1234 · Abholung nicht bestätigt/);
  assert.equal(liegendMeldungen(privat, eins.gemerkt, JETZT).neu.length, 0);
  const spaet = liegendMeldungen(privat, eins.gemerkt, new Date('2026-11-21T09:00:00Z'));
  assert.deepEqual([spaet.neu.length, spaet.gemerkt], [0, eins.gemerkt]);
});
