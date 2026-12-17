import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Liquid } from 'liquidjs';

// T07#0: Der Knopf "Zur Kasse" schickt das Warenkorbformular an /cart.
// Mit updates[] ordnet Shopify die Mengen nach Reihenfolge zu - ein fehlendes
// (disabled) Feld oder eine veraltete Seite (zweiter Tab legt eine Zeile vorn
// an) verschiebt dann Mengen in fremde Zeilen, z. B. Flaechenware 3 statt 2450.
// Gemessen am 17.12.2026: updates[<Zeilen-Key>] wird angenommen, der Key
// bleibt bei Mengenaenderung gleich, fuer eine entfernte Zeile kommt 422 ohne
// Mengenaenderung. Daher tragen alle Warenkorb-Mengenfelder den Zeilen-Key.

const root = path.resolve(import.meta.dirname, '../..');
const lies = (datei) => fs.readFileSync(path.join(root, datei), 'utf8');
const ohneBloecke = (quelle) => quelle.replace(/{%-?\s*(doc|stylesheet|javascript)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, '');

const templates = Object.fromEntries(fs.readdirSync(path.join(root, 'snippets'))
  .filter((f) => f.endsWith('.liquid'))
  .map((f) => [f.replace(/\.liquid$/, ''), ohneBloecke(lies(`snippets/${f}`))]));
const engine = new Liquid({ templates });
engine.registerFilter('t', (s) => s);
engine.registerFilter('inline_asset_content', () => '<svg></svg>');
engine.registerFilter('item_count_for_variant', () => 0);

const variante = (id, available = true) => ({ id, available, options: ['Standard'], quantity_rule: { min: 1, increment: 1 } });
const waehler = (params) => engine.parseAndRender(templates['quantity-selector'], { cart: { items: [] }, product: {}, ...params });
const feld = (html) => html.match(/<input\b[\s\S]*?>/)[0];

/** Felder, die ein Formular absendet: disabled faellt weg. */
const gesendet = (html) => [...html.matchAll(/<input\b[\s\S]*?>/g)].map((m) => m[0])
  .filter((tag) => !/\sdisabled\b/.test(tag))
  .map((tag) => ({ name: tag.match(/name="([^"]*)"/)[1], value: Number(tag.match(/value="([^"]*)"/)[1]) }));

/** Shopify /cart mit updates (Verhalten wie am 17.12.2026 gemessen). */
function shopifyUpdates(zeilen, felder) {
  const neu = zeilen.map((z) => ({ ...z }));
  const positional = felder.filter((f) => f.name === 'updates[]');
  const mitKey = felder.filter((f) => /^updates\[.+\]$/.test(f.name) && f.name !== 'updates[]');
  for (const f of mitKey) {
    if (!neu.some((z) => `updates[${z.key}]` === f.name)) return { status: 422, zeilen };
  }
  positional.forEach((f, i) => { if (neu[i]) neu[i].quantity = f.value; });
  for (const f of mitKey) neu.find((z) => `updates[${z.key}]` === f.name).quantity = f.value;
  return { status: 200, zeilen: neu };
}

test('Mengenwaehler einer Warenkorbzeile heisst updates[<Zeilen-Key>], auch bei line_index 0', async () => {
  const html = await waehler({ variant: variante(11), in_cart_quantity: 3, line_index: 0, line_key: '11:abc' });
  assert.match(feld(html), /name="updates\[11:abc\]"/);
  assert.doesNotMatch(html, /name="updates\[\]"/);
});

test('ohne Zeilen-Key bleibt das bisherige Verhalten (Schnellbestellliste, Produktseite)', async () => {
  assert.match(feld(await waehler({ variant: variante(11), in_cart_quantity: 2, line_index: 3, min: 0 })), /name="updates\[\]"/);
  assert.match(feld(await waehler({ variant: variante(11) })), /name="quantity"/);
});

test('cart-products uebergibt item.key, tp-cart-gruppe nutzt line_item.key', () => {
  const produkte = lies('snippets/cart-products.liquid');
  assert.match(produkte, /render 'quantity-selector',[^%]*line_index: item\.index,[^%]*line_key: item\.key,/);
  assert.match(lies('snippets/tp-cart-gruppe.liquid'), /<input type="hidden" name="updates\[\{\{ line_item\.key \}\}\]" value="\{\{ line_item\.quantity \}\}">/);
});

test('alle Aufrufer mit line_index: Warenkorb mit Key, Schnellbestellliste ohne Formular', () => {
  const aufrufer = ['sections', 'snippets', 'blocks'].flatMap((ordner) => fs.readdirSync(path.join(root, ordner))
    .filter((f) => f.endsWith('.liquid'))
    .map((f) => `${ordner}/${f}`)
    .filter((f) => /render 'quantity-selector'[^%]*line_index:/.test(lies(f))));
  assert.deepEqual(aufrufer.sort(), ['sections/quick-order-list.liquid', 'snippets/cart-products.liquid']);
  // Die Schnellbestellliste zeigt Varianten, keine Warenkorbzeilen, und schickt
  // per JS ueber Varianten-IDs - ihr Feld steht in keinem Formular.
  assert.doesNotMatch(lies('sections/quick-order-list.liquid'), /<form\b|form="cart-form"/);
});

// Zeile wie im Rollenrechner: berechnet, Menge in m2, Waehler gesperrt.
const rolle = (key, quantity) => ({
  key, quantity, url: '/products/beispiel',
  properties: { Art: 'Meterware', Rollenbreite: '400 cm', 'Gewünschte Länge': '200 cm', 'Fläche (aufgerundet)': '8,00 m²' },
  product: { title: 'Beispiel-Teppichboden', type: 'Teppichboden', metafields: { custom: { preis_pro_001_qm: { value: false } } } },
  variant: variante(key),
});
const stueck = (key, quantity, available = true) => ({
  key, quantity, url: '/products/stueck', properties: {},
  product: { title: 'Beispiel-Zubehoer', type: 'Zubehör', metafields: { custom: { preis_pro_001_qm: { value: false } } } },
  variant: variante(key, available),
});

/** Mengenspalte einer Zeile wie in cart-products.liquid (Waehler + Mengenteil). */
async function mengenspalte(cart, item) {
  const berechnet = (await engine.parseAndRender(templates['tp-cart-gruppe'], { cart, line_item: item, teil: 'berechnet' })).includes('ja');
  const sel = await waehler({ cart, product: item.product, variant: item.variant, in_cart_quantity: item.quantity,
    line_index: cart.items.indexOf(item), line_key: item.key, can_update_quantity: !berechnet });
  const menge = await engine.parseAndRender(templates['tp-cart-gruppe'], { cart, line_item: item, teil: 'menge' });
  return sel + menge;
}

test('berechnete Zeile: festes Feld traegt den Key, der gesperrte Waehler wird nicht gesendet', async () => {
  const item = rolle('22:rolle', 8);
  const cart = { items: [item], attributes: {} };
  assert.deepEqual(gesendet(await mengenspalte(cart, item)), [{ name: 'updates[22:rolle]', value: 8 }]);
});

test('veraltete Seite (zweiter Tab legt Zeile vorn an): jede Zeile behaelt ihre Menge', async () => {
  const teppich = rolle('22:rolle', 2450);
  const leiste = stueck('33:leiste', 3);
  const seite = { items: [teppich, leiste], attributes: {} };
  let html = '';
  for (const item of seite.items) html += await mengenspalte(seite, item);
  const kleber = stueck('44:kleber', 1);
  const ergebnis = shopifyUpdates([kleber, teppich, leiste], gesendet(html));
  assert.equal(ergebnis.status, 200);
  assert.deepEqual(ergebnis.zeilen.map((z) => [z.key, z.quantity]), [['44:kleber', 1], ['22:rolle', 2450], ['33:leiste', 3]]);
});

test('gesperrtes Feld einer nicht mehr verfuegbaren Zeile verschiebt keine Menge', async () => {
  const einzelstueck = stueck('55:sonderposten', 1, false);
  const teppich = rolle('22:rolle', 2450);
  const leiste = stueck('33:leiste', 3);
  const seite = { items: [einzelstueck, teppich, leiste], attributes: {} };
  let html = '';
  for (const item of seite.items) html += await mengenspalte(seite, item);
  assert.ok(!gesendet(html).some((f) => f.name === 'updates[55:sonderposten]'), 'disabled wird nicht gesendet');
  const ergebnis = shopifyUpdates(seite.items, gesendet(html));
  assert.deepEqual(ergebnis.zeilen.map((z) => [z.key, z.quantity]), [['55:sonderposten', 1], ['22:rolle', 2450], ['33:leiste', 3]]);
});
