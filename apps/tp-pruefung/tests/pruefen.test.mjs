import assert from 'node:assert/strict';
import test from 'node:test';
import { pruefen, MELDUNG } from '../extensions/mass-pruefung/src/pruefen.mjs';

const a = (v) => (v === undefined ? null : { value: v });
const z = ({ menge = 1, istMass = true, masse, masseFest, gruppe, zuTeppich, typ = 'ProductVariant' } = {}) => ({
  id: 'gid://shopify/CartLine/1', quantity: menge,
  masse: a(masse), masseFest: a(masseFest), gruppe: a(gruppe), zuTeppich: a(zuTeppich),
  merchandise: typ === 'ProductVariant' ? { __typename: typ, product: { istMass } } : { __typename: typ }
});
const lauf = (...lines) => pruefen({ cart: { lines } }).operations;

test('Maßteppich Menge 1 ohne Maße wird abgewiesen', () => {
  const [op] = lauf(z());
  assert.equal(op.validationAdd.errors[0].message, MELDUNG);
});
test('mehrere Waisen ergeben genau eine Meldung', () => {
  assert.equal(lauf(z(), z())[0].validationAdd.errors.length, 1);
});
test('Konfigurator-Zeile mit Maße passt', () => assert.deepEqual(lauf(z({ menge: 120, masse: '80 × 150 cm' })), []));
test('Festpreis-Zeile mit versteckter _Maße passt', () => assert.deepEqual(lauf(z({ masseFest: '200 × 300 cm' })), []));
test('Dienstzeile (Zu Teppich) und Gruppe passen', () => {
  assert.deepEqual(lauf(z({ zuTeppich: 'Linguria' })), []);
  assert.deepEqual(lauf(z({ gruppe: 'K1' })), []);
});
test('leere Maße zählen als fehlend', () => assert.equal(lauf(z({ masse: '  ' })).length, 1));
test('andere Produkte und Nicht-Varianten bleiben bestellbar', () => {
  assert.deepEqual(lauf(z({ istMass: false })), []);
  assert.deepEqual(lauf(z({ typ: 'CustomProduct' })), []);
});
test('leere Eingabe: nichts', () => assert.deepEqual(pruefen({}).operations, []));
test('Meterware, Muster, Paketware, Zubehoer und Restrolle ohne Tag bleiben bestellbar', () => {
  // Diese Produkte tragen den Tag teppich-nach-mass nicht (istMass false), auch ohne Eigenschaften.
  const ohneTag = ['Meterware', 'Muster', 'Paketware', 'Zubehoer', 'Restrolle'].map(() => z({ istMass: false, menge: 1 }));
  assert.deepEqual(lauf(...ohneTag), []);
});
test('Restrolle mit Tag und Rollenzuschnitt-Gruppe passt, ohne Angaben nicht', () => {
  assert.deepEqual(lauf(z({ gruppe: 'R7', menge: 1 })), []);
  assert.equal(lauf(z({ menge: 1 })).length, 1);
});
test('Meldung ist deutsch und nennt Breite und Laenge', () => {
  assert.match(MELDUNG, /Maßangabe.*Breite und Länge/);
});
