// Sync "nur Geaendertes" (sync/orders.mjs fetchOrdersGeaendert) gegen den vollen Abruf: auf denselben
// Attrappen-Daten muss derselbe Stand in orders.json und erfuellung.json stehen. Kein Shopify-Zugriff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ORDERS_QUERY, ORDER_IDS_QUERY, BEZUG_QUERY, ORDER_AGREEMENTS_QUERY, BASIS_ROLLEN_QUERY, FESTPREIS_QUELLEN_QUERY,
  fetchOrdersGeaendert, unvollstaendigeBestellungen, RESERVE_ANTEIL,
} from '../sync/orders.mjs';
import { TEIL_FN } from '../scripts/aktualisieren.mjs';

process.env.TP_ENV_LOCAL = path.join(os.tmpdir(), 'tp-test-kein-zugang', '.env.local');
for (const k of ['SHOPIFY_ADMIN_TOKEN', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET']) delete process.env[k];

const tag = 24 * 60 * 60 * 1000;
const vor = (ms) => new Date(Date.now() - ms).toISOString();
const kopie = (x) => JSON.parse(JSON.stringify(x));
const nr = (gid) => Number(String(gid).split('/').pop());

/**
 * Attrappe der Admin API: Bestellungen verweisen auf Varianten und Kunden, die beim Abruf live
 * eingesetzt werden (wie bei Shopify: eine Produktaenderung setzt updatedAt der Bestellung nicht).
 * `relevant` steht fuer die Abgrenzung von baueRelevantQuery.
 */
function attrappe() {
  // kaputt.basis / kaputt.agreements: diese Abfrage scheitert (wie "Throttled" nach dem einen Neuversuch).
  const s = { orders: new Map(), varianten: new Map(), kunden: new Map(), basis: new Map(), aufrufe: [], kaputt: { basis: false, agreements: false } };
  const variante = (id) => (s.varianten.has(id) ? kopie(s.varianten.get(id)) : null);
  const alsApi = (o) => ({
    ...kopie(o.daten),
    id: o.id, createdAt: o.createdAt, updatedAt: o.updatedAt,
    customer: o.kunde ? kopie(s.kunden.get(o.kunde) ?? null) : null,
    lineItems: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: o.positionen.map((p) => ({ ...kopie(p), variant: p.variante ? variante(p.variante) : null })) },
  });
  const seite = (liste, first, after) => {
    const ab = after ? Number(after) : 0;
    const nodes = liste.slice(ab, ab + first);
    const weiter = ab + first < liste.length;
    return { pageInfo: { hasNextPage: weiter, endCursor: weiter ? String(ab + first) : null }, nodes };
  };
  const auswahl = (query) => {
    const alle = [...s.orders.values()].sort((a, b) => nr(a.id) - nr(b.id));
    const ids = [...String(query).matchAll(/\(id:(\d+)\)/g)].map((m) => Number(m[1]));
    if (ids.length) return alle.filter((o) => ids.includes(nr(o.id)));
    assert.match(String(query), /^\(created_at:>=/, 'Abgrenzung wie baueRelevantQuery');
    return alle.filter((o) => o.relevant);
  };
  const proxy = {
    async execute(query, v = {}) {
      s.aufrufe.push(query === ORDERS_QUERY ? `orders:${v.query?.startsWith('(id:') ? 'ids' : 'relevant'}` : (query.match(/query (\w+)/)?.[1] ?? '?'));
      if (query === ORDERS_QUERY) return { orders: seite(auswahl(v.query).map(alsApi), v.first, v.after) };
      if (query === ORDER_IDS_QUERY) return { orders: seite(auswahl(v.query).map((o) => ({ id: o.id, updatedAt: o.updatedAt })), v.first, v.after) };
      if (query === BEZUG_QUERY || query.includes('OpsQuellvarianten') || query === FESTPREIS_QUELLEN_QUERY) {
        return { nodes: v.ids.map((id) => (s.kunden.has(id) && query === BEZUG_QUERY ? kopie(s.kunden.get(id)) : variante(id))) };
      }
      if (query === ORDER_AGREEMENTS_QUERY && s.kaputt.agreements) throw new Error('Shopify GraphQL: Throttled');
      if (query === BASIS_ROLLEN_QUERY && s.kaputt.basis) throw new Error('Shopify GraphQL: Throttled');
      if (query === ORDER_AGREEMENTS_QUERY) return { nodes: v.ids.map((id) => ({ id, agreements: { pageInfo: { hasNextPage: false }, nodes: [] } })) };
      if (query === BASIS_ROLLEN_QUERY) return { product: { id: v.id, variants: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: kopie(s.basis.get(v.id) ?? []) } } };
      if (query.includes('OpsLieferanten')) return { metaobjects: { nodes: [{ id: 'gid://shopify/Metaobject/1', kuerzel: { value: 'A' } }] } };
      throw new Error(`Attrappe kennt die Abfrage nicht: ${query.slice(0, 60)}`);
    },
  };
  return { s, proxy };
}

const mf = (namespace, key, value) => ({ namespace, key, type: 'single_line_text_field', value });
function varianteDaten(id, artikel, extra = {}) {
  return {
    id: `gid://shopify/ProductVariant/${id}`, sku: `SKU-${id}`, title: 'Grau', image: null,
    metafields: { nodes: [mf('einkauf', 'artikelnummer', artikel)] }, lieferant: { nodes: [] }, custom: { nodes: [] },
    product: { id: `gid://shopify/Product/${id}`, handle: `p-${id}`, title: `Produkt ${id}`, productType: 'Teppichboden',
      featuredMedia: { preview: { image: { url: `https://cdn.example/${id}.jpg`, altText: null } } },
      metafields: { nodes: [] }, grosshandel: { nodes: [] }, formzuschlag: null, einfassBasis: null, florKonstruktion: null, florKlasse: null, ...extra },
  };
}

function aufbauen() {
  const a = attrappe();
  const { s } = a;
  for (const [id, art] of [[11, 'A-100'], [12, 'A-200'], [13, 'A-300'], [14, 'A-400']]) s.varianten.set(`gid://shopify/ProductVariant/${id}`, varianteDaten(id, art));
  // Teppich nach Mass: Rollenbreiten stehen am Teppichboden dahinter (service.einfass_basis).
  s.varianten.set('gid://shopify/ProductVariant/15', varianteDaten(15, 'A-500', { einfassBasis: mf('service', 'einfass_basis', 'gid://shopify/Product/99') }));
  s.basis.set('gid://shopify/Product/99', [{ selectedOptions: [{ name: 'Farbe', value: 'Grau' }], rb: { value: '4' }, artikelnummer: { value: 'R-400' } }]);
  s.kunden.set('gid://shopify/Customer/1', { id: 'gid://shopify/Customer/1', displayName: 'Kunde Eins', email: 'kunde@example.com', phone: null, numberOfOrders: '1' });
  s.kunden.set('gid://shopify/Customer/2', { id: 'gid://shopify/Customer/2', displayName: 'Kundin Zwei', email: 'kundin@example.com', phone: null, numberOfOrders: '2' });
  const order = (n, { variante, kunde = null, alterTage = 3, relevant = true, geaendertVorMs = 2 * tag, status = 'UNFULFILLED' }) => s.orders.set(`gid://shopify/Order/${n}`, {
    id: `gid://shopify/Order/${n}`, createdAt: vor(alterTage * tag), updatedAt: vor(geaendertVorMs), relevant, kunde,
    daten: { name: `#${n}`, cancelledAt: null, displayFulfillmentStatus: status, displayFinancialStatus: 'PAID', tags: [], fulfillments: [], refunds: [], metafields: { nodes: [] } },
    positionen: [{ id: `gid://shopify/LineItem/${n}`, sku: null, title: 'Position', quantity: 1, customAttributes: [{ key: '_Quellvariante_ID', value: '14' }], lineItemGroup: null, image: null, variante }],
  });
  order(1, { variante: 'gid://shopify/ProductVariant/11', kunde: 'gid://shopify/Customer/1' });
  order(2, { variante: 'gid://shopify/ProductVariant/12' });
  order(3, { variante: 'gid://shopify/ProductVariant/13', kunde: 'gid://shopify/Customer/2' });
  order(4, { variante: 'gid://shopify/ProductVariant/11', status: 'FULFILLED' });
  order(5, { variante: 'gid://shopify/ProductVariant/15' });
  // Alt, abgeschlossen, nicht mehr in der Abgrenzung: steht nur noch im Archiv von orders.json.
  order(7, { variante: 'gid://shopify/ProductVariant/12', alterTage: 200, relevant: false, status: 'FULFILLED', geaendertVorMs: 150 * tag });
  return a;
}

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'tp-sync-geaendert-')); }
const lese = (dir, datei) => JSON.parse(fs.readFileSync(path.join(dir, datei), 'utf8'));
const ohneZeit = ({ exportiertAm, ...rest }) => rest;
const ohneErstellt = ({ erstellt, ...rest }) => rest;

async function lauf(dir, a, art) {
  a.s.aufrufe.length = 0;
  return TEIL_FN.bestellungen(dir, null, { bestellungen: art, proxy: a.proxy });
}

test('nur Geaendertes liefert denselben Stand wie der volle Abruf (Aenderung, Loeschung, neu, Bezug, Zeitgrenze, Archiv)', async () => {
  const a = aufbauen();
  const voll = tmp();
  // Archiv-Bestellung 7 stand schon frueher in orders.json (vor dem 90-Tage-Fenster angelegt).
  fs.mkdirSync(path.join(voll, 'bestelluebersicht'), { recursive: true });
  a.s.orders.get('gid://shopify/Order/7').relevant = true;
  await lauf(voll, a, 'voll');
  a.s.orders.get('gid://shopify/Order/7').relevant = false;
  await lauf(voll, a, 'voll');
  const vorher = lese(voll, 'bestelluebersicht/orders.json');
  assert.ok(vorher.orders.some((o) => o.id === 'gid://shopify/Order/7'), 'Archiv-Bestellung bleibt im vollen Abruf');

  const neu = tmp();
  fs.cpSync(path.join(voll, 'bestelluebersicht'), path.join(neu, 'bestelluebersicht'), { recursive: true });

  // Aenderungen zwischen zwei Laeufen:
  const { s } = a;
  s.orders.get('gid://shopify/Order/2').updatedAt = vor(1000);                       // Bestellung geaendert
  s.orders.get('gid://shopify/Order/2').daten.tags = ['bezahlt-pruefen'];
  s.orders.get('gid://shopify/Order/4').updatedAt = vorher.exportiertAm;             // genau zur Zeit des letzten Abrufs
  s.orders.get('gid://shopify/Order/4').daten.displayFulfillmentStatus = 'PARTIALLY_FULFILLED';
  s.orders.delete('gid://shopify/Order/3');                                         // in Shopify geloescht
  const eins = kopie(s.orders.get('gid://shopify/Order/1'));
  s.orders.set('gid://shopify/Order/6', { ...eins, id: 'gid://shopify/Order/6', createdAt: vor(500), updatedAt: vor(500), daten: { ...eins.daten, name: '#6' }, positionen: [{ ...kopie(s.orders.get('gid://shopify/Order/1').positionen[0]), id: 'gid://shopify/LineItem/6' }] });
  s.varianten.get('gid://shopify/ProductVariant/11').metafields.nodes[0].value = 'A-101'; // Einkaufsdaten, updatedAt der Bestellung bleibt
  s.varianten.get('gid://shopify/ProductVariant/12').product.featuredMedia.preview.image.url = 'https://cdn.example/12-neu.jpg';
  s.kunden.get('gid://shopify/Customer/1').numberOfOrders = '2';                    // Kunde hat noch einmal bestellt
  s.varianten.get('gid://shopify/ProductVariant/14').sku = 'SKU-14-neu';           // Quellvariante eines Musters

  const rVoll = await lauf(voll, a, 'voll');
  const rNeu = await lauf(neu, a, 'geaendert');
  assert.match(rNeu.hinweis, /nur Geändertes: 4 neu geladen, 1 unverändert/, rNeu.hinweis);
  assert.match(rVoll.hinweis, / · voll · /);

  const sollen = lese(voll, 'bestelluebersicht/orders.json');
  const ist = lese(neu, 'bestelluebersicht/orders.json');
  assert.deepEqual(ohneZeit(ist), ohneZeit(sollen));
  assert.deepEqual(ohneErstellt(lese(neu, 'erfuellung/erfuellung.json')), ohneErstellt(lese(voll, 'erfuellung/erfuellung.json')));
  assert.deepEqual(ist.orders.map((o) => o.name), ['#1', '#2', '#4', '#5', '#6', '#7']);
  assert.equal(ist.orders.find((o) => o.id === 'gid://shopify/Order/1').lineItems.nodes[0].variant.metafields[0].value, 'A-101');
  assert.equal(ist.quellvarianten[0].sku, 'SKU-14-neu');
});

test('nur Geaendertes laedt ohne Aenderung keine Bestellung nach und bleibt gleich', async () => {
  const a = aufbauen();
  const voll = tmp();
  await lauf(voll, a, 'voll');
  const neu = tmp();
  fs.cpSync(path.join(voll, 'bestelluebersicht'), path.join(neu, 'bestelluebersicht'), { recursive: true });
  const rNeu = await lauf(neu, a, 'geaendert');
  assert.deepEqual(a.s.aufrufe, ['OpsOrderIds', 'OpsBezug', 'OpsQuellvarianten', 'OpsLieferanten']);
  assert.match(rNeu.hinweis, /0 neu geladen, 5 unverändert/);
  await lauf(voll, a, 'voll');
  assert.deepEqual(ohneZeit(lese(neu, 'bestelluebersicht/orders.json')), ohneZeit(lese(voll, 'bestelluebersicht/orders.json')));
});

test('bekannte Grenze: Rollenbreiten hinter Teppich nach Mass sieht erst der volle Abruf (TP_SYNC_VOLL_MINUTEN)', async () => {
  const a = aufbauen();
  const dir = tmp();
  await lauf(dir, a, 'voll');
  a.s.basis.get('gid://shopify/Product/99')[0].rb.value = '5';
  await lauf(dir, a, 'geaendert');
  const rolle = (d) => lese(d, 'bestelluebersicht/orders.json').orders.find((o) => o.id === 'gid://shopify/Order/5').lineItems.nodes[0].variant.product.basisRollen[0].rolleCm;
  assert.equal(rolle(dir), 400, 'kurzer Lauf laesst den Stand des letzten vollen Abrufs stehen');
  await lauf(dir, a, 'voll');
  assert.equal(rolle(dir), 500);
});

test('Rueckfall auf den vollen Abruf: ohne bisherigen Stand und wenn eine geaenderte Bestellung nicht nachladbar ist', async () => {
  const a = aufbauen();
  const leer = tmp();
  const r = await lauf(leer, a, 'geaendert');
  assert.match(r.hinweis, /voll \(kein bisheriger Stand\)/);
  assert.ok(a.s.aufrufe.includes('orders:relevant'));

  // Nachladen liefert eine Bestellung nicht (z. B. in der Zwischenzeit geloescht): kein halber Stand.
  const vorher = lese(leer, 'bestelluebersicht/orders.json').orders;
  a.s.orders.get('gid://shopify/Order/2').updatedAt = vor(10);
  const execute = a.proxy.execute.bind(a.proxy);
  const proxy = { execute: async (q, v) => (q === ORDERS_QUERY && v.query.startsWith('(id:') ? { orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } : execute(q, v)) };
  const g = await fetchOrdersGeaendert(proxy, vorher);
  assert.equal(g.vollNoetig, '1 geaenderte Bestellung(en) nicht nachladbar');
  assert.equal(g.orders, undefined);
});

test('Festpreis-Zeilen werden immer nachgeladen, unveraenderte Bestellungen nie', async () => {
  const a = aufbauen();
  const dir = tmp();
  await lauf(dir, a, 'voll');
  const bisher = lese(dir, 'bestelluebersicht/orders.json').orders;
  bisher.find((o) => o.id === 'gid://shopify/Order/2').lineItems.nodes[0].festpreis = { sku: 'FP-1', quelleFehlt: false };
  const g = await fetchOrdersGeaendert(a.proxy, bisher);
  assert.equal(g.neuGeladen, 1);
  assert.equal(g.unveraendert, 4);
  assert.equal(g.orders.find((o) => o.id === 'gid://shopify/Order/2').lineItems.nodes[0].festpreis, undefined, 'frisch geladen statt gespeichert');
});

/** Voller Lauf, Kopie, eine Aenderung, dann voller und kurzer Lauf auf denselben Daten. */
async function vergleiche(aendern) {
  const a = aufbauen();
  const voll = tmp();
  await lauf(voll, a, 'voll');
  const neu = tmp();
  fs.cpSync(path.join(voll, 'bestelluebersicht'), path.join(neu, 'bestelluebersicht'), { recursive: true });
  const updatedAtVorher = [...a.s.orders.values()].map((o) => [o.id, o.updatedAt]);
  aendern(a.s);
  assert.deepEqual([...a.s.orders.values()].map((o) => [o.id, o.updatedAt]), updatedAtVorher, 'updatedAt bleibt ueberall gleich');
  await lauf(voll, a, 'voll');
  const r = await lauf(neu, a, 'geaendert');
  const ist = lese(neu, 'bestelluebersicht/orders.json');
  assert.deepEqual(ohneZeit(ist), ohneZeit(lese(voll, 'bestelluebersicht/orders.json')));
  return { r, ist, bestellung: (n) => ist.orders.find((o) => o.id === `gid://shopify/Order/${n}`) };
}

test('isoliert: nur der Kunde aendert sich (numberOfOrders), updatedAt gleich - Kundenvergleich', async () => {
  const { r, bestellung } = await vergleiche((s) => { s.kunden.get('gid://shopify/Customer/2').numberOfOrders = '3'; });
  assert.match(r.hinweis, /1 neu geladen, 4 unverändert/);
  assert.equal(bestellung(3).customer.numberOfOrders, '3');
});

test('isoliert: nur das Produktbild aendert sich, updatedAt gleich - Variantenvergleich (Bild)', async () => {
  const { r, bestellung } = await vergleiche((s) => { s.varianten.get('gid://shopify/ProductVariant/12').product.featuredMedia.preview.image.url = 'https://cdn.example/12-neu.jpg'; });
  assert.match(r.hinweis, /1 neu geladen, 4 unverändert/);
  assert.equal(bestellung(2).lineItems.nodes[0].variant.product.featuredImage.url, 'https://cdn.example/12-neu.jpg');
});

test('isoliert: nur ein Einkaufs-Metafeld der Variante aendert sich, updatedAt gleich - Variantenvergleich (Metafelder)', async () => {
  const { r, bestellung } = await vergleiche((s) => { s.varianten.get('gid://shopify/ProductVariant/13').metafields.nodes[0].value = 'A-301'; });
  assert.match(r.hinweis, /1 neu geladen, 4 unverändert/);
  assert.equal(bestellung(3).lineItems.nodes[0].variant.metafields[0].value, 'A-301');
});

test('Rollenbreiten nicht geladen: Bestellung bleibt markiert, der naechste kurze Lauf laedt sie neu, die Warnung geht nicht verloren', async () => {
  const a = aufbauen();
  const dir = tmp();
  a.s.kaputt.basis = true;
  const r1 = await lauf(dir, a, 'voll');
  assert.match(r1.hinweis, /Rollenbreiten nicht geladen/);
  assert.deepEqual(lese(dir, 'bestelluebersicht/orders.json').unvollstaendig, { ids: ['gid://shopify/Order/5'] });

  // Scheitert es wieder: Bestellung 5 neu geladen (nicht als unveraendert uebernommen), Warnung bleibt.
  const r2 = await lauf(dir, a, 'geaendert');
  assert.match(r2.hinweis, /1 neu geladen, 4 unverändert/);
  assert.match(r2.hinweis, /Rollenbreiten nicht geladen/);
  assert.deepEqual(lese(dir, 'bestelluebersicht/orders.json').unvollstaendig, { ids: ['gid://shopify/Order/5'] });

  // Klappt es: Rollen da, Markierung und Warnung weg; danach wieder nichts nachzuladen.
  a.s.kaputt.basis = false;
  const r3 = await lauf(dir, a, 'geaendert');
  assert.doesNotMatch(r3.hinweis, /Rollenbreiten nicht geladen/);
  const j = lese(dir, 'bestelluebersicht/orders.json');
  assert.equal(j.unvollstaendig, undefined);
  assert.equal(j.orders.find((o) => o.id === 'gid://shopify/Order/5').lineItems.nodes[0].variant.product.basisRollen[0].rolleCm, 400);
  const r4 = await lauf(dir, a, 'geaendert');
  assert.match(r4.hinweis, /0 neu geladen, 5 unverändert/);
});

test('Nachbestellungen nicht geladen: betroffene Bestellungen werden im naechsten kurzen Lauf neu geladen', async () => {
  const a = aufbauen();
  const dir = tmp();
  a.s.kaputt.agreements = true;
  const r1 = await lauf(dir, a, 'voll');
  assert.match(r1.hinweis, /Nachbestellungen nicht geladen/);
  const ids = lese(dir, 'bestelluebersicht/orders.json').unvollstaendig.ids;
  assert.deepEqual(ids, ['gid://shopify/Order/1', 'gid://shopify/Order/2', 'gid://shopify/Order/3', 'gid://shopify/Order/5'], 'offen und nachtraeglich geaendert, ohne die versendete #4');
  a.s.kaputt.agreements = false;
  const r2 = await lauf(dir, a, 'geaendert');
  assert.match(r2.hinweis, /4 neu geladen, 1 unverändert/);
  assert.doesNotMatch(r2.hinweis, /Nachbestellungen nicht geladen/);
  const j = lese(dir, 'bestelluebersicht/orders.json');
  assert.equal(j.unvollstaendig, undefined);
  assert.ok(j.orders.filter((o) => ids.includes(o.id)).every((o) => o.agreements));
});

test('unvollstaendigeBestellungen: ohne Fehler leer, je Fehlerart nur die betroffenen', () => {
  const mitAg = { agreements: { nodes: [] } };
  const o = (id, extra = {}) => ({ id, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', cancelledAt: null, displayFulfillmentStatus: 'UNFULFILLED', lineItems: { nodes: [] }, ...mitAg, ...extra });
  const mitBasis = o('A', { lineItems: { nodes: [{ variant: { product: { metafields: [{ namespace: 'service', key: 'einfass_basis', value: 'gid://shopify/Product/9' }] } } }] } });
  const mitFestpreis = o('F', { lineItems: { nodes: [{ festpreis: { sku: 'FP' } }] } });
  const fertig = o('V', { displayFulfillmentStatus: 'FULFILLED' });
  const alle = [mitBasis, mitFestpreis, fertig];
  assert.deepEqual(unvollstaendigeBestellungen(alle, {}), []);
  assert.deepEqual(unvollstaendigeBestellungen(alle, { basisRollen: { fehler: 'x' } }), ['A']);
  assert.deepEqual(unvollstaendigeBestellungen(alle, { festpreis: { fehler: 'x' } }), ['F']);
  const ohneAg = alle.map(({ agreements, ...x }) => x);
  assert.deepEqual(unvollstaendigeBestellungen(ohneAg, {}), ['A', 'F'], 'fehlende Nachbestellungen auch ohne Fehlermeldung; die versendete V braucht keine');
});

test('nodes(ids:) liefert fuer eine Bestellung null: ohne Fehler, trotzdem markiert und im naechsten Kurzlauf neu geladen', async () => {
  const a = aufbauen();
  const dir = tmp();
  const execute = a.proxy.execute.bind(a.proxy);
  let luecke = true;
  a.proxy.execute = async (q, v) => {
    const r = await execute(q, v);
    if (q === ORDER_AGREEMENTS_QUERY && luecke) return { nodes: r.nodes.map((n) => (n.id === 'gid://shopify/Order/2' ? null : n)) };
    return r;
  };
  const r1 = await lauf(dir, a, 'voll');
  assert.doesNotMatch(r1.hinweis, /Nachbestellungen nicht geladen/, 'Shopify meldet keinen Fehler');
  assert.deepEqual(lese(dir, 'bestelluebersicht/orders.json').unvollstaendig, { ids: ['gid://shopify/Order/2'] });
  luecke = false;
  const r2 = await lauf(dir, a, 'geaendert');
  assert.match(r2.hinweis, /1 neu geladen, 4 unverändert/);
  const j = lese(dir, 'bestelluebersicht/orders.json');
  assert.equal(j.unvollstaendig, undefined);
  assert.ok(j.orders.find((o) => o.id === 'gid://shopify/Order/2').agreements);
});

test('Reserve: jeder blaetternde Teil des Syncs markiert seinen Zugang, ein fremder Aufrufer nicht', async () => {
  const seite = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] };
  for (const teil of ['kunden', 'angebote', 'warenkoerbe', 'bestand']) {
    const proxy = { execute: async () => ({ customers: seite, draftOrders: seite, abandonedCheckouts: seite, locations: seite }) };
    await TEIL_FN[teil](tmp(), null, { proxy });
    assert.equal(proxy.reserveAnteil, RESERVE_ANTEIL, teil);
  }
  const a = aufbauen();
  await lauf(tmp(), a, 'voll');
  assert.equal(a.proxy.reserveAnteil, RESERVE_ANTEIL, 'bestellungen');
  const fremd = aufbauen();
  await fetchOrdersGeaendert(fremd.proxy, [{ id: 'gid://shopify/Order/1' }]);
  assert.equal(fremd.proxy.reserveAnteil, undefined);
});
