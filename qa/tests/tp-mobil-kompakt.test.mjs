import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Liquid } from 'liquidjs';

// Handy-Kompaktansicht (Werkbank w-375): nur Teppichboden und Vorwerk, damit
// Vorher/Nachher messbar bleibt. Alle anderen Kategorien, auch JAB in derselben
// Vorlage wie Vorwerk, bleiben unveraendert.
const root = path.resolve(import.meta.dirname, '../..');
const lies = (d) => fs.readFileSync(path.join(root, d), 'utf8');
const SNIPPET = lies('snippets/tp-mobil-kompakt.liquid');
const engine = new Liquid();
const gate = async (handle) => (await engine.parseAndRender(SNIPPET, { collection: { handle } })).trim();

test('das Gate gilt nur fuer Teppichboden, Vorwerk und die Raum-Kategorien', async () => {
  assert.equal(await gate('teppichboden'), 'ja');
  assert.equal(await gate('vorwerk-teppichboden'), 'ja');
  for (const handle of ['teppichboden-schlafzimmer', 'teppichboden-wohnzimmer', 'teppichboden-kinderzimmer', 'teppichboden-hochflor', 'teppichboden-kurzflor', 'teppichboden-nadelvlies', 'teppichboden-buero-gewerbe']) {
    assert.equal(await gate(handle), 'ja', `${handle} kuerzt die Einleitung wie die Uebersicht`);
  }
  for (const handle of ['jab-anstoetz-teppichboden', 'vinylboden-1', 'teppiche', 'angebote-teppichboden']) {
    assert.equal(await gate(handle), '', `${handle} darf nicht kompakt werden`);
  }
});

test('beide Vorlagen setzen den Kompakt-Block hinter die Einleitung', () => {
  for (const vorlage of ['templates/collection.teppichboden.json', 'templates/collection.teppichboden-marke.json', 'templates/collection.json']) {
    const json = JSON.parse(lies(vorlage).replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ''));
    const kopf = json.sections.section;
    const bloecke = Object.entries(kopf.blocks).filter(([, b]) => b.type === 'tp-mobil-kompakt');
    assert.equal(bloecke.length, 1, `${vorlage}: genau ein Kompakt-Block`);
    const reihenfolge = kopf.block_order;
    const beschreibung = reihenfolge.findIndex((id) => kopf.blocks[id]?.settings?.text === '{{ closest.collection.description }}'
      || (kopf.blocks[id]?.type === 'tp-kategorie-text' && kopf.blocks[id].settings.teil === 'einleitung'));
    assert.ok(beschreibung >= 0, `${vorlage}: Beschreibungsblock gefunden`);
    assert.equal(reihenfolge[beschreibung + 1], bloecke[0][0], `${vorlage}: Kompakt-Block steht direkt hinter der Einleitung`);
  }
});

test('der Musterkasten steht im Raster: am Handy nach Karte 4, ab 750 px nach Karte 6, nicht davor', () => {
  const raster = lies('sections/main-collection.liquid');
  assert.match(raster, /tp-teppichboden-kampagne-kasten', variante: 'einschub'/);
  assert.match(raster, /tp-teppichboden-kampagne-kasten', variante: 'einschub-breit'/);
  assert.match(raster, /forloop\.index == 6/);
  assert.doesNotMatch(lies('sections/tp-teppichboden-kampagne.liquid'), /variante: 'nur-desktop'/);
  const css = lies('assets/tp-teppichboden-kampagne.css');
  assert.match(css, /\.tp-tbk--einschub \{ display: none; \}/);
  assert.match(css, /\.tp-tbk-section:not\(:has\(\.tp-tbk\)\) \{ display: none; \}/);
});

test('die Zwei-Zeilen-Kuerzung trifft den Einleitungsblock, den die Vorlagen wirklich ausgeben', () => {
  // Am 24.11. ersetzte blocks/tp-kategorie-text den Horizon-Textblock; die Kuerzung
  // zielte weiter nur auf rte-formatter und griff im Shop nicht mehr (Befund 04.12.).
  const klasse = lies('blocks/tp-kategorie-text.liquid').match(/class="([^"]*)"/)[1];
  assert.match(klasse, /\btp-kategorie-text\b/);
  const css = lies('blocks/tp-mobil-kompakt.liquid');
  assert.match(klasse, /\btext-block\b/);
  assert.match(css, /\.text-block:has\(\+ \.tp-mk-mehr\[aria-expanded='false'\]\) \{\s*display: -webkit-box;[\s\S]*?-webkit-line-clamp: 2;/);
});
