// Schnellsuche (assets/tp-suche.js) und Handy-Suchfenster (assets/predictive-search.js):
// - Geschlossenes Dropdown bleibt zu, auch wenn die Antwort einer laufenden Anfrage
//   erst danach ankommt (Escape, Tab, Klick daneben).
// - Nach einem Fehlerhinweis laedt erneutes Fokussieren neu, statt den Hinweis zu zeigen.
// - "Meinten Sie"-Links und das Handy-Suchfenster suchen auch Ratgeber-Artikel.
// Geladen wird das echte Skript mit einem kleinen DOM-Ersatz; es wird nichts abgerufen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const lies = (datei) => readFileSync(new URL(`../../${datei}`, import.meta.url), 'utf8');

class El {
  constructor(tag = 'div', sel = []) {
    this.tagName = String(tag).toUpperCase();
    this.sel = sel;
    this.children = [];
    this.parentElement = null;
    this.attrs = {};
    this.dataset = {};
    this.hidden = false;
    this.className = '';
    this.textContent = '';
    this.horcher = {};
    const klassen = new Set();
    this.classList = {
      add: (...k) => k.forEach((x) => klassen.add(x)),
      remove: (...k) => k.forEach((x) => klassen.delete(x)),
      contains: (k) => klassen.has(k),
    };
  }
  get childElementCount() { return this.children.length; }
  append(...kinder) { for (const k of kinder) { k.parentElement = this; this.children.push(k); } }
  appendChild(k) { this.append(k); return k; }
  prepend(k) { k.parentElement = this; this.children.unshift(k); }
  replaceChildren(...kinder) { this.children = []; this.append(...kinder); }
  matches(s) {
    if (this.sel.includes(s) || s === this.tagName.toLowerCase()) return true;
    return s.startsWith('.') && this.className.split(' ').includes(s.slice(1));
  }
  *alle() { for (const k of this.children) { yield k; yield* k.alle(); } }
  querySelector(s) { for (const e of this.alle()) if (e.matches(s)) return e; return null; }
  querySelectorAll(s) { return [...this.alle()].filter((e) => e.matches(s)); }
  closest(s) { for (let e = this; e; e = e.parentElement) if (e.matches(s)) return e; return null; }
  contains(x) { for (let e = x; e; e = e.parentElement) if (e === this) return true; return false; }
  getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }
  setAttribute(n, w) { this.attrs[n] = String(w); }
  removeAttribute(n) { delete this.attrs[n]; }
  addEventListener(typ, fn) { (this.horcher[typ] ??= []).push(fn); }
  cloneNode() { const c = new El(this.tagName, this.sel); c.attrs = { ...this.attrs }; return c; }
}

function buehne() {
  const timer = new Map();
  let naechste = 0;
  const anfragen = [];
  const docHorcher = {};
  const ereignisse = [];
  let synonyme = null;
  let Klasse = null;
  const ctx = vm.createContext({
    HTMLElement: El, Element: El, Node: El, NodeFilter: { SHOW_TEXT: 4 },
    AbortController, URL, URLSearchParams, JSON, Array, Map, Number, String, RegExp,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    Event: class { constructor(type) { this.type = type; } },
    customElements: { get: () => undefined, define: (_n, k) => { Klasse = k; } },
    setTimeout: (fn) => { naechste += 1; timer.set(naechste, fn); return naechste; },
    clearTimeout: (id) => { timer.delete(id); },
    requestAnimationFrame: () => 0,
    window: {
      location: { origin: 'https://shop.example' },
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      addEventListener() {},
    },
    document: {
      createElement: (tag) => new El(tag),
      addEventListener: (typ, fn) => { (docHorcher[typ] ??= []).push(fn); },
      dispatchEvent: (e) => { ereignisse.push(e); },
      querySelector: (s) => (s === '.tp-hs script[data-tp-synonyme]' ? synonyme : null),
      getElementById: () => null,
    },
    fetch: (url, { signal }) => new Promise((resolve, reject) => {
      anfragen.push({ url, resolve, reject });
      signal.addEventListener('abort', () => {
        const fehler = new Error('abgebrochen');
        fehler.name = 'AbortError';
        reject(fehler);
      });
    }),
    DOMParser: class {
      parseFromString() {
        return { querySelector: (s) => {
          if (s !== '.tp-se') return null;
          const knoten = new El('div', ['.tp-se']);
          knoten.setAttribute('data-tp-produkte', '3');
          return knoten;
        } };
      }
    },
  });
  vm.runInContext(lies('assets/tp-suche.js'), ctx);

  const komp = new Klasse();
  const form = new El('form', ['form']);
  const input = new El('input', ['input[type="search"]']);
  input.value = '';
  form.append(input);
  const panel = new El('div', ['.tp-hs__panel']);
  panel.id = 'tp-hs-panel';
  panel.hidden = true;
  const ergebnisse = new El('div', ['[data-tp-ergebnisse]']);
  panel.append(ergebnisse);
  komp.append(form, panel);
  komp.connectedCallback();

  const ticken = () => { for (const [id, fn] of [...timer]) { timer.delete(id); fn(); } };
  const warten = () => new Promise((r) => setImmediate(r));
  const tippen = (text) => { input.value = text; input.horcher.input[0](); ticken(); };
  const fokus = () => { input.horcher.focus[0](); ticken(); };
  const taste = (key) => input.horcher.keydown[0]({ key, preventDefault() {} });
  const fokusWeg = () => komp.horcher.focusout[0]({ relatedTarget: new El('a') });
  const antworten = async (nr, ok = true) => {
    anfragen[nr].resolve({ ok, status: ok ? 200 : 500, text: async () => '<div class="tp-se"></div>' });
    await warten(); await warten();
  };
  return {
    ctx, panel, ergebnisse, input, anfragen, ereignisse, docHorcher,
    setzeSynonyme: (el) => { synonyme = el; },
    tippen, fokus, taste, fokusWeg, antworten, ticken, warten,
  };
}

test('Tab weg waehrend die Anfrage laeuft: spaete Antwort oeffnet das Dropdown nicht wieder', async () => {
  const b = buehne();
  b.tippen('teppichboden');
  assert.equal(b.anfragen.length, 1, 'Anfrage gestartet');
  b.fokusWeg();
  await b.antworten(0);
  assert.equal(b.panel.hidden, true, 'bleibt zu');
  assert.equal(b.input.getAttribute('aria-expanded'), 'false');
  assert.equal(b.input.getAttribute('aria-busy'), null, 'keine Ladeanzeige');
  // Wieder ins Feld: neuer Abruf, keine alten Treffer als aktuelle.
  b.fokus();
  assert.equal(b.anfragen.length, 2, 'neuer Abruf beim Fokus');
  await b.antworten(1);
  assert.equal(b.panel.hidden, false);
  assert.ok(b.ergebnisse.querySelector('.tp-se'));
});

test('Escape bei offenem Dropdown und laufender Anfrage: bleibt zu, auch bei Fehlerantwort', async () => {
  const b = buehne();
  b.tippen('teppich');
  await b.antworten(0);
  assert.equal(b.panel.hidden, false, 'erste Treffer offen');
  b.tippen('teppichboden');
  assert.equal(b.anfragen.length, 2);
  b.taste('Escape');
  assert.equal(b.panel.hidden, true);
  await b.antworten(1, false);
  assert.equal(b.panel.hidden, true, 'auch der Fehlerzweig oeffnet nicht');
  assert.equal(b.ergebnisse.querySelector('.tp-hs__hinweis'), null, 'kein Fehlerhinweis');
});

test('Schliessen ohne laufende Anfrage: Treffer bleiben, erneuter Fokus zeigt sie ohne neuen Abruf', async () => {
  const b = buehne();
  b.tippen('vinyl');
  await b.antworten(0);
  b.fokusWeg();
  assert.equal(b.panel.hidden, true);
  b.fokus();
  assert.equal(b.anfragen.length, 1, 'kein neuer Abruf');
  assert.equal(b.panel.hidden, false);
  const suchen = b.ereignisse.filter((e) => e.type === 'tp:suche');
  assert.equal(suchen.at(-1).detail.begriff, 'vinyl');
});

test('Fehlerhinweis bleibt nicht haengen: erneuter Fokus laedt neu', async () => {
  const b = buehne();
  b.tippen('vinyl');
  await b.antworten(0, false);
  assert.ok(b.ergebnisse.querySelector('.tp-hs__hinweis'), 'Fehlerhinweis sichtbar');
  assert.equal(b.panel.hidden, false);
  b.fokusWeg();
  b.fokus();
  assert.equal(b.anfragen.length, 2, 'neuer Versuch');
  await b.antworten(1);
  assert.ok(b.ergebnisse.querySelector('.tp-se'), 'echte Treffer statt Hinweis');
});

test('"Meinten Sie"-Links suchen dieselben Typen wie die uebrigen Suchwege, also auch Ratgeber', () => {
  const b = buehne();
  const regeln = new El('script');
  regeln.textContent = JSON.stringify('auslegware: Teppichboden');
  b.setzeSynonyme(regeln);
  const ziel = new El('div');
  const treffer = new El('div', ['.tp-se']);
  ziel.append(treffer);
  b.docHorcher['tp:suchfenster:treffer'][0]({ detail: { begriff: 'auslegware', ziel } });
  const chip = treffer.querySelector('a');
  assert.ok(chip, 'Chip vorhanden');
  const url = new URL(chip.href);
  assert.equal(url.searchParams.get('q'), 'Teppichboden');
  assert.equal(url.searchParams.get('type'), 'product,collection,page,article');
});

test('Handy-Suchfenster fragt Ratgeber-Artikel mit ab', async () => {
  const quelle = lies('assets/predictive-search.js');
  const start = quelle.indexOf('  async #getSearchResults(searchTerm) {');
  assert.ok(start > 0);
  const ende = quelle.indexOf('\n  }\n', start) + 4;
  const code = quelle
    .slice(start, ende)
    .replace('async #getSearchResults', 'async function getSearchResults')
    .replace('this.#createAbortController()', 'this.createAbortController()')
    .replace('this.#resetScrollPositions()', 'this.resetScrollPositions()');
  let gefragt = null;
  const ctx = vm.createContext({
    Theme: { routes: { predictive_search_url: '/search/suggest' } },
    location: { origin: 'https://shop.example' },
    URL,
    sectionRenderer: { getSectionHTML: (_id, _cache, url) => { gefragt = url; return Promise.resolve(''); } },
    morph() {},
    document: { dispatchEvent() {} },
    CustomEvent: class {},
  });
  vm.runInContext(`${code}\nglobalThis.holen = getSearchResults;`, ctx);
  await ctx.holen.call(
    {
      dataset: { sectionId: 'predictive-search' },
      refs: { predictiveSearchResults: {} },
      createAbortController: () => new AbortController(),
      resetScrollPositions() {},
    },
    'teppichboden ausmessen'
  );
  assert.ok(gefragt, 'Anfrage gebaut');
  const typen = (gefragt.searchParams.get('resources[type]') || '').split(',');
  assert.ok(typen.includes('article'), 'article angefragt');
  for (const t of ['product', 'collection', 'query', 'page']) assert.ok(typen.includes(t), `${t} bleibt`);
  assert.equal(gefragt.searchParams.get('resources[limit_scope]'), 'each');
});
