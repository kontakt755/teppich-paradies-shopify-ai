import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Liquid } from 'liquidjs';

// Standard-Preisfilter ausblenden, wo Variantenpreis und Kartenpreis auseinanderlaufen
// (snippets/tp-preisfilter-versteckt.liquid; w-189 Teppichboden, Paketware, nach Mass).
const root = path.resolve(import.meta.dirname, '../..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const engine = new Liquid({ root: path.join(root, 'snippets'), extname: '.liquid' });
engine.registerTag('doc', {
  parse(token, tokens) { while (tokens.length && tokens.shift().name !== 'enddoc') {} },
  render() { return ''; },
});
const snippet = read('snippets/tp-preisfilter-versteckt.liquid');
const versteckt = async (collection) => (await engine.parseAndRender(snippet, { collection })).trim() === 'ja';

test('Teppichboden-Kollektionen: Haupt, Unterkategorien, Marken, Buero, Nadelfilz-Preisklassen', async () => {
  for (const handle of ['teppichboden', 'teppichboden-velours', 'teppichboden-hochflor', 'teppichboden-sisal', 'jab-anstoetz-teppichboden', 'vorwerk-teppichboden', 'teppichboden-buero-gewerbe', 'angebote-teppichboden', 'nadelfilz-einstieg', 'nadelfilz-premium']) {
    assert.equal(await versteckt({ handle, title: 'x' }), true, handle);
  }
});

test('Paketware-Liste und Teppiche nach Mass bleiben ausgeblendet', async () => {
  for (const handle of ['vinylboden-1', 'vinylboden-klickvinyl', 'laminat', 'parkett', 'teppichfliesen', 'teppichplanken', 'angebote', 'teppich-nach-mass', 'sisal-kokos-teppiche-nach-mass']) {
    assert.equal(await versteckt({ handle, title: 'x' }), true, handle);
  }
  assert.equal(await versteckt({ handle: 'laeufer-xy', title: 'Läufer nach Maß' }), true, 'Titel nach Maß');
});

test('Gemischte Kollektionen: alle Produkte und Black-Week-Aktionen (NAV-02, Rundgang 06.11.2026)', async () => {
  for (const handle of ['all', 'black-week-2026', 'black-week-2027']) {
    assert.equal(await versteckt({ handle, title: 'x' }), true, handle);
  }
  for (const handle of ['alle-teppiche', 'week-angebote', 'aktion-black-week']) {
    assert.equal(await versteckt({ handle, title: 'x' }), false, `${handle}: kein Handle-Anfang black-week`);
  }
});

test('Alles andere behaelt den Standard-Preisfilter', async () => {
  for (const handle of ['teppiche-standardgroessen', 'bodenleisten', 'zubehoer', 'sauberlaufmatten', 'linoleum', 'auslauf']) {
    assert.equal(await versteckt({ handle, title: 'Teppiche' }), false, handle);
  }
  // Aufgabe 3025: die Sammelkategorie mischt Stueckpreise mit Massteppichen je 0,01 m2.
  assert.equal(await versteckt({ handle: 'teppiche', title: 'Teppiche' }), true);
  assert.equal(await versteckt({ handle: '', title: '' }), false, 'ohne Kollektion (Suche)');
  assert.equal(await versteckt(null), false, 'collection nil');
});

test('Reste & Sonderposten: Preisfilter aus, Kettelteppich ohne eigene Karte neben seiner Rolle', async () => {
  // Restrollen je m2 neben Kettelteppichen je 0,01 m2 (09.11.2026).
  assert.equal(await versteckt({ handle: 'reste-sonderposten', title: 'Reste & Sonderposten' }), true);
  // Zusammenlegung: Section ueberspringt den Kettelteppich nur, wenn seine Rolle
  // (service.einfass_basis) mit auf der Seite steht; die Rollenkarte verlinkt ihn.
  const section = read('sections/main-collection.liquid');
  assert.match(section, /collection\.handle == 'reste-sonderposten' and collection\.products_count <= products_per_page/);
  assert.match(section, /tp_rest_rollen contains tp_rest_marke[\s\S]*continue/);
  assert.match(read('blocks/tp-card-aktion.liquid'), /einfass_basis\.value\.id == closest\.product\.id/);
});
