import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ORDERS_QUERY, ORDER_HERKUNFT_QUERY, HERKUNFT_JE_ABRUF,
  normalisiereHerkunft, ergaenzeHerkunft, fetchOrdersRelevant,
} from '../sync/orders.mjs';

const webBestellungen = n => Array.from({ length: n }, (_, i) => ({ id: `gid://shopify/Order/${i + 1}`, sourceName: 'web' }));

test('Abfrage holt weder Adressen noch Klick-IDs oder Suchbegriffe und steht nicht in der Hauptabfrage', () => {
  assert.doesNotMatch(ORDER_HERKUNFT_QUERY, /landingPage|referr|term|content|url|gclid|description/i);
  assert.doesNotMatch(ORDERS_QUERY, /customerJourney/);
});

test('nur erlaubte Kanaele, Medien und numerische Kampagnen-IDs werden gespeichert', () => {
  const h = normalisiereHerkunft({
    ready: true, customer: 'kunde@example.test',
    firstVisit: { source: 'https://www.google.de/search?q=erika+muster&gclid=abc', landingPage: 'https://shop.example/?gclid=abc', utmParameters: { medium: ' CPC ', campaign: '12345678901', term: 'erika muster' } },
    lastVisit: { source: 'erika@example.test', utmParameters: { medium: 'erika@example.test', campaign: 'sag_organic' } },
  });
  assert.deepEqual(h, {
    status: 'bereit',
    ersterBesuch: { quelle: 'google', medium: 'cpc', kampagneId: '12345678901' },
    letzterBesuch: { quelle: 'sonstige', medium: 'sonstige', kampagneId: null },
  });
  const besuch = firstVisit => normalisiereHerkunft({ ready: true, firstVisit }).ersterBesuch;
  assert.equal(besuch({ source: 'google.evil.example' }).quelle, 'sonstige');
  assert.equal(besuch({ source: 'https://[kaputt' }).quelle, 'sonstige');
  assert.equal(besuch({ utmParameters: { campaign: '123456x' } }).kampagneId, null);
  assert.deepEqual(besuch({}), { quelle: null, medium: null, kampagneId: null });
});

test('fehlend, nicht fertig, nicht abgefragt und fertig ohne Besuch bleiben unterscheidbar', () => {
  assert.deepEqual(normalisiereHerkunft(null), { status: 'fehlt' });
  assert.deepEqual(normalisiereHerkunft({ ready: false, firstVisit: { source: 'google' } }), { status: 'nicht_bereit' });
  assert.deepEqual(normalisiereHerkunft(undefined), { status: 'nicht_abgefragt' });
  assert.deepEqual(normalisiereHerkunft({}), { status: 'nicht_abgefragt' });
  assert.deepEqual(normalisiereHerkunft({ ready: true, firstVisit: null, lastVisit: null }), { status: 'bereit', ersterBesuch: null, letzterBesuch: null });
});

test('nur Webbestellungen, in Stapeln; fehlende Antwortknoten bleiben nicht_abgefragt', async () => {
  const orders = [...webBestellungen(HERKUNFT_JE_ABRUF + 1), { id: 'gid://shopify/Order/999', sourceName: 'pos' }];
  const stapel = [];
  const proxy = { requestLog: [], execute: async (_q, { ids }) => {
    stapel.push(ids.length);
    return { nodes: ids.map(id => id.endsWith('/2') ? null : { id, customerJourneySummary: { ready: false } }) };
  } };
  assert.deepEqual(await ergaenzeHerkunft(proxy, orders), { abgefragt: HERKUNFT_JE_ABRUF, fehler: null });
  assert.deepEqual(stapel, [HERKUNFT_JE_ABRUF, 1]);
  assert.deepEqual(orders[0].herkunft, { status: 'nicht_bereit' });
  assert.deepEqual(orders[1].herkunft, { status: 'nicht_abgefragt' });
  assert.equal('herkunft' in orders.at(-1), false);
});

test('Sammelmodus und Fehler mitten im Lauf werfen nicht', async () => {
  const ohne = webBestellungen(1);
  assert.deepEqual(await ergaenzeHerkunft({ execute: async () => null }, ohne), { abgefragt: 0, fehler: null });
  assert.deepEqual(ohne[0].herkunft, { status: 'nicht_abgefragt' });
  const orders = webBestellungen(HERKUNFT_JE_ABRUF + 1);
  let aufruf = 0;
  const proxy = { requestLog: [], execute: async (_q, { ids }) => {
    if (++aufruf > 1) throw new Error('Access denied');
    return { nodes: ids.map(id => ({ id, customerJourneySummary: null })) };
  } };
  assert.deepEqual(await ergaenzeHerkunft(proxy, orders), { abgefragt: HERKUNFT_JE_ABRUF, fehler: 'Access denied' });
  assert.deepEqual(orders[0].herkunft, { status: 'fehlt' });
  assert.deepEqual(orders.at(-1).herkunft, { status: 'nicht_abgefragt' });
});

for (const meldung of ['Access denied for customerJourneySummary field.', "Field 'customerJourneySummary' doesn't exist on type 'Order'", 'Shopify Admin API HTTP 403']) {
  test(`Hauptbestellexport bleibt vollstaendig bei "${meldung}"`, async () => {
    const node = { id: 'gid://shopify/Order/1', name: '#T1', sourceName: 'web', lineItems: { pageInfo: { hasNextPage: false }, nodes: [] } };
    const proxy = { requestLog: [], execute: async query => {
      if (query === ORDER_HERKUNFT_QUERY) throw new Error(meldung);
      if (query === ORDERS_QUERY) return { orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node] } };
      throw new Error('unerwartete Abfrage');
    } };
    const r = await fetchOrdersRelevant(proxy);
    assert.equal(r.orders.length, 1);
    assert.equal(r.orders[0].name, '#T1');
    assert.deepEqual(r.orders[0].herkunft, { status: 'nicht_abgefragt' });
    assert.deepEqual(r.herkunft, { abgefragt: 0, fehler: meldung });
  });
}
