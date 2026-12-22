import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

const source = readFileSync('snippets/sorting.liquid', 'utf8')
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '')
  .replace(/{% stylesheet %}[\s\S]*?{% endstylesheet %}/g, '');
// Das echte Aktionssnippet mitrendern: Datumsregel und Zuordnung gehoeren zur Pruefung.
const aktionSnippet = readFileSync('snippets/tp-aktion-laufend.liquid', 'utf8')
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const engine = new Liquid({ templates: { icon: '', 'accordion-custom-component': '{{ children }}', 'tp-aktion-laufend': aktionSnippet } });
engine.registerFilter('t', () => 'Sortieren');
engine.registerFilter('inline_asset_content', () => '');
const sort_options = ['manual', 'best-selling', 'title-ascending', 'price-ascending', 'price-descending', 'created-descending']
  .map((value) => ({ value, name: value }));
const render = (types, sort_by = 'best-selling', page_type = 'collection', default_sort_by = 'best-selling') =>
  engine.parseAndRender(source, {
    request: { page_type }, collection: { all_types: types },
    results: { sort_options, default_sort_by }, sort_by,
    section_id: 'collection', suffix: 'overflow', should_use_select_on_mobile: true,
  });

test('Pakettypen und gemischtes Vinyl entfernen nur beide Preisoptionen aus Select und Radio', async () => {
  for (const types of [['Laminat'], ['Parkett'], ['Kork'], ['Klickvinyl'], ['Klebevinyl'], ['Vinylboden', 'Klickvinyl']]) {
    const html = await render(types);
    assert.match(html, /data-tp-price-sort-blocked="true"/);
    assert.doesNotMatch(html, /value="price-(ascending|descending)"/);
    for (const value of ['manual', 'best-selling', 'title-ascending', 'created-descending']) {
      assert.match(html, new RegExp(`<option\\s+value="${value}"`));
      assert.match(html, new RegExp(`type="radio"[\\s\\S]*?value="${value}"`));
    }
    assert.match(html, /value="best-selling"\s+selected/);
    assert.match(html, /name="sort_by"[\s\S]*?form="FacetFiltersForm--collection-overflow"/);
  }
});

test('Rollenware und Teppicharten behalten beide nativen Preisoptionen', async () => {
  for (const [types, page] of [[['Vinylboden'], 'collection'], [['Teppichboden'], 'collection'], [['Wohnteppich', 'Dekofell'], 'collection']]) {
    const html = await render(types, 'price-ascending', page);
    assert.doesNotMatch(html, /data-tp-price-sort-blocked/);
    assert.match(html, /value="price-ascending"\s+selected/);
    assert.match(html, /value="price-descending"/);
  }
});

test('Suche bietet keine Preissortierung an: Masteppiche kosten je 0,01 m2 (w-501)', async () => {
  const html = await render([], 'relevance', 'search', 'relevance');
  assert.match(html, /data-tp-price-sort-blocked="true"/);
  assert.doesNotMatch(html, /value="price-(ascending|descending)"/);
  assert.match(html, /data-tp-default-sort-by="relevance"/);
  // Mit Relevanz als einziger Option bleibt keine Wahl: Menue ausgeblendet.
  const nur = engine.parseAndRender(source, {
    request: { page_type: 'search' }, collection: {},
    results: { sort_options: ['relevance', 'price-ascending', 'price-descending'].map((value) => ({ value, name: value })), default_sort_by: 'relevance' },
    sort_by: 'relevance', section_id: 'search', suffix: 'overflow', should_use_select_on_mobile: true,
  });
  assert.match(await nur, /<sorting-filter-component[^>]*\bhidden\b/);
  const alt = await render([], 'price-ascending', 'search', 'relevance');
  assert.match(alt, /<sorting-filter-component[^>]*\bhidden\b/);
});

test('Alte Preislinks zeigen bis zur echten Standardsortierung keine falsche Auswahl', async () => {
  for (const sort of ['price-ascending', 'price-descending']) {
    const html = await render(['Laminat'], sort);
    assert.match(html, /<sorting-filter-component[^>]*\bhidden\b/);
    assert.doesNotMatch(html, /\sselected\s|\schecked\s/);
    assert.match(html, /data-tp-default-sort-by="best-selling"/);
  }
  const fallback = await render(['Kork'], 'price-ascending', 'collection', 'price-ascending');
  assert.match(fallback, /data-tp-sort-fallback="manual"/);
});

const aktion = (types, rest = {}) => ({
  aktiv: { value: true }, prozent: { value: 15 }, start: { value: '2000-01-01' }, ende: { value: '2999-12-31' },
  kollektion: { value: { id: 1, all_types: types } }, ...rest,
});
const renderKategorie = (handle, aktionen = []) =>
  engine.parseAndRender(source, {
    request: { page_type: 'collection' },
    // Bewusst ohne Produkte: die Sperre darf nicht von der geladenen Seite abhaengen.
    collection: { handle, all_types: [], products: [] },
    results: { sort_options, default_sort_by: 'best-selling' }, sort_by: 'best-selling',
    section_id: 'collection', suffix: 'overflow', should_use_select_on_mobile: true,
  }, { globals: { shop: { metaobjects: { tp_aktion: { values: aktionen } } } } });
const gesperrt = (html) => /data-tp-price-sort-blocked="true"/.test(html) && !/value="price-(ascending|descending)"/.test(html);

test('Alle Zubehoer-Kategorien bieten keine Preissortierung an', async () => {
  for (const handle of ['zubehoer', 'zubehoer-bauchemie', 'zubehoer-werkzeug']) {
    assert.ok(gesperrt(await renderKategorie(handle)), handle);
  }
  for (const handle of ['teppiche-standardgroessen', 'runde-teppiche', 'teppichboden', 'angebote-leisten-zubehoer']) {
    assert.ok(!gesperrt(await renderKategorie(handle)), handle);
  }
});

test('Bodenleisten bieten keine Preissortierung an: Stangenpreis und EUR/m passen nicht zur Shopify-Reihenfolge', async () => {
  assert.ok(gesperrt(await renderKategorie('bodenleisten')));
  for (const handle of ['angebote-leisten-zubehoer', 'teppichboden']) {
    assert.ok(!gesperrt(await renderKategorie(handle)), handle);
  }
});

test('Teppich nach Mass: gesperrt, solange eine laufende Aktion Teppich nach Mass enthaelt', async () => {
  const laeuft = aktion(['Teppich nach Maß']);
  for (const handle of ['wollteppich-nach-mass', 'sisal-kokos-teppiche-nach-mass', 'vorwerk-teppiche-nach-mass', 'auslauf-teppich-nach-mass']) {
    assert.ok(gesperrt(await renderKategorie(handle, [laeuft])), handle);
  }
  assert.ok(!gesperrt(await renderKategorie('teppichboden', [laeuft])));
  assert.ok(!gesperrt(await renderKategorie('runde-teppiche', [laeuft])));
});

test('Teppich nach Mass bleibt sortierbar ohne passende laufende Aktion', async () => {
  const faelle = {
    'keine Aktion': [],
    'andere Produktart': [aktion(['Teppichboden'])],
    'noch nicht gestartet': [aktion(['Teppich nach Maß'], { start: { value: '2999-01-01' } })],
    abgelaufen: [aktion(['Teppich nach Maß'], { ende: { value: '2000-01-02' } })],
    ausgeschaltet: [aktion(['Teppich nach Maß'], { aktiv: { value: false } })],
  };
  for (const [fall, aktionen] of Object.entries(faelle)) {
    assert.ok(!gesperrt(await renderKategorie('wollteppich-nach-mass', aktionen)), fall);
  }
});

const facets = readFileSync('assets/facets.js', 'utf8');
const sortingClass = facets.slice(facets.indexOf('class SortingFilterComponent'), facets.indexOf("if (!customElements.get('sorting-filter-component'))"));
function connect(href, dataset, lifecycle = 'connectedCallback') {
  const replacements = [];
  const context = vm.createContext({
    URL, Component: class { connectedCallback() {} updatedCallback() {} },
    window: { location: { href, replace: (url) => replacements.push(new URL(url)) } },
  });
  vm.runInContext(`${sortingClass}\nglobalThis.Sorting = SortingFilterComponent;`, context);
  const component = new context.Sorting();
  component.dataset = dataset;
  component[lifecycle]();
  return replacements;
}
const blocked = { tpPriceSortBlocked: 'true', tpDefaultSortBy: 'best-selling', tpSortFallback: 'best-selling' };

test('Preisquery wird bei Aufruf und History-Section-Morph allein entfernt; Filter, Seite und Hash bleiben', () => {
  for (const sort of ['price-ascending', 'price-descending']) {
    for (const lifecycle of ['connectedCallback', 'updatedCallback']) {
      const [url] = connect(`https://shop.test/collections/laminat?filter.p.m.custom.optik=stein&filter.color=grau&filter.color=beige&page=2&utm_source=mail&sort_by=${sort}#raster`, blocked, lifecycle);
      assert.equal(url.searchParams.has('sort_by'), false);
      assert.deepEqual(url.searchParams.getAll('filter.color'), ['grau', 'beige']);
      assert.equal(url.searchParams.get('filter.p.m.custom.optik'), 'stein');
      assert.equal(url.searchParams.get('page'), '2');
      assert.equal(url.searchParams.get('utm_source'), 'mail');
      assert.equal(url.hash, '#raster');
      assert.equal(url.pathname, '/collections/laminat');
    }
  }
});

test('Zulaessige Sortierung und andere Kategorien normalisieren nichts, Preisstandard hat erlaubten Fallback', () => {
  for (const query of ['', '?sort_by=title-ascending', '?sort_by=created-descending']) {
    assert.equal(connect(`https://shop.test/collections/laminat${query}`, blocked).length, 0);
  }
  assert.equal(connect('https://shop.test/collections/teppichboden?sort_by=price-ascending', {}).length, 0);
  const priceDefault = { ...blocked, tpDefaultSortBy: 'price-ascending', tpSortFallback: 'manual' };
  for (const query of ['', '?sort_by=price-descending']) {
    const [url] = connect(`https://shop.test/collections/kork${query}`, priceDefault);
    assert.equal(url.searchParams.get('sort_by'), 'manual');
    assert.equal(connect(url.href, priceDefault).length, 0, 'keine Weiterleitungsschleife');
  }
});
