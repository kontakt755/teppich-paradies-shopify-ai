import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Kaufanalyse 26.11.2026: Am Handy stand der Preis weit unter dem Massfeld,
// die Kaufleiste nannte ihn nicht (Einfass-Konfigurator: ausgeblendet;
// Rollenware unter 390 px: dem Muster-Knopf gewichen). Die Leiste uebernimmt
// jetzt am Handy genau den Gesamtpreis, den der Rechner anzeigt - sie rechnet
// nichts. Paketware: im Ruhezustand m²-Preis, nach Eingabe Gesamtpreis und
// Paketzahl des Paket-Rechners (Issue 3031). Die echte Klasse laeuft im
// DOM-Adapter.

const source = readFileSync(new URL('../../assets/sticky-add-to-cart.js', import.meta.url), 'utf8');
const section = readFileSync(new URL('../../sections/product-information.liquid', import.meta.url), 'utf8');
const executable = source.replace(/^import .*;\n/gm, '').replace('  // Helper methods', `
  testTarget(target) { this.#setTargetAddToCartButton(target); }
  // Helper methods`);

class Node {
  constructor(text = '') {
    this.textContent = text;
    this.hidden = false;
    this.disabled = false;
    this.dataset = {};
    this.attributes = new Map();
    this.ancestors = new Map();
    this.children = new Map();
    this.style = {};
    this.classes = new Set();
    this.classList = { contains: (wert) => this.classes.has(wert) };
  }
  closest(selector) {
    for (const teil of selector.split(',').map((wert) => wert.trim())) {
      if (this.ancestors.has(teil)) return this.ancestors.get(teil);
    }
    return null;
  }
  querySelector(selector) { return this.children.get(selector) ?? null; }
  querySelectorAll() { return []; }
  hasAttribute(name) { return this.attributes.has(name); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, wert) { this.attributes.set(name, String(wert)); }
  removeAttribute(name) { this.attributes.delete(name); }
  getClientRects() { return [{}]; }
  contains(node) { return node === this; }
  addEventListener() {}
  click() {}
}

function leiste() {
  let Klasse;
  const beobachter = [];
  class Component extends Node {
    connectedCallback() {}
    disconnectedCallback() {}
  }
  class MutationObserver {
    constructor(callback) { this.callback = callback; this.ziele = []; beobachter.push(this); }
    observe(ziel, optionen) { this.ziele.push({ ziel, optionen }); }
    disconnect() { this.getrennt = true; }
  }
  vm.runInNewContext(executable, {
    Component, ThemeEvents: {}, MutationObserver, HTMLElement: Node, HTMLInputElement: Node, AbortController,
    document: { querySelector: () => null }, setTimeout, clearTimeout,
    window: { matchMedia: () => ({ matches: true }), innerHeight: 800, location: { href: 'https://x.test/' } },
    customElements: { get: () => undefined, define: (_n, wert) => { Klasse = wert; } },
  });
  const sticky = new Klasse();
  const knopf = new Node();
  knopf.children.set('.add-to-cart-text__content > span', new Node());
  const preis = new Node('35,90 €/m²');
  const gesamt = new Node();
  gesamt.hidden = true;
  const wert = new Node();
  sticky.children.set('.sticky-add-to-cart__price', preis);
  sticky.children.set('.sticky-add-to-cart__gesamt', gesamt);
  sticky.children.set('.sticky-add-to-cart__gesamt-wert', wert);
  sticky.refs = {
    stickyBar: new Node(), addToCartButton: knopf,
    quantityDisplay: new Node(), quantityNumber: new Node(),
  };
  const aendern = () => beobachter.filter((b) => !b.getrennt).at(-1).callback();
  const beobachtet = (ziel) => beobachter.some((b) => b.ziele.some((z) => z.ziel === ziel));
  const stand = () => (gesamt.hidden ? null : wert.textContent);
  return { sticky, knopf, preis, aendern, beobachtet, stand };
}

function konfigurator() {
  const l = leiste();
  const kaufweg = new Node();
  kaufweg.attributes.set('data-tp-ek', '');
  const rechnung = new Node();
  rechnung.hidden = true;
  rechnung.ancestors.set('[hidden]', rechnung);
  const summe = new Node('–');
  rechnung.children.set('[data-summe]', summe);
  kaufweg.children.set('[data-rechnung]', rechnung);
  const cta = new Node('In den Warenkorb');
  cta.hidden = true;
  cta.ancestors.set('.tp-kaufweg', kaufweg);
  cta.ancestors.set('[data-tp-ek]', kaufweg);
  const rechne = (wert) => {
    rechnung.hidden = !wert;
    if (wert) rechnung.ancestors.delete('[hidden]'); else rechnung.ancestors.set('[hidden]', rechnung);
    cta.hidden = !wert;
    if (wert) summe.textContent = wert;
    l.aendern();
  };
  l.sticky.testTarget(cta);
  return { ...l, rechnung, summe, cta, rechne };
}

test('Teppich nach Mass: Gesamtpreis erscheint, folgt jeder Aenderung, verschwindet bei ungueltigem Mass', () => {
  const k = konfigurator();
  assert.equal(k.stand(), null);
  assert.ok(k.beobachtet(k.rechnung), 'Preisblock des Konfigurators wird beobachtet');
  k.rechne('616,00 €');
  assert.equal(k.stand(), '616,00 €');
  k.rechne('702,40 €');
  assert.equal(k.stand(), '702,40 €');
  k.rechne(null);
  assert.equal(k.stand(), null);
  // Desktop unveraendert: dort bleibt der Preis der Leiste beim Konfigurator aus
  assert.equal(k.preis.style.display, 'none');
});

function rollenware() {
  const l = leiste();
  const kaufweg = new Node();
  kaufweg.attributes.set('data-tp-laenge', '');
  const total = new Node('–');
  kaufweg.children.set('[data-total]', total);
  const cta = new Node('In den Warenkorb');
  cta.classes.add('is-incomplete');
  cta.ancestors.set('.tp-kaufweg', kaufweg);
  l.sticky.testTarget(cta);
  const rechne = (wert) => {
    total.textContent = wert ?? '–';
    kaufweg.setAttribute('data-tp-laenge', wert ? '300' : '');
    if (wert) cta.classes.delete('is-incomplete'); else cta.classes.add('is-incomplete');
    l.aendern();
  };
  return { ...l, kaufweg, total, rechne };
}

test('Rollenware: derselbe Text wie [data-total], ohne Mass nichts', () => {
  const r = rollenware();
  assert.equal(r.stand(), null);
  assert.ok(r.beobachtet(r.total));
  r.rechne('235,60 €');
  assert.equal(r.stand(), '235,60 €');
  assert.equal(r.preis.textContent, '235,60 €', 'Desktop wie bisher');
  r.rechne(null);
  assert.equal(r.stand(), null);
  // Farbe ohne Zuschnitt: der Rechner blendet seinen Preis aus
  r.rechne('235,60 €');
  r.kaufweg.classes.add('tp-rwc-no-service');
  r.aendern();
  assert.equal(r.stand(), null);
});

test('Paketware: Ruhezustand m²-Preis, nach Eingabe Gesamtpreis und Paketzahl des Rechners (Issue 3031)', () => {
  const l = leiste();
  const zusatz = new Node();
  l.sticky.children.set('.sticky-add-to-cart__gesamt-zusatz', zusatz);
  const paket = new Node();
  const total = new Node('97,55 €');
  const anzahl = new Node('1');
  const wort = new Node('Originalpaket');
  const bedarf = new Node('–');
  paket.children.set('[data-total-display]', total);
  paket.children.set('[data-package-display]', anzahl);
  paket.children.set('[data-package-word]', wort);
  paket.children.set('[data-need-display]', bedarf);
  const cta = new Node('In den Warenkorb');
  cta.ancestors.set('.tp-paket-auswahl', paket);
  l.sticky.testTarget(cta);
  assert.equal(l.stand(), null, 'Ruhezustand: kein Gesamtpreis');
  assert.equal(l.preis.textContent, '35,90 €/m²');
  assert.equal(l.preis.style.display, undefined);
  assert.ok(l.beobachtet(total) && l.beobachtet(anzahl), 'Rechnerfelder werden beobachtet');

  total.textContent = '682,85 €';
  anzahl.textContent = '7';
  wort.textContent = 'Originalpakete';
  bedarf.textContent = '14,00 m²';
  l.aendern();
  assert.equal(l.stand(), '682,85 €');
  assert.equal(zusatz.textContent, '7 Pakete');
  assert.equal(l.preis.textContent, '35,90 €/m²', 'Preisfeld wird nicht ueberschrieben');

  // 1 Paket bei genannter Flaeche ist eine Eingabe, kein Ruhezustand
  total.textContent = '97,55 €';
  anzahl.textContent = '1';
  wort.textContent = 'Originalpaket';
  bedarf.textContent = '1,50 m²';
  l.aendern();
  assert.equal(l.stand(), '97,55 €');
  assert.equal(zusatz.textContent, '1 Paket');

  bedarf.textContent = '–';
  l.aendern();
  assert.equal(l.stand(), null);
  assert.equal(zusatz.textContent, '');
});

test('Standard-Kaufblock (Zubehoer): kein Gesamtpreis, Preis unveraendert', () => {
  const l = leiste();
  l.sticky.testTarget(new Node('In den Warenkorb'));
  assert.equal(l.stand(), null);
  assert.equal(l.preis.textContent, '35,90 €/m²');
});

test('Gesamtpreis am Handy und am Desktop, ersetzt jeweils den Preis der Leiste', () => {
  assert.match(section, /class="sticky-add-to-cart__gesamt"[^>]*hidden/);
  assert.match(section, /class="sticky-add-to-cart__gesamt-wert"/);
  // Grundregel: unsichtbar, solange der Rechner keinen Gesamtpreis meldet
  assert.match(section, /\n  \.sticky-add-to-cart__gesamt \{\s*display: none;/);
  const handy = section.slice(section.indexOf('/* Gesamtpreis des Rechners'));
  assert.match(handy, /^[\s\S]{0,400}@media screen and \(max-width: 749px\)/);
  assert.match(handy, /\.sticky-add-to-cart__gesamt:not\(\[hidden\]\) \{[^}]*display: block;/);
  assert.match(handy, /:has\(\.sticky-add-to-cart__gesamt:not\(\[hidden\]\)\) \.sticky-add-to-cart__price \{\s*display: none;/);
  // Shop Next Level, Paket 7: am Desktop dieselbe Regel in einem eigenen Block
  const desktop = handy.slice(handy.indexOf('@media screen and (min-width: 750px)'));
  assert.ok(desktop.startsWith('@media screen and (min-width: 750px)'));
  assert.match(desktop, /\.sticky-add-to-cart__gesamt:not\(\[hidden\]\) \{[^}]*display: block;/);
  assert.match(desktop, /:has\(\.sticky-add-to-cart__gesamt:not\(\[hidden\]\)\) \.sticky-add-to-cart__price \{\s*display: none;/);
});

// Issue 3118 (Durchlauf 3002): Am Handy legte die Leiste ohne Flaecheneingabe still
// 1 Paket in den Warenkorb. Im Ruhezustand des Paket-Rechners (keine Flaeche, 1 Paket)
// heisst der Knopf jetzt "Fläche eintragen" und fuehrt zum Feld; nach einer Eingabe
// kauft er wie bisher.
function paketKaufweg(knopfText = 'In den Warenkorb legen') {
  const l = leiste();
  const text = new Node(knopfText);
  l.knopf.children.set('.add-to-cart-text__content > span', text);
  const paket = new Node();
  const total = new Node('97,55 €');
  const anzahl = new Node('1');
  const wort = new Node('Originalpaket');
  const bedarf = new Node('–');
  paket.children.set('[data-total-display]', total);
  paket.children.set('[data-package-display]', anzahl);
  paket.children.set('[data-package-word]', wort);
  paket.children.set('[data-need-display]', bedarf);
  const feld = new Node();
  feld.ereignisse = [];
  feld.scrollIntoView = () => feld.ereignisse.push('scroll');
  feld.focus = () => feld.ereignisse.push('focus');
  paket.children.set('input[id^="tp-sqm-input"]', feld);
  const cta = new Node('In den Warenkorb');
  cta.klicks = 0;
  cta.click = () => { cta.klicks += 1; };
  cta.ancestors.set('.tp-paket-auswahl', paket);
  cta.ancestors.set('.tp-kaufweg, .tp-paket-auswahl', paket);
  l.sticky.testTarget(cta);
  const eingabe = (preis, pakete, flaeche) => {
    total.textContent = preis; anzahl.textContent = pakete; bedarf.textContent = flaeche; l.aendern();
  };
  return { ...l, text, feld, cta, eingabe };
}

test('Paketware: ohne Flaecheneingabe fuehrt die Leiste zum Feld und kauft nichts (Issue 3118)', () => {
  const p = paketKaufweg();
  assert.equal(p.text.textContent, 'Fläche eintragen');
  p.sticky.handleAddToCartClick();
  assert.equal(p.cta.klicks, 0, 'kein stiller Kauf von 1 Paket');
  assert.deepEqual(p.feld.ereignisse, ['scroll', 'focus']);
});

test('Paketware: nach Eingabe kauft die Leiste wie bisher, Knopf heisst kurz "In den Warenkorb" (Issue 3118)', () => {
  const p = paketKaufweg();
  p.eingabe('682,85 €', '7', '14,00 m²');
  assert.equal(p.text.textContent, 'In den Warenkorb');
  p.sticky.handleAddToCartClick();
  assert.equal(p.cta.klicks, 1);
  assert.deepEqual(p.feld.ereignisse, []);
  // Eine Flaeche mit 1 Paket ist eine Eingabe, kein Ruhezustand
  p.eingabe('97,55 €', '1', '1,50 m²');
  assert.equal(p.text.textContent, 'In den Warenkorb');
  // Zurueck auf leer: wieder "Fläche eintragen"
  p.eingabe('97,55 €', '1', '–');
  assert.equal(p.text.textContent, 'Fläche eintragen');
  p.sticky.disconnectedCallback(); // raeumt den 30-s-Timer des Kaufklicks weg
});

test('Paketware: ein anderer Knopftext des Themes (nicht lieferbar) bleibt unberuehrt', () => {
  const p = paketKaufweg('Nicht verfügbar');
  p.eingabe('682,85 €', '7', '14,00 m²');
  assert.equal(p.text.textContent, 'Nicht verfügbar');
  p.sticky.disconnectedCallback();
});
