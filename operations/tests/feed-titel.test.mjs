import test from 'node:test';
import assert from 'node:assert/strict';
import { basisTitel, feedTitel, restrollenTitel, feedZeilen, grundpreis, tnmPreisZeilen } from '../scripts/feed-titel.mjs';

const v = (opts) => ({ selectedOptions: Object.entries(opts).map(([name, value]) => ({ name, value })) });

test('basisTitel entfernt Shopnamen und Breitenlisten', () => {
  assert.equal(basisTitel('Vallora Teppichboden 400cm 500cm'), 'Vallora Teppichboden');
  assert.equal(basisTitel('Terracora Eiche Fischgrät – Vinylboden von der Rolle, 200/400 cm'), 'Terracora Eiche Fischgrät – Vinylboden von der Rolle');
  assert.equal(basisTitel('Bergen Beton – Klickvinyl 6mm | Teppich Paradies'), 'Bergen Beton – Klickvinyl 6mm');
});

test('feedTitel: Farbe bei mehreren Farben, Breite als "breit", Wunschmass ohne Zusatz', () => {
  assert.equal(feedTitel('Vallora Teppichboden 400cm 500cm', v({ Farbe: 'Salbeigrün (081)', Breite: '400 cm' }), 12), 'Vallora Teppichboden Salbeigrün (081), 400 cm breit');
  assert.equal(feedTitel('Hestia Teppichboden 400cm', v({ Farbe: 'Steingrau (173)', Breite: 'Wunschmaß' }), 8), 'Hestia Teppichboden Steingrau (173)');
  assert.equal(feedTitel('Zafira Teppichboden 400cm 500cm', v({ Farbe: 'Haselnuss (420)', Breite: '500cm' }), 5), 'Zafira Teppichboden Haselnuss (420), 500 cm breit');
});

test('feedTitel: keine Filterfarbe bei Einzeldekor', () => {
  assert.equal(feedTitel('Landora Eiche Beige – Vinylboden von der Rolle', v({ Breite: '300 cm', Farbe: 'Beige Braun' }), 1), 'Landora Eiche Beige – Vinylboden von der Rolle, 300 cm breit');
});

test('feedZeilen baut die offerId der Shopify-App', () => {
  const jsonl = [
    { id: 'gid://shopify/Product/1', title: 'Hestia Teppichboden 400cm' },
    { id: 'gid://shopify/ProductVariant/11', __parentId: 'gid://shopify/Product/1', ...v({ Farbe: 'Grau', Breite: '400 cm' }) },
    { id: 'gid://shopify/ProductVariant/12', __parentId: 'gid://shopify/Product/1', ...v({ Farbe: 'Sand', Breite: '400 cm' }) },
  ].map((o) => JSON.stringify(o)).join('\n');
  assert.deepEqual(feedZeilen(jsonl), [
    ['shopify_ZZ_1_11', 'Hestia Teppichboden Grau, 400 cm breit', '', '', 'DE:50.00 EUR'],
    ['shopify_ZZ_1_12', 'Hestia Teppichboden Sand, 400 cm breit', '', '', 'DE:50.00 EUR'],
  ]);
});

test('feedZeilen laesst Teppiche nach Mass aus - sie haben einen eigenen Zusatzfeed (#1283)', () => {
  const jsonl = [
    { id: 'gid://shopify/Product/3', title: 'Piumera Teppich nach Maß', productType: 'Teppich nach Maß' },
    { id: 'gid://shopify/ProductVariant/31', __parentId: 'gid://shopify/Product/3', ...v({ Farbe: 'Sand Hell' }), showUnitPrice: true,
      unitPriceMeasurement: { quantityUnit: 'M2', quantityValue: 0.01, referenceUnit: 'M2', referenceValue: 1 } },
    { id: 'gid://shopify/Product/4', title: 'Hestia Teppichboden 400cm', productType: 'Teppichboden' },
    { id: 'gid://shopify/ProductVariant/41', __parentId: 'gid://shopify/Product/4', ...v({ Farbe: 'Grau', Breite: '400 cm' }) },
  ].map((o) => JSON.stringify(o)).join('\n');
  assert.deepEqual(feedZeilen(jsonl).map((z) => z[0]), ['shopify_ZZ_4_41']);
});

const mess = (quantityValue, quantityUnit = 'M2', referenceValue = 1, referenceUnit = 'M2') => ({ quantityUnit, quantityValue, referenceUnit, referenceValue });

test('grundpreis: Paketware in m², nur wenn Shopify den Grundpreis zeigt', () => {
  assert.deepEqual(grundpreis({ showUnitPrice: true, unitPriceMeasurement: mess(2.21) }), ['2.21 sqm', '1 sqm']);
  assert.deepEqual(grundpreis({ showUnitPrice: true, unitPriceMeasurement: mess(2.5, 'M', 1, 'M') }), ['2.5 m', '1 m']);
  assert.deepEqual(grundpreis({ showUnitPrice: true, unitPriceMeasurement: mess(1.7999999, 'M2') }), ['1.8 sqm', '1 sqm'], 'Fliesskomma gerundet');
  assert.deepEqual(grundpreis({ showUnitPrice: false, unitPriceMeasurement: mess(2.21) }), ['', ''], 'Grundpreis aus');
  assert.deepEqual(grundpreis({ showUnitPrice: true, unitPriceMeasurement: null }), ['', '']);
  assert.deepEqual(grundpreis({ showUnitPrice: true, unitPriceMeasurement: mess(0) }), ['', ''], 'Menge 0');
  assert.deepEqual(grundpreis({ showUnitPrice: true, unitPriceMeasurement: mess(20, 'MM', 1, 'MM') }), ['', ''], 'unbekannte Einheit nicht raten');
  assert.deepEqual(grundpreis(undefined), ['', '']);
});

test('feedZeilen: Grundpreis-Spalten aus der Bulk-Abfrage', () => {
  const jsonl = [
    { id: 'gid://shopify/Product/2', title: 'Rostavo Eiche Rustikal – Klickvinyl 5,2mm' },
    { id: 'gid://shopify/ProductVariant/21', __parentId: 'gid://shopify/Product/2', selectedOptions: [], showUnitPrice: true, unitPriceMeasurement: mess(2.21) },
  ].map((o) => JSON.stringify(o)).join('\n');
  assert.deepEqual(feedZeilen(jsonl), [['shopify_ZZ_2_21', 'Rostavo Eiche Rustikal – Klickvinyl 5,2mm', '2.21 sqm', '1 sqm', 'DE:50.00 EUR']]);
});

test('Teppich nach Maß: Preis je m² statt je 0,01 m², Grundpreis 1 sqm', () => {
  const jsonl = [
    { id: 'gid://shopify/Product/3', title: 'Piumera Teppich nach Maß', productType: 'Teppich nach Maß' },
    { id: 'gid://shopify/ProductVariant/31', __parentId: 'gid://shopify/Product/3', price: '0.85', compareAtPrice: '0.89', selectedOptions: [], showUnitPrice: true, unitPriceMeasurement: mess(0.01) },
    { id: 'gid://shopify/ProductVariant/32', __parentId: 'gid://shopify/Product/3', price: '0.25', compareAtPrice: null, selectedOptions: [], showUnitPrice: true, unitPriceMeasurement: mess(0.01) },
    { id: 'gid://shopify/ProductVariant/33', __parentId: 'gid://shopify/Product/3', price: '0.00', compareAtPrice: null, selectedOptions: [] },
    { id: 'gid://shopify/Product/4', title: 'Hestia Teppichboden 400cm', productType: 'Teppichboden' },
    { id: 'gid://shopify/ProductVariant/41', __parentId: 'gid://shopify/Product/4', price: '0.85', compareAtPrice: null, selectedOptions: [] },
  ].map((o) => JSON.stringify(o)).join('\n');
  assert.deepEqual(tnmPreisZeilen(jsonl), [
    ['shopify_ZZ_3_31', '89.00 EUR', '85.00 EUR', '1 sqm', '1 sqm'],
    ['shopify_ZZ_3_32', '25.00 EUR', '', '1 sqm', '1 sqm'],
  ], 'ohne Preis keine Zeile, andere Produktarten nicht');
  const titel = feedZeilen(jsonl).filter((z) => z[0].startsWith('shopify_ZZ_3_'));
  assert.ok(titel.every((z) => z[2] === '1 sqm' && z[3] === '1 sqm'), 'tp-feedtitel.txt setzt keinen 0,01-m²-Grundpreis');
});

test('M3: Restrollen bekommen Teppichboden und Breite, ohne Shopnamen', () => {
  assert.equal(restrollenTitel('Evolve 96 – Restposten, 400 cm | Teppich Paradies'), 'Evolve 96 Teppichboden – Restposten, 400 cm breit');
  assert.equal(restrollenTitel('Muster Anthrazit - Sonderposten, 500 cm'), 'Muster Anthrazit Teppichboden – Sonderposten, 500 cm breit');
  assert.equal(restrollenTitel('Hestia Teppichboden – Restposten, 400 cm'), 'Hestia Teppichboden – Restposten, 400 cm breit');
  assert.equal(restrollenTitel('Freier Name ohne Muster'), 'Freier Name ohne Muster');
  const lang = restrollenTitel(`${'x'.repeat(160)} – Restposten, 400 cm`);
  assert.equal(lang.length, 150);
  assert.ok(lang.endsWith(' – Restposten, 400 cm breit'));
  assert.equal(restrollenTitel('x'.repeat(200)).length, 150);
});

test('M3/M5 in feedZeilen: Meterware nur bei Teppichboden mit Rollenbreite', () => {
  const p = (id, title, productType, tags = []) => ({ id: `gid://shopify/Product/${id}`, title, productType, tags });
  const va = (id, pid, opts) => ({ id: `gid://shopify/ProductVariant/${id}`, __parentId: `gid://shopify/Product/${pid}`, ...v(opts) });
  const jsonl = [
    p(1, 'Hestia Teppichboden 400cm', 'Teppichboden'),
    va(11, 1, { Breite: '400 cm' }),
    va(12, 1, { Breite: 'Wunschmaß' }),
    p(2, 'Landora Eiche – Vinylboden von der Rolle', 'Vinyl von der Rolle'),
    va(21, 2, { Breite: '300 cm' }),
    p(3, 'Evolve 96 – Restposten, 400 cm', 'Teppichboden', ['sonderposten']),
    va(31, 3, { Title: 'Default Title' }),
    p(4, 'Kontura Teppichboden Meterware', 'Teppichboden'),
    va(41, 4, { Breite: '500 cm' }),
  ].map((o) => JSON.stringify(o)).join('\n');
  assert.deepEqual(feedZeilen(jsonl).map((z) => z[1]), [
    'Hestia Teppichboden Meterware, 400 cm breit',
    'Hestia Teppichboden',
    'Landora Eiche – Vinylboden von der Rolle, 300 cm breit',
    'Evolve 96 Teppichboden – Restposten, 400 cm breit',
    'Kontura Teppichboden Meterware, 500 cm breit',
  ]);
});
