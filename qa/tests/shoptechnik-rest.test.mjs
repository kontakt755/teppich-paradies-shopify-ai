import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Liquid } from 'liquidjs';
import { collectSmallTouchTargets, duplicateExecutableScripts } from '../seo-dom-evidence.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = file => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const cart = read('snippets/cart-products.liquid');
const from = cart.indexOf('<div class="cart-items__variants-wrapper">');
const to = cart.indexOf('{%- capture tp_cp_einheit -%}', from);
const source = cart.slice(from, to);
const liquid = new Liquid({ root: `${root}/snippets`, extname: '.liquid' });
liquid.registerTag('doc', { parse(token, tokens) { while (tokens.length && tokens.shift().name !== 'enddoc') {} }, render() { return ''; } });
liquid.registerTag('stylesheet', { parse(token, tokens) { while (tokens.length && tokens.shift().name !== 'endstylesheet') {} }, render() { return ''; } });
liquid.registerFilter('divided_by', (a, b) => Number.isInteger(a) && Number.isInteger(b) ? Math.floor(a / b) : a / b);

async function render(properties, extra = {}) {
  const item = {
    product: { has_only_default_variant: false, metafields: { custom: {} }, tags: [], variants: [] },
    properties, options_with_values: [{ name: 'Farbe', value: 'Sand (043)' }],
    item_components: [], quantity: 1, selling_plan_allocation: null, line_level_discount_allocations: [],
    ...extra,
  };
  return liquid.parseAndRender(source, { item });
}

for (const [kind, properties] of [
  ['Meterware', { Farbe: 'Sand (043)', Breite: '400 cm', Länge: '250 cm', Fläche: '10 m²' }],
  ['Raummaß', { Raummaß: '250 × 350 cm', Rollenbreite: '400 cm', Bestellfläche: '14 m²', Zuschnitt: '1 × (400 × 350 cm)' }],
  ['Teppich nach Maß', { Form: 'Rechteck', Breite: '80 cm', Länge: '150 cm', Kantenfarbe: 'Passend zum Teppich' }],
  ['Mindestpreis', { Form: 'Rechteck', Breite: '50 cm', Länge: '50 cm', 'Mindestberechnung': '1 m²', _Kalkulationswert: 'geheim' }],
  ['Mehrfachstücke', { 'Breite je Stück': '400 cm', 'Länge je Stück': '95 cm', Anzahl: '10 Stück', Zuschnitt: '10 × (400 × 95 cm)' }],
]) {
  test(`Warenkorb-Kompaktierung bewahrt alle Angaben: ${kind}`, async () => {
    const html = await render(properties);
    for (const [name, value] of Object.entries(properties)) {
      if (name.startsWith('_')) assert.ok(!html.includes(value));
      else if (name === 'Farbe') assert.equal(html.split(value).length - 1, 1, 'Farbe weiterhin nur in Variantenzeile');
      else { assert.ok(html.includes(`${name}:`), name); assert.ok(html.includes(value), value); }
    }
    assert.match(html, /cart-items__properties/);
  });
}

test('Zubehör behält Leistenanzahl und Länge aus aktuellen Positionsdaten', async () => {
  const html = await render({ 'Zu Teppichboden': 'Wohnteppich', _Gruppe: 'gruppe-1', Farbcode: '043' }, {
    quantity: 8,
    product: { has_only_default_variant: false, metafields: { custom: { stangenlaenge: { value: 2.5 } } }, tags: [], variants: [] },
  });
  assert.match(html, /8 Leisten = 20&nbsp;m/);
  assert.match(html, /Farbcode:/);
  assert.doesNotMatch(html, /Zu Teppichboden:|gruppe-1/);
});

test('Paketware bleibt exakt aus Menge und dreistelliger Paketfläche gerechnet', async () => {
  const html = await render({ Hinweis: 'Originalpakete' }, { quantity: 16,
    product: { has_only_default_variant: false, metafields: { custom: { qm_pro_paket: { value: 1.892 } } }, tags: [], variants: [] },
  });
  assert.match(html, /30,272/);
  assert.match(html, /16 Originalpakete/);
});

test('Nur Warenkorb-Eigenschaften werden flexibel umbrochen, ohne Werte auszublenden', () => {
  assert.match(cart, /\.cart-items__properties\s*\{[^}]*display: flex;[^}]*flex-wrap: wrap;/);
  assert.match(cart, /\.cart-items__property\s*\{[^}]*max-width: 100%;/);
  assert.doesNotMatch(cart.match(/\.cart-items__properties\s*\{[^}]*\}/)[0], /display: none|overflow: hidden|max-height|line-clamp/);
});

test('Mehrfach verwendete Komponenten nutzen einmal auszuführende Module', () => {
  for (const [file, asset] of [['snippets/tp-produktberatung.liquid', 'tp-produktberatung.js'], ['snippets/tp-lieferzeit.liquid', 'tp-lieferdatum.js']]) {
    const tag = read(file).match(new RegExp(`<script[^>]+${asset.replaceAll('.', '\\.')}[^>]*>`))?.[0];
    assert.ok(tag, file);
    assert.match(tag, /type="module"/);
  }
  assert.doesNotMatch(read('layout/theme.liquid'), /tp-carpet-navigation\.js/);
  assert.match(read('sections/header-group.json'), /header/);
});

test('Prüfer unterscheidet Modulwiederholung und echte Mehrfachausführung', () => {
  const src = 'https://shop.example/assets/test.js';
  assert.deepEqual(duplicateExecutableScripts([{ src, type: 'module' }, { src, type: 'module' }], 'https://shop.example'), []);
  for (const types of [['', ''], ['', 'module'], ['text/javascript', 'application/javascript']]) {
    assert.deepEqual(duplicateExecutableScripts(types.map(type => ({ src, type })), 'https://shop.example'), [src]);
  }
  assert.deepEqual(duplicateExecutableScripts([{ src, type: 'application/json' }, { src, type: 'application/json' }], 'https://shop.example'), []);
});

test('Prüfer zählt nur echte <script src>: Nachlader ohne src zählt nicht, nachgeladenes Duplikat schon', () => {
  // seo:check 2026-12-22: Preisklassen laedt tp-unterkategorien-leiste.js nur nach, wenn die Seite es nicht schon einbindet (PR 3379).
  const base = 'https://www.shop.example/collections/x';
  const src = 'https://www.shop.example/cdn/shop/t/1/assets/tp-unterkategorien-leiste.js?v=1';
  const nachlader = { src: '', type: '' };
  assert.deepEqual(duplicateExecutableScripts([{ src, type: '' }, nachlader], base), []);
  assert.deepEqual(duplicateExecutableScripts([{ src, type: '' }, nachlader, { src, type: '' }], base), [src]);
  const festesTag = /<script src="\{\{ 'tp-unterkategorien-leiste\.js'/;
  const nachladen = /if \(document\.querySelector\('script\[src\*="\/tp-unterkategorien-leiste\.js"\]'\)\) return;/;
  const loader = read('sections/tp-preisklassen.liquid');
  assert.doesNotMatch(loader, festesTag);
  assert.match(loader, nachladen);
  // Befund 21.12.: Das Skript-Tag stand auf vielen Kategorien zweimal im HTML. Nur der Kopf
  // bindet es fest ein, die uebrigen Stellen laden ueber snippets/tp-uk-skript nach.
  assert.match(read('snippets/tp-uk-skript.liquid'), nachladen);
  for (const datei of ['sections/tp-arbeiten-galerie.liquid', 'sections/tp-zubehoer-kacheln.liquid', 'snippets/tp-unterkategorien-leiste.liquid']) {
    const quelle = read(datei);
    assert.doesNotMatch(quelle, festesTag, datei);
    assert.match(quelle, /\{%- render 'tp-uk-skript' -%\}/, datei);
  }
  assert.match(read('sections/tp-header-suche.liquid'), festesTag);
});

test('Kategorietext: "Mehr"-Schalter hat am Handy mindestens 44 x 44 px Trefferfläche', () => {
  const css = read('blocks/tp-kategorie-text.liquid');
  const regel = css.match(/\.tp-kategorie-text-kompakt__mehr \{([^}]*)\}/g).find(r => r.includes('inline-flex'));
  assert.match(regel, /min-height: 44px;/);
  assert.match(regel, /min-width: 44px;/);
});

// Mock-DOM: Der Browser liefert die Trefferflaeche; das Skript rechnet nichts mehr aus CSS nach.
// `areas` = zusaetzliche Rechtecke, die der Browser dem Ziel zuordnet (z. B. eine ::after-Flaeche).
function element({ width = 16, height = 16, left = 100, top = 100, label, areas = [], clip, checkbox = false } = {}) {
  return {
    tagName: checkbox ? 'INPUT' : 'BUTTON', labels: label ? [label] : [], parentElement: clip,
    getBoundingClientRect: () => ({ width, height, left, top, right: left + width, bottom: top + height }), getAttribute: () => '', textContent: 'Testziel', contains: () => false,
    matches: () => checkbox, style: { opacity: '1', position: 'static' }, areas, querySelectorAll: () => [],
  };
}
const inRect = (rect, x, y) => x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
function smallTargets(elements, hitTest) {
  const all = elements.flatMap(target => [target, ...(target.labels || [])]);
  const defaultHit = (x, y) => all.find(target => [target.getBoundingClientRect(), ...target.areas.map(a => ({ ...a, right: a.left + a.width, bottom: a.top + a.height }))].some(rect => inRect(rect, x, y))) || null;
  return JSON.parse(JSON.stringify(vm.runInNewContext(`(${collectSmallTouchTargets.toString()})()`, {
    document: { querySelectorAll: () => elements, documentElement: { clientWidth: 390, clientHeight: 844 }, elementFromPoint: hitTest || defaultHit },
    getComputedStyle: target => ({ display: 'block', visibility: 'visible', opacity: '1', position: 'static', pointerEvents: 'auto', ...target.style }),
  })));
}

test('Kleine Checkbox mit großem zugeordnetem Label ist gut bedienbar', () => {
  assert.deepEqual(smallTargets([element({ checkbox: true, label: element({ width: 347, height: 77 }) })]), []);
  assert.equal(smallTargets([element({ checkbox: true })]).length, 1);
});

test('Labelnamen funktionieren mit einer iterierbaren DOM-NodeList ohne Array.map', () => {
  const label = element({ width: 20, height: 20 });
  label.textContent = 'Zugeordnetes Label';
  const target = element({ checkbox: true });
  target.labels = { length: 1, 0: label, *[Symbol.iterator]() { yield label; } };
  assert.equal(target.labels.map, undefined);
  const result = smallTargets([target], (x, y) => inRect(target.getBoundingClientRect(), x, y) ? target : null);
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'Zugeordnetes Label');
});

test('Vom Browser gelieferte 44x44-Trefferflaeche zaehlt, ohne sie bleibt 36x36 eine Meldung', () => {
  assert.deepEqual(smallTargets([element({ width: 36, height: 36, areas: [{ left: 96, top: 96, width: 44, height: 44 }] })]), []);
  const r = smallTargets([element({ width: 36, height: 36 })]);
  assert.deepEqual([r.length, r[0].width, r[0].height], [1, 36, 36]);
});

test('Kreuzflaeche und schmale Streifen ergeben keine 40x40-Flaeche', () => {
  const kreuz = element({ width: 100, height: 20, areas: [{ left: 145, top: 60, width: 10, height: 100 }] });
  const r = smallTargets([kreuz]);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [100, 20]);
});

test('Verdeckte Haelfte oder ein anderes Element im Weg zaehlt nicht; nicht treffbar wird als 0x0 gemeldet', () => {
  const target = element({ width: 44, height: 44 });
  const other = element({ width: 400, height: 400 });
  const r = smallTargets([target], (x, y) => inRect(target.getBoundingClientRect(), x, y) && y < 120 ? target : other);
  assert.deepEqual([r.length, r[0].height], [1, 20]);
  const draussen = smallTargets([element({ width: 16, height: 16, top: 900 })]);
  assert.deepEqual([draussen.length, draussen[0].width, draussen[0].height], [1, 0, 0], 'nicht treffbar: als 0x0 gemeldet, nie still uebersprungen');
});

test('Unsichtbare Ziele (Größe 0, display none, geschlossenes details) werden übersprungen', () => {
  assert.deepEqual(smallTargets([element({ width: 100, height: 0 })]), []);
  const weg = element({ width: 16, height: 16 }); weg.style.display = 'none';
  assert.deepEqual(smallTargets([weg]), []);
  const inhalt = element({ width: 100, height: 20 }); inhalt.parentElement = { tagName: 'DETAILS', open: false, parentElement: null };
  assert.deepEqual(smallTargets([inhalt]), []);
  const summary = element({ width: 100, height: 20 }); summary.tagName = 'SUMMARY'; summary.parentElement = { tagName: 'DETAILS', open: false, parentElement: null };
  assert.equal(smallTargets([summary]).length, 1, 'das eigene summary eines geschlossenen details bleibt bedienbar und wird gemessen');
});
