import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync('assets/paginated-list.js', 'utf8')
  .replace(/^import .*;\n/gm, '')
  .replace('export default class PaginatedList', 'class PaginatedList');
const pageHTML = page => `<ul ref="grid"><li ref="cards[]" data-page="${page}"></li></ul>`;
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
};

function setup(renderPage, page = 1) {
  const navigations = [], historyUrls = [], added = [], listeners = new Map();
  const location = {
    href: `https://shop.test/search?q=grauer+Teppichboden&type=product&filter.color=grau&filter.color=beige&sort_by=relevance&page=${page}#raster`,
    assign: url => navigations.push(url),
  };
  let onIntersection;
  const document = {
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: name => listeners.delete(name),
  };
  class Component {
    connectedCallback() {}
    disconnectedCallback() {}
    querySelector() { return {}; }
    getAttribute() { return 'alte-main-section'; }
  }
  const context = vm.createContext({
    Component, URL, Map,
    sectionRenderer: { getSectionHTML: renderPage },
    requestIdleCallback() {},
    viewTransition: {},
    ThemeEvents: { FilterUpdate: 'filter:update' },
    PaginatedListAspectRatioHelper: class { processNewElements() {} },
    IntersectionObserver: class {
      constructor(callback) { onIntersection = callback; }
      observe() {}
      disconnect() {}
    },
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout() {},
    DOMParser: class {
      parseFromString(html) {
        const match = html.match(/<ul ref="grid"><li ref="cards\[\]" data-page="(\d+)"/);
        return { querySelector: () => match ? { querySelectorAll: () => [{ dataset: { page: match[1] } }] } : null };
      }
    },
    document,
    window: { location, scrollY: 150, scrollTo() {} },
    history: { state: null, replaceState: (state, unused, url) => { historyUrls.push(url); location.href = url; } },
  });
  vm.runInContext(`${source}\nglobalThis.PaginatedList = PaginatedList;`, context);
  const list = new context.PaginatedList();
  list.isConnected = true;
  const firstCard = { dataset: { page: String(page) }, getBoundingClientRect: () => ({ top: 0 }) };
  const grid = {
    dataset: { lastPage: '4' },
    firstElementChild: firstCard,
    querySelector: () => firstCard,
    append: (...items) => { added.push(...items); list.refs.cards.push(...items); },
    prepend: (...items) => { added.push(...items); list.refs.cards.unshift(...items); },
  };
  list.refs = { grid, cards: [firstCard], viewMoreNext: {}, viewMorePrevious: {} };
  list.connectedCallback();
  return {
    list, location, navigations, historyUrls, added, document,
    intersect: async (direction, { ohneVerlassen = false } = {}) => {
      // Die Vorseite kommt erst, nachdem die Marke einmal aus dem Bild war (Aufgabe 3024).
      if (direction === 'previous' && !ohneVerlassen) {
        await onIntersection([{ target: list.refs.viewMorePrevious, isIntersecting: false }]);
      }
      await onIntersection([{ target: list.refs[direction === 'next' ? 'viewMoreNext' : 'viewMorePrevious'], isIntersecting: true }]);
      await flush();
    },
    filterUpdate: () => listeners.get('filter:update')(),
  };
}

for (const direction of ['next', 'previous']) {
  test(`${direction}: erfolgreiches Nachladen ergaenzt das Raster ohne Seitennavigation`, async () => {
    const state = setup(async (id, cache, url) => pageHTML(Number(url.searchParams.get('page'))), direction === 'next' ? 1 : 2);
    await flush();
    await state.intersect(direction);
    assert.deepEqual(state.navigations, []);
    assert.equal(state.added.length, 1);
    assert.equal(state.added[0].dataset.page, direction === 'next' ? '2' : '1');
    assert.equal(new URL(state.historyUrls[0]).searchParams.get('page'), direction === 'next' ? '2' : '1');
  });

  for (const failure of ['alte Section', 'leere Sectionantwort', 'Netzfehler']) {
    test(`${direction}: ${failure} navigiert erst beim aktiven Nachladen zur normalen Zielseite`, async () => {
      const state = setup(async (id, cache, url) => {
        url.searchParams.set('section_id', id);
        if (failure === 'Netzfehler') throw new TypeError('Failed to fetch');
        if (failure === 'leere Sectionantwort') return '';
        return '<h1>Section not found</h1>';
      }, direction === 'next' ? 1 : 2);
      await flush();
      assert.deepEqual(state.navigations, [], 'Hintergrund-Prefetch darf nicht navigieren');
      await state.intersect(direction);
      assert.equal(state.navigations.length, 1);
      const target = new URL(state.navigations[0]);
      assert.equal(target.pathname, '/search');
      assert.equal(target.searchParams.get('q'), 'grauer Teppichboden');
      assert.equal(target.searchParams.get('type'), 'product');
      assert.deepEqual(target.searchParams.getAll('filter.color'), ['grau', 'beige']);
      assert.equal(target.searchParams.get('sort_by'), 'relevance');
      assert.equal(target.searchParams.get('page'), direction === 'next' ? '2' : '1');
      assert.equal(target.hash, '#raster');
      assert.equal(target.searchParams.has('section_id'), false);
      assert.deepEqual(state.historyUrls, []);
    });
  }
}

for (const changed of ['URL', 'entferntes Element', 'neue Filtergeneration']) {
  test(`Verspaeteter Fehler nach ${changed} loest keine Navigation aus`, async () => {
    let calls = 0;
    const pending = deferred();
    const state = setup(async () => {
      if (++calls === 1) throw new TypeError('Prefetch failed');
      return pending.promise;
    });
    await flush();
    const active = state.intersect('next');
    await flush();
    if (changed === 'URL') state.location.href = 'https://shop.test/collections/vinylboden';
    if (changed === 'entferntes Element') { state.list.isConnected = false; state.list.disconnectedCallback(); }
    if (changed === 'neue Filtergeneration') state.filterUpdate();
    pending.reject(new TypeError('Old request failed'));
    await active;
    await flush();
    assert.deepEqual(state.navigations, []);
    assert.deepEqual(state.historyUrls, []);
  });
}

test('Ein abgebrochener aktiver Abruf erzwingt keine Seitennavigation', async () => {
  let calls = 0;
  const state = setup(async () => {
    if (++calls === 1) throw new TypeError('Prefetch failed');
    throw Object.assign(new Error('Request aborted'), { name: 'AbortError' });
  });
  await flush();
  await state.intersect('next');
  assert.deepEqual(state.navigations, []);
  assert.deepEqual(state.historyUrls, []);
});

test('Ein aelterer Abruf beendet den neueren aktiven Abruf derselben Seite nicht vorzeitig', async () => {
  const older = deferred(), newer = deferred();
  let calls = 0;
  const state = setup(async () => {
    calls++;
    if (calls === 1) throw new TypeError('Prefetch failed');
    return calls === 2 ? older.promise : newer.promise;
  });
  await flush();
  const first = state.intersect('next');
  await flush();
  const second = state.intersect('next');
  await flush();
  older.reject(new TypeError('Older request failed'));
  await first;
  assert.deepEqual(state.navigations, []);
  assert.equal(state.added.length, 0);
  newer.resolve(pageHTML(2));
  await second;
  await flush();
  assert.deepEqual(state.navigations, []);
  assert.equal(state.added.length, 1);
});

test('Einstieg auf Seite 2: die Vorseite wird nicht sofort eingesetzt, erst nach dem Zurueckblaettern (Aufgabe 3024)', async () => {
  const state = setup(async (id, cache, url) => pageHTML(Number(url.searchParams.get('page'))), 2);
  await flush();
  await state.intersect('previous', { ohneVerlassen: true });
  assert.deepEqual(state.added, [], 'Marke beim Laden im Bild: nichts einsetzen');
  assert.deepEqual(state.historyUrls, [], 'Adresse bleibt auf Seite 2');
  await state.intersect('previous');
  assert.equal(state.added.length, 1);
  assert.equal(state.added[0].dataset.page, '1');
});

// ─── Blaetterlink unter dem Raster (Aufgabe 3531) ─────────────────────
// Im Quelltext steht der Link auf die naechste Seite. Laedt das Raster Seiten nach,
// zeigt er auf die naechste noch nicht geladene; nach der letzten entfaellt er.
function mitBlaetterlink(page) {
  const state = setup(async (id, cache, url) => pageHTML(Number(url.searchParams.get('page'))), page);
  const link = {
    href: `/search?page=${page + 1}`, entfernt: false,
    setAttribute(name, value) { this[name] = value; },
    remove() { this.entfernt = true; delete state.list.refs.tpBlaetterlink; },
  };
  state.list.refs.tpBlaetterlink = link;
  return { state, link };
}

test('Blaetterlink: nach dem Nachladen zeigt er auf die naechste noch nicht geladene Seite, Suche und Filter bleiben', async () => {
  const { state, link } = mitBlaetterlink(1);
  await flush();
  await state.intersect('next');
  assert.equal(link.href, '/search?q=grauer+Teppichboden&type=product&filter.color=grau&filter.color=beige&sort_by=relevance&page=3');
  await state.intersect('next');
  assert.equal(new URL(link.href, 'https://shop.test').searchParams.get('page'), '4');
  assert.equal(link.entfernt, false);
});

test('Blaetterlink: ist die letzte Seite geladen, entfaellt er', async () => {
  const { state, link } = mitBlaetterlink(3);
  await flush();
  await state.intersect('next');
  assert.equal(state.added.length, 1);
  assert.equal(link.entfernt, true);
});

test('Blaetterlink: steht der Fokus darauf, bleibt er stehen statt den Fokus an den Seitenanfang zu werfen', async () => {
  const { state, link } = mitBlaetterlink(3);
  state.document.activeElement = link;
  await flush();
  await state.intersect('next');
  assert.equal(state.added.length, 1);
  assert.equal(link.entfernt, false);
  assert.equal(link.href, '/search?page=4', 'zeigt weiter auf die letzte Seite');
});

test('Blaetterlink: das Zurueckblaettern laesst ihn unveraendert, ohne Link laeuft das Nachladen wie bisher', async () => {
  const { state, link } = mitBlaetterlink(2);
  await flush();
  await state.intersect('previous');
  assert.equal(state.added[0].dataset.page, '1');
  assert.equal(link.href, '/search?page=3');
  assert.equal(link.entfernt, false);
});

// ─── Zurueck vom Produkt (Shop-Pruefung 2026-12-22) ───────────────────
function rueckkehr({ state = { tpRuecksprung: true }, hash = '#karte-7', imRaster = true, readyState = 'loading' } = {}) {
  const hoerer = new Map();
  const spruenge = [];
  const karte = { scrollIntoView: opt => spruenge.push(opt.block) };
  const history = { state, scrollRestoration: 'auto' };
  const spaeter = [];
  const context = vm.createContext({
    Component: class { connectedCallback() {} contains() { return imRaster; } querySelector() { return null; } getAttribute() { return 'x'; } },
    URL, Map, sectionRenderer: { getSectionHTML: async () => '' }, requestIdleCallback() {}, viewTransition: {},
    ThemeEvents: { FilterUpdate: 'filter:update' }, PaginatedListAspectRatioHelper: class {},
    setTimeout: fn => spaeter.push(fn),
    IntersectionObserver: class { observe() {} }, history,
    document: { readyState, addEventListener() {}, getElementById: id => id === 'karte-7' ? { closest: () => karte } : null },
    window: {
      location: { href: `https://shop.test/collections/a?page=2${hash}`, hash },
      addEventListener: (name, fn) => hoerer.set(name, fn), removeEventListener: name => hoerer.delete(name),
    },
  });
  vm.runInContext(`${source}\nglobalThis.PaginatedList = PaginatedList;`, context);
  const list = new context.PaginatedList();
  list.refs = { cards: [] };
  list.connectedCallback();
  return { spruenge, hoerer, history, spaeter };
}

test('Rueckkehr springt zur angetippten Karte und zieht nach dem Laden einmal nach', () => {
  const r = rueckkehr();
  assert.deepEqual(r.spruenge, ['center']);
  assert.equal(r.history.scrollRestoration, 'manual');
  r.hoerer.get('load')();
  assert.deepEqual(r.spruenge, ['center', 'center']);
  assert.equal(r.history.scrollRestoration, 'manual', 'waehrend des Ladens darf der Browser nicht eingreifen');
  r.spaeter.forEach(fn => fn());
  assert.equal(r.history.scrollRestoration, 'auto');
});

test('Rueckkehr: bewegt der Kunde die Seite selbst, wird nicht mehr nachgezogen', () => {
  const r = rueckkehr();
  r.hoerer.get('touchstart')();
  r.hoerer.get('load')();
  assert.deepEqual(r.spruenge, ['center']);
});

test('Kein Sprung ohne Merker, ohne Anker oder zu einer Karte ausserhalb des Rasters', () => {
  for (const fall of [{ state: null }, { hash: '' }, { hash: '#fremd' }, { imRaster: false }]) {
    assert.deepEqual(rueckkehr(fall).spruenge, [], JSON.stringify(fall));
  }
});

test('Nachladen haengt keine Verlaufseintraege an, die Karte setzt den Merker', () => {
  assert.doesNotMatch(source, /pushState/);
  const karte = readFileSync('assets/product-card.js', 'utf8');
  assert.match(karte, /replaceState\(\{ tpRuecksprung: true \}/);
  assert.match(karte, /scrollRestoration = 'manual'/);
});
