// Paket F (Shop-Qualitaet 2027): Produktmodule laden nur auf Produktseiten -
// und ueberall, sobald der Schnellkauf eingeschaltet ist (Codex-Review #2705).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const quelle = readFileSync(new URL('../../snippets/scripts.liquid', import.meta.url), 'utf8');
const MODULE = ['product-form.js', 'fly-to-cart.js', 'product-sku.js', 'product-inventory.js', 'media-gallery.js', 'quick-add.js'];

// Nur der Kopf mit der Entscheidung und die Skript-Tags, ohne doc/importmap.
const teil = quelle.slice(quelle.indexOf('{%- liquid'));
const snippet = (name) =>
  readFileSync(new URL(`../../snippets/${name}.liquid`, import.meta.url), 'utf8').replace(/\{%-? doc -?%\}[\s\S]*?\{%-? enddoc -?%\}/, '');
const engine = new Liquid({
  templates: { 'tp-skript-spaet': snippet('tp-skript-spaet'), 'tp-spaet-laden': snippet('tp-spaet-laden') },
  jekyllInclude: false,
  globals: {},
});
engine.registerFilter('asset_url', (n) => '/assets/' + n);

function rendern(kontext) {
  const daten = {
    settings: { quick_add: false, ...kontext.settings },
    template: { name: kontext.template },
    request: { page_type: kontext.template, design_mode: kontext.editor ?? false },
    localization: { available_countries: [], available_languages: [] },
    product: { id: 1 },
  };
  // request ist in Shopify global und damit auch in render-Snippets sichtbar
  return engine.parseAndRender(teil, daten, { globals: { request: daten.request } });
}

async function geladen(kontext) {
  const html = await rendern(kontext);
  // trifft echte Tags (src=) und Platzhalter (data-src=)
  return MODULE.filter((m) => html.includes('src="/assets/' + m + '"'));
}

test('Produktseite laedt alle Produktmodule', async () => {
  assert.deepEqual(await geladen({ template: 'product' }), MODULE);
});

test('Kategorie und Suche ohne Schnellkauf laden keines', async () => {
  assert.deepEqual(await geladen({ template: 'collection' }), []);
  assert.deepEqual(await geladen({ template: 'search' }), []);
});

test('mit Schnellkauf laden Kategorie und Suche alle Produktmodule', async () => {
  assert.deepEqual(await geladen({ template: 'collection', settings: { quick_add: true } }), MODULE);
  assert.deepEqual(await geladen({ template: 'search', settings: { quick_add: true } }), MODULE);
});

// Issue 2986: Auf der Produktseite kommt Unkritisches erst nach dem LCP-Bild.
const sofort = (html, datei) => new RegExp(`(?<!data-)src="/assets/${datei.replace('.', '\\.')}"`).test(html);
const spaet = (html, datei) => html.includes(`type="text/tp-spaet" data-src="/assets/${datei}"`);

test('Produktseite: Kaufweg laedt sofort, Unkritisches spaet, Lader ist dabei', async () => {
  const html = await rendern({ template: 'product' });
  for (const d of ['product-form.js', 'variant-picker.js', 'media-gallery.js', 'slideshow.js', 'dialog.js']) assert.ok(sofort(html, d), d);
  for (const d of ['sticky-add-to-cart.js', 'quick-add.js', 'popover-polyfill.js']) {
    assert.ok(spaet(html, d), d);
    assert.ok(!sofort(html, d), d);
  }
  assert.ok(html.includes('style[data-tp-spaet]'));
});

test('andere Seiten und Theme-Editor: nichts wird verzoegert', async () => {
  for (const k of [{ template: 'collection', settings: { quick_add: true } }, { template: 'product', editor: true }]) {
    const html = await rendern(k);
    assert.ok(!html.includes('text/tp-spaet'));
    assert.ok(sofort(html, 'quick-add.js'));
  }
});
