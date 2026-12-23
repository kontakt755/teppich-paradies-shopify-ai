import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphQLProxy } from '../../workflow/graphql-proxy.mjs';
import {
  fetchOrdersSince, fetchOrdersRelevant, baueRelevantQuery, wartenBeiThrottle, RESERVE_ANTEIL,
  writeOrderState, normalisiereLineItem, ORDERS_QUERY, ORDER_LINE_ITEMS_QUERY,
} from '../sync/orders.mjs';
import { resolveLineItem } from '../lib/resolve.mjs';

const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }), text: async () => '' });

// Fixture ohne echte Kundendaten.
const bestellung = (n, cursor) => ({
  cursor,
  id: `gid://shopify/Order/${n}`,
  name: `#T${n}`,
  updatedAt: '2026-09-22T08:00:00Z',
  note: null,
  tags: [],
  displayFinancialStatus: 'PAID',
  displayFulfillmentStatus: 'UNFULFILLED',
  customAttributes: [{ key: 'Beratung', value: 'nein' }],
  shippingAddress: { name: 'Test Kundin', address1: 'Teststrasse 1', zip: '00000', city: 'Teststadt', country: 'Germany' },
  metafields: { nodes: [] },
  lineItems: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{
    id: `gid://shopify/LineItem/${n}`, sku: 'CVEXPGR04_333', quantity: 9,
    customAttributes: [{ key: 'Maße', value: '250 × 350 cm' }],
    variant: {
      id: 'gid://shopify/ProductVariant/1', sku: 'CVEXPGR04_333', title: 'Farbe 333',
      metafields: { nodes: [{ namespace: 'einkauf', key: 'lieferant', type: 'single_line_text_field', value: 'A' }] },
      lieferant: { nodes: [{ namespace: 'lieferant', key: 'lieferant_a_artikelnummer', type: 'single_line_text_field', value: 'A-333' }] },
      product: {
        id: 'gid://shopify/Product/1', handle: 'testboden', title: 'Testboden',
        metafields: { nodes: [{ namespace: 'custom', key: 'rollenbreite', type: 'number_decimal', value: '4.0' }] },
        grosshandel: { nodes: [] },
      },
    },
  }] },
});

function seitenFetch(seiten, aufrufe) {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    aufrufe.push(body.variables);
    const idx = aufrufe.length - 1;
    const s = seiten[idx];
    return ok({ orders: { pageInfo: { hasNextPage: idx < seiten.length - 1, endCursor: s.cursor }, nodes: s.nodes } });
  };
}

test('fetchOrdersSince blaettert ueber zwei Seiten mit endCursor und first 50', async () => {
  const aufrufe = [];
  const seiten = [
    { cursor: 'c1', nodes: [bestellung(1), bestellung(2)] },
    { cursor: 'c2', nodes: [bestellung(3)] },
  ];
  const proxy = new GraphQLProxy({ token: 'shpat_test', fetch: seitenFetch(seiten, aufrufe) });
  const r = await fetchOrdersSince(proxy, '2026-09-21T00:00:00Z');
  assert.equal(r.gesammelt, false);
  assert.equal(r.seiten, 2);
  assert.equal(r.orders.length, 3);
  assert.deepEqual(r.orders.map(o => o.name), ['#T1', '#T2', '#T3']);
  assert.equal(aufrufe[0].first, 50);
  assert.equal(aufrufe[0].after, null);
  assert.equal(aufrufe[1].after, 'c1');
  assert.match(aufrufe[0].query, /^updated_at:>'2026-09-21T00:00:00\.000Z'$/);
  // Query traegt die verlangten Felder
  for (const f of ['currentTotalPriceSet', 'currentSubtotalPriceSet', 'currentShippingPriceSet', 'currentTotalTaxSet', 'closedAt', 'customAttributes', 'note', 'tags', 'shippingAddress', 'displayFinancialStatus', 'displayFulfillmentStatus', 'namespace: "einkauf"', 'namespace: "ops"', 'pageInfo { hasNextPage endCursor }', 'key: "formzuschlag"', 'value updatedAt }']) {
    assert.ok(ORDERS_QUERY.includes(f), f);
  }
  // Abfragekosten (gemessen 2026-11-28): first 6 kostet mit discountAllocations 1001 > 1000.
  // Der bezahlte Formzuschlag kommt aus priceAfterAllDiscountsBeforeTaxesSet.
  assert.ok(!ORDERS_QUERY.includes('discountAllocations'), 'kein discountAllocations');
  assert.ok(ORDERS_QUERY.includes('priceAfterAllDiscountsBeforeTaxesSet'));
});

test('Geladene Positionen sind fuer resolveLineItem normalisiert (Aliasse zusammengefuehrt)', async () => {
  const proxy = new GraphQLProxy({ token: 'shpat_test', fetch: seitenFetch([{ cursor: 'c1', nodes: [bestellung(5)] }], []) });
  const { orders } = await fetchOrdersSince(proxy, '2026-09-21T00:00:00Z');
  const li = orders[0].lineItems.nodes[0];
  assert.ok(Array.isArray(li.variant.metafields));
  const r = resolveLineItem({ lineItem: li, variant: li.variant });
  assert.equal(r.einkauf.lieferant, 'A');
  assert.equal(r.grosshaendlerId, 'A-333');
  assert.equal(r.produkt.rollenbreite, 4);
  assert.equal(r.masspruefung.status, 'ok'); // 8,75 m2 -> 9 m2, bestellt 9
  assert.equal(normalisiereLineItem({ id: 'x' }).id, 'x');
});

test('Im Sammelmodus (kein Token) gibt es keine Bestellungen und keinen Fehler', async () => {
  const proxy = new GraphQLProxy({ token: null, fetch: () => { throw new Error('darf nicht aufgerufen werden'); } });
  const r = await fetchOrdersSince(proxy, '2026-09-21T00:00:00Z');
  assert.deepEqual(r, { orders: [], seiten: 0, gesammelt: true });
  assert.equal(proxy.requestLog.length, 1);
  const w = await writeOrderState(proxy, 'gid://shopify/Order/1', { status: 'PRUEFUNG' });
  assert.equal(w.gesammelt, true);
  assert.equal(w.ok, false);
});

test('fetchOrdersSince lehnt ungueltige Eingaben und hasNextPage ohne Cursor ab', async () => {
  await assert.rejects(() => fetchOrdersSince(null, '2026-09-21'), /proxy fehlt/);
  const proxy = new GraphQLProxy({ token: 'shpat_test', fetch: async () => ok({ orders: { pageInfo: { hasNextPage: true, endCursor: null }, nodes: [] } }) });
  await assert.rejects(() => fetchOrdersSince(proxy, 'gestern'), /sinceIso/);
  await assert.rejects(() => fetchOrdersSince(proxy, '2026-09-21T00:00:00Z'), /ohne endCursor/);
});

test('writeOrderState schreibt Metafelder und Tags und liest gegen - userErrors leer reicht nicht', async () => {
  const gespeichert = { mf: {}, tags: new Set() };
  const calls = [];
  const fetch = async (url, init) => {
    const { query, variables } = JSON.parse(init.body);
    calls.push(query.trim().split(/\s+/)[1]);
    if (query.includes('metafieldsSet')) {
      for (const m of variables.metafields) gespeichert.mf[m.key] = m.value;
      return ok({ metafieldsSet: { metafields: [], userErrors: [] } });
    }
    if (query.includes('tagsAdd')) {
      for (const t of variables.tags) gespeichert.tags.add(t);
      return ok({ tagsAdd: { node: { id: variables.id }, userErrors: [] } });
    }
    return ok({ order: { id: variables.id, tags: [...gespeichert.tags], metafields: { nodes: Object.entries(gespeichert.mf).map(([key, value]) => ({ namespace: 'ops', key, value })) } } });
  };
  const proxy = new GraphQLProxy({ token: 'shpat_test', fetch });
  const r = await writeOrderState(proxy, 'gid://shopify/Order/7', { status: 'BERATUNG_OFFEN', beratung: { gewuenscht: true, telefon: null }, tags: ['ops:beratung'] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.abweichungen, []);
  assert.deepEqual(calls, ['OpsMetafieldsSet($metafields:', 'OpsTagsAdd($id:', 'OpsOrderState($id:']);
  assert.equal(gespeichert.mf.status, 'BERATUNG_OFFEN');
  assert.equal(JSON.parse(gespeichert.mf.beratung).gewuenscht, true);
});

test('writeOrderState meldet Abweichung, wenn der Wert nach dem Schreiben nicht zurueckkommt', async () => {
  const fetch = async (url, init) => {
    const { query } = JSON.parse(init.body);
    if (query.includes('metafieldsSet')) return ok({ metafieldsSet: { metafields: [], userErrors: [] } });
    if (query.includes('tagsAdd')) return ok({ tagsAdd: { node: null, userErrors: [] } });
    return ok({ order: { id: 'gid://shopify/Order/8', tags: [], metafields: { nodes: [{ namespace: 'ops', key: 'status', value: 'NEU' }] } } });
  };
  const proxy = new GraphQLProxy({ token: 'shpat_test', fetch });
  const r = await writeOrderState(proxy, 'gid://shopify/Order/8', { status: 'PRUEFUNG', tags: ['ops:problem'] });
  assert.equal(r.ok, false);
  assert.deepEqual(r.abweichungen, ['ops.status: erwartet PRUEFUNG, ist NEU', 'Tag fehlt: ops:problem']);
  await assert.rejects(() => writeOrderState(proxy, '8', { status: 'NEU' }), /orderId ungueltig/);
  await assert.rejects(() => writeOrderState(proxy, 'gid://shopify/Order/8', {}), /nichts zu schreiben/);
});

// Die Abfrage muss alles liefern, was die Auftragskarte zeigt. Fehlt ein Feld,
// steht in der Oberflaeche UNGEKLAERT, obwohl Shopify den Wert haette - genau
// das war am 2026-09-23 der Fall (Kunde, Telefon, Rechnungsadresse, Betrag).
test('Bestellabfrage enthaelt Kunde, Betrag, Rechnungsadresse, Tracking und Bilder', () => {
  for (const feld of ['email', 'phone', 'customer {', 'displayName', 'totalPriceSet', 'billingAddress',
    'fulfillments(', 'trackingInfo', 'image { url altText }', 'featuredMedia']) {
    assert.ok(ORDERS_QUERY.includes(feld), `Feld fehlt in ORDERS_QUERY: ${feld}`);
  }
});

test('normalisiereLineItem reicht Varianten- und Produktbild durch', () => {
  const li = normalisiereLineItem({
    id: 'li1', sku: 'X',
    variant: {
      id: 'v1', sku: 'X', title: '400 cm',
      image: { url: 'https://cdn/variante.jpg' },
      metafields: { nodes: [] },
      product: { id: 'p1', handle: 'h', title: 'T', featuredMedia: { preview: { image: { url: 'https://cdn/produkt.jpg' } } }, metafields: { nodes: [] } },
    },
  });
  assert.equal(li.variant.image.url, 'https://cdn/variante.jpg');
  assert.equal(li.variant.product.featuredImage.url, 'https://cdn/produkt.jpg');
});

test('normalisiereLineItem bleibt fehlerfrei, wenn es kein Bild gibt', () => {
  const li = normalisiereLineItem({ id: 'li2', variant: { id: 'v2', metafields: { nodes: [] }, product: { id: 'p2', metafields: { nodes: [] } } } });
  assert.equal(li.variant.image, null);
  assert.equal(li.variant.product.featuredImage, null);
});

test('baueRelevantQuery behaelt alte offene Erfuellungen und unbezahlte Bestellungen', () => {
  const jetzt = () => new Date('2026-09-23T12:00:00Z').getTime();
  const q = baueRelevantQuery(90, jetzt);
  const zahlung = ' OR (financial_status:pending) OR (financial_status:authorized) OR (financial_status:partially_paid)';
  assert.equal(q, "(created_at:>='2026-06-25T12:00:00.000Z') OR (fulfillment_status:unfulfilled) OR (fulfillment_status:partial)" + zahlung + " OR (updated_at:>='2026-06-25T12:00:00.000Z')");
  assert.equal(baueRelevantQuery(30, jetzt), "(created_at:>='2026-08-24T12:00:00.000Z') OR (fulfillment_status:unfulfilled) OR (fulfillment_status:partial)" + zahlung + " OR (updated_at:>='2026-08-24T12:00:00.000Z')");
});

test('S05#0: alte, inzwischen versendete und bezahlte Bestellung kommt frisch statt eingefroren aus dem Archiv', async () => {
  const { mitArchiv } = await import('../sync/orders.mjs');
  const jetzt = () => new Date('2026-12-10T12:00:00Z').getTime();
  const fensterAb = '2026-09-11T12:00:00.000Z';
  const q = baueRelevantQuery(90, jetzt);
  // Vor dem Fenster angelegt, seither versendet und bezahlt: passt nur noch ueber updated_at.
  const versendet = { id: 'A', createdAt: '2026-05-01T10:00:00Z', updatedAt: '2026-12-09T10:00:00Z', displayFulfillmentStatus: 'FULFILLED', displayFinancialStatus: 'PAID' };
  assert.ok(q.includes(`(updated_at:>='${fensterAb}')`), q);
  assert.ok(versendet.updatedAt >= fensterAb);
  const alt = [{ ...versendet, updatedAt: '2026-06-01T10:00:00Z', displayFulfillmentStatus: 'UNFULFILLED', displayFinancialStatus: 'PENDING' }];
  const { orders, archiviert } = mitArchiv([versendet], alt, fensterAb);
  assert.equal(archiviert, 0);
  assert.deepEqual(orders.map(o => o.displayFulfillmentStatus), ['FULFILLED']);
  assert.equal(orders[0].displayFinancialStatus, 'PAID');
});

test('S05#1: Bestellungen werden nach ID geblaettert, eine Aenderung waehrend des Laufs verschiebt nichts hinter den Cursor', () => {
  assert.match(ORDERS_QUERY, /orders\(first: \$first, after: \$after, query: \$query, sortKey: ID\)/);
  assert.doesNotMatch(ORDERS_QUERY, /sortKey: UPDATED_AT/);
});

test('fetchOrdersRelevant blaettert vollstaendig (kein festes Limit) mit der 90-Tage-ODER-offen-Query', async () => {
  const aufrufe = [];
  const seiten = [
    { cursor: 'c1', nodes: [bestellung(1), bestellung(2)] },
    { cursor: 'c2', nodes: [bestellung(3)] },
    { cursor: 'c3', nodes: [bestellung(4)] },
  ];
  const proxy = new GraphQLProxy({ token: 'shpat_test', fetch: seitenFetch(seiten, aufrufe) });
  const r = await fetchOrdersRelevant(proxy, { warten: async () => {} });
  assert.equal(r.gesammelt, false);
  assert.equal(r.seiten, 3);
  assert.equal(r.orders.length, 4);
  assert.match(r.query, /^\(created_at:>=.*OR \(fulfillment_status:unfulfilled\) OR \(fulfillment_status:partial\).*financial_status:pending.*financial_status:authorized.*financial_status:partially_paid\) OR \(updated_at:>='[^']+'\)$/);
  for (const v of aufrufe) assert.equal(v.query, r.query);
  await assert.rejects(() => fetchOrdersRelevant(proxy, { tageFenster: 0 }), /tageFenster/);
  await assert.rejects(() => fetchOrdersRelevant(null), /proxy fehlt/);
});

test('wartenBeiThrottle wartet nur, wenn wenig Guthaben uebrig ist, sonst nicht', async () => {
  const proxy = new GraphQLProxy({ token: 'shpat_test', fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: { x: 1 }, extensions: { cost: { throttleStatus: { maximumAvailable: 1000, currentlyAvailable: 50, restoreRate: 50 } } } }) }) });
  await proxy.execute('query { x }');
  let gewartetMs = null;
  const ms = await wartenBeiThrottle(proxy, { warten: async (ms2) => { gewartetMs = ms2; } });
  // Puffer = 100 (10% von 1000); fehlend = 50; restoreRate 50/s -> 1000ms
  assert.equal(ms, 1000);
  assert.equal(gewartetMs, 1000);

  const proxy2 = new GraphQLProxy({ token: 'shpat_test', fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: { x: 1 }, extensions: { cost: { throttleStatus: { maximumAvailable: 1000, currentlyAvailable: 900, restoreRate: 50 } } } }) }) });
  await proxy2.execute('query { x }');
  let nichtGewartet = true;
  const ms2 = await wartenBeiThrottle(proxy2, { warten: async () => { nichtGewartet = false; } });
  assert.equal(ms2, 0);
  assert.equal(nichtGewartet, true);

  // Ohne throttleStatus (z. B. Sammelmodus) passiert nichts.
  const proxy3 = new GraphQLProxy({ token: null, fetch: () => { throw new Error('nicht aufrufen'); } });
  assert.equal(await wartenBeiThrottle(proxy3), 0);
});

test('wartenBeiThrottle wartet, bis das Guthaben die verlangten Kosten der naechsten Seite deckt (w-419)', async () => {
  // Messung 24.11.2026: Bestellseite verlangt 959 Punkte, echt rund 80. Bei 922 von 2000 Guthaben
  // (weit ueber 10 %) lehnte Shopify die naechste Seite ab - jeder Lauf ab etwa 31 Seiten scheiterte.
  const proxy = new GraphQLProxy({ token: 'shpat_test', fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: { x: 1 }, extensions: { cost: { requestedQueryCost: 959, actualQueryCost: 80, throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 922, restoreRate: 100 } } } }) }) });
  await proxy.execute('query { x }');
  assert.equal(await wartenBeiThrottle(proxy, { warten: async () => {} }), 370);
});

test('Reserve nur auf Wunsch des Aufrufers (Sync): laesst anderen Diensten die Haelfte des Guthabens', async () => {
  // Messung 23.12.: Bestellseite verlangt 696, kostet echt rund 58, Guthaben 2000, 100/s. Ohne Reserve lag das
  // Guthaben waehrend des Laufs bei rund 700 und waehrend jeder laufenden Seite fast bei null
  // (Preisfilter 23.12.2026 15:09Z "Throttled").
  const mit = (verfuegbar, { maximum = 2000, rate = 100, reserveAnteil } = {}) => {
    const p = { reserveAnteil, requestLog: [{ requestedCost: 696, throttleStatus: { maximumAvailable: maximum, currentlyAvailable: verfuegbar, restoreRate: rate } }] };
    return wartenBeiThrottle(p, { warten: async () => {} });
  };
  assert.equal(await mit(702), 0, 'ohne Angabe keine Reserve (muster-kauf, bestand-abgleich ...)');
  assert.equal(await mit(1696, { reserveAnteil: RESERVE_ANTEIL }), 0, 'Seite plus 1000 Reserve gedeckt: sofort weiter');
  assert.equal(await mit(702, { reserveAnteil: RESERVE_ANTEIL }), 9940, 'wartet, bis 1696 frei sind');
  // Kleines Guthaben (1000): Summe gedeckelt, sonst wartete die Seite ewig.
  assert.equal(await mit(400, { reserveAnteil: RESERVE_ANTEIL, maximum: 1000, rate: 50 }), 12000);
  assert.equal(await mit(1000, { reserveAnteil: RESERVE_ANTEIL, maximum: 1000, rate: 50 }), 0);
});

test('Reserve verlaengert einen Abruf um hoechstens Reserve / restoreRate, egal wie viele Seiten', async () => {
  // Seitenkosten (verlangt/echt) gemessen am 23.12.2026: Bestellungen 696/58, Kunden 74/56, Bestand 48/48.
  // Angenommen: 0,35 s je Seite, 400 Bestandsseiten.
  const dauer = async ({ verlangt, echt, seiten }, reserveAnteil) => {
    let zeit = 0;
    let guthaben = 2000;
    let tiefstand = guthaben;
    const vergeht = (s) => { zeit += s; guthaben = Math.min(2000, guthaben + s * 100); };
    const p = { reserveAnteil, requestLog: [] };
    for (let i = 0; i < seiten; i += 1) {
      if (i > 0) await wartenBeiThrottle(p, { warten: async (ms) => vergeht(ms / 1000) });
      tiefstand = Math.min(tiefstand, guthaben - verlangt);
      guthaben -= echt;
      vergeht(0.35);
      p.requestLog = [{ requestedCost: verlangt, throttleStatus: { maximumAvailable: 2000, currentlyAvailable: guthaben, restoreRate: 100 } }];
    }
    return { zeit, tiefstand };
  };
  for (const abruf of [{ verlangt: 696, echt: 58, seiten: 119 }, { verlangt: 74, echt: 56, seiten: 4 }, { verlangt: 48, echt: 48, seiten: 400 }]) {
    const ohne = await dauer(abruf, 0);
    const mit = await dauer(abruf, RESERVE_ANTEIL);
    assert.ok(mit.zeit - ohne.zeit <= 10.5, `${JSON.stringify(abruf)}: ${(mit.zeit - ohne.zeit).toFixed(1)} s laenger`);
    assert.ok(mit.tiefstand >= 999, `${JSON.stringify(abruf)}: nur ${mit.tiefstand} Punkte frei`);
  }
});

test('Flor-Felder (#3050): konstruktion und florklasse werden gezielt abgerufen und landen in den Produkt-Metafeldern', () => {
  // Die Sammelabfrage custom (first: 20) kann sie abschneiden - ohne sie wuerde Velours/Hochflor gedreht.
  assert.match(ORDERS_QUERY, /florKonstruktion: metafield\(namespace: "custom", key: "konstruktion"\)/);
  assert.match(ORDERS_QUERY, /florKlasse: metafield\(namespace: "custom", key: "florklasse"\)/);
  const li = normalisiereLineItem({ id: 'li9', variant: { id: 'v9', sku: 'X', title: 't', metafields: { nodes: [] },
    product: { id: 'p9', handle: 'h', title: 'T', productType: 'Teppichboden', metafields: { nodes: [] },
      florKonstruktion: { namespace: 'custom', key: 'konstruktion', value: 'Velours' }, florKlasse: { namespace: 'custom', key: 'florklasse', value: 'Hochflor' } } } });
  const keys = li.variant.product.metafields.map(m => `${m.key}=${m.value}`);
  assert.ok(keys.includes('konstruktion=Velours') && keys.includes('florklasse=Hochflor'), keys.join(','));
});

test('Varianten-Metafelder aus custom landen in der Liste (Rollenbreite, Farbnummer)', () => {
  assert.ok(ORDERS_QUERY.includes('custom: metafields(namespace: "custom"'), 'Varianten-custom fehlt in ORDERS_QUERY');
  const li = normalisiereLineItem({
    id: 'li3',
    variant: {
      id: 'v3', sku: 'CVX_333', title: '400 cm',
      metafields: { nodes: [{ namespace: 'einkauf', key: 'bestelleinheit', value: 'lfm' }] },
      lieferant: { nodes: [{ namespace: 'lieferant', key: 'bevorzugt', value: 'a' }] },
      custom: { nodes: [{ namespace: 'custom', key: 'rollenbreite', value: '4.0' }, { namespace: 'custom', key: 'farbcode', value: '333' }] },
      product: { id: 'p3', handle: 'h', title: 'T', metafields: { nodes: [] } },
    },
  });
  const keys = li.variant.metafields.map(m => `${m.namespace}.${m.key}`);
  assert.deepEqual(keys, ['einkauf.bestelleinheit', 'lieferant.bevorzugt', 'custom.rollenbreite', 'custom.farbcode']);
});

test('zu teure Abfrage: Seitengroesse wird halbiert, bis Shopify sie annimmt', async () => {
  const aufrufe = [];
  const fetch = async (url, init) => {
    const v = JSON.parse(init.body).variables;
    aufrufe.push(v.first);
    if (v.first > 6) {
      return { ok: true, status: 200, text: async () => '', json: async () => ({ errors: [{ message: 'Query cost is 2137, which exceeds the single query max cost limit (1000).' }] }) };
    }
    return ok({ orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [bestellung(1)] } });
  };
  const proxy = new GraphQLProxy({ token: 'shpat_test', fetch });
  const r = await fetchOrdersSince(proxy, '2026-09-21T00:00:00Z');
  assert.deepEqual(aufrufe, [50, 25, 12, 6]);
  assert.equal(r.orders.length, 1);
  assert.equal(r.seiten, 1);
});


const position = n => ({ ...bestellung(1).lineItems.nodes[0], id: `gid://shopify/LineItem/${n}` });
const verbindung = (nodes, hasNextPage = false, endCursor = null) => ({ nodes, pageInfo: { hasNextPage, endCursor } });
const mitPositionen = (conn, n = 1) => ({ ...bestellung(n), lineItems: conn });
const proxyAusSeiten = seiten => ({ execute: async () => seiten.shift() });
const fetchRelevant = proxy => fetchOrdersRelevant(proxy, { warten: async () => {} });

test('mehr als 50 Bestellpositionen werden ueber alle Seiten geladen und gleich normalisiert', async () => {
  const aufrufe = [];
  const o = mitPositionen(verbindung(Array.from({ length: 50 }, (_, i) => position(i)), true, 'li50'));
  const proxy = { execute: async (query, variablen) => {
    aufrufe.push({ query, variablen });
    if (query === ORDERS_QUERY) return { orders: verbindung([o]) };
    assert.equal(query, ORDER_LINE_ITEMS_QUERY);
    const weitere = variablen.after === 'li50'
      ? verbindung(Array.from({ length: 50 }, (_, i) => position(i + 50)), true, 'li100')
      : verbindung([position(100)]);
    return { order: { id: o.id, updatedAt: o.updatedAt, lineItems: weitere } };
  } };
  const r = await fetchRelevant(proxy);
  assert.equal(r.orders.length, 1);
  assert.equal(r.seiten, 1, 'Positionsseiten zaehlen nicht als Bestellseiten');
  assert.equal(r.orders[0].lineItems.nodes.length, 101);
  assert.equal(new Set(r.orders[0].lineItems.nodes.map(li => li.id)).size, 101);
  assert.deepEqual(aufrufe.slice(1).map(a => a.variablen), [
    { id: o.id, first: 50, after: 'li50' }, { id: o.id, first: 50, after: 'li100' },
  ]);
  for (const li of r.orders[0].lineItems.nodes) {
    assert.equal(resolveLineItem({ lineItem: li, variant: li.variant }).grosshaendlerId, 'A-333');
  }
});

test('unvollstaendige Bestellseiten brechen ab statt Erfolg mit ausgelassenen Bestellungen zu melden', async () => {
  for (const orders of [null, {}, { nodes: [] }, { nodes: [] , pageInfo: {} }, verbindung(null), verbindung([null]), verbindung([{}]), verbindung([], true, 'weiter')]) {
    await assert.rejects(() => fetchRelevant(proxyAusSeiten([{ orders }])), /unvollstaendige Antwort/);
  }
  await assert.rejects(() => fetchRelevant(proxyAusSeiten([
    { orders: verbindung([bestellung(1)], true, 'c1') }, null,
  ])), /unvollstaendige Antwort/);
});

test('wiederholte Bestellcursor und doppelte Bestellungen brechen ab', async () => {
  await assert.rejects(() => fetchRelevant(proxyAusSeiten([
    { orders: verbindung([bestellung(1)], true, 'c1') },
    { orders: verbindung([bestellung(2)], true, 'c1') },
  ])), /wiederholter endCursor/);
  await assert.rejects(() => fetchRelevant(proxyAusSeiten([
    { orders: verbindung([bestellung(1)], true, 'c1') },
    { orders: verbindung([bestellung(1)]) },
  ])), /doppelte Bestellkennung/);
});

test('fehlende Positionsdaten und fehlende Positionscursor ergeben keine Teilbestellung', async () => {
  for (const conn of [null, {}, { nodes: [] }, verbindung(null), verbindung([null]), verbindung([], true, 'weiter')]) {
    await assert.rejects(() => fetchRelevant(proxyAusSeiten([{ orders: verbindung([mitPositionen(conn)]) }])), /Bestellpositionen: unvollstaendige Antwort/);
  }
  await assert.rejects(() => fetchRelevant(proxyAusSeiten([
    { orders: verbindung([mitPositionen(verbindung([position(1)], true))]) },
  ])), /Bestellpositionen: hasNextPage ohne endCursor/);
});

test('fehlende oder waehrend des Abrufs geaenderte Bestellung verwirft unvollstaendige Positionen', async () => {
  const o = mitPositionen(verbindung([position(1)], true, 'li1'));
  for (const nachgeladen of [null, {}, { id: 'andere', updatedAt: o.updatedAt }, { id: o.id }, { id: o.id, updatedAt: '2026-10-22T10:00:00Z' }]) {
    await assert.rejects(() => fetchRelevant(proxyAusSeiten([
      { orders: verbindung([o]) }, { order: nachgeladen },
    ])), /Bestellung fehlt oder wurde waehrend des Abrufs geaendert/);
  }
  await assert.rejects(() => fetchRelevant(proxyAusSeiten([
    { orders: verbindung([o]) }, { order: { id: o.id, updatedAt: o.updatedAt } },
  ])), /Bestellpositionen: unvollstaendige Antwort/);
});

test('wiederholte Positionscursor und doppelte Positionen ergeben keine scheinbar vollstaendige Bestellung', async () => {
  const o = mitPositionen(verbindung([position(1)], true, 'li1'));
  for (const [conn, meldung] of [
    [verbindung([position(2)], true, 'li1'), /wiederholter endCursor/],
    [verbindung([position(1)]), /doppelte Positionskennung/],
  ]) {
    await assert.rejects(() => fetchRelevant(proxyAusSeiten([
      { orders: verbindung([o]) }, { order: { id: o.id, updatedAt: o.updatedAt, lineItems: conn } },
    ])), meldung);
  }
});

test('Kostenlimit beim Nachladen der Positionen verkleinert nur deren Seitengroesse', async () => {
  const o = mitPositionen(verbindung([position(1)], true, 'li1'));
  const groessen = [];
  const proxy = { execute: async (query, variablen) => {
    if (query === ORDERS_QUERY) return { orders: verbindung([o]) };
    groessen.push(variablen.first);
    if (variablen.first > 6) throw new Error('Query cost exceeds the single query max cost limit');
    return { order: { id: o.id, updatedAt: o.updatedAt, lineItems: verbindung([position(2)]) } };
  } };
  const r = await fetchRelevant(proxy);
  assert.equal(r.orders[0].lineItems.nodes.length, 2);
  assert.deepEqual(groessen, [50, 25, 12, 6]);
});

test('Positionsseiten beachten die Throttle-Wartung vor dem naechsten Abruf', async () => {
  const o = mitPositionen(verbindung([position(1)], true, 'li1'));
  const ereignisse = [];
  const proxy = {
    requestLog: [{ throttleStatus: { maximumAvailable: 1000, currentlyAvailable: 50, restoreRate: 50 } }],
    execute: async query => {
      ereignisse.push(query === ORDERS_QUERY ? 'bestellung' : 'positionen');
      return query === ORDERS_QUERY ? { orders: verbindung([o]) }
        : { order: { id: o.id, updatedAt: o.updatedAt, lineItems: verbindung([position(2)]) } };
    },
  };
  await fetchOrdersRelevant(proxy, { warten: async ms => ereignisse.push(ms) });
  assert.deepEqual(ereignisse, ['bestellung', 1000, 'positionen']);
});

test('Normalisierung behaelt Musterservice-Typ und rabattbereinigten Warenwert als unterschiedliche Belege', () => {
  const preis = { shopMoney: { amount: '2.00', currencyCode: 'EUR' } };
  const roh = bestellung(707).lineItems.nodes[0];
  roh.priceAfterAllDiscountsBeforeTaxesSet = preis;
  roh.variant.product.productType = 'Musterservice';
  const p = normalisiereLineItem(roh);
  assert.equal(p.variant.product.productType, 'Musterservice', 'Muster duerfen ihre Typkennung beim Export nicht verlieren');
  assert.deepEqual(p.priceAfterAllDiscountsBeforeTaxesSet, preis);
});

test('Nachbestellungen: nur offene, nachtraeglich geaenderte Bestellungen bekommen agreements; Fehler halten den Abgleich nicht auf', async () => {
  const { ergaenzeAgreements, brauchtAgreements, AGREEMENTS_JE_ABRUF } = await import('../sync/orders.mjs');
  const o = (n, extra = {}) => ({ id: `gid://shopify/Order/${n}`, createdAt: '2026-11-01T21:52:59Z', updatedAt: '2026-11-05T13:12:23Z', displayFulfillmentStatus: 'UNFULFILLED', ...extra });
  assert.equal(brauchtAgreements(o(1)), true);
  assert.equal(brauchtAgreements(o(2, { updatedAt: '2026-11-01T21:53:30Z' })), false, 'nie bearbeitet');
  assert.equal(brauchtAgreements(o(3, { displayFulfillmentStatus: 'FULFILLED' })), false);
  assert.equal(brauchtAgreements(o(4, { cancelledAt: '2026-11-02T00:00:00Z' })), false);

  const orders = Array.from({ length: AGREEMENTS_JE_ABRUF + 2 }, (_, i) => o(10 + i));
  orders.push(o(99, { displayFulfillmentStatus: 'FULFILLED' }));
  const aufrufe = [];
  const proxy = { requestLog: [], execute: async (_q, { ids }) => { aufrufe.push(ids.length); return { nodes: ids.map(id => ({ id, agreements: { nodes: [] } })) }; } };
  const r = await ergaenzeAgreements(proxy, orders, { warten: async () => {} });
  assert.deepEqual(aufrufe, [AGREEMENTS_JE_ABRUF, 2]);
  assert.equal(r.abgefragt, AGREEMENTS_JE_ABRUF + 2);
  assert.equal(orders.at(-1).agreements, undefined, 'versendete Bestellung wird nicht abgefragt');

  const kaputt = [o(1)];
  const f = await ergaenzeAgreements({ execute: async () => { throw new Error('Throttled'); } }, kaputt);
  assert.equal(f.fehler, 'Throttled');
  assert.equal(kaputt[0].agreements, undefined);
});

test('mitArchiv: aeltere Bestellungen bleiben, geloeschte im Fenster fallen weg, frischer Abruf gewinnt', async () => {
  const { mitArchiv } = await import('../sync/orders.mjs');
  const fensterAb = '2026-09-08T00:00:00Z';
  const alt = [
    { id: 'A', name: '#T1', createdAt: '2026-03-01T10:00:00Z', stand: 'alt' },   // vor dem Fenster -> Archiv
    { id: 'B', name: '#T2', createdAt: '2026-10-01T10:00:00Z', stand: 'alt' },   // im Fenster, nicht mehr geliefert -> geloescht
    { id: 'C', name: '#T3', createdAt: '2026-02-01T10:00:00Z', stand: 'alt' },   // wieder im frischen Abruf
  ];
  const neu = [{ id: 'C', name: '#T3', createdAt: '2026-02-01T10:00:00Z', stand: 'neu' }, { id: 'D', name: '#T4', createdAt: '2026-12-01T10:00:00Z' }];
  const { orders, archiviert } = mitArchiv(neu, alt, fensterAb);
  assert.deepEqual(orders.map(o => o.id), ['C', 'D', 'A']);
  assert.equal(orders.find(o => o.id === 'C').stand, 'neu');
  assert.equal(archiviert, 1);
  assert.deepEqual(mitArchiv(neu, null, fensterAb).orders.map(o => o.id), ['C', 'D']);
});

test('ergaenzeBasisRollen: haengt die Rollen der passenden Farbe an Teppiche nach Mass', async () => {
  const { ergaenzeBasisRollen } = await import('../sync/orders.mjs');
  const li = normalisiereLineItem({ id: 'li1', variant: { id: 'v1', title: 'Grau Hell', product: { id: 'p1', metafields: { nodes: [] },
    einfassBasis: { namespace: 'service', key: 'einfass_basis', type: 'product_reference', value: 'gid://shopify/Product/77' } } } });
  const ohne = normalisiereLineItem({ id: 'li2', variant: { id: 'v2', title: 'Rot', product: { id: 'p2', metafields: { nodes: [] } } } });
  const abfragen = [];
  const proxy = { requestLog: [], execute: async (_q, v) => { abfragen.push(v.id); return { product: { id: v.id, variants: { nodes: [
    { selectedOptions: [{ name: 'Farbe', value: 'Grau Hell' }, { name: 'Breite', value: '500 cm' }], rb: { value: '5.0' }, artikelnummer: { value: 'X5' } },
    { selectedOptions: [{ name: 'Farbe', value: 'Grau Hell' }, { name: 'Breite', value: '400 cm' }], rb: { value: '4.0' }, artikelnummer: { value: 'X4' } },
    { selectedOptions: [{ name: 'Farbe', value: 'Grau Dunkel' }], rb: { value: '5.0' }, artikelnummer: { value: 'Y5' } },
  ] } } }; } };
  const r = await ergaenzeBasisRollen(proxy, [{ lineItems: { nodes: [li, ohne] } }], { warten: async () => {} });
  assert.deepEqual(r, { abgefragt: 1, fehler: null });
  assert.deepEqual(abfragen, ['gid://shopify/Product/77']);
  assert.deepEqual(li.variant.product.basisRollen, [{ rolleCm: 400, einkauf: { artikelnummer: 'X4' } }, { rolleCm: 500, einkauf: { artikelnummer: 'X5' } }]);
  assert.equal(ohne.variant.product.basisRollen, undefined);
});

test('ergaenzeBasisRollen: blaettert ueber mehr als 100 Varianten (Codex-Review PR 2809)', async () => {
  const { ergaenzeBasisRollen } = await import('../sync/orders.mjs');
  const li = normalisiereLineItem({ id: 'li1', variant: { id: 'v1', title: 'Grau', product: { id: 'p1', metafields: { nodes: [] },
    einfassBasis: { namespace: 'service', key: 'einfass_basis', type: 'product_reference', value: 'gid://shopify/Product/5' } } } });
  const seiten = [
    { product: { variants: { pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [{ selectedOptions: [{ name: 'Farbe', value: 'Grau' }], rb: { value: '4' }, artikelnummer: { value: 'G4' } }] } } },
    { product: { variants: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ selectedOptions: [{ name: 'Farbe', value: 'Grau' }], rb: { value: '5' }, artikelnummer: { value: 'G5' } }] } } },
  ];
  const nach = [];
  const proxy = { requestLog: [], execute: async (_q, v) => { nach.push(v.after); return seiten.shift(); } };
  const r = await ergaenzeBasisRollen(proxy, [{ lineItems: { nodes: [li] } }], { warten: async () => {} });
  assert.deepEqual(nach, [null, 'c1']);
  assert.equal(r.abgefragt, 2);
  assert.deepEqual(li.variant.product.basisRollen.map(x => x.einkauf.artikelnummer), ['G4', 'G5']);
});

test('ergaenzeBasisRollen: unvollstaendig gelesene Varianten haengen keine Rollen an (Codex-Review PR 2809, Runde 2)', async () => {
  const { ergaenzeBasisRollen } = await import('../sync/orders.mjs');
  const li = normalisiereLineItem({ id: 'li1', variant: { id: 'v1', title: 'Grau', product: { id: 'p1', metafields: { nodes: [] },
    einfassBasis: { namespace: 'service', key: 'einfass_basis', type: 'product_reference', value: 'gid://shopify/Product/6' } } } });
  let n = 0;
  const proxy = { requestLog: [], execute: async () => ({ product: { variants: { pageInfo: { hasNextPage: true, endCursor: `c${++n}` },
    nodes: [{ selectedOptions: [{ name: 'Farbe', value: 'Grau' }], rb: { value: '4' }, artikelnummer: { value: 'G4' } }] } } }) };
  await ergaenzeBasisRollen(proxy, [{ lineItems: { nodes: [li] } }], { warten: async () => {} });
  assert.equal(n, 25);
  assert.equal(li.variant.product.basisRollen, undefined);
});
