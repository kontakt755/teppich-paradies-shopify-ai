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

test('Feldrahmen nutzen --tp-linie-eingabe und liegen ueber 3:1 auf Weiss', () => {
  const farbe = lesen('snippets/tp-gestaltung.liquid').match(/--tp-linie-eingabe: #([0-9a-f]{6})/)[1];
  const l = [0, 2, 4].map((i) => parseInt(farbe.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  assert.ok(1.05 / (0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] + 0.05) >= 3);
  for (const [datei, regel] of [
    ['sections/contact-form.liquid', /\.kontakt-formular textarea \{[^}]*border: 1px solid var\(--tp-linie-eingabe/],
    ['assets/tp-widerruf.css', /\.tp-wr__feld textarea \{[^}]*border: 1px solid var\(--tp-linie-eingabe/],
    ['blocks/tp-zubehoer-menge.liquid', /\.tp-zm__box \.tp-zm__input \{\s+border-color: var\(--tp-linie-eingabe/],
    ['assets/base.css', /\.product-details \.quantity-selector,\s+\.quick-add-modal \.quantity-selector \{\s+border-color: var\(--tp-linie-eingabe/],
  ]) assert.match(lesen(datei), regel, datei);
});

test('Fussbereich: ab 750 px feste offene Spalten, am Handy Aufklapper', () => {
  const q = lesen('blocks/tp-footer-links.liquid');
  assert.doesNotMatch(q, /tp-fl-acc__summary \{ pointer-events: none/);
  const ab = q.indexOf('  (function () {\n    if (!window.matchMedia) return;');
  const code = q.slice(ab, q.indexOf('})();', ab) + 5);
  const kopf = { attr: {}, setAttribute(n, w) { this.attr[n] = w; }, removeAttribute(n) { delete this.attr[n]; } };
  const spalte = { open: true, querySelector: () => kopf };
  const hoerer = {};
  const handy = { matches: false, addEventListener: (n, f) => { hoerer.change = f; } };
  vm.runInNewContext(code, {
    window: { matchMedia: () => handy },
    document: { querySelectorAll: () => [spalte], addEventListener: (n, f) => { hoerer[n] = f; } },
  });
  const klick = () => { let verhindert = false; hoerer.click({ target: { closest: () => kopf }, preventDefault: () => { verhindert = true; } }); return verhindert; };
  assert.deepEqual([spalte.open, kopf.attr.tabindex, klick()], [true, '-1', true]);
  handy.matches = true; hoerer.change();
  assert.deepEqual([spalte.open, kopf.attr.tabindex, klick()], [false, undefined, false]);
  handy.matches = false; hoerer.change();
  assert.deepEqual([spalte.open, kopf.attr.tabindex], [true, '-1'], 'nach dem Drehen auf Querformat wieder offen');
});

test('Ausverkaufte Groessen: lesbare Farbe statt Deckkraft, weiter unterscheidbar', () => {
  const q = lesen('blocks/tp-groessen-form.liquid');
  assert.doesNotMatch(q.match(/\.tp-gf__karte--aus \{[^}]*\}/)[0], /opacity/);
  assert.match(q, /\.tp-gf__karte--aus \{\s+border-style: dashed/);
  assert.match(q, /\.tp-gf__karte--aus :is\(\.tp-gf__masse, \.tp-gf__preis\) \{\s+font-weight: 400;\s+color: var\(--tp-muted, #595959\)/);
});

test('Produkttext mit pd-card: h3/h4 schliessen als Ebene 2/3 an die h1 an', async () => {
  const q = lesen('snippets/text.liquid');
  const code = q.match(/\{%- liquid\s+# TP: Produkttexte[\s\S]*?-%\}/)[0];
  const lauf = (text) => new Liquid().parseAndRender(`${code}{{ tp_text }}`, { block_settings: { text }, plain_text: text });
  assert.equal(await lauf('<div class="pd-card"><h3>A</h3><h4>B</h4></div>'), '<div class="pd-card"><h3 aria-level="2">A</h3><h4 aria-level="3">B</h4></div>');
  for (const text of ['<h3>A</h3>', '<h2>X</h2><div class="pd-card"><h3>A</h3></div>']) assert.equal(await lauf(text), text);
});

test('Seitenblaettern: gesperrte Pfeile haben eine Rolle zum Namen', () => {
  const pfeile = lesen('snippets/pagination-controls.liquid').match(/<span\s[^>]*aria-label=[^>]*>/g);
  assert.equal(pfeile.length, 2);
  for (const p of pfeile) assert.match(p, /role="link"[\s\S]*aria-disabled="true"/);
});
