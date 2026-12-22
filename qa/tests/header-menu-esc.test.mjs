import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Kopfzeile: Esc schliesst das offene Untermenue (Rundgang R2 #77, PR #1735).
// Pruefung PR #1735: Im "Mehr"-Menue blieb es offen, solange der Zeiger darueber
// stand, und der Fokus ging auf den dort verborgenen Hauptpunkt statt auf den
// sichtbaren "Mehr"-Knopf. Geladen wird das echte assets/header-menu.js mit
// einem kleinen DOM-Ersatz (nur die Selektoren, die das Skript benutzt).

const quelle = readFileSync(new URL('../../assets/header-menu.js', import.meta.url), 'utf8').replace(/^import[^\n]*\n/gm, '');

function passt(el, sel) {
  if (sel === ':hover') return el.hover;
  if (sel.includes(',')) return sel.split(',').some((s) => passt(el, s.trim()));
  if (sel.startsWith('#')) return el.attrs.id === sel.slice(1);
  const attr = /^\[([\w-]+)="([^"]*)"\]?$/.exec(sel);
  if (attr) return el.getAttribute(attr[1]) === attr[2];
  if (sel.startsWith('.')) return (el.attrs.class ?? '').split(' ').includes(sel.slice(1));
  return el.tagName === sel.toUpperCase();
}

function buehne() {
  const doc = {
    activeElement: null, fokussiert: [], horcher: {}, hinweisSichtbar: false, zeit: 1000,
    querySelectorAll() { return [{ getClientRects: () => (this.hinweisSichtbar ? [{}] : []) }]; },
    addEventListener(typ, fn) { (this.horcher[typ] ??= []).push(fn); },
    removeEventListener(typ, fn) { this.horcher[typ] = (this.horcher[typ] ?? []).filter((f) => f !== fn); },
  };
  class El {
    constructor(tag, attrs = {}, kinder = []) {
      this.tagName = tag.toUpperCase(); this.attrs = { ...attrs }; this.children = []; this.parentElement = null;
      this.dataset = {}; this.hover = false; this.offsetHeight = 120;
      const props = {};
      this.style = { props, setProperty: (k, w) => { props[k] = w; }, removeProperty: (k) => { delete props[k]; } };
      for (const k of kinder) this.append(k);
    }
    append(k) { k.parentElement = this; this.children.push(k); return k; }
    get slot() { return this.attrs.slot ?? ''; }
    getAttribute(n) { return this.attrs[n] ?? null; }
    hasAttribute(n) { return n in this.attrs; }
    contains(x) { for (let e = x; e; e = e.parentElement) if (e === this) return true; return false; }
    *alle() { for (const k of this.children) { yield k; yield* k.alle(); } }
    matches(sel) { return passt(this, sel); }
    querySelector(sel) {
      const teile = sel.split(' ');
      const letzter = teile.pop();
      for (const e of this.alle()) {
        if (!passt(e, letzter)) continue;
        if (!teile.length) return e;
        for (let a = e.parentElement; a && a !== this.parentElement; a = a.parentElement) if (passt(a, teile[0])) return e;
      }
      return null;
    }
    querySelectorAll() { return []; }
    closest(sel) { for (let e = this; e; e = e.parentElement) if (passt(e, sel)) return e; return null; }
    getBoundingClientRect() { return { top: 0, bottom: 120 }; }
    focus() { doc.activeElement = this; doc.fokussiert.push(this); }
    addEventListener() {}
    removeEventListener() {}
    dispatchEvent() {}
    setAttribute(n, w) { this.attrs[n] = w; }
  }
  class Component extends El {
    constructor() { super('header-menu'); this.horcher = {}; this.refs = {}; }
    connectedCallback() {}
    disconnectedCallback() {}
    addEventListener(typ, fn) { (this.horcher[typ] ??= []).push(fn); }
  }
  let Klasse = null;
  const ctx = vm.createContext({
    Component, HTMLElement: El, Element: El, Node: El,
    debounce: (fn) => fn, setHeaderMenuStyle() {}, MegaMenuHoverEvent: class {},
    customElements: { get: () => undefined, define: (_n, k) => { Klasse = k; } },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 0, setTimeout, clearTimeout,
    window: { addEventListener() {}, removeEventListener() {} },
    document: Object.assign(doc, { body: new El('body') }),
    PointerEvent: class {},
    Date: { now: () => doc.zeit },
  });
  vm.runInContext(quelle, ctx);

  // Hauptpunkt mit Untermenue, zwei Punkte im "Mehr"-Menue (slot="overflow"), der "Mehr"-Knopf.
  const punkt = (slot, mitUnter) => {
    const link = new El('a', { ref: 'menuitem' });
    const unterLink = new El('a');
    const li = new El('li', slot ? { slot } : {}, [link, ...(mitUnter ? [new El('div', { ref: 'submenu[]' }, [unterLink])] : [])]);
    return { li, link, unterLink };
  };
  const haupt = punkt('', true); const mehr1 = punkt('overflow', true); const mehr2 = punkt('overflow', false);
  const mehrKnopf = new El('button');
  const mehrLi = new El('li', { slot: 'more' }, [mehrKnopf]);
  const menue = new Klasse();
  menue.append(new El('ul', {}, [haupt.li, mehr1.li, mehr2.li, mehrLi]));
  const kopf = new El('header-component', {}, [menue]);
  const ueberlauf = new El('div', { part: 'overflow' });
  const ueberlaufListe = new El('div', { part: 'overflow-list' });
  menue.refs.overflowMenu = { shadowRoot: new El('root', {}, [ueberlauf, ueberlaufListe]) };
  menue.connectedCallback();

  const esc = () => { let verhindert = false; for (const fn of menue.horcher.keydown) fn({ key: 'Escape', defaultPrevented: false, preventDefault: () => { verhindert = true; } }); return verhindert; };
  const fokusVerlassen = (el) => { for (const fn of menue.horcher.focusout) fn({ target: el }); };
  const offen = () => menue.ariaExpanded === 'true';
  return { doc, menue, kopf, haupt, mehr1, mehr2, mehrLi, mehrKnopf, ueberlauf, ueberlaufListe, esc, fokusVerlassen, offen };
}

test('Esc schliesst das "Mehr"-Menue auch, wenn der Zeiger darueber steht', () => {
  const b = buehne();
  b.menue.activate({ type: 'pointerenter', target: b.mehrLi });
  assert.equal(b.offen(), true); assert.equal(b.menue.dataset.overflowExpanded, 'true');
  b.ueberlauf.hover = true; b.ueberlaufListe.hover = true;
  assert.equal(b.esc(), true);
  assert.equal(b.offen(), false, 'geschlossen');
  assert.equal(b.mehr1.link.ariaExpanded, 'false');
  assert.equal(b.menue.dataset.overflowExpanded, 'false');
  assert.equal(b.kopf.style.props['--submenu-height'], '0px');
  // Der Zeiger allein (ohne Esc) schliesst es weiterhin nicht, solange er darueber steht.
  b.menue.activate({ type: 'pointerenter', target: b.mehrLi });
  b.menue.deactivate({ type: 'pointerleave', target: b.mehrLi, relatedTarget: null });
  assert.equal(b.offen(), true, 'Hover-Schutz fuer die Maus bleibt');
});

test('Esc aus einem Unterpunkt des "Mehr"-Menues: Fokus auf den sichtbaren "Mehr"-Knopf, kein Wiederoeffnen', () => {
  const b = buehne();
  b.doc.activeElement = b.mehr1.unterLink;
  b.menue.activate({ type: 'focus', target: b.mehr1.li });
  assert.equal(b.offen(), true);
  b.esc();
  assert.equal(b.offen(), false);
  assert.equal(b.doc.activeElement, b.mehrKnopf, 'Fokus auf "Mehr"');
  assert.ok(!b.doc.fokussiert.includes(b.mehr1.link), 'nicht auf den verborgenen Overflow-Link');
  // Der Fokus auf "Mehr" loest activate aus - das darf das Menue nicht sofort wieder oeffnen.
  b.menue.activate({ type: 'focus', target: b.mehrLi });
  assert.equal(b.offen(), false);
  // Verlaesst der Fokus den Knopf, gilt die Sperre nicht mehr.
  b.fokusVerlassen(b.mehrKnopf);
  b.menue.activate({ type: 'focus', target: b.mehrLi });
  assert.equal(b.offen(), true);
});

test('Esc auf dem "Mehr"-Knopf selbst und auf einem zweiten Overflow-Punkt', () => {
  const b = buehne();
  b.doc.activeElement = b.mehrKnopf;
  b.menue.activate({ type: 'focus', target: b.mehrLi });
  b.esc();
  assert.equal(b.offen(), false);
  assert.deepEqual(b.doc.fokussiert, [], 'Fokus steht schon auf "Mehr"');
  b.fokusVerlassen(b.mehrKnopf);
  b.doc.activeElement = b.mehr2.link;
  b.menue.activate({ type: 'focus', target: b.mehr2.li });
  assert.equal(b.offen(), true);
  b.esc();
  assert.equal(b.doc.activeElement, b.mehrKnopf);
  b.menue.activate({ type: 'focus', target: b.mehrLi });
  assert.equal(b.offen(), false, 'auch der erste Overflow-Punkt oeffnet nicht ueber den Fokus auf "Mehr"');
});

test('Hauptpunkt ausserhalb von "Mehr": Esc wie bisher - Fokus auf den Hauptpunkt, kein Wiederoeffnen', () => {
  const b = buehne();
  b.doc.activeElement = b.haupt.unterLink;
  b.menue.activate({ type: 'focus', target: b.haupt.li });
  assert.equal(b.offen(), true);
  b.esc();
  assert.equal(b.offen(), false);
  assert.equal(b.doc.activeElement, b.haupt.link);
  b.menue.activate({ type: 'focus', target: b.haupt.li });
  assert.equal(b.offen(), false);
  b.fokusVerlassen(b.haupt.link);
  b.menue.activate({ type: 'focus', target: b.haupt.li });
  assert.equal(b.offen(), true);
  // Ohne offenes Untermenue tut Esc nichts.
  const c = buehne();
  assert.equal(c.esc(), false);
});

// Issue 3367: Der Cookie-Hinweis steht am Computer oben; bei mittlerer Breite
// liegen seine Knoepfe ueber der Menuezeile. Nach dem Klick verschwindet er
// (erst nach der Antwort des Servers), der Zeiger steht auf einem Hauptpunkt
// und das Menue klappte auf.
const melde = (b, typ, ereignis) => { for (const fn of b.doc.horcher[typ] ?? []) fn(ereignis); };
const hinweis = (b, id, klasse, tag = 'button') => {
  const El = b.haupt.li.constructor;
  const el = new El(tag, { class: klasse });
  new El('section', { id }, [el]);
  return el;
};
const klick = (b, id = 'shopify-pc__banner', klasse = 'shopify-pc__banner__btn-accept') => {
  b.doc.hinweisSichtbar = true;
  melde(b, 'click', { target: hinweis(b, id, klasse) });
};
const hinein = (b) => b.menue.activate({ type: 'pointerenter', target: b.haupt.li });

for (const [name, id, klasse] of [
  ['Akzeptieren', 'shopify-pc__banner', 'shopify-pc__banner__btn-accept'],
  ['Ablehnen', 'shopify-pc__banner', 'shopify-pc__banner__btn-decline'],
  ['Einstellungen speichern', 'shopify-pc__prefs__dialog', 'shopify-pc__prefs__header-accept'],
]) {
  test(`Klick auf "${name}" im Cookie-Hinweis: das Menue unter dem Zeiger bleibt zu`, () => {
    const b = buehne();
    klick(b, id, klasse);
    b.doc.hinweisSichtbar = false; // Antwort da, Hinweis weg, Zeiger steht auf dem Hauptpunkt
    hinein(b);
    assert.equal(b.offen(), false, 'kein Aufklappen direkt nach dem Klick');
    // Danach oeffnet die Maus wie immer (Zeiger verlaesst den Punkt und kommt wieder).
    hinein(b);
    assert.equal(b.offen(), true, 'naechstes Hineinfahren oeffnet');
  });
}

test('Cookie-Hinweis: Mausbewegung, waehrend die Antwort noch aussteht, loest die Sperre nicht (Pruefung PR 3393)', () => {
  const b = buehne();
  klick(b);
  melde(b, 'pointermove', {}); // die Hand zittert, der Hinweis steht noch
  melde(b, 'pointermove', {});
  b.doc.hinweisSichtbar = false; // jetzt erst verschwindet er
  hinein(b);
  assert.equal(b.offen(), false, 'bleibt zu, obwohl sich die Maus vorher bewegt hat');
  hinein(b);
  assert.equal(b.offen(), true, 'danach wie immer');
});

test('Cookie-Hinweis: Hineinfahren neben dem noch sichtbaren Hinweis oeffnet nichts und verbraucht die Sperre nicht', () => {
  const b = buehne();
  klick(b);
  hinein(b); // freier Hauptpunkt neben dem Hinweis, Antwort steht aus
  assert.equal(b.offen(), false);
  b.doc.hinweisSichtbar = false;
  hinein(b); // Hinweis weg, Zeiger steht auf einem bisher verdeckten Punkt
  assert.equal(b.offen(), false, 'die Sperre gilt noch fuer das Verschwinden');
  hinein(b);
  assert.equal(b.offen(), true);
});

test('Cookie-Hinweis: die Sperre endet mit der ersten Zeigerbewegung nach dem Verschwinden und gilt nicht fuer den Fokus', () => {
  const b = buehne();
  klick(b);
  b.doc.hinweisSichtbar = false;
  melde(b, 'pointermove', {}); // Zeiger neben dem Menue
  hinein(b);
  assert.equal(b.offen(), true, 'nach einer Bewegung neben dem Menue oeffnet das Hineinfahren');

  const c = buehne();
  klick(c, 'shopify-pc__banner', 'shopify-pc__banner__btn-decline');
  c.menue.activate({ type: 'focus', target: c.mehrLi });
  assert.equal(c.offen(), true, 'Tastatur bleibt unberuehrt');
});

test('Cookie-Hinweis bleibt stehen (Dialog offen, Anfrage gescheitert): nach 5 Sekunden oeffnet die Maus wieder', () => {
  const b = buehne();
  klick(b, 'shopify-pc__banner', 'shopify-pc__banner__btn-manage-prefs');
  b.doc.zeit += 4000;
  hinein(b);
  assert.equal(b.offen(), false, 'innerhalb der Frist gesperrt');
  b.doc.zeit += 1500;
  hinein(b);
  assert.equal(b.offen(), true, 'nach der Frist nicht dauerhaft tot');
});

test('Nur Knoepfe des Cookie-Hinweises sperren; die Horcher werden wieder entfernt', () => {
  const b = buehne();
  melde(b, 'click', { target: b.mehrKnopf }); // Knopf ausserhalb des Hinweises
  hinein(b);
  assert.equal(b.offen(), true);

  const c = buehne();
  c.doc.hinweisSichtbar = true;
  melde(c, 'click', { target: hinweis(c, 'shopify-pc__banner', 'shopify-pc__banner__body', 'p') }); // Klick in den Text
  hinein(c);
  assert.equal(c.offen(), true, 'ein Klick in den Text sperrt das Menue nicht');

  c.menue.disconnectedCallback();
  assert.equal(c.doc.horcher.click.length, 0);
  assert.equal(c.doc.horcher.pointermove.length, 0);
});
