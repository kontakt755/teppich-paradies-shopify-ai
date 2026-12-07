// Theme-Audit 2026-12-07, B2: Produktkarten verlinkten Bild, Titel und Kartenflaeche
// immer auf variant.url (/products/x?variant=ID), auch wenn die Karte einfach die
// Standardvariante zeigt. Google crawlte dadurch tausende Varianten-Adressen.
// Regel (snippets/tp-kartenlink.liquid): Zeigt die Karte die Variante, die auch die
// Produktseite ohne Parameter vorwaehlt (erste verfuegbare, sonst erste), verlinkt
// sie die saubere Produktadresse. Zeigt sie bewusst eine andere Farbe (Suchfarbe,
// Farbfilter, Raumfarbe, Kettelbild, geklickter Farbpunkt), bleibt ?variant=.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneDoc = (code) => code.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');

const engine = new Liquid({ templates: { 'tp-kartenlink': ohneDoc(lies('snippets/tp-kartenlink.liquid')) } });
const link = async (product, variant) => (await engine.parseAndRender(
  "{% render 'tp-kartenlink', product: product, variant: variant %}", { product, variant },
)).trim();

const v = (id, available = true) => ({ id, available, url: `/products/test?variant=${id}` });
const produkt = (variants) => ({
  url: '/products/test',
  variants,
  first_available_variant: variants.find((x) => x.available) ?? null,
});

test('Standardvariante (erste verfuegbare): saubere Produktadresse', async () => {
  const p = produkt([v(1), v(2)]);
  assert.equal(await link(p, p.variants[0]), '/products/test');
});

test('Erste Variante ausverkauft: die erste verfuegbare ist die Standardvariante', async () => {
  const p = produkt([v(1, false), v(2), v(3)]);
  assert.equal(await link(p, p.variants[1]), '/products/test');
  assert.equal(await link(p, p.variants[0]), '/products/test?variant=1');
});

test('Andere Farbe (Suche, Filter, Raumfarbe, Farbpunkt): Varianten-Link bleibt', async () => {
  const p = produkt([v(1), v(2)]);
  assert.equal(await link(p, p.variants[1]), '/products/test?variant=2');
});

test('Alles ausverkauft: Produktseite waehlt die erste Variante vor', async () => {
  const p = produkt([v(1, false), v(2, false)]);
  assert.equal(await link(p, p.variants[0]), '/products/test');
  assert.equal(await link(p, p.variants[1]), '/products/test?variant=2');
});

test('Ohne Variante: Produktadresse', async () => {
  assert.equal(await link(produkt([v(1)]), null), '/products/test');
});

// Alle drei Links einer Karte folgen derselben Regel, sonst zeigt Bild auf X und Titel auf Y.
for (const [datei, muster] of [
  ['snippets/product-card.liquid', /href="\{\{-? ?tp_kartenlink ?-?\}\}"/],
  ['snippets/card-gallery.liquid', /ref="cardGalleryLink"/],
  ['blocks/tp-card-title.liquid', /ref="productTitleLink"/],
]) {
  test(`${datei}: Kartenlink kommt aus snippets/tp-kartenlink`, () => {
    const code = lies(datei);
    assert.match(code, /render 'tp-kartenlink'/);
    assert.match(code, muster);
    assert.doesNotMatch(code, /href="\{\{ (variant_to_link|tp_card_variant|tp_card_title_variant)\.url \}\}"/);
  });
}
