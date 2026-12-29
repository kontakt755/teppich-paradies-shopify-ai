import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Issue 2999: Kategorieseiten am Handy - weniger Weg bis zum ersten Preis, ohne Texte,
// H1 oder Links zu entfernen.
const root = path.resolve(import.meta.dirname, '../..');
const lies = (d) => fs.readFileSync(path.join(root, d), 'utf8');

test('die flache Handy-Karte gilt auch fuer die Reihen auf Teppich nach Mass', () => {
  const raster = lies('snippets/tp-kartenraster.liquid');
  const flach = raster.slice(raster.indexOf('Flache Karte am Handy'));
  const regeln = flach.match(/\.tp-kartenraster\.product-grid-mobile--large:not\(\[product-grid-view='zoom-out'\]\)/g).length;
  const reihen = flach.match(/, \.tp-zubehoer-produkte--teppich-gruppe\)/g).length;
  assert.ok(regeln >= 10);
  assert.equal(reihen, regeln, 'jede Regel der flachen Karte gilt fuer Raster und Reihe');
  assert.match(lies('assets/tp-zubehoer-produkte.css'), /grid-template-rows: repeat\(15, auto\) 1fr/);
});

test('die Filterzeile am Handy nennt Sortierung und Anzahl, die Suche bleibt bei "Filtern"', () => {
  const f = lies('blocks/filters.liquid');
  assert.match(f, /request\.page_type == 'collection' and block_settings\.enable_sorting %\}\s*Filtern und sortieren\s*\{% else %\}\s*\{\{ 'actions\.show_filters' \| t \}\}/);
  assert.match(f, /class="tp-filterzeile-anzahl" role="status">\{\{ 'content\.item_count' \| t: count: products_count \}\}/);
});

test('die Einleitung wird nur gekuerzt angezeigt, nie aus dem Dokument genommen', () => {
  const kompakt = lies('blocks/tp-mobil-kompakt.liquid');
  assert.match(kompakt, /max-width: 749px[\s\S]*-webkit-line-clamp: 1/);
  assert.doesNotMatch(kompakt, /text-block[^{]*\{[^}]*display: none/);
  assert.match(lies('sections/hero_split.liquid'), /<div class="hero-feature-split__body-\{\{ hero_id \}\}">\{\{ section\.settings\.body \}\}<\/div>/);
});
