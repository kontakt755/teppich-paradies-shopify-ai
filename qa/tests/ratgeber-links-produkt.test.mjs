// SEO-Technik S5 (2026-12-24): Produktseiten verlinkten keinen Ratgeber.
// blocks/tp-ratgeber-links zeigt je Produktart ein bis zwei vorhandene Artikel.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const wurzel = new URL('../../', import.meta.url);
const lies = pfad => readFileSync(new URL(pfad, wurzel), 'utf8');
const src = lies('blocks/tp-ratgeber-links.liquid')
  .replace(/\{% (doc|stylesheet|schema) %\}[\s\S]*?\{% end\1 %\}/g, '');
const pfade = [...src.matchAll(/tp_rl_artikel = '([^']+)'/g)].flatMap(m => m[1].split(','));

// Belegt veroeffentlicht: Quelltext im Repository mit Status freigegeben/veroeffentlicht.
const belegt = new Map();
for (const ordner of ['teppichboden', 'vinylboden', 'weitere-boeden', 'untergrund']) {
  for (const datei of readdirSync(new URL(`content/ratgeber/${ordner}/`, wurzel)).filter(d => d.endsWith('.json'))) {
    const j = JSON.parse(lies(`content/ratgeber/${ordner}/${datei}`));
    if (['freigegeben', 'veroeffentlicht'].includes(j.status)) belegt.set(`${j.blog}/${datei.replace('.json', '')}`, j);
  }
}

const engine = new Liquid();
const alle = Object.fromEntries([...belegt.keys()].map(p => [p, { id: p, url: `/blogs/${p}`, title: `Titel & ${p}` }]));
const html = (type, { tags = [], articles = alle, template_suffix = null } = {}) => engine.parseAndRender(src, {
  product: { type, tags, template_suffix }, articles, block: { id: 'b1', settings: { titel: 'Aus dem Ratgeber' } },
});
const links = h => [...h.matchAll(/href="([^"]+)"/g)].map(m => m[1]);

test('Jeder verlinkte Artikel ist im Repository freigegeben', () => {
  assert.ok(pfade.length >= 15);
  for (const p of pfade) assert.ok(belegt.has(p), `${p} ist nicht als veroeffentlicht belegt`);
});

test('Jede Bodenart zeigt ein bis zwei Links, Teppichfliesen den eigenen', async () => {
  for (const type of ['Teppichboden', 'Teppich nach Maß', 'Klickvinyl', 'Klebevinyl', 'Vinyl von der Rolle', 'Laminat', 'Parkett', 'Kork', 'Linoleumboden', 'Kautschukboden', 'Kunstrasen', 'Sauberlauf']) {
    const l = links(await html(type));
    assert.ok(l.length >= 1 && l.length <= 2, `${type}: ${l.length} Links`);
  }
  assert.deepEqual(links(await html('Teppichboden', { tags: ['art: teppichfliese'] })), ['/blogs/ratgeber-teppichboden/teppichfliesen-im-buero']);
  // Eine Fliese traegt den Tag nicht, aber die Vorlage "fliese".
  assert.deepEqual(links(await html('Teppichboden', { tags: ['art: teppichboden'], template_suffix: 'fliese' })), ['/blogs/ratgeber-teppichboden/teppichfliesen-im-buero']);
});

test('Unveroeffentlichtes faellt weg, ohne Treffer und bei fremder Produktart rendert nichts', async () => {
  const einer = { 'ratgeber-weitere-boeden/parkett-pflegen': alle['ratgeber-weitere-boeden/parkett-pflegen'] };
  assert.deepEqual(links(await html('Parkett', { articles: einer })), ['/blogs/ratgeber-weitere-boeden/parkett-pflegen']);
  assert.equal((await html('Parkett', { articles: {} })).trim(), '');
  assert.equal((await html('Bauchemie')).trim(), '');
  assert.match(await html('Parkett'), /Titel &amp; /, 'Titel maskiert');
});

test('Block steht in den Bodenvorlagen nach Rechner und Kaufknoepfen', () => {
  assert.ok(existsSync(new URL('blocks/tp-ratgeber-links.liquid', wurzel)));
  for (const [vorlage, kauf] of [['rolle', 'tp_rollware_rechner_sales1'], ['planken', 'paket_auswahl_xLTafR'], ['fliese', 'paket_auswahl_xLTafR'], ['einfassung', 'tp_einfass_konfigurator_1']]) {
    const j = JSON.parse(lies(`templates/product.${vorlage}.json`).replace(/^\s*\/\*[\s\S]*?\*\//, ''));
    const d = j.sections.main.blocks['product-details'];
    assert.equal(d.blocks.tp_ratgeber_links.type, 'tp-ratgeber-links');
    const platz = n => d.block_order.indexOf(n);
    assert.ok(platz(kauf) >= 0 && platz('tp_ratgeber_links') > platz(kauf), vorlage);
    assert.ok(platz('tp_ratgeber_links') > platz('buy_buttons_eYQEYi'), vorlage);
  }
});
