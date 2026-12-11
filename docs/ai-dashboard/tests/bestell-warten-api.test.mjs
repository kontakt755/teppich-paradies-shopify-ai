// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner (siehe _testumgebung.mjs).
import { PRIVAT_DIR } from './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { warenArbeitsstand, bestellAmpel } from '../lib/shop-bestellarbeit.mjs';
import { createApi } from '../../../scripts/dashboard-api.mjs';

// Nur synthetische Daten: Pseudonyme und erfundene Kunden.
const mf = (namespace, key, value) => ({ namespace, key, value });
const ORDER = {
  id: 'gid://shopify/Order/90001', name: '#T1', createdAt: '2026-01-01T10:00:00Z', cancelledAt: null,
  displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
  customer: { id: 'gid://shopify/Customer/5001', displayName: 'Testkunde 1', email: 'testkunde1@example.invalid' },
  shippingAddress: { name: 'Testkunde 1', address1: 'Testweg 1', zip: '00000', city: 'Musterstadt', country: 'Deutschland' },
  totalPriceSet: { shopMoney: { amount: '123.45', currencyCode: 'EUR' } },
  lineItems: { nodes: [{
    id: 'gid://shopify/LineItem/1', sku: 'TEST-A-1', title: 'Testdiele Eiche', variantTitle: 'Natur', quantity: 3, currentQuantity: 3, unfulfilledQuantity: 3,
    customAttributes: [], originalUnitPriceSet: { shopMoney: { amount: '41.15', currencyCode: 'EUR' } },
    variant: {
      id: 'gid://shopify/ProductVariant/1', sku: 'TEST-A-1', title: 'Natur',
      metafields: { nodes: [mf('einkauf', 'lieferant', 'A'), mf('einkauf', 'artikelnummer', 'A-4711'), mf('einkauf', 'bestelleinheit', 'paket'), mf('einkauf', 'route', 'SUPPLIER_TO_TP')] },
      lieferant: { nodes: [] },
      product: { id: 'gid://shopify/Product/1', handle: 'testdiele', title: 'Testdiele Eiche', metafields: { nodes: [mf('custom', 'qm_pro_paket', '2,2')] }, grosshandel: { nodes: [] } },
    },
  }] },
};

function privat({ orders = true, stammdaten = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-lief-'));
  if (orders) {
    fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: [ORDER] }));
  }
  if (stammdaten) {
    fs.mkdirSync(path.join(dir, 'lieferanten'), { recursive: true });
    fs.copyFileSync(new URL('../../../operations/lib/lieferanten.beispiel.json', import.meta.url), path.join(dir, 'lieferanten', 'stammdaten.json'));
  }
  return dir;
}

const api = (dir) => createApi({ gh: async () => '', root: dir, privatDirPath: dir, now: () => new Date('2026-01-10T10:00:00Z') });


const team = { id: 'team-1', name: 'Team 1', rolle: 'mitarbeiter' };
const POS = { orderId: ORDER.id, lineItemId: 'gid://shopify/LineItem/1' };

test('Angefragt: Bestellnachricht, Status und Schritt "bestellt" sind gesperrt, Freigeben hebt alles auf', async t => {
  const dir = privat();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = api(dir);
  assert.deepEqual(a.einkaufBestellWarten().faelle, []);
  await a.einkaufBestellWartenSetzen({ aktion: 'setzen', orderId: ORDER.id, text: 'Warte auf Preis' }, team);
  assert.equal(a.einkaufBestellWarten().faelle[0].orderName, '#T1');
  assert.throws(() => a.einkaufBestellmail({ lieferant: 'A', auftrag: ORDER.id }), e => e.status === 409 && /Warte auf Preis/.test(e.message));
  assert.equal(a.einkaufBestellmail({ lieferant: 'A' }).mails.flatMap(m => m.positionen || []).length, 0);
  await assert.rejects(a.einkaufAuftragsstatusSetzen({ ...POS, status: 'bestellt' }, team), e => e.status === 409);
  await assert.rejects(a.einkaufAuftragsstatusSetzen({ aktion: 'schritt', orderId: ORDER.id, schritt: 'bestellt' }, team), e => e.status === 409);
  const zeile = a.kundenBestellungen().zeilen.find(z => z.orderId === ORDER.id);
  assert.match(zeile.naechsterSchritt.text, /NICHT bestellen/);
  assert.match(warenArbeitsstand(zeile).naechstes, /NICHT bestellen/);
  assert.equal(bestellAmpel(zeile).wort, 'NICHT bestellen');
  await a.einkaufBestellWartenSetzen({ aktion: 'aufheben', orderId: ORDER.id }, team);
  assert.deepEqual(a.einkaufBestellWarten().faelle, []);
  assert.equal(a.einkaufBestellmail({ lieferant: 'A' }).mails.flatMap(m => m.positionen || []).length, 1);
  await a.einkaufAuftragsstatusSetzen({ ...POS, status: 'bestellt' }, team);
});

test('Angefragt: leerer Grund und Rolle "lesen" werden abgelehnt, kaputte Liste ist nicht leer', async t => {
  const dir = privat();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = api(dir);
  await assert.rejects(a.einkaufBestellWartenSetzen({ aktion: 'setzen', orderId: ORDER.id, text: ' ' }, team), e => e.status === 400);
  await assert.rejects(a.einkaufBestellWartenSetzen({ aktion: 'setzen', orderId: ORDER.id, text: 'x' }, { ...team, rolle: 'lesen' }), e => e.status === 403);
  fs.writeFileSync(path.join(dir, 'bestell-warten.json'), '{kaputt');
  assert.equal(a.einkaufBestellWarten().verfuegbar, false);
});
