// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner und kein echter Shopify-Zugang (siehe _testumgebung.mjs).
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { versandAttrappe, BESTELLUNG, li } from '../../../operations/tests/versand-attrappe.mjs';
import { merkeVersandBefehl, erkenneVersandBefehl, versandFuerBericht, leseZustand } from '../../../operations/lib/versand-vorbereitung.mjs';

// Nur erfundene Daten: Bestellung #T5001 mit zwei Teppichboden-Positionen, Testkunde. Nichts geht ins Netz.
const position = n => ({
  id: li(n), sku: `T-TEST-${n}`, title: `Testboden ${n}`, variantTitle: 'Grau', quantity: 100, currentQuantity: 100, unfulfilledQuantity: 100,
  customAttributes: [{ key: 'Maße', value: '150 × 300 cm' }], originalUnitPriceSet: { shopMoney: { amount: '0.50', currencyCode: 'EUR' } },
  variant: { id: `gid://shopify/ProductVariant/${n}`, sku: `T-TEST-${n}`, title: 'Grau', metafields: { nodes: [] }, lieferant: { nodes: [] },
    product: { id: `gid://shopify/Product/${n}`, handle: `testboden-${n}`, title: `Testboden ${n}`, productType: 'Teppichboden', metafields: { nodes: [] }, grosshandel: { nodes: [] } } },
});
const bestellung = (versandart = 'Paketversand') => ({
  id: BESTELLUNG, name: '#T5001', createdAt: '2026-12-01T10:00:00Z', cancelledAt: null, tags: [], displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED',
  customAttributes: [], shippingLine: { title: versandart },
  customer: { id: 'gid://shopify/Customer/1', displayName: 'Testkunde', email: 'testkunde@example.invalid', phone: null },
  shippingAddress: { name: 'Testkunde', address1: 'Testweg 1', zip: '10115', city: 'Berlin', country: 'Germany', phone: '030 1234567' },
  totalPriceSet: { shopMoney: { amount: '60.00', currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: [position(1), position(2)] },
});
const ICH = { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' };
const INHABER = { name: 'Chef', rolle: 'inhaber' };

function umgebung({ versandart } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-versand-vorb-'));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: [bestellung(versandart)] }));
  const attrappe = versandAttrappe();
  const gesendet = [];
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, now: () => new Date('2026-12-04T10:00:00Z'),
    shopifyZugang: async () => ({ proxy: attrappe.proxy, art: 'client-credentials', scope: 'read_orders' }) });
  const setze = (payload, b = ICH) => api.einkaufAuftragsstatusSetzen(payload, b);
  const geliefert = async () => { for (const n of [1, 2]) await setze({ orderId: BESTELLUNG, lineItemId: li(n), status: 'geliefert' }); };
  return { dir, api, attrappe, setze, geliefert, gesendet, senden: async m => { gesendet.push(m); } };
}

test('GET: erst nach "Ware ist angekommen" ein Kandidat, mit Kopierblock und Weg; Rolle ohne Einblick sieht keine Betraege; Abholung nie', async () => {
  const u = umgebung();
  assert.equal(u.api.einkaufVersandVorbereitung(INHABER).kandidaten.length, 0);
  await u.geliefert();
  const r = u.api.einkaufVersandVorbereitung(INHABER);
  assert.equal(r.verfuegbar, true);
  assert.equal(r.kandidaten.length, 1);
  const [k] = r.kandidaten;
  assert.equal(k.nr, 'V1');
  assert.equal(k.bestellung, '#T5001');
  assert.equal(k.unterlagen.kopierBlock.felder[0].wert, 'Testkunde');
  assert.match(k.unterlagen.kopierBlock.text, /Referenz: #T5001/);
  assert.equal(k.unterlagen.spedition, null, 'GLS-Weg: kein Speditionstext');
  assert.equal(k.weg.weg, 'GLS');
  assert.equal(u.api.einkaufVersandVorbereitung(ICH).kandidaten[0].weg.kosten, null);
  const abholung = umgebung({ versandart: 'Abholung im Laden' });
  await abholung.geliefert();
  assert.equal(abholung.api.einkaufVersandVorbereitung(INHABER).kandidaten.length, 0);
});

test('Telegram-Befehl bucht ueber den Dialog-Weg: Sendungsnummer, Dienst, Kundenmail; zweimal derselbe Befehl bucht nur einmal; Rueckmeldung ohne Namen', async () => {
  const u = umgebung();
  await u.geliefert();
  u.api.einkaufVersandVorbereitung(INHABER); // vergibt V1
  merkeVersandBefehl(u.dir, erkenneVersandBefehl('V1 GLS 12345678901'), { jetzt: new Date('2026-12-04T10:00:00Z') });
  const r = await u.api.versandVorbereitungNachziehen({ senden: u.senden });
  assert.equal(r.befehle, 1);
  assert.equal(u.attrappe.buchungen().length, 1);
  const buchung = u.attrappe.buchungen()[0].variables.fulfillment;
  assert.deepEqual(buchung.trackingInfo, { number: '12345678901', company: 'GLS', url: 'https://www.gls-pakete.de/sendungsverfolgung?trackingNumber=12345678901&postCode=12345' });
  assert.equal(buchung.notifyCustomer, true);
  const status = u.api.einkaufAuftragsstatus().positionen;
  assert.equal(status[`${BESTELLUNG}::${li(1)}`].status, 'raus');
  assert.equal(status[`${BESTELLUNG}::${li(1)}`].versanddienst, 'GLS');
  assert.equal(status[`${BESTELLUNG}::${li(1)}`].shopifyVersand.status, 'gebucht');
  // Danach ist nichts mehr zu versenden; zweiter Lauf und nochmals derselbe Befehl buchen nichts.
  assert.equal(u.api.einkaufVersandVorbereitung(INHABER).kandidaten.length, 0);
  assert.equal(merkeVersandBefehl(u.dir, erkenneVersandBefehl('V1 GLS 12345678901')).neu, false);
  await u.api.versandVorbereitungNachziehen({ senden: u.senden });
  assert.equal(u.attrappe.buchungen().length, 1);
  const bericht = versandFuerBericht(u.dir, new Date('2026-12-04T10:01:00Z'));
  assert.equal(bericht.gebucht[0].zeile, 'V1 · #T5001 · GLS …8901 · in Shopify gebucht');
  assert.equal(JSON.stringify(leseZustand(u.dir).kandidaten).includes('Testkunde'), false);
});

test('Telegram-Befehl "abgeholt": raus ohne Kundenmail und ohne Sendungsnummer', async () => {
  const u = umgebung();
  await u.geliefert();
  u.api.einkaufVersandVorbereitung(INHABER);
  merkeVersandBefehl(u.dir, erkenneVersandBefehl('V1 abgeholt'), { jetzt: new Date('2026-12-04T10:00:00Z') });
  await u.api.versandVorbereitungNachziehen({ senden: u.senden });
  const buchung = u.attrappe.buchungen()[0].variables.fulfillment;
  assert.equal(buchung.notifyCustomer, false);
  assert.equal(buchung.trackingInfo, undefined);
});

test('Nachziehen ohne Bestelldaten oder ohne Befehle ist harmlos; schreibt den Schnappschuss; Rolle "lesen" darf nichts markieren', async () => {
  const leer = createApi({ gh: async () => '', root: os.tmpdir(), privatDirPath: fs.mkdtempSync(path.join(os.tmpdir(), 'cc-versand-leer-')), now: () => new Date('2026-12-04T10:00:00Z') });
  assert.equal((await leer.versandVorbereitungNachziehen()).uebersprungen, true);
  const u = umgebung();
  await u.geliefert();
  const r = await u.api.versandVorbereitungNachziehen({ senden: u.senden });
  assert.equal(r.kandidaten, 1);
  assert.equal(u.gesendet.length, 0, 'ohne Befehl keine Telegram-Nachricht');
  assert.deepEqual(versandFuerBericht(u.dir, new Date('2026-12-04T10:01:00Z')).heute.map(e => e.nr), ['V1']);
  await u.setze({ aktion: 'versandVorbereitet', orderId: BESTELLUNG, art: 'kopiert', weg: 'GLS' });
  await u.api.versandVorbereitungNachziehen({ senden: u.senden });
  assert.deepEqual(versandFuerBericht(u.dir, new Date('2026-12-04T10:01:00Z')).wartet.map(e => e.nr), ['V1']);
  await assert.rejects(() => u.setze({ aktion: 'versandVorbereitet', orderId: BESTELLUNG, art: 'kopiert' }, { name: 'Leser', rolle: 'lesen' }), /lesen/);
  await assert.rejects(() => u.setze({ aktion: 'versandVorbereitet', orderId: BESTELLUNG, art: 'egal' }), /Pflicht/);
  await assert.rejects(() => u.setze({ aktion: 'versandEntwurf', orderId: BESTELLUNG }), /nur bei GEL oder Spedition/);
});
