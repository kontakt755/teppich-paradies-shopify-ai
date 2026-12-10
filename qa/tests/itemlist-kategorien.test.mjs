import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Liquid } from 'liquidjs';

// Audit 2026-12-07 Befund 9: ItemList auf Kategorieseiten, ohne Preise.
const root = path.resolve(import.meta.dirname, '../..');
const lies = (d) => fs.readFileSync(path.join(root, d), 'utf8');
const engine = new Liquid();
const SNIPPET = lies('snippets/tp-itemlist-kategorie.liquid').replace(/\{%- doc -%\}[\s\S]*?\{%- enddoc -%\}/, '');
const produkt = (handle, titel, extra = {}) => ({ handle, title: titel, tags: [], metafields: {}, ...extra });

const rendere = async (ctx) => {
  const out = await engine.parseAndRender(SNIPPET, { request: { origin: 'https://www.teppich-paradies.net' }, titel: 'Teppiche', ...ctx });
  const m = out.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  return { out, json: m ? JSON.parse(m[1]) : null };
};

test('ItemList: Position, absolute URL, Name - ohne Preise, gueltiges JSON mit Sonderzeichen', async () => {
  const { json, out } = await rendere({ products: [produkt('a-1', 'Velours "Alpha"'), produkt('b-2', 'Berber & Co')], offset: 0 });
  assert.equal(json['@type'], 'ItemList');
  assert.equal(json.name, 'Teppiche');
  assert.deepEqual(json.itemListElement, [
    { '@type': 'ListItem', position: 1, name: 'Velours "Alpha"', url: 'https://www.teppich-paradies.net/products/a-1' },
    { '@type': 'ListItem', position: 2, name: 'Berber & Co', url: 'https://www.teppich-paradies.net/products/b-2' },
  ]);
  assert.doesNotMatch(out, /offers|price/i);
});

test('ItemList: Position laeuft ueber Seiten fort', async () => {
  const { json } = await rendere({ products: [produkt('c-3', 'C')], offset: 24 });
  assert.equal(json.itemListElement[0].position, 25);
});

test('ItemList: leere Kollektion gibt nichts aus', async () => {
  const { out } = await rendere({ products: [], offset: 0 });
  assert.equal(out.trim(), '');
});

test('ItemList: Kettelteppich mit sichtbarer Rolle entfaellt, Position bleibt lueckenlos', async () => {
  const kettel = produkt('k', 'Kettel', { tags: ['gekettelt'], metafields: { service: { einfass_basis: { value: { id: 7 } } } } });
  const { json } = await rendere({ products: [produkt('r', 'Rolle'), kettel, produkt('s', 'S')], offset: 0, rollen: '|7|' });
  assert.deepEqual(json.itemListElement.map((i) => [i.position, i.name]), [[1, 'Rolle'], [2, 'S']]);
});

test('Section rendert den Snippet fuer jede Kollektion mit Produkten, Offset aus der Paginierung', () => {
  const s = lies('sections/main-collection.liquid');
  assert.match(s, /collection\.products\.size > 0[\s\S]{0,200}paginate\.current_page \| minus: 1 \| times: products_per_page[\s\S]{0,200}render 'tp-itemlist-kategorie'/);
  assert.doesNotMatch(s, /@type":"ItemList"/);
});
