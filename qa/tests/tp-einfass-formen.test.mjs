// Weitere Formen im Konfigurator "Teppich nach Mass": Auswahl aus
// service.formen (auch mit ":Anfrage"), Warenkorbzeilen, Anfrageweg, Links.
// Rendert echtes Liquid mit LiquidJS und fuehrt die echten Funktionen aus
// assets/tp-einfass-konfigurator.js in einem Node-VM-DOM-Adapter aus.
// Kein Netzwerk, kein Shopify-Zugriff, keine Produktdatenaenderung.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';
import { FORMEN, STANDARD_FORMEN } from '../../scripts/masstepich/lib.mjs';
import { konfiguratorPreis } from '../../scripts/teppich-nach-mass-feed.mjs';

createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');
createRequire(import.meta.url)('../../assets/tp-unterlage-vorschlag.js');

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const js = read('assets/tp-einfass-konfigurator.js');
const block = read('blocks/tp-einfass-konfigurator.liquid');
const mathSource = read('assets/tp-masstepich-rechnung.js');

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
engine.registerFilter('image_url', () => '');
engine.registerFilter('image_tag', () => '');
engine.registerFilter('money_without_currency', (v) => String(v));

const val = (value) => ({ value });
const ALT = ['Rechteck', 'Rund', 'Oval', 'Schablone', 'Skizze'];
const ALLE = ['Rechteck', 'Rund', 'Oval', 'Oval gerade', 'Halbrund', 'Viertelkreis', 'Abgerundete Ecken', 'Dreieck', 'Sechseck', 'Achteck', 'Organisch', 'Schablone', 'Skizze'];

// --- Metafeld lesen ----------------------------------------------------------

const formenText = async (formen) => (await engine.parseAndRender(stripDocs(read('snippets/tp-mass-formen.liquid')),
  { product: { metafields: { service: formen ? { formen: val(formen) } : {} } } })).trim();

test('tp-mass-formen: Schluessel je Form, Anfrage markiert, Unbekanntes faellt weg', async () => {
  assert.equal(await formenText(), '');
  assert.equal(await formenText(ALT), 'rechteck,rund,oval,schablone:anfrage,skizze:anfrage');
  assert.equal(await formenText(ALLE), 'rechteck,rund,oval,oval-gerade,halbrund,viertelkreis,abgerundete-ecken,dreieck,sechseck,achteck,organisch:anfrage,schablone:anfrage,skizze:anfrage');
  assert.equal(await formenText(['Rechteck', 'Oval gerade', 'Oval', 'Halbrund: Anfrage', 'Halbrund', 'Stern', 'Rund:Sofort', 'Rund:Anfrage:x', 'Rechteck']),
    'rechteck,oval-gerade,oval,halbrund:anfrage');
});

// --- Datenvertrag und Auswahlkacheln des Blocks --------------------------------

const kopf = slice(block, '{%- liquid', '\n  <div class="tp-ek');
const datenTeil = slice(block, '    <script type="application/json" data-tp-ek-daten>', '\n    <script src=');
const kachelTeil = slice(block, '    <div class="tp-ek__schritt" data-schritt="form"', '    <div class="tp-ek__konfig"');

function fixture({ formen, art = 'Ketteln' } = {}) {
  const variant = {
    id: 11, price: 79, available: true, options: ['Grau'], featured_image: null,
    metafields: { service: { einfassen: val('Verfügbar') }, custom: {} },
  };
  const product = {
    id: 7001, title: 'Beispielteppich', variants: [variant], selected_or_first_available_variant: variant,
    options_with_values: [{ name: 'Farbe', position: 1 }],
    metafields: {
      custom: { preis_pro_001_qm: val(true), ...(art === 'Raummaß' ? { rollenzuschnitt_richtung: val('laengs') } : {}) },
      service: { einfassung: val(art), max_breite_cm: val(400), max_laenge_cm: val(1000), ...(formen ? { formen: val(formen) } : {}) },
    },
  };
  const kettel = { selected_or_first_available_variant: { id: 99, price: 19, available: true } };
  // Raummass braucht die Freigabe aus snippets/tp-restrolle-freigegeben.
  if (art === 'Raummaß') {
    const rolle = { available: true, inventory_management: 'shopify', inventory_policy: 'deny', inventory_quantity: 5, metafields: { custom: { rollenbreite: val(4) } } };
    product.metafields.service.einfass_basis = val({ variants: [rolle], metafields: { custom: { max_roll_laenge_cm: val(1000) } } });
    product.metafields.custom.zuschnitt_von_rolle = val({ variants: [{ id: 5, price: 57, available: true }] });
  }
  return { product, block: { id: 'formen', settings: { kettelservice_produkt: kettel } } };
}
const render = async (teil, o) => engine.parseAndRender(kopf + teil + '\n{%- endif -%}', fixture(o));
async function daten(o) {
  const text = await render(datenTeil, o);
  return JSON.parse(text.match(/data-tp-ek-daten>([\s\S]*?)<\/script>/)[1]);
}

test('Datenvertrag: ohne neue Eintraege wie bisher, neue Formen und Anfragen getrennt', async () => {
  const ohne = await daten({});
  assert.deepEqual(ohne.formen, ['rechteck']);
  assert.deepEqual(ohne.anfrage_formen.filter(Boolean), []);
  const bisher = await daten({ formen: ALT });
  assert.deepEqual(bisher.formen, ['rechteck', 'rund', 'oval', 'schablone', 'skizze']);
  assert.deepEqual(bisher.anfrage_formen, ['schablone', 'skizze']);
  const neu = await daten({ formen: ['Rechteck', 'Halbrund:Anfrage', 'Sechseck', 'Organisch'] });
  assert.deepEqual(neu.formen, ['rechteck', 'halbrund', 'sechseck', 'organisch']);
  assert.deepEqual(neu.anfrage_formen, ['halbrund', 'organisch']);
  assert.deepEqual((await daten({ formen: ALLE, art: 'Raummaß' })).formen, ['rechteck']);
});

test('Auswahlkacheln: Beschriftung, Skizze und Wert je Form', async () => {
  const html = await render(kachelTeil, { formen: ALLE });
  const werte = [...html.matchAll(/type="radio"[^>]*value="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(werte, ['rechteck', 'rund', 'oval', 'oval-gerade', 'halbrund', 'viertelkreis', 'abgerundete-ecken', 'dreieck', 'sechseck', 'achteck', 'organisch', 'schablone', 'skizze']);
  for (const label of ['Rechteck', 'Rund', 'Oval', 'Oval mit geraden Seiten', 'Halbrund', 'Viertelkreis', 'Abgerundete Ecken', 'Dreieck', 'Sechseck', 'Achteck', 'Organische Form', 'Schablone', 'Skizze']) {
    assert.ok(html.includes(`<span>${label}</span>`), label);
  }
  const skizzen = html.match(/<svg[^>]*>[\s\S]*?<\/svg>/g);
  assert.equal(skizzen.length, 13);
  for (const s of skizzen) assert.match(s, /<(rect|circle|ellipse|path|polygon)\b/);
  assert.equal(new Set(skizzen).size, 13, 'jede Form hat ihre eigene Skizze');
  assert.match(html, /tp-ek__formen--viele/);
});

test('Auswahlkacheln der bisherigen Formen behalten das bisherige Raster', async () => {
  const html = await render(kachelTeil, { formen: ALT });
  assert.doesNotMatch(html, /tp-ek__formen--viele/);
  assert.ok(html.includes('<rect x="5" y="6" width="30" height="16" rx="1.5"/>'));
  assert.ok(html.includes('<circle cx="20" cy="14" r="10"/>'));
  assert.ok(html.includes('<ellipse cx="20" cy="14" rx="15" ry="9"/>'));
});

// --- Konfigurator: rechnen und in den Warenkorb ---------------------------------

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
    return { add: hinzufuegen, state: function () { return stand && JSON.parse(JSON.stringify(stand)); } };
  }
  globalThis.auditInit = init;
})();`;

async function lauf({ formen = ALLE, form, breite = '', laenge = '', radius = '10' } = {}) {
  const data = await daten({ formen });
  const nodes = new Map();
  const q = (s) => { if (!nodes.has(s)) nodes.set(s, new Element()); return nodes.get(s); };
  q('[data-tp-ek-daten]').textContent = JSON.stringify(data);
  q('input[name^="tp-ek-form-"]:checked').value = form;
  q('input[name^="tp-ek-radius-"]:checked').value = radius;
  q('[data-breite]').value = String(breite);
  q('[data-laenge]').value = String(laenge);
  const el = new Element(); el.id = 'audit-root'; el.querySelector = q;
  el.querySelectorAll = (s) => (s === '[data-feld-laenge]' ? [q(s)] : []);
  const requests = [];
  const context = vm.createContext({
    URLSearchParams,
    window: { location: { search: '' }, TPZuschnitt: { abgleichen: async () => {} } },
    document: { querySelectorAll: () => [], querySelector: () => null, dispatchEvent: () => {}, addEventListener: () => {} },
    CustomEvent: class {}, setTimeout() {}, clearTimeout() {},
    fetch: async (url, options) => { requests.push(JSON.parse(options.body)); return { ok: true, json: async () => ({}) }; },
  });
  vm.runInContext(mathSource, context);
  vm.runInContext(runnerSource, context);
  const c = context.auditInit(el);
  c.add();
  await new Promise((resolve) => setImmediate(resolve));
  const zeilen = requests[0] ? (requests[0].items || [requests[0]]) : [];
  return { q, state: c.state(), zeilen, teppich: zeilen.find((z) => z.id === 11), kante: zeilen.find((z) => z.id === 99) };
}

test('Rechteck bleibt: Warenkorbzeilen und kein Form-Hinweis', async () => {
  const r = await lauf({ formen: ALT, form: 'rechteck', breite: 200, laenge: 300 });
  const p = { ...r.teppich.properties };
  delete p._Gruppe; delete p._Zuschnitt;
  assert.deepEqual(p, {
    Einfassung: 'Gekettelt', Form: 'Rechteck', 'Maße': '200 × 300 cm', 'Fläche (abgerechnet)': '6,00 m²',
    'Kante umlaufend': '10,00 m', Garn: 'Ton in Ton',
    'Erklärung': 'Anzahl 600 = 6,00 m² – ein Teppich',
  });
  assert.equal(r.teppich.quantity, 600);
  assert.equal(r.kante.quantity, 1000);
  // Kasse zeigt die Rechenmenge: die Kettelzeile erklaert sie selbst.
  assert.equal(r.kante.properties['Erklärung'], 'Anzahl 1000 = 10,00 m Kante – gehört zum Teppich darüber');
  assert.equal(r.q('[data-rund-hinweis]').hidden, true);
});

test('Rund und Oval rechnen wie bisher', async () => {
  const rund = await lauf({ formen: ALT, form: 'rund', breite: 200 });
  assert.equal(rund.teppich.properties['Maße'], 'Ø 200 cm');
  assert.equal(rund.teppich.properties['Kante umlaufend'], '6,28 m');
  assert.equal(rund.teppich.quantity, 400);
  assert.equal(rund.kante.quantity, 628);
  assert.equal(rund.q('[data-label-breite]').textContent, 'Durchmesser');
  const oval = await lauf({ formen: ALT, form: 'oval', breite: 200, laenge: 300 });
  assert.equal(oval.teppich.properties['Maße'], '200 × 300 cm');
  assert.equal(oval.kante.quantity, 793);
  assert.equal(oval.q('[data-rund-hinweis]').hidden, false);
  // Wortlaut Inhaber 2026-12-14: Material als umschliessendes Rechteck (rund 200: 400
  // Einheiten = 4 m2), Kante nach echter Laenge (628 bzw. 793 Einheiten) - nur dann.
  assert.match(oval.q('[data-rund-hinweis]').textContent, /als umschließendes Rechteck – so viel wird zugeschnitten\. Die Kante berechnen wir nach ihrer tatsächlichen Länge\.$/);
  assert.match(rund.q('[data-rund-hinweis]').textContent, /Die Kante berechnen wir nach ihrer tatsächlichen Länge\.$/);
});

const FAELLE = [
  ['oval-gerade', 'Oval mit geraden Seiten', 200, 300, '200 × 300 cm', 600, 828, 'Breite', false],
  ['halbrund', 'Halbrund', 200, '', '200 × 100 cm', 200, 514, 'Breite', true],
  ['halbrund', 'Halbrund', 199, '', '199 × 100 cm', 199, 512, 'Breite', true],
  ['viertelkreis', 'Viertelkreis', 150, '', '150 × 150 cm', 225, 536, 'Radius', true],
  ['abgerundete-ecken', 'Abgerundete Ecken', 200, 300, '200 × 300 cm', 600, 983, 'Breite', false],
  ['dreieck', 'Dreieck', 200, 300, '200 × 300 cm', 600, 861, 'Breite', false],
  ['sechseck', 'Sechseck', 200, '', '200 × 200 cm', 400, 600, 'Durchmesser', true],
  ['achteck', 'Achteck', 200, '', '200 × 200 cm', 400, 663, 'Durchmesser', true],
];

for (const [form, name, breite, laenge, masse, menge, kante, label, einMass] of FAELLE) {
  test(`${name} ${breite}: Masse, Menge und Kante`, async () => {
    // Alte Werte im ausgeblendeten Laengenfeld zaehlen nicht.
    const r = await lauf({ form, breite, laenge: einMass ? 999 : laenge });
    assert.equal(r.teppich.properties.Form, name);
    assert.equal(r.teppich.properties['Maße'], masse);
    assert.equal(r.teppich.quantity, menge);
    assert.equal(r.kante.quantity, kante);
    const meter = (kante / 100).toFixed(2).replace('.', ',') + ' m';
    assert.equal(r.teppich.properties['Kante umlaufend'], meter);
    assert.equal(r.kante.properties['Kante umlaufend'], meter);
    assert.ok(r.teppich.properties._Zuschnitt.includes(`${name} · ${masse}`));
    assert.equal(r.q('[data-label-breite]').textContent, label);
    assert.equal(r.q('[data-feld-laenge]').hidden, einMass);
    assert.equal(r.q('[data-rund-hinweis]').hidden, false);
    assert.equal('Eckradius' in r.teppich.properties, form === 'abgerundete-ecken');
  });
}

test('Abgerundete Ecken: Eckradius kuerzt die Kante, die Flaeche bleibt das Rechteck', async () => {
  const a = await lauf({ form: 'abgerundete-ecken', breite: 200, laenge: 300, radius: '10' });
  const b = await lauf({ form: 'abgerundete-ecken', breite: 200, laenge: 300, radius: '30' });
  assert.equal(b.teppich.properties.Eckradius, '30 cm');
  assert.match(b.teppich.properties._Zuschnitt, /Eckradius 30 cm/);
  assert.equal(a.teppich.quantity, b.teppich.quantity);
  assert.equal(a.kante.quantity, 983);
  assert.equal(b.kante.quantity, 948);
  assert.equal(b.teppich.properties['Kante umlaufend'], '9,48 m');
  assert.equal(b.q('[data-radius]').hidden, false);
  assert.equal((await lauf({ form: 'rechteck', breite: 200, laenge: 300 })).q('[data-radius]').hidden, true);
});

test('Zu kleines oder zu grosses Mass: passender Fehlertext, kein Kauf', async () => {
  for (const [form, breite, text] of [
    ['halbrund', 80, /^Breite mindestens 100 cm\./], ['viertelkreis', 401, /^Radius höchstens 400 cm\./],
    ['sechseck', 401, /^Durchmesser höchstens 400 cm\./], ['viertelkreis', 0, /^Radius mindestens 50 cm\./],
  ]) {
    const r = await lauf({ form, breite });
    assert.match(r.q('[data-fehler]').textContent, text, `${form} ${breite}`);
    assert.equal(r.zeilen.length, 0);
  }
});

test('Anfrageformen zeigen das Formular statt Preis und Warenkorb', async () => {
  for (const [formen, form, name] of [
    [['Rechteck', 'Halbrund:Anfrage'], 'halbrund', 'Halbrund'],
    [['Rechteck', 'Rund:Anfrage'], 'rund', 'Rund'],
    [['Rechteck', 'Organisch'], 'organisch', 'Organische Form'],
    [ALT, 'skizze', 'Skizze'],
  ]) {
    const r = await lauf({ formen, form, breite: 200, laenge: 300 });
    assert.equal(r.q('[data-konfig]').hidden, true, name);
    assert.equal(r.q('[data-anfrage]').hidden, false, name);
    assert.equal(r.q('[data-anfrage-form]').value, `${name} · Gekettelt`);
    assert.match(r.q('[data-anfrage-text]').textContent, /Wir melden uns mit einem Angebot\.$/);
    assert.ok(r.q('[data-anfrage-titel]').textContent.length > 5);
    assert.equal(r.state, null);
    assert.equal(r.zeilen.length, 0);
  }
  const rund = await lauf({ formen: ['Rechteck', 'Rund:Anfrage'], form: 'rund' });
  assert.match(rund.q('[data-anfrage-text]').textContent, /Durchmesser/);
});

// --- Links: Kantenkacheln, Rueckwege, Wechsel -----------------------------------

function kacheln(ziel, mass, radius) {
  const attribute = new Map();
  const summe = { textContent: '', hidden: true };
  const kachel = {
    hidden: false, getAttribute: () => '0', setAttribute: (k, v) => attribute.set(k, v),
    querySelector: (s) => (s === '[data-kante-summe]' ? summe : null), classList: { add() {}, remove() {} },
  };
  const context = vm.createContext({
    URL, String, Number, parseInt,
    kd: { eigen: { 11: 'b1' }, kettel_cent: 0 },
    kantenListe: [{ art: 'paspelband', url: '/products/paspel', aktiv: false, inkl: true, mindest_cent: 0, max_l: 1000, v: { b1: [22, 100] }, ...ziel }],
    target: { id: 11, max_breite_cm: 400 }, art: 'ketteln', minCm: 50, rollenRichtung: '', M: globalThis.TPMass, kantenHinweis: null, servicePromille: 0, fzProduktOk: true,
    fmt: (n) => String(n), euro: (c) => c + ' Cent', q: () => null,
    root: { querySelectorAll: (s) => (s === '[data-kante]' ? [kachel] : []), querySelector: () => (radius ? { value: radius } : null) },
    window: { location: { href: 'https://shop.example/products/kettel?variant=11&radius=20' } },
  });
  vm.runInContext(slice(js, '    function kantenAktualisieren(mass, nurPreise) {', '    // Gueltiges Mass an den Befestigungs-Tipp'), context);
  context.kantenAktualisieren(mass);
  return { url: new URL(attribute.get('href')), summe: summe.textContent };
}

test('Kantenkachel: Ein-Mass-Formen ohne Laenge, Eckradius geht mit', () => {
  const halb = kacheln({ formen: ['rechteck', 'halbrund'] }, { f: 'halbrund', w: 200, l: 100 });
  assert.equal(halb.url.searchParams.get('breite'), '200');
  assert.equal(halb.url.searchParams.get('laenge'), null);
  assert.equal(halb.url.searchParams.get('radius'), null);
  assert.equal(halb.summe, '20000 Cent');
  const ecken = kacheln({ formen: ['abgerundete-ecken'] }, { f: 'abgerundete-ecken', w: 200, l: 300 }, '30');
  assert.equal(ecken.url.searchParams.get('radius'), '30');
  assert.equal(ecken.url.searchParams.get('laenge'), '300');
});

test('Kantenkachel: Zielprodukt mit dieser Form nur auf Anfrage', () => {
  const r = kacheln({ formen: ['rechteck'], anfrage: ['halbrund'] }, { f: 'halbrund', w: 200, l: 100 });
  assert.equal(r.summe, 'Auf Anfrage');
  assert.equal(r.url.searchParams.get('form'), 'halbrund');
});

test('Kantendaten: Preisformen und Anfrageformen je Zielprodukt', async () => {
  const produkt = (id, art, formen) => ({
    id, url: '/products/p' + id, available: true, vendor: 'Test', variants: [],
    metafields: { service: { einfassung: val(art), formen: val(formen) } },
  });
  const a = produkt(1, 'Ketteln', ['Rechteck', 'Oval gerade']);
  const b = produkt(2, 'Paspelband', ['Rechteck', 'Halbrund:Anfrage', 'Organisch']);
  a.metafields.service.einfass_gruppe = val([a, b]);
  a.selected_or_first_available_variant = { metafields: { service: {} } };
  const html = await engine.parseAndRender(stripDocs(read('snippets/tp-einfass-kanten.liquid')), { product: a, bilder: {}, kettel_cent: 0 });
  const kanten = JSON.parse(html.match(/data-kanten-daten>([\s\S]*?)<\/script>/)[1]).kanten.filter(Boolean);
  assert.deepEqual(kanten.map((k) => k.formen), [['rechteck', 'oval-gerade'], ['rechteck']]);
  assert.deepEqual(kanten.map((k) => k.anfrage.filter(Boolean)), [[], ['halbrund', 'organisch']]);
});

function urlBrowser({ url, forms }) {
  const location = new URL(url);
  let selected = forms[0];
  let radius = '10';
  const radios = new Map(forms.map((v) => [v, { get checked() { return selected === v; }, set checked(x) { if (x) selected = v; } }]));
  const ecken = ['10', '20', '30'].map((v) => ({ value: v, get checked() { return radius === v; }, set checked(x) { if (x) radius = v; } }));
  const context = vm.createContext({
    URL, URLSearchParams, Number, M: globalThis.TPMass,
    d: { produkt_url: '/products/test' }, art: 'ketteln', minCm: 50, maxW: 400, maxL: 1000, bandWahl: false, band: null, baender: [], target: { id: 2 },
    inBreite: { value: '' }, inLaenge: { value: '' }, massUrlZuletzt: location.href,
    root: {
      querySelector(s) {
        if (s.includes('tp-ek-radius-')) {
          const m = s.match(/\[value="([^"]+)"\]/);
          return ecken.find((e) => e.value === (m ? m[1] : radius)) || null;
        }
        return radios.get(s.match(/\[value="([^"]+)"\]/)?.[1] || forms[0]) || null;
      },
      querySelectorAll: () => [],
    },
    window: { location, history: { state: null, replaceState(_s, _t, next) { location.href = new URL(next, location).href; } } },
  });
  vm.runInContext(slice(js, '    function massUrlAktualisieren(mass) {', '    function rechnen() {'), context);
  return { context, location, form: () => selected, radius: () => radius };
}

test('Adresszeile: neue Formen werden geschrieben und wiederhergestellt', () => {
  const forms = ['rechteck', 'halbrund', 'abgerundete-ecken'];
  const a = urlBrowser({ url: 'https://shop.example/products/test?laenge=300', forms });
  a.context.massUrlAktualisieren({ f: 'halbrund', w: 200, l: 100 });
  assert.equal(a.location.searchParams.get('form'), 'halbrund');
  assert.equal(a.location.searchParams.get('laenge'), null);
  const b = urlBrowser({ url: a.location.href, forms }); b.context.massAusUrl();
  assert.equal(b.form(), 'halbrund'); assert.equal(b.context.inBreite.value, '200');
  const c = urlBrowser({ url: 'https://shop.example/products/test?form=abgerundete-ecken&breite=200&laenge=300&radius=30', forms });
  c.context.massAusUrl();
  assert.equal(c.form(), 'abgerundete-ecken'); assert.equal(c.radius(), '30');
  c.context.massUrlAktualisieren({ f: 'abgerundete-ecken', w: 200, l: 300 });
  assert.equal(c.location.searchParams.get('radius'), '30');
});

const cartTemplate = stripDocs(read('snippets/tp-cart-mass-url.liquid'));
const warenkorbLink = async (properties) => new URL(await new Liquid().parseAndRender(cartTemplate, {
  line_item: {
    url: '/products/test?variant=2', variant: { id: 2 }, properties,
    product: { url: '/products/test', metafields: { service: { einfassung: val('Ketteln') } } },
  },
}), 'https://shop.example');

test('Warenkorb-Rueckweg fuer die neuen Formen', async () => {
  for (const [name, masse, form, breite, laenge] of [
    ['Oval mit geraden Seiten', '200 × 300 cm', 'oval-gerade', '200', '300'],
    ['Halbrund', '200 × 100 cm', 'halbrund', '200', null],
    ['Viertelkreis', '150 × 150 cm', 'viertelkreis', '150', null],
    ['Sechseck', '200 × 200 cm', 'sechseck', '200', null],
    ['Achteck', '200 × 200 cm', 'achteck', '200', null],
    ['Dreieck', '200 × 300 cm', 'dreieck', '200', '300'],
  ]) {
    const u = await warenkorbLink({ Form: name, 'Maße': masse });
    assert.deepEqual([u.searchParams.get('form'), u.searchParams.get('breite'), u.searchParams.get('laenge')], [form, breite, laenge], name);
  }
  const ecken = await warenkorbLink({ Form: 'Abgerundete Ecken', 'Maße': '200 × 300 cm', Eckradius: '20 cm' });
  assert.equal(ecken.searchParams.get('form'), 'abgerundete-ecken');
  assert.equal(ecken.searchParams.get('radius'), '20');
});

function wechsel(form, radius, vorbelegt = false) {
  const script = slice(read('blocks/tp-einfass-wechsel.liquid'), '        function aktualisieren() {', "        document.addEventListener('change'")
    .replace(/{% if tp_ew_rollenmodus %}|{% endif %}/g, '');
  const attribute = { href: '/products/ziel', 'data-ew-ziel': '12' };
  const link = { style: {}, getAttribute: (n) => attribute[n], setAttribute: (n, v) => { attribute[n] = v; } };
  const konfig = {
    hasAttribute: (n) => vorbelegt && n === 'data-tp-ek-vorbelegt',
    querySelector: (s) => {
      if (s.startsWith('input[name^="tp-ek-form-"]')) return { value: form };
      if (s.startsWith('input[name^="tp-ek-radius-"]')) return radius ? { value: radius } : null;
      return { value: s === '[data-breite]' ? '123' : '456' };
    },
  };
  const context = vm.createContext({
    URL, URLSearchParams, Number,
    d: { selected_id: 111, eigen: { 111: 'b' }, ziele: { 12: { b: '121' } } },
    nav: { querySelectorAll: () => [link], querySelector: () => null },
    document: { querySelector: () => konfig },
    window: { location: { href: 'https://shop.example/products/start', search: '' } },
  });
  vm.runInContext(script + '\naktualisieren();', context);
  return new URL(attribute.href).searchParams;
}

test('Wechsel Raummass/Gekettelt nimmt die neuen Formen mit', () => {
  for (const f of ['oval-gerade', 'dreieck', 'abgerundete-ecken']) assert.deepEqual([wechsel(f).get('form'), wechsel(f).get('laenge')], [f, '456']);
  for (const f of ['halbrund', 'viertelkreis', 'sechseck', 'achteck']) assert.deepEqual([wechsel(f).get('form'), wechsel(f).get('laenge')], [f, null]);
  assert.equal(wechsel('abgerundete-ecken', '30').get('radius'), '30');
  assert.equal(wechsel('dreieck', '30').get('radius'), null);
  assert.equal(wechsel('organisch').get('form'), null);
  // Das vorbelegte Beispielmass gaelte auf der Zielseite als Kundenmass.
  const beispiel = wechsel('rechteck', null, true);
  assert.deepEqual([beispiel.get('variant'), beispiel.get('breite'), beispiel.get('laenge')], ['121', null, null]);
});

test('Unterlage-Vorschlag rechnet beim Halbrund mit der Tiefe', () => {
  assert.deepEqual(globalThis.TPUnterlage.ziel({ f: 'halbrund', w: 200, l: 100 }), { w: 90, l: 190 });
});

// --- Uebersicht, Farbseite ------------------------------------------------------

test('Formen als Text: Beschriftung und Hinweis auf Anfrage', async () => {
  const text = async (formen) => (await engine.parseAndRender(stripDocs(read('snippets/tp-mass-formen-text.liquid')),
    { product: { metafields: { service: formen ? { formen: val(formen) } : {} } } })).trim();
  assert.equal(await text(), '');
  assert.equal(await text(ALT), 'Rechteck, Rund, Oval, Schablone, Skizze');
  assert.equal(await text(['Rechteck', 'Oval gerade', 'Halbrund:Anfrage', 'Organisch']), 'Rechteck, Oval mit geraden Seiten, Halbrund (auf Anfrage), Organische Form');
});

test('Formen kurz fuer die Uebersichtstabelle: direkt kaufbare genannt, Rest auf Anfrage', async () => {
  const kurz = async (formen) => (await engine.parseAndRender(stripDocs(read('snippets/tp-mass-formen-text.liquid')),
    { kurz: true, product: { metafields: { service: formen ? { formen: val(formen) } : {} } } })).trim();
  assert.equal(await kurz(), '');
  assert.equal(await kurz(['Rechteck', 'Rund', 'Oval:Anfrage', 'Organisch', 'Schablone', 'Skizze']), 'Rechteck und Rund direkt, weitere Formen auf Anfrage');
  // Organisch, Schablone und Skizze gehen immer nur als Anfrage, auch ohne Zusatz.
  assert.equal(await kurz(['Rechteck', 'Rund:Anfrage', 'Organisch', 'Skizze']), 'Rechteck direkt, weitere Formen auf Anfrage');
  // Ab drei direkt kaufbaren Formen steht nur noch die Anzahl in der Spalte.
  assert.equal(await kurz(['Rechteck', 'Rund', 'Oval gerade', 'Halbrund:Anfrage']), '3 Formen direkt, weitere auf Anfrage');
  assert.equal(await kurz(ALLE), '10 Formen direkt, weitere auf Anfrage');
  assert.equal(await kurz(['Rechteck', 'Rund']), 'Rechteck, Rund');
  assert.equal(await kurz(['Rechteck:Anfrage', 'Rund:Anfrage']), 'Auf Anfrage');
});

test('Farbseite zeigt die Formen kurz und die groessten Masse als eigenen Satz', async () => {
  // Nur der Formentext wird echt gerendert, die uebrigen Snippets bleiben leer.
  const datei = (file) => (file.endsWith('tp-mass-formen-text.liquid') ? stripDocs(readFileSync(file, 'utf8')) : '');
  const farbseite = new Liquid({
    relativeReference: false,
    fs: {
      resolve: (_dir, file) => path.join(root, 'snippets', file + '.liquid'),
      exists: async () => true, existsSync: () => true,
      readFile: async (file) => datei(file), readFileSync: datei,
      contains: () => true,
    },
  });
  const quelle = stripDocs(read('snippets/tp-farbseite-inhalt.liquid')).replace(/{% stylesheet %}[\s\S]*?{% endstylesheet %}/, '');
  const html = await farbseite.parseAndRender(quelle, {
    produkt: { title: 'Testteppich', url: '/products/t', metafields: { custom: {}, service: {
      formen: val(['Rechteck', 'Rund', 'Oval:Anfrage', 'Organisch', 'Schablone', 'Skizze']),
      max_breite_cm: val(400), max_laenge_cm: val(600),
    } } },
    variante: { id: 1, option1: 'Sand (070)' },
    metaobjects: { tp_teppichfarbe: { values: [] } },
    collections: {}, settings: {}, request: { origin: '' },
  });
  assert.match(html, /Form: Rechteck und Rund direkt, weitere Formen auf Anfrage\. Größte Maße: bis 400 × 600 cm\./);
  assert.match(html, /<dt>Form<\/dt><dd>Rechteck und Rund direkt, weitere Formen auf Anfrage<\/dd>/);
  assert.doesNotMatch(html, /Schablone|Skizze/);
});

// --- Planer, Guard, Zusatzfeed --------------------------------------------------

test('Guard kennt jede Form auch als Anfrage; der Planer vergibt nur die bisherigen', () => {
  for (const f of ALLE) {
    assert.ok(FORMEN.includes(f), f);
    assert.ok(FORMEN.includes(`${f}:Anfrage`), `${f}:Anfrage`);
  }
  assert.deepEqual(STANDARD_FORMEN, ALT);
});

test('Zusatzfeed nennt keinen Preis, wenn Rechteck nur auf Anfrage geht', () => {
  const ek = {
    art: 'cover', max_breite_cm: 400, max_laenge_cm: 1000, formen: ['rechteck'], anfrage_formen: ['rechteck'],
    varianten: [{ id: 11, price: 100, available: true }],
  };
  assert.ok(konfiguratorPreis(ek, 11, 80, 150).fehler.some((f) => /Anfrage/.test(f)));
});

// --- Review PR 2418: Eckradius und fremde Form im Link ---

test('Eckradius groesser als die halbe kurze Seite: kein Kauf', async () => {
  const r = await lauf({ form: 'abgerundete-ecken', breite: 50, laenge: 100, radius: '30' });
  assert.match(r.q('[data-fehler]').textContent, /Eckradius höchstens 25 cm/);
  assert.equal(r.teppich, undefined);
  const grenze = await lauf({ form: 'abgerundete-ecken', breite: 60, laenge: 100, radius: '30' });
  assert.equal(grenze.teppich.properties.Eckradius, '30 cm');
});

function ausUrl(search, angeboten, art = 'ketteln') {
  const breite = { value: '' };
  const laenge = { value: '' };
  const context = vm.createContext({
    URLSearchParams, Number, Math, Boolean,
    art, bandWahl: false, band: null, minCm: 50, maxW: 400, maxL: 1000,
    inBreite: breite, inLaenge: laenge,
    root: { querySelector: (s) => { const m = s.match(/value="([^"]+)"/); return m && angeboten.includes(m[1]) ? { checked: false } : null; } },
    window: { location: { search } },
  });
  const js = read('assets/tp-einfass-konfigurator.js');
  vm.runInContext(slice(js, '    function massAusUrl(ersetzen) {', '    function rechnen() {') + '\nmassAusUrl(false);', context);
  return [breite.value, laenge.value];
}

test('Link mit einer Form, die das Ziel nicht anbietet, uebernimmt kein Mass', () => {
  assert.deepEqual(ausUrl('?form=dreieck&breite=200&laenge=300', ['rechteck']), ['', '']);
  assert.deepEqual(ausUrl('?form=dreieck&breite=200&laenge=300', ['rechteck', 'dreieck']), ['200', '300']);
  assert.deepEqual(ausUrl('?breite=200&laenge=300', ['rechteck']), ['200', '300']);
});

test('Wechsel auf Raummass: Mass einer Sonderform wird nicht als Rechteck uebernommen', () => {
  assert.deepEqual(ausUrl('?form=dreieck&breite=200&laenge=300', [], 'raummass'), ['', '']);
  assert.deepEqual(ausUrl('?breite=200&laenge=300', [], 'raummass'), ['200', '300']);
  assert.deepEqual(ausUrl('?form=rechteck&breite=200&laenge=300', ['rechteck'], 'raummass'), ['200', '300']);
});
