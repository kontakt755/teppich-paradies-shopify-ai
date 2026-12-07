// Mehrere Muster auf einmal zuordnen (Packstation, 04.12.2026): Diktat -> eindeutige Treffer abhaken, Rest melden.
// Nur erfundene Daten.
import './_testumgebung.mjs'; // vor Server-Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { musterZuordnen, zuordnenPosten } from '../lib/muster-packen.mjs';

test('Diktat zerlegen: Name gilt fuer folgende Nummern, ohne Nummer unklar', () => {
  assert.deepEqual(zuordnenPosten('Princessa 3S57, 3S58, Astro 764 und Damos 83').map(p => [p.name, p.nummer]),
    [['Princessa', '3S57'], ['Princessa', '3S58'], ['Astro', '764'], ['Damos', '83']]);
  assert.deepEqual(zuordnenPosten('Velluna').map(p => [p.name, p.nummer]), [['Velluna', null]]);
});

const muster = (id, { serie, farbe, produktname, farbnummer, sku = `${serie}-${farbe}` }, extra = {}) => ({ lineItemId: id, abgehakt: null, gesperrt: null,
  etikett: { serie, farbe, sku }, vorher: { produktname, farbnummer }, bestellt: { titel: serie, farbe }, ...extra });
const k = (pk, name, liste, extra = {}) => ({ packSchluessel: pk, name, bereich: 'packen', bestellungen: [{ orderName: `#${pk}` }], muster: liste, ...extra });

test('Zuordnen: Lieferanten- und Shopname, fuehrende Nullen, mehrdeutig nie raten, ohne Umschlag', () => {
  const liste = [
    k('1223', 'Kunde A', [muster('a1', { serie: 'Prinzessin', farbe: '3S57', produktname: 'Princessa', farbnummer: '3S57' }), muster('a2', { serie: 'Prinzessin', farbe: '3S58', produktname: 'Princessa', farbnummer: '3S58' })]),
    k('1248', 'Kunde B', [muster('b1', { serie: 'Velluna', farbe: '764', produktname: 'ASTRO', farbnummer: '0764' }), muster('b2', { serie: 'Doma', farbe: '83', produktname: 'DAMOS', farbnummer: '83' })]),
    k('1300', 'Kunde C', [muster('c1', { serie: 'Kora', farbe: '5', produktname: 'Kora', farbnummer: '5' })]),
    k('1301', 'Kunde D', [muster('d1', { serie: 'Kora', farbe: '5', produktname: 'Kora', farbnummer: '5' })]),
    k('1400', 'Kunde E', [muster('e1', { serie: 'Lino', farbe: '1', produktname: 'Lino', farbnummer: '1' })], { bereich: 'gepackt' }),
  ];
  const r = musterZuordnen(liste, 'Princessa 3S57, 3S58, Velluna 764, Damos 83, Kora 5, Lino 1, Astro 999, 12');
  assert.deepEqual(r.posten.map(p => p.status), ['treffer', 'treffer', 'treffer', 'treffer', 'mehrdeutig', 'ohne-umschlag', 'ohne-umschlag', 'ohne-umschlag']);
  // Lino liegt nur im gepackten Umschlag; "12" erbt den Namen "Astro".
  assert.equal(r.posten[7].name, 'Astro');
  assert.deepEqual([...r.haken.entries()], [['1223', ['a1', 'a2']], ['1248', ['b1', 'b2']]]);
  assert.equal(r.posten[4].kandidaten.length, 2);
});

test('Dasselbe Muster zweimal im selben Umschlag ist eindeutig; schon eingelegt wird gemeldet', () => {
  const zwei = [k('1', 'Kunde', [muster('x1', { serie: 'Kora', farbe: '5', produktname: 'Kora', farbnummer: '5' }), muster('x2', { serie: 'Kora', farbe: '5', produktname: 'Kora', farbnummer: '5' }, { abgehakt: { zeit: 'z' } })])];
  const r = musterZuordnen(zwei, 'Kora 05, Kora 5');
  assert.deepEqual(r.posten.map(p => p.status), ['treffer', 'eingelegt']);
});

// API: gleiche Testumgebung wie packstation-versandmail (Bestellung #T5001 mit zwei gleichen Mustern).
const quelle = { id: 'gid://shopify/ProductVariant/100', sku: 'ORIG-B', title: 'Sand', metafields: { nodes: [] }, product: { id: 'gid://shopify/Product/100', handle: 'testlinea-sand', title: 'Testlinea Sand – Klickvinyl', productType: 'Klickvinyl', metafields: { nodes: [] } } };
const li = n => `gid://shopify/LineItem/${n}`;
const pos = n => ({ id: li(n), sku: 'TP-MUSTER-000', title: 'Kostenloses Muster', variantTitle: null, quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
  customAttributes: [{ key: '_Quellvariante_ID', value: '100' }], originalUnitPriceSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } },
  variant: { id: 'gid://shopify/ProductVariant/900', sku: 'TP-MUSTER-000', title: 'Default Title', metafields: { nodes: [] }, product: { handle: 'kostenloses-muster', title: 'Kostenloses Muster', productType: 'Musterservice', metafields: { nodes: [] } } } });
const bestellung = { id: 'gid://shopify/Order/5001', name: '#T5001', createdAt: '2026-10-18T06:00:00Z', cancelledAt: null, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', tags: [], customAttributes: [],
  customer: { id: 'gid://shopify/Customer/700', displayName: 'Testkunde Packen', email: 'packen@example.invalid' },
  shippingAddress: { name: 'Testkunde Packen', address1: 'Testweg 7', address2: null, zip: '00000', city: 'Musterstadt', country: 'Germany' },
  totalPriceSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: [pos(1), pos(2)] } };

function umgebung(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-packstation-zuordnen-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'));
  fs.mkdirSync(path.join(dir, 'lexikon'));
  fs.writeFileSync(path.join(dir, 'bestelluebersicht/orders.json'), JSON.stringify({ orders: [bestellung], quellvarianten: [quelle] }));
  fs.writeFileSync(path.join(dir, 'lexikon/produkte.json'), JSON.stringify({ produkte: [{ handle: 'testlinea-sand', titel: 'Testlinea Sand – Klickvinyl', eigenschaften: { marke: 'Testlinea' },
    varianten: [{ id: quelle.id, sku: quelle.sku, farbe: 'Sand', titel: 'Sand', einkauf: { produktname: 'Lieferant Sand 2mm', farbnummer: '7' } }] }] }));
  const verboten = () => assert.fail('Zuordnen darf weder gh noch Shopify noch einen Neuaufbau anstossen');
  return createApi({ root: dir, privatDirPath: dir, gh: verboten, rebuild: verboten, shopifyZugang: verboten, now: () => new Date('2026-10-21T12:00:00Z') });
}

test('API zuordnen: hakt eindeutige Treffer ab, meldet vollstaendig, verschickt nichts; Rolle lesen 403', async t => {
  const api = umgebung(t);
  const ICH = { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' };
  await assert.rejects(api.kundenMusterPackenSchreiben({ aktion: 'zuordnen', text: 'Lieferant 7' }, { name: 'Gast', rolle: 'lesen' }), e => e.status === 403);
  await assert.rejects(api.kundenMusterPackenSchreiben({ aktion: 'zuordnen', text: '  ' }, ICH), e => e.status === 400);
  const r1 = await api.kundenMusterPackenSchreiben({ aktion: 'zuordnen', text: 'Lieferant 007' }, ICH);
  assert.deepEqual(r1.posten.map(p => p.status), ['treffer']);
  assert.equal(r1.umschlaege[0].vollstaendig, false);
  assert.equal(r1.umschlaege[0].fehlt.length, 1);
  const r2 = await api.kundenMusterPackenSchreiben({ aktion: 'zuordnen', text: 'Testlinea 7, Lieferant 9' }, ICH);
  assert.deepEqual(r2.posten.map(p => p.status), ['treffer', 'ohne-umschlag']);
  assert.equal(r2.umschlaege[0].vollstaendig, true);
  const k = api.kundenMusterPacken().kunden[0];
  assert.ok(k.muster.every(m => m.abgehakt), 'beide Muster abgehakt');
  assert.ok(!k.gepackt, 'Gepackt bleibt der Klick des Menschen');
});
