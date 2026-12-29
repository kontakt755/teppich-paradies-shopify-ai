/*
  Barrierefreiheit aus dem Shop-Audit 29.12.2026: Bildvergroesserung per
  Tastatur, Feldrahmen, Fussbereich, ausverkaufte Groessen, Ueberschriften.
*/
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const lesen = (pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');

test('Galerie: Bild per Tastatur vergroesserbar, Maus und Finger treffen weiter die Folie', () => {
  const q = lesen('snippets/product-media-gallery-content.liquid');
  const folie = q.slice(q.indexOf('{% capture children %}'), q.indexOf("{% render 'slideshow-slide'"));
  assert.match(folie, /render 'tp-galerie-zoom-taste', media: media, index: forloop\.index, zoom: block_settings\.zoom/);
  const taste = lesen('snippets/tp-galerie-zoom-taste.liquid');
  assert.match(taste, /if zoom and media\.media_type == 'image'[\s\S]*?<button\s+type="button"\s+class="[^"]*tp-galerie-zoom-taste"\s+aria-label="/);
  assert.doesNotMatch(taste, /on:click/, 'Der Klick laeuft ueber die Folie, sonst oeffnet er doppelt.');
  assert.match(q, /class="dialog-zoomed-gallery__dialog"\s+ref="dialog"\s+aria-label="[^"]+"/);
  const regel = lesen('snippets/product-media-gallery-content-styles.liquid').match(/\.tp-galerie-zoom-taste\.tp-galerie-zoom-taste \{[\s\S]*?\n  \}/)[0];
  assert.match(regel, /pointer-events: none/);
  assert.match(regel, /&:focus-visible \{\s+outline: 3px solid/);
  assert.match(lesen('assets/zoom-dialog.js'), /dialog\.close\(\);\s+this\.#fokusAufAktuelleFolie\(\);/);
});
