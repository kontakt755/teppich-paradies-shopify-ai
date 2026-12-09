// Wunschmass vom Hersteller (service.einfassung = Fertig): Pauschale je Teppich als
// zweite Warenkorbzeile, fail closed bei nicht kaufbarer Pauschale, Gewichts- und
// Seitengrenze fuer den Paketversand. Rendert den echten Liquid-Datenvertrag
// aus blocks/tp-einfass-konfigurator.liquid mit LiquidJS und führt die echten
// Funktionen aus assets/tp-einfass-konfigurator.js in einem Node-VM-DOM-Adapter
// aus (gleicher Ansatz wie audit/scripts/reproduce-einfass-pricing.mjs).
// Kein Netzwerk, kein Shopify-Zugriff, keine Produktdatenänderung.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const jsFile = 'assets/tp-einfass-konfigurator.js';
const blockFile = 'blocks/tp-einfass-konfigurator.liquid';
const mathFile = 'assets/tp-masstepich-rechnung.js';
const js = read(jsFile);
const block = read(blockFile);

function slice(source, start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `Fehlende Quelltext-Anker: ${start} / ${end}`);
  return source.slice(a, b);
}
const stripDocs = (s) => s.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const engine = new Liquid({
  relativeReference: false,
  fs: {
    resolve: (_dir, file) => path.join(root, 'snippets', file + '.liquid'),
    exists: async (file) => existsSync(file), existsSync,
    readFile: async (file) => stripDocs(readFileSync(file, 'utf8')),
    readFileSync: (file) => stripDocs(readFileSync(file, 'utf8')),
    contains: () => true,
  },
});
engine.registerFilter('json', (value) => JSON.stringify(value ?? null));

const liquidContract = slice(block, '{%- liquid', '\n  <div class="tp-ek') +
  slice(block, '    <script type="application/json" data-tp-ek-daten>', '\n    <script src=') +
  '\n{%- endif -%}';

const val = (value) => ({ value });
function fixture(o = {}) {
  const variant = {
    id: 'fertig-material', price: o.price ?? 99, available: true,
    options: ['Grau'], featured_image: null,
    metafields: { service: { einfassen: val('Verfügbar') }, custom: { farbcode: val('005') } },
  };
  const product = {
    id: 7001, title: 'Synthetic Wunschmass fixture', template_suffix: o.vorlage,
    variants: [variant, ...(o.weitereVarianten || []).map(v => ({ ...variant, ...v }))],
    selected_or_first_available_variant: variant,
    options_with_values: [{ name: 'Farbe', position: 1 }],
    metafields: {
      custom: { preis_pro_001_qm: val(true) },
      service: {
        einfassung: val('Fertig'), max_breite_cm: val(200), max_laenge_cm: val(600),
        formen: val(['Rechteck']), kg_pro_qm: val(o.kg ?? 4.4), max_gewicht_kg: val(30),
        ...(o.kanteInklusive === undefined ? {} : { kante_inklusive: val(o.kanteInklusive) }),
        ...(o.produktwort === undefined ? {} : { produktwort: val(o.produktwort) }),
        ...(o.minSeite === undefined ? {} : { min_seite_cm: val(o.minSeite) }),
        ...(o.lieferzeit === undefined ? {} : { lieferzeit: val(o.lieferzeit) }),
      },
    },
  };
  const pauschale = o.pauschale === 'missing' ? null : {
    selected_or_first_available_variant: {
      id: 'fertig-pauschale', price: o.pauschalePreis ?? 1499, available: o.pauschale !== 'unavailable',
    },
  };
  return { product, block: { id: 'fertig_block', settings: { pauschale_produkt: pauschale } } };
}
async function dataFor(o) {
  const text = await engine.parseAndRender(liquidContract, fixture(o));
  const match = text.match(/<script[^>]+>([\s\S]*?)<\/script>/);
  return match ? JSON.parse(match[1]) : null;
}

class Element {
  constructor(value = '') {
    this.value = value; this.textContent = ''; this.hidden = false; this.disabled = false;
    this.validity = { badInput: false }; this.attributes = new Map(); this.style = {};
    this.classList = { add() {}, remove() {} };
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  querySelectorAll() { return []; }
}

const runnerSource = slice(js, '(function () {', '  function svgEl(') +
  slice(js, '  function init(root) {', '    function form() {') +
  slice(js, '    function form() {', '    function nummerieren() {') +
  slice(js, '    function lesen(input) {', '\n    /*\n      Eine Kachel') +
  slice(js, '    function anfrageZeigen(f) {', '\n    raeumeAufbauen();') + `
    function zeichnen() {}
    function groessenAufbauen() {}
    function nummerieren() {}
    rechnen();
    ` + slice(js, "    document.addEventListener('variant:update'", "    window.addEventListener('popstate'") + `
    return {
      calculate: rechnen, add: hinzufuegen,
      state: function () { return stand && JSON.parse(JSON.stringify(stand)); }
    };
  }
  globalThis.auditInit = init;
})();`;

async function runCase(o = {}) {
  const data = await dataFor(o);
  const nodes = new Map();
  const q = (s) => {
    if (!nodes.has(s)) nodes.set(s, new Element());
    return nodes.get(s);
  };
  q('[data-tp-ek-daten]').textContent = JSON.stringify(data);
  q('input[name^="tp-ek-form-"]:checked').value = data.formen[0];
  q('[data-breite]').value = String(o.width ?? 200);
  q('[data-laenge]').value = String(o.length ?? 300);
  const el = new Element(); el.id = 'audit-root'; el.querySelector = q; el.querySelectorAll = () => [];
  const requests = [], events = [], listeners = new Map();
  const context = vm.createContext({
    URLSearchParams, auditBandSelected: false,
    window: { location: { search: '' }, TPZuschnitt: { abgleichen: async () => {} } },
    document: { querySelectorAll: () => [], querySelector: () => null,
      dispatchEvent: (e) => events.push(e.type), addEventListener: (name, fn) => listeners.set(name, fn) },
    CustomEvent: class { constructor(type) { this.type = type; } },
    setTimeout(fn) { if (o.variantChange) fn(); }, clearTimeout() {},
    fetch: async (url, options) => {
      requests.push({ url, method: options.method, body: JSON.parse(options.body) });
      return { ok: true, json: async () => ({ auditIntercepted: true }) };
    },
  });
  vm.runInContext(read(mathFile), context, { filename: mathFile, timeout: 1000 });
  vm.runInContext(runnerSource, context, { filename: jsFile, timeout: 1000 });
  const controller = context.auditInit(el);
  if (o.variantChange) listeners.get('variant:update')({ detail: { resource: { id: o.variantChange }, data: { productId: 7001 } } });
  controller?.add();
  await new Promise((resolve) => setImmediate(resolve));
  return {
    data,
    requests,
    ctaHidden: q('[data-cta]').hidden,
    ctaDisabled: q('[data-cta]').disabled,
    error: q('[data-fehler]').hidden ? null : q('[data-fehler]').textContent,
    // Liefer- und Servicemeldungen stehen getrennt vom Massfehler beim Kaufknopf.
    service: q('[data-service-hinweis]').hidden ? null : q('[data-service-hinweis]').textContent,
    breite: q('[data-breite]').value, laenge: q('[data-laenge]').value,
  };
}


test('Fertig: Teppich und Pauschale als zwei Zeilen mit derselben Gruppe', async () => {
  const r = await runCase({ width: 150, length: 200 });
  assert.equal(r.error, null);
  assert.equal(r.data.art, 'fertig');
  assert.equal(r.data.max_breite_cm, 200, 'ohne einfass_basis gilt service.max_breite_cm');
  assert.equal(r.requests.length, 1);
  const [pauschale, teppich] = r.requests[0].body.items; // Teppich zuletzt: Shopify zeigt ihn dann oben
  assert.equal(teppich.id, 'fertig-material');
  assert.equal(teppich.quantity, 300, '1,5 x 2 m = 300 Einheiten a 0,01 m2');
  assert.equal(teppich.properties['Einfassung'], 'Fertig eingefasst');
  assert.equal(teppich.properties['Garn'], undefined);
  assert.equal(pauschale.id, 'fertig-pauschale');
  assert.equal(pauschale.quantity, 1);
  assert.equal(pauschale.properties._Gruppe, teppich.properties._Gruppe);
});

test('Fertig: Preishinweis nennt nur die belegte Produktlieferzeit', async () => {
  const hinweis = slice(block, '<p class="tp-ek__inklusive">{% if', '\n        {%- comment -%}');
  const source = slice(block, '{%- liquid', '\n  <div class="tp-ek') + hinweis + '\n{%- endif -%}';
  const mit = await engine.parseAndRender(source, fixture({ lieferzeit: 'ca. 3 Wochen' }));
  assert.match(mit, /Lieferzeit: ca\. 3 Wochen\./);
  assert.equal((mit.match(/Lieferzeit/g) || []).length, 1);
  assert.doesNotMatch(mit, /14 Tage/);
  const ohne = await engine.parseAndRender(source, fixture());
  assert.doesNotMatch(ohne, /Lieferzeit|14 Tage/, 'ohne Produktquelle keine Zusage');
  // Rundgang 06.11. (NM-03): Vorlage wunschmass-fertig ohne Metafeld - derselbe Wert wie
  // unter dem Warenkorb-Knopf und im JSON-LD, genau einmal; das Metafeld geht vor.
  const vorlage = await engine.parseAndRender(source, fixture({ vorlage: 'wunschmass-fertig' }));
  assert.match(vorlage, /Lieferzeit: 10–14 Werktage\./);
  assert.equal((vorlage.match(/Lieferzeit/g) || []).length, 1);
  const vorrang = await engine.parseAndRender(source, fixture({ vorlage: 'wunschmass-fertig', lieferzeit: 'ca. 3 Wochen' }));
  assert.match(vorrang, /Lieferzeit: ca\. 3 Wochen\./);
  assert.doesNotMatch(vorrang, /14 Werktage/);
  const escaped = await engine.parseAndRender(source, fixture({ lieferzeit: '3 Wochen < 4 Wochen' }));
  assert.match(escaped, /3 Wochen &lt; 4 Wochen/);
});

test('Fertig: Horizon-Wechsel uebernimmt Variante und behaelt die eingegebenen Masse', async () => {
  const weitereVarianten = [
    { id: 'qualitaet-anders', options: ['Qualität 2', 'Rücken 1', 'Band 1'], price: 109 },
    { id: 'ruecken-anders', options: ['Qualität 2', 'Rücken 2', 'Band 1'], price: 119 },
    { id: 'band-anders', options: ['Qualität 2', 'Rücken 2', 'Band 2'], price: 129 },
  ];
  for (const variant of weitereVarianten) {
    const r = await runCase({ width: 80, length: 150, weitereVarianten, variantChange: variant.id });
    assert.equal(r.error, null);
    assert.equal(r.breite, '80'); assert.equal(r.laenge, '150');
    assert.equal(r.requests.length, 1);
    const [pauschale, teppich] = r.requests[0].body.items;
    assert.equal(teppich.id, variant.id);
    assert.equal(teppich.quantity, 120);
    assert.equal(pauschale.quantity, 1);
    assert.equal(r.data.varianten.find(v => v.id === variant.id).price, variant.price);
  }
});

test('Fertig: nicht kaufbare Pauschale sperrt den Kauf', async () => {
  const r = await runCase({ pauschale: 'unavailable', width: 150, length: 200 });
  assert.equal(r.data.pauschale, null);
  assert.equal(r.data.pauschale_failed, true);
  assert.equal(r.requests.length, 0);
  assert.equal(r.ctaHidden, true);
  assert.match(r.service, /nicht bestellbar/);
});

test('Fertig: ohne konfigurierte Pauschale nur die Teppichzeile', async () => {
  const r = await runCase({ pauschale: 'missing', width: 150, length: 200 });
  assert.equal(r.data.pauschale_failed, false);
  assert.equal(r.requests.length, 1);
  assert.equal(r.requests[0].body.items, undefined);
});

test('Fertig: mehr als 30 kg wird abgelehnt (4,4 kg/m2, 200 x 400 cm = 35,2 kg)', async () => {
  const r = await runCase({ width: 200, length: 400 });
  assert.equal(r.requests.length, 0);
  assert.equal(r.ctaHidden, true);
  assert.match(r.error, /30 kg/);
});

test('Fertig: 200 x 340 cm bei 4,4 kg/m2 (29,92 kg) ist erlaubt', async () => {
  const r = await runCase({ width: 200, length: 340 });
  assert.equal(r.error, null);
  assert.equal(r.requests.length, 1);
});

test('Fertig: kuerzere Seite ueber 200 cm wird abgelehnt', async () => {
  const r = await runCase({ width: 210, length: 220, kg: 1 });
  assert.equal(r.requests.length, 0);
  assert.match(r.error, /höchstens 200 cm/);
});

test('Fertig: service.kante_inklusive hat keine Wirkung (nur fuer Ketteln)', async () => {
  const r = await runCase({ width: 150, length: 200, kanteInklusive: true });
  assert.equal(r.data.kante_inklusive, false);
  assert.equal(r.data.kettel, null);
  const [pauschale, teppich] = r.requests[0].body.items; // Teppich zuletzt: Shopify zeigt ihn dann oben
  assert.equal(teppich.properties['Kettelung'], undefined);
  assert.equal(pauschale.id, 'fertig-pauschale');
});

test('Matte nach Mass: zugeschnitten, ohne Kante, Mindestseite aus service.min_seite_cm', async () => {
  const r = await runCase({ width: 40, length: 60, produktwort: 'Matte', minSeite: 30 });
  assert.equal(r.error, null);
  assert.equal(r.data.wort, 'matte');
  assert.equal(r.data.min_seite_cm, 30);
  const [pauschale, matte] = r.requests[0].body.items;
  assert.equal(matte.quantity, 24, '0,4 x 0,6 m = 24 Einheiten a 0,01 m2');
  assert.equal(matte.properties['Einfassung'], 'Zugeschnitten', 'Matten werden nicht eingefasst');
  assert.equal(matte.properties['Kante umlaufend'], undefined, 'keine Kante in Bestellung und Lieferantenuebersicht');
  assert.match(matte.properties._Zuschnitt, /Zugeschnitten/);
  assert.equal(pauschale.id, 'fertig-pauschale');
  assert.equal(pauschale.properties._Gruppe, matte.properties._Gruppe);
});

test('Matte nach Mass: unter der Mindestseite wird abgelehnt', async () => {
  const r = await runCase({ width: 25, length: 60, produktwort: 'Matte', minSeite: 30 });
  assert.equal(r.requests.length, 0);
  assert.match(r.error, /mindestens 30 cm/);
});

test('Teppich ohne Matten-Felder: weiter 50 cm Mindestseite und Kante in der Bestellung', async () => {
  const klein = await runCase({ width: 40, length: 60 });
  assert.equal(klein.data.wort, 'teppich');
  assert.equal(klein.data.min_seite_cm, 50);
  assert.equal(klein.requests.length, 0);
  assert.match(klein.error, /mindestens 50 cm/);
  const r = await runCase({ width: 150, length: 200 });
  const teppich = r.requests[0].body.items[1];
  assert.equal(teppich.properties['Kante umlaufend'], '7,00 m');
});
