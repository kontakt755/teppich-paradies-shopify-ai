// Mindestbestelllaenge (custom.mindestlaenge_lfm): echte Liquid-Auswertung
// im Rollen-Rechner und in der Warenkorb-Gegenprobe.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const engine = new Liquid();
engine.registerFilter('divided_by', (a, b) => Number.isInteger(b) ? Math.floor(a / b) : a / b);

const rechner = (readFileSync(new URL('../../blocks/tp-rollware-rechner.liquid', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../../assets/tp-rollware-rechner.js', import.meta.url), 'utf8'));
const start = rechner.indexOf('{%- liquid\n  # Mindestbestelllaenge');
const end = rechner.indexOf('-%}', start) + 3;
assert.ok(start >= 0 && end > start);

async function minRechner(value) {
  const product = { metafields: { custom: { mindestlaenge_lfm: value === undefined ? {} : { value } } } };
  const out = await engine.parseAndRender(rechner.slice(start, end) + '{{ tp_rc_min_laenge_cm }}|{{ tp_rc_min_laenge_m }}', { product });
  return out.trim();
}

test('Rechner: Mindestlaenge in cm und lesbar in m', async () => {
  assert.equal(await minRechner(8), '800|8');
  assert.equal(await minRechner(5.5), '550|5,5');
  assert.equal(await minRechner(5.05), '505|5,05');
  // Ohne Metafeld oder unter 1 m gilt die bisherige Mindestlaenge 100 cm.
  assert.equal(await minRechner(undefined), '0|0');
  assert.equal(await minRechner(0.5), '0|0');
});

const snippet = readFileSync(new URL('../../snippets/tp-cart-mindestlaenge.liquid', import.meta.url), 'utf8');

async function cartZeile({ min = 8, qty, exact = true, rolle = 2, ihreBreite } = {}) {
  const line_item = {
    quantity: qty, url: '/products/x',
    properties: ihreBreite ? { 'Ihre Breite': ihreBreite } : {},
    variant: { metafields: { custom: { rollenbreite: { value: rolle } } } },
    product: { metafields: { custom: { mindestlaenge_lfm: { value: min }, preis_pro_001_qm: { value: exact } } } }
  };
  const out = await engine.parseAndRender(snippet.replace(/\{%-? doc -?%\}[\s\S]*?\{%-? enddoc -?%\}/, '').replace(/\{%-? stylesheet[\s\S]*endstylesheet -?%\}/, ''), { line_item });
  return out.includes('tp-cart-mindestlaenge');
}

test('Warenkorb: Hinweis nur unter der Mindestlaenge', async () => {
  // 200 cm x 800 cm = 16 m2 = 1600 Hundertstel
  assert.equal(await cartZeile({ qty: 1600 }), false);
  assert.equal(await cartZeile({ qty: 1000 }), true);
  // Volle m2: 16 m2 auf 2 m Rolle = 8 m
  assert.equal(await cartZeile({ qty: 16, exact: false }), false);
  assert.equal(await cartZeile({ qty: 10, exact: false }), true);
  // Raummass 150 cm breit x 8 m = 12 m2
  assert.equal(await cartZeile({ qty: 1200, ihreBreite: '150 cm' }), false);
  assert.equal(await cartZeile({ qty: 1199, ihreBreite: '150 cm' }), true);
  // Ohne Mindestlaenge nie
  assert.equal(await cartZeile({ qty: 1, min: 0 }), false);
});

test('Rechner: Mindestlaenge ueber der Maximallaenge (Restbestand) gilt nicht', async () => {
  const maxStart = rechner.indexOf('{%- liquid\n  assign tp_rc_max_laenge_cm');
  const maxEnd = rechner.indexOf('-%}', maxStart) + 3;
  const render = (min, maxCm) => engine.parseAndRender(
    rechner.slice(start, end) + rechner.slice(maxStart, maxEnd) + '{{ tp_rc_min_laenge_cm }}',
    { product: { metafields: { custom: { mindestlaenge_lfm: { value: min }, max_roll_laenge_cm: { value: maxCm } } } } });
  assert.equal((await render(8, 600)).trim(), '0');
  assert.equal((await render(8, 2000)).trim(), '800');
});

// Klick-Pfad mit den echten Funktionen aus dem Block (vm, wie
// tp-rollware-fussleiste-validierung): 5 m Eingabe -> 8 m im Request.
import vm from 'node:vm';
import { createRequire } from 'node:module';
createRequire(import.meta.url)('../../assets/tp-rollware-art.js');

function slice(a, b) {
  const s = rechner.indexOf(a);
  const e = rechner.indexOf(b, s);
  assert.ok(s >= 0 && e > s, 'Funktionsgrenzen nicht gefunden: ' + a);
  return rechner.slice(s, e);
}

let letzterHint;
async function klick(eingabe, minCm, breiteCm = 200, antwort = { ok: true, json: async () => ({}) }) {
  const requests = [];
  const listeners = {};
  const cta = { addEventListener: (t, f) => { listeners[t] = f; }, setAttribute() {}, removeAttribute() {}, classList: { add() {}, remove() {}, toggle() {} } };
  const context = vm.createContext({
    serviceFor: (v) => ({ wunschmass: !v || v.wunschmass !== false }), findVariant: () => context.target, root: { querySelectorAll: () => [] },
    ART: globalThis.TPRollwareArt, einheitAktiv: 'cm', MIN_BESTELL_CM: minCm, MAX_LENGTH_CM: 5000,
    lengthInput: { value: eingabe }, wunschInput: null, widthSeg: {},
    fmt: (n) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    selectedWidth: () => breiteCm, artMode: () => 'meter', cmExact: false, bahnenAktiv: () => null,
    target: { id: 1, price: 3249, available: true }, data: {}, farbBreiten: [breiteCm],
    updateExtras: () => ({ items: [], rows: [], sum: 0 }),
    inFlight: false, cta, ctaHint: { hidden: true, textContent: '', getAttribute: () => '03301 5733720' }, cartLink: { hidden: true, setAttribute() {} }, errMin: { hidden: true }, errMax: null,
    clearInvalid() {}, markInvalid() {}, zeigeFehlerfeld() {}, calculate() {}, setTimeout() {},
    // Doppeltes-Mass-Pruefung (#20) hat ihren eigenen Test; hier leerer Korb.
    doppeltFreigabe: '', massSignatur: () => '', liegtSchonImKorb: async () => false,
    document: { dispatchEvent() {}, querySelector: () => null }, CustomEvent: class {},
    fetch: async (url, options) => { requests.push(JSON.parse(options.body)); return antwort; },
  });
  letzterHint = context.ctaHint;
  vm.runInContext(slice('  function getEffectiveLengthCm() {', '\n  var SVG_NS'), context);
  vm.runInContext(slice('  function fehlendesFeld() {', '\n  var target ='), context);
  vm.runInContext(slice("  cta.addEventListener('click', function () {", '\n\n  // Eine direkt geoeffnete Varianten-URL'), context);
  listeners.click();
  await new Promise((r) => setImmediate(r));
  return requests[0];
}

test('Klick: kuerzere Laenge geht angehoben und mit Vermerk in den Warenkorb', async () => {
  const r = await klick('500', 800);
  assert.equal(r.quantity, 16); // 200 cm x 800 cm = 16 m2
  assert.equal(r.properties['Gewünschte Länge'], '800 cm');
  assert.equal(r.properties['Mindestbestellmenge'], '8 m (eingegeben 5 m)');
});

test('Klick: Laenge ab Mindestlaenge und Produkte ohne Mindestlaenge unveraendert', async () => {
  const lang = await klick('950', 800);
  assert.equal(lang.quantity, 19);
  assert.equal(lang.properties['Mindestbestellmenge'], undefined);
  const ohne = await klick('500', 0);
  assert.equal(ohne.quantity, 10);
  assert.equal(ohne.properties['Gewünschte Länge'], '500 cm');
  assert.equal(ohne.properties['Mindestbestellmenge'], undefined);
});

test('20 m Restrolle gehen mit 80 bzw. 100 m2-Einheiten in den Request, kein Theme-Limit von 50', async () => {
  for (const [breite, menge] of [[400, 80], [500, 100]]) {
    const r = await klick('2000', 0, breite);
    assert.equal(r.quantity, menge);
    assert.equal(r.properties['Rollenbreite'], `${breite} cm`);
    assert.equal(r.properties['Gewünschte Länge'], '2000 cm');
  }
});

test('Shopify lehnt ab (422): Grund und Telefonnummer stehen unter dem Knopf', async () => {
  const grund = 'Sie können nur 50 Artikel in den Warenkorb legen.';
  await klick('2000', 0, 400, { ok: false, status: 422, json: async () => ({ status: 422, description: grund }) });
  await new Promise((r) => setImmediate(r));
  assert.equal(letzterHint.hidden, false);
  assert.match(letzterHint.textContent, /nur 50 Artikel/);
  assert.match(letzterHint.textContent, /03301 5733720/);
});

test('429 (zu viele Anfragen): kein Grund, Knopf bleibt bei erneut versuchen', async () => {
  await klick('2000', 0, 400, { ok: false, status: 429, json: async () => ({ status: 429, description: 'Too many requests' }) });
  await new Promise((r) => setImmediate(r));
  assert.equal(letzterHint.hidden, true);
});
