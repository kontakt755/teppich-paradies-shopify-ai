import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Mobile Kaufleiste und Massfelder (Kettelteppich, Laeufer): vorbelegtes Mass
// als Beispiel kennzeichnen, Zifferntastatur mit Komma nur, wo der Rechner
// Dezimalwerte aufrundet.

const lies = (pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
const sticky = lies('assets/sticky-add-to-cart.js');
const section = lies('sections/product-information.liquid');

// Fuehrt die echte Methode #syncRechnerVariantLine aus.
function leiste({ farbe = '', start = 'Grau' } = {}) {
  const anfang = sticky.indexOf('  #syncRechnerVariantLine(target) {');
  const ende = sticky.indexOf('\n  #syncGalleryImage()', anfang);
  assert.ok(anfang >= 0 && ende > anfang, 'Methodengrenzen nicht gefunden');
  const methode = sticky.slice(anfang, ende).trim().replace(/^#syncRechnerVariantLine/, 'function sync');

  class HTMLElement {
    constructor() {
      this.style = {};
      this.dataset = {};
      this.title = '';
      this.textContent = '';
    }
  }
  class HTMLInputElement extends HTMLElement {}
  const sync = vm.runInNewContext(`(${methode})`, { HTMLElement, HTMLInputElement });

  const felder = { '[data-breite]': { value: '160' }, '[data-laenge]': { value: '230' } };
  const attribute = new Set(['data-tp-ek', 'data-tp-ek-vorbelegt']);
  const kaufweg = Object.assign(new HTMLElement(), {
    hasAttribute: (name) => attribute.has(name),
    querySelector: (selector) => felder[selector] ?? null,
  });
  const zeile = Object.assign(new HTMLElement(), { textContent: start });
  const input = Object.assign(new HTMLInputElement(), { value: farbe });
  const self = {
    querySelector: () => zeile,
    closest: () => ({ querySelector: () => (farbe ? input : null) }),
  };
  return { zeile, felder, attribute, sync: () => sync.call(self, { closest: () => kaufweg }) };
}

test('vorbelegtes Mass: die Leiste nennt es als Beispiel, Mass bricht nicht um', () => {
  const l = leiste({ farbe: 'Sand' });
  l.sync();
  assert.equal(l.zeile.textContent, 'Beispiel 160 × 230 cm · Sand');
  assert.equal(l.zeile.title, 'Sand · Beispielmaß 160 × 230 cm, bitte prüfen');
});

test('nach eigener Eingabe bleibt kein Beispielmass stehen', () => {
  for (const farbe of ['Sand', '']) {
    const l = leiste({ farbe });
    l.sync();
    l.attribute.delete('data-tp-ek-vorbelegt');
    l.felder['[data-breite]'].value = '170';
    l.sync();
    assert.equal(l.zeile.textContent, farbe);
    assert.doesNotMatch(l.zeile.title, /Beispiel/);
  }
});

test('ohne Vorbelegung und ohne Farbwahl bleibt die Zeile unveraendert', () => {
  const l = leiste();
  l.attribute.delete('data-tp-ek-vorbelegt');
  l.sync();
  assert.equal(l.zeile.textContent, 'Grau');
});

test('cm-Felder: decimal nur mit Aufrunden, Stueckzahl und Profile ganzzahlig', () => {
  const ek = lies('blocks/tp-einfass-konfigurator.liquid');
  assert.match(ek, /<input type="number" inputmode="decimal"[^\n]*data-breite>/);
  assert.match(ek, /<input type="number" inputmode="decimal"[^\n]*data-laenge>/);
  const lz = lies('blocks/tp-laengen-zuschnitt.liquid');
  assert.match(lz, /inputmode="\{% if tp_lz_laeufer %\}decimal\{% else %\}numeric\{% endif %\}"[^\n]*data-laenge>/);
  assert.match(lz, /<input type="number" inputmode="numeric"[^\n]*data-anzahl>/);
  // Die Voraussetzung dafuer: beide Rechner runden auf ganze Zentimeter auf.
  assert.match(lies('assets/tp-einfass-konfigurator.js'), /Math\.ceil\(roh\)/);
  assert.match(lies('assets/tp-laengen-zuschnitt.js'), /if \(!laeufer \|\| [^\n]*return inLaenge\.value;\s*var ganz = Math\.ceil\(parseFloat\(roh\)\)/);
});

test('unter 360 px darf der Knopftext umbrechen statt abgeschnitten zu werden', () => {
  const schmal = section.slice(section.indexOf('@media screen and (max-width: 359px)'));
  assert.match(schmal, /\.sticky-add-to-cart__button \.add-to-cart-text__content \{\s*white-space: normal;/);
});
