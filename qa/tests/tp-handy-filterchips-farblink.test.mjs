// Telefon: gesetzte Filter der Suche als Chips unter dem Filterknopf und der
// Link "Alle N Farben ansehen" beim Preis der Teppichboden-Produktseite.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

const lies = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const ohneBeiwerk = (s) => s
  .replace(/\{%-? doc -?%\}[\s\S]*?\{%-? enddoc -?%\}/g, '')
  .replace(/\{% stylesheet %\}[\s\S]*?\{% endstylesheet %\}/g, '')
  .replace(/\{% schema %\}[\s\S]*?\{% endschema %\}/g, '');

// --- Chips der Suche ---

const engine = new Liquid({ templates: { 'tp-filter-wertgruppen': '', swatch: '' } });
engine.registerFilter('t', (k) => k);
engine.registerFilter('money', (v) => String(v));
engine.registerFilter('inline_asset_content', () => '');
const CHIPS = ohneBeiwerk(lies('snippets/filter-remove-buttons.liquid'));
const wert = (label, url) => ({ label, value: label, url_to_remove: url });
const FILTER = [
  { type: 'list', label: 'Farbe', param_name: 'filter.farbe', values: [], active_values: [wert('Grau', '/search?q=x&a=1'), wert('Beige', '/search?q=x&a=2')] },
  { type: 'list', label: 'Zimmer', param_name: 'filter.zimmer', values: [], active_values: [] },
];

test('Jeder gesetzte Filter ist ein benannter Chip mit eigener Entfern-Adresse', async () => {
  const html = await engine.parseAndRender(CHIPS, { filters: FILTER, show_filter_label: true, form_id: 'Formular-1' });
  const chips = html.match(/<facet-remove-component[\s\S]*?<\/facet-remove-component>/g);
  assert.equal(chips.length, 2);
  assert.match(chips[0].replace(/\s+/g, ' '), /Farbe: Grau/);
  assert.match(chips[1].replace(/\s+/g, ' '), /Farbe: Beige/);
  assert.match(chips[0], /data-url="\/search\?q=x&a=1"/);
  for (const chip of chips) {
    assert.match(chip, /role="button"/);
    assert.match(chip, /tabindex="0"/);
    assert.match(chip, /on:click="\/removeFilter\?form=Formular-1"/);
    assert.match(chip, /on:keydown="\/removeFilter\?form=Formular-1"/);
  }
});

test('Ohne form_id bleiben die bisherigen Chips unveraendert', async () => {
  const html = await engine.parseAndRender(CHIPS, { filters: FILTER, show_filter_label: false });
  assert.match(html, /on:click="\/removeFilter\?form="/);
  assert.doesNotMatch(html, /Farbe:/);
});

test('Chips nur in der Suche mit gesetztem Filter, am Desktop ausgeblendet, 44 px hoch', () => {
  const f = lies('blocks/filters.liquid');
  assert.match(f, /if request\.page_type == 'search' and block_settings\.enable_filtering and tp_aktive_filter %\}/);
  assert.match(f, /\.tp-suche-chips \{[^}]*min-width: 750px\) \{\s*display: none;/);
  assert.match(f, /\.tp-suche-chips \.facets-remove__pill \{\s*min-height: 44px;/);
  // Das genannte Formular ist das des Filterfensters.
  const id = /'FacetFiltersFormComponent--' \| append: section\.id \| append: '-overflow'/g;
  assert.equal(f.match(id).length, 2);
});

// Laedt assets/facets.js ohne Importe und liefert die Klassen.
function facets(document) {
  class HTMLElement { constructor() { this.dataset = {}; } }
  class KeyboardEvent { constructor(key) { this.key = key; this.verhindert = false; } preventDefault() { this.verhindert = true; } }
  const klassen = {};
  const fenster = {
    location: { href: 'https://shop.test/search', origin: 'https://shop.test', pathname: '/search', search: '' },
    addEventListener() {}, matchMedia: () => ({ matches: false }),
  };
  const context = vm.createContext({
    window: fenster, document: { addEventListener() {}, ...document }, URL, URLSearchParams, HTMLElement, KeyboardEvent,
    Component: HTMLElement, ThemeEvents: {}, debounce: (f) => f,
    customElements: { get: (n) => klassen[n], define: (n, k) => { klassen[n] = k; } },
  });
  vm.runInContext(lies('assets/facets.js').replace(/^import .*$/gm, ''), context);
  return { klassen, KeyboardEvent };
}

async function entferne({ uebrig, index }) {
  const body = {};
  const fokus = [];
  const ziel = (name) => ({ focus: () => fokus.push(name) });
  const formular = {};
  const { klassen, KeyboardEvent } = facets({
    body, activeElement: body,
    getElementById: (id) => (id === 'Formular-1' ? formular.element : null),
    querySelectorAll: () => uebrig.map(ziel),
    querySelector: (s) => (s === '.facets-toggle__button' ? ziel('Filterknopf') : null),
  });
  const urls = [];
  formular.element = Object.create(klassen['facets-form-component'].prototype);
  Object.defineProperty(formular.element, 'refs', { value: { facetsForm: { id: 'f' } } });
  Object.defineProperty(formular.element, 'updateFiltersByURL', { value: async (url) => { urls.push(url); } });

  const chip = Object.create(klassen['facet-remove-component'].prototype);
  const reihe = [{}, {}, {}];
  reihe[index] = chip;
  Object.assign(chip, {
    dataset: { url: '/search?q=x' },
    closest: (s) => (s === '[data-tp-suche-chips]' ? { querySelectorAll: () => reihe } : null),
    querySelector: () => null,
  });
  const taste = new KeyboardEvent('Enter');
  chip.removeFilter({ form: 'Formular-1' }, taste);
  await new Promise((r) => setImmediate(r));
  return { urls, fokus, verhindert: taste.verhindert };
}

test('Chip per Tastatur entfernen: Filter-Adresse laden, Fokus auf den naechsten Chip', async () => {
  const r = await entferne({ uebrig: ['a', 'b'], index: 1 });
  assert.deepEqual(r, { urls: ['/search?q=x'], fokus: ['b'], verhindert: true });
});

test('Nach dem letzten Chip steht der Fokus auf dem Filterknopf', async () => {
  const r = await entferne({ uebrig: [], index: 0 });
  assert.deepEqual(r.fokus, ['Filterknopf']);
});

// --- Farben-Link der Produktseite ---

const LINK = ohneBeiwerk(lies('blocks/tp-farben-link.liquid'));
const produkt = (type, farben, name = 'Farbe') => ({
  closest: { product: { type, options_with_values: [{ name, values: farben }] } }, block: {},
});

test('Link nennt die Farbanzahl, nur bei Teppichboden mit mehreren Farben', async () => {
  const html = await engine.parseAndRender(LINK, produkt('Teppichboden', ['Grau', 'Beige', 'Blau']));
  assert.match(html, /Alle 3 Farben ansehen/);
  assert.match(html, /href="#tp-farbwahl"/);
  assert.match(html, /aria-haspopup="dialog"/);
  for (const p of [produkt('Teppichboden', ['Grau']), produkt('Vinyl von der Rolle', ['Grau', 'Beige']), produkt('Teppichboden', ['400', '500'], 'Breite')]) {
    assert.equal((await engine.parseAndRender(LINK, p)).trim(), '');
  }
});

test('Link steht direkt nach dem Preis in der Kopfgruppe, sein Sprungziel gibt es', () => {
  const vorlage = JSON.parse(lies('templates/product.rolle.json').replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ''));
  const kopf = vorlage.sections.main.blocks['product-details'].blocks.group_icgrde;
  const typen = kopf.block_order.map((id) => kopf.blocks[id].type);
  assert.equal(typen[typen.indexOf('price_custom') + 1], 'tp-farben-link');
  assert.match(lies('blocks/color-swatch-picker.liquid'), /id="tp-farbwahl"/);
});

test('Link ist am Desktop aus und am Telefon mindestens 44 px hoch', () => {
  const css = lies('blocks/tp-farben-link.liquid');
  assert.match(css, /\{% stylesheet %\}\s*\.tp-farben-link \{\s*display: none;/);
  assert.match(css, /max-width: 749px\) \{\s*\.tp-farben-link \{[^}]*min-height: 44px;/);
});

function farbauswahl({ dialogBereit = true } = {}) {
  const hoerer = {};
  const fokus = [];
  let Klasse;
  const radio = { value: 'Grau', checked: true };
  const host = { querySelectorAll: () => [radio], setAttribute() {} };
  class HTMLElement {}
  const context = vm.createContext({
    HTMLElement, setTimeout,
    customElements: { get: () => undefined, define: (_, k) => { Klasse = k; } },
    document: {
      querySelector: () => host,
      addEventListener: (typ, f) => { hoerer[typ] = f; },
      removeEventListener: (typ, f) => { if (hoerer[typ] === f) delete hoerer[typ]; },
    },
  });
  vm.runInContext(lies('assets/tp-farbauswahl.js'), context);

  const ereignisse = {};
  let geoeffnet = 0;
  const dialog = { addEventListener: (typ, f) => { ereignisse[typ] = f; } };
  if (dialogBereit) dialog.showDialog = () => { geoeffnet += 1; };
  const ausloeser = { addEventListener() {}, setAttribute() {}, focus: () => fokus.push('Zeile') };
  const link = { isConnected: true, focus: () => fokus.push('Link') };
  const bild = { loading: 'lazy' };
  const option = { dataset: { wert: 'Grau' }, setAttribute() {}, querySelector: () => null };
  const el = new Klasse();
  Object.assign(el, {
    dataset: { host: 'wirt' }, hidden: true,
    classList: { contains: () => false },
    addEventListener() {},
    closest: () => ({ contains: (x) => x === link }),
    querySelector: (s) => ({ 'dialog-component': dialog, '[data-tp-fa-ausloeser]': ausloeser })[s] ?? null,
    querySelectorAll: (s) => (s.includes('img') ? [bild] : [option]),
  });
  el.connectedCallback();
  const klick = (ziel) => {
    const e = { verhindert: false, target: { closest: () => ziel }, preventDefault() { this.verhindert = true; } };
    hoerer.click(e);
    return e.verhindert;
  };
  return { el, hoerer, ereignisse, fokus, link, bild, klick, anzahl: () => geoeffnet };
}

test('Klick auf den Link oeffnet das vorhandene Fenster, der Fokus kehrt zum Link zurueck', () => {
  const f = farbauswahl();
  assert.equal(f.klick(f.link), true);
  assert.equal(f.anzahl(), 1);
  assert.equal(f.bild.loading, 'eager');
  f.ereignisse['dialog:close']();
  assert.deepEqual(f.fokus, ['Link']);
  // Danach ueber die Farbzeile geoeffnet: Fokus wieder dort.
  f.ereignisse['dialog:close']();
  assert.deepEqual(f.fokus, ['Link', 'Zeile']);
});

test('Fremde Klicks bleiben unberuehrt, ohne bereites Fenster springt der Link zur Farbwahl', () => {
  const f = farbauswahl();
  assert.equal(f.klick(null), false);
  assert.equal(f.klick({ fremd: true }), false);
  assert.equal(f.anzahl(), 0);
  const ohne = farbauswahl({ dialogBereit: false });
  assert.equal(ohne.klick(ohne.link), false);
});

test('Beim Entfernen des Elements verschwindet der Klick-Hoerer', () => {
  const f = farbauswahl();
  f.el.disconnectedCallback();
  assert.equal(f.hoerer.click, undefined);
});
