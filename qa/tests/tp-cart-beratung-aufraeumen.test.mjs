// Verlegeanfrage und Nachfrage-Einwilligung im Warenkorb: wird die Frage nicht
// mehr gestellt (Teppichboden entfernt, Ware zu Mustern gelegt), muss eine alte
// Antwort am Cart einmal leergeschrieben werden - sonst setzt Flow
// VERLEGUNG-ANGEFRAGT bzw. die Uebersicht zeigt "Nachfrage erlaubt: Ja".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

const root = path.resolve(import.meta.dirname, '../..');
const lies = (datei) => fs.readFileSync(path.join(root, datei), 'utf8');

// --- Liquid ------------------------------------------------------------------

const templates = {
  'tp-cart-beratung': lies('snippets/tp-cart-beratung.liquid'),
  'tp-muster-position': '{% if line_item.muster %}ja{% endif %}',
  'tp-vs-berechtigt': '{% if product.vs %}ja{% endif %}',
};

function engine() {
  const e = new Liquid({ templates });
  for (const tag of ['doc', 'stylesheet']) e.registerTag(tag, {
    parse(token, tokens) { while (tokens.length && tokens.shift().name !== `end${tag}`) {} },
    render() { return ''; },
  });
  e.registerFilter('asset_url', (n) => `/assets/${n}`);
  return e;
}

const muster = { muster: true, product: {} };
const zubehoer = { product: {} };
const teppichboden = { product: { vs: true } };

async function rendern(items, attributes, stelle = 'vor_summe') {
  const daten = { cart: { items, item_count: items.length, attributes }, section: { id: 'main' } };
  const html = await engine().parseAndRender(`{% render 'tp-cart-beratung', stelle: '${stelle}' %}`, daten, { globals: daten });
  const tag = html.match(/<tp-cart-beratung[^>]*>/);
  return tag ? tag[0] : '';
}

test('Teppichboden entfernt, nur Zubehoer: alte Verlegeanfrage wird aufgeraeumt', async () => {
  const tag = await rendern([zubehoer], { Verlegung: 'Angefragt' });
  assert.ok(tag, 'Element wird zum Aufraeumen gerendert');
  assert.match(tag, /data-aufraeumen/);
  assert.match(tag, /tp-beratung--stumm/);
  assert.doesNotMatch(tag, /data-verlegung/);
  // Nur eine Stelle, sonst ueberschrieben sich zwei Elemente.
  assert.equal(await rendern([zubehoer], { Verlegung: 'Angefragt' }, 'vor_kasse'), '');
});

test('Teppichboden entfernt, nur Muster: alte Verlegeanfrage wird aufgeraeumt', async () => {
  const tag = await rendern([muster], { Verlegung: 'Angefragt' });
  assert.match(tag, /data-aufraeumen/);
  assert.match(tag, /data-nachfrage/);
  assert.doesNotMatch(tag, /data-verlegung/);
});

test('Ware zu Mustern gelegt: alte Nachfrage-Einwilligung wird aufgeraeumt', async () => {
  const tag = await rendern([muster, zubehoer], { 'Nachfrage erlaubt': 'Ja' });
  assert.match(tag, /data-aufraeumen/);
  assert.doesNotMatch(tag, /data-nachfrage/);
});

test('Gueltige Angaben bleiben ohne Aufraeumen', async () => {
  const v = await rendern([teppichboden], { Verlegung: 'Angefragt' });
  assert.match(v, /data-verlegung/);
  assert.doesNotMatch(v, /data-aufraeumen/);
  const n = await rendern([muster], { 'Nachfrage erlaubt': 'Ja' });
  assert.match(n, /data-nachfrage/);
  assert.doesNotMatch(n, /data-aufraeumen/);
  assert.equal(await rendern([zubehoer], {}), '', 'ohne Frage und ohne Altlast kein Element');
});

// --- Skript: Morph in der Schublade --------------------------------------------

function umgebung() {
  const gesendet = [];
  const beobachter = [];
  let Klasse = null;
  class HTMLElement {
    constructor() {
      this.attrs = new Map();
      const liste = new Set();
      this.classList = { toggle: (k, an) => (an ? liste.add(k) : liste.delete(k)), add: (k) => liste.add(k) };
    }
    hasAttribute(n) { return this.attrs.has(n); }
    setAttribute(n, v) { this.attrs.set(n, String(v)); }
    removeAttribute(n) { this.attrs.delete(n); }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    addEventListener() {}
    removeEventListener() {}
  }
  class MutationObserver {
    constructor(fn) { this.fn = fn; beobachter.push(this); }
    observe() {}
    disconnect() {}
    takeRecords() { return []; }
  }
  const kontext = vm.createContext({
    HTMLElement,
    MutationObserver,
    document: { addEventListener() {}, querySelectorAll: () => [] },
    customElements: { get: () => undefined, define: (name, k) => { Klasse = k; } },
    fetch: (url, opt) => {
      gesendet.push({ url, attrs: JSON.parse(opt.body).attributes });
      return Promise.resolve({ ok: true, json: () => ({}) });
    },
    setTimeout, clearTimeout,
  });
  vm.runInContext(lies('assets/tp-cart-beratung.js'), kontext);
  const neu = (attrs) => {
    const el = Reflect.construct(kontext.HTMLElement, [], Klasse);
    for (const a of attrs) el.setAttribute(a, '');
    el.connectedCallback();
    return el;
  };
  const mutation = () => beobachter.at(-1).fn([]);
  return { gesendet, neu, mutation };
}

test('Morph bringt data-aufraeumen: genau ein Leerschreiben der Verlegeanfrage', () => {
  const u = umgebung();
  const el = u.neu(['data-verlegung']);
  assert.equal(u.gesendet.length, 0, 'beim Einhaengen nichts zu speichern');
  // Teppichboden entfernt: der Morph tauscht nur die Attribute am Element.
  el.removeAttribute('data-verlegung');
  el.setAttribute('data-aufraeumen', '');
  u.mutation();
  assert.equal(u.gesendet.length, 1);
  assert.equal(u.gesendet[0].url, '/cart/update.js');
  assert.equal(u.gesendet[0].attrs.Verlegung, '');
  assert.equal(u.gesendet[0].attrs['Nachfrage erlaubt'], '');
  // Weitere Mutationen loesen keinen neuen POST aus.
  u.mutation();
  assert.equal(u.gesendet.length, 1);
});

test('Element mit data-aufraeumen: einmal beim Einhaengen, nicht erneut im Beobachter', () => {
  const u = umgebung();
  u.neu(['data-aufraeumen']);
  assert.equal(u.gesendet.length, 1);
  u.mutation();
  assert.equal(u.gesendet.length, 1);
});

test('Beobachter achtet auf data-aufraeumen und data-verlegung', () => {
  const js = lies('assets/tp-cart-beratung.js');
  const filter = js.match(/attributeFilter: \[([^\]]*)\]/)[1];
  assert.match(filter, /'data-aufraeumen'/);
  assert.match(filter, /'data-verlegung'/);
});
