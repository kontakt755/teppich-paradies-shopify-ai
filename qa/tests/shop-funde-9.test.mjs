// Pruefrunde Formulare 29.12.2026: Anfragewege, Bestaetigung am Mass-
// Konfigurator, Druck, Raummass in der Verlegeanfrage, Bedarfsrechner,
// Musterseite mit falschem Link.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Liquid } from 'liquidjs';

const lies = (datei) => readFileSync(new URL('../../' + datei, import.meta.url), 'utf8');
const require = createRequire(import.meta.url);
require('../../assets/tp-rollware-art.js');
require('../../assets/tp-raummass.js');
require('../../assets/tp-boden-finder.js');
require('../../assets/tp-boden-rechner.js');
require('../../assets/tp-raummass.js');
const Rechner = globalThis.TPBodenRechner;

// ---- 1. Anfragewege -------------------------------------------------------
const fuss = JSON.parse(lies('sections/footer-group.json').replace(/^\/\*[\s\S]*?\*\//, '')).sections;

test('Kasten "Beratung gewuenscht?" fuehrt mit Thema zum Formular', () => {
  const kasten = Object.values(fuss).find((s) => s.type === 'final-cta');
  assert.equal(kasten.settings.primary_link, '/pages/kontakt?thema=angebot');
});

test('Kontaktleiste: ausserhalb der Startseite Kontaktformular mit Thema, Startseite oeffnet das Formular', async () => {
  const quelle = lies('sections/tp-sticky-kontakt.liquid');
  const teil = quelle.slice(quelle.indexOf('    assign anfrage ='), quelle.indexOf('    # Serviceseiten mit eigenem'));
  const link = fuss.tp_sticky_kontakt.settings.anfrage_link;
  const ziel = (name) => new Liquid().parseAndRender(`{%- liquid\n${teil}\n-%}{{ anfrage }}`, {
    section: { settings: { anfrage_link: link } }, template: { name }, routes: { root_url: '/' },
  });
  assert.equal((await ziel('collection')).trim(), '/pages/kontakt?thema=anfrage');
  assert.equal((await ziel('index')).trim(), '#tp-anfrage');
});

function kontaktseite(search) {
  const felder = new Map();
  const knoten = () => ({ value: '', hidden: true, textContent: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, hasAttribute() { return false; }, addEventListener() {} });
  const hinweis = knoten(); const nachricht = knoten(); const root = knoten();
  root.querySelector = (s) => {
    if (s === '[data-tp-anfrage-hinweis]') return hinweis;
    if (s === '[data-message-field]') return nachricht;
    const name = /^\[data-tp-hidden-field="(.+)"\]$/.exec(s)?.[1];
    if (!name) return null;
    if (!felder.has(name)) felder.set(name, knoten());
    return felder.get(name);
  };
  const document = { querySelector: (s) => (s === '[data-tp-sample-request]' ? root : null) };
  vm.runInNewContext(lies('assets/tp-sample-request.js'), { document, URLSearchParams, window: { location: { search, hash: '', origin: 'https://shop.example' } } });
  return { hinweis, nachricht, root, felder };
}

test('Thema anfrage: Betreff und Sprungziel, aber keine vorgefertigte Nachricht', () => {
  const s = kontaktseite('?thema=anfrage');
  assert.equal(s.felder.get('Betreff').value, 'Allgemeine Anfrage');
  assert.equal(s.hinweis.textContent, 'Allgemeine Anfrage');
  assert.equal(s.hinweis.hidden, false);
  assert.equal(s.nachricht.value, '');
});

// ---- 2. Bestaetigung am Mass-Konfigurator ----------------------------------
function einfass({ marke, meldung = true, gesperrt = false } = {}) {
  const quelle = lies('assets/tp-einfass-konfigurator.js');
  const anfang = quelle.indexOf('  function anfrageStatus(root) {');
  const code = quelle.slice(anfang, quelle.indexOf('\n  function alle()', anfang));
  const m = new Map(marke === undefined ? [] : [['tp_ek_gesendet', String(marke)]]);
  const wirf = () => { throw new Error('SecurityError'); };
  const sessionStorage = gesperrt ? { getItem: wirf, setItem: wirf, removeItem: wirf }
    : { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  let absenden;
  const p = { hidden: true };
  const formular = { addEventListener: (typ, fn) => { if (typ === 'submit') absenden = fn; } };
  const root = { querySelector: (s) => (s === '.tp-ek__formular' ? formular : s === '[data-anfrage-status]' && meldung ? p : null) };
  const ergebnis = vm.runInNewContext(`(function () {${code}\nreturn anfrageStatus; })()`, { sessionStorage, Date, Number, String })(root);
  return { ergebnis, p, m, absenden: () => absenden() };
}

test('Mass-Anfrage: Dank erscheint nach dem eigenen Absenden, einmal', () => {
  const vorher = einfass({ meldung: false });
  assert.equal(vorher.ergebnis, null);
  vorher.absenden();
  const nachher = einfass({ marke: vorher.m.get('tp_ek_gesendet') });
  assert.equal(nachher.ergebnis, nachher.p);
  assert.equal(nachher.p.hidden, false);
  assert.equal(nachher.m.size, 0, 'Marke verbraucht');
});

test('Mass-Anfrage: fremdes Kontaktformular, alte Marke oder gesperrter Speicher zeigen keinen Dank', () => {
  for (const fall of [{}, { marke: Date.now() - 16 * 60 * 1000 }, { gesperrt: true }]) {
    const s = einfass(fall);
    assert.equal(s.ergebnis, null);
    assert.equal(s.p.hidden, true);
  }
});

test('Mass-Anfrage: Meldung haengt nicht an form.id (Shopify gibt sie nicht zurueck) und startet versteckt', () => {
  const block = lies('blocks/tp-einfass-konfigurator.liquid');
  assert.doesNotMatch(block, /form\.id ==/);
  assert.equal((block.match(/<p [^>]*\shidden\s[^>]*data-anfrage-status=/g) || []).length, 2);
});

// ---- 3. Drucken -----------------------------------------------------------
test('Druck: Rahmen der Seite aus, Symbole begrenzt', () => {
  const css = lies('assets/base.css');
  const druck = css.slice(css.indexOf('@media print'));
  const aus = /([^{}]+)\{\s*display: none !important;/.exec(druck)[1];
  for (const teil of ['#header-group', 'footer', '.tp-sticky', '.sticky-add-to-cart', '#shopify-pc__banner']) {
    assert.ok(aus.split(',').map((s) => s.trim()).includes(teil), teil);
  }
  assert.match(druck, /svg \{\s*max-width: 24px;\s*max-height: 24px;/);
});

// ---- 4. Verlegeanfrage nimmt den Raum mit ----------------------------------
function verlegelink({ breite, laenge, href = '/pages/kontakt?thema=verlegung&produkt=Beispiel' }) {
  const quelle = lies('assets/tp-rollware-rechner.js');
  const anfang = quelle.indexOf("  [root.querySelector('[data-rwc-verlegung]'), angebotBox].forEach(");
  const code = quelle.slice(anfang, quelle.indexOf("\n  cta.addEventListener('click'", anfang));
  const machLink = () => { const l = { href, getAttribute: () => l.href, addEventListener(typ, fn) { if (typ === 'click') l.klick = fn; } }; return l; };
  const link = machLink(); const angebotBox = machLink();
  const eingaben = { breite: { value: breite }, laenge: { value: laenge } };
  vm.runInNewContext(code, {
    URL, angebotBox, tpRcCfg: {}, fehlendesFeld: () => ({ feld: 'laenge' }), getEffectiveLengthCm: () => 0, MAX_LENGTH_CM: 1000,
    window: { location: { origin: 'https://shop.example' }, TPRaummass: globalThis.TPRaummass },
    root: { querySelector: (s) => (s === '[data-rwc-verlegung]' ? link : eingaben[/^\[data-rm-(\w+)\]$/.exec(s)?.[1]] || null) },
  });
  const nach = (l) => { l.klick(); return new URL(l.href, 'https://shop.example').searchParams; };
  return { link: () => nach(link), angebot: () => nach(angebotBox), eingaben };
}

test('Verlegeanfrage: Raum aus der Raumhilfe geht als raum= mit, auch ohne Bestellmass', () => {
  const v = verlegelink({ breite: '380', laenge: '4,5 m' });
  assert.equal(v.link().get('raum'), '380 × 450 cm');
  assert.equal(v.angebot().has('raum'), false);
  // Raum danach geleert: der alte Wert geht nicht mehr mit.
  v.eingaben.laenge.value = '';
  assert.equal(v.link().has('raum'), false);
});

test('Verlegeanfrage: unlesbares Raummass geht nicht mit', () => {
  assert.equal(verlegelink({ breite: 'abc', laenge: '450' }).link().has('raum'), false);
});

// ---- 5. Bedarfsrechner -----------------------------------------------------
test('Bedarfsrechner liest Masse wie der Boden-Finder', () => {
  const finder = globalThis.TPBodenFinder.logik;
  for (const [text, cm] of [['4,5', 450], ['4.5 m', 450], ['450', 450], ['450 cm', 450], ['3', 300], ['350,5', 351]]) {
    assert.equal(Rechner.raumCm(text), cm, text);
    assert.equal(finder.raumMass(text), cm, 'Finder: ' + text);
  }
  for (const text of ['', 'abc', '-4']) assert.ok(Number.isNaN(Rechner.raumCm(text)), text);
  const section = lies('sections/tp-boden-rechner.liquid');
  assert.ok(section.indexOf("'tp-rollware-art.js'") > 0 && section.indexOf("'tp-rollware-art.js'") < section.indexOf("'tp-boden-rechner.js'"), 'Masslogik laedt davor');
});

function bedarfsrechner(breite, laenge) {
  const el = () => ({ hidden: true, textContent: '', innerHTML: '', handler: {}, attrs: {}, addEventListener(t, f) { this.handler[t] = f; }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, removeAttribute() {}, appendChild() {}, focus() {}, querySelector: () => null });
  const teile = { '[data-breite-input]': { ...el(), value: breite }, '[data-laenge-input]': { ...el(), value: laenge }, '[data-berechnen]': el(), '[data-fehler]': el(), '[data-status]': el(), '[data-ergebnisse]': el(),
    '[data-karte-vorlage]': { content: { firstElementChild: { cloneNode: el } } }, '[data-tp-br-config]': { textContent: '{"rollenbreiten":[400,500]}' } };
  const root = { ...el(), querySelector: (s) => teile[s] || null };
  const document = { readyState: 'complete', querySelectorAll: () => [root], addEventListener() {} };
  const context = vm.createContext({ document });
  context.window = context;
  vm.runInContext(lies('assets/tp-rollware-art.js'), context);
  vm.runInContext(lies('assets/tp-boden-rechner.js'), context);
  teile['[data-berechnen]'].handler.click();
  return { status: teile['[data-status]'].textContent, fehler: teile['[data-fehler]'] };
}

test('Bedarfsrechner: Raummass-Satz nur, wenn eine Bahn passt', () => {
  assert.match(bedarfsrechner('4,5', '3,2 m').status, /Raumbreite 450 cm und Raumlänge 320 cm.*bei vielen Teppichböden/);
  const zuGross = bedarfsrechner('6,5', '7').status;
  assert.match(zuGross, /Raumbreite 650 cm/);
  assert.doesNotMatch(zuGross, /bei vielen Teppichböden/);
  assert.match(bedarfsrechner('abc', '4').fehler.textContent, /in Metern \(z\. B\. 4,5\) oder Zentimetern/);
});

// ---- 6. Musterseite mit falschem Link ---------------------------------------
test('Musterseite: unbekanntes Produkt zeigt Meldung und darunter die Belagauswahl', async () => {
  const el = () => ({ hidden: true, textContent: '', setAttribute() {}, addEventListener() {} });
  const teile = new Map();
  const reihenfolge = [];
  const root = { ...el(), querySelectorAll: () => [], insertBefore: (a, b) => reihenfolge.push(a, b),
    querySelector: (s) => { if (!teile.has(s)) teile.set(s, el()); return teile.get(s); } };
  root.querySelector('[data-sample-submit]').hidden = false;
  const window = { location: { search: '?produkt=gibt-es-nicht', origin: 'https://shop.example' } };
  const context = vm.createContext({ window, URLSearchParams, Set, Promise, fetch: async () => ({ ok: false, text: async () => '' }),
    document: { querySelector: (s) => (s === '[data-tp-sample-checkout]' ? root : null) } });
  vm.runInContext(lies('assets/tp-sample-checkout-core.js'), context);
  vm.runInContext(lies('assets/tp-sample-checkout.js'), context);
  for (let i = 0; i < 10; i += 1) await new Promise((r) => setImmediate(r));
  const meldung = teile.get('[data-sample-error]'); const auswahl = teile.get('[data-sample-empty]');
  assert.equal(meldung.hidden, false);
  assert.equal(auswahl.hidden, false);
  assert.deepEqual(reihenfolge, [meldung, auswahl], 'Meldung steht vor der Auswahl');
  assert.equal(teile.get('[data-sample-submit]').hidden, true);
});
