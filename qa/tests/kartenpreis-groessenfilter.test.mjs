// Kundentest 29.12.2026: Mit Groessenfilter 160 × 230 zeigte die Karte weiter den Preis der
// kleinsten Groesse ("ab 83,99 €"), verlinkt war die Groesse fuer 339,99 €.
// Eine Groesse: Preis, Vergleichs- und Grundpreis der verlinkten Variante mit Groessenangabe.
// Mehrere: guenstigste lieferbare der gewaehlten mit "ab". Ausverkauft: Satz statt Preis.
// Preis, Links, Bild und Rabatt-Badge muessen aus derselben Variante kommen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const lies = (pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8')
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '')
  .replace(/{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/g, '');
const engineMit = ({ aktion = '', zentral = '', suchfarbe = '' } = {}) => {
  const engine = new Liquid({ templates: {
    'tp-suchfarbe-variante': suchfarbe || lies('snippets/tp-suchfarbe-variante.liquid'),
    'tp-suchfarbe-gruppen': lies('snippets/tp-suchfarbe-gruppen.liquid'),
    'tp-groessenfilter-karte': lies('snippets/tp-groessenfilter-karte.liquid'),
    'tp-groessenfilter-werte': lies('snippets/tp-groessenfilter-werte.liquid'),
    'tp-kartenlink': lies('snippets/tp-kartenlink.liquid'),
    'tp-verkaufseinheit': 'stueck', 'tp-rabatt-sichtbar': aktion,
    'tp-aktion-laufend': zentral, 'tp-sonderposten-vergleich': '', 'tp-uvp-zeile': 'UVP {{ betrag }}',
    'tp-groessenfilter-variante': lies('snippets/tp-groessenfilter-variante.liquid'),
    'unit-price': 'Grundpreis {{ price }}',
  } });
  // Shopify gibt fuer nil nichts aus; LiquidJS reicht nil als Objekt durch.
  engine.registerFilter('money', (c) => c == null || typeof c === 'object' ? '' : (Number(c) / 100).toFixed(2).replace('.', ',') + ' €');
  engine.registerFilter('t', (s) => s);
  return engine;
};
const v = (farbe, groesse, price, compare = null, available = true) => ({
  id: `${farbe}-${groesse}`, url: `/products/lusara?variant=${farbe}-${groesse}`, featured_media: { src: `${farbe}-${groesse}.jpg` },
  title: `${farbe} / ${groesse}`, options: [farbe, groesse], price, compare_at_price: compare, available,
  unit_price: price / 10, unit_price_measurement: {}, metafields: { custom: {} },
});
const klein = v('Creme', '80 × 150 cm', 8399, 9999);
const mittel = v('Creme', '160\u00a0×\u00a0230\u00a0cm', 33999, 39999);
const gross = v('Creme', '200 × 290 cm', 52999, 62999);
const teppich = (gewaehlt, variants = [klein, mittel, gross]) => ({
  handle: 'lusara', type: 'Wohnteppich', tags: [], variants, price_varies: true,
  price_min: Math.min(...variants.map((x) => x.price)), price_max: Math.max(...variants.map((x) => x.price)),
  available: variants.some((x) => x.available), url: '/products/lusara', first_available_variant: variants.find((x) => x.available),
  options_with_values: [{ name: 'Farbe', position: 1 }, { name: 'Größe', position: 2 }],
  options_by_name: { Größe: { position: 2 } }, selected_variant: gewaehlt, selected_or_first_available_variant: gewaehlt, metafields: { custom: {}, service: {} },
});
const seitendaten = (labels, seite = 'collection', farben = []) => ({
  template: { name: seite }, request: { page_type: seite }, settings: {},
  [seite]: { filters: [
    { param_name: 'filter.v.availability', active_values: [] },
    { param_name: 'filter.v.t.shopify.color-pattern', active_values: farben.map((label) => ({ label })) },
    { param_name: 'filter.v.option.größe', active_values: labels.map((label) => ({ label })) },
  ] },
});
const text = (html) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;|&#32;|\s/g, ' ').replace(/content\.[a-z_]+/g, '').replace(/ +/g, ' ').trim();
const karte = async (product_resource, labels, opt = {}) => text(await engineMit(opt).parseAndRender(
  lies('snippets/price.liquid'), { product_resource, show_unit_price: true }, { globals: seitendaten(labels, opt.seite, opt.farben) }));

// Variante von Kartenflaeche, Titel, Bild und Badge: alle Bloecke lesen sie so aus tp-suchfarbe-variante.
const kartenvariante = async (product, labels, opt = {}) => {
  const aus = (await engineMit(opt).parseAndRender("{% render 'tp-suchfarbe-variante', product: product %}", { product }, { globals: seitendaten(labels, opt.seite, opt.farben) })).trim();
  return aus ? product.variants[Number(aus.split('|')[0])] : product.selected_or_first_available_variant;
};

test('ohne Groessenfilter bleibt der "ab"-Preis der kleinsten Groesse', async () => {
  assert.match(await karte(teppich(klein), []), /^ab 83,99 € /);
});

test('eine Groesse: Preis und Grundpreis der verlinkten Variante mit Groessenangabe, ohne "ab"', async () => {
  for (const label of ['160 × 230 cm', '160\u00a0×\u00a0230\u00a0cm']) {
    for (const seite of ['collection', 'search']) {
      assert.equal(await karte(teppich(mittel), [label], { seite }), '160 × 230 cm: 339,99 € Grundpreis 34,00 €');
    }
  }
  // Derselbe Wert in zwei Schreibweisen ist eine Groesse.
  assert.match(await karte(teppich(mittel), ['160 × 230 cm', '160\u00a0×\u00a0230\u00a0cm']), /^160 × 230 cm: 339,99 €/);
});

test('Streichpreis gehoert zur gezeigten Groesse und erscheint nur bei laufender Aktion', async () => {
  assert.equal(await karte(teppich(mittel), ['160 × 230 cm'], { aktion: 'ja' }), '399,99 € 160 × 230 cm: 339,99 € Grundpreis 34,00 €');
  assert.equal(await karte(teppich(mittel), ['160 × 230 cm'], { aktion: 'uvp' }), '160 × 230 cm: 339,99 €UVP 399,99 € Grundpreis 34,00 €');
  assert.doesNotMatch(await karte(teppich(mittel), ['160 × 230 cm']), /399,99/);
  // Zentrale Aktion: Streichpreis ist der aktuelle Preis derselben Groesse.
  assert.match(await karte(teppich(mittel), ['160 × 230 cm'], { zentral: '10|x' }), /^339,99 € 160 × 230 cm: 306,00 €/);
});

test('mehrere Groessen: guenstigste lieferbare der gewaehlten mit "ab"', async () => {
  const zwei = ['160 × 230 cm', '200 × 290 cm'];
  assert.equal(await karte(teppich(gross), zwei), 'ab 339,99 € Grundpreis 34,00 €');
  const weg = { ...mittel, available: false };
  assert.match(await karte(teppich(gross, [klein, weg, gross]), zwei), /^ab 529,99 €/);
  // Farbwort: nur die gewaehlte Farbe zaehlt.
  const grau = v('Grau', '200 × 290 cm', 59999);
  assert.match(await karte(teppich(gross, [mittel, gross, grau]), zwei, { suchfarbe: '2|0' }), /^ab 599,99 €/);
});

const ZWEI = ['160 × 230 cm', '200 × 290 cm'];

test('mehrere Groessen, die von Shopify gewaehlte ist ausverkauft: Link, Bild und Preis zeigen die lieferbare', async () => {
  // wie coco-1136: 160 × 230 ausverkauft (82,99 €), 200 × 290 lieferbar (127,99 €)
  const weg = v('Creme', '160 × 230 cm', 8299, null, false);
  const da = v('Creme', '200 × 290 cm', 12799);
  const p = teppich(weg, [klein, weg, da]);
  assert.equal(await kartenvariante(p, ZWEI), da);
  assert.equal(await karte(p, ZWEI), 'ab 127,99 € Grundpreis 12,80 €');
  // Beide lieferbar, Shopify waehlt die teurere: Karte nimmt die guenstigste.
  const teuer = teppich(gross);
  assert.equal(await kartenvariante(teuer, ZWEI), mittel);
  assert.match(await karte(teuer, ZWEI), /^ab 339,99 €/);
});

test('eine ausverkaufte Groesse: Satz statt Preis, Link bleibt auf dieser Groesse', async () => {
  // wie pompei-1613: 160 × 230 ausverkauft (124,99 €), kleinste Groesse 54,99 €
  const weg = v('Creme', '160 × 230 cm', 12499, 14999, false);
  const p = teppich(weg, [klein, weg, gross]);
  assert.equal(await kartenvariante(p, ['160 × 230 cm']), weg);
  for (const aktion of ['', 'ja', 'uvp']) assert.equal(await karte(p, ['160 × 230 cm'], { aktion }), '160 × 230 cm: ausverkauft');
  assert.equal(await karte(p, ['160 × 230 cm'], { zentral: '10|x' }), '160 × 230 cm: ausverkauft');
});

test('alle gewaehlten Groessen ausverkauft: kurzer Satz, Link auf eine gewaehlte Groesse', async () => {
  const a = { ...mittel, available: false };
  const b = { ...gross, available: false };
  const p = teppich(b, [klein, a, b]);
  assert.equal(await karte(p, ZWEI), 'Gewählte Größen ausverkauft');
  assert.equal(await kartenvariante(p, ZWEI), b);
});

test('Farb- und Groessenfilter: gefilterte Groesse in der gefilterten Farbe, Preis und Link gleich', async () => {
  const beige = v('Beige', '160 × 230 cm', 9999);
  const grauKlein = v('Grau', '80 × 150 cm', 4999);
  const grauWeg = v('Grau', '160 × 230 cm', 19999, null, false);
  const grauGross = v('Grau', '200 × 290 cm', 29999);
  const p = teppich(beige, [beige, grauKlein, grauWeg, grauGross]);
  const opt = { farben: ['Grau'] };
  assert.equal(await kartenvariante(p, ZWEI, opt), grauGross);
  assert.match(await karte(p, ZWEI, opt), /^ab 299,99 €/);
  assert.equal(await kartenvariante(p, ['160 × 230 cm'], opt), grauWeg);
  assert.equal(await karte(p, ['160 × 230 cm'], opt), '160 × 230 cm: ausverkauft');
});

test('gleicher Preis fuer alle Groessen: auch dann keine ausverkaufte Groesse mit Preis', async () => {
  const weg = v('Creme', '160 × 230 cm', 8399, null, false);
  const p = { ...teppich(weg, [klein, weg]), price_varies: false };
  assert.equal(await karte(p, ['160 × 230 cm']), '160 × 230 cm: ausverkauft');
});

test('Ware nach Mass und Pakete bleiben vom Groessenfilter unberuehrt', async () => {
  for (const custom of [{ preis_pro_001_qm: { value: true } }, { qm_pro_paket: { value: 2 } }]) {
    const p = { ...teppich(gross), metafields: { custom, service: {} } };
    assert.equal(await kartenvariante(p, ZWEI), gross);
  }
});

test('Rabatt-Badge: aus der Kartenvariante, nicht bei ausverkaufter Groesse', async () => {
  const quelle = lies('blocks/_product-card-gallery.liquid');
  const teil = quelle.slice(quelle.indexOf('{%- capture tp_pcg_aktion'), quelle.indexOf('{%- elsif tp_pcg_aktion ==')) + '{%- endif -%}';
  const badge = async (product, labels) => text(await engineMit({ aktion: 'ja' }).parseAndRender(teil, { product }, { globals: { ...seitendaten(labels), settings: { tp_rabatt_badge_ab: 5 } } }));
  const weg = v('Creme', '160 × 230 cm', 5000, 10000, false);
  const da = v('Creme', '200 × 290 cm', 8000, 10000);
  const p = teppich(weg, [klein, weg, da]);
  assert.equal(await badge(p, ZWEI), '−20 %');
  assert.equal(await badge(p, ['160 × 230 cm']), '');
});

test('Kartenbild: Bildlink folgt der Kartenvariante auch ohne eigenes Bild', async () => {
  const quelle = lies('snippets/card-gallery.liquid');
  const a = quelle.indexOf('      capture tp_suchfarbe\n');
  const code = `{% liquid\n${quelle.slice(a, quelle.indexOf('      elsif product.selected_variant == blank', a))}\nendif\n%}{{ tp_card_variant.url }}`;
  const weg = v('Creme', '160 × 230 cm', 8299, null, false);
  const da = { ...v('Creme', '200 × 290 cm', 12799), featured_media: null };
  assert.equal(await engineMit().parseAndRender(code, { product: teppich(weg, [klein, weg, da]) }, { globals: seitendaten(ZWEI) }), da.url);
});

test('Kartenlink: haengt Shopify die gefilterte Variante an product.url, gilt die gezeigte Variante', async () => {
  // coco-1136: 200 × 290 ist die erste lieferbare Variante, product.url zeigt auf die ausverkaufte 160 × 230.
  const weg = v('Creme', '160 × 230 cm', 8299, null, false);
  const da = v('Creme', '200 × 290 cm', 12799);
  const p = teppich(weg, [weg, da]);
  const link = async (product, variant) => (await engineMit().parseAndRender("{% render 'tp-kartenlink', product: product, variant: variant %}", { product, variant })).trim();
  assert.equal(await link({ ...p, url: weg.url }, da), da.url);
  assert.equal(await link({ ...p, url: weg.url }, weg), weg.url);
  assert.equal(await link(p, da), '/products/lusara', 'ohne Filter bleibt die saubere Adresse');
  assert.equal(await link({ ...p, url: '/products/lusara?_pos=1&_ss=r' }, da), '/products/lusara?_pos=1&_ss=r');
});
