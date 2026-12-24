// Wettbewerbsvergleich B3: Die am Boden eingegebene Flaeche geht beim Klick als
// ?flaeche= an den Zubehoerlink, die Mengenhilfe dort startet ausgefuellt.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const lies = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const empfehlung = lies('blocks/tp-zubehoer-empfehlung.liquid').match(/<script>([\s\S]*?)<\/script>/)?.[1];
const paket = lies('blocks/paket-auswahl.liquid').match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const menge = lies('blocks/tp-zubehoer-menge.liquid').match(/<script>([\s\S]*?)<\/script>/)[1];

// Der echte Paketrechner mit einer Eingabe, getippt und verlassen wie im Shop.
function paketrechner(eingabe, { verlassen = true } = {}) {
  const knoten = () => ({ value: '', textContent: '', dataset: {}, on: {}, addEventListener(n, f) { this.on[n] = f; }, setAttribute() {}, removeAttribute() {}, getAttribute: () => null });
  const feld = knoten();
  const el = Object.assign(knoten(), { dataset: { sqmPerPackage: '2.08', packagePriceCents: '10598', variantId: '7', initialPackages: '1' }, closest: () => null, querySelector: s => (s === '[data-sqm-input]' ? feld : null) });
  vm.runInNewContext(paket, { window: {}, setTimeout() {}, document: { addEventListener() {}, querySelector: s => (s.startsWith('carpet-package-selector-') ? el : null) } });
  feld.value = eingabe;
  feld.on.input();
  if (verlassen) feld.on.blur();
  return el;
}

// Meldet das Stueck wie calculate() in assets/tp-rollware-rechner.js: Laenge nur, wenn sie gilt.
const rollenrechner = ({ breite, laenge, gueltig = true }) => ({
  tpRwcBestellmass: () => ({ breite, laenge }),
  getAttribute: n => ({ 'data-tp-breite': String(breite), 'data-tp-laenge': gueltig ? String(laenge) : '' })[n],
});

function klick({ paket: eingabe, verlassen, rolle, href = 'https://shop.example/products/haftfixierung' }) {
  assert.ok(empfehlung, 'Skript fehlt');
  const handler = {};
  const link = { href };
  const window = { location: { origin: 'https://shop.example' } };
  const document = {
    addEventListener: (n, f) => { handler[n] = f; },
    getElementById: id => (id === 'tp-paket-flaeche' && eingabe !== undefined ? paketrechner(eingabe, { verlassen }) : null),
    querySelector: () => (rolle ? rollenrechner(rolle) : null),
  };
  vm.runInNewContext(empfehlung, { window, document, URL });
  handler.click({ target: { closest: () => link } });
  return new URL(link.href, 'https://shop.example').search;
}

test('Paketrechner und Rollenrechner geben die Flaeche mit', () => {
  assert.equal(klick({ paket: '18' }), '?flaeche=18');
  assert.equal(klick({ paket: '18,55' }), '?flaeche=18%2C55');
  assert.equal(klick({ rolle: { breite: 400, laenge: 430 } }), '?flaeche=17%2C2');
});

test('Es gilt die Eingabepruefung des Paketrechners, vor und nach dem Verlassen des Felds', () => {
  for (const verlassen of [true, false]) {
    for (const [eingabe, soll] of [['12,5', '?flaeche=12%2C5'], ['12.5', '?flaeche=12%2C5'], ['1.234,56', '?flaeche=1234%2C56'], ['18abc', ''], ['', ''], ['0', ''], ['-3', '']]) {
      assert.equal(klick({ paket: eingabe, verlassen }), soll, `"${eingabe}", verlassen: ${verlassen}`);
    }
  }
});

test('Aufgerundet auf Hundertstel: 10,0033 m² brauchen zwei Gebinde zu 10 m², glatte Werte bleiben glatt', () => {
  for (const fall of [{ rolle: { breite: 167, laenge: 599 } }, { paket: '10,0033' }, { paket: '10,0033', verlassen: false }]) {
    const search = klick(fall);
    assert.equal(search, '?flaeche=10%2C01', JSON.stringify(fall));
    assert.equal(mengenhilfe(search, GEBINDE).menge, '2');
  }
  assert.equal(mengenhilfe(klick({ rolle: { breite: 200, laenge: 500 } }), GEBINDE).menge, '1');
  for (let n = 1; n <= 100000; n += 97) {
    const text = String(n / 100).replace('.', ',');
    assert.equal(klick({ rolle: { breite: n, laenge: 100 } }), `?flaeche=${encodeURIComponent(text)}`);
  }
});

test('Vom Rollenrechner abgelehnte Masse gehen nicht als Flaeche mit', () => {
  // "3,5" als cm gelesen, "99999" ueber der Hoechstlaenge.
  for (const laenge of [4, 99999]) assert.equal(klick({ rolle: { breite: 400, laenge, gueltig: false } }), '');
  const rechner = lies('assets/tp-rollware-rechner.js');
  assert.match(rechner, /var valid = !blocked && !tooLong && len >= 100 && !wErr;/);
  assert.match(rechner, /root\.setAttribute\('data-tp-laenge', valid && w > 0 \? String\(len\) : ''\);/);
});

test('Ohne oder mit unsinniger Eingabe bleibt der Link ohne Zusatz, ein alter Wert verschwindet', () => {
  for (const fall of [{ paket: '' }, { paket: 'abc' }, { paket: '-3' }, { paket: '99999' }, { rolle: { breite: 400, laenge: 0 } }, { rolle: { breite: 9999999, laenge: 500 } }, {}]) {
    assert.equal(klick(fall), '', JSON.stringify(fall));
  }
  assert.equal(klick({ paket: '', href: 'https://shop.example/products/x?flaeche=18' }), '');
});

function mengenhilfe(search, eintrag, { laden = false } = {}) {
  let Klasse, spaeter;
  const document = { readyState: laden ? 'loading' : 'complete', addEventListener(n, f) { if (n === 'DOMContentLoaded') spaeter = f; }, removeEventListener() {} };
  vm.runInNewContext(menge, { HTMLElement: class {}, document, URLSearchParams, window: { location: { search } }, setTimeout: () => 0,
    Event: class {}, customElements: { get: () => null, define: (_n, k) => { Klasse = k; } } });
  const feld = value => ({ value, textContent: '', addEventListener() {}, dispatchEvent() {}, contains: () => false });
  const teile = Object.fromEntries(['box', 'label', 'input', 'unit', 'result', 'hint'].map(n => [`[data-${n}]`, feld('')]));
  const kauf = { menge: laden ? null : feld('1') };
  const el = new Klasse();
  el.dataset = { map: JSON.stringify({ 7: eintrag }), selected: '7' };
  el.querySelector = s => teile[s];
  el.closest = () => ({ querySelector: s => (s.includes('quantity') ? kauf.menge : null) });
  el.connectedCallback();
  if (laden) { kauf.menge = feld('1'); spaeter?.(); }
  return { feld: teile['[data-input]'].value, menge: kauf.menge.value, text: teile['[data-result]'].textContent };
}
const GEBINDE = { m: 'gebinde', w: 0, a: 10, n: 'reichweite' };

test('Mengenhilfe startet mit der Flaeche und richtiger Gebindezahl, auch wenn die Kaufknoepfe erst spaeter kommen', () => {
  for (const laden of [false, true]) {
    const r = mengenhilfe('?flaeche=18,5', GEBINDE, { laden });
    assert.deepEqual([r.feld, r.menge], ['18,5', '2']);
    assert.match(r.text, /2 Gebinde bestellen .*Die Menge ist eingetragen\.$/);
  }
  assert.equal(mengenhilfe('?flaeche=18.5', GEBINDE).feld, '18,5');
});

test('Unsinn, Uebergroesse und Meterware (Leisten) bleiben leer, Menge 1', () => {
  for (const s of ['', '?flaeche=', '?flaeche=0', '?flaeche=-4', '?flaeche=1e3', '?flaeche=20000', '?flaeche=%3Cb%3E']) {
    const r = mengenhilfe(s, GEBINDE);
    assert.deepEqual([r.feld, r.menge, r.text], ['', '1', ''], s);
  }
  assert.equal(mengenhilfe('?flaeche=18', { m: 'stange', w: 0, a: 2.4, n: 'stange' }).feld, '');
});
