import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Suchfenster (Befund 23.12.2026): Laedt assets/predictive-search.js spaet
// (Produktseite, langsames Netz) und der Kunde hat schon getippt, leerte der
// Leerzustand "Zuletzt angesehen" das Feld - "vinyl eiche" war weg. Ohne
// angesehenes Produkt blieb der Text, aber es kamen keine Vorschlaege.
// Ausgefuehrt wird die echte Klasse mit falschen Theme-Modulen.
const source = readFileSync(new URL('../../assets/predictive-search.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '');

function aufbau({ text = '', angesehen = [] } = {}) {
  const anfragen = [];
  const leerlauf = [];
  const ctx = {
    console, URL, AbortController, Promise,
    location: { origin: 'https://shop.example', href: 'https://shop.example/products/beispiel' },
    window: { location: { href: 'https://shop.example/products/beispiel' } },
    document: { addEventListener() {}, dispatchEvent() {} },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    DOMParser: class { parseFromString() { return { querySelector: () => ({ prepend() {} }), getElementById: () => null }; } },
    Theme: { routes: { predictive_search_url: '/search/suggest', search_url: '/search' } },
    Component: class { connectedCallback() {} disconnectedCallback() {} closest() { return null; } addEventListener() {} querySelector() { return null; } querySelectorAll() { return []; } },
    debounce: (fn) => fn,
    requestIdleCallback: (fn) => leerlauf.push(fn),
    onAnimationEnd() {}, prefersReducedMotion: () => false,
    sectionRenderer: { getSectionHTML(id, cache, url) { anfragen.push({ id, q: url.searchParams.get('q') }); return Promise.resolve('<div></div>'); } },
    morph() {},
    requestAnimationFrame: (fn) => fn(),
    RecentlyViewed: { getProducts: () => angesehen },
    DialogCloseEvent: { eventName: 'dialog:close' }, DialogOpenEvent: { eventName: 'dialog:open' }, DialogComponent: class {},
    customElements: { get: () => null, define(name, klasse) { ctx.Klasse = klasse; } }
  };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  const el = new ctx.Klasse();
  el.dataset = { sectionId: 'predictive-search' };
  el.refs = {
    searchInput: { value: text, focus() {}, setAttribute() {}, removeAttribute() {} },
    resetButton: { hidden: true },
    predictiveSearchResults: { querySelector: () => null }
  };
  return { el, anfragen, leerlauf };
}

const warten = () => new Promise(r => setImmediate(r));

test('spaeter Start mit getipptem Text und angesehenem Produkt: Text bleibt, Vorschlaege dazu', async () => {
  const { el, anfragen, leerlauf } = aufbau({ text: 'vinyl eiche', angesehen: ['111'] });
  el.connectedCallback();
  leerlauf.forEach(fn => fn());
  await warten();
  assert.equal(el.refs.searchInput.value, 'vinyl eiche');
  assert.equal(el.refs.resetButton.hidden, false);
  assert.deepEqual(anfragen.map(a => a.q), ['vinyl eiche']);
});

test('spaeter Start mit getipptem Text ohne angesehenes Produkt: Vorschlaege erscheinen', async () => {
  const { el, anfragen } = aufbau({ text: 'vinyl eiche' });
  el.connectedCallback();
  await warten();
  assert.equal(el.refs.searchInput.value, 'vinyl eiche');
  assert.deepEqual(anfragen.map(a => a.q), ['vinyl eiche']);
});

test('Leerzustand im Leerlauf ueberschreibt Text nicht, der erst nach dem Start getippt wurde', async () => {
  const { el, anfragen, leerlauf } = aufbau({ angesehen: ['111'] });
  el.connectedCallback();
  el.refs.searchInput.value = 'teppich';
  leerlauf.forEach(fn => fn());
  await warten();
  assert.equal(el.refs.searchInput.value, 'teppich');
  assert.equal(anfragen.length, 0);
});

test('Normalfall: leeres Feld und angesehenes Produkt laden den Leerzustand wie bisher', async () => {
  const { el, anfragen, leerlauf } = aufbau({ angesehen: ['111'] });
  el.connectedCallback();
  assert.equal(leerlauf.length, 1);
  leerlauf.forEach(fn => fn());
  await warten();
  assert.equal(anfragen[0].id, 'predictive-search-empty');
  assert.equal(el.refs.searchInput.value, '');
});

test('Normalfall: leeres Feld ohne angesehenes Produkt laedt nichts', async () => {
  const { el, anfragen, leerlauf } = aufbau();
  el.connectedCallback();
  await warten();
  assert.equal(leerlauf.length, 0);
  assert.equal(anfragen.length, 0);
});
