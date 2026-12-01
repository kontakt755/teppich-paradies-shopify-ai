// Versandweg und Restposten-Regel fuer Muster (01.12.2026) auf der Datenseite: Vermerke, getrennte
// Bestaetigung "vom Hersteller verschickt", Restposten-Markierung, Mustergruppen. Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leseAlle, setzeStatus, setzeStatusPositionen, vermerkeDirektversand, setzeHerstellerVersand, setzeZurueckAufOffen, positionKey } from '../lib/auftragsstatus.mjs';
import { musterOhneLieferant, markiereRestpostenMuster } from '../lib/musterherkunft.mjs';
import { aufbereiten } from '../lib/bestelluebersicht.mjs';

const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-musterweg-regel-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return path.join(d, 'auftragsstatus.json'); };
const basis = { orderId: 'o1', lineItemId: 'p1', actor: 'tester' };

test('Bestellt mit Vermerk haelt Weg und Quelle fest; ohne Angabe bleibt der Weg offen statt geraten', t => {
  const f = tmp(t);
  setzeStatus(f, { ...basis, status: 'bestellt' });
  const ohne = leseAlle(f)[positionKey('o1', 'p1')];
  assert.equal(ohne.ueber, undefined, 'nichts vermerkt');
  setzeStatus(f, { ...basis, lineItemId: 'p2', status: 'bestellt', ueber: 'laden', ueberQuelle: 'bestellnachricht' });
  const e = leseAlle(f)[positionKey('o1', 'p2')];
  assert.deepEqual([e.ueber, e.ueberQuelle], ['laden', 'bestellnachricht']);
  // Ein Vermerk ohne Quelle (alter Aufrufer) nennt "dialog"; ein zurueckgenommener Vermerk loescht auch die Quelle.
  setzeStatus(f, { ...basis, lineItemId: 'p3', status: 'bestellt', ueber: 'kunde' });
  assert.equal(leseAlle(f)[positionKey('o1', 'p3')].ueberQuelle, 'dialog');
  setzeStatus(f, { ...basis, lineItemId: 'p3', status: 'bestellt', ueber: null });
  assert.equal(leseAlle(f)[positionKey('o1', 'p3')].ueberQuelle, undefined);
});

test('Korrektur setzt den Weg ohne Schritt und Bestelldatum zu aendern', t => {
  const f = tmp(t);
  setzeStatus(f, { ...basis, status: 'bestellt', jetzt: new Date('2026-10-19T08:00:00Z') });
  const vorher = leseAlle(f)[positionKey('o1', 'p1')];
  const e = vermerkeDirektversand(f, { ...basis, ueber: 'kunde', jetzt: new Date('2026-12-01T10:00:00Z') });
  assert.deepEqual([e.status, e.bestelltAm, e.ueber, e.ueberQuelle], ['bestellt', vorher.bestelltAm, 'kunde', 'korrektur']);
  assert.equal(e.herstellerVersand, undefined);
});

test('Hersteller-Versand: nur bestaetigt fuer bestellt+direkt, ohne Schritt raus; Zurueck auf offen raeumt ihn weg', t => {
  const f = tmp(t);
  assert.throws(() => setzeHerstellerVersand(f, { ...basis, an: true }), /direkt an den Kunden/, 'ohne Position nichts zu bestaetigen');
  setzeStatus(f, { ...basis, status: 'bestellt' });
  assert.throws(() => setzeHerstellerVersand(f, { ...basis, an: true }), e => e.status === 409, 'ohne Vermerk "direkt an den Kunden" kein Versandnachweis');
  vermerkeDirektversand(f, { ...basis, ueber: 'laden' });
  assert.throws(() => setzeHerstellerVersand(f, { ...basis, an: true }), e => e.status === 409, 'kommt zu uns: es gibt keinen Hersteller-Versand');
  vermerkeDirektversand(f, { ...basis, ueber: 'kunde' });
  const e = setzeHerstellerVersand(f, { ...basis, an: true, datum: '2026-11-30', jetzt: new Date('2026-12-01T09:00:00Z') });
  assert.deepEqual([e.status, e.herstellerVersand.am, e.herstellerVersand.von, e.herstellerVersand.quelle], ['bestellt', '2026-11-30', 'tester', 'manuell']);
  assert.equal(e.rausAm, undefined);
  assert.equal(e.shopifyVersand, undefined);
  // Ein ungueltiges Datum wird nicht uebernommen, sondern durch den Zeitpunkt der Erfassung ersetzt.
  assert.match(setzeHerstellerVersand(f, { ...basis, an: true, datum: 'morgen', jetzt: new Date('2026-12-01T09:00:00Z') }).herstellerVersand.am, /^2026-12-01T/);
  assert.equal(setzeHerstellerVersand(f, { ...basis, an: false }).herstellerVersand, undefined);
  setzeHerstellerVersand(f, { ...basis, an: true });
  const zurueck = setzeZurueckAufOffen(f, { ...basis });
  assert.equal(zurueck.herstellerVersand, undefined);
  assert.ok(zurueck.verlauf.at(-1).vorher.herstellerVersand, 'bleibt im Verlauf nachvollziehbar');
});

test('Eine kaputte Hersteller-Versand-Angabe macht die Datei nicht lesbar (nie still leer)', t => {
  const f = tmp(t);
  fs.writeFileSync(f, JSON.stringify({ positionen: { 'o1::p1': { orderId: 'o1', lineItemId: 'p1', status: 'bestellt', herstellerVersand: 'ja' } } }));
  assert.throws(() => leseAlle(f), /ungültiges Positionsformat/);
});

const musterPos = (extra = {}) => ({ orderId: 'o1', lineItemId: 'p1', istMuster: true, sku: 'TP-MUSTER-000', musterQuelle: { sku: 'ARTIKEL-1' }, ...extra });

test('Restposten-Regel: SKU der Rolle, Sonderposten-Produkt oder Flag - nie beim Hersteller bestellen, auch nicht nach frueherer Wahl', () => {
  const modell = { auftraege: [{ positionen: [
    musterPos({ lineItemId: 'a', musterQuelle: { sku: 'REST-28-VOR-ROLLE' } }),
    musterPos({ lineItemId: 'b', musterQuelle: { sku: 'REST-28-VOR-KETTEL' } }),
    musterPos({ lineItemId: 'c', musterQuelle: { sku: 'SP-0042' } }),
    musterPos({ lineItemId: 'd', musterQuelle: { sku: 'ARTIKEL-1', restposten: true } }),
    musterPos({ lineItemId: 'e' }),
    { lineItemId: 'w', sku: 'REST-28-VOR-ROLLE', istMuster: false },
  ] }], testauftraege: [], musterGruppen: [{ lieferant: 'A', positionen: [musterPos({ lineItemId: 'a', musterQuelle: { sku: 'REST-28-VOR-ROLLE' } })] }] };
  assert.equal(markiereRestpostenMuster(modell), 4, 'Ware wird nie markiert');
  const rest = Object.fromEntries(modell.auftraege[0].positionen.map(p => [p.lineItemId, p.restposten === true]));
  assert.deepEqual(rest, { a: true, b: true, c: true, d: true, e: false, w: false });
  assert.equal(modell.musterGruppen[0].positionen[0].restposten, true, 'auch die Kopie in der Mustergruppe');
  assert.equal(musterOhneLieferant(modell.auftraege[0].positionen[0]), true);
  assert.equal(musterOhneLieferant({ ...modell.auftraege[0].positionen[0], musterHerkunft: 'lieferant' }), true, 'eine fruehere Wahl "beim Lieferanten" gilt fuer Restposten nicht');
  assert.equal(musterOhneLieferant(modell.auftraege[0].positionen[4]), false);
});

const export1 = (produkt) => ({ orders: [{ id: 'gid://shopify/Order/1', name: '#T1', createdAt: '2026-10-18T06:00:00Z', cancelledAt: null, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', tags: [], customAttributes: [],
  customer: { id: 'gid://shopify/Customer/1', displayName: 'Test Kunde', email: 'k@example.invalid' }, shippingAddress: { name: 'Test Kunde', address1: 'Testweg 1', zip: '00000', city: 'Musterstadt', country: 'Germany' },
  totalPriceSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } }, fulfillments: [],
  lineItems: { nodes: [{ id: 'gid://shopify/LineItem/1', sku: 'TP-MUSTER-000', title: 'Kostenloses Muster', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1, customAttributes: [{ key: '_Quellvariante_ID', value: '100' }],
    originalUnitPriceSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } },
    variant: { id: 'gid://shopify/ProductVariant/900', sku: 'TP-MUSTER-000', title: 'Default Title', metafields: { nodes: [] }, product: { handle: 'kostenloses-muster', title: 'Kostenloses Muster', productType: 'Musterservice', metafields: { nodes: [] } } } }] } }],
  quellvarianten: [{ id: 'gid://shopify/ProductVariant/100', sku: 'IRGENDEIN-ARTIKEL', title: 'Sand', metafields: { nodes: [] }, product: { id: 'gid://shopify/Product/100', handle: 'quelle', title: 'Quelle', metafields: { nodes: [] }, ...produkt } }] });

test('Bestelluebersicht: Quellprodukt mit Produktart oder Tag "sonderposten" belegt den Restposten (SKU-Form muss nicht passen)', () => {
  const muster = m => m.auftraege[0].positionen.find(p => p.istMuster);
  assert.equal(muster(aufbereiten(export1({ productType: 'Sonderposten' }))).musterQuelle.restposten, true);
  assert.equal(muster(aufbereiten(export1({ productType: 'Teppichboden', tags: ['Sonderposten', 'x'] }))).musterQuelle.restposten, true);
  assert.equal(muster(aufbereiten(export1({ productType: 'Teppichboden', tags: ['neu'] }))).musterQuelle.restposten, false);
  const modell = aufbereiten(export1({ productType: 'Sonderposten' }));
  markiereRestpostenMuster(modell);
  assert.equal(muster(modell).restposten, true);
  assert.equal(modell.musterGruppen.flatMap(g => g.positionen).every(p => p.restposten === true), true);
});
