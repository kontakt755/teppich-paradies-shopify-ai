// Versandweg je Muster (Muster #1247, 01.12.2026) durch den ganzen Server: Packstation, Korrektur,
// Bestaetigung "vom Hersteller verschickt", Restposten-Regel - jeweils nach Speichern und Neuladen
// (neue createApi-Instanz auf demselben Ordner). Nur erfundene Kunden, Artikel und IDs; die Shopify-Attrappe
// belegt, dass nichts gebucht wird.
import './_testumgebung.mjs'; // vor Server-Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { versandAttrappe, fo } from '../../../operations/tests/versand-attrappe.mjs';

const li = n => `gid://shopify/LineItem/${n}`;
const orderId = n => `gid://shopify/Order/${n}`;
const ICH = { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' };
const LESEN = { name: 'Gast', rolle: 'lesen' };

const quelle = (id, sku, handle, titel) => ({ id: `gid://shopify/ProductVariant/${id}`, sku, title: 'Sand', metafields: { nodes: [] },
  product: { id: `gid://shopify/Product/${id}`, handle, title: titel, productType: 'Teppichboden', metafields: { nodes: [] } } });
// Herstellerware (Direktroute faellt hier nicht ins Gewicht: der Weg kommt aus dem Vermerk) und ein Restposten (SKU der Rolle).
const QUELLEN = [quelle(100, 'HERSTELLER-SAND', 'testlinea-sand', 'Testlinea Sand'), quelle(200, 'REST-28-VOR-ROLLE', 'rest-restposten', 'Testrest Restposten')];
const muster = (n, quellId) => ({ id: li(n), sku: 'TP-MUSTER-000', title: 'Kostenloses Muster', variantTitle: null, quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
  customAttributes: [{ key: '_Quellvariante_ID', value: String(quellId) }], originalUnitPriceSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } },
  variant: { id: 'gid://shopify/ProductVariant/900', sku: 'TP-MUSTER-000', title: 'Default Title', metafields: { nodes: [] }, product: { handle: 'kostenloses-muster', title: 'Kostenloses Muster', productType: 'Musterservice', metafields: { nodes: [] } } } });
const bestellung = (n, name, zeilen) => ({ id: orderId(n), name: `#T${n}`, createdAt: '2026-10-18T06:00:00Z', cancelledAt: null, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', tags: [], customAttributes: [],
  customer: { id: `gid://shopify/Customer/${n}`, displayName: name, email: `kunde${n}@example.invalid` },
  shippingAddress: { name, address1: `Testweg ${n}`, address2: null, zip: '00000', city: 'Musterstadt', country: 'Germany' },
  totalPriceSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: zeilen } });

// #T7001 gemischt (wie #1247): Muster 1 = Herstellermuster, direkt an die Kundin bestellt; Muster 2 = Restposten.
// #T7002 Herstellermuster, zu uns bestellt. #T7003 bestellt, nirgends vermerkt. #T7004 nur Restposten.
const ORDERS = [
  bestellung(7001, 'Anna Test', [muster(1, 100), muster(2, 200)]),
  bestellung(7002, 'Berta Test', [muster(3, 100)]),
  bestellung(7003, 'Jana Test', [muster(4, 100)]),
  bestellung(7004, 'Rene Test', [muster(5, 200)]),
];
const key = (n, m) => `${orderId(n)}::${li(m)}`;

function umgebung(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-musterweg-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'));
  fs.mkdirSync(path.join(dir, 'lexikon'));
  fs.writeFileSync(path.join(dir, 'bestelluebersicht/orders.json'), JSON.stringify({ orders: ORDERS, quellvarianten: QUELLEN }));
  fs.writeFileSync(path.join(dir, 'lexikon/produkte.json'), JSON.stringify({ produkte: QUELLEN.map(q => ({ handle: q.product.handle, titel: q.product.title, eigenschaften: { marke: 'Testlinea' },
    varianten: [{ id: q.id, sku: q.sku, farbe: 'Sand', titel: 'Sand', einkauf: { produktname: `Lieferant ${q.product.title}`, farbnummer: '7' } }] })) }));
  fs.writeFileSync(path.join(dir, 'auftragsstatus.json'), JSON.stringify({ positionen: {
    [key(7001, 1)]: { orderId: orderId(7001), lineItemId: li(1), status: 'bestellt', bestelltAm: '2026-10-19T08:00:00Z', bestelltVon: 'Musterautomatik', ueber: 'kunde', ueberQuelle: 'musterautomatik' },
    [key(7002, 3)]: { orderId: orderId(7002), lineItemId: li(3), status: 'bestellt', bestelltAm: '2026-10-19T08:00:00Z', bestelltVon: 'tobias', ueber: 'laden', ueberQuelle: 'bestellnachricht' },
    [key(7003, 4)]: { orderId: orderId(7003), lineItemId: li(4), status: 'bestellt', bestelltAm: '2026-10-19T08:00:00Z', bestelltVon: 'tobias' },
  } }));
  const attrappe = versandAttrappe({ fos: [fo('1', [{ n: 1 }, { n: 2 }])] });
  const verboten = () => assert.fail('Kein gh, kein Neuaufbau');
  // Jeder Aufruf eine frische Instanz: beweist, dass alles auf der Platte steht und nicht im Speicher.
  const neu = () => createApi({ root: dir, privatDirPath: dir, gh: verboten, rebuild: verboten, now: () => new Date('2026-10-21T12:00:00Z'),
    shopifyZugang: async () => ({ proxy: attrappe.proxy, art: 'client-credentials', scope: 'write_orders' }) });
  const umschlaege = () => neu().kundenMusterPacken().kunden;
  const je = name => umschlaege().filter(k => k.name === name);
  const datei = () => JSON.parse(fs.readFileSync(path.join(dir, 'auftragsstatus.json'), 'utf8')).positionen;
  return { dir, attrappe, neu, umschlaege, je, datei };
}

test('#1247: das Herstellermuster geht direkt zur Kundin, das Restposten-Muster aus dem Laden bekommt einen eigenen Packumschlag', t => {
  const u = umgebung(t);
  const anna = u.je('Anna Test');
  assert.equal(anna.length, 2, 'zwei Umschlaege: getrennt bearbeitet');
  const direkt = anna.find(k => k.direktversand), packen = anna.find(k => !k.direktversand);
  assert.deepEqual(direkt.muster.map(m => [m.weg, m.herstellerVersand, m.direkt]), [['hersteller_kunde', 'bestellt', true]], 'bestellt, aber noch kein Versandnachweis');
  assert.equal(direkt.nurDirekt, true);
  assert.deepEqual(packen.muster.map(m => [m.weg, m.stand]), [['eigen', 'zuschneiden']], 'Restposten: im Laden, aber noch nicht zugeschnitten oder gepackt');
  assert.equal(packen.bereich, 'warten');
  assert.equal(packen.direktversand, false);
  assert.notEqual(direkt.packSchluessel, packen.packSchluessel);
});

test('Herstellerauftrag mit Lieferung zu uns, mit Direktversand und mit ungeklaertem Weg werden je Muster unterschieden', t => {
  const u = umgebung(t);
  const zuUns = u.je('Berta Test')[0], ungeklaert = u.je('Jana Test')[0];
  assert.deepEqual([zuUns.muster[0].weg, zuUns.bereich], ['hersteller_uns', 'warten'], 'kommt zu uns: wartet auf Ware');
  assert.deepEqual([ungeklaert.muster[0].weg, ungeklaert.bereich, ungeklaert.wegUngeklaert], ['ungeklaert', 'klaeren', true]);
  assert.match(ungeklaert.hinweise[0], /Versandweg ungeklärt/);
});

test('Korrektur des ungeklaerten Wegs bleibt nach Neuladen erhalten und erzeugt keinen Versand', async t => {
  const u = umgebung(t);
  const vorher = JSON.stringify(u.datei()[key(7002, 3)]);
  const r = await u.neu().einkaufAuftragsstatusSetzen({ aktion: 'direktversand', orderId: orderId(7003), lineItemId: li(4), ueber: 'kunde' }, ICH);
  assert.equal(r.ok, true);
  const gespeichert = u.datei()[key(7003, 4)];
  assert.deepEqual([gespeichert.status, gespeichert.ueber, gespeichert.ueberQuelle], ['bestellt', 'kunde', 'korrektur']);
  assert.equal(gespeichert.herstellerVersand, undefined, 'Korrektur ist keine Versandbestaetigung');
  const m = u.je('Jana Test')[0].muster[0];
  assert.deepEqual([m.weg, m.wegBelegt, m.herstellerVersand], ['hersteller_kunde', true, 'bestellt']);
  assert.equal(u.je('Jana Test')[0].nurDirekt, true);
  // Andere Positionen bleiben unangetastet, Shopify wurde nie gerufen.
  assert.equal(JSON.stringify(u.datei()[key(7002, 3)]), vorher);
  assert.equal(u.attrappe.buchungen().length, 0);
  // Und wieder anders: kommt doch zu uns.
  await u.neu().einkaufAuftragsstatusSetzen({ aktion: 'direktversand', orderId: orderId(7003), lineItemId: li(4), ueber: 'laden' }, ICH);
  assert.equal(u.je('Jana Test')[0].muster[0].weg, 'hersteller_uns');
});

test('"Vom Hersteller verschickt" ist eine getrennte Bestaetigung: kein Schritt raus, keine Buchung, nur mit Direktvermerk, nur fuer Schreibrechte', async t => {
  const u = umgebung(t);
  await assert.rejects(u.neu().einkaufAuftragsstatusSetzen({ aktion: 'herstellerVersand', orderId: orderId(7001), lineItemId: li(1), an: true }, LESEN), e => e.status === 403);
  assert.equal(u.datei()[key(7001, 1)].herstellerVersand, undefined);
  const r = await u.neu().einkaufAuftragsstatusSetzen({ aktion: 'herstellerVersand', orderId: orderId(7001), lineItemId: li(1), an: true, datum: '2026-10-20' }, ICH);
  assert.equal(r.ok, true);
  const e = u.datei()[key(7001, 1)];
  assert.deepEqual([e.status, e.herstellerVersand.am, e.herstellerVersand.von, e.herstellerVersand.quelle], ['bestellt', '2026-10-20', 'Mitarbeiter 1', 'manuell'], 'Schritt bleibt "bestellt"');
  assert.equal(e.shopifyVersand, undefined);
  assert.equal(e.rausAm, undefined);
  assert.equal(u.attrappe.buchungen().length, 0, 'keine Shopify-Buchung, keine Kundenmail');
  const m = u.je('Anna Test').find(k => k.direktversand).muster[0];
  assert.deepEqual([m.herstellerVersand, m.herstellerVerschicktAm], ['verschickt', '2026-10-20']);
  // Zuruecknehmen.
  await u.neu().einkaufAuftragsstatusSetzen({ aktion: 'herstellerVersand', orderId: orderId(7001), lineItemId: li(1), an: false }, ICH);
  assert.equal(u.datei()[key(7001, 1)].herstellerVersand, undefined);
  // Nur bei "direkt an den Kunden": zu uns bestellt oder ungeklaert -> 409, nichts geschrieben.
  for (const [n, m] of [[7002, 3], [7003, 4]]) {
    const vor = JSON.stringify(u.datei()[key(n, m)]);
    await assert.rejects(u.neu().einkaufAuftragsstatusSetzen({ aktion: 'herstellerVersand', orderId: orderId(n), lineItemId: li(m), an: true }, ICH), e2 => e2.status === 409);
    assert.equal(JSON.stringify(u.datei()[key(n, m)]), vor);
  }
});

test('Wechsel von "direkt zum Kunden" auf "kommt zu uns" nimmt eine fruehere Versandbestaetigung zurueck', async t => {
  const u = umgebung(t);
  await u.neu().einkaufAuftragsstatusSetzen({ aktion: 'herstellerVersand', orderId: orderId(7001), lineItemId: li(1), an: true }, ICH);
  await u.neu().einkaufAuftragsstatusSetzen({ aktion: 'direktversand', orderId: orderId(7001), lineItemId: li(1), ueber: 'laden' }, ICH);
  const e = u.datei()[key(7001, 1)];
  assert.deepEqual([e.ueber, e.herstellerVersand], ['laden', undefined]);
});

test('Restposten-Regel: nie beim Hersteller bestellen, Vermerk "direkt zum Kunden" und Herkunft "beim Lieferanten" werden abgelehnt', async t => {
  const u = umgebung(t);
  const rene = u.je('Rene Test')[0];
  assert.deepEqual([rene.muster[0].weg, rene.muster[0].stand, rene.muster[0].automatikGrund ?? null], ['eigen', 'zuschneiden', null]);
  assert.equal(rene.muster[0].ampel.stufe, null, 'kein "Nicht bestellt"');
  await assert.rejects(u.neu().einkaufAuftragsstatusSetzen({ aktion: 'direktversand', orderId: orderId(7004), lineItemId: li(5), ueber: 'kunde' }, ICH), e => e.status === 409 && /Restposten/.test(e.message));
  await assert.rejects(u.neu().einkaufAuftragsstatusSetzen({ aktion: 'musterHerkunft', orderId: orderId(7004), lineItemId: li(5), herkunft: 'lieferant' }, ICH), e => e.status === 409 && /Restposten/.test(e.message));
  assert.equal(u.datei()[key(7004, 5)], undefined, 'es wurde nichts bestellt');
  // Er ist erst nach dem Haken (zugeschnitten und eingelegt) packbereit - der Restposten allein reicht nicht.
  assert.equal(rene.bereich, 'warten');
  await u.neu().kundenMusterPackenSchreiben({ packSchluessel: rene.packSchluessel, aktion: 'haken', lineItemIds: [li(5)], an: true }, ICH);
  assert.equal(u.je('Rene Test')[0].bereich, 'packen');
  assert.equal(u.attrappe.buchungen().length, 0, 'auch der Haken verschickt nichts');
});

test('Die Packstation bucht beim Packen nur die Muster des Packumschlags - nie das noch nicht bestaetigte Herstellermuster', async t => {
  const u = umgebung(t);
  const packen = u.je('Anna Test').find(k => !k.direktversand);
  await u.neu().kundenMusterPackenSchreiben({ packSchluessel: packen.packSchluessel, aktion: 'haken', lineItemIds: [li(2)], an: true }, ICH);
  const bereit = u.je('Anna Test').find(k => !k.direktversand);
  assert.equal(bereit.bereich, 'packen');
  await u.neu().kundenMusterPackenSetzen({ packSchluessel: bereit.packSchluessel, aktion: 'gepackt', gepackt: true }, ICH);
  const e = u.datei();
  assert.equal(e[key(7001, 1)].status, 'bestellt', 'das Herstellermuster bleibt "bestellt"');
  assert.equal(e[key(7001, 1)].rausAm, undefined);
  // Der Direktumschlag laesst sich nicht als gepackt eintragen.
  const direkt = u.je('Anna Test').find(k => k.direktversand);
  await assert.rejects(async () => u.neu().kundenMusterPackenSetzen({ packSchluessel: direkt.packSchluessel, aktion: 'gepackt', gepackt: true, alleEingelegt: true, lineItemIds: [li(1)] }, ICH), e2 => e2.status === 409);
});
