import test from 'node:test';
import assert from 'node:assert/strict';
import { abgleich, pruefeMessung } from '../lib/web-messabgleich.mjs';

const zeit = { zone: 'Europe/Berlin', von: '2025-03-29', bis: '2025-03-30', vollstaendig: true };
const s = (order_id, sales_channel = 'Online Store', orders = '1') => ({ order_id, sales_channel, orders });
const g = (transactionId, sessionSourceMedium = 'quelle / medium', platform = 'web') => ({ transactionId, sessionSourceMedium, platform });
const shop = { ...zeit, rowCount: 8, rows: [s('1'), s('1'), s('2'), s('3'), s('4'), s('5'), s('6', 'POS'), s('7', 'Online Store', '0')] };
const rows = [g('1'), g('1'), g('2', '(not set)'), g('3', '(unassigned imported) / (unassigned imported)'), g('4'), g('4', 'andere'), g('5', 'app', 'android'), g('6')];
const ga = { ...zeit, event: 'purchase', rows, rowCount: rows.length };
const jetzt = new Date('2025-03-30T22:00:00Z');

test('getrennte Zähler und eindeutige IDs, keine Rohdaten im Ergebnis', () => {
  const d = abgleich(shop, ga, jetzt);
  assert.deepEqual(d, { version: 1, zone: zeit.zone, von: zeit.von, bis: zeit.bis, web: 5, treffer: 4,
    ohneTreffer: 1, importiert: 1, nichtGesetzt: 1, mehrdeutig: 1, mitQuelle: 1, gaOhneWeb: 1, shopOhneQuelle: 5 });
  assert.deepEqual(pruefeMessung({ ...d, geheim: 'roh' }, jetzt), d);
  assert.equal(pruefeMessung({ ...d, mitQuelle: -1 }, jetzt), null);
  assert.equal(pruefeMessung({ ...d, bis: '2025-02-31' }, jetzt), null);
});

test('Berliner Tagesende mit Sommerzeit und Winterzeit', () => {
  assert.throws(() => abgleich(shop, ga, new Date(+jetzt - 1)));
  const bis = '2025-10-26';
  const herbst = t => abgleich({ ...shop, bis }, { ...ga, bis }, new Date(t));
  assert.throws(() => herbst('2025-10-26T22:59:59Z'));
  assert.equal(herbst('2025-10-26T23:00:00Z').web, 5);
});

test('keine falsche Quote bei anderem Zeitraum, unvollständigem Bericht oder mehrdeutiger ID', () => {
  for (const diff of [{ zone: 'UTC' }, { rowCount: 99 }, { event: 'tp_bestellung_typ' }, { vollstaendig: false },
    { von: '2025-03-28' }, { rows: [g('(not set)')], rowCount: 1 }])
    assert.throws(() => abgleich(shop, { ...ga, ...diff }, jetzt));
  for (const rows of [[s('1'), s('1', 'POS')], [s(123)], [s('1', 'Online Store', '2')]])
    assert.throws(() => abgleich({ ...shop, rows, rowCount: rows.length }, ga, jetzt));
  assert.equal(pruefeMessung(null, jetzt), null);
});

test('fehlende Plattform, abweichende Zeilenzahl und Platzhalter', () => {
  assert.throws(() => abgleich({ ...shop, rowCount: 123 }, ga, jetzt));
  assert.throws(() => abgleich(shop, { ...ga, rows: [g('1', '', '')], rowCount: 1 }, jetzt));
  for (const wert of ['not set', 'unassigned', '(not set)/(not set)', '']) {
    assert.equal(abgleich(shop, { ...ga, rows: [g('1', wert)], rowCount: 1 }, jetzt).nichtGesetzt, 1);
  }
});

test('GA4 Warnungen und ungültige Ereigniszahlen sperren den Import', () => {
  for (const metadata of [{ dataLossFromOtherRow: true }, { subjectToThresholding: true },
    { samplingMetadatas: [{}] }, { timeZone: 'UTC' }]) {
    assert.throws(() => abgleich(shop, { ...ga, metadata }, jetzt));
    assert.throws(() => abgleich(shop, { ...ga, ...metadata }, jetzt));
  }
  for (const eventCount of [0, '0', -1, 1.5, null, false, 'x'])
    assert.throws(() => abgleich(shop, { ...ga, rows: [{ ...g('1'), eventCount }], rowCount: 1 }, jetzt));
  for (const eventCount of ['2', 3])
    assert.equal(abgleich(shop, { ...ga, rows: [{ ...g('1'), eventCount }], rowCount: 1 }, jetzt).treffer, 1);
});

test('Unvollständige Shopdaten und abweichende Schreibweisen ergeben keine falsche Quote', () => {
  assert.throws(() => abgleich({ ...shop, rowCount: undefined }, ga, jetzt));
  assert.throws(() => abgleich({ ...shop, rows: shop.rows.slice(1) }, ga, jetzt));
  for (const kanal of ['Onlineshop', 'online store', 'Online Store ']) {
    assert.throws(() => abgleich({ ...shop, rows: [s('1', kanal)], rowCount: 1 }, ga, jetzt));
  }
});

test('Verschiedene Platzhalter für dieselbe fehlende Quelle bleiben ohne Quelle', () => {
  const d = abgleich(shop, { ...ga, rows: [g('1', ''), g('1', '(not set)')], rowCount: 2 }, jetzt);
  assert.equal(d.nichtGesetzt, 1);
  assert.equal(d.mehrdeutig, 0);
});

test('Ohne GA4-Webdaten bleibt die Quote offen, echte Nichttreffer bleiben messbar', () => {
  for (const rows of [[], [g('1', 'app', 'ios')]]) {
    assert.throws(() => abgleich(shop, { ...ga, rows, rowCount: rows.length }, jetzt));
  }
  const ohneTreffer = abgleich(shop, { ...ga, rows: [g('999')], rowCount: 1 }, jetzt);
  assert.equal(ohneTreffer.treffer, 0);
  assert.equal(pruefeMessung({ ...ohneTreffer, gaOhneWeb: 0 }, jetzt), null);
});

test('Direktaufruf ist eine Angabe von GA4, keine offene Herkunft', () => {
  const d = abgleich(shop, { ...ga, rows: [g('1', '(direct) / (none)')], rowCount: 1 }, jetzt);
  assert.equal(d.mitQuelle, 1);
  assert.equal(d.nichtGesetzt, 0);
});
