// Warenkorb am Handy (Durchsicht 2026-12-03): Lieferzeit je Ware aus derselben
// Quelle wie Produktseite und strukturierte Daten, im Schubfach haften nur
// Summe und Kaufknopf, der Muster-Ablauf verwirft die gemerkte Artikelzahl.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = path.resolve(import.meta.dirname, '../..');
const lies = name => fs.readFileSync(path.join(root, name), 'utf8');
const engine = new Liquid({ root: path.join(root, 'snippets'), extname: '.liquid' });
for (const tag of ['doc', 'stylesheet']) engine.registerTag(tag, {
  parse(token, tokens) { while (tokens.length && tokens.shift().name !== `end${tag}`) {} },
  render() { return ''; },
});
engine.registerFilter('asset_url', name => `/cdn/${name}`);

const settings = { tp_lieferdatum_annahmeschluss: '14:00', tp_lieferzeit_sonderposten: '5–7 Werktage' };
const produkt = (o = {}) => ({
  available: o.available ?? true,
  tags: o.tags ?? [],
  type: o.type ?? 'Teppichboden',
  handle: o.handle ?? 'beispiel',
  template_suffix: o.suffix ?? 'rolle',
  vendor: '',
  metafields: { service: { lieferzeit: { value: o.lieferzeit ?? '' }, einfassung: { value: o.einfassung ?? '' } } },
});
const zeile = (o = {}) => ({ sku: o.sku ?? 'ABC_1', properties: o.properties ?? {}, requires_shipping: o.versand ?? true, product: produkt(o) });
const rendern = async line => (await engine.parseAndRender(
  "{% render 'tp-cart-lieferzeit', line_item: line %}", { line }, { globals: { settings } },
)).trim();

test('Rollenware: Vorlagenwert mit Datum, wie die Produktseite', async () => {
  const html = await rendern(zeile({ suffix: 'rolle' }));
  assert.match(html, /tp-lieferzeit--warenkorb/);
  assert.match(html, /data-tp-lieferdatum data-text="2–5 Werktage"/);
  assert.match(html, /Lieferzeit: 2–5 Werktage/);
});

test('Produktfeld service.lieferzeit geht vor', async () => {
  const html = await rendern(zeile({ suffix: 'einfassung', lieferzeit: 'ca. 5–8 Werktage inkl. Ketteln' }));
  assert.match(html, /Lieferzeit: ca\. 5–8 Werktage inkl\. Ketteln/);
});

test('Sonderposten: eigene Theme-Einstellung', async () => {
  assert.match(await rendern(zeile({ tags: ['sonderposten'] })), /Lieferzeit: 5–7 Werktage/);
});

test('ohne Werktage oder bei Auslauf: Text ohne Datum', async () => {
  const tage = await rendern(zeile({ suffix: 'matte-nach-mass' }));
  assert.match(tage, /Lieferzeit: ca\. 14 Tage/);
  assert.ok(!tage.includes('data-tp-lieferdatum'));
  assert.ok(!(await rendern(zeile({ tags: ['auslauf'] }))).includes('data-tp-lieferdatum'));
});

test('keine Zeile: Muster, Teppich-Bestandteil, Service, ausverkauft, unbekannte Vorlage', async () => {
  assert.equal(await rendern(zeile({ properties: { _Muster_ID: 'x' } })), '');
  assert.equal(await rendern(zeile({ sku: 'M-ABC_1' })), '');
  assert.equal(await rendern(zeile({ properties: { 'Zu Teppich': 'Gavotta' } })), '');
  assert.equal(await rendern(zeile({ type: 'Service' })), '');
  assert.equal(await rendern(zeile({ available: false })), '');
  assert.equal(await rendern(zeile({ suffix: 'laeufer-nach-mass' })), '');
});

test('Warenkorbzeile rendert die Lieferzeit einmal unter dem Titel', () => {
  const quelle = lies('snippets/cart-products.liquid');
  assert.equal(quelle.split("render 'tp-cart-lieferzeit'").length - 1, 1);
  assert.ok(quelle.indexOf("render 'tp-cart-lieferzeit'") < quelle.indexOf('cart-items__variants-wrapper'));
});

test('Schubfach am Handy: nur Summe und Kaufknopf haften, Schnellkauf scrollt', () => {
  const quelle = lies('snippets/header-actions.liquid');
  const huelle = quelle.slice(quelle.indexOf('<div class="tp-drawer-kasse">'), quelle.indexOf("teil: 'schnellkauf'"));
  assert.ok(huelle.includes("teil: 'kasse'"));
  assert.ok(huelle.includes('</div>'), 'Schnellkauf steht ausserhalb der haftenden Huelle');
  assert.match(quelle, /@media screen and \(max-width: 749px\) \{\s*\.cart-drawer__summary \{\s*display: contents;/);
  assert.match(quelle, /\.tp-drawer-kasse \{\s*position: sticky;\s*bottom: 0;/);
});

test('Schubfach am Handy: Abschalten bei niedrigen Bildschirmen misst und trifft die neue Leiste', () => {
  const js = lies('assets/cart-drawer.js');
  assert.match(js, /summary\.getBoundingClientRect\(\)\.height \|\| leiste\?\.getBoundingClientRect\(\)\.height/);
  assert.match(lies('snippets/header-actions.liquid'), /\[cart-summary-sticky='false'\] \.tp-drawer-kasse \{\s*position: static;/);
});

test('Lieferdatum-Skript laedt mit dem Schubfach, nicht erst per Morph', () => {
  const quelle = lies('snippets/header-actions.liquid');
  const kopf = quelle.slice(0, quelle.indexOf('<cart-drawer-component'));
  assert.match(kopf, /'tp-lieferdatum\.js' \| asset_url/);
});

test('Muster-Ablauf verwirft die gemerkte Artikelzahl vor dem Wechsel in den Warenkorb', () => {
  const js = lies('assets/tp-sample-checkout.js');
  const weg = js.indexOf("sessionStorage.removeItem('cart-count')");
  assert.ok(weg > 0 && weg < js.indexOf("window.location.href = window.TP_SAMPLE_CART_URL"));
});

// Weihnachtspause (Befund #3119): einmal ueber den Positionen, nicht je Zeile.
const mitPause = { ...settings, tp_lieferpause_von: '2098-12-24', tp_lieferpause_bis: '2099-01-03' };
const korb = async (zeilen, einst = mitPause) => (await engine.parseAndRender(
  "{% render 'tp-cart-lieferpause' %}", {}, { globals: { settings: einst, cart: { items: zeilen } } },
)).trim();

test('Weihnachtspause steht im Warenkorb einmal, die Zeilen tragen keinen Hinweis', async () => {
  const html = await korb([zeile(), zeile({ sku: 'B_1' }), zeile({ sku: 'C_1' })]);
  assert.equal(html.split('Weihnachtspause').length - 1, 1);
  assert.match(html, /tp-cart-lieferpause/);
  const zeileHtml = (await engine.parseAndRender(
    "{% render 'tp-cart-lieferzeit', line_item: line %}", { line: zeile() }, { globals: { settings: mitPause } },
  )).trim();
  assert.match(zeileHtml, /data-pause-von/);
  assert.doesNotMatch(zeileHtml, /Weihnachtspause/);
});

test('Weihnachtspause: keine Zeile ohne betroffene Ware oder ohne Fenster', async () => {
  assert.equal(await korb([zeile({ tags: ['sonderposten'] })]), '');
  assert.equal(await korb([zeile({ properties: { _Muster_ID: 'x' } }), zeile({ type: 'Service' })]), '');
  assert.equal(await korb([zeile()], settings), '');
  assert.equal(await korb([]), '');
});

test('Weihnachtspause: cart-products ruft den Hinweis einmal vor dem Formular', () => {
  const quelle = lies('snippets/cart-products.liquid');
  assert.equal(quelle.split("render 'tp-cart-lieferpause'").length - 1, 1);
  assert.ok(quelle.indexOf("render 'tp-cart-lieferpause'") < quelle.indexOf('<form'));
});
