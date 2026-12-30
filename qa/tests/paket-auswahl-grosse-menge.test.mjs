// Excellence 2027, Paket C: "1.234.567" wurde vom Eingabemuster akzeptiert und
// scheiterte dann an der Umwandlung; 9999 m² liefen ohne Rueckfrage durch.
// Jetzt liest der Rechner mehrere Tausenderpunkte und zeigt ab 300 m² einen
// Hinweis. Menge, Preis und Warenkorb bleiben, wie sie waren. Die Grenze
// liegt seit Issue 3617 bei 10.000 m² (nur gegen Tippfehler).
// Fuehrt das echte <script> aus blocks/paket-auswahl.liquid aus
// (Aufbau wie paket-auswahl-manuelle-pakete.test.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../../', import.meta.url));
const packageFile = 'blocks/paket-auswahl.liquid';
const packageSource = readFileSync(path.join(root, packageFile), 'utf8');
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

function rechner() {
  const selectors = ['sqm-input', 'need-label', 'need-display', 'sqm-display',
    'package-display', 'package-word', 'unit-hint', 'pieces-line', 'total-display',
    'waste-checkbox', 'add-to-cart', 'cart-message', 'package-hint', 'package-hint-text',
    'package-hint-detail', 'package-reset', 'menge-hinweis'];
  const nodes = Object.fromEntries(selectors.map((s) => [`[data-${s}]`, new Element()]));
  nodes['[data-waste-checkbox]'].checked = true;
  const hinweisText = new Element();
  nodes['[data-menge-hinweis]'].hidden = true;
  nodes['[data-menge-hinweis]'].querySelector = () => hinweisText;
  nodes['[data-menge-hinweis]'].setAttribute('data-tel', '03301 000000');
  const component = new Element();
  component.dataset = { sqmPerPackage: '1.988', packagePriceCents: '10534',
    variantId: '1', initialPackages: '1', pieceCount: '', pieceLabel: '', railLength: '' };
  component.querySelector = (selector) => nodes[selector] ?? null;
  component.closest = () => null;
  const doc = new Element();
  doc.querySelector = (selector) => selector.startsWith('carpet-package-selector-') ? component : null;
  doc.dispatchEvent = () => {};
  const requests = [];
  const context = vm.createContext({
    document: doc, window: { location: {} }, setTimeout() {}, Intl,
    CustomEvent: class { constructor(type, detail) { Object.assign(this, { type, ...detail }); } },
    fetch: async (url, options) => {
      requests.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({}) };
    },
  });
  vm.runInContext(packageScript, context, { filename: packageFile, timeout: 1000 });
  const input = nodes['[data-sqm-input]'];
  return {
    tippe(raw) { input.value = raw; input.emit('input'); input.emit('blur'); },
    async kaufen() {
      component.emit('click', {
        target: { closest: (query) => query === '[data-add-to-cart]' ? nodes[query] : null },
        preventDefault() {}, stopPropagation() {},
      });
      await new Promise((r) => setImmediate(r));
      return requests.at(-1);
    },
    get pakete() { return nodes['[data-package-display]'].textContent; },
    get preis() { return nodes['[data-total-display]'].textContent; },
    get meldung() { return nodes['[data-cart-message]'].textContent; },
    get hinweisSichtbar() { return !nodes['[data-menge-hinweis]'].hidden; },
    get hinweis() { return hinweisText.textContent.replace(/ /g, ' '); },
  };
}

test('18 m²: kein Mengenhinweis, Menge und Preis wie bisher', () => {
  const r = rechner();
  r.tippe('18');
  assert.equal(r.pakete, '10');
  assert.equal(r.preis, '1.053,40 €');
  assert.equal(r.hinweisSichtbar, false);
});

test('9999 m²: Hinweis mit Tausenderpunkt, Kauf bleibt moeglich, Menge unveraendert', async () => {
  const r = rechner();
  r.tippe('9999');
  assert.equal(r.pakete, '5282', 'Paketzahl wie vor der Aenderung (Befund H2)');
  assert.equal(r.preis, '556.405,88 €', 'Gesamtpreis wie vor der Aenderung');
  assert.equal(r.hinweisSichtbar, true);
  assert.match(r.hinweis, /^Große Menge: 5\.282 Originalpakete = 10\.500,62 m²\. Bitte prüfen Sie die Fläche\./);
  assert.match(r.hinweis, /Telefon 03301 000000\.$/);
  const body = await r.kaufen();
  assert.equal(body.quantity, 5282, 'unter der Grenze: der Warenkorb bekommt die Menge');
});

test('Hinweis verschwindet wieder, sobald die Flaeche klein ist', () => {
  const r = rechner();
  r.tippe('9999');
  r.tippe('40');
  assert.equal(r.hinweisSichtbar, false);
  assert.equal(r.hinweis, '');
});

test('"1.234.567" wird als 1234567 gelesen statt als unlesbar gemeldet', () => {
  const r = rechner();
  r.tippe('1.234.567');
  // Seit Issue 3617 ueber der Grenze von 10.000 m²: gelesen, aber zu gross.
  assert.match(r.meldung, /^Diese Fläche ist zu groß/);
});

test('Ein Punkt bleibt Dezimaltrennzeichen, Punkt plus Komma bleibt deutsches Format', () => {
  const r = rechner();
  r.tippe('12.5');
  assert.equal(r.pakete, '7'); // 12,5 + 5 % = 13,125 m² -> 7 Pakete
  r.tippe('1.234,5');
  assert.equal(r.hinweisSichtbar, true); // 1234,5 m²
});
