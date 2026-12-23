// Wettbewerbsvergleich B3: Die am Boden eingegebene Flaeche geht beim Klick als
// ?flaeche= an den Zubehoerlink, die Mengenhilfe dort startet ausgefuellt.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const lies = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const empfehlung = lies('blocks/tp-zubehoer-empfehlung.liquid').match(/<script>([\s\S]*?)<\/script>/)?.[1];
const menge = lies('blocks/tp-zubehoer-menge.liquid').match(/<script>([\s\S]*?)<\/script>/)[1];

function klick({ paket, rolle, href = 'https://shop.example/products/haftfixierung' }) {
  assert.ok(empfehlung, 'Skript fehlt');
  const handler = {};
  const link = { href };
  const window = { location: { origin: 'https://shop.example' } };
  const document = {
    addEventListener: (n, f) => { handler[n] = f; },
    querySelector: s => (s.startsWith('#tp-paket-flaeche') ? (paket === undefined ? null : { value: paket }) : (rolle ? { tpRwcBestellmass: () => rolle } : null)),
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
