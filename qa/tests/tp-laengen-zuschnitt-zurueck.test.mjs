// Browser "Zurueck" auf Treppenkante und Laeufer nach Mass
// (assets/tp-laengen-zuschnitt.js). Der Browser stellt die Felder erst nach dem
// ersten Rechnen wieder her, ohne Ereignis:
// - Treppenkante: Formular 100 cm x 14 (Zuschnitt), Preis 27 EUR und Warenkorb
//   eine ganze Stange 270 cm - statt 140 EUR fuer 14 Stuecke.
// - Laeufer: Laenge und Anzahl gefuellt, der Knopf blieb bei "Bitte Laenge
//   eingeben", die Bandfarbe leer (die Liste baut erst das Skript).
// Hier laeuft das ganze Asset (vm) mit einem kleinen DOM-Ersatz, ohne Browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const quelle = readFileSync(new URL('../../assets/tp-laengen-zuschnitt.js', import.meta.url), 'utf8');

class El {
  constructor(tag = 'div') {
    Object.assign(this, { tagName: tag.toUpperCase(), textContent: '', hidden: false, disabled: false, checked: false,
      attrs: {}, hoerer: {}, dataset: {}, kinder: [] });
    this.klassen = new Set();
    this.classList = { add: (k) => this.klassen.add(k), remove: (k) => this.klassen.delete(k), contains: (k) => this.klassen.has(k) };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  closest() { return null; }
  querySelector() { return null; }
  // once und signal wie im Browser (assets/cart-drawer.js nutzt beides fuer popstate).
  addEventListener(t, f, o = {}) { (this.hoerer[t] ||= []).push(f); if (o?.once) f.einmal = true; o?.signal?.addEventListener('abort', () => this.removeEventListener(t, f)); }
  removeEventListener(t, f) { this.hoerer[t] = (this.hoerer[t] || []).filter((x) => x !== f); }
  feuer(t, e = {}) { [...(this.hoerer[t] || [])].forEach((f) => { if (f.einmal) this.removeEventListener(t, f); f(e); }); }
  appendChild(k) { this.kinder.push(k); return k; }
  insertAdjacentElement(_wo, k) { this.nachbar = k; return k; }
  getBoundingClientRect() { return { top: 10, bottom: 20 }; }
  scrollIntoView() {}
  focus() {}
}

// Auswahlliste wie im Browser: ein Wert ohne passende Option wird leer, ohne
// gesetzten Wert gilt die erste Option, textContent = '' leert die Liste.
class Select extends El {
  constructor() { super('select'); this.options = []; this.wert = null; }
  get value() {
    if (this.wert !== null && this.options.some((o) => o.value === this.wert)) return this.wert;
    return this.wert === null && this.options[0] ? this.options[0].value : '';
  }
  set value(v) { this.wert = this.options.some((o) => o.value === String(v)) ? String(v) : ''; }
  set textContent(t) { if (t === '') { this.options = []; this.wert = null; } }
  get textContent() { return ''; }
  appendChild(o) { this.options.push(o); return o; }
}

const PROFIL = {
  min_cm: 20, max_cm: 270, max_stueck: 50, bohrungen: ['gebohrt'], modus: 'profil', produkt: 'Treppenkante Test',
  produkt_id: 1, stangen: true, min_gesamt_cm: 0, selected_id: 11,
  varianten: [{ id: 11, price: 10, compare_at_price: null, available: true, breite: null, schraube: null, stange_cm: 270, titel: 'Silber' }, null],
};
const LAEUFER = {
  min_cm: 50, max_cm: 1000, max_stueck: 10, bohrungen: [], modus: 'laeufer', produkt: 'Läufer Test', produkt_id: 2,
  pauschale: { id: 600, price: 1499 }, pauschale_promille: 0, bandfarben: { Baumwollband: ['Mohn', 'Natur'] },
  einfassungen: [{ id: 501, price: 1053, breite: '80 cm', art: 'Baumwollband' }, null],
  stangen: false, min_gesamt_cm: 0, selected_id: 21,
  varianten: [{ id: 21, price: 25, compare_at_price: null, available: true, breite: '80 cm', schraube: null, stange_cm: null, titel: '80 cm' }, null],
};

// verlauf = Verlaufseintrag (history.state); dasselbe Objekt noch einmal = "Zurueck".
function seite(daten, verlauf = { state: null }, { suche = '', addHalten = false, vorSkript = () => {} } = {}) {
  const f = {};
  const feld = (s, tag) => (f[s] ||= tag === 'select' ? new Select() : new El(tag));
  const laeufer = daten.modus === 'laeufer';
  const radio = (value, checked) => Object.assign(new El('input'), { value, checked });
  const arten = laeufer ? [] : [radio('stange', true), radio('zuschnitt', false)];
  // Radiogruppe: ein Haken loescht den anderen.
  arten.forEach((r) => {
    let an = r.checked;
    Object.defineProperty(r, 'checked', { get: () => an, set: (v) => { if (v) arten.forEach((x) => { if (x !== r) x.checked = false; }); an = v; } });
  });
  const anzahl = Object.assign(feld('[data-anzahl]', 'input'), { value: '1' });
  const laenge = Object.assign(feld('[data-laenge]', 'input'), { value: '' });
  const daten_el = Object.assign(new El('script'), { textContent: JSON.stringify(daten) });
  const cta = feld('[data-cta]', 'button');
  let grund = null;
  cta.parentNode = { querySelector: () => grund };
  cta.insertAdjacentElement = (_w, k) => { grund = k; return k; };
  const FEHLT = laeufer
    ? ['[data-schrauben-feld]', '[data-schrauben]', '[data-schrauben-text]', '[data-art-feld]', '[data-stange-text]']
    : ['[data-einfassung]', '[data-bandfarbe-feld]', '[data-bandfarbe]', '[data-ohne-hinweis]', '[data-schrauben-feld]', '[data-schrauben]', '[data-schrauben-text]'];
  const el = new El();
  el.id = 'tp-lz-x';
  el.contains = () => false;
  el.querySelectorAll = () => [];
  el.querySelector = (s) => {
    if (s === '[data-tp-lz-daten]') return daten_el;
    if (s.startsWith('input[name^="tp-lz-art-"]')) {
      if (s.includes(':checked')) return arten.find((r) => r.checked) || null;
      return arten.find((r) => s.includes(`"${r.value}"`)) || null;
    }
    if (s.startsWith('input[name^="tp-lz-bohrung-"]')) return null;
    if (FEHLT.includes(s)) return null;
    return feld(s, s === '[data-einfassung]' || s === '[data-bandfarbe]' ? 'select' : 'div');
  };
  const takte = [];
  const gesendet = [];
  // addHalten: die Antwort auf /cart/add.js kommt erst mit addFreigeben().
  let addFreigeben = null;
  const fenster = new El();
  const doc = new El('#document');
  Object.assign(doc, {
    readyState: 'complete', activeElement: null,
    querySelectorAll: (s) => (s === '[data-tp-lz]' ? [el] : []),
    querySelector: () => null,
    createElement: (t) => new El(t),
    createTextNode: (t) => ({ t }),
    dispatchEvent() {},
  });
  const ctx = {
    document: doc,
    URLSearchParams,
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    setTimeout: (fn) => { takte.push(fn); return takte.length; },
    clearTimeout() {},
    fetch: (url, opt) => {
      if (url === '/cart/add.js') gesendet.push(JSON.parse(opt.body));
      const antwort = { ok: true, status: 200, json: () => Promise.resolve({ id: 1 }) };
      if (url === '/cart/add.js' && addHalten) return new Promise((r) => { addFreigeben = () => r(antwort); });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(url === '/cart.js' ? { items: [] } : { id: 1 }) });
    },
  };
  Object.assign(fenster, {
    location: { search: suche }, innerHeight: 900,
    history: { get state() { return verlauf.state; }, replaceState(s) { verlauf.state = JSON.parse(JSON.stringify(s)); } },
  });
  ctx.window = new Proxy(fenster, { get: (t, k) => (k in t ? t[k] : ctx[k]) });
  vorSkript({ doc, fenster });
  vm.createContext(ctx);
  vm.runInContext(quelle, ctx);
  // Nur die anstehenden Timer, ohne auf Antworten zu warten.
  const timerLaufen = () => takte.splice(0).forEach((fn) => fn());
  const takt = async () => {
    for (let i = 0; i < 20 && takte.length; i++) {
      takte.splice(0).forEach((fn) => fn());
      await new Promise((r) => setImmediate(r));
    }
  };
  // Kundenwahl wie im Browser: Wert setzen, change am Feld, dann am Block.
  const waehlen = (s, v) => { const x = feld(s, 'select'); x.value = v; x.feuer('change', { target: x }); el.feuer('change', { target: x }); };
  return { f, el, arten, laenge, anzahl, cta, gesendet, fenster, doc, takt, timerLaufen, waehlen, verlauf,
    addFreigeben: () => addFreigeben(),
    summe: () => f['[data-summe]'].textContent };
}

test('Treppenkante: nach Zurueck stimmen Preis und Warenkorb mit den wiederhergestellten Feldern', async () => {
  const s = seite(PROFIL);
  // Erstes Rechnen mit den leeren Feldern: ganze Stange.
  assert.equal(s.summe(), '27,00 €');
  // Der Browser stellt Zuschnitt, 100 cm und 14 Stueck wieder her - ohne Ereignis.
  s.arten[1].checked = true;
  s.laenge.value = '100';
  s.anzahl.value = '14';
  s.fenster.feuer('pageshow', { persisted: false });
  await s.takt();
  assert.equal(s.summe(), '140,00 €', 'Preis zum Formular');
  s.cta.feuer('click');
  await s.takt();
  assert.equal(s.gesendet.length, 1);
  assert.equal(s.gesendet[0].quantity, 1400, '14 x 100 cm, nicht eine Stange 270 cm');
  assert.equal(s.gesendet[0].properties['Länge je Stück'], '100 cm');
  assert.equal(s.gesendet[0].properties.Anzahl, '14 Stück');
  assert.equal(s.gesendet[0].properties.Zuschnitt, 'nach Maß');
});

test('Treppenkante: auch ohne pageshow sendet der Klick, was in den Feldern steht', async () => {
  const s = seite(PROFIL);
  s.arten[1].checked = true;
  s.laenge.value = '100';
  s.anzahl.value = '14';
  s.cta.feuer('click');
  await s.takt();
  assert.equal(s.gesendet.length, 1);
  assert.equal(s.gesendet[0].quantity, 1400);
  assert.equal(s.gesendet[0].properties.Zuschnitt, 'nach Maß');
});

test('Treppenkante: waehrend eines Warenkorb-Aufrufs rechnet pageshow nicht dazwischen', async () => {
  const s = seite(PROFIL, undefined, { addHalten: true });
  s.arten[1].checked = true;
  s.laenge.value = '100';
  s.anzahl.value = '14';
  s.cta.feuer('click');
  await new Promise((r) => setImmediate(r));
  assert.equal(s.cta.textContent, 'Wird hinzugefügt …');
  s.fenster.feuer('pageshow', { persisted: true });
  // Der pageshow-Timer laeuft, solange die Antwort noch aussteht.
  s.timerLaufen();
  assert.equal(s.cta.textContent, 'Wird hinzugefügt …');
  assert.equal(s.cta.disabled, true, 'Knopf bleibt waehrend des Aufrufs gesperrt');
  s.addFreigeben();
  await s.takt();
  assert.equal(s.gesendet.length, 1);
});

async function laeuferWaehlen(s) {
  s.laenge.value = '300';
  s.anzahl.value = '2';
  s.laenge.feuer('input');
  s.waehlen('[data-einfassung]', '501');
  s.waehlen('[data-bandfarbe]', 'Mohn');
  await s.takt();
}

async function laeuferSenden(s) {
  s.cta.feuer('click');
  await s.takt();
  assert.equal(s.gesendet.length, 1);
  const zeilen = s.gesendet[0].items;
  const laeufer = zeilen.find((z) => z.id === 21);
  const band = zeilen.find((z) => z.id === 501);
  assert.equal(laeufer.quantity, 600);
  assert.equal(laeufer.properties.Bandfarbe, 'Mohn');
  assert.equal(band.quantity, 2);
  assert.equal(band.properties.Bandfarbe, 'Mohn');
  assert.equal(zeilen.find((z) => z.id === 600).quantity, 2);
}

test('Laeufer (Chrome): Felder und Einfassung kommen vom Browser, die Bandfarbe aus dem Verlauf', async () => {
  const verlauf = { state: null };
  const erst = seite(LAEUFER, verlauf);
  await laeuferWaehlen(erst);
  assert.equal(erst.summe(), '201,04 €');
  // Zurueck: neue Seite, derselbe Verlaufseintrag. Der Browser stellt Laenge,
  // Anzahl und die Einfassung nach dem ersten Rechnen wieder her.
  const s = seite(LAEUFER, verlauf);
  assert.equal(s.cta.textContent, 'Bitte Länge eingeben');
  s.laenge.value = '300';
  s.anzahl.value = '2';
  s.f['[data-einfassung]'].value = '501';
  s.fenster.feuer('pageshow', { persisted: false });
  await s.takt();
  assert.equal(s.f['[data-bandfarbe]'].value, 'Mohn');
  assert.equal(s.summe(), '201,04 €');
  assert.equal(s.cta.disabled, false);
  assert.equal(s.cta.textContent, 'In den Warenkorb');
  await laeuferSenden(s);
});

test('Laeufer (Safari): ohne wiederhergestellte Einfassung kommt die Wahl aus dem Verlauf', async () => {
  const verlauf = { state: null };
  await laeuferWaehlen(seite(LAEUFER, verlauf));
  const s = seite(LAEUFER, verlauf);
  s.laenge.value = '300';
  s.anzahl.value = '2';
  s.fenster.feuer('pageshow', { persisted: false });
  await s.takt();
  assert.equal(s.f['[data-einfassung]'].value, '501');
  assert.equal(s.f['[data-bandfarbe]'].value, 'Mohn');
  assert.equal(s.cta.textContent, 'In den Warenkorb');
  await laeuferSenden(s);
});

test('Laeufer: ohne gemerkte Bandfarbe verlangt der Knopf nur sie', async () => {
  const s = seite(LAEUFER);
  s.laenge.value = '300';
  s.anzahl.value = '2';
  s.f['[data-einfassung]'].value = '501';
  s.fenster.feuer('pageshow', { persisted: false });
  await s.takt();
  // Antippbar (fuehrt zur Bandfarbe), aber als nicht kaufbereit gekennzeichnet.
  assert.equal(s.cta.getAttribute('aria-disabled'), 'true');
  assert.equal(s.cta.getAttribute('data-lz-offen'), 'bandfarbe');
  assert.equal(s.cta.textContent, 'Bitte Bandfarbe wählen');
  s.cta.feuer('click');
  await s.takt();
  assert.equal(s.gesendet.length, 0);
});

test('Laeufer: frischer Aufruf und neue Wahl uebernehmen keine gemerkte Farbe', async () => {
  // Frischer Aufruf: eigener Verlaufseintrag, nichts vorbelegt.
  const frisch = seite(LAEUFER);
  assert.equal(frisch.f['[data-einfassung]'].value, '');
  // Nach Zurueck waehlt der Kunde die Einfassung neu: dann gilt allein die Liste.
  const verlauf = { state: null };
  await laeuferWaehlen(seite(LAEUFER, verlauf));
  const s = seite(LAEUFER, verlauf);
  s.waehlen('[data-einfassung]', 'ohne');
  s.waehlen('[data-einfassung]', '501');
  await s.takt();
  assert.equal(s.f['[data-bandfarbe]'].value, '');
});

// Zwei Einfassungen: die erste (501) belegt ein Link mit ?laenge= vor.
const ZWEI = {
  ...LAEUFER,
  bandfarben: { Baumwollband: ['Mohn', 'Natur'], Juteband: ['Natur'] },
  einfassungen: [{ id: 501, price: 1053, breite: '80 cm', art: 'Baumwollband' }, { id: 502, price: 1299, breite: '80 cm', art: 'Juteband' }, null],
};
const LINK = { suche: '?laenge=300&anzahl=2' };

test('Laeufer mit Link ?laenge=: ohne gemerkte Wahl belegt der Link die erste Einfassung vor', () => {
  const s = seite(ZWEI, undefined, LINK);
  assert.equal(s.laenge.value, '300');
  assert.equal(s.f['[data-einfassung]'].value, '501');
});

for (const [wahl, band, zeilenId] of [['502', 'Natur', 502], ['ohne', '', null]]) {
  test(`Laeufer mit Link ?laenge=: nach Zurueck gilt die gemerkte Einfassung (${wahl}), nicht die Link-Voreinstellung`, async () => {
    const verlauf = { state: null };
    const erst = seite(ZWEI, verlauf, LINK);
    erst.waehlen('[data-einfassung]', wahl);
    await erst.takt();
    const s = seite(ZWEI, verlauf, LINK);
    s.fenster.feuer('pageshow', { persisted: false });
    await s.takt();
    assert.equal(s.f['[data-einfassung]'].value, wahl);
    s.cta.feuer('click');
    await s.takt();
    assert.equal(s.gesendet.length, 1);
    const ids = s.gesendet[0].items.map((z) => z.id);
    assert.equal(ids.includes(501), false, 'keine Einfassung aus dem Link');
    if (zeilenId) assert.equal(s.gesendet[0].items.find((z) => z.id === zeilenId).properties.Bandfarbe, band);
    else assert.equal(s.gesendet[0].items.find((z) => z.id === 21).properties.Einfassung, 'ohne Einfassung');
  });
}

// Warenkorb-Fenster am Handy: Hier laeuft der echte Code aus assets/cart-drawer.js
// samt assets/dialog.js und assets/events.js. Ersetzt sind nur die Browser-Teile
// (Basisklasse Component, <dialog>, Breakpoint, Animation).
const modul = (name) => readFileSync(new URL(`../../assets/${name}`, import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
const FENSTER_QUELLE = ['events.js', 'dialog.js', 'cart-drawer.js'].map(modul).join('\n');

// Verlauf eines Tabs. state ist immer der Stand des aktuellen Eintrags, wie history.state.
class Tab {
  constructor() { this.eintraege = [null]; this.pos = 0; }
  get state() { return this.eintraege[this.pos]; }
  set state(s) { this.eintraege[this.pos] = s; }
  push(s) { this.eintraege.splice(this.pos + 1, Infinity, JSON.parse(JSON.stringify(s))); this.pos += 1; }
}

// Setzt das echte Warenkorb-Fenster in eine Seite aus seite() ein.
function korbFenster(s, tab, { handy = true } = {}) {
  const dialog = Object.assign(new El('dialog'), { open: false, offsetWidth: 0, style: { setProperty() {}, removeProperty() {} },
    showModal() { this.open = true; }, close() { this.open = false; }, querySelector: () => null });
  let klasse = null;
  s.doc.body = { style: {} };
  s.doc.dispatchEvent = (e) => s.doc.feuer(e.type, e);
  // Zurueck und Vor innerhalb der Seite: Eintrag wechseln, dann popstate.
  const gehe = (schritt) => () => { tab.pos += schritt; s.fenster.feuer('popstate', { state: tab.state }); };
  const zurueck = gehe(-1);
  s.fenster.scrollTo = () => {};
  vm.runInNewContext(FENSTER_QUELLE, {
    document: s.doc, window: s.fenster, Event, CustomEvent, AbortController, setTimeout: (fn) => fn(),
    requestAnimationFrame: (fn) => fn(), Theme: { translations: {} },
    history: {
      scrollRestoration: 'auto',
      get state() { return tab.state; },
      replaceState(neu) { tab.state = JSON.parse(JSON.stringify(neu)); },
      pushState: (neu) => tab.push(neu),
      back: zurueck,
    },
    Component: class extends EventTarget {
      refs = { dialog };
      connectedCallback() {}
      disconnectedCallback() {}
      getAttribute() { return null; }
      hasAttribute(name) { return name === 'auto-open'; }
    },
    debounce: (fn) => fn, isClickedOutside: () => false, onAnimationEnd: () => Promise.resolve(),
    isMobileBreakpoint: () => handy, artikelzahlFuer: () => Promise.resolve(1),
    customElements: { get: () => undefined, whenDefined: () => new Promise(() => {}), define: (name, k) => { if (name === 'cart-drawer-component') klasse = k; } },
  });
  const korb = new klasse();
  s.doc.querySelector = (wahl) => (wahl === 'cart-drawer-component' ? korb : null);
  korb.connectedCallback();
  return { korb, dialog, zurueck, vor: gehe(1) };
}

// Laeufer-Seite laden wie im Shop: Das Fenster steht im Kopf der Seite und laeuft
// vor tp-laengen-zuschnitt.js (Modul und defer laufen in Dokumentreihenfolge).
function laden(tab, opt) {
  let k = null;
  const s = seite(LAEUFER, tab, { vorSkript: (teile) => { k = korbFenster(teile, tab, opt); } });
  return { s, ...k };
}

// Der Browser stellt nach dem Neuladen Laenge, Anzahl und Einfassung wieder her,
// die Bandfarbe nicht (ihre Liste baut erst das Skript).
async function felderVomBrowser(s) {
  s.laenge.value = '300';
  s.anzahl.value = '2';
  s.f['[data-einfassung]'].value = '501';
  s.fenster.feuer('pageshow', { persisted: false });
  await s.takt();
}

// Laeufer waehlen und kaufen: der Kauf oeffnet das Warenkorb-Fenster selbst.
async function kaufenMitFenster(tab, opt) {
  const { s, ...k } = laden(tab, opt);
  await laeuferWaehlen(s);
  await laeuferSenden(s);
  await new Promise((r) => setImmediate(r)); // Antwort, Warenkorb-Inhalt, dann das Fenster
  await s.takt();
  assert.equal(k.dialog.open, true, 'Warenkorb-Fenster ist nach dem Kauf offen');
  return { s, ...k };
}

test('Laeufer: Kauf, Link im Warenkorb-Fenster, Zurueck - die Bandfarbe bleibt erhalten', async () => {
  const tab = new Tab();
  await kaufenMitFenster(tab);
  assert.equal(tab.pos, 1, 'das Fenster legt am Handy einen eigenen Eintrag an');
  assert.equal(tab.state.cartDrawerOpen, true);
  tab.push(null); // Link im Fenster: andere Seite
  tab.pos -= 1; // Zurueck: die Laeufer-Seite laedt am Eintrag des Fensters neu
  const { s, dialog } = laden(tab);
  assert.equal(dialog.open, false);
  assert.equal(tab.state?.cartDrawerOpen, undefined, 'Fenster-Marke ist weg');
  await felderVomBrowser(s);
  assert.equal(s.f['[data-bandfarbe]'].value, 'Mohn');
  assert.equal(s.cta.disabled, false);
  assert.equal(s.cta.textContent, 'In den Warenkorb');
  await laeuferSenden(s);
});

test('Laeufer: Warenkorb-Fenster schliessen fuehrt auf den Eintrag der Seite, die Wahl steht dort noch', async () => {
  const tab = new Tab();
  const { korb, dialog } = await kaufenMitFenster(tab);
  await korb.closeDialog();
  assert.equal(dialog.open, false);
  assert.equal(tab.pos, 0);
  assert.equal(tab.state.cartDrawerOpen, undefined);
  const { s } = laden(tab); // neu geladen
  await felderVomBrowser(s);
  assert.equal(s.f['[data-bandfarbe]'].value, 'Mohn');
});

test('Laeufer (Safari, Zurueck-Speicher): Seite kommt mit offenem Fenster zurueck, Wahl und Preis bleiben', async () => {
  const tab = new Tab();
  const { s, dialog, zurueck } = await kaufenMitFenster(tab);
  // Link im Fenster, dann Zurueck: dieselbe Seite lebt weiter, nichts laedt neu.
  tab.push(null);
  tab.pos -= 1;
  s.fenster.feuer('pageshow', { persisted: true });
  await s.takt();
  assert.equal(dialog.open, true);
  assert.equal(s.f['[data-bandfarbe]'].value, 'Mohn');
  assert.equal(s.summe(), '201,04 €');
  assert.equal(s.cta.disabled, false);
  // Noch einmal Zurueck schliesst nur das Fenster.
  zurueck();
  await new Promise((r) => setImmediate(r));
  await s.takt();
  assert.equal(dialog.open, false);
  assert.equal(tab.pos, 0);
  assert.equal(s.f['[data-bandfarbe]'].value, 'Mohn');
});

test('Warenkorb-Fenster ohne gemerkte Wahl: nach dem Laden ist der Eintrag wieder leer', () => {
  const tab = new Tab();
  const { korb } = laden(tab);
  korb.open();
  assert.deepEqual(tab.state, { cartDrawerOpen: true });
  laden(tab);
  assert.equal(tab.state, null);
});

test('Warenkorb-Fenster am Desktop: kein eigener Verlaufseintrag', async () => {
  const tab = new Tab();
  await kaufenMitFenster(tab, { handy: false });
  assert.equal(tab.eintraege.length, 1);
  assert.equal(tab.state.cartDrawerOpen, undefined);
});

// Review PR 3492: Der Eintrag des Fensters behaelt die Kopie vom Oeffnen. Ohne Abgleich
// kam nach Schliessen, Umwaehlen, "Vor" und Neuladen die alte Farbe zurueck, der Knopf war frei.
for (const [name, zwischendurch] of [
  ['', (tab, k) => k],
  [', dazwischen neu geladen', async (tab) => { const k = laden(tab); await felderVomBrowser(k.s); return k; }],
]) {
  test(`Laeufer: Fenster schliessen, umwaehlen${name}, Vor, neu laden - es gilt die zuletzt gewaehlte Farbe`, async () => {
    const tab = new Tab();
    const erst = await kaufenMitFenster(tab);
    await erst.korb.closeDialog();
    erst.s.waehlen('[data-bandfarbe]', 'Natur');
    await erst.s.takt();
    const k = await zwischendurch(tab, erst);
    assert.equal(k.s.f['[data-bandfarbe]'].value, 'Natur');
    k.vor();
    await k.s.takt();
    assert.equal(tab.pos, 1);
    assert.equal(k.s.f['[data-bandfarbe]'].value, 'Natur');
    const { s } = laden(tab);
    await felderVomBrowser(s);
    assert.equal(s.f['[data-bandfarbe]'].value, 'Natur');
  });
}

// Codex-Review PR 3492: erster Besuch waehlt Mohn, zweiter Besuch derselben
// Seite waehlt nichts. Zurueck auf den zweiten Besuch darf keine Farbe setzen.
test('Laeufer: Zurueck auf einen zweiten Besuch ohne eigene Wahl bleibt die Bandfarbe leer', async () => {
  await laeuferWaehlen(seite(LAEUFER, { state: null }));
  const zweiter = { state: null };
  seite(LAEUFER, zweiter);
  const s = seite(LAEUFER, zweiter);
  s.laenge.value = '300';
  s.anzahl.value = '2';
  s.f['[data-einfassung]'].value = '501';
  s.fenster.feuer('pageshow', { persisted: false });
  await s.takt();
  assert.equal(s.f['[data-bandfarbe]'].value, '');
});

test('Laeufer: die Wahl gilt nie in einem frischen Aufruf', async () => {
  await laeuferWaehlen(seite(LAEUFER, { state: null }));
  const s = seite(LAEUFER, { state: null });
  assert.equal(s.f['[data-einfassung]'].value, '');
  s.waehlen('[data-einfassung]', '501');
  await s.takt();
  assert.equal(s.f['[data-bandfarbe]'].value, '');
});

test('Laeufer: Zurueck auf den ersten Besuch bringt dessen Wahl', async () => {
  const verlauf = { state: null };
  await laeuferWaehlen(seite(LAEUFER, verlauf));
  // Spaeter im selben Tab erneut aufgerufen und Natur gewaehlt.
  const spaeter = seite(LAEUFER, { state: null });
  spaeter.waehlen('[data-einfassung]', '501');
  spaeter.waehlen('[data-bandfarbe]', 'Natur');
  await spaeter.takt();
  // Zurueck auf den ersten Eintrag: dort war Mohn gewaehlt.
  const s = seite(LAEUFER, verlauf);
  s.f['[data-einfassung]'].value = '501';
  s.fenster.feuer('pageshow', { persisted: false });
  await s.takt();
  assert.equal(s.f['[data-bandfarbe]'].value, 'Mohn');
});
