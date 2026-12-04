import test from 'node:test';
import assert from 'node:assert/strict';
import { aufbereiten } from '../lib/bestelluebersicht.mjs';
import { sucheKunden, kontaktPasst, kundenListenEintrag } from '../lib/kundensuche.mjs';
import { positionKey } from '../lib/auftragsstatus.mjs';

// Nur erfundene Kunden, Bestell- und Belegnummern. Die Rufnummern 030 23125 xxx sind fuer Beispiele reserviert.
function bestellung(nr, { telefon = null, plz = '10115' } = {}) {
  const anschrift = { name: `Probekunde ${nr}`, address1: 'Musterweg 3', zip: plz, city: 'Beispielstadt', countryCodeV2: 'DE' };
  return {
    id: `gid://shopify/Order/800${nr}`, name: `#${nr}`, createdAt: '2026-02-01T10:00:00Z', cancelledAt: null,
    displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
    customer: { id: `gid://shopify/Customer/800${nr}`, displayName: `Probekunde ${nr}`, email: `probekunde${nr}@example.invalid`, phone: telefon },
    sourceName: 'web', shippingAddress: anschrift, billingAddress: anschrift,
    lineItems: { nodes: [{ id: `gid://shopify/LineItem/800${nr}`, sku: 'TEST', title: 'Testteppich Wolke', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1, customAttributes: [] }] },
  };
}

const modell = aufbereiten({
  orders: [
    bestellung(1001, { telefon: '+493023125001', plz: '16515' }),
    bestellung(1002, { telefon: '030 / 23125-002' }),
    bestellung(1003, { telefon: '+43 1 5550100' }),
    // Enthaelt die Ziffern der Bestellnummer 1001 und der PLZ 16515.
    bestellung(1004, { telefon: '+49 30 1001 16515' }),
  ],
});

const namen = (q, statusAlle = {}) => sucheKunden(modell, q, { statusAlle }).map(k => k.letzteBestellungName);

test('Telefon: jede Schreibweise findet die gespeicherte Nummer', () => {
  for (const q of ['+493023125001', '+49 30 23125001', '0049 30 23125001', '030 23125001', '030/23125-001', '(030) 231 25 001', '+49 (0)30 23125001', '23125001', '030 23125001 ']) {
    assert.deepEqual(namen(q), ['#1001'], q);
  }
  for (const q of ['+49 30 23125002', '004930 23125002', '03023125002']) assert.deepEqual(namen(q), ['#1002'], q);
  assert.deepEqual(namen('0043 1 5550100'), ['#1003']);
});

test('Telefon: angefangene Nummer und Name dazu', () => {
  assert.deepEqual(namen('030 23125 00').sort(), ['#1001', '#1002']);
  assert.deepEqual(namen('Probekunde 030 23125001'), ['#1001']);
  assert.deepEqual(namen('Probekunde 0049-30-23125002'), ['#1002']);
  assert.deepEqual(namen('Probekunde 030 23125999'), []);
  assert.deepEqual(namen('040 23125001'), [], 'andere Vorwahl ist eine andere Nummer');
});

test('Kurze Zahlen treffen Bestellnummer und PLZ, nie eine Telefonnummer', () => {
  assert.deepEqual(namen('1001'), ['#1001']);
  assert.deepEqual(namen('16515'), ['#1001']);
  assert.deepEqual(namen('5550'), []);
  assert.deepEqual(namen('Musterweg 3 16515'), ['#1001'], 'Hausnummer und PLZ bleiben Anschrift');
});

test('Telefon: auch die Nummer aus Liefer- oder Rechnungsanschrift fuehrt zum Auftrag', () => {
  const gast = bestellung(1005);
  gast.shippingAddress = { ...gast.shippingAddress, phone: '030 23125005' };
  const zweite = bestellung(1006);
  zweite.customer = gast.customer;
  zweite.billingAddress = { ...zweite.billingAddress, phone: '+493023125006' };
  const m = aufbereiten({ orders: [gast, zweite] });
  for (const q of ['+49 30 23125005', '030 23125006']) assert.equal(sucheKunden(m, q).length, 1, q);
});

test('kontaktPasst gilt genauso fuer Kunden ohne Bestellung (nur Stammdaten)', () => {
  const felder = ['Probekunde Stamm', 'stamm@example.invalid', '+493023125009', 'Beispielstadt'];
  assert.ok(kontaktPasst(felder, '030 23125009'));
  assert.ok(kontaktPasst(felder, 'stamm 0049 30 23125009'));
  assert.ok(!kontaktPasst(felder, '3125'));
});

const statusAlle = {
  [positionKey('gid://shopify/Order/8001002', 'gid://shopify/LineItem/8001002')]: {
    status: 'raus', sendungsnummer: '00999000000000012345', lieferantBestellnummer: 'LB-778899',
    beschaffung: { ab: { nummer: 'AB-4711' } },
  },
  [positionKey('gid://shopify/Order/8001003', 'gid://shopify/LineItem/8001003')]: { status: 'bestellt', lieferantBestellnummer: 'telefonisch am 06.11.' },
};

test('Sendungsnummer, Lieferanten-Bestellnummer und AB-Nummer fuehren zum Auftrag und sagen, worueber', () => {
  for (const [q, art, nummer] of [
    ['00999000000000012345', 'Sendungsnummer', '00999000000000012345'],
    ['0099 9000 0000 0001 2345', 'Sendungsnummer', '00999000000000012345'],
    ['000012345', 'Sendungsnummer', '00999000000000012345'],
    ['LB-778899', 'Lieferanten-Bestellnr.', 'LB-778899'],
    ['778899', 'Lieferanten-Bestellnr.', 'LB-778899'],
    ['AB-4711', 'AB-Nr.', 'AB-4711'],
    ['ab 4711', 'AB-Nr.', 'AB-4711'],
    ['4711', 'AB-Nr.', 'AB-4711'],
  ]) {
    const treffer = sucheKunden(modell, q, { statusAlle });
    assert.deepEqual(treffer.map(k => k.letzteBestellungName), ['#1002'], q);
    assert.deepEqual(kundenListenEintrag(treffer[0], { statusAlle }).trefferNummer, { art, nummer, bestellung: '#1002' }, q);
  }
});

test('Nummern: kurze Teilstuecke und reine Woerter aus dem Freitext treffen nicht', () => {
  for (const q of ['2345', '7788', '471', 'telefonisch', '06.11.', '#4711']) assert.deepEqual(namen(q, statusAlle), [], q);
});

test('Treffer ueber Name oder Bestellnummer stehen vorn und tragen keinen Nummernhinweis', () => {
  const stand = { [positionKey('gid://shopify/Order/8001002', 'gid://shopify/LineItem/8001002')]: { status: 'bestellt', lieferantBestellnummer: '1001' } };
  const treffer = sucheKunden(modell, '1001', { statusAlle: stand });
  assert.deepEqual(treffer.map(k => [k.letzteBestellungName, k.trefferNummer?.art ?? null]), [['#1001', null], ['#1002', 'Lieferanten-Bestellnr.']]);
});
