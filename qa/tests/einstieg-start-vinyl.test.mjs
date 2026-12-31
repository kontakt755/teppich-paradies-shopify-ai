import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Liquid } from 'liquidjs';

// Einstieg Startseite und Vinylboden (23.12.2026): der Online-Weg steht oben nur
// einmal, das Massteppich-Motiv im Hero; auf Vinylboden fuehrt ein Knopf vor den
// Verlegearten zu den Produkten.
const root = path.resolve(import.meta.dirname, '../..');
const lies = (d) => fs.readFileSync(path.join(root, d), 'utf8');
const vorlage = (name) => JSON.parse(lies(`templates/${name}.json`).replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ''));
const markup = (d) => lies(d)
  .replace(/{%-?\s*(schema|stylesheet|javascript)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, '');

const engine = new Liquid();
engine.registerFilter('asset_url', (x) => `/assets/${x}`);
engine.registerFilter('stylesheet_tag', () => '');
const rendere = (datei, kontext) => engine.parseAndRender(markup(datei), kontext);

test('Startseite: kompakter Hero, darunter sechs gleich grosse Bodenarten', async () => {
  const index = vorlage('index');
  const hero = index.sections.tp_start_hero.settings;
  assert.equal(hero.layout, 'kompakt');
  assert.match(hero.subline, /Bodenbeläge/);
  assert.match(hero.subline, /Bis zu zwei Muster je Bestellung kostenlos/);
  assert.deepEqual(index.order.slice(0, 2), ['tp_start_hero', 'tp_start_kategorien']);
  const kat = index.sections.tp_start_kategorien;
  assert.equal(kat.settings.sechser, true);
  assert.ok(Object.values(kat.blocks).every((b) => b.settings.zahl_zeigen === false), 'Karten ohne Produktzahl');
  assert.deepEqual(kat.block_order.slice(0, 6).map((b) => kat.blocks[b].settings.collection),
    ['teppich-nach-mass', 'teppichboden', 'vinylboden-1', 'laminat', 'parkett', 'linoleumboden-1']);
});

test('Startseite: Bewertung steht genau einmal oben, im Trust-Streifen', () => {
  const s = vorlage('index').sections;
  assert.equal(s.tp_start_hero.settings.bewertung_zeigen, false);
  assert.ok(!s.tp_start_trust.disabled);
});

test('Startseite: nur die erste Karte laedt mit hoher Prioritaet', () => {
  assert.equal(vorlage('index').sections.tp_start_kategorien.settings.erste_kachel_vorrang, true);
  assert.match(lies('sections/tp-start-kategorien.liquid'), /forloop\.first and section\.settings\.erste_kachel_vorrang/);
});

test('Zwei Wege: auf der Startseite nur der Service, mit PLZ-Pruefung, Knopf und Telefon', async () => {
  const settings = vorlage('index').sections.tp_zwei_wege_home.settings;
  const kontext = (s) => ({ section: { id: 'x', settings: s }, settings: { tp_versand_frei_ab: 100 } });
  const start = await rendere('sections/tp-zwei-wege.liquid', kontext(settings));
  assert.match(start, /tp-zw--nur-service/);
  assert.doesNotMatch(start, /tp-zw__box--online/);
  assert.match(start, /data-tp-verlegegebiet-form/);
  assert.match(start, /href="tel:033015733720"/);
  assert.ok(start.includes(settings.service_cta));
  const beide = await rendere('sections/tp-zwei-wege.liquid', kontext({ ...settings, online_zeigen: true }));
  assert.match(beide, /tp-zw__box--online/);
  assert.doesNotMatch(beide, /tp-zw--nur-service/);
  for (const html of [start, beide]) {
    assert.equal(html.match(/<div\b/g).length, html.match(/<\/div>/g).length, 'div nicht ausgeglichen');
  }
});

test('Vinylboden: Produktsprung als Knopf vor Unterkategorien und Verlegearten', async () => {
  const v = vorlage('collection.vinylboden');
  const kopf = v.sections.section;
  const sprung = kopf.block_order.indexOf('tp_kategorie_produktsprung');
  assert.ok(sprung >= 0 && sprung < kopf.block_order.indexOf('tp_unterkategorien'));
  assert.ok(v.order.indexOf('section') < v.order.indexOf('carousel_N8CAmj'));
  const html = await rendere('blocks/tp-kategorie-produktsprung.liquid', { block: { settings: kopf.blocks.tp_kategorie_produktsprung.settings } });
  assert.match(html, /tp-kategorie-produktsprung--knopf/);
  assert.match(html, /href="#ResultsList"/);
  assert.match(lies('snippets/product-grid.liquid'), /id="ResultsList"/);
});

test('Produktsprung ohne Einstellung bleibt in den anderen Kategorien ein Textlink am Handy', async () => {
  const html = await rendere('blocks/tp-kategorie-produktsprung.liquid', { block: { settings: {} } });
  assert.doesNotMatch(html, /--knopf|tp-s-btn/);
  for (const name of ['collection.teppichboden', 'collection.teppichboden-marke', 'collection.sonderposten']) {
    const bloecke = Object.values(vorlage(name).sections).flatMap((s) => Object.values(s.blocks || {}));
    const b = bloecke.find((x) => x.type === 'tp-kategorie-produktsprung');
    assert.ok(b, name);
    assert.ok(!b.settings.als_knopf, name);
  }
});

test('Boden-Finder: einzeilig nur auf Vinylboden, ohne Musterlink', () => {
  assert.equal(vorlage('collection.vinylboden').sections.tp_boden_finder.settings.einzeilig, true);
  for (const name of ['index', 'collection.teppichboden']) {
    assert.ok(!vorlage(name).sections.tp_boden_finder.settings.einzeilig, name);
  }
  const finder = lies('sections/tp-boden-finder.liquid');
  assert.match(finder, /if bf_schmal %} tp-bf--mobil-kompakt/);
  assert.match(finder, /if bf_mk contains 'ja' -%}\s*<a class="tp-bf__muster-link"/);
});
