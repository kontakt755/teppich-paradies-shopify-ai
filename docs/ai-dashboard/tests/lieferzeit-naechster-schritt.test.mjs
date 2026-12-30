// #3650 Punkt 3: Der naechste Schritt ("Kunden › Zu tun", Kundenakte) rechnet beim Warten auf den Lieferanten mit
// derselben Lieferzeit wie die Listen im Einkauf (lib/ampel.mjs warteAmpel) - Stufe, Text und "faellig seit" aus
// einer Quelle. Vorher: Listen mit hinterlegter Lieferzeit, Schritt und Problemtext mit festen 7/14 Tagen.
// Nur erfundene Daten, Lieferanten-Pseudonyme.
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { aufbereiten } from '../../../operations/lib/bestelluebersicht.mjs';
import { zeitleiste, zeitleistenFuerModell } from '../../../operations/lib/auftragsverlauf.mjs';
import { auftragsstatusPfad, setzeStatus, leseAlle, positionKey } from '../../../operations/lib/auftragsstatus.mjs';
import { warteAmpel, schwellenFuerLieferzeit } from '../lib/ampel.mjs';

const tag = n => new Date(Date.UTC(2026, 0, n, 10)).toISOString();
const am = n => new Date(Date.UTC(2026, 0, n, 12));
const mf = (namespace, key, value) => ({ namespace, key, value });
const ware = (id, lieferant = 'A') => ({
  id: `gid://shopify/LineItem/${id}`, sku: `TEST-${lieferant}-${id}`, title: 'Testdiele Eiche', variantTitle: 'Natur', quantity: 2, currentQuantity: 2, unfulfilledQuantity: 2,
  customAttributes: [], originalUnitPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } },
  variant: { id: `gid://shopify/ProductVariant/${id}`, sku: `TEST-${lieferant}-${id}`, title: 'Natur',
    metafields: { nodes: [mf('einkauf', 'lieferant', lieferant), mf('einkauf', 'artikelnummer', `${lieferant}-4711`), mf('einkauf', 'bestelleinheit', 'paket'), mf('einkauf', 'route', 'SUPPLIER_TO_TP')] },
    lieferant: { nodes: [] }, product: { id: 'gid://shopify/Product/1', handle: 'testdiele', title: 'Testdiele Eiche', metafields: { nodes: [mf('custom', 'qm_pro_paket', '2,2')] }, grosshandel: { nodes: [] } } },
});
const muster = id => ({
  id: `gid://shopify/LineItem/${id}`, sku: `M-TEST-${id}`, title: 'Muster Testteppich', variantTitle: 'Grau', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
  customAttributes: [{ key: 'Produkt', value: 'Testteppich' }], originalUnitPriceSet: { shopMoney: { amount: '0.00', currencyCode: 'EUR' } },
  variant: { id: `gid://shopify/ProductVariant/9${id}`, sku: `M-TEST-${id}`, title: 'Grau', metafields: { nodes: [mf('einkauf', 'lieferant', 'A')] }, lieferant: { nodes: [] },
    product: { id: 'gid://shopify/Product/9', handle: 'muster', title: 'Muster', productType: 'Musterservice', metafields: { nodes: [] }, grosshandel: { nodes: [] } } },
});
const bestellung = (nr, zeilen) => ({
  id: `gid://shopify/Order/${nr}`, name: `#T${nr}`, createdAt: tag(1), cancelledAt: null,
  displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
  customer: { id: 'gid://shopify/Customer/1', displayName: 'Testkunde 1', email: 'testkunde1@example.invalid' },
  totalPriceSet: { shopMoney: { amount: '20.00', currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: zeilen },
});
const einAuftrag = order => aufbereiten({ orders: [order] }, { jetzt: am(1) }).auftraege[0];
// 15 Werktage = gelb ab 21, rot ab 28 Kalendertagen (lib/ampel.mjs schwellenFuerLieferzeit).
const lieferzeitFuer = id => (id === 'A' ? 15 : null);
/** Bestellt am 2. Januar; `nach` Tage spaeter nachsehen. */
const bestellt = (a, je = {}) => Object.fromEntries(a.positionen.map(p => [positionKey(a.id, p.lineItemId), { status: 'bestellt', bestelltAm: tag(je[p.lineItemId] ?? 2) }]));
const STUFE = { rot: 'problem', gelb: 'nachhaken' };

test('Ware beim Lieferanten: Stufe, Text und "faellig seit" folgen der hinterlegten Lieferzeit - an jedem Tag wie die Liste', () => {
  const a = einAuftrag(bestellung(1, [ware(1)]));
  assert.equal(a.positionen[0].lieferant, 'A');
  const statusAlle = bestellt(a);
  const eintrag = Object.values(statusAlle)[0];
  const bei = (t, opt = { lieferzeitFuer }) => zeitleiste(a, { statusAlle, ...opt, jetzt: am(2 + t) }).naechsterSchritt;
  assert.deepEqual(schwellenFuerLieferzeit(15), { nachhakenTage: 21, problemTage: 28 });
  for (let t = 0; t <= 40; t += 1) {
    const liste = warteAmpel(eintrag, { jetzt: am(2 + t), lieferzeitWerktage: 15, art: 'ware' });
    const s = bei(t);
    assert.equal(s.stufe, STUFE[liste.stufe] || 'warten', `Tag ${t}: Schritt und Liste zeigen dieselbe Stufe`);
    assert.equal(s.rot, liste.stufe === 'rot', `Tag ${t}: rot`);
    assert.equal(s.faelligSeitTagen, liste.stufe ? t - 21 : null, `Tag ${t}: faellig seit`);
  }
  // Vorher: ab Tag 7 "nachhaken", ab Tag 14 "Problem" - waehrend die Liste den Auftrag noch im Plan zeigte.
  assert.deepEqual([bei(10).stufe, bei(10).wer, bei(10).detail], ['warten', 'lieferant', 'Bestellt vor 10 Tagen.']);
  assert.equal(bei(20).stufe, 'warten');
  assert.equal(bei(21).text, 'Beim Lieferanten nachhaken: Ware seit 21 Tagen bestellt');
  assert.equal(bei(21).detail, 'Üblich ist weniger als 21 Tage – ab 28 Tagen ist es ein Problem.');
  assert.equal(bei(28).text, 'Problem: Ware seit 28 Tagen bestellt und nicht da');
  assert.equal(bei(28).detail, 'Üblich ist weniger als 21 Tage – ab 28 Tagen ist es ein Problem.');
  // Ohne hinterlegte Lieferzeit bleibt alles bei 7/14.
  for (const opt of [{}, { lieferzeitFuer: () => null }]) {
    assert.deepEqual([bei(6, opt).stufe, bei(7, opt).stufe, bei(14, opt).stufe], ['warten', 'nachhaken', 'problem']);
    assert.equal(bei(7, opt).faelligSeitTagen, 0);
    assert.equal(bei(14, opt).detail, 'Üblich ist weniger als 7 Tage – ab 14 Tagen ist es ein Problem.');
  }
});

test('Muster bleiben bei 7/14 Tagen, auch wenn der Lieferant eine Lieferzeit hat (Inhaber 22.12.2026)', () => {
  const a = einAuftrag(bestellung(2, [muster(1)]));
  const statusAlle = bestellt(a);
  const bei = t => zeitleiste(a, { statusAlle, lieferzeitFuer: () => 15, jetzt: am(2 + t) }).naechsterSchritt;
  assert.deepEqual([bei(6).stufe, bei(7).stufe, bei(14).stufe], ['warten', 'nachhaken', 'problem']);
  assert.equal(bei(14).detail, 'Üblich ist weniger als 7 Tage – ab 14 Tagen ist es ein Problem.');
});

test('Mehrere Lieferanten in einem Auftrag: es zaehlt die dringendste Position, nicht die am laengsten bestellte', () => {
  const a = einAuftrag(bestellung(3, [ware(1, 'A'), ware(2, 'B')]));
  const [pa, pb] = a.positionen;
  assert.deepEqual([pa.lieferant, pb.lieferant], ['A', 'B']);
  // A (15 Werktage) seit 20 Tagen bestellt: im Plan. B (ohne Angabe) seit 8 Tagen: nachhaken.
  const statusAlle = bestellt(a, { [pa.lineItemId]: 2, [pb.lineItemId]: 14 });
  const s = zeitleiste(a, { statusAlle, lieferzeitFuer, jetzt: am(22) }).naechsterSchritt;
  assert.deepEqual([s.stufe, s.wartetSeitTagen, s.faelligSeitTagen], ['nachhaken', 8, 1]);
  assert.equal(s.detail, 'Üblich ist weniger als 7 Tage – ab 14 Tagen ist es ein Problem.');
  // Beide ohne Stufe: wie bisher die laenger bestellte.
  assert.equal(zeitleiste(a, { statusAlle, lieferzeitFuer, jetzt: am(18) }).naechsterSchritt.wartetSeitTagen, 16);
});

test('zeitleistenFuerModell und der Server reichen die Lieferzeit aus den Stammdaten durch', () => {
  const order = bestellung(4, [ware(1)]);
  const modell = aufbereiten({ orders: [order] }, { jetzt: am(1) });
  const a = modell.auftraege[0];
  const m = zeitleistenFuerModell(modell, { statusAlle: bestellt(a), lieferzeitFuer, jetzt: am(12) });
  assert.equal(m.get(a.id).naechsterSchritt.stufe, 'warten');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-lieferzeit-'));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'lieferanten'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: [order] }));
  const uhr = { jetzt: am(12) };
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, now: () => uhr.jetzt });
  setzeStatus(auftragsstatusPfad(dir), { orderId: a.id, lineItemId: a.positionen[0].lineItemId, status: 'bestellt', actor: 'Mitarbeiter 1', jetzt: new Date(tag(2)) });
  assert.equal(Object.values(leseAlle(auftragsstatusPfad(dir)))[0].status, 'bestellt');
  const schritt = () => api.kundenBestellungen().zeilen.find(z => z.orderId === a.id).naechsterSchritt;
  // Ohne Stammdaten: 7/14 wie bisher.
  assert.equal(schritt().stufe, 'nachhaken');
  fs.writeFileSync(path.join(dir, 'lieferanten', 'stammdaten.json'), JSON.stringify({ version: 1, lieferanten: { A: { name: 'Lieferant A', lieferzeitWerktage: 15 } } }));
  assert.deepEqual([schritt().stufe, schritt().wer], ['warten', 'lieferant']);
  uhr.jetzt = am(23);
  assert.equal(schritt().detail, 'Üblich ist weniger als 21 Tage – ab 28 Tagen ist es ein Problem.');
  // Beschaedigte Stammdaten halten die Zeitleiste nicht auf: wieder 7/14.
  fs.writeFileSync(path.join(dir, 'lieferanten', 'stammdaten.json'), '{ kaputt');
  assert.equal(schritt().stufe, 'problem');
});
