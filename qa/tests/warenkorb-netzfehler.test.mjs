// Pruefung 23.12.2026 (SHOP-FIX-B): Bei Netzausfall, 5xx/HTML-Antwort und
// Zeitueberschreitung verschwand im Warenkorb die Zeile trotzdem, die
// Ladeanzeige blieb stehen und es kam keine Meldung; der Kaufknopf zeigte
// "hinzugefuegt" ohne Fehlermeldung. Gefahren mit dem echten
// assets/component-cart-items.js und assets/product-form.js; nur Importe und
// ein kleines Ersatz-DOM sind Attrappen. Gegenprobe: der Erfolgsfall bleibt
// optimistisch und unveraendert. Es wird bewusst nichts nachgeladen; was der
// Kunde sieht und was zur Kasse geht, prueft warenkorb-netzfehler-kasse.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const lies = (datei) => readFileSync(new URL('../../' + datei, import.meta.url), 'utf8');
const ohneModul = (q) =>
  q
    .replace(/^import[\s\S]*?from '[^']+';$/gm, '')
    .replace(/^export /gm, '')
    .replace(/^if \(!customElements\.get[\s\S]*?^}$/gm, '');

const gruppenRoot = {};
new Function('window', lies('assets/tp-cart-gruppen.js'))(gruppenRoot);

const de = JSON.parse(lies('locales/de.json').replace(/^\/\*[\s\S]*?\*\//, '')).tp_warenkorb;
const T = {
  added: 'Hinzugefügt',
  tp_warenkorb_netzfehler_hinzufuegen: de.netzfehler_hinzufuegen,
  tp_warenkorb_zeitueberschreitung_hinzufuegen: de.zeitueberschreitung_hinzufuegen,
  tp_warenkorb_netzfehler_aendern: de.netzfehler_aendern,
};
const kurzTimer = (f, ms) => {
  const t = setTimeout(f, ms);
  t.unref?.();
  return t;
};
const warten = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- kleines Ersatz-DOM ----------
class Node {
  static DOCUMENT_POSITION_FOLLOWING = 4;
  parentNode = null;
  childNodes = [];
  get nextSibling() {
    const g = this.parentNode?.childNodes ?? [];
    return g[g.indexOf(this) + 1] ?? null;
  }
  get isConnected() {
    let n = this;
    while (n.parentNode) n = n.parentNode;
    return n.istWurzel === true;
  }
  appendChild(n) {
    n.parentNode?.childNodes.splice(n.parentNode.childNodes.indexOf(n), 1);
    n.parentNode = this;
    this.childNodes.push(n);
    return n;
  }
  insertBefore(n, ref) {
    if (!ref) return this.appendChild(n);
    n.parentNode?.childNodes.splice(n.parentNode.childNodes.indexOf(n), 1);
    n.parentNode = this;
    this.childNodes.splice(this.childNodes.indexOf(ref), 0, n);
    return n;
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1);
    this.parentNode = null;
  }
  replaceChildren(...neu) {
    for (const k of [...this.childNodes]) k.remove();
    for (const k of neu) this.appendChild(k);
  }
  #reihe() {
    const liste = [];
    let n = this;
    while (n) {
      liste.unshift(n);
      n = n.parentNode;
    }
    return liste;
  }
  compareDocumentPosition(b) {
    if (b === this) return 0;
    const ra = this.#reihe();
    const rb = b.#reihe();
    let i = 0;
    while (ra[i] === rb[i]) i++;
    const g = ra[i - 1].childNodes;
    return g.indexOf(rb[i]) > g.indexOf(ra[i]) ? Node.DOCUMENT_POSITION_FOLLOWING : 2;
  }
}
class HTMLElement extends Node {
  dataset = {};
  attrs = {};
  klassen = new Set();
  style = { setProperty() {}, removeProperty() {} };
  clientHeight = 40;
  textContent = '';
  classList = {
    add: (...k) => k.forEach((x) => this.klassen.add(x)),
    remove: (...k) => k.forEach((x) => this.klassen.delete(x)),
    contains: (k) => this.klassen.has(k),
    toggle: (k, an) => (an ? this.klassen.add(k) : this.klassen.delete(k)),
  };
  constructor(attrs = {}, klassen = []) {
    super();
    Object.assign(this.attrs, attrs);
    klassen.forEach((k) => this.klassen.add(k));
  }
  getAttribute(n) {
    return this.attrs[n] ?? null;
  }
  removeAttribute(n) {
    delete this.attrs[n];
    if (n === 'data-added') delete this.dataset.added;
  }
  #passt(sel) {
    let m;
    if ((m = sel.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/))) {
      const name = m[1];
      if (name.startsWith('data-')) {
        const k = name.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase());
        return m[2] === undefined ? k in this.dataset : this.dataset[k] === m[2];
      }
      return m[2] === undefined ? name in this.attrs : this.attrs[name] === m[2];
    }
    if (sel.startsWith('.')) return this.klassen.has(sel.slice(1));
    return this.tag === sel;
  }
  querySelectorAll(sel) {
    const teile = sel.split(' ');
    let menge = [this];
    for (const teil of teile) {
      const neu = [];
      const lauf = (n) => {
        for (const k of n.childNodes) {
          if (k instanceof HTMLElement && k.#passt(teil) && !neu.includes(k)) neu.push(k);
          lauf(k);
        }
      };
      menge.forEach(lauf);
      menge = neu;
    }
    return menge;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] ?? null;
  }
}
class HTMLInputElement extends HTMLElement {
  tag = 'input';
  value = '';
  defaultValue = '';
}
class HTMLTemplateElement extends HTMLElement {}

function zeile(key, gruppe = '') {
  const row = new HTMLElement({ ref: 'cartItemRows[]', 'data-key': key });
  row.dataset.key = key;
  row.dataset.parentKey = '';
  if (gruppe) {
    const g = new HTMLElement({ 'data-tp-gruppe': gruppe });
    g.dataset.tpGruppe = gruppe;
    row.appendChild(g);
  }
  const qs = row.appendChild(new HTMLElement({ ref: 'quantitySelectors[]' }));
  const input = qs.appendChild(new HTMLInputElement());
  input.value = input.defaultValue = '1';
  const box = row.appendChild(new HTMLElement({}, ['cart-items__error', 'hidden']));
  box.appendChild(new HTMLElement({}, ['cart-item__error-text']));
  return row;
}

// ---------- Warenkorb ----------
function warenkorb(zeilen, { antwort, transitionSpaeter = false } = {}) {
  const anfragen = [];
  const animationsEnde = [];
  const transitionen = [];
  const wurzel = new HTMLElement();
  wurzel.istWurzel = true;
  const template = new HTMLTemplateElement();
  template.content = new HTMLElement({}, ['leer']);

  class Component extends HTMLElement {
    dataset = { sectionId: 'cart' };
    connectedCallback() {}
    disconnectedCallback() {}
    addEventListener() {}
    removeEventListener() {}
    contains() {
      return false;
    }
    dispatchEvent() {}
    get refs() {
      return {
        cartItemRows: this.querySelectorAll('[data-key]'),
        quantitySelectors: this.querySelectorAll('[ref="quantitySelectors[]"]'),
        cartTotal: this.querySelector('[ref="cartTotal"]'),
      };
    }
    set refs(_) {}
  }
  const document = {
    addEventListener() {},
    removeEventListener() {},
    getElementById: (id) => (id === 'empty-cart-template' ? template : null),
    importNode: (n) => n,
    querySelector: () => null,
    querySelectorAll: () => [],
    activeElement: null,
  };
  const fetch = async (url, opt = {}) => {
    const u = String(url);
    anfragen.push(u);
    return antwort(JSON.parse(opt.body));
  };
  const env = {
    Component, Node, Element: HTMLElement, HTMLElement, HTMLInputElement, HTMLTemplateElement, document,
    window: { location: { pathname: '/cart', href: 'https://shop.test/cart', reload() { anfragen.push('neu laden'); } }, addEventListener() {}, removeEventListener() {}, TPCartGruppen: gruppenRoot.TPCartGruppen },
    ThemeEvents: { cartUpdate: 'c', discountUpdate: 'd', quantitySelectorUpdate: 'q' },
    CartUpdateEvent: class { constructor(...a) { this.a = a; } }, DiscountUpdateEvent: class {}, CartAddEvent: class {}, QuantitySelectorUpdateEvent: class {},
    DialogOpenEvent: { eventName: 'dialog:open' },
    Theme: { translations: T, routes: { cart_change_url: '/cart/change.js', cart_update_url: '/cart/update.js' } },
    cartPerformance: { createStartingMarker() {}, measureFromMarker() {} },
    fetchConfig: (_, c) => c,
    // wie utilities.js: nur, was gerade im Container haengt
    resetShimmer: (c) => c.querySelectorAll('[shimmer]').forEach((e) => e.removeAttribute('shimmer')),
    prefersReducedMotion: () => false,
    onAnimationEnd: (_, f) => animationsEnde.push(f),
    startViewTransition: (f) => (transitionSpaeter ? transitionen.push(f) : f()),
    morphSection() {},
    sectionRenderer: {},
    DOMParser: class { parseFromString() { return { querySelector: () => null }; } },
    fetch, AbortSignal, DOMException, setTimeout: kurzTimer, clearTimeout,
    console: { error() {} },
  };
  const Klasse = new Function(...Object.keys(env), ohneModul(lies('assets/component-cart-items.js')) + '\nreturn CartItemsComponent;')(
    ...Object.values(env)
  );
  const teil = new Klasse();
  wurzel.appendChild(teil);
  const tabelle = teil.appendChild(new HTMLElement());
  for (const z of zeilen) tabelle.appendChild(zeile(...z));
  // Summe wie text-component: shimmer() setzt das Attribut
  const summe = teil.appendChild(new HTMLElement({ ref: 'cartTotal' }));
  summe.shimmer = () => { summe.attrs.shimmer = ''; };
  teil.connectedCallback();
  const zustand = () => ({
    zeilen: teil.querySelectorAll('[data-key]').filter((r) => !r.classList.contains('removing')).map((r) => r.dataset.key),
    meldungen: teil
      .querySelectorAll('.cart-items__error')
      .filter((b) => !b.classList.contains('hidden'))
      .map((b) => b.querySelector('.cart-item__error-text').textContent),
    leer: teil.querySelector('.leer') !== null,
    shimmer: teil.querySelectorAll('[shimmer]').length,
  });
  return { teil, zustand, anfragen, animationsEnde, transitionen };
}

const netzaus = async () => { throw new TypeError('Failed to fetch'); };
const html502 = async () => ({ ok: false, status: 502, text: async () => '<html><body>502 Bad Gateway</body></html>' });
const zeitUeber = async () => { throw new DOMException('signal timed out', 'TimeoutError'); };
const FEHLER = { Netzausfall: netzaus, '502 mit HTML': html502, Zeitueberschreitung: zeitUeber };
const MELDUNG = de.netzfehler_aendern;

for (const [name, antwort] of Object.entries(FEHLER)) {
  // Nach 20 s ohne Antwort ist offen, ob gespeichert wurde: Stand zurueck, aber nichts behaupten.
  const meldungen = antwort === zeitUeber ? [] : [MELDUNG];
  test(`Entfernen bei ${name}: Zeile kommt zurueck, ${meldungen.length ? 'Meldung an der Zeile' : 'keine Behauptung'}, Ladeanzeige weg, nur eine Anfrage`, async () => {
    const w = warenkorb([['a:1'], ['b:2']], { antwort });
    w.teil.onLineItemRemove(1);
    await warten(5);
    w.animationsEnde.forEach((f) => f()); // Animation endet erst nach dem Fehlschlag
    assert.deepEqual(w.zustand(), { zeilen: ['a:1', 'b:2'], meldungen, leer: false, shimmer: 0 });
    assert.deepEqual(w.anfragen, ['/cart/change.js']);
  });
}

test('Gruppe (Massteppich mit Kettelservice) bei 502: beide Zeilen zurueck, in alter Reihenfolge', async () => {
  const w = warenkorb([['m:1', 'g1'], ['v:2'], ['k:3', 'g1']], { antwort: html502 });
  w.teil.onLineItemRemove(1);
  await warten(5);
  w.animationsEnde.forEach((f) => f());
  assert.deepEqual(w.zustand().zeilen, ['m:1', 'v:2', 'k:3']);
  assert.deepEqual(w.zustand().meldungen, [MELDUNG]);
  assert.deepEqual(w.anfragen, ['/cart/update.js']);
});

test('Letzter Artikel bei Netzausfall: kein Leer-Zustand, Zeile zurueck (auch wenn der Uebergang spaeter laeuft)', async () => {
  for (const transitionSpaeter of [false, true]) {
    const w = warenkorb([['a:1']], { antwort: netzaus, transitionSpaeter });
    w.teil.onLineItemRemove(1);
    await warten(5);
    w.transitionen.forEach((f) => f());
    assert.deepEqual(w.zustand(), { zeilen: ['a:1'], meldungen: [MELDUNG], leer: false, shimmer: 0 }, `spaeter=${transitionSpaeter}`);
  }
});

test('Mengenaenderung bei Netzausfall: alte Menge, Meldung, Ladeanzeige weg', async () => {
  const w = warenkorb([['a:1'], ['b:2']], { antwort: netzaus });
  w.teil.querySelector('[data-key="a:1"]').querySelector('input').value = '3';
  w.teil.updateQuantity({ line: 1, key: 'a:1', quantity: 3, action: 'change' });
  await warten(5);
  const z = w.zustand();
  assert.equal(z.shimmer, 0);
  assert.deepEqual(z.meldungen, [MELDUNG]);
  assert.equal(w.teil.querySelector('[data-key="a:1"]').querySelector('input').value, '1');
});

test('Letzter Artikel offline: die Summe blinkt nicht weiter (Ladeanzeige erst nach dem Zuruecksetzen geloescht)', async () => {
  const w = warenkorb([['a:1']], { antwort: netzaus });
  w.teil.onLineItemRemove(1);
  assert.equal(w.teil.querySelector('.leer') !== null, true, 'Leer-Zustand optimistisch gezeigt');
  await warten(5);
  assert.equal(w.zustand().shimmer, 0);
  assert.equal(w.teil.querySelector('[ref="cartTotal"]').getAttribute('shimmer'), null);
});

test('Zeitueberschreitung in Safari (AbortError): Menge zurueck, Meldung vom vorigen Versuch verschwindet', async () => {
  let mal = 0;
  const w = warenkorb([['a:1']], {
    antwort: async () => { throw mal++ ? new DOMException('Fetch is aborted', 'AbortError') : new TypeError('Load failed'); },
  });
  const plus = async () => {
    w.teil.querySelector('input').value = '3';
    w.teil.updateQuantity({ line: 1, key: 'a:1', quantity: 3, action: 'change' });
    await warten(5);
    assert.equal(w.teil.querySelector('input').value, '1');
  };
  await plus();
  assert.deepEqual(w.zustand().meldungen, [MELDUNG]);
  await plus();
  assert.deepEqual(w.zustand().meldungen, []);
});

test('Entfernen vom Shop abgelehnt: Zeile zurueck, Grund des Shops an der Zeile', async () => {
  const w = warenkorb([['a:1'], ['b:2']], { antwort: async () => ({ text: async () => JSON.stringify({ errors: 'Geht nicht' }) }) });
  w.teil.onLineItemRemove(1);
  await warten(5);
  w.animationsEnde.forEach((f) => f());
  assert.deepEqual(w.zustand(), { zeilen: ['a:1', 'b:2'], meldungen: ['Geht nicht'], leer: false, shimmer: 0 });
});

test('Gegenprobe Erfolg: Zeile geht optimistisch sofort weg, keine Meldung', async () => {
  const w = warenkorb([['a:1'], ['b:2']], {
    antwort: async () => ({ text: async () => JSON.stringify({ sections: { cart: '<div></div>' }, items: [] }) }),
  });
  w.teil.onLineItemRemove(1);
  assert.deepEqual(w.zustand().zeilen, ['b:2'], 'sofort, vor der Antwort');
  w.animationsEnde.forEach((f) => f());
  await warten(5);
  assert.deepEqual(w.zustand(), { zeilen: ['b:2'], meldungen: [], leer: false, shimmer: 0 });
  assert.deepEqual(w.anfragen, ['/cart/change.js']);
  assert.equal(w.teil.querySelectorAll('[data-key]').length, 1, 'entfernte Zeile ist wirklich weg');
});

// ---------- Kaufknopf ----------
function kaufknopf(antwort, { onLine = true, lage = { top: 100, bottom: 140 }, korb = [] } = {}) {
  const ereignisse = [];
  const anfragen = [];
  class Component extends HTMLElement {
    connectedCallback() {}
    disconnectedCallback() {}
    dispatchEvent(e) { ereignisse.push(e); }
    closest() { return null; }
    addEventListener() {}
  }
  const knopf = new HTMLElement();
  knopf.dataset.added = 'true'; // so steht er nach dem Klick (animateAddToCart)
  const container = new HTMLElement();
  container.tag = 'add-to-cart-component';
  container.refs = { addToCartButton: knopf };
  const fehler = new HTMLElement({}, ['hidden']);
  let geholt = 0;
  fehler.getBoundingClientRect = () => lage;
  fehler.scrollIntoView = () => { geholt++; };
  fehler.appendChild(new HTMLElement({}, ['svg-wrapper']));
  const live = new HTMLElement();
  const form = new HTMLElement({ id: 'BuyButtons-ProductForm-p' });
  form.tag = 'form';
  const env = {
    Component,
    fetchConfig: (_, c) => ({ ...c, headers: {} }),
    preloadImage() {}, onAnimationEnd: async () => {}, yieldToMainThread: async () => {},
    ThemeEvents: { cartUpdate: 'c', variantUpdate: 'v', variantSelected: 's' },
    CartAddEvent: class { constructor(...a) { this.art = 'add'; this.a = a; } },
    CartErrorEvent: class { constructor(...a) { this.art = 'fehler'; this.a = a; } },
    CartUpdateEvent: class {}, VariantUpdateEvent: class {},
    cartPerformance: { measureFromEvent() {} },
    morph() {},
    Theme: { translations: T, routes: { cart_add_url: '/cart/add.js' } },
    FormData: class { get(k) { return k === 'id' ? '111' : null; } set() {} append() {} },
    document: { querySelectorAll: () => [], createTextNode: (t) => Object.assign(new Node(), { textContent: t }) },
    navigator: { onLine },
    window: { innerHeight: 800 },
    fetch: async (u) => { if (u === '/cart.js') return { json: async () => ({ items: korb }) }; anfragen.push(String(u)); return antwort(); },
    AbortSignal, DOMException, setTimeout: kurzTimer, clearTimeout,
    console: { error() {} },
  };
  const Klasse = new Function(...Object.keys(env), ohneModul(lies('assets/product-form.js')) + '\nreturn ProductFormComponent;')(
    ...Object.values(env)
  );
  const teil = new Klasse();
  teil.refs = { addToCartTextError: fehler, liveRegion: live, variantId: { value: '111' } };
  teil.querySelectorAll = (s) => (s === 'add-to-cart-component' ? [container] : []);
  teil.querySelector = (s) => (s === 'form' ? form : null);
  const zustand = () => ({
    hinzugefuegt: knopf.dataset.added ?? null,
    meldung: fehler.classList.contains('hidden') ? null : fehler.childNodes.slice(1).map((n) => n.textContent).join(''),
    vorgelesen: live.textContent,
    ereignisse: ereignisse.map((e) => e.art),
  });
  return { teil, zustand, anfragen, geholt: () => geholt };
}

// Ging die Anfrage hinaus, kann der Artikel im Warenkorb liegen: nie zum zweiten Kauf auffordern.
const NACHSEHEN = de.zeitueberschreitung_hinzufuegen;
for (const [name, antwort, text, lage] of [
  ['Netzabbruch nach dem Senden', netzaus, NACHSEHEN],
  ['Geraet offline', netzaus, de.netzfehler_hinzufuegen, { onLine: false }],
  ['Geraet als offline gemeldet, trotzdem 502', async () => ({ status: 502, json: async () => JSON.parse('<html>') }), NACHSEHEN, { onLine: false }],
  ['Geraet als offline gemeldet, Zeitueberschreitung', zeitUeber, NACHSEHEN, { onLine: false }],
  ['502 mit HTML', async () => ({ status: 502, json: async () => JSON.parse('<html>') }), NACHSEHEN],
  ['Zeitueberschreitung', zeitUeber, NACHSEHEN],
  ['Zeitueberschreitung in Safari (AbortError)', async () => { throw new DOMException('Fetch is aborted', 'AbortError'); }, NACHSEHEN],
]) {
  test(`Kaufknopf bei ${name}: kein "hinzugefuegt", sichtbare Meldung, Fehler-Ereignis, nicht erneut gesendet`, async () => {
    const k = kaufknopf(antwort, lage);
    k.teil.handleSubmit({ preventDefault() {} });
    await warten(5);
    assert.deepEqual(k.zustand(), { hinzugefuegt: null, meldung: text, vorgelesen: text, ereignisse: ['fehler'] });
    assert.deepEqual(k.anfragen, ['/cart/add.js']);
    assert.equal(k.geholt(), 0, 'Meldung steht schon im Bild');
  });
}

test('Meldung ausserhalb des Bildes (Tipp in der Leiste unten): sie wird ins Bild geholt', async () => {
  for (const lage of [{ top: -300, bottom: -260 }, { top: 900, bottom: 940 }]) {
    const k = kaufknopf(netzaus, { lage });
    k.teil.handleSubmit({ preventDefault() {} });
    await warten(5);
    assert.equal(k.geholt(), 1);
  }
});

for (const text of ["Failed to execute 'json' on 'Response': body stream already read", 'Body is disturbed or locked']) {
  test(`Eine App hat die Antwort schon gelesen ("${text}"), Artikel liegt im Warenkorb: Erfolg statt Fehlermeldung`, async () => {
    const k = kaufknopf(async () => { throw new TypeError(text); }, { korb: [{ variant_id: 111, quantity: 1 }] });
    k.teil.querySelector = ((alt) => (s) => (s === 'input[name="id"]' ? { value: '111' } : alt(s)))(k.teil.querySelector);
    k.teil.handleSubmit({ preventDefault() {} });
    await warten(5);
    assert.equal(k.zustand().meldung, null);
    assert.deepEqual(k.zustand().ereignisse, ['add']);
  });
}

test('Gegenprobe Kaufknopf Erfolg: "hinzugefuegt" bleibt, keine Fehlermeldung', async () => {
  const k = kaufknopf(async () => ({ json: async () => ({ id: 111, sections: {} }) }));
  k.teil.handleSubmit({ preventDefault() {} });
  await warten(5);
  const z = k.zustand();
  assert.equal(z.hinzugefuegt, 'true');
  assert.equal(z.meldung, null);
  assert.equal(z.vorgelesen, 'Hinzugefügt');
  assert.deepEqual(z.ereignisse, ['add']);
});

test('Sammelweg (Variante wechselt noch): Netzfehler wird ebenso gemeldet, mit Zeitgrenze', () => {
  const q = lies('assets/product-form.js');
  const teil = q.slice(q.indexOf('#processBatchAddToCart(items) {'), q.indexOf('#netzfehlerMelden(error, sourceId, offline) {'));
  assert.match(teil, /signal: AbortSignal\.timeout\?\.\(20000\)/);
  assert.match(teil, /\.catch\(\(error\) => \{\s*console\.error\(error\);\s*this\.#netzfehlerMelden\(error, this\.id, offline\);/);
});
