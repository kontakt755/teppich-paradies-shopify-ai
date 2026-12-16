import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const ohneBlock = (name) => readFileSync(new URL('../../snippets/' + name + '.liquid', import.meta.url), 'utf8')
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '')
  .replace(/{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/g, '');
const engine = new Liquid({ templates: {
  'tp-cart-einzelpreis-einheit': ohneBlock('tp-cart-einzelpreis-einheit'),
  'tp-zahl-de': ohneBlock('tp-zahl-de'),
} });
const source = ohneBlock('tp-cart-checkout-menge');
const zeile = (quantity, custom = {}, title = '') => ({ quantity, variant: { title }, product: { metafields: { custom } } });
const render = async (...items) => (await engine.parseAndRender(source, { cart: { items } })).replace(/\s+/g, ' ').trim();
const qm = { preis_pro_001_qm: { value: true } };

test('Teppich nach Mass und Kettelservice stehen in einem Satz', async () => {
  const satz = await render(zeile(600, qm), zeile(1000, {}, 'je 0,01 laufender Meter'));
  assert.match(satz, /In der Kasse steht die Menge ohne Komma: 600 für 6,00 m², 1000 für 10,00 m\. Der Preis bleibt gleich\./);
  assert.equal(satz.match(/data-tp-checkout-menge/g).length, 1);
});

test('Profile und kleine Mengen behalten die exakte Einheit', async () => {
  assert.match(await render(zeile(95, { preis_pro_001_lfm: { value: true } })), /95 für 0,95 m\./);
  assert.match(await render(zeile(1, qm)), /: 1 für 0,01 m²\./);
  assert.match(await render(zeile(100, qm)), /100 für 1,00 m²\./);
});

test('gleiche Zeilen erscheinen einmal, mehr als zwei Beispiele werden gekuerzt', async () => {
  assert.match(await render(zeile(600, qm), zeile(600, qm)), /ohne Komma: 600 für 6,00 m²\./);
  const lang = await render(zeile(600, qm), zeile(1000, {}, 'je 0,01 laufender Meter'), zeile(800, qm));
  assert.match(lang, /600 für 6,00 m², 1000 für 10,00 m usw\./);
  assert.ok(!lang.includes('800'));
});

test('gleiche Menge in m² und m bleibt in beiden Reihenfolgen zwei Beispiele', async () => {
  const flaeche = zeile(1000, qm);
  const kante = zeile(1000, {}, 'je 0,01 laufender Meter');
  assert.match(await render(flaeche, kante), /ohne Komma: 1000 für 10,00 m², 1000 für 10,00 m\. Der Preis/);
  assert.match(await render(kante, flaeche), /ohne Komma: 1000 für 10,00 m, 1000 für 10,00 m²\. Der Preis/);
});

test('ohne Hundertstel-Artikel gibt es keinen Satz', async () => {
  assert.equal(await render(), '');
  assert.equal(await render(zeile(6)), '');
  assert.equal(await render(zeile(9, { preis_pro_001_qm: { value: false } })), '');
  assert.equal(await render(zeile(0, qm)), '');
});

test('Warenkorbzeile rechnet die Menge nicht mehr einzeln vor', () => {
  const gruppe = readFileSync(new URL('../../snippets/tp-cart-gruppe.liquid', import.meta.url), 'utf8');
  assert.ok(!gruppe.includes('tp-cart-checkout-menge'));
});

test('Warenkorb blendet nur die Anzeige der Kettel-Variante aus', () => {
  const quelle = readFileSync(new URL('../../snippets/cart-products.liquid', import.meta.url), 'utf8');
  assert.match(quelle, /unless item\.variant\.title contains '0,01 laufender Meter'/);
  // Die Preiseinheit haengt weiter am unveraenderten Variantentitel.
  assert.match(ohneBlock('tp-cart-einzelpreis-einheit'), /variant\.title contains '0,01 laufender Meter'/);
});

test('Zuschnitt von der Restrolle: Kasse zeigt die Lagerbuchung, der Warenkorb erklaert sie', async () => {
  const bundle = { quantity: 1, properties: { Rollenzuschnitt: '300 cm' }, item_components: [{ quantity: 15, title: 'Linguria 174 silbergrau – Restposten, 500 cm' }], variant: { title: '300 cm' }, product: { metafields: { custom: {} } } };
  const satz = await render(zeile(600, qm), bundle);
  assert.match(satz, /zusätzlich „15 × … Restposten“\. Das ist nur die Abbuchung von unserer Rolle \(300 cm\), kein weiterer Teppich\./);
  assert.equal(satz.match(/data-tp-checkout-rolle/g).length, 1);
  // Ohne Rollenzuschnitt kein Satz, auch nicht bei anderen Bundles.
  assert.ok(!(await render(zeile(600, qm))).includes('Restrolle'));
  const anderes = { ...bundle, properties: {} };
  assert.ok(!(await render(anderes)).includes('Restrolle'));
});

test('Festpreis-Teppich von der Restrolle: Hinweis auf den Bestandteil in der Kasse', async () => {
  const fest = { quantity: 2, variant: { title: 'Default Title' }, product: { tags: ['tp-festpreis', 'tp-rollen-festpreis'], metafields: { custom: {} } },
    properties: { _RollenverbrauchCm: '100' }, item_components: [{ title: 'Restposten', quantity: 4 }] };
  assert.match(await render(fest), /„4 × … Restposten“\. Das ist nur die Abbuchung von unserer Rolle \(200 cm\), kein weiterer Teppich\./);
  // Ohne Bestandteil oder ohne Tag kein Satz.
  assert.equal(await render({ ...fest, item_components: [] }), '');
  assert.equal(await render({ ...fest, product: { tags: ['tp-festpreis'], metafields: { custom: {} } } }), '');
});
