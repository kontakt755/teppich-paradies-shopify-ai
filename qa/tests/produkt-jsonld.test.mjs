import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Liquid } from 'liquidjs';

// Product-JSON-LD fuer Kaufprodukte. Merchant Center liest die Produktseite
// ("automatische Artikelaktualisierung") und verwirft jedes Angebot ohne
// offers.price - es erscheint dann als "Produkt wird nicht angezeigt".
// Geprueft wird deshalb: jedes Angebot hat einen Preis, er ist der m2-Preis
// der Seite, und Service-/Hilfsprodukte bekommen weiterhin gar kein JSON-LD.
//
// Grenze: LiquidJS ist nicht Shopifys Liquid; image_url/structured_data sind
// hier Attrappen. Geprueft wird die Angebotsstruktur, nicht das Rendering.

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tpl = readFileSync(join(root, 'snippets', 'tp-product-structured-data.liquid'), 'utf8');

// Das Snippet rendert seit 2026-09-23 ein Teil-Snippet (Merkmale als
// additionalProperty), deshalb muss LiquidJS Partials aus snippets/ finden.
// Shopifys {% doc %} kennt es nicht - hier als Leertag angemeldet.
const eng = new Liquid({
  strictFilters: false,
  strictVariables: false,
  root: join(root, 'snippets'),
  extname: '.liquid',
});
eng.registerTag('doc', {
  parse(tagToken, remainTokens) {
    while (remainTokens.length) {
      const t = remainTokens.shift();
      if (t.name === 'enddoc') return;
    }
  },
  render: () => '',
});
eng.registerFilter('image_url', v => (typeof v === 'string' ? v : '//cdn/bild.jpg'));
eng.registerFilter('json', v => JSON.stringify(v ?? null));

const variante = (o = {}) => ({
  id: o.id ?? 1,
  title: o.title ?? '400 cm / Sand',
  price: o.price ?? 2390,
  compare_at_price: o.compare_at_price ?? null,
  sku: o.sku ?? 'CVX_333',
  barcode: o.barcode ?? '',
  available: o.available ?? true,
  options: o.options ?? ['400 cm', 'Sand'],
  featured_image: null,
  metafields: { custom: { rollenbreite: { value: o.rollenbreite ?? 4 } } },
});

const produkt = (o = {}) => ({
  id: 42,
  title: o.title ?? 'Eichwald Eiche Greige',
  type: o.type ?? 'Vinyl von der Rolle',
  tags: o.tags ?? [],
  vendor: 'TeppichParadies',
  description: o.description ?? 'Beschreibung',
  url: '/products/eichwald',
  images: [],
  featured_image: null,
  options: o.options ?? ['Breite', 'Farbe'],
  variants: o.variants ?? [variante()],
  metafields: {
    custom: {
      preis_pro_001_qm: { value: o.per001 ?? false },
      wunschmass_mindestbreite_cm: { value: 0 },
      ...(o.merkmale ?? {}),
    },
  },
});

const rendern = async (p) => eng.parseAndRender(tpl, {
  product_resource: p,
  request: { origin: 'https://www.teppich-paradies.net' },
  cart: { currency: { iso_code: 'EUR' } },
  shop: { name: 'TeppichParadies' },
});

const gruppe = (html) => {
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, 'kein JSON-LD ausgegeben');
  return JSON.parse(m[1]);
};

test('Meterware: jede Variante hat offers.price in Euro je m2', async () => {
  const d = gruppe(await rendern(produkt()));
  assert.equal(d['@type'], 'ProductGroup');
  assert.equal(d.hasVariant.length, 1);
  const off = d.hasVariant[0].offers;
  assert.equal(off.price, 23.9, 'offers.price fehlt oder ist falsch');
  assert.equal(off.priceCurrency, 'EUR');
  assert.equal(off.priceSpecification.price, 23.9, 'Einheitspreis muss gleich offers.price sein');
  assert.equal(off.priceSpecification.referenceQuantity.unitCode, 'MTK');
  assert.equal(d.description, 'Beschreibung');
  assert.equal(d.hasVariant[0].description, undefined, 'Beschreibung steht nur am ProductGroup');
});

test('HTML-Beschreibung wird bereinigt und vorhandene Variantenpreise bleiben einzeln korrekt', async () => {
  const description = '<p>Vorhandene <strong>Produktbeschreibung</strong> mit Daten.</p>';
  const p = produkt({ description, variants: [
    variante({ id: 1, price: 2032, compare_at_price: 2390 }),
    variante({ id: 2, title: '500 cm / Sand', price: 2797, compare_at_price: 3290 }),
  ] });
  const d = gruppe(await rendern(p));
  assert.equal(d.description, 'Vorhandene Produktbeschreibung mit Daten.');
  assert.equal(d.hasVariant[0].description, undefined, 'Beschreibung steht nur am ProductGroup');
  assert.deepEqual(d.hasVariant.map(variant => variant.offers.price), [20.32, 27.97]);
  assert.deepEqual(d.hasVariant.map(variant => variant.offers.priceCurrency), ['EUR', 'EUR']);
});

test('Absatz- und Ueberschriftengrenzen werden zu Leerzeichen, keine verklebten Woerter (SEO-Audit 2026-09-30)', async () => {
  const description = '<h2>Zafira Teppichboden</h2><p>Zafira ist <strong>weich</strong>.</p>\n<ul><li>Samtweicher Flor</li><li>Stuhlrollengeeignet</li></ul>Zeile eins<br>Zeile zwei';
  const p = produkt({ description });
  const d = gruppe(await rendern(p));
  assert.equal(d.description, 'Zafira Teppichboden Zafira ist weich. Samtweicher Flor Stuhlrollengeeignet Zeile eins Zeile zwei');
});

test('nur GTINs mit gültiger Länge, nur Ziffern und korrekter Prüfziffer werden ausgegeben', async () => {
  const p = produkt({ variants: [
    variante({ id: 1, barcode: '12345670' }),
    variante({ id: 2, barcode: '123456789012' }),
    variante({ id: 3, barcode: '4002245718333' }),
    variante({ id: 4, barcode: '12345678901231' }),
    variante({ id: 5, sku: 'LINARTMOON_4129', barcode: 'LINARTMOON_4129' }),
    variante({ id: 6, barcode: '4002245718334' }),
    variante({ id: 7, barcode: '123456789012345' }),
    variante({ id: 8, barcode: '0000000000000' }),
  ] });
  const d = gruppe(await rendern(p));
  assert.equal(d.hasVariant[0].gtin8, '12345670');
  assert.equal(d.hasVariant[1].gtin12, '123456789012');
  assert.equal(d.hasVariant[2].gtin13, '4002245718333');
  assert.equal(d.hasVariant[3].gtin14, '12345678901231');
  for (const variant of d.hasVariant.slice(4)) {
    assert.equal(variant.gtin, undefined);
    assert.equal(variant.gtin8, undefined);
    assert.equal(variant.gtin12, undefined);
    assert.equal(variant.gtin13, undefined);
    assert.equal(variant.gtin14, undefined);
  }
  // Die SKU (Grosshaendler-Artikelnummer) steht bewusst nicht im Markup.
  for (const variant of d.hasVariant) assert.equal(variant.sku, undefined);
});

test('leere Produktbeschreibung erzeugt keinen leeren Description-Wert', async () => {
  const d = gruppe(await rendern(produkt({ description: '' })));
  assert.equal(d.description, undefined);
  assert.equal(d.hasVariant[0].description, undefined);
});

test('Preis je 0,01 m2 wird auf den m2-Preis hochgerechnet', async () => {
  const p = produkt({ per001: true, variants: [variante({ price: 89, rollenbreite: 0 })] });
  const d = gruppe(await rendern(p));
  assert.equal(d.hasVariant[0].offers.price, 89);
  assert.equal(d.hasVariant[0].offers.priceSpecification.price, 89);
});

test('Wunschmass-, opc- und Nullpreis-Varianten bleiben ohne Angebot', async () => {
  const p = produkt({ variants: [
    variante({ id: 1 }),
    variante({ id: 2, title: 'Wunschmaß / Sand', options: ['Wunschmaß', 'Sand'] }),
    variante({ id: 3, title: 'opc-rechner' }),
    variante({ id: 4, title: '500 cm / Sand', price: 0 }),
  ] });
  const d = gruppe(await rendern(p));
  assert.equal(d.hasVariant.length, 1);
  assert.equal(d.hasVariant[0].offers.price, 23.9);
});

test('Serviceprodukte bekommen weiterhin gar kein JSON-LD', async () => {
  for (const p of [produkt({ type: 'Service' }), produkt({ type: 'Musterservice' }), produkt({ tags: ['service'] })]) {
    assert.equal((await rendern(p)).trim(), '');
  }
});

test('Standardprodukte nutzen dasselbe ProductGroup mit Einzelpreisen ohne Variantenbeschreibung', async () => {
  const p = produkt({ type: 'Sockelleisten', options: ['Farbe'], description: '<p>Vorhandene <strong>Sockelleistenbeschreibung</strong>.</p>', variants: [
    variante({ id: 1, price: 903, compare_at_price: 950, sku: 'SOCKEL-1', barcode: '4002245718333', rollenbreite: 0 }),
    variante({ id: 2, price: 1080, compare_at_price: 1200, sku: 'SOCKEL-2', barcode: 'SOCKEL-2', available: false, rollenbreite: 0 }),
  ] });
  const d = gruppe(await rendern(p));
  assert.equal(d['@type'], 'ProductGroup');
  assert.equal(d.hasVariant.length, 2);
  assert.equal(d.description, 'Vorhandene Sockelleistenbeschreibung.');
  assert.equal(d.hasVariant[0].description, undefined, 'Beschreibung steht nur am ProductGroup');
  assert.deepEqual(d.hasVariant.map(v => v.offers.price), [9.03, 10.8]);
  assert.deepEqual(d.hasVariant.map(v => v.offers.priceCurrency), ['EUR', 'EUR']);
  assert.deepEqual(d.hasVariant.map(v => v.offers.availability), ['https://schema.org/InStock', 'https://schema.org/OutOfStock']);
  assert.equal(d.hasVariant[0].gtin13, '4002245718333');
  assert.equal(d.hasVariant[1].gtin, undefined);
  assert.equal(d.hasVariant[1].sku, undefined);
  assert.equal(d.hasVariant[0].offers.priceSpecification, undefined, 'Einzelpreis darf keine m2-Referenz erhalten');
});

test('Merkmale stehen als additionalProperty im ProductGroup-Knoten', async () => {
  const d = gruppe(await rendern(produkt({
    merkmale: {
      material: { type: 'single_line_text_field', value: 'PVC' },
      nutzungsklassen: { type: 'list.metaobject_reference', value: [{ nutzungsklasse: '23' }, { nutzungsklasse: '33' }] },
      rollenbreite: { type: 'number_decimal', value: 4 },
    },
  })));
  const alsMap = Object.fromEntries((d.additionalProperty ?? []).map((x) => [x.name, x.value]));
  assert.equal(alsMap.Material, 'PVC');
  assert.equal(alsMap.Nutzungsklassen, '23, 33');
  assert.equal(alsMap.Rollenbreite, '4 m');
  // Der Preis bleibt unangetastet - genau dafuer gibt es diese Datei.
  assert.equal(d.hasVariant[0].offers.price, 23.9);
});

test('Ohne gepflegte Merkmale entsteht kein leeres additionalProperty', async () => {
  const d = gruppe(await rendern(produkt()));
  assert.equal('additionalProperty' in d, false);
  assert.equal(d.hasVariant[0].offers.price, 23.9);
});

// Theme-Audit 2026-12-07, B5: Varianten unterschieden sich im JSON-LD nur nach
// Farbe. Breite/Groesse/Ausfuehrung kamen nicht vor, Produkte ohne Farboption
// (Teppichbremse) hatten gar kein variesBy - Google konnte die Varianten nicht
// auseinanderhalten. Preise und Angebote bleiben dabei unveraendert.
const SIZE = 'https://schema.org/size';
const COLOR = 'https://schema.org/color';

test('Farbe + Breite: color und size je Variante, variesBy nennt beide', async () => {
  const p = produkt({ options: ['Farbe', 'Breite'], variants: [
    variante({ id: 1, title: 'Rot / 400 cm', options: ['Rot', '400 cm'] }),
    variante({ id: 2, title: 'Rot / 500 cm', options: ['Rot', '500 cm'] }),
  ] });
  const d = gruppe(await rendern(p));
  assert.deepEqual(d.variesBy, [COLOR, SIZE]);
  assert.deepEqual(d.hasVariant.map((v) => [v.color, v.size]), [['Rot', '400 cm'], ['Rot', '500 cm']]);
  assert.deepEqual(d.hasVariant.map((v) => v.offers.price), [23.9, 23.9]);
  assert.equal(d.hasVariant[0].additionalProperty, undefined);
});

test('Breite vor Farbe: Reihenfolge der Optionen egal', async () => {
  const d = gruppe(await rendern(produkt()));
  assert.deepEqual(d.variesBy, [COLOR, SIZE]);
  assert.equal(d.hasVariant[0].color, 'Sand');
  assert.equal(d.hasVariant[0].size, '400 cm');
});

test('Nur Ausfuehrung (Teppichbremse): size und variesBy size, keine Farbe', async () => {
  const p = produkt({ type: 'Zubehör', options: ['Ausführung'], variants: [
    variante({ id: 1, title: '3 mm, 120 × 180 cm', options: ['3 mm, 120 × 180 cm'], price: 6599, rollenbreite: 0 }),
    variante({ id: 2, title: '3 mm, 180 × 290 cm', options: ['3 mm, 180 × 290 cm'], price: 12099, rollenbreite: 0 }),
  ] });
  const d = gruppe(await rendern(p));
  assert.deepEqual(d.variesBy, [SIZE]);
  assert.deepEqual(d.hasVariant.map((v) => v.size), ['3 mm, 120 × 180 cm', '3 mm, 180 × 290 cm']);
  assert.equal(d.hasVariant[0].color, undefined);
  assert.deepEqual(d.hasVariant.map((v) => v.offers.price), [65.99, 120.99]);
});

for (const name of ['Größe', 'Länge', 'Gebinde', 'Stärke']) {
  test(`Option ${name} gilt als size`, async () => {
    const p = produkt({ type: 'Zubehör', options: ['Farbe', name], variants: [
      variante({ id: 1, title: 'Grau / A', options: ['Grau', 'A'], rollenbreite: 0 }),
    ] });
    const d = gruppe(await rendern(p));
    assert.deepEqual(d.variesBy, [COLOR, SIZE]);
    assert.equal(d.hasVariant[0].size, 'A');
  });
}

test('Dekor ist die Farbe (Sockelleisten, Vinyl)', async () => {
  const p = produkt({ type: 'Sockelleisten', options: ['Dekor'], variants: [
    variante({ id: 1, title: 'Eiche Hell', options: ['Eiche Hell'], rollenbreite: 0 }),
  ] });
  const d = gruppe(await rendern(p));
  assert.deepEqual(d.variesBy, [COLOR]);
  assert.equal(d.hasVariant[0].color, 'Eiche Hell');
  assert.equal(d.hasVariant[0].size, undefined);
});

test('Nur Farbe: wie bisher, kein size', async () => {
  const p = produkt({ options: ['Farbe'], variants: [variante({ options: ['Sand'], title: 'Sand' })] });
  const d = gruppe(await rendern(p));
  assert.deepEqual(d.variesBy, [COLOR]);
  assert.equal(d.hasVariant[0].color, 'Sand');
  assert.equal('size' in d.hasVariant[0], false);
});

test('Option ohne schema.org-Gegenstueck (Ruecken) steht als additionalProperty an der Variante', async () => {
  const p = produkt({ options: ['Farbe', 'Breite', 'Rücken'], variants: [
    variante({ id: 1, title: 'Rot / 67 cm / Latexrücken', options: ['Rot', '67 cm', 'Latexrücken'] }),
  ] });
  const d = gruppe(await rendern(p));
  assert.deepEqual(d.variesBy, [COLOR, SIZE]);
  assert.equal(d.hasVariant[0].size, '67 cm');
  assert.deepEqual(d.hasVariant[0].additionalProperty, [{ '@type': 'PropertyValue', name: 'Rücken', value: 'Latexrücken' }]);
});

// Preview 2026-12-07: In Shopify-Liquid ueberschreibt "assign i = i | plus: 0" die
// for-Schleifenvariable nicht (LiquidJS schon) - size kam leer, name als null an.
// Darum darf kein Snippet des JSON-LD seine Schleifenvariable neu zuweisen.
test('JSON-LD-Snippets weisen keine for-Schleifenvariable neu zu', () => {
  for (const datei of ['snippets/tp-sd-varianten-optionen.liquid', 'snippets/tp-product-structured-data.liquid']) {
    const code = readFileSync(join(root, datei), 'utf8');
    for (const [, v] of code.matchAll(/\bfor (\w+) in\b/g)) {
      assert.doesNotMatch(code, new RegExp(`assign ${v}\\s*=`), `${datei}: Schleifenvariable ${v} wird neu zugewiesen`);
    }
  }
});

test('Einzelvariante (Title / Default Title): kein variesBy, kein size, kein additionalProperty', async () => {
  const p = produkt({ type: 'Zubehör', options: ['Title'], variants: [
    variante({ title: 'Default Title', options: ['Default Title'], rollenbreite: 0 }),
  ] });
  const d = gruppe(await rendern(p));
  assert.equal('variesBy' in d, false);
  assert.equal('size' in d.hasVariant[0], false);
  assert.equal('additionalProperty' in d.hasVariant[0], false);
});
