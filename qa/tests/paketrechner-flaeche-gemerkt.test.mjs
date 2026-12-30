// Issue 3617 Punkt 2: Nach Zurueck oder Neuladen war das Flaechenfeld leer und
// der Paketrechner bot wieder 1 Paket an. Die genannte Flaeche bleibt jetzt je
// Tab und Produkt gemerkt (sessionStorage) und kommt genau zurueck.
// Fuehrt das echte <script> aus blocks/paket-auswahl.liquid in einem
// Node-VM-DOM-Adapter aus (wie paket-auswahl-manuelle-pakete.test.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const packageFile = 'blocks/paket-auswahl.liquid';
const packageSource = readFileSync(new URL(`../../${packageFile}`, import.meta.url), 'utf8');
const [, packageScript] = packageSource.match(/<script>\s*([\s\S]*?)<\/script>/);

class Element {
  constructor() {
    this.value = '';
    this.textContent = '';
    this.hidden = false;
    this.checked = false;
    this.attributes = new Map();
    this.listeners = new Map();
  }
  addEventListener(type, callback) { this.listeners.set(type, callback); }
  focus() {}
  scrollIntoView() {}
  emit(type, event = {}) { return this.listeners.get(type)?.(event); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
}

const speicher = (start = {}) => {
  const daten = new Map(Object.entries(start));
  return {
    daten,
    getItem: (k) => (daten.has(k) ? daten.get(k) : null),
    setItem: (k, v) => { daten.set(k, String(v)); },
    removeItem: (k) => { daten.delete(k); },
  };
};
const gesperrt = { getItem() { throw new Error('gesperrt'); }, setItem() { throw new Error('gesperrt'); }, removeItem() { throw new Error('gesperrt'); } };

// Ein Seitenaufruf: 2,5 m² je Paket, 100 € je Paket. Derselbe Speicher = derselbe Tab.
function seite(sessionStorage, { waste = false, produkt = '8' } = {}) {
  const selectors = ['sqm-input', 'need-label', 'need-display', 'sqm-display',
    'package-display', 'package-word', 'unit-hint', 'pieces-line', 'total-display',
    'waste-checkbox', 'add-to-cart', 'cart-message', 'package-hint', 'package-hint-text',
    'package-hint-detail', 'package-reset'];
  const nodes = Object.fromEntries(selectors.map((s) => [`[data-${s}]`, new Element()]));
  nodes['[data-waste-checkbox]'].checked = waste;
  const component = new Element();
  component.dataset = { sqmPerPackage: '2.5', packagePriceCents: '10000',
    variantId: '1', initialPackages: '1', pieceCount: '', pieceLabel: '', railLength: '' };
  component.querySelector = (selector) => nodes[selector] ?? null;
  component.closest = () => null;
  const doc = new Element();
  doc.querySelector = (selector) => selector.startsWith('carpet-package-selector-') ? component : null;
  doc.dispatchEvent = () => {};
  const requests = [];
  const context = vm.createContext({
    document: doc, window: { location: {}, sessionStorage }, setTimeout() {},
    CustomEvent: class { constructor(type, detail) { Object.assign(this, { type, ...detail }); } },
    fetch: async (url, options) => {
      requests.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({}) };
    },
  });
  vm.runInContext(packageScript.replaceAll('{{ product.id }}', produkt), context, { filename: packageFile, timeout: 1000 });
  const input = nodes['[data-sqm-input]'];
  const click = (name) => component.emit('click', {
    target: { closest: (query) => query === `[data-${name}]` ? nodes[query] ?? {} : null },
    preventDefault() {}, stopPropagation() {},
  });
  return {
    tippe(raw) { input.value = raw; input.emit('input'); input.emit('blur'); },
    nurTippen(raw) { input.value = raw; input.emit('input'); },
    minus() { click('decrease-packages'); },
    async kaufen() { click('add-to-cart'); await new Promise((r) => setImmediate(r)); return requests.at(-1); },
    get feld() { return input.value; },
    get pakete() { return nodes['[data-package-display]'].textContent; },
    get bedarf() { return nodes['[data-need-display]'].textContent; },
  };
}

test('Neuladen: die genannte Flaeche steht wieder im Feld, Paketzahl und Kauf bleiben gleich', async () => {
  const tab = speicher();
  const vorher = seite(tab);
  vorher.tippe('18');
  assert.equal(vorher.pakete, '8');
  const nachher = seite(tab);
  assert.equal(nachher.feld, '18,00');
  assert.equal(nachher.pakete, '8');
  assert.notEqual(nachher.bedarf, '–', 'die Flaeche gilt als genannt');
  assert.equal((await nachher.kaufen()).quantity, 8);
});

test('Auch ohne Verlassen des Feldes getippt (Zurueck direkt nach der Eingabe)', () => {
  const tab = speicher();
  seite(tab).nurTippen('12,5');
  const nachher = seite(tab);
  assert.equal(nachher.feld, '12,50');
  assert.equal(nachher.pakete, '5');
});

test('Genau gemerkt: 10,0033 m² bleiben 5 Pakete, obwohl das Feld 10,00 zeigt', async () => {
  const tab = speicher();
  const vorher = seite(tab);
  vorher.tippe('10,0033');
  assert.equal(vorher.pakete, '5');
  const nachher = seite(tab);
  assert.equal(nachher.feld, '10,00');
  assert.equal(nachher.pakete, '5');
  assert.equal((await nachher.kaufen()).quantity, 5);
});

test('Geleertes Feld wird vergessen: Ruhezustand mit 1 Paket', () => {
  const tab = speicher();
  const vorher = seite(tab);
  vorher.tippe('18');
  vorher.tippe('');
  assert.equal(tab.daten.size, 0);
  const nachher = seite(tab);
  assert.equal(nachher.feld, '');
  assert.equal(nachher.pakete, '1');
  assert.equal(nachher.bedarf, '–');
});

test('Unlesbare Eingabe ueberschreibt nichts und wird nicht gemerkt', () => {
  const tab = speicher();
  const vorher = seite(tab);
  vorher.tippe('18');
  vorher.tippe('abc');
  vorher.minus(); // rechnet neu, waehrend "abc" im Feld steht
  assert.deepEqual([...tab.daten.values()].filter((v) => v !== '18'), []);
});

test('Je Produkt getrennt, anderer Tab weiss nichts', () => {
  const tab = speicher();
  seite(tab, { produkt: '8' }).tippe('18');
  assert.equal(seite(tab, { produkt: '9' }).feld, '');
  assert.equal(seite(speicher(), { produkt: '8' }).feld, '');
});

test('Unsinn im Speicher wird ignoriert', () => {
  for (const wert of ['abc', '-3', '0', '1e3', '10001', '9999999999', '', ' 18', '18,5', 'Infinity']) {
    const s = seite(speicher({ 'tp-paket-flaeche:8': wert }));
    assert.equal(s.feld, '', wert);
    assert.equal(s.pakete, '1', wert);
  }
});

test('Gesperrter Speicher (privates Surfen): Rechner arbeitet wie bisher', async () => {
  const s = seite(gesperrt);
  assert.equal(s.pakete, '1');
  s.tippe('18');
  assert.equal(s.pakete, '8');
  assert.equal((await s.kaufen()).quantity, 8);
});
