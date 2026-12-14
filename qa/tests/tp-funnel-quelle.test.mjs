// Messfehler 14.12.2026: tp_in_den_warenkorb_konfiguriert hing an einem 3-s-Merker. Langsame Zugaenge
// gingen verloren, fremde cart:update zaehlten mit. Quelle ist jetzt der erfolgreiche Zugang selbst.
// Fuehrt das echte Snippet zusammen mit den echten Sendern (Laeufer, Paket, Wunschmass, Zubehoer)
// in einem Node-VM-DOM-Adapter aus; einfassung und rollware werden am Quelltext geprueft.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const lies = (datei) => readFileSync(new URL(`../../${datei}`, import.meta.url), 'utf8');
const skript = (datei) => lies(datei).match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const funnel = skript('snippets/tp-funnel-events.liquid');
const EREIGNIS = 'tp_in_den_warenkorb_konfiguriert';
const warte = () => new Promise((r) => setImmediate(r));

class Element {
  constructor(tagName = 'DIV') {
    Object.assign(this, { tagName, value: '', textContent: '', hidden: false, disabled: false, checked: false });
    this.listeners = {};
    this.attribute = {};
    this.kinder = {};
    this.dataset = {};
    this.classList = { add() {}, remove() {}, contains: () => false };
  }
  addEventListener(typ, fn) { (this.listeners[typ] ||= []).push(fn); }
  removeEventListener() {}
  emit(typ, event = {}) { (this.listeners[typ] || []).forEach((fn) => fn({ target: this, preventDefault() {}, stopPropagation() {}, ...event })); }
  dispatchEvent(event) { event.target ||= this; (this.listeners[event.type] || []).forEach((fn) => fn(event)); return true; }
  querySelector(wahl) { return (this.kinder[wahl] ||= new Element()); }
  querySelectorAll() { return []; }
  closest() { return null; }
  contains(anderes) { return anderes === this; }
  appendChild() {}
  insertAdjacentElement() {}
  setAttribute(name, wert) { this.attribute[name] = String(wert); }
  getAttribute(name) { return this.attribute[name] ?? null; }
  removeAttribute(name) { delete this.attribute[name]; }
  focus() {}
  scrollIntoView() {}
}

// Eine Produktseite mit geladenem Messsnippet. Uhr und /cart/add.js steuert der Test.
function seite({ pfad = '/products/testware', suche = '', einwilligung = false } = {}) {
  const document = new Element('#document');
  document.querySelector = () => null;
  document.createElement = (tag) => new Element(tag.toUpperCase());
  document.readyState = 'complete';
  const uhr = { jetzt: 1000 };
  const gesendet = [];
  const anfragen = [];
  const location = { pathname: pfad, search: suche, href: '' };
  const context = vm.createContext({
    document,
    URLSearchParams,
    Date: class extends Date { static now() { return uhr.jetzt; } },
    setTimeout() {},
    clearTimeout() {},
    CustomEvent: class { constructor(type, init = {}) { Object.assign(this, { type, ...init }); } },
    fetch: (url, optionen) => new Promise((fertig) => anfragen.push({
      url,
      body: optionen?.body && JSON.parse(optionen.body),
      ok: () => fertig({ ok: true, status: 200, json: async () => ({ items: [] }) }),
      ablehnen: () => fertig({ ok: false, status: 422, json: async () => ({ description: 'Nur 1 verfuegbar.' }) }),
    })),
    location,
    Shopify: {
      analytics: { publish: (name, daten) => gesendet.push({ name, ...daten }) },
      customerPrivacy: { analyticsProcessingAllowed: () => einwilligung },
    },
  });
  context.window = context;
  context.addEventListener = () => {};
  vm.runInContext(funnel, context);
  return {
    context, document, uhr, anfragen, location,
    add: () => anfragen.filter((a) => a.url === '/cart/add.js'),
    konfiguriert: () => gesendet.filter((e) => e.name === EREIGNIS).map((e) => ({ ...e })),
    alle: gesendet,
    fremdesUpdate(data = { source: 'product-form-component', itemCount: 1 }, target = document) {
      document.dispatchEvent({ type: 'cart:update', target, detail: { sourceId: 'fremd', data } });
    },
  };
}

const erwartet = (rechner) => [{ name: EREIGNIS, product_handle: 'testware', rechner, page: '/products/testware' }];

// ---- Laeufer: echtes assets/tp-laengen-zuschnitt.js, Masse per ?laenge= vorbelegt (kein change).
function laeufer() {
  const s = seite({ suche: '?laenge=350&anzahl=2' });
  const el = new Element();
  el.querySelector('[data-tp-lz-daten]').textContent = JSON.stringify({
    modus: 'laeufer', min_cm: 50, max_cm: 2500, max_stueck: 20, produkt: 'Laeufer', produkt_id: 1,
    varianten: [{ id: 21, title: 'Natur / 65 cm', price: 39, available: true, breite: '65 cm' }],
    einfassungen: [{ id: 801, price: 1053, breite: '65 cm', art: 'Band' }],
    pauschale: { id: 901, price: 1499 }, bandfarben: { Band: ['Mohn'] },
  });
  s.document.querySelectorAll = (wahl) => (wahl === '[data-tp-lz]' ? [el] : []);
  vm.runInContext(lies('assets/tp-laengen-zuschnitt.js'), s.context);
  const cta = el.querySelector('[data-cta]');
  return { ...s, cta, kaufen: () => cta.emit('click') };
}

test('Laeufer mit vorbelegtem Mass: Zugang nach 60 s zaehlt genau einmal, fremde Updates davor und danach nicht', async () => {
  const s = laeufer();
  s.kaufen();
  assert.equal(s.add().length, 1, s.cta.textContent);
  assert.equal(s.add()[0].body.items.length, 3);
  s.uhr.jetzt += 60000;
  s.fremdesUpdate();
  assert.deepEqual(s.konfiguriert(), [], 'vor der Antwort nichts');
  s.add()[0].ok();
  await warte();
  s.fremdesUpdate();
  assert.deepEqual(s.konfiguriert(), erwartet('laengen'));
});

test('Laeufer: abgelehnter Zugang zaehlt nicht, auch nicht durch ein folgendes fremdes Update', async () => {
  const s = laeufer();
  s.kaufen();
  s.add()[0].ablehnen();
  await warte();
  s.fremdesUpdate();
  assert.deepEqual(s.konfiguriert(), []);
});

// ---- Paket: echtes <script> aus blocks/paket-auswahl.liquid, ohne eine Eingabe (vorbelegt 1 Paket).
test('Paket: langsamer Zugang ohne Eingabe zaehlt einmal', async () => {
  const s = seite();
  const component = new Element();
  component.dataset = { sqmPerPackage: '1.988', packagePriceCents: '10534', variantId: '1', initialPackages: '1', pieceCount: '', pieceLabel: '', railLength: '' };
  component.querySelector = (wahl) => (/rail/.test(wahl) ? null : (component.kinder[wahl] ||= new Element()));
  s.document.querySelector = (wahl) => (wahl.startsWith('carpet-package-selector-') ? component : null);
  vm.runInContext(skript('blocks/paket-auswahl.liquid'), s.context);
  component.emit('click', { target: { closest: (wahl) => (wahl === '[data-add-to-cart]' ? {} : null) } });
  await warte();
  assert.equal(s.add().length, 1);
  s.uhr.jetzt += 60000;
  s.add()[0].ok();
  await warte();
  await warte();
  assert.deepEqual(s.konfiguriert(), erwartet('paket'));
});

// ---- Wunschmass: echtes <script>, Masse vorbelegt; kein cart:update, sondern Weiterleitung.
test('Wunschmass mit vorbelegtem Mass: zaehlt vor der Weiterleitung', async () => {
  const s = seite();
  const component = new Element();
  component.dataset = { shape: 'rechteck', unitPriceCents: '100', variantId: '7' };
  component.querySelector('[data-variants]').textContent = '[]';
  component.querySelector('[data-input="width"]').value = '200';
  component.querySelector('[data-input="length"]').value = '300';
  s.document.querySelector = (wahl) => (wahl.startsWith('teppich-wunschmass-') ? component : null);
  vm.runInContext(skript('blocks/tp-teppich-wunschmass.liquid').replaceAll('{{ tp_wm_id }}', 'x'), s.context);
  let beimWechsel;
  Object.defineProperty(s.location, 'href', { set() { beimWechsel = s.konfiguriert(); } });
  component.querySelector('[data-add-to-cart]').emit('click');
  s.uhr.jetzt += 60000;
  s.add()[0].ok();
  await warte();
  assert.deepEqual(beimWechsel, erwartet('wunschmass'));
});

// ---- Zubehoer: echtes Custom Element, gekauft wird ueber das Theme-Formular.
function zubehoer() {
  const s = seite();
  let Klasse;
  const scope = new Element();
  class Zm extends Element {
    closest() { return scope; }
    getAttribute(name) {
      const schluessel = name.replace(/^data-/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase());
      return this.dataset[schluessel] ?? null;
    }
  }
  Object.assign(s.context, { HTMLElement: Zm, customElements: { get: () => null, define: (_, k) => { Klasse = k; } }, Event: s.context.CustomEvent, Intl });
  vm.runInContext(skript('blocks/tp-zubehoer-menge.liquid'), s.context);
  const zm = new Klasse();
  zm.dataset = { map: JSON.stringify({ 55: { m: 'qm' } }), selected: '55' };
  scope.querySelector = (wahl) => {
    if (wahl === 'input[name="quantity"]') return (scope.kinder[wahl] ||= new Element());
    if (wahl === 'tp-zubehoer-menge[data-tp-menge]') return zm.dataset.tpMenge ? zm : null;
    return null;
  };
  zm.connectedCallback();
  const formular = new Element('PRODUCT-FORM-COMPONENT');
  formular.closest = () => scope;
  const zugang = (sourceId, itemCount, extra = {}) => s.document.dispatchEvent({
    type: 'cart:update', target: formular,
    detail: { sourceId, data: { source: 'product-form-component', itemCount, ...extra } },
  });
  const rechne = (wert) => { const i = zm.querySelector('[data-input]'); i.value = wert; i.emit('input'); };
  return { ...s, zm, zugang, rechne };
}

test('Zubehoer: spaeter Zugang mit eingetragener Menge zaehlt, fremde Updates und Fehler nicht', () => {
  const s = zubehoer();
  s.zugang('55', 1);
  assert.deepEqual(s.konfiguriert(), [], 'ohne Berechnung');
  s.rechne('12,5');
  s.uhr.jetzt += 60000;
  s.fremdesUpdate({ source: 'product-form-component', itemCount: 13 });
  s.zugang('999', 13);
  s.zugang('55', 1);
  s.zugang('55', 13, { didError: true });
  assert.deepEqual(s.konfiguriert(), []);
  s.zugang('55', 13);
  assert.deepEqual(s.konfiguriert(), erwartet('zubehoer'));
});

test('Zubehoer: geleerte Eingabe nimmt die Zuordnung zurueck', () => {
  const s = zubehoer();
  s.rechne('4');
  s.rechne('');
  s.zugang('55', 4);
  assert.deepEqual(s.konfiguriert(), []);
});

// ---- Snippet: Consent/Ziel und Grenzen.
test('Fremde Updates direkt nach Rechner-Eingabe und Kaufklick zaehlen nicht', () => {
  const s = seite();
  const treffer = { tagName: 'INPUT', value: '2', id: '', getAttribute: () => '', closest: (w) => (w === '[data-sqm-input]' || w === '[data-add-to-cart]' ? {} : null) };
  s.document.dispatchEvent({ type: 'change', target: treffer });
  s.document.dispatchEvent({ type: 'click', target: treffer });
  s.fremdesUpdate();
  assert.deepEqual(s.konfiguriert(), []);
  assert.deepEqual(s.alle.map((e) => e.name), ['tp_masse_eingegeben'], 'Masse-Ereignis bleibt');
});

test('Ausserhalb der Produktseite kein Ereignis; dataLayer bekommt dieselben Daten', () => {
  const aus = seite({ pfad: '/pages/muster' });
  aus.document.dispatchEvent({ type: 'tp:rechner-warenkorb', detail: { rechner: 'paket' } });
  assert.deepEqual(aus.konfiguriert(), []);
  const an = seite();
  an.document.dispatchEvent({ type: 'tp:rechner-warenkorb', detail: { rechner: 'paket' } });
  assert.deepEqual(JSON.parse(JSON.stringify(an.context.dataLayer)), [{ product_handle: 'testware', rechner: 'paket', page: '/products/testware', event: EREIGNIS }]);
});

// ---- Alle Sender.
test('einfassung und rollware melden als Erstes im Erfolgszweig', () => {
  assert.match(lies('assets/tp-einfass-konfigurator.js'),
    /if \(!r\.ok\) return ablehnung\(r\);\s*return r\.json\(\);\s*\}\)\s*\.then\(function \(item\) \{\s*\/\/[^\n]*\s*document\.dispatchEvent\(new CustomEvent\('tp:rechner-warenkorb', \{ detail: \{ rechner: 'einfassung' \} \}\)\);/);
  assert.match(lies('assets/tp-rollware-rechner.js'),
    /return r\.json\(\);\s*\}\)\s*\.then\(function \(addedItem\) \{\s*\/\/[^\n]*\s*document\.dispatchEvent\(new CustomEvent\('tp:rechner-warenkorb', \{ detail: \{ rechner: 'rollware' \} \}\)\);/);
});

test('Jeder /cart/add.js-Sender ist eingeordnet', () => {
  const sender = ['assets', 'blocks', 'sections', 'snippets'].flatMap((ordner) => readdirSync(new URL(`../../${ordner}/`, import.meta.url))
    .filter((d) => /\.(js|liquid)$/.test(d))
    .map((d) => `${ordner}/${d}`))
    .filter((d) => /fetch\(\s*['"]\/cart\/add\.js/.test(lies(d)));
  const rechner = sender.map((d) => [d, lies(d).match(/'tp:rechner-warenkorb', \{ detail: \{ rechner: '(\w+)'/)?.[1] ?? null]);
  assert.deepEqual(Object.fromEntries(rechner), {
    'assets/tp-einfass-konfigurator.js': 'einfassung',
    'assets/tp-laengen-zuschnitt.js': 'laengen',
    'assets/tp-merkliste.js': null, // nennt den Aufruf nur im Kommentar
    'assets/tp-rollware-rechner.js': 'rollware',
    'assets/tp-sample-checkout.js': null, // Muster: tp_muster_im_warenkorb
    'assets/tp-unterlage-vorschlag.js': null, // Zubehoer-Vorschlag, kein Rechnerkauf
    'blocks/paket-auswahl.liquid': 'paket',
    'blocks/tp-teppich-wunschmass.liquid': 'wunschmass',
  });
});
