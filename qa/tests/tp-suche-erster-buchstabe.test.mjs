// Am Handy oeffnet das Antippen des Kopf-Suchfelds das Suchfenster. iOS zeigt die
// Bildschirmtastatur nur, wenn das Feld im Fenster noch waehrend des Tippens den
// Fokus bekommt (27.12.: man musste ein zweites Mal tippen). Deshalb oeffnet das
// Fenster im click sofort und nicht erst im naechsten Bild - damit geht auch kein
// erster Buchstabe verloren ("pvc" kam als "vc" an, Kundenreise 23.12., B9).
// Geladen wird das echte Skript mit einem kleinen DOM-Ersatz.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const js = readFileSync(new URL('../../assets/tp-suche.js', import.meta.url), 'utf8');

class El {
  constructor(sel = []) {
    this.sel = sel; this.children = []; this.parentElement = null; this.attrs = {}; this.dataset = {};
    this.hidden = false; this.className = ''; this.horcher = {}; this.value = ''; this.fokussierbar = true;
    this.classList = { add() {}, remove() {}, contains: () => false };
  }
  append(...k) { for (const x of k) { x.parentElement = this; this.children.push(x); } }
  matches(s) { return this.sel.includes(s); }
  *alle() { for (const k of this.children) { yield k; yield* k.alle(); } }
  querySelector(s) { for (const e of this.alle()) if (e.matches(s)) return e; return null; }
  querySelectorAll(s) { return [...this.alle()].filter((e) => e.matches(s)); }
  closest() { return null; }
  contains(x) { for (let e = x; e; e = e.parentElement) if (e === this) return true; return false; }
  getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }
  setAttribute(n, w) { this.attrs[n] = String(w); }
  removeAttribute(n) { delete this.attrs[n]; }
  addEventListener(typ, fn, opt) { (this.horcher[typ] ??= []).push({ fn, once: opt?.once }); }
  dispatchEvent(e) {
    for (const h of [...(this.horcher[e.type] || [])]) {
      if (h.once) this.horcher[e.type] = this.horcher[e.type].filter((x) => x !== h);
      h.fn(e);
    }
  }
  focus() { if (this.fokussierbar) doc.activeElement = this; }
}

const doc = { activeElement: null };

function buehne() {
  const bilder = [];
  let Klasse = null;
  const modal = new El();
  const ziel = new El(['input[type="search"]']);
  ziel.fokussierbar = false; // im geschlossenen Fenster nicht fokussierbar
  const eingaben = [];
  ziel.addEventListener('input', (e) => eingaben.push(e));
  modal.append(ziel);
  // Wie assets/dialog.js: sofort nur mit { sofort: true }, sonst im naechsten Bild.
  modal.showDialog = (optionen) => {
    const oeffnen = () => { ziel.fokussierbar = true; };
    if (optionen?.sofort === true) oeffnen(); else bilder.push(oeffnen);
  };
  Object.assign(doc, {
    activeElement: null,
    createElement: () => new El(),
    addEventListener() {},
    querySelector: () => null,
    getElementById: (id) => (id === 'search-modal' ? modal : null),
  });
  const ctx = vm.createContext({
    HTMLElement: El, Element: El, Node: El, AbortController, URL, Map, JSON,
    Event: class { constructor(type) { this.type = type; } },
    InputEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
    customElements: { get: () => undefined, define: (_n, k) => { Klasse = k; } },
    setTimeout: () => 0, clearTimeout() {},
    requestAnimationFrame: (fn) => { bilder.push(fn); return bilder.length; },
    window: { location: { origin: 'https://shop.example' }, matchMedia: () => ({ matches: true, addEventListener() {} }), addEventListener() {} },
    document: doc,
  });
  vm.runInContext(js, ctx);
  const komp = new Klasse();
  const form = new El(['form']);
  const kopf = new El(['input[type="search"]']);
  form.append(kopf);
  const panel = new El(['.tp-hs__panel']);
  panel.id = 'tp-hs-panel';
  komp.append(form, panel);
  komp.connectedCallback();
  const tippen = (text) => { for (const z of text) if (doc.activeElement) doc.activeElement.value += z; };
  const bild = () => { const jetzt = bilder.splice(0); jetzt.forEach((fn) => fn()); };
  const antippen = () => kopf.horcher.click[0].fn({});
  return { kopf, ziel, eingaben, tippen, bild, antippen };
}

test('Fokus steht noch im selben Tipp im Suchfenster (iOS-Tastatur)', () => {
  const b = buehne();
  b.antippen();
  assert.equal(doc.activeElement, b.ziel);
  assert.equal(b.kopf.horcher.pointerdown, undefined, 'pointerdown ist fuer iOS zu frueh');
});

test('dialog.js: { sofort: true } oeffnet ohne requestAnimationFrame', () => {
  const dialog = readFileSync(new URL('../../assets/dialog.js', import.meta.url), 'utf8');
  assert.match(dialog, /if \(optionen\?\.sofort === true\) \{\s*oeffnen\(\);\s*\} else \{\s*requestAnimationFrame\(oeffnen\);/);
});

test('sofort nach dem Antippen getippt: kein Buchstabe geht verloren', () => {
  const b = buehne();
  b.antippen();
  b.tippen('p');
  b.bild();
  b.tippen('vc');
  b.bild();
  b.bild();
  assert.equal(b.ziel.value, 'pvc');
  assert.equal(doc.activeElement, b.ziel, 'Fokus im Suchfenster');
  assert.equal(b.kopf.value, '', 'Kopffeld bleibt leer');
});

test('ohne frueh getippte Zeichen: Fenster leer, spaeter Getipptes bleibt stehen', () => {
  const b = buehne();
  b.antippen();
  b.bild();
  b.tippen('vinyl');
  b.bild();
  b.bild();
  assert.equal(b.ziel.value, 'vinyl');
  assert.equal(b.eingaben.length, 0);
});

test('Suchbegriff im Kopffeld (Ergebnisseite) geht weiter ins Fenster', () => {
  const b = buehne();
  b.kopf.value = 'teppich';
  b.antippen();
  b.bild();
  b.bild();
  b.bild();
  assert.equal(b.ziel.value, 'teppich');
  assert.equal(b.kopf.value, 'teppich');
  assert.equal(b.eingaben.length, 1, 'eine Suche ausgeloest');
  assert.equal(b.eingaben[0].inputType, 'insertText', 'predictive-search sucht nur mit inputType');
});
