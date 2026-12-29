import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Issue 2999: Kategorieseiten am Handy - weniger Weg bis zum ersten Preis, ohne Texte,
// H1 oder Links zu entfernen.
const root = path.resolve(import.meta.dirname, '../..');
const lies = (d) => fs.readFileSync(path.join(root, d), 'utf8');

test('die flache Handy-Karte der Reihen steht nur in tp-zubehoer-produkte.css', () => {
  const css = lies('assets/tp-zubehoer-produkte.css');
  const start = css.indexOf('Flache Karte am Handy');
  assert.ok(start > 0);
  const flach = css.slice(start, css.indexOf('\n}\n', start));
  assert.match(flach, /max-width: 749px/);
  for (const teil of ['--tp-karte-bild: 132px', 'grid-template-rows: repeat(15, auto) 1fr', '.tp-ab-preis__qualitaet {', '.tp-rabatt-badge--karte {', '.tp-rabatt-badge__zusatz {']) {
    assert.ok(flach.includes(teil), `${teil} fehlt`);
  }
  // Ein zweiter Regelsatz im Kartenraster wuerde diese Datei still ueberstimmen.
  assert.doesNotMatch(lies('snippets/tp-kartenraster.liquid'), /teppich-gruppe/);
});

test('die Filterzeile am Handy nennt Sortierung und Anzahl, die Suche bleibt bei "Filtern"', () => {
  const f = lies('blocks/filters.liquid');
  assert.match(f, /\{% render 'tp-filterzeile', teil: 'knopf', sortierung: block_settings\.enable_sorting %\}/);
  assert.match(f, /\{% render 'tp-filterzeile', teil: 'anzahl', anzahl: products_count %\}/);
  const z = lies('snippets/tp-filterzeile.liquid');
  assert.match(z, /request\.page_type == 'collection' and sortierung -%\}\s*Filtern und sortieren\s*\{%- else -%\}\s*\{\{- 'actions\.show_filters' \| t -\}\}/);
  assert.match(z, /request\.page_type == 'collection' -%\}\s*<span class="tp-filterzeile-anzahl" role="status">\{\{ 'content\.item_count' \| t: count: anzahl \}\}/);
});

test('die Einleitung wird nur gekuerzt angezeigt, nie aus dem Dokument genommen', () => {
  const kompakt = lies('blocks/tp-mobil-kompakt.liquid');
  assert.match(kompakt, /max-width: 749px[\s\S]*-webkit-line-clamp: 1/);
  assert.doesNotMatch(kompakt, /text-block[^{]*\{[^}]*display: none/);
  assert.match(lies('sections/hero_split.liquid'), /<div class="hero-feature-split__body-\{\{ hero_id \}\}">\{\{ section\.settings\.body \}\}<\/div>/);
});
