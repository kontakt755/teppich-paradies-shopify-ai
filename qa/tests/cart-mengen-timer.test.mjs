// Pruefung 22.12.2026: Menge tippen und sofort "Entfernen" schickte die alte Menge
// an die Zeilennummer, auf die inzwischen die naechste Zeile nachgerueckt war. Zwei
// schnelle "+" in zwei Zeilen verloren die erste Aenderung. Gefahren mit dem echten
// assets/component-cart-items.js, nur die Importe sind Attrappen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const lies = (datei) => readFileSync(new URL('../../assets/' + datei, import.meta.url), 'utf8');
const quelle = lies('component-cart-items.js')
  .replace(/^import[\s\S]*?from '[^']+';$/gm, '')
  .replace(/if \(!customElements\.get[\s\S]*$/, '');

function aufbau(keys) {
  const gesendet = [];
  class Node {}
  class HTMLElement extends Node {}
  class HTMLTemplateElement extends HTMLElement {}
  class Component extends HTMLElement {
    refs = {};
    dataset = { sectionId: 'cart' };
    connectedCallback() {}
    disconnectedCallback() {}
    addEventListener() {}
    removeEventListener() {}
    classList = { add() {}, remove() {}, toggle() {} };
    contains() { return true; }
    dispatchEvent() {}
    querySelectorAll(sel) { return sel === '[ref="cartItemRows[]"]' ? this.refs.cartItemRows : []; }
    querySelector() { return null; }
    replaceChildren() {}
  }
  const horcher = {};
  const document = {
    addEventListener: (n, f) => { horcher[n] = f; },
    removeEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], activeElement: null,
  };
  const zeile = (key) => {
    const row = {
      dataset: { key }, clientHeight: 1, style: { setProperty() {} }, classList: { add() {} },
      querySelector: () => null,
      remove() { teil.refs.cartItemRows = teil.refs.cartItemRows.filter((r) => r !== row); },
    };
    return row;
  };
  const env = {
    Component, Node, Element: HTMLElement, HTMLElement, HTMLTemplateElement, document,
    window: { location: { pathname: '/cart', reload() {} }, addEventListener() {}, removeEventListener() {} },
    ThemeEvents: { cartUpdate: 'c', discountUpdate: 'd', quantitySelectorUpdate: 'q' },
    CartUpdateEvent: class {}, DiscountUpdateEvent: class {}, CartAddEvent: class {}, QuantitySelectorUpdateEvent: class {},
    DialogOpenEvent: { eventName: 'dialog:open' },
    Theme: { routes: { cart_change_url: '/cart/change.js', cart_update_url: '/cart/update.js' } },
    cartPerformance: { createStartingMarker() {}, measureFromMarker() {} },
    fetchConfig: (_, c) => c, resetShimmer() {}, prefersReducedMotion: () => true, onAnimationEnd() {},
    startViewTransition: (f) => f(), morphSection() {}, sectionRenderer: {},
    DOMParser: class { parseFromString() { return { querySelector: () => null, querySelectorAll: () => [] }; } },
    fetch: async (url, { body }) => { gesendet.push({ url, ...JSON.parse(body) }); return { text: async () => '{"sections":{}}' }; },
    console: { error() {} },
  };
  const Klasse = new Function(...Object.keys(env), quelle + '\nreturn CartItemsComponent;')(...Object.values(env));
  const teil = new Klasse();
  teil.refs = { cartItemRows: keys.map(zeile), quantitySelectors: [] };
  teil.connectedCallback();
  const menge = (cartLine, quantity) => horcher.q({ target: new Node(), detail: { quantity, cartLine } });
  return { teil, menge, gesendet };
}
const warten = (ms) => new Promise((r) => setTimeout(r, ms));
const kurz = (g) => g.map(({ id, line, quantity }) => ({ id, line, quantity }));

test('Menge tippen und sofort entfernen: die nachgerueckte Zeile bekommt nichts', async () => {
  const { teil, menge, gesendet } = aufbau(['a:1', 'b:2', 'c:3']);
  menge(1, 7);
  teil.onLineItemRemove(1);
  await warten(400);
  assert.deepEqual(kurz(gesendet), [{ id: 'a:1', line: undefined, quantity: 0 }]);
});

test('Zwei Zeilen schnell nacheinander: beide Aenderungen kommen an, je mit ihrem Key', async () => {
  const { menge, gesendet } = aufbau(['a:1', 'b:2']);
  menge(1, 2);
  menge(2, 5);
  await warten(400);
  assert.deepEqual(kurz(gesendet), [
    { id: 'a:1', line: undefined, quantity: 2 },
    { id: 'b:2', line: undefined, quantity: 5 },
  ]);
});

test('Mehrfach "+" in derselben Zeile bleibt eine Anfrage mit der letzten Menge', async () => {
  const { menge, gesendet } = aufbau(['a:1', 'b:2']);
  menge(1, 2);
  menge(1, 3);
  menge(1, 4);
  await warten(400);
  assert.deepEqual(kurz(gesendet), [{ id: 'a:1', line: undefined, quantity: 4 }]);
});

test('Aenderung wartet, davor wird eine andere Zeile entfernt: der Key bleibt richtig', async () => {
  const { teil, menge, gesendet } = aufbau(['a:1', 'b:2', 'c:3']);
  menge(3, 9);
  teil.onLineItemRemove(1);
  await warten(400);
  assert.deepEqual(kurz(gesendet), [
    { id: 'a:1', line: undefined, quantity: 0 },
    { id: 'c:3', line: undefined, quantity: 9 },
  ]);
});

test('Doppelklick auf "In den Warenkorb": Sperre bis zur Antwort, danach wieder frei', () => {
  const form = lies('product-form.js');
  const teil = form.slice(form.indexOf('#processAddToCart(overrideVariantId'), form.indexOf('#processBatchAddToCart(items)'));
  assert.match(teil, /^[^{]*{\s*if \(this\.#legtEin\) return;/);
  assert.ok(teil.indexOf('this.#legtEin = true') < teil.indexOf('fetch(Theme.routes.cart_add_url'));
  assert.match(teil, /\.finally\(\(\) => {\s*this\.#legtEin = false;/);
});
