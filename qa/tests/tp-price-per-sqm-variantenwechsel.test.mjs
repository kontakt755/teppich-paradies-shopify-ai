// U16: Der Paket-Preisblock (snippets/tp-price-per-sqm.liquid) blieb nach dem
// Variantenwechsel auf der Startvariante stehen. assets/product-price.js ersetzt nach
// variant:update nur [ref="priceContainer"] - den Ref muss der Block also tragen.
// Geprueft wird der echte Weg: Snippet fuer Variante A und B rendern, dann
// updatePrice aus product-price.js mit dem HTML von B aufrufen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lese = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneDoc = (datei) => lese(datei).replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');

let sqm = ohneDoc('snippets/tp-price-per-sqm.liquid');
sqm = sqm.slice(0, sqm.indexOf('{% stylesheet %}'));
const engine = new Liquid({ timezoneOffset: 0, templates: {
  'tp-aktion-aktiv': ohneDoc('snippets/tp-aktion-aktiv.liquid'),
  'tp-rabatt-sichtbar': ohneDoc('snippets/tp-rabatt-sichtbar.liquid'),
  'tp-aktion-laufend': ohneDoc('snippets/tp-aktion-laufend.liquid'),
  'tp-ist-sonderposten': ohneDoc('snippets/tp-ist-sonderposten.liquid'),
  'tp-sonderposten-preisbeleg': ohneDoc('snippets/tp-sonderposten-preisbeleg.liquid'),
  'tp-sonderposten-flaeche': ohneDoc('snippets/tp-sonderposten-flaeche.liquid'),
  'tp-verkaufseinheit': ohneDoc('snippets/tp-verkaufseinheit.liquid'),
  'tp-paketinhalt': '',
  'tp-uvp-zeile': ohneDoc('snippets/tp-uvp-zeile.liquid').replace(/{%\s*stylesheet\s*%}[\s\S]*?{%\s*endstylesheet\s*%}/, ''),
} });
engine.registerFilter('money_without_currency', (c) => (Number(c) / 100).toFixed(2).replace('.', ','));

// Dauerrabatt am Produkt; nur Variante A hat einen Vergleichspreis.
const produkt = { metafields: { aktion: { klasse: { value: 'preisanker' } } } };
const rendern = (selected_variant) => engine.parseAndRender(sqm, { selected_variant, sqm_per_package: 2.5, product: produkt });

// product-price.js ist ein Theme-Modul: Importmap und Browser-Klassen gibt es in Node
// nicht, sie werden durch Attrappen ersetzt. Die Austauschlogik bleibt die echte.
globalThis.HTMLElement ??= class {};
let ProductPrice;
globalThis.customElements = { get: () => undefined, define: (_name, klasse) => { ProductPrice = klasse; } };
const quelle = lese('assets/product-price.js')
  .replace("import { ThemeEvents, VariantUpdateEvent } from '@theme/events';", "const ThemeEvents = { variantUpdate: 'variant:update' };")
  .replace("import { Component } from '@theme/component';",
    'class Component { connectedCallback() {} disconnectedCallback() {} querySelector() { return null; } }');
await import(`data:text/javascript;base64,${Buffer.from(quelle).toString('base64')}`);

// Kleinste DOM-Attrappe: das Element mit ref="priceContainer" samt Inhalt (div-Paare
// gezaehlt), austauschbar in der Seite - so wie Component.refs es liefert.
function priceContainer(html, seite) {
  const start = /<div\b[^>]*\sref="priceContainer"[^>]*>/.exec(html);
  if (!start) return null;
  const tag = /<div\b|<\/div>/g;
  tag.lastIndex = start.index;
  let tiefe = 0;
  for (let m; (m = tag.exec(html));) {
    tiefe += m[0] === '</div>' ? -1 : 1;
    if (tiefe === 0) break;
  }
  const outer = html.slice(start.index, tag.lastIndex);
  return { outer, replaceWith(neu) { seite.html = seite.html.replace(outer, neu.outer); } };
}

test('Paket-Preisblock zeigt nach variant:update Preis und Streichpreis der neuen Variante', async () => {
  const htmlA = await rendern({ price: 5890, compare_at_price: 6990 });
  const htmlB = await rendern({ price: 6475, compare_at_price: null });
  // Vorbedingung: der Server rendert die Varianten verschieden (5890 / 2,5 und 6475 / 2,5).
  assert.match(htmlA, /tp-price-per-sqm__amount[^>]*>[\s\S]*?23,56/);
  assert.match(htmlA, /tp-price-per-sqm__compare/);
  assert.match(htmlB, /tp-price-per-sqm__amount[^>]*>[\s\S]*?25,90/);

  const seite = { html: `<product-price data-block-id="b1" data-product-id="7">${htmlA}</product-price>` };
  const preis = new ProductPrice();
  preis.dataset = { blockId: 'b1', productId: '7' };
  preis.refs = { priceContainer: priceContainer(seite.html, seite) };

  preis.updatePrice({
    target: {},
    detail: {
      resource: { id: 2 },
      data: {
        html: {
          querySelector: (selektor) => {
            assert.equal(selektor, 'product-price[data-block-id="b1"]');
            return { querySelector: (s) => (s === '[ref="priceContainer"]' ? priceContainer(htmlB, null) : null) };
          },
        },
      },
    },
  });

  assert.match(seite.html, /tp-price-per-sqm__amount[^>]*>[\s\S]*?25,90/, 'neuer Preis je m²');
  assert.match(seite.html, /64,75&nbsp;€ pro Originalpaket/, 'neuer Paketpreis');
  assert.doesNotMatch(seite.html, /23,56|58,90/, 'nichts mehr von Variante A');
  assert.doesNotMatch(seite.html, /tp-price-per-sqm__compare|Aktionspreis/, 'Variante B ist nicht reduziert');
});
