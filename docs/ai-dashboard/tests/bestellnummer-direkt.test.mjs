import test from 'node:test';
import assert from 'node:assert/strict';
import { bestellnummerAusSuche, eindeutigerBestellKunde } from '../lib/bestellnummer-direkt.mjs';

// Nur erfundene Daten.
const treffer = [
  { key: 'email:a@example.invalid', bestellungen: [{ name: '#1120', offen: false }, { name: '#1085', offen: true }] },
  { key: 'email:b@example.invalid', bestellungen: [{ name: '#1121', offen: true }] },
];

test('bestellnummerAusSuche: nur reine Nummern mit 3 bis 6 Ziffern', () => {
  assert.equal(bestellnummerAusSuche('1120'), '1120');
  assert.equal(bestellnummerAusSuche(' #1120 '), '1120');
  assert.equal(bestellnummerAusSuche('# 1120'), '1120');
  assert.equal(bestellnummerAusSuche('11'), null);
  assert.equal(bestellnummerAusSuche('0301234567'), null, 'Rufnummer bleibt Suche');
  assert.equal(bestellnummerAusSuche('Mueller 1120'), null);
  assert.equal(bestellnummerAusSuche(''), null);
});

test('eindeutigerBestellKunde: genau ein Kunde mit dieser Nummer', () => {
  assert.equal(eindeutigerBestellKunde('1120', treffer), 'email:a@example.invalid');
  assert.equal(eindeutigerBestellKunde('#1121', treffer), 'email:b@example.invalid');
});

test('eindeutigerBestellKunde: kein oder mehrere Treffer -> null', () => {
  assert.equal(eindeutigerBestellKunde('1999', treffer), null);
  assert.equal(eindeutigerBestellKunde('Mueller', treffer), null);
  const doppelt = [...treffer, { key: 'email:c@example.invalid', bestellungen: [{ name: '#1120' }] }];
  assert.equal(eindeutigerBestellKunde('1120', doppelt), null);
  assert.equal(eindeutigerBestellKunde('112', treffer), null, 'Teilnummer oeffnet nichts');
});
