import test from 'node:test';
import assert from 'node:assert/strict';
import { beispielAdapter, auswerten, ladeQuelle, passt } from '../lib/forderungen.mjs';
import { viewForderungen } from '../ansichten/forderungen.mjs';

const heute = new Date('2026-12-17T10:00:00Z');

test('Abgleich ordnet Zahlungen zu und sortiert nach Ueberfaelligkeit', () => {
  const e = auswerten(beispielAdapter(heute), heute);
  assert.equal(e.beispiel, true);
  assert.deepEqual(e.bezahlt.map(f => f.rechnung).sort(), ['RE-BSP-002', 'RE-BSP-004']);
  assert.deepEqual(e.offen.map(f => f.rechnung), ['RE-BSP-001', 'RE-BSP-003', 'RE-BSP-005']);
  assert.equal(e.offen[0].tage, 35);
  assert.equal(e.ueberfaellig.length, 2);
  assert.equal(e.summen.offen, 3680.4);
  assert.equal(e.summen.unzugeordnet, 75.25);
});

test('falscher Betrag ordnet nicht zu; unbekannte Quelle meldet Fehler', () => {
  assert.equal(passt({ betrag: 10, rechnung: 'RE-1' }, { betrag: 11, verwendungszweck: 'RE-1' }), false);
  assert.ok(ladeQuelle('lexware').fehler);
});

test('Ansicht kennzeichnet Beispieldaten, escaped und liest nur', () => {
  const html = viewForderungen(heute);
  assert.match(html, /Beispieldaten/);
  assert.match(html, /35 Tage überfällig/);
  assert.match(html, /data-l="Kunde"/);
  assert.ok(!/<form|<button|fetch\(/.test(html));
});
