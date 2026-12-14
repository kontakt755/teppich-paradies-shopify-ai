// tp_muster_im_warenkorb zaehlt nur nach bestaetigtem /cart/add.js.
// Laufen lassen: die echten Skripte (snippets/tp-funnel-events.liquid,
// assets/tp-sample-checkout-core.js, assets/tp-sample-checkout.js) gegen ein
// Mini-DOM mit gemeinsamem sessionStorage ueber mehrere Seitenaufrufe. Kein Netzwerk.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const funnel = read('snippets/tp-funnel-events.liquid').match(/<script>([\s\S]*)<\/script>/)[1];
const core = read('assets/tp-sample-checkout-core.js');
const checkout = read('assets/tp-sample-checkout.js');
const KEY = 'tpFunnelMusterPending';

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
  click() {
    if (this.type === 'checkbox') { if (this.disabled) return; this.checked = !this.checked; }
    (this.listeners[this.type === 'checkbox' ? 'change' : 'click'] || []).forEach((fn) => fn({ target: this }));
  }
  scrollIntoView() {}
  passt(sel) {
    if (sel === '[data-sample-color]') return 'data-sample-color' in this.attrs;
    return sel === 'input[type="checkbox"]' && this.type === 'checkbox';
  }
  querySelectorAll(sel) {
    const out = [];
    const lauf = (el) => el.children.forEach((c) => { if (c.passt(sel)) out.push(c); lauf(c); });
    lauf(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

const ticks = async () => { for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r)); };

function speicher() {
  const daten = new Map();
  return {
    daten,
    getItem: (k) => (daten.has(k) ? daten.get(k) : null),
    setItem: (k, v) => daten.set(k, String(v)),
    removeItem: (k) => daten.delete(k),
  };
}

// Ein Seitenaufruf: eigenes window/document, sessionStorage bleibt je Tab.
function seite({ sessionStorage, pfad, erlaubt = true, rootEl = null, fetch = async () => ({ ok: false }), uhr = { jetzt: 1_000_000 } }) {
  const hoerer = {}, gesendet = [];
  const document = {
    addEventListener: (typ, fn) => { (hoerer[typ] ||= []).push(fn); },
    dispatchEvent: (ev) => { (hoerer[ev.type] || []).forEach((fn) => fn(ev)); },
    querySelector: (sel) => (rootEl && sel === '[data-tp-sample-checkout]' ? rootEl : null),
    createElement: (tag) => new El(tag),
  };
  const einwilligung = { erlaubt };
  const window = {
    location: { pathname: pfad, search: rootEl ? '?produkt=piumera' : '', origin: 'https://shop.example', href: '' },
    sessionStorage,
    localStorage: speicher(),
    Shopify: {
      analytics: { publish: (name, data) => gesendet.push({ name, data: { ...data } }) },
      customerPrivacy: { analyticsProcessingAllowed: () => einwilligung.erlaubt },
    },
  };
  const context = vm.createContext({
    window, document, fetch, URLSearchParams, Set, Promise,
    Date: { now: () => uhr.jetzt },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
  });
  vm.runInContext(funnel, context);
  return {
    window, context, einwilligung,
    muster: () => gesendet.filter((g) => g.name === 'tp_muster_im_warenkorb').map((g) => g.data),
  };
}

const PRODUKT = {
  handle: 'piumera', id: 7, title: 'Piumera Teppichboden', type: 'Teppichboden', tags: [], featured_image: '',
  options: [{ name: 'Farbe', position: 1 }],
  variants: ['Grau', 'Beige', 'Rot'].map((f, i) => ({ id: 101 + i, option1: f, title: f, available: true })),
};

// Musterseite: zwei Farben gewaehlt, Antwort von /cart/add.js bleibt offen, bis der Test sie gibt.
async function musterseite({ sessionStorage = speicher(), erlaubt = true, uhr = { jetzt: 1_000_000 } } = {}) {
  const benannt = new Map();
  const rootEl = new El('section');
  rootEl.querySelector = (sel) => {
    if (!benannt.has(sel)) benannt.set(sel, new El());
    return benannt.get(sel);
  };
  rootEl.querySelectorAll = () => [];
  const antworten = {
    '/products/piumera.js': PRODUKT,
    '/products/kostenloses-muster.js': { variants: [{ id: 900, available: true }] },
    '/cart.js': { items: [] },
  };
  let antwort;
  const adds = [];
  const fetch = (url, options) => {
    if (url === '/cart/add.js') {
      adds.push(JSON.parse(options.body));
      return new Promise((resolve, reject) => { antwort = { resolve, reject }; });
    }
    return Promise.resolve({ ok: Boolean(antworten[url]), json: async () => antworten[url], text: async () => '' });
  };
  const s = seite({ sessionStorage, pfad: '/pages/muster', erlaubt, rootEl, fetch, uhr });
  vm.runInContext(core, s.context);
  vm.runInContext(checkout, s.context);
  await ticks();
  const karten = rootEl.querySelector('[data-sample-grid]').querySelectorAll('[data-sample-color]');
  karten.slice(0, 2).forEach((k) => k.querySelector('input[type="checkbox"]').click());
  // Wie im Browser: der Klick erreicht zuerst die Zuhoerer am document (Capture), dann den Knopf.
  const knopf = { closest: () => ({ querySelectorAll: () => [1, 2] }) };
  s.context.document.dispatchEvent({ type: 'click', target: { closest: (sel) => (sel === '[data-sample-submit]' ? knopf : null) } });
  rootEl.querySelector('[data-sample-submit]').click();
  await ticks();
  assert.equal(adds.length, 1);
  assert.equal(adds[0].items.length, 2);
  return {
    ...s, sessionStorage, uhr,
    merker: () => sessionStorage.getItem(KEY),
    antworte: async (ok) => { antwort.resolve({ ok, json: async () => ({}) }); await ticks(); },
    netzfehler: async () => { antwort.reject(new TypeError('offline')); await ticks(); },
  };
}

const warenkorb = (s, extra = {}) => seite({ sessionStorage: s.sessionStorage, pfad: '/cart', uhr: s.uhr, ...extra });

test('langsame Antwort: Merker erst nach Erfolg, Frist ab Erfolg, genau einmal gezaehlt', async () => {
  const s = await musterseite();
  assert.equal(s.merker(), null, 'Klick allein merkt nichts');
  s.uhr.jetzt += 60_000;
  await s.antworte(true);
  assert.equal(s.window.location.href, '/cart');
  assert.deepEqual(JSON.parse(s.merker()), { ok: 1, anzahl: 2, ts: s.uhr.jetzt });
  assert.deepEqual(warenkorb(s).muster(), [{ anzahl: 2, page: '/cart' }]);
  assert.deepEqual(warenkorb(s).muster(), [], 'Neuladen zaehlt nicht erneut');
});

test('Warenkorbbesuch waehrend der offenen Anfrage zaehlt nichts', async () => {
  const s = await musterseite();
  assert.deepEqual(warenkorb(s).muster(), []);
});

for (const [fall, ende] of [['abgelehnt', (s) => s.antworte(false)], ['Netzwerkfehler', (s) => s.netzfehler()]]) {
  test(`${fall}: kein Merker, spaeterer Warenkorbbesuch zaehlt nichts`, async () => {
    const s = await musterseite();
    await ende(s);
    assert.equal(s.merker(), null);
    assert.equal(s.window.location.href, '', 'keine Weiterleitung');
    assert.deepEqual(warenkorb(s).muster(), []);
  });
}

test('ohne Einwilligung wird nichts gespeichert, der Kauf laeuft weiter', async () => {
  const s = await musterseite({ erlaubt: false });
  await s.antworte(true);
  assert.equal(s.merker(), null);
  assert.equal(s.window.location.href, '/cart');
});

test('Einwilligung wird beim Erfolg geprueft, nicht beim Klick', async () => {
  const s = await musterseite();
  s.einwilligung.erlaubt = false;
  await s.antworte(true);
  assert.equal(s.merker(), null);
});

test('ohne Einwilligung wird der Merker nicht gelesen', async () => {
  const s = await musterseite();
  await s.antworte(true);
  let gelesen = 0;
  const sessionStorage = { ...s.sessionStorage, getItem: (k) => { if (k === KEY) gelesen += 1; return s.sessionStorage.getItem(k); } };
  assert.deepEqual(warenkorb(s, { sessionStorage, erlaubt: false }).muster(), []);
  assert.equal(gelesen, 0);
});

test('Messfehler stoert den Kauf nicht (Speicher gesperrt)', async () => {
  const sessionStorage = { ...speicher(), setItem: () => { throw new Error('quota'); } };
  const s = await musterseite({ sessionStorage });
  await s.antworte(true);
  assert.equal(s.window.location.href, '/cart');
});

test('alter Klick-Merker ohne ok zaehlt nicht und wird entfernt', () => {
  const sessionStorage = speicher();
  sessionStorage.setItem(KEY, JSON.stringify({ anzahl: 2, ts: 1_000_000 }));
  assert.deepEqual(seite({ sessionStorage, pfad: '/cart' }).muster(), []);
  assert.equal(sessionStorage.getItem(KEY), null);
});

test('nur der Musterkonfigurator legt Muster in den Warenkorb und meldet sie', () => {
  const dateien = ['assets', 'blocks', 'sections', 'snippets'].flatMap((ordner) => readdirSync(new URL(`../../${ordner}/`, import.meta.url))
    .filter((d) => /\.(js|liquid)$/.test(d))
    .map((d) => `${ordner}/${d}`));
  assert.deepEqual(dateien.filter((d) => /core\.buildCartItems\(/.test(read(d))), ['assets/tp-sample-checkout.js']);
  assert.deepEqual(dateien.filter((d) => /new CustomEvent\('tp:muster-warenkorb'/.test(read(d))), ['assets/tp-sample-checkout.js']);
});
