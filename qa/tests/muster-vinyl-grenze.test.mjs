// Vinyl-Muster: kostenlos, aber hoechstens 2 je Bestellung (Inhaber 02.11.2026).
// Durchgesetzt im Musterkonfigurator (assets/tp-sample-checkout-core.js +
// tp-sample-checkout.js), sichtbar gemacht auf der Produktseite
// (snippets/tp-muster-grenze, blocks/tp-muster-cta, blocks/tp-rollware-rechner).
// Teppichboden und alle anderen Muster: unveraendert die Gesamtgrenze 2.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const coreSource = read('assets/tp-sample-checkout-core.js');
const checkoutSource = read('assets/tp-sample-checkout.js');

function ladeCore({ bonus = false } = {}) {
  const window = { TPMusterBonus: bonus };
  vm.runInNewContext(coreSource, { window });
  return window.TPSampleCheckoutCore;
}

const muster = (id, gruppe, quantity = 1) => ({
  quantity,
  properties: gruppe ? { _Muster_ID: id, _Muster_Gruppe: gruppe } : { _Muster_ID: id },
});
const KLICK = { handle: 'eiche-klick', id: 1, title: 'Eiche Klick', type: 'Klickvinyl', tags: [] };
const TEPPICH = { handle: 'velours', id: 2, title: 'Velours', type: 'Teppichboden', tags: [] };

test('Vinyl erkennt Klick-, Klebe- und Rollenvinyl, nicht Teppichboden oder Linoleum', () => {
  const core = ladeCore();
  for (const type of ['Klickvinyl', 'Klebevinyl', 'Vinyl von der Rolle', ' klickvinyl ']) {
    assert.equal(core.isVinyl({ type }), true, type);
  }
  for (const type of ['Teppichboden', 'Linoleumboden', 'Laminat', 'Musterservice', '']) {
    assert.equal(core.isVinyl({ type }), false, type);
  }
});

test('Typliste und Grenze stehen in JS und Liquid gleich', () => {
  const js = coreSource.match(/VINYL_TYPES = \[([^\]]+)\]/)[1].match(/'([^']+)'/g).map((t) => t.slice(1, -1)).sort();
  const liquid = read('snippets/tp-muster-grenze.liquid').match(/if tpmg_typ == [^\n]+/)[0].match(/'([^']+)'/g).map((t) => t.slice(1, -1)).sort();
  assert.deepEqual(liquid, js);
  assert.match(coreSource, /VINYL_MAX = 2;/);
  assert.match(read('snippets/tp-muster-grenze.liquid'), /tpmg_anzahl >= 2/);
});

test('Warenkorbzeilen fuer Vinyl tragen _Muster_Gruppe, andere nicht', () => {
  const core = ladeCore();
  const args = (product) => ({ product, colors: [{ value: 'Eiche', variantId: 11, exactImage: '' }], sampleVariantId: 900, origin: 'https://shop.example' });
  assert.equal(core.buildCartItems(args(KLICK))[0].properties._Muster_Gruppe, 'vinyl');
  assert.equal(core.buildCartItems(args({ ...KLICK, type: 'Vinyl von der Rolle' }))[0].properties._Muster_Gruppe, 'vinyl');
  assert.equal('_Muster_Gruppe' in core.buildCartItems(args(TEPPICH))[0].properties, false);
});

test('Grenze 2: bei reinen Vinyl-Mustern zaehlt die Vinyl-Grenze, sonst die Gesamtgrenze', () => {
  const core = ladeCore();
  const state = core.getSampleState({ items: [muster('a', 'vinyl'), muster('b', 'vinyl')] });
  assert.equal(state.count, 2);
  assert.equal(state.vinylCount, 2);
  const limit = core.getLimit(KLICK, state);
  assert.deepEqual([limit.max, limit.inCart, limit.remaining, limit.word], [2, 2, 0, 'Vinyl-Muster']);
  const t = core.getLimit(TEPPICH, state);
  assert.deepEqual([t.max, t.remaining, t.word], [2, 0, 'Muster']);
});

test('Gemischter Warenkorb: die Gesamtgrenze bindet zuerst', () => {
  const core = ladeCore();
  const state = core.getSampleState({ items: [muster('t1'), muster('v1', 'vinyl')] });
  const limit = core.getLimit(KLICK, state);
  assert.deepEqual([limit.max, limit.inCart, limit.remaining, limit.word], [2, 2, 0, 'Muster']);
});

test('Kein Bonus mehr: weder Abonnenten-Kennung noch alter Mail-Link erhoehen die Grenze', () => {
  assert.equal(ladeCore({ bonus: true }).MAX_SAMPLES, 2);
  assert.doesNotMatch(coreSource, /muster-bonus|TPMusterBonus|HAS_BONUS/);
});

test('Meldung nennt bei Vinyl die Vinyl-Grenze, sonst wie bisher', () => {
  const core = ladeCore();
  assert.equal(core.getSelectionStatus(2, 0, 2, 'Vinyl-Muster').message,
    '2 von 2 Vinyl-Mustern im Warenkorb. Entfernen Sie dort zuerst ein Vinyl-Muster, um ein anderes auszuwählen.');
  assert.equal(core.getSelectionStatus(0, 1, 2, 'Vinyl-Muster').message, '1 von 2 Vinyl-Mustern insgesamt ausgewählt · noch 1 weiteres möglich');
  assert.equal(core.getSelectionStatus(0, 0).message, '0 von 2 Mustern ausgewählt');
  assert.equal(core.getSelectionStatus(1, 0).message, '1 von 2 Mustern im Warenkorb · noch 1 weiteres möglich');
});

// --- Liquid: Snippet und Knopf auf der Produktseite ---

const liquid = new Liquid({ root: new URL('../../snippets/', import.meta.url).pathname, extname: '.liquid' });
// Shopify-Tag {% doc %} kennt liquidjs nicht (tp-color-label-mapping beginnt damit)
liquid.registerTag('doc', { parse(t, ts) { while (ts.length && ts.shift().name !== 'enddoc') {} }, render() { return ''; } });
liquid.registerTag('stylesheet', { parse(t, ts) { while (ts.length && ts.shift().name !== 'endstylesheet') {} }, render() { return ''; } });
const grenzeSource = read('snippets/tp-muster-grenze.liquid').replace(/\{%-? doc -?%\}[\s\S]*?\{%-? enddoc -?%\}/, '');

const grenze = async (type, items) => (await liquid.parseAndRender(grenzeSource, { product: { type }, cart: { items } })).trim();

test('tp-muster-grenze: voll ab 2 Vinyl-Mustern, sonst vinyl; andere Belaege ohne Ausgabe', async () => {
  const drei = [muster('a', 'vinyl'), muster('b', 'vinyl')];
  assert.equal(await grenze('Klickvinyl', drei), 'voll');
  assert.equal(await grenze('Vinyl von der Rolle', drei), 'voll');
  assert.equal(await grenze('Klebevinyl', drei.slice(0, 1)), 'vinyl');
  assert.equal(await grenze('Klebevinyl', [muster('t1'), muster('t2'), muster('t3')]), 'vinyl', 'Teppichmuster zaehlen nicht zur Vinyl-Grenze');
  assert.equal(await grenze('Klickvinyl', []), 'vinyl');
  assert.equal(await grenze('Teppichboden', drei), '');
  assert.equal(await grenze('Linoleumboden', drei), '');
});

const block = read('blocks/tp-muster-cta.liquid')
  .replace(/\{% doc %\}[\s\S]*?\{% enddoc %\}/, '')
  .replace(/\{% schema %\}[\s\S]*?\{% endschema %\}/, '')
  .replace(/\{% stylesheet %\}[\s\S]*?\{% endstylesheet %\}/, '')
  .replace("render 'tp-musteroption', product: product", 'echo tp_test_url')
  .replace("render 'tp-muster-grenze', product: product", 'echo tp_test_grenze')
  .replace("render 'tp-muster-hinweis', kontext: 'produkt'", "echo ''")
  .replace("render 'tp-muster-lager', product: product", "echo ''");

const cta = (tp_test_grenze) => liquid.parseAndRender(block, {
  product: { template_suffix: '', title: 'Eiche Klick', type: 'Klickvinyl', handle: 'eiche-klick', tags: [] },
  tp_test_url: '/pages/muster?produkt=eiche-klick',
  tp_test_grenze,
  routes: { cart_url: '/cart' },
  block: { id: 'tp_muster_cta_1', shopify_attributes: '', settings: { label: 'Kostenloses Muster anfragen', hinweis: 'Bis zu 2 Farben, versandkostenfrei' } },
});

const offenerLink = /<a class="tp-muster-cta__link-[^"]+" href="\/pages\/muster\?produkt=eiche-klick"([^>]*)>/;
const vollKnopf = /<button class="[^"]*tp-muster-cta-voll"[^>]*disabled[^>]*>/;

test('Produktseite: Vinyl unter der Grenze zeigt den Hinweis statt "Bis zu 2 Farben"', async () => {
  const html = await cta('vinyl');
  assert.doesNotMatch(html.match(offenerLink)[1], /hidden/);
  assert.match(html, /Höchstens 2 Vinyl-Muster je Bestellung/);
  assert.doesNotMatch(html, /Bis zu 2 Farben/);
  assert.match(html.match(vollKnopf)[0], /hidden/, 'deaktivierter Knopf liegt verborgen bereit');
  assert.match(html, /data-tp-muster-grenze="vinyl"/);
  assert.match(html, /tp-muster-grenze\.js/);
});

test('Produktseite: bei 2 Vinyl-Mustern ist der Knopf deaktiviert und erklaert', async () => {
  const html = await cta('voll');
  assert.doesNotMatch(html.match(vollKnopf)[0], /hidden/);
  assert.match(html.match(offenerLink)[1], /hidden/, 'Link zum Konfigurator verborgen');
  // Nach cart:update wird der Link wieder sichtbar - dann mit Vinyl-Hinweis, nicht "Bis zu 2 Farben"
  assert.match(html, /Höchstens 2 Vinyl-Muster je Bestellung/);
  assert.doesNotMatch(html, /Bis zu 2 Farben/);
  assert.match(html, /<p class="tp-muster-cta-grenze"[^>]*data-tp-mg-voll>\s*2 von 2 Vinyl-Mustern im Warenkorb/);
  assert.match(html, /href="\/cart"/);
});

test('Produktseite: Teppichboden unveraendert', async () => {
  const html = await cta('');
  // Der Satz darunter (tp-muster-satz) nennt Anzahl und "versandkostenfrei" schon - keine zweite, fast gleiche Hinweiszeile
  assert.match(html, /Bis zu zwei Muster je Bestellung kostenlos, versandkostenfrei/);
  assert.doesNotMatch(html, /Bis zu 2 Farben/);
  assert.doesNotMatch(html, /Vinyl-Muster|data-tp-m|<button|tp-muster-grenze\.js/);
});

test('Rollenrechner: Musterknopf nutzt dieselbe Grenze', () => {
  const s = (read('blocks/tp-rollware-rechner.liquid') + '\n' + read('assets/tp-rollware-rechner.js'));
  assert.match(s, /render 'tp-muster-grenze', product: product/);
  assert.match(s, /<button class="tp-rwc-muster" type="button" disabled[^>]*data-tp-mg-voll\{% unless tp_rc_muster_grenze == 'voll' %\} hidden/);
  assert.match(s, /data-tp-mg-offen\{% endif %\}\{% if tp_rc_muster_grenze == 'voll' %\} hidden/);
});

test('Die Zahl 2 steht in allen Vinyl-Texten gleich wie VINYL_MAX', () => {
  const max = Number(coreSource.match(/VINYL_MAX = (\d+);/)[1]);
  const dateien = ['blocks/tp-muster-cta.liquid', 'blocks/tp-rollware-rechner.liquid', 'sections/tp-sample-checkout.liquid', 'assets/tp-muster-grenze.js', 'snippets/tp-muster-grenze.liquid'];
  let treffer = 0;
  for (const datei of dateien) {
    const text = read(datei);
    for (const m of text.matchAll(/(\d+) von (\d+) Vinyl-Mustern|(?:höchstens|Höchstens) (\d+)(?: kostenlose)? Vinyl-Muster|höchstens (\d+) je Bestellung|VINYL_MAX = (\d+)|tpmg_anzahl >= (\d+)/g)) {
      for (const zahl of m.slice(1).filter(Boolean)) { assert.equal(Number(zahl), max, `${datei}: ${m[0]}`); treffer += 1; }
    }
  }
  assert.ok(treffer >= 8, `zu wenige Fundstellen (${treffer})`);
});

test('tp-muster-grenze.js schaltet nach einer Warenkorb-Aenderung um', async () => {
  const el = (attr) => ({ hidden: false, attr });
  const offen = [el('offen'), el('offen')];
  const voll = [el('voll'), el('voll')];
  const box = {
    attrs: { 'data-tp-muster-grenze': 'voll' },
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelectorAll: (sel) => (sel === '[data-tp-mg-offen]' ? offen : voll),
  };
  const listeners = {};
  const document = {
    querySelector: () => box,
    querySelectorAll: () => [box],
    addEventListener: (t, fn) => { listeners[t] = fn; },
  };
  const window = { addEventListener() {} };
  vm.runInNewContext(read('assets/tp-muster-grenze.js'), { window, document, fetch: async () => ({ ok: false }), Promise });
  // Drawer entfernt ein Vinyl-Muster: 1 von 2 -> Link wieder da
  listeners['cart:update']({ detail: { resource: { item_count: 2, items: [muster('a', 'vinyl'), muster('t')] } } });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([offen.every((e) => !e.hidden), voll.every((e) => e.hidden), box.attrs['data-tp-muster-grenze']], [true, true, 'vinyl']);
  // wieder 2 Vinyl-Muster -> Knopf deaktiviert sichtbar
  listeners['cart:update']({ detail: { resource: { item_count: 2, items: [muster('a', 'vinyl'), muster('b', 'vinyl')] } } });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([offen.every((e) => e.hidden), voll.every((e) => !e.hidden), box.attrs['data-tp-muster-grenze']], [true, true, 'voll']);
});

test('tp-muster-grenze.js: Antwort von /cart/add.js mit items (nur neue Zeilen) zaehlt nicht als Warenkorb', async () => {
  const el = () => ({ hidden: false });
  const offen = [el()];
  const voll = [el()];
  const box = {
    attrs: { 'data-tp-muster-grenze': 'voll' },
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelectorAll: (sel) => (sel === '[data-tp-mg-offen]' ? offen : voll),
  };
  offen[0].hidden = true;
  const listeners = {};
  const document = {
    querySelector: () => box,
    querySelectorAll: () => [box],
    addEventListener: (t, fn) => { listeners[t] = fn; },
  };
  const geladen = [];
  const ganzerKorb = { item_count: 4, items: [muster('a', 'vinyl'), muster('b', 'vinyl'), { quantity: 2, properties: {} }] };
  const fetch = async (url) => { geladen.push(url); return { ok: true, json: async () => ganzerKorb }; };
  vm.runInNewContext(read('assets/tp-muster-grenze.js'), { window: { addEventListener() {} }, document, fetch, Promise });
  // Belag und Fussleiste zusammen in den Warenkorb: Antwort enthaelt nur diese Zeilen, ohne item_count.
  listeners['cart:update']({ detail: { resource: { items: [{ quantity: 4, properties: {} }, { quantity: 1, properties: {} }] } } });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(geladen, ['/cart.js'], 'ganzer Warenkorb wird nachgeladen');
  assert.deepEqual([offen[0].hidden, voll[0].hidden, box.attrs['data-tp-muster-grenze']], [true, false, 'voll']);
});

test('tp-muster-grenze.js: verspaeteter /cart.js-Abruf ueberschreibt die neuere Aenderung nicht', async () => {
  const offen = [{ hidden: false }];
  const voll = [{ hidden: true }];
  const box = { setAttribute() {}, querySelectorAll: (sel) => (sel === '[data-tp-mg-offen]' ? offen : voll) };
  const listeners = {};
  const document = { querySelector: () => box, querySelectorAll: () => [box], addEventListener: (t, fn) => { listeners[t] = fn; } };
  let antworten;
  const fetch = () => new Promise((r) => { antworten = r; });
  vm.runInNewContext(read('assets/tp-muster-grenze.js'), { window: { addEventListener() {} }, document, fetch, Promise });
  listeners['cart:update']({ detail: {} }); // laedt /cart.js, Antwort haengt
  listeners['cart:update']({ detail: { resource: { item_count: 2, items: [muster('a', 'vinyl'), muster('b', 'vinyl')] } } });
  await new Promise((r) => setImmediate(r));
  antworten({ ok: true, json: async () => ({ item_count: 1, items: [muster('a', 'vinyl')] }) });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([offen[0].hidden, voll[0].hidden], [true, false]);
});

// --- Ablauf im Konfigurator: 3 Vinyl-Muster liegen schon im Warenkorb ---

class El {
  constructor(tag = 'div') {
    this.tagName = tag; this.children = []; this.attrs = {}; this.listeners = {};
    this.hidden = false; this.disabled = false; this.checked = false; this.textContent = '';
    this.classList = { toggle() {} };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  dispatch(type) { (this.listeners[type] || []).forEach((fn) => fn({ target: this })); }
  click() {
    if (this.type === 'checkbox') { if (this.disabled) return; this.checked = !this.checked; this.dispatch('change'); } else this.dispatch('click');
  }
  scrollIntoView() {}
  passt(sel) {
    if (sel === '[data-sample-color]') return 'data-sample-color' in this.attrs;
    if (sel === 'input[type="checkbox"]') return this.tagName === 'input' && this.type === 'checkbox';
    return false;
  }
  querySelectorAll(sel) {
    const out = [];
    const lauf = (el) => el.children.forEach((c) => { if (c.passt(sel)) out.push(c); lauf(c); });
    lauf(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

async function konfigurator({ product, cartItems, cartNachher = null, bonus = false, sofort = null }) {
  const requests = [];
  let cartAbrufe = 0;
  async function fetch(url, options = {}) {
    requests.push({ url, body: options.body ? JSON.parse(options.body) : null });
    if (url === '/cart/add.js') return { ok: true, json: async () => ({}) };
    if (url === '/cart.js') {
      cartAbrufe += 1;
      const items = cartAbrufe > 1 && cartNachher ? cartNachher : cartItems;
      return { ok: true, json: async () => ({ items }) };
    }
    const daten = { [`/products/${product.handle}.js`]: product, '/products/kostenloses-muster.js': { variants: [{ id: 900, available: true }] } }[url];
    return { ok: Boolean(daten), json: async () => daten, text: async () => '' };
  }
  const benannt = new Map();
  const rootEl = new El('section');
  rootEl.querySelector = (sel) => { if (!benannt.has(sel)) benannt.set(sel, new El()); return benannt.get(sel); };
  rootEl.querySelectorAll = () => [];
  const window = { TPMusterBonus: bonus, location: { search: `?produkt=${product.handle}`, origin: 'https://shop.example', href: '' }, localStorage: { getItem: () => null, setItem() {} } };
  // sofort: SKUs im Musterlager (snippets/tp-muster-sofort), frisch gestempelt
  const sofortEl = sofort ? { textContent: JSON.stringify({ skus: sofort, stand: new Date().toISOString() }) } : null;
  const document = { querySelector: (sel) => (sel === '[data-tp-sample-checkout]' ? rootEl : sel === 'script[data-tp-muster-sofort]' ? sofortEl : null), createElement: (tag) => new El(tag) };
  const context = vm.createContext({ window, document, fetch, URLSearchParams, Set, Promise, Date });
  vm.runInContext(coreSource, context);
  vm.runInContext(checkoutSource, context);
  const ticks = async () => { for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r)); };
  await ticks();
  return { rootEl, requests, ticks, el: (sel) => rootEl.querySelector(sel) };
}

const ROLLE = {
  handle: 'eiche-rolle', id: 5, title: 'Eiche Vinylboden von der Rolle', type: 'Vinyl von der Rolle', tags: [], featured_image: '',
  options: [{ name: 'Breite', position: 1 }],
  variants: [{ id: 51, option1: '200 cm', title: '200 cm', available: true }],
};

test('Konfigurator: Vinyl-Rolle mit 2 Vinyl-Mustern im Warenkorb - Auswahl gesperrt, Grenze erklaert', async () => {
  const k = await konfigurator({ product: ROLLE, cartItems: [muster('a', 'vinyl'), muster('b', 'vinyl')] });
  const karte = k.el('[data-sample-grid]').querySelector('[data-sample-color]');
  assert.equal(karte.querySelector('input[type="checkbox"]').disabled, true);
  assert.match(k.el('[data-sample-count]').textContent, /2 von 2 Vinyl-Mustern im Warenkorb/);
  assert.equal(k.el('[data-sample-vinyl]').hidden, false, 'Vinyl-Hinweis sichtbar');
});

test('Konfigurator: Vinyl-Rolle unter der Grenze - Muster mit _Muster_Gruppe in den Warenkorb', async () => {
  const k = await konfigurator({ product: ROLLE, cartItems: [muster('a', 'vinyl')] });
  const karte = k.el('[data-sample-grid]').querySelector('[data-sample-color]');
  // Einziges Dekor ist vorausgewaehlt (Fehleranalyse 13.10.), kein eigener Klick noetig
  assert.equal(karte.querySelector('input[type="checkbox"]').checked, true, 'einziges Dekor vorausgewaehlt');
  k.el('[data-sample-submit]').dispatch('click');
  await k.ticks();
  const add = k.requests.find((r) => r.url === '/cart/add.js');
  assert.ok(add, 'hinzugefuegt');
  assert.equal(add.body.items.length, 1);
  assert.equal(add.body.items[0].id, 900, 'ohne eigenes Musterprodukt: Sammelprodukt');
  assert.equal(add.body.items[0].properties._Muster_Gruppe, 'vinyl');
  assert.equal(add.body.items[0].properties.Produkt, 'Eiche Vinylboden von der Rolle');
});

test('Konfigurator: in einem zweiten Tab kamen Vinyl-Muster dazu - nichts wird hinzugefuegt', async () => {
  const k = await konfigurator({
    product: ROLLE,
    cartItems: [muster('a', 'vinyl')],
    cartNachher: [muster('a', 'vinyl'), muster('b', 'vinyl')],
  });
  assert.equal(k.el('[data-sample-grid]').querySelector('[data-sample-color]').querySelector('input[type="checkbox"]').checked, true);
  k.el('[data-sample-submit]').dispatch('click');
  await k.ticks();
  assert.equal(k.requests.some((r) => r.url === '/cart/add.js'), false);
  assert.match(k.el('[data-sample-error]').textContent, /höchstens 2 Vinyl-Muster/);
});

test('Konfigurator: mehrere Farben ohne ?farbe= - nichts vorausgewaehlt', async () => {
  const zwei = { ...ROLLE, options: [{ name: 'Farbe', position: 1 }], variants: [
    { id: 61, option1: 'Grau', title: 'Grau', available: true },
    { id: 62, option1: 'Sand', title: 'Sand', available: true },
  ] };
  const k = await konfigurator({ product: zwei, cartItems: [] });
  const boxen = k.el('[data-sample-grid]').querySelectorAll('input[type="checkbox"]');
  assert.equal(boxen.length, 2);
  assert.equal(boxen.some((b) => b.checked), false);
});

// --- Lager-Bonus (Inhaber 11.11.2026, w-325): 3. Muster nur als "Muster auf Lager" ---

const VELOURS = { ...TEPPICH, featured_image: '', options: [{ name: 'Farbe', position: 1 }], variants: [
  { id: 71, option1: 'Grau', title: 'Grau', available: true, sku: 'VEL4_101' },
  { id: 72, option1: 'Beige', title: 'Beige', available: true, sku: 'VEL4_102' },
  { id: 73, option1: 'Rot', title: 'Rot', available: true, sku: 'VEL4_103' },
] };
const boxenVon = (k) => k.el('[data-sample-grid]').querySelectorAll('input[type="checkbox"]');

test('Konfigurator: 2 normale Muster gewaehlt - das 3. geht nur als Muster auf Lager und traegt _Muster_Lager', async () => {
  const k = await konfigurator({ product: VELOURS, cartItems: [], sofort: ['VEL4_101'] });
  const [grau, beige, rot] = boxenVon(k);
  assert.match(k.el('[data-sample-count]').textContent, /^0 von 2 Mustern ausgewählt · zusätzlich 1 „Muster auf Lager“ möglich$/);
  beige.click(); rot.click();
  assert.equal(grau.disabled, false, 'Lagermuster bleibt waehlbar');
  assert.match(k.el('[data-sample-count]').textContent, /2 von 2 Mustern ausgewählt · 1 weiteres möglich, wenn es ein „Muster auf Lager“ ist/);
  grau.click();
  assert.equal(grau.checked, true);
  assert.match(k.el('[data-sample-count]').textContent, /^3 von 3 Mustern ausgewählt\./);
  k.el('[data-sample-submit]').dispatch('click');
  await k.ticks();
  const items = k.requests.find((r) => r.url === '/cart/add.js').body.items;
  assert.deepEqual(items.map((i) => i.properties._Muster_Lager), ['1', undefined, undefined]);
});

test('Konfigurator: ohne Lagermuster bleibt es bei 2 - auch wenn 2 normale schon im Warenkorb liegen', async () => {
  const ohne = await konfigurator({ product: VELOURS, cartItems: [] });
  const [grau, beige, rot] = boxenVon(ohne);
  beige.click(); rot.click();
  assert.equal(grau.disabled, true);
  assert.match(ohne.el('[data-sample-count]').textContent, /^2 von 2 Mustern ausgewählt\. Wählen Sie eine Farbe ab/);

  const voll = await konfigurator({ product: VELOURS, cartItems: [muster('x'), muster('y')], sofort: ['VEL4_101'] });
  assert.deepEqual(boxenVon(voll).map((b) => b.disabled), [false, true, true], 'nur das Lagermuster ist noch frei');
  const drei = await konfigurator({ product: VELOURS, cartItems: [muster('x'), muster('y'), { quantity: 1, properties: { _Muster_ID: 'z', _Muster_Lager: '1' } }], sofort: ['VEL4_101'] });
  assert.deepEqual(boxenVon(drei).map((b) => b.disabled), [true, true, true], 'hoechstens 1 zusaetzliches');
});

test('Konfigurator: zweiter Tab hat das Lagermuster aus dem Warenkorb genommen und 2 normale gelegt - nichts wird hinzugefuegt', async () => {
  const lager = { quantity: 1, properties: { _Muster_ID: 'z', _Muster_Lager: '1' } };
  const k = await konfigurator({ product: VELOURS, cartItems: [lager], cartNachher: [muster('x'), muster('y')] });
  const [, beige, rot] = boxenVon(k);
  beige.click(); rot.click();
  assert.equal(rot.checked, true, 'mit Lagermuster im Warenkorb sind 2 weitere moeglich');
  k.el('[data-sample-submit]').dispatch('click');
  await k.ticks();
  assert.equal(k.requests.some((r) => r.url === '/cart/add.js'), false);
  assert.match(k.el('[data-sample-error]').textContent, /höchstens 2 Muster/);
});

test('Grenzlogik: 2 normal, 3 mit Lagermuster, kein 3. ohne, Vinyl unveraendert', () => {
  const core = ladeCore();
  const lager = { sampleSofort: true };
  const normal = { sampleSofort: false };
  const leer = core.getSampleState({ items: [] });
  const rest = (produkt, state, auswahl) => core.getLimit(produkt, state, auswahl).remaining;
  assert.equal(rest(TEPPICH, leer), 2);
  assert.equal(rest(TEPPICH, leer, [normal, normal, normal]), 2, 'kein 3. ohne Lagermuster');
  assert.equal(rest(TEPPICH, leer, [normal, normal, lager]), 3);
  assert.equal(rest(TEPPICH, leer, [lager, lager, lager, lager]), 3, 'nur 1 zusaetzliches, auch bei lauter Lagermustern');
  const imKorb = core.getSampleState({ items: [muster('a'), { quantity: 1, properties: { _Muster_ID: 'b', _Muster_Lager: '1' } }] });
  assert.deepEqual([imKorb.count, imKorb.lagerCount, rest(TEPPICH, imKorb)], [2, 1, 1], 'Lagermuster im Warenkorb gibt den Platz frei');
  // Vinyl: hoechstens 2 Vinyl-Muster, auch wenn es Lagermuster sind
  const v = core.getLimit(KLICK, leer, [lager, lager]);
  assert.deepEqual([v.max, v.remaining, v.word], [2, 2, 'Vinyl-Muster']);
  const zweiVinyl = core.getSampleState({ items: [muster('a', 'vinyl'), muster('b', 'vinyl')] });
  assert.equal(rest(KLICK, zweiVinyl, [lager]), 0);
  assert.equal(rest(TEPPICH, zweiVinyl, [lager]), 1, 'Teppich-Lagermuster als 3. neben 2 Vinyl-Mustern');
  // 2 Teppichmuster im Warenkorb: ein Vinyl-Lagermuster darf das 3. sein
  const zweiTeppich = core.getSampleState({ items: [muster('a'), muster('b')] });
  assert.deepEqual([rest(KLICK, zweiTeppich, [lager]), rest(KLICK, zweiTeppich, [normal])], [1, 0]);
});

// --- Rollenrechner: Beschriftung des Musterknopfs ---
// Vinyl von der Rolle hat oft nur die Option "Breite"; der Knopf hiess dann
// "Kostenloses Muster in 200 cm". Farbe ist die erste Option ausser Breite,
// sonst der Tag "farbe: ...".
const rechner = (read('blocks/tp-rollware-rechner.liquid') + '\n' + read('assets/tp-rollware-rechner.js'));
const rcStart = rechner.indexOf("{%- liquid\n    capture tp_rc_muster_url");
const rcLiquid = rechner.slice(rcStart, rechner.indexOf('-%}', rcStart) + 3)
  .replace("render 'tp-musteroption', product: product", 'echo tp_test_url')
  .replace("render 'tp-muster-grenze', product: product", "echo ''");

async function rcKnopf(product, url = '/pages/muster?produkt=x') {
  const out = await liquid.parseAndRender(rcLiquid + '{{ tp_rc_muster_text }}|{{ tp_rc_muster_url }}', {
    product, block: { settings: { muster_label: 'Kostenloses Muster in {farbe}' } }, tp_test_url: url,
  });
  return out.trim();
}

test('Rollenrechner: Musterknopf nennt die Farbe, nicht die Breite', async () => {
  assert.ok(rcStart > 0, 'Liquid-Block im Rechner nicht gefunden');
  const nurBreite = { options_with_values: [{ name: 'Breite' }], selected_or_first_available_variant: { options: ['200 cm'] }, tags: ['art: vinyl', 'farbe: eiche grau'] };
  assert.equal(await rcKnopf(nurBreite), 'Kostenloses Muster in Eiche grau|/pages/muster?produkt=x&farbe=Eiche+grau');
  const breiteFarbe = { options_with_values: [{ name: 'Breite' }, { name: 'Farbe' }], selected_or_first_available_variant: { options: ['300 cm', 'Eiche Beige'] }, tags: [] };
  assert.match(await rcKnopf(breiteFarbe), /^Kostenloses Muster in Eiche Beige\|/);
  const farbeBreite = { options_with_values: [{ name: 'Farbe' }, { name: 'Breite' }], selected_or_first_available_variant: { options: ['Grau Anthrazit', '200 cm'] }, tags: [] };
  assert.match(await rcKnopf(farbeBreite), /^Kostenloses Muster in Grau Anthrazit\|/);
});

// Restrollen (07.11.) haben nur "Default Title" und oft keinen Farbtag: dann
// stand "Kostenloses Muster in" ohne Farbe im Knopf. Ohne bekannte Farbe gilt
// die zweite Beschriftung; der Tag "farbe: gruen" wird zum Anzeigenamen.
test('Rollenrechner: ohne Farboption und Farbtag kein haengendes "in"', async () => {
  const ohneAlles = { options_with_values: [{ name: 'Title' }], selected_or_first_available_variant: { options: ['Default Title'] }, tags: ['restposten'] };
  assert.equal(await rcKnopf(ohneAlles), 'Kostenloses Muster bestellen|/pages/muster?produkt=x&farbe=');
  const mitTag = { options_with_values: [{ name: 'Title' }], selected_or_first_available_variant: { options: ['Default Title'] }, tags: ['farbe: gruen'] };
  assert.equal(await rcKnopf(mitTag), 'Kostenloses Muster in Grün|/pages/muster?produkt=x&farbe=Gr%C3%BCn');
});

// Sauberlauf von der Rolle (Tag ohne-muster) bekam bis 09.10. als Musterziel
// nur "&farbe=130 cm"; der Browser machte daraus /products/&farbe=130+cm,
// Google fuehrt fuenf solcher 404-Adressen. Ohne Muster-URL bleibt das Ziel
// leer (kein Knopf), und angehaengt wird nur an eine Adresse mit ?produkt=.
test('Rollenrechner: ohne Muster-URL kein relativer Link "&farbe=..."', async () => {
  const sauberlauf = { options_with_values: [{ name: 'Breite' }, { name: 'Farbe' }], selected_or_first_available_variant: { options: ['130 cm', 'Grau'] }, tags: ['ohne-muster'] };
  assert.equal((await rcKnopf(sauberlauf, '')).split('|')[1], '');
  assert.equal((await rcKnopf(sauberlauf, '/pages/muster')).split('|')[1], '/pages/muster');
  assert.equal((await rcKnopf(sauberlauf)).split('|')[1], '/pages/muster?produkt=x&farbe=Grau');
});

const KLICK_FARBEN = {
  handle: 'rovelia-klick', id: 6, title: 'Rovelia Klickvinyl', type: 'Klickvinyl', tags: [], featured_image: '',
  options: [{ name: 'Farbe', position: 1 }],
  variants: [
    { id: 61, option1: 'Eiche', title: 'Eiche', available: true },
    { id: 62, option1: 'Grau', title: 'Grau', available: true },
  ],
};

test('Konfigurator: nach 2 Vinyl-Mustern sind alle Karten gesperrt, Warenkorb-Link sichtbar', async () => {
  const k = await konfigurator({ product: KLICK_FARBEN, cartItems: [muster('a', 'vinyl'), muster('b', 'vinyl')] });
  const karten = k.el('[data-sample-grid]').querySelectorAll('[data-sample-color]');
  assert.equal(karten.length, 2);
  assert.ok(karten.every((c) => c.querySelector('input[type="checkbox"]').disabled), 'alle Karten gesperrt');
  assert.match(k.el('[data-sample-count]').textContent, /2 von 2 Vinyl-Mustern im Warenkorb/);
  assert.equal(k.el('[data-sample-cart-link]').hidden, false);
});

test('Konfigurator: Teppichmuster im Warenkorb, Vinyl-Grenze bindet - Warenkorb-Link bleibt sichtbar', async () => {
  const k = await konfigurator({ product: KLICK_FARBEN, cartItems: [muster('t1')] });
  assert.equal(k.el('[data-sample-cart-link]').hidden, false);
});

test('Konfigurator: Farbe kam in einem zweiten Tab dazu - eigene Meldung statt Grenze', async () => {
  const k = await konfigurator({
    product: KLICK_FARBEN,
    cartItems: [],
    cartNachher: [muster('rovelia-klick--eiche', 'vinyl')],
  });
  const karten = k.el('[data-sample-grid]').querySelectorAll('[data-sample-color]');
  karten[0].querySelector('input[type="checkbox"]').click();
  k.el('[data-sample-submit]').dispatch('click');
  await k.ticks();
  assert.equal(k.requests.some((r) => r.url === '/cart/add.js'), false);
  assert.match(k.el('[data-sample-error]').textContent, /liegt inzwischen schon im Warenkorb/);
});
