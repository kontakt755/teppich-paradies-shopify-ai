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
const engine = new Liquid();
engine.registerFilter('asset_url', (n) => '/assets/' + n);

async function geladen(kontext) {
  const html = await engine.parseAndRender(teil, {
    settings: { quick_add: false, ...kontext.settings },
    template: { name: kontext.template },
    request: { page_type: kontext.template },
    localization: { available_countries: [], available_languages: [] },
    product: { id: 1 },
  });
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
