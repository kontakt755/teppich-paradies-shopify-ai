// SEO-Technik S1 (2026-12-24): 213 Parkett- und 67 Laminatprodukte zeigten
// "Parkett > Laminat & Parkett" statt umgekehrt, sichtbar und im BreadcrumbList.
// Rendert den echten Krumen-Teil des Snippets.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const src = readFileSync(new URL('../../snippets/product-information-content.liquid', import.meta.url), 'utf8');
const a = src.indexOf("  {%- if request.page_type == 'product' -%}\n    {%- liquid");
const e = src.indexOf("  {% if settings.desktop_media_position == 'left' and product_has_media", a);
assert.ok(a > 0 && e > a, 'Anker fehlt');
const engine = new Liquid();
engine.registerTag('render', { parse() {}, render: () => 'Testdiele' });

const k = (handle, title) => ({ id: handle, handle, title, url: `/collections/${handle}` });
const SAMMEL = k('laminat-parkett', 'Laminat & Parkett');
const INTERN = k('intern-regulaerer-preis', 'Intern: Regulärer Preis (rabattcode-fähig)');

async function krume(type, collections) {
  const html = await engine.parseAndRender(src.slice(a, e), {
    request: { page_type: 'product', origin: 'https://shop.example' }, routes: { root_url: '/' }, collections: {},
    product: { type, collections, tags: [], vendor: 'Test', url: '/products/testdiele' },
  });
  const sichtbar = [...html.matchAll(/<a [^>]*href="([^"]+)">([^<]+)<\/a>/g)].map(m => [m[2], m[1]]);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]).itemListElement;
  assert.deepEqual(ld.map(x => x.position), ld.map((_, i) => i + 1));
  assert.deepEqual(ld.slice(0, -1).map(x => [x.name, x.item.replace('https://shop.example', '')]), sichtbar, 'sichtbar und JSON-LD gleich');
  return sichtbar.map(x => x[0]);
}

for (const [type, handle] of [['Parkett', 'parkett'], ['Laminat', 'laminat']]) {
  test(`${type}: Sammelseite steht ueber ${type}, in jeder Reihenfolge der Kollektionen`, async () => {
    const eigen = k(handle, type);
    for (const liste of [[INTERN, eigen, SAMMEL], [SAMMEL, eigen, INTERN]]) {
      assert.deepEqual(await krume(type, liste), ['Start', 'Laminat & Parkett', type]);
    }
  });
}

test('Nur in der Sammelseite: sie bleibt die einzige Stufe; ohne Sammelseite nur die eigene', async () => {
  assert.deepEqual(await krume('Parkett', [INTERN, SAMMEL]), ['Start', 'Laminat & Parkett']);
  assert.deepEqual(await krume('Parkett', [INTERN, k('parkett', 'Parkett')]), ['Start', 'Parkett']);
});

test('Uebrige Produktarten unveraendert', async () => {
  assert.deepEqual(await krume('Klickvinyl', [k('vinylboden-1', 'Vinylboden'), k('vinylboden-klickvinyl', 'Vinylboden - Klickvinyl'), INTERN]),
    ['Start', 'Vinylboden', 'Klickvinyl']);
  assert.deepEqual(await krume('Teppichboden', [k('teppichboden', 'Teppichboden'), k('teppichboden-velours', 'Teppichboden Velours')]),
    ['Start', 'Teppichboden', 'Teppichboden Velours']);
});
