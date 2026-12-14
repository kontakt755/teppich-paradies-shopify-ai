// Formzuschlag im Konfigurator "Teppich nach Mass": Datenvertrag (echtes Liquid
// mit LiquidJS), Endpreis, Hinweise, Warenkorbzeilen und Kantenkacheln (echte
// Funktionen aus assets/tp-einfass-konfigurator.js in einem Node-VM-DOM-Adapter).
// Kein Netzwerk, kein Shopify-Zugriff.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');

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
const FORMEN = ['Rechteck', 'Rund', 'Oval', 'Halbrund', 'Dreieck', 'Abgerundete Ecken', 'Organisch'];
const SERVICE = { id: 77, price: 1, available: true };

const kopf = slice(block, '{%- liquid', '\n  <div class="tp-ek');
const datenTeil = slice(block, '    <script type="application/json" data-tp-ek-daten>', '\n    <script src=');

function fixture({ formzuschlag, service = SERVICE, art = 'Ketteln', kanteInkl = false, compareAt = null, formen = FORMEN } = {}) {
  const variant = {
    id: 11, price: 79, compare_at_price: compareAt, available: true, options: ['Grau'], featured_image: null,
    metafields: { service: { einfassen: val('Verfügbar') }, custom: {} },
  };
  const product = {
    id: 7001, title: 'Beispielteppich', variants: [variant], selected_or_first_available_variant: variant, tags: [],
    options_with_values: [{ name: 'Farbe', position: 1 }],
    metafields: {
      custom: { preis_pro_001_qm: val(true) },
      service: {
        einfassung: val(art), max_breite_cm: val(400), max_laenge_cm: val(1000), formen: val(formen),
        ...(kanteInkl ? { kante_inklusive: val(true) } : {}),
        ...(formzuschlag !== undefined ? { formzuschlag: val(formzuschlag) } : {}),
      },
    },
  };
  const kettel = { selected_or_first_available_variant: { id: 99, price: 19, available: true } };
  return {
    product,
    all_products: { formzuschlag: service ? { selected_or_first_available_variant: service } : {} },
    block: { id: 'fz', settings: { kettelservice_produkt: kettel } },
  };
}

async function daten(o) {
  // all_products ist in Shopify global, auch in Snippets (render): hier als globals.
  const ctx = fixture(o);
  const text = await engine.parseAndRender(kopf + datenTeil + '\n{%- endif -%}', ctx, { globals: { all_products: ctx.all_products } });
  return JSON.parse(text.match(/data-tp-ek-daten>([\s\S]*?)<\/script>/)[1]);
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
    return { add: hinzufuegen, state: function () { return stand && JSON.parse(JSON.stringify(stand)); } };
  }
  globalThis.auditInit = init;
})();`;

async function lauf({ form, breite = '', laenge = '', radius = '10', datenAendern, ...o } = {}) {
  const data = await daten(o);
  if (datenAendern) datenAendern(data);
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
  return {
    q, data, state: c.state(), zeilen,
    teppich: zeilen.find((z) => z.id === 11), kante: zeilen.find((z) => z.id === 99), zuschlag: zeilen.find((z) => z.id === 77),
  };
}

const euro = (cent) => (cent / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

// --- Datenvertrag ---------------------------------------------------------------

test('Datenvertrag: Regel roh, Serviceprodukt, Aktion', async () => {
  const d = await daten({ formzuschlag: { rund_oval: { fest_cent: 4900 } } });
  assert.deepEqual(d.formzuschlag, { rund_oval: { fest_cent: 4900 } });
  assert.deepEqual(d.formzuschlag_produkt, SERVICE);
  assert.equal(d.aktion_laufend, false);
  const ohne = await daten({ service: null });
  assert.equal(ohne.formzuschlag, null);
  assert.equal(ohne.formzuschlag_produkt, null);
});

// --- Endpreis und Warenkorb -------------------------------------------------------

test('Rund mit festem Zuschlag: Endpreis, Hinweis und eigene Zuschlagzeile', async () => {
  const r = await lauf({ form: 'rund', breite: 200, formzuschlag: { rund_oval: { fest_cent: 4900 } } });
  const summe = 400 * 79 + 628 * 19 + 4900;
  assert.equal(r.q('[data-summe]').textContent, euro(summe));
  assert.equal(r.q('[data-zuschlag-hinweis]').hidden, false);
  assert.equal(r.q('[data-zuschlag-hinweis]').textContent, 'Enthält 49,00 € Formzuschlag.');
  assert.equal(r.teppich.quantity, 400, 'Material unveraendert');
  assert.equal(r.kante.quantity, 628, 'Kante unveraendert');
  assert.equal(r.teppich.properties._Formzuschlag, '4900');
  assert.equal(r.zuschlag.quantity, 4900);
  const p = { ...r.zuschlag.properties };
  assert.ok(p._Gruppe && p._Gruppe === r.teppich.properties._Gruppe);
  delete p._Gruppe;
  assert.deepEqual(p, {
    'Zu Teppich': 'Beispielteppich', Farbe: 'Grau', Form: 'Rund',
    'Erklärung': 'Anzahl 4900 = 49,00 € Formzuschlag – gehört zum Teppich darüber',
  });
});

test('Rechteck: nie ein Zuschlag, keine Zuschlagzeile, kein Hinweis', async () => {
  const r = await lauf({ form: 'rechteck', breite: 200, laenge: 300, formzuschlag: { rund_oval: { fest_cent: 4900 }, sonder: { fest_cent: 900 } } });
  assert.equal(r.zuschlag, undefined);
  assert.equal('_Formzuschlag' in r.teppich.properties, false);
  assert.equal(r.q('[data-zuschlag-hinweis]').hidden, true);
  assert.equal(r.q('[data-summe]').textContent, euro(600 * 79 + 1000 * 19));
});

test('Ohne Metafeld wie bisher: kein Zuschlag, auch ohne Serviceprodukt kaufbar', async () => {
  const r = await lauf({ form: 'oval', breite: 200, laenge: 300, service: null });
  assert.equal(r.zuschlag, undefined);
  assert.equal(r.teppich.quantity, 600);
  assert.equal(r.q('[data-zuschlag-hinweis]').hidden, true);
});

test('Prozent und je lfm bei Kante inklusive: Basis ohne Kettelzeile, Kante trotzdem gezaehlt', async () => {
  const proz = await lauf({ form: 'oval', breite: 200, laenge: 300, kanteInkl: true, formzuschlag: { rund_oval: { prozent: 10 } } });
  assert.equal(proz.kante, undefined);
  assert.equal(proz.zuschlag.quantity, 4740);
  const lfm = await lauf({ form: 'halbrund', breite: 200, kanteInkl: true, formzuschlag: { sonder: { je_lfm_cent: 300 } } });
  assert.equal(lfm.zuschlag.quantity, Math.floor((514 * 300 + 50) / 100));
  assert.equal(lfm.zuschlag.properties.Form, 'Halbrund');
});

test('Abgerundete Ecken: ein anderer Eckradius rechnet Kante und Zuschlag neu', async () => {
  const fz = { sonder: { je_lfm_cent: 100 } };
  const a = await lauf({ form: 'abgerundete-ecken', breite: 200, laenge: 300, radius: '10', formzuschlag: fz });
  const b = await lauf({ form: 'abgerundete-ecken', breite: 200, laenge: 300, radius: '30', formzuschlag: fz });
  assert.equal(a.kante.quantity, 983);
  assert.equal(b.kante.quantity, 948);
  assert.equal(a.zuschlag.quantity, 983);
  assert.equal(b.zuschlag.quantity, 948);
  assert.equal(b.teppich.properties['Kante umlaufend'], '9,48 m');
});

test('Mindestpreis: Zuschlag zaehlt nicht mit', async () => {
  const daten = (d) => { d.mindestpreis_cent = 9900; };
  const ohne = await lauf({ form: 'rund', breite: 50, datenAendern: daten });
  const mit = await lauf({ form: 'rund', breite: 50, datenAendern: daten, formzuschlag: { rund_oval: { fest_cent: 4900 } } });
  assert.equal(mit.teppich.quantity, ohne.teppich.quantity);
  assert.equal(mit.zuschlag.quantity, 4900);
});

test('Aktion mit Streichpreis: Zuschlag aus dem berechneten Preis, Streichpreis = alter Materialpreis + derselbe Zuschlag (Review PR 2419)', async () => {
  const fz = { rund_oval: { prozent: 10 } };
  // Konfigurator bekommt compare_at_price nur bei sichtbarer Aktion: hier direkt gesetzt.
  const r = await lauf({ form: 'oval', breite: 200, laenge: 300, kanteInkl: true, formzuschlag: fz, datenAendern: (d) => { d.varianten[0].price = 71; d.varianten[0].compare_at_price = 79; } });
  assert.equal(r.zuschlag.quantity, 4260, 'aus 0,71 EUR, dem berechneten Preis');
  assert.equal(r.q('[data-summe]').textContent, euro(600 * 71 + 4260));
  assert.equal(r.q('[data-summe-alt]').textContent, euro(600 * 79 + 4260));
  // Streichpreis allein ist keine zentrale Aktion: kein Rabattsatz.
  assert.equal(r.q('[data-zuschlag-hinweis]').textContent, 'Enthält 42,60 € Formzuschlag.');
});

test('Zentrale Aktion (Rabatt im Warenkorb): Hinweis auch ohne Streichpreis', async () => {
  const r = await lauf({ form: 'rund', breite: 200, formzuschlag: { rund_oval: { fest_cent: 4900 } }, datenAendern: (d) => { d.aktion_laufend = true; } });
  assert.equal(r.q('[data-zuschlag-hinweis]').textContent, 'Enthält 49,00 € Formzuschlag. Der Aktionsrabatt gilt nicht für den Formzuschlag.');
});

test('Pauschale (Art Fertig): nicht in der Prozentbasis, Zuschlagzeile zusaetzlich', async () => {
  const r = await lauf({
    form: 'oval', breite: 200, laenge: 300, art: 'Fertig', formzuschlag: { rund_oval: { prozent: 10 } },
    datenAendern: (d) => { d.pauschale = { id: 55, price: 1499 }; },
  });
  assert.equal(r.zuschlag.quantity, 4740);
  assert.equal(r.zeilen.find((z) => z.id === 55).quantity, 1);
  assert.equal(r.q('[data-summe]').textContent, euro(47400 + 1499 + 4740));
});

// --- Fail closed ------------------------------------------------------------------

const ANFRAGE = async (o, form = 'rund', name = 'Rund') => {
  const r = await lauf({ form, breite: 200, laenge: 300, ...o });
  assert.equal(r.q('[data-konfig]').hidden, true, 'kein Preis');
  assert.equal(r.q('[data-anfrage]').hidden, false, 'Anfrageformular');
  assert.equal(r.q('[data-anfrage-form]').value, `${name} · Gekettelt`);
  assert.equal(r.zeilen.length, 0, 'nichts im Warenkorb');
  return r;
};

test('Serviceprodukt fehlt, nicht kaufbar oder nicht 1 Cent: Form mit Zuschlag nur auf Anfrage', async () => {
  const fz = { rund_oval: { fest_cent: 4900 } };
  await ANFRAGE({ formzuschlag: fz, service: null });
  await ANFRAGE({ formzuschlag: fz, service: { ...SERVICE, available: false } });
  await ANFRAGE({ formzuschlag: fz, service: { ...SERVICE, price: 100 } });
  // Rechteck bleibt kaufbar.
  const recht = await lauf({ form: 'rechteck', breite: 200, laenge: 300, formzuschlag: fz, service: null });
  assert.equal(recht.teppich.quantity, 600);
  // Zuschlag 0 braucht kein Serviceprodukt.
  const null0 = await lauf({ form: 'rund', breite: 200, formzuschlag: { rund_oval: { fest_cent: 0 } }, service: null });
  assert.equal(null0.teppich.quantity, 400);
  assert.equal(null0.zuschlag, undefined);
});

// {% form %} gibt es in LiquidJS nicht: als einfaches <form> nachgebaut.
engine.registerTag('form', {
  parse(_token, remain) {
    this.tpl = [];
    const stream = this.liquid.parser.parseStream(remain).on('tag:endform', () => stream.stop()).on('template', (t) => this.tpl.push(t)).on('end', () => { throw new Error('endform fehlt'); });
    stream.start();
  },
  * render(ctx, emitter) { emitter.write('<form>'); yield this.liquid.renderer.renderTemplates(this.tpl, ctx, emitter); emitter.write('</form>'); },
});
const anfrageTeil = slice(block, '    {%- if tp_ek_mit_anfrage -%}', '\n    <script type="application/json" data-tp-ek-daten>');
async function anfrageHtml(o) {
  const ctx = fixture(o);
  return engine.parseAndRender(kopf + anfrageTeil + '\n{%- endif -%}', ctx, { globals: { all_products: ctx.all_products } });
}

test('Anfrageformular steht im DOM, auch wenn keine Form fest auf Anfrage steht (Review PR 2419)', async () => {
  // "Rechteck, Rund" ohne ":anfrage": fehlt das Serviceprodukt, wird Rund zur Anfrage.
  const html = await anfrageHtml({ formen: ['Rechteck', 'Rund'], formzuschlag: { rund_oval: { fest_cent: 4900 } }, service: null });
  assert.match(html, /<div class="tp-ek__anfrage" data-anfrage hidden>/);
  assert.match(html, /data-anfrage-form/);
  assert.match(html, /Anfrage senden/);
  // Nur Rechteck: nie Anfrage, kein Formular.
  assert.doesNotMatch(await anfrageHtml({ formen: ['Rechteck'] }), /data-anfrage/);
  // Rechteck als Anfrage markiert (Runde 2): Formular muss da sein.
  assert.match(await anfrageHtml({ formen: ['Rechteck:Anfrage'] }), /<div class="tp-ek__anfrage" data-anfrage hidden>/);
  // Und das Skript schaltet genau dieses Formular ein.
  const r = await lauf({ form: 'rund', breite: 200, formzuschlag: { rund_oval: { fest_cent: 4900 } }, service: null });
  assert.equal(r.q('[data-anfrage]').hidden, false);
  assert.equal(r.zeilen.length, 0);
});

test('Ungueltiges Metafeld: betroffene Form nur auf Anfrage, nie kostenlos', async () => {
  await ANFRAGE({ formzuschlag: { rund_oval: { fest_cent: -100 } } });
  await ANFRAGE({ formzuschlag: { rund_oval: { stueck: 5 } } });
  await ANFRAGE({ formzuschlag: '{kaputt' }, 'dreieck', 'Dreieck');
  // Andere Gruppe bleibt kaufbar.
  const ok = await lauf({ form: 'dreieck', breite: 200, laenge: 300, formzuschlag: { rund_oval: { fest_cent: -100 }, sonder: { fest_cent: 900 } } });
  assert.equal(ok.zuschlag.quantity, 900);
});

test('Gruppe anfrage bleibt Anfrage ohne Preis', async () => {
  const r = await lauf({ form: 'organisch', breite: 200, laenge: 300, formzuschlag: { anfrage: { fest_cent: 9900 } } });
  assert.equal(r.q('[data-anfrage]').hidden, false);
  assert.equal(r.zeilen.length, 0);
});

// --- Kantenkacheln ----------------------------------------------------------------

function kachel(ziel, mass, { fzProduktOk = true } = {}) {
  const summe = { textContent: '', hidden: true };
  const k = {
    hidden: false, getAttribute: () => '0', setAttribute() {},
    querySelector: (s) => (s === '[data-kante-summe]' ? summe : null), classList: { add() {}, remove() {} },
  };
  const context = vm.createContext({
    URL, String, Number, parseInt,
    kd: { eigen: { 11: 'b1' }, kettel_cent: 19 },
    kantenListe: [{ art: 'ketteln', url: '/products/kettel', aktiv: false, inkl: false, formen: ['rechteck', 'rund', 'abgerundete-ecken'], mindest_cent: 0, max_l: 1000, v: { b1: [22, 79, null] }, ...ziel }],
    target: { id: 11, max_breite_cm: 400 }, art: 'paspelband', minCm: 50, rollenRichtung: '', M: globalThis.TPMass, kantenHinweis: null, servicePromille: 0, fzProduktOk,
    fmt: (n) => String(n), euro: (c) => c + ' Cent', q: () => null,
    root: { querySelectorAll: (s) => (s === '[data-kante]' ? [k] : []), querySelector: () => null },
    window: { location: { href: 'https://shop.example/products/paspel?variant=11' } },
  });
  vm.runInContext(slice(js, '    function kantenAktualisieren(mass, nurPreise) {', '    // Gueltiges Mass an den Befestigungs-Tipp'), context);
  context.kantenAktualisieren(mass);
  return summe.textContent;
}

test('Kantenkachel: Endpreis mit dem Zuschlag des Zielprodukts', () => {
  const rund = { f: 'rund', w: 200, l: 200 };
  assert.equal(kachel({}, rund), `${400 * 79 + 628 * 19} Cent`);
  assert.equal(kachel({ zuschlag: { rund_oval: { fest_cent: 4900 } } }, rund), `${400 * 79 + 628 * 19 + 4900} Cent`);
  // Prozent aus dem berechneten Variantenpreis.
  assert.equal(kachel({ zuschlag: { rund_oval: { prozent: 10 } }, v: { b1: [22, 71] } }, rund),
    `${400 * 71 + 628 * 19 + Math.floor(((400 * 71 + 628 * 19) * 10 + 50) / 100)} Cent`);
  // Eckradius aendert die Kante.
  assert.equal(kachel({}, { f: 'abgerundete-ecken', w: 200, l: 300, r: 30 }), `${600 * 79 + 948 * 19} Cent`);
});

test('Kantenkachel: ungueltige Regel oder fehlendes Serviceprodukt = Auf Anfrage', () => {
  const rund = { f: 'rund', w: 200, l: 200 };
  assert.equal(kachel({ zuschlag: { rund_oval: { fest_cent: -1 } } }, rund), 'Auf Anfrage');
  assert.equal(kachel({ zuschlag: { rund_oval: { fest_cent: 4900 } } }, rund, { fzProduktOk: false }), 'Auf Anfrage');
  assert.equal(kachel({ zuschlag: { rund_oval: { fest_cent: 4900 } } }, { f: 'rechteck', w: 200, l: 300 }, { fzProduktOk: false }), `${600 * 79 + 1000 * 19} Cent`);
});

test('Kantendaten: Regel je Zielprodukt, Variante nur [id, Preis]', async () => {
  const variante = (id, price, compare) => ({ id, price, compare_at_price: compare, available: true, metafields: { service: { einfassen: val('Verfügbar'), basisvariante: val({ id: 500 + id }) } } });
  const produkt = (id, art, extra = {}) => ({
    id, url: '/products/p' + id, available: true, vendor: 'Test', tags: [], variants: [variante(id, 71, 79)],
    metafields: { service: { einfassung: val(art), formen: val(['Rechteck', 'Rund']), ...extra } },
  });
  const a = produkt(1, 'Ketteln', { formzuschlag: val({ rund_oval: { fest_cent: 4900 } }) });
  const b = produkt(2, 'Paspelband');
  a.metafields.service.einfass_gruppe = val([a, b]);
  a.selected_or_first_available_variant = { metafields: { service: {} } };
  const html = await engine.parseAndRender(stripDocs(read('snippets/tp-einfass-kanten.liquid')), { product: a, bilder: {}, kettel_cent: 0 });
  const kanten = JSON.parse(html.match(/data-kanten-daten>([\s\S]*?)<\/script>/)[1]).kanten.filter(Boolean);
  assert.deepEqual(kanten.map((k) => k.zuschlag), [{ rund_oval: { fest_cent: 4900 } }, null]);
  // Kein Vergleichspreis mehr (Review PR 2419): der Zuschlag rechnet aus dem Preis.
  assert.deepEqual(kanten[0].v['501'], [1, 71]);
});

// w-581 Befund 1 (Entscheidung Inhaber 08.12.2026, Variante A): Die UVP-Ersparnis
// steht nur da, wenn kein Streichpreis daneben steht und UVP x Flaeche ueber dem
// Endpreis liegt. Sonst gilt allein der Streichpreis bzw. der Endpreis.
const uvpDaten = (d) => { d.varianten[0].price = 33; d.uvp_m2_cent = 4995; };

test('UVP-Zeile: ohne Streichpreis und UVP x Flaeche ueber dem Endpreis wird sie gezeigt', async () => {
  const r = await lauf({ form: 'rechteck', breite: 80, laenge: 150, kanteInkl: true, datenAendern: uvpDaten });
  assert.equal(r.q('[data-summe-alt]').hidden, true);
  assert.equal(r.q('[data-uvp-ersparnis]').hidden, false);
  assert.match(r.q('[data-uvp-ersparnis]').textContent, /sparen Sie 20,34/);
});

test('UVP-Zeile: neben einem sichtbaren Streichpreis entfaellt sie', async () => {
  const r = await lauf({ form: 'rechteck', breite: 200, laenge: 300, kanteInkl: true, datenAendern: (d) => { uvpDaten(d); d.varianten[0].compare_at_price = 40; } });
  assert.equal(r.q('[data-summe-alt]').hidden, false);
  assert.equal(r.q('[data-uvp-ersparnis]').hidden, true);
  assert.equal(r.q('[data-uvp-ersparnis]').textContent, '');
});

test('UVP-Zeile: liegt UVP x Flaeche unter dem Endpreis (Kettelung), entfaellt sie', async () => {
  // 200 x 300 cm: 6 m2 x 49,95 = 299,70 EUR; Ware 198 EUR + Kettelung ueber der UVP.
  const r = await lauf({ form: 'rechteck', breite: 200, laenge: 300, datenAendern: uvpDaten });
  const endpreis = Number(r.q('[data-summe]').textContent.replace(/[^\d,]/g, '').replace(',', '.'));
  assert.ok(endpreis > 299.7, `Endpreis ${endpreis} muss ueber der UVP-Summe liegen`);
  assert.equal(r.q('[data-uvp-ersparnis]').hidden, true);
});
