// Musterweg-Messung (Dezember 2026): vier Ereignisse zwischen Muster-Klick und tp_muster_im_warenkorb.
//   tp_muster_seite_geoeffnet, tp_muster_farbkarte_gewaehlt, tp_muster_absenden_klick, tp_muster_absenden_scheitert.
// Fuehrt die echten Skripte (snippets/tp-funnel-events.liquid, assets/tp-sample-checkout-core.js,
// assets/tp-sample-checkout.js) in einem Mini-DOM aus. Geprueft: nur mit Analyse-Einwilligung, keine
// personenbezogenen Felder, und der Musterweg laeuft weiter, wenn das Melden wirft. Kein Netzwerk.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const funnel = read('snippets/tp-funnel-events.liquid').match(/<script>([\s\S]*)<\/script>/)[1];
const core = read('assets/tp-sample-checkout-core.js');
const checkout = read('assets/tp-sample-checkout.js');
const NAMEN = ['tp_muster_seite_geoeffnet', 'tp_muster_farbkarte_gewaehlt', 'tp_muster_absenden_klick', 'tp_muster_absenden_scheitert'];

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

const PRODUKT = {
  handle: 'piumera', id: 7, title: 'Piumera Teppichboden', type: 'Teppichboden', tags: [], featured_image: '',
  options: [{ name: 'Farbe', position: 1 }],
  variants: ['Grau', 'Beige', 'Rot'].map((f, i) => ({ id: 101 + i, option1: f, title: f, available: true })),
};

// Musterseite mit geladenem Messsnippet und Konfigurator. Antwort von /cart/add.js steuert der Test.
async function musterseite({
  erlaubt = true, referrer = '', suche = '?produkt=piumera', publishWirft = false, dispatchWirft = false,
  eventKonstruktorWirft = false, cartNachher = null,
} = {}) {
  const gesendet = [];
  const hoerer = {};
  const benannt = new Map();
  const rootEl = new El('section');
  rootEl.querySelector = (sel) => {
    if (!benannt.has(sel)) benannt.set(sel, new El());
    return benannt.get(sel);
  };
  rootEl.querySelectorAll = () => [];
  let cartAufrufe = 0;
  let antwort;
  const adds = [];
  const fetch = (url, options) => {
    if (url === '/cart/add.js') {
      adds.push(JSON.parse(options.body));
      return new Promise((resolve, reject) => { antwort = { resolve, reject }; });
    }
    if (url === '/cart.js') {
      cartAufrufe += 1;
      const inhalt = cartAufrufe > 1 && cartNachher ? cartNachher : { items: [] };
      return Promise.resolve({ ok: true, json: async () => inhalt, text: async () => '' });
    }
    const daten = { '/products/piumera.js': PRODUKT, '/products/kostenloses-muster.js': { variants: [{ id: 900, available: true }] } }[url];
    return Promise.resolve({ ok: Boolean(daten), json: async () => daten, text: async () => '' });
  };
  const document = {
    referrer,
    addEventListener: (typ, fn) => { (hoerer[typ] ||= []).push(fn); },
    dispatchEvent: (ev) => {
      if (dispatchWirft && /^tp:muster-(?!warenkorb)/.test(ev.type)) throw new Error('Melden kaputt');
      (hoerer[ev.type] || []).forEach((fn) => fn(ev));
    },
    querySelector: (sel) => (sel === '[data-tp-sample-checkout]' ? rootEl : null),
    createElement: (tag) => new El(tag),
  };
  const einwilligung = { erlaubt };
  const window = {
    location: { pathname: '/pages/muster', search: suche, origin: 'https://shop.example', href: '' },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    Shopify: {
      analytics: { publish: (name, data) => { if (publishWirft) throw new Error('Senden kaputt'); gesendet.push({ name, data: { ...data } }); } },
      customerPrivacy: { analyticsProcessingAllowed: () => einwilligung.erlaubt },
    },
  };
  const context = vm.createContext({
    window, document, fetch, URLSearchParams, Set, Promise,
    CustomEvent: class {
      constructor(type, init) { if (eventKonstruktorWirft) throw new Error('Event kaputt'); this.type = type; this.detail = init?.detail; }
    },
  });
  vm.runInContext(funnel, context);
  vm.runInContext(core, context);
  vm.runInContext(checkout, context);
  await ticks();
  const grid = rootEl.querySelector('[data-sample-grid]');
  const karten = () => grid.querySelectorAll('[data-sample-color]');
  const box = (i) => karten()[i].querySelector('input[type="checkbox"]');
  return {
    window, document, einwilligung, adds, rootEl, karten, box,
    ereignisse: (name) => gesendet.filter((g) => (name ? g.name === name : NAMEN.includes(g.name))),
    alle: gesendet,
    senden() {
      document.dispatchEvent({ type: 'click', target: { closest: () => null } });
      rootEl.querySelector('[data-sample-submit]').click();
    },
    senden_und_warten: async function senden() { this.senden(); await ticks(); },
    antworte: async (ok) => { antwort.resolve({ ok, json: async () => ({}) }); await ticks(); },
    netzfehler: async () => { antwort.reject(new TypeError('offline')); await ticks(); },
    meldung: (typ, detail) => document.dispatchEvent({ type: typ, detail }),
  };
}

test('Musterseite geoeffnet: herkunft grob aus dem Referrer, Handle aus dem Aufruf, nie die Adresse', async () => {
  const faelle = [
    ['', 'direkt'],
    ['https://shop.example/', 'startseite'],
    ['https://shop.example/products/piumera?utm_source=x&mail=a@b.de', 'produktseite'],
    ['https://shop.example/collections/teppichboden', 'kategorie'],
    ['https://shop.example/cart', 'warenkorb'],
    ['https://shop.example/pages/ueber-uns', 'sonstige'],
    ['https://www.google.com/search?q=teppich', 'extern'],
  ];
  for (const [referrer, herkunft] of faelle) {
    const s = await musterseite({ referrer });
    assert.deepEqual(s.ereignisse('tp_muster_seite_geoeffnet').map((e) => e.data),
      [{ herkunft, product_handle: 'piumera', page: '/pages/muster' }], referrer);
    assert.ok(!JSON.stringify(s.alle).includes('google'), 'kein Volltext-Referrer');
    assert.ok(!JSON.stringify(s.alle).includes('a@b.de'));
  }
});

test('Musterseite ohne oder mit unbrauchbarem Produkt: Ereignis ohne product_handle', async () => {
  for (const suche of ['', '?produkt=Max%20Mustermann%40mail.de', '?produkt=../../x']) {
    const s = await musterseite({ suche });
    assert.deepEqual(s.ereignisse('tp_muster_seite_geoeffnet').map((e) => e.data), [{ herkunft: 'direkt', page: '/pages/muster' }], suche);
  }
});

test('Farbkarte gewaehlt: Position und Anzahl, Abwahl und Vorauswahl aus ?farbe= zaehlen nicht', async () => {
  const s = await musterseite({ suche: '?produkt=piumera&farbe=Beige' });
  assert.equal(s.ereignisse('tp_muster_farbkarte_gewaehlt').length, 0, 'Vorauswahl ist keine Wahl');
  assert.equal(s.box(1).checked, true, 'Vorauswahl greift weiter');
  s.box(0).click();
  s.box(0).click(); // Abwahl
  assert.deepEqual(s.ereignisse('tp_muster_farbkarte_gewaehlt').map((e) => e.data),
    [{ product_handle: 'piumera', position: 1, anzahl_ausgewaehlt: 2, page: '/pages/muster' }]);
});

test('Absenden gedrueckt: anzahl_muster; Erfolg meldet kein Scheitern', async () => {
  const s = await musterseite();
  s.box(0).click();
  s.box(1).click();
  await s.senden_und_warten();
  assert.deepEqual(s.ereignisse('tp_muster_absenden_klick').map((e) => e.data), [{ product_handle: 'piumera', anzahl_muster: 2, page: '/pages/muster' }]);
  await s.antworte(true);
  assert.equal(s.window.location.href, '/cart');
  assert.equal(s.ereignisse('tp_muster_absenden_scheitert').length, 0);
});

test('Absenden gescheitert: abgelehnt und Netzwerkfehler als grund fehler', async () => {
  for (const ende of [(s) => s.antworte(false), (s) => s.netzfehler()]) {
    const s = await musterseite();
    s.box(0).click();
    await s.senden_und_warten();
    await ende(s);
    assert.deepEqual(s.ereignisse('tp_muster_absenden_scheitert').map((e) => e.data),
      [{ product_handle: 'piumera', grund: 'fehler', stelle: 'absenden', anzahl_muster: 1, page: '/pages/muster' }]);
    assert.equal(s.window.location.href, '', 'keine Weiterleitung');
  }
});

test('Grenze beim Absenden: inzwischen volle Musterliste im Warenkorb meldet grund grenze, es wird nichts hinzugefuegt', async () => {
  const voll = { items: [1, 2].map((n) => ({ quantity: 1, properties: { _Muster_ID: `x-${n}` } })) };
  const s = await musterseite({ cartNachher: voll });
  s.box(0).click();
  await s.senden_und_warten();
  assert.equal(s.adds.length, 0);
  assert.deepEqual(s.ereignisse('tp_muster_absenden_scheitert').map((e) => e.data),
    [{ product_handle: 'piumera', grund: 'grenze', stelle: 'absenden', anzahl_muster: 1, page: '/pages/muster' }]);
});

test('Grenze beim Tippen: gesperrte Karte meldet grund grenze genau einmal je Seitenaufruf', async () => {
  const s = await musterseite();
  s.box(0).click();
  s.box(1).click();
  assert.equal(s.ereignisse('tp_muster_absenden_scheitert').length, 0, 'Auswahl bis zur Grenze ist kein Scheitern');
  assert.equal(s.box(2).disabled, true);
  s.karten()[2].click();
  s.karten()[2].click();
  assert.deepEqual(s.ereignisse('tp_muster_absenden_scheitert').map((e) => e.data),
    [{ product_handle: 'piumera', grund: 'grenze', stelle: 'karte', anzahl_muster: 2, page: '/pages/muster' }]);
});

test('ohne Analyse-Einwilligung feuert keines der vier Ereignisse, auch nicht in dataLayer; der Muster-Weg laeuft weiter', async () => {
  const s = await musterseite({ erlaubt: false, referrer: 'https://shop.example/products/piumera' });
  s.box(0).click();
  s.meldung('tp:muster-scheitert', { grund: 'grenze', stelle: 'karte' });
  await s.senden_und_warten();
  await s.antworte(true);
  assert.deepEqual(s.ereignisse(), []);
  assert.deepEqual(s.window.dataLayer ?? [], []);
  assert.equal(s.window.location.href, '/cart');
});

test('Einwilligung zaehlt im Moment des Ereignisses, nicht beim Laden', async () => {
  const s = await musterseite();
  assert.equal(s.ereignisse('tp_muster_seite_geoeffnet').length, 1);
  s.einwilligung.erlaubt = false;
  s.box(0).click();
  assert.equal(s.ereignisse('tp_muster_farbkarte_gewaehlt').length, 0);
  s.einwilligung.erlaubt = true;
  s.box(1).click();
  assert.equal(s.ereignisse('tp_muster_farbkarte_gewaehlt').length, 1);
});

test('keine personenbezogenen Felder: nur Felder der festen Liste in den festen Formen kommen durch', async () => {
  const s = await musterseite();
  const frech = {
    product_handle: 'piumera', position: 1, anzahl_ausgewaehlt: 2, anzahl_muster: 3,
    email: 'max@mustermann.de', name: 'Max Mustermann', adresse: 'Hauptstr. 1', telefon: '0171 1', plz: '16515', farbe: 'Beige',
  };
  s.meldung('tp:muster-farbkarte', frech);
  s.meldung('tp:muster-absenden', frech);
  s.meldung('tp:muster-scheitert', { ...frech, grund: 'fehler', stelle: 'absenden' });
  // Falsche Formen werden verworfen: Text mit Leerzeichen/At-Zeichen als Handle, Zahl als Text, unbekannter Grund.
  s.meldung('tp:muster-absenden', { product_handle: 'max@mustermann.de', anzahl_muster: '3' });
  s.meldung('tp:muster-scheitert', { product_handle: 'Max Mustermann', grund: 'Max Mustermann', stelle: 'Hauptstr. 1', anzahl_muster: 1.5 });
  const erlaubt = new Set(['page', 'product_handle', 'position', 'anzahl_ausgewaehlt', 'anzahl_muster', 'grund', 'stelle', 'herkunft']);
  const ereignisse = s.ereignisse();
  assert.ok(ereignisse.length >= 6);
  for (const e of ereignisse) {
    for (const k of Object.keys(e.data)) assert.ok(erlaubt.has(k), `${e.name}: unerwartetes Feld ${k}`);
  }
  const text = JSON.stringify(ereignisse) + JSON.stringify(s.window.dataLayer ?? []);
  for (const verboten of ['mustermann', 'Max', 'Hauptstr', '0171', '16515', 'Beige']) assert.ok(!text.includes(verboten), verboten);
  assert.deepEqual(ereignisse.at(-2).data, { page: '/pages/muster' });
  assert.deepEqual(ereignisse.at(-1).data, { page: '/pages/muster' });
});

test('Senden wirft: Absenden und Weiterleitung laufen trotzdem', async () => {
  const s = await musterseite({ publishWirft: true });
  s.box(0).click();
  await s.senden_und_warten();
  await s.antworte(true);
  assert.equal(s.adds.length, 1);
  assert.equal(s.window.location.href, '/cart');
});

test('Melden wirft (Ereignis-Versand oder -Konstruktor): Absenden und Fehlermeldung laufen trotzdem', async () => {
  for (const option of [{ dispatchWirft: true }, { eventKonstruktorWirft: true }]) {
    const s = await musterseite(option);
    s.box(0).click();
    s.box(0).click();
    s.box(0).click();
    assert.equal(s.box(0).checked, true, 'Auswahl funktioniert weiter');
    await s.senden_und_warten();
    assert.equal(s.adds.length, 1, 'Absenden wird nicht blockiert');
    await s.antworte(true);
    assert.equal(s.window.location.href, '/cart');
    const f = await musterseite(option);
    f.box(0).click();
    await f.senden_und_warten();
    await f.netzfehler();
    assert.equal(f.window.location.href, '', 'Fehlerpfad laeuft ohne Messung weiter');
  }
});

test('die Pixel-Liste kennt die vier Musterweg-Ereignisse und die drei Finder-Ereignisse', () => {
  const pixel = read('domains/marketing/tp-funnel-pixel.js');
  const liste = pixel.match(/const themeEvents = \[([\s\S]*?)\];/)[1];
  const finder = [...read('assets/tp-boden-finder.js').matchAll(/melden\('(tp_[a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(finder)].sort(), ['tp_finder_anfrage', 'tp_finder_ergebnis', 'tp_finder_start']);
  for (const name of [...NAMEN, ...finder]) assert.ok(liste.includes(`'${name}'`), `${name} fehlt in themeEvents`);
});
