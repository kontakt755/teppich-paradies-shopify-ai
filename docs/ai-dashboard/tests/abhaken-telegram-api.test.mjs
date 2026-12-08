// Abhaken per Telegram im Dashboard-Dienst (operations/lib/abhaken-befehle.mjs) - nur erfundene Daten (Lieferant A).
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { erkenneAbhaken, merkeAbhaken } from '../../../operations/lib/abhaken-befehle.mjs';
import { auftragsstatusPfad, leseAlle as leseAuftragsstatus, positionKey } from '../../../operations/lib/auftragsstatus.mjs';

const mf = (namespace, key, value) => ({ namespace, key, value });
const O = 'gid://shopify/Order/99601';
const L = 'gid://shopify/LineItem/996011';

const zeile = {
  id: L, sku: 'TEST-WARE-9', title: 'Testboden', variantTitle: 'Grau', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1, customAttributes: [],
  originalUnitPriceSet: { shopMoney: { amount: '20.00', currencyCode: 'EUR' } },
  variant: { id: `${L}-v`, sku: 'TEST-WARE-9', title: 'Grau',
    metafields: { nodes: [mf('einkauf', 'lieferant', 'A'), mf('einkauf', 'artikelnummer', 'A-TEST-9'), mf('einkauf', 'bestelleinheit', 'stueck'), mf('einkauf', 'route', 'SUPPLIER_TO_TP')] },
    lieferant: { nodes: [] },
    product: { id: `${L}-p`, handle: 'testprodukt-test-ware-9', title: 'Testboden', productType: null, metafields: { nodes: [] }, grosshandel: { nodes: [] } } },
};

function umgebung() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-abhaken-telegram-'));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht')); fs.mkdirSync(path.join(dir, 'lieferanten')); fs.mkdirSync(path.join(dir, 'sekretaer'));
  fs.writeFileSync(path.join(dir, 'bestelluebersicht/orders.json'), JSON.stringify({ orders: [{
    id: O, name: '#99601', createdAt: '2026-12-01T09:00:00Z', cancelledAt: null, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED',
    customAttributes: [], tags: [], customer: { id: `${O}-c`, displayName: 'Testkunde', email: 'testkunde@example.invalid' },
    shippingAddress: { name: 'Testkunde', address1: 'Testweg 1', zip: '00000', city: 'Musterstadt', country: 'Deutschland' }, lineItems: { nodes: [zeile] },
  }] }));
  fs.writeFileSync(path.join(dir, 'sekretaer/telegram.json'), JSON.stringify({ token: '123456:test-token', chatId: '4242' }), { mode: 0o600 });
  let shopify = 0;
  const api = createApi({ root: dir, privatDirPath: dir, env: {}, gh: async () => '', shopifyZugang: async () => { shopify += 1; throw new Error('Shopify darf nicht aufgerufen werden'); } });
  return { dir, api, shopify: () => shopify };
}

test('Telegram-Abhaken: bestellt, angekommen und Haken landen im Control Center, ohne Shopify; Rueckmeldung genau einmal', async () => {
  const u = umgebung();
  merkeAbhaken(u.dir, erkenneAbhaken('#99601 bestellt\n#99601 ist da\n#99601 abhaken\n#99602 bestellt'), { herkunft: 'tg1', jetzt: new Date() });
  const gesendet = [];
  const senden = async m => { gesendet.push(m); };
  const r = await u.api.abhakenNachziehen({ senden });
  assert.equal(r.befehle, 4);
  const status = leseAuftragsstatus(auftragsstatusPfad(u.dir));
  assert.equal(status[positionKey(O, L)]?.status, 'geliefert');
  assert.equal(u.api.kundenBestellungen().zeilen.find(z => z.orderId === O || z.id === O)?.abgehakt?.von, 'Abhaken (Telegram)');
  assert.equal(gesendet.length, 1);
  assert.equal(gesendet[0].chatId, '4242');
  assert.match(gesendet[0].text, /^Control Center:\n✓ #99601: als bestellt vermerkt\.\n✓ #99601: als bei uns angekommen vermerkt\.\n✓ #99601: abgehakt/);
  assert.match(gesendet[0].text, /✗ #99602: Bestellung nicht gefunden/);
  assert.equal(u.shopify(), 0);
  // Zweiter Lauf: nichts Neues, keine zweite Meldung.
  assert.equal((await u.api.abhakenNachziehen({ senden })).befehle, 0);
  assert.equal(gesendet.length, 1);
});

test('Telegram-Abhaken: ein abgelehnter Schritt wird mit Grund gemeldet und nicht wiederholt', async () => {
  const u = umgebung();
  // Musterschritt an einer Warenbestellung lehnt das Control Center ab.
  merkeAbhaken(u.dir, [{ nummer: '99601', aktion: 'nachgefasst' }], { herkunft: 'tg2', jetzt: new Date() });
  const gesendet = [];
  await u.api.abhakenNachziehen({ senden: async m => { gesendet.push(m); } });
  assert.match(gesendet[0].text, /✗ #99601: nicht geändert – .*gehört nicht zu einer Warenbestellung/);
  await u.api.abhakenNachziehen({ senden: async m => { gesendet.push(m); } });
  assert.equal(gesendet.length, 1);
});

test('Telegram-Abhaken: faellt Telegram aus, kommt die Rueckmeldung im naechsten Lauf - eingetragen wird nur einmal (Codex-Review #2830)', async () => {
  const u = umgebung();
  merkeAbhaken(u.dir, erkenneAbhaken('#99601 bestellt'), { herkunft: 'tg3', jetzt: new Date() });
  const r1 = await u.api.abhakenNachziehen({ senden: async () => { throw new Error('Telegram nicht erreichbar'); } });
  assert.deepEqual([r1.befehle, r1.gemeldet, r1.offen], [1, 0, 1]);
  assert.equal(leseAuftragsstatus(auftragsstatusPfad(u.dir))[positionKey(O, L)]?.status, 'bestellt');
  const gesendet = [];
  const r2 = await u.api.abhakenNachziehen({ senden: async m => { gesendet.push(m); } });
  assert.deepEqual([r2.befehle, r2.gemeldet, r2.offen], [0, 1, 0]);
  assert.match(gesendet[0].text, /✓ #99601: als bestellt vermerkt/);
  await u.api.abhakenNachziehen({ senden: async m => { gesendet.push(m); } });
  assert.equal(gesendet.length, 1);
  assert.equal(u.shopify(), 0);
});
