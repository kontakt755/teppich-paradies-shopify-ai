// Ratgeber-Artikel ohne Titelbild (Messung 2026-12-21: 15 Stueck) bekamen kein
// image im Article-JSON-LD und als og:image nur das Logo. Ersatz ist das
// Bereichsbild des Blogs, dasselbe wie auf der Bereichskarte /pages/ratgeber.
//
// Grenze: LiquidJS ist nicht Shopifys Liquid. Gerendert wird nur das
// Zuordnungs-Snippet; die Einbindung (images[...]) ist ein Quelltext-Test.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Liquid } from 'liquidjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lies = rel => readFileSync(join(root, rel), 'utf8');
const eng = new Liquid({ strictFilters: false, strictVariables: false });
const snippet = lies('snippets/tp-ratgeber-ersatzbild.liquid').replace(/\{%-?\s*doc\s*-?%\}[\s\S]*?\{%-?\s*enddoc\s*-?%\}/, '');

function bereichsBilder() {
  const roh = lies('templates/page.ratgeber-start.json');
  const json = JSON.parse(roh.slice(roh.indexOf('{', roh.indexOf('*/'))));
  const paare = {};
  for (const sec of Object.values(json.sections)) {
    if (sec.type !== 'tp-ratgeber-bereiche') continue;
    for (const b of Object.values(sec.blocks || {})) {
      if (b.settings?.blog && b.settings?.bild) paare[b.settings.blog] = b.settings.bild.replace('shopify://shop_images/', '');
    }
  }
  return paare;
}

test('Ersatzbild je Bereich = Bild der Bereichskarte auf /pages/ratgeber', async () => {
  const paare = bereichsBilder();
  assert.ok(Object.keys(paare).length >= 4, `zu wenige Bereiche: ${JSON.stringify(paare)}`);
  for (const [handle, datei] of Object.entries(paare)) {
    const out = (await eng.parseAndRender(snippet, { handle })).trim();
    assert.equal(out, datei, `Bereich ${handle}`);
  }
});

test('unbekannter Blog: kein Ersatzbild', async () => {
  assert.equal((await eng.parseAndRender(snippet, { handle: 'news' })).trim(), '');
  assert.equal((await eng.parseAndRender(snippet, {})).trim(), '');
});

test('JSON-LD nutzt Titelbild, sonst Ersatzbild', () => {
  const sd = lies('snippets/tp-ratgeber-structured-data.liquid');
  assert.match(sd, /assign rg_s_bild = artikel\.image/);
  assert.match(sd, /render 'tp-ratgeber-ersatzbild', handle: blog\.handle/);
  assert.match(sd, /assign rg_s_bild = images\[rg_s_ersatz\]/);
  assert.match(sd, /"image": \[\{\{ rg_s_bild \| image_url/);
});

test('og:image: Ersatzbild vor dem Logo', () => {
  const mt = lies('snippets/meta-tags.liquid');
  const ersatz = mt.indexOf("render 'tp-ratgeber-ersatzbild'");
  const logo = mt.indexOf('assign tp_og_bild = settings.logo');
  assert.ok(ersatz > 0 && logo > ersatz, 'Ersatzbild muss vor dem Logo-Rueckfall stehen');
  assert.match(mt, /assign tp_og_bild = images\[tp_og_ersatz\]/);
});
