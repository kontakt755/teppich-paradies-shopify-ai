// Zwei Tabs an einem Warenkorb, ohne Browser und ohne Netz (Issue 3566). Gefahren wird die echte
// Klasse aus assets/component-cart-items.js; Seite, Shop und Tab-Speicher sind Attrappen.
// Nicht nachgebildet: morph.js, CSS, echte Formulare. Das deckt nur ein Browserlauf ab.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DATEI = 'assets/component-cart-items.js';
const wurzel = path.resolve(import.meta.dirname, '../../..');

export const heute = () => fs.readFileSync(path.join(wurzel, DATEI), 'utf8');

/** Die Datei mit angewandtem Patch, gerechnet an einer Kopie im Temp-Ordner. */
export function vorschlag(patch = 'vorschlag.patch') {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-zwei-tabs-'));
  try {
    fs.mkdirSync(path.join(ordner, 'assets'));
    fs.writeFileSync(path.join(ordner, DATEI), heute());
    execFileSync('git', ['apply', path.join(import.meta.dirname, patch)], { cwd: ordner, env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(ordner) } });
    return fs.readFileSync(path.join(ordner, DATEI), 'utf8');
  } finally {
    fs.rmSync(ordner, { recursive: true, force: true });
  }
}

export const warten = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Shop-Attrappe. "Zur Kasse" mit einem unbekannten Key wie am 31.12.2026 im echten Shop gemessen:
 * 422 nur, wenn der Warenkorb leer ist oder zugleich eine andere Menge abweicht; sonst Kasse.
 */
export class Shop {
  korb = [{ key: 'a:1', menge: 2 }, { key: 'b:2', menge: 1 }];
  gesperrt = false; // Zeile ohne ihren Teppich: Marke data-tp-cart-gesperrt vom Server
  kasse = [];
  speicher = new Map();
  speicherGesperrt = false;
  tabs = [];

  stand = () => this.korb.map(({ key, menge }) => `${key[0]}=${menge}`).join(' ');
  html = () => JSON.stringify({ korb: this.korb, gesperrt: this.gesperrt });

  setzen(mengen) {
    if (mengen.some(([key]) => !this.korb.some((z) => z.key === key))) return false;
    for (const [key, menge] of mengen) this.korb = this.korb.flatMap((z) => (z.key !== key ? [z] : menge ? [{ key, menge }] : []));
    return true;
  }

  formular(felder) {
    const mengen = felder.filter(([n]) => n.startsWith('updates[')).map(([n, v]) => [n.slice(8, -1), Number(v)]);
    const bekannt = mengen.filter(([key]) => this.korb.some((z) => z.key === key));
    const gleich = this.korb.length && bekannt.every(([key, menge]) => this.korb.find((z) => z.key === key).menge === menge);
    const status = !gleich && !this.setzen(mengen) ? 422 : this.korb.length ? 'Kasse' : 'leer';
    this.kasse.push(`${status}: ${this.stand()}`);
  }
}

class Node { static DOCUMENT_POSITION_FOLLOWING = 4; }
class Element extends Node {}
class HTMLElement extends Element {}
class HTMLButtonElement extends HTMLElement {}
class HTMLInputElement extends HTMLElement {}
class HTMLTemplateElement extends HTMLElement {}
class HTMLDialogElement extends HTMLElement {}
class HTMLFormElement extends HTMLElement {}

const horchen = () => {
  const liste = new Map();
  return {
    addEventListener: (art, f, o) => liste.set(art, [...(liste.get(art) ?? []), { f, einmal: o?.once }]),
    removeEventListener: (art, f) => liste.set(art, (liste.get(art) ?? []).filter((h) => h.f !== f)),
    melden(art, event) {
      for (const h of liste.get(art) ?? []) {
        if (h.einmal) this.removeEventListener(art, h.f);
        h.f(event);
      }
    },
  };
};
const element = (Klasse, teile) => Object.assign(new Klasse(), teile);
const unbekannt = (auswahl) => { throw new Error(`Attrappe kennt die Auswahl nicht: ${auswahl}`); };

/**
 * Oeffnet einen Tab mit dem jetzigen Warenkorb.
 * @param {string} quelle - Quelltext der Komponente (heute() oder vorschlag())
 */
export function tabOeffnen(shop, quelle, { sichtbar = true, fenster = false, geladenVor = 0, inhalt = shop.html() } = {}) {
  // netz(phase, url): haelt Anfragen an; phase "hin" vor, "zurueck" nach der Verarbeitung im Shop.
  const tab = { offline: false, abrufStatus: 200, abrufe: 0, gesendet: [], wege: [], netz: async () => {} };
  const window = { ...horchen(), location: { href: 'https://korb.test/cart', pathname: '/cart', reload: () => tab.wege.push('neu geladen'), assign: (ziel) => tab.wege.push(ziel) } };
  const dialog = fenster ? { open: false } : null;
  let teil;
  let gesperrt = false;
  const document = {
    ...horchen(),
    visibilityState: sichtbar ? 'visible' : 'hidden',
    activeElement: null,
    getElementById: () => null,
    querySelector: (a) => (a === '[data-tp-cart-gesperrt]' ? (gesperrt ? {} : null) : unbekannt(a)),
    querySelectorAll: (a) => (a === '.cart__checkout-button' ? (teil.knopf ? [teil.knopf] : []) : a === 'cart-items-component' ? [teil] : a === 'cart-quantity-selector-component' ? [] : unbekannt(a)),
  };

  class Component extends HTMLElement {
    refs = {};
    dataset = { sectionId: 'korb', ...(fenster ? { drawer: '' } : {}) };
    childNodes = [];
    knopf = null;
    klassen = new Set();
    classList = { add: (k) => this.klassen.add(k), remove: (k) => this.klassen.delete(k), toggle: (k, an) => (an ? this.klassen.add(k) : this.klassen.delete(k)) };
    horcher = horchen();
    addEventListener = this.horcher.addEventListener;
    removeEventListener = this.horcher.removeEventListener;
    connectedCallback() {}
    disconnectedCallback() {}
    contains(e) { return e === this || (this.refs.cartItemRows ?? []).includes(e); }
    closest(a) { return a === 'dialog' ? dialog : a === '.dialog-closing' ? null : unbekannt(a); }
    dispatchEvent(event) { event.target = this; document.melden('cart:update', event); }
    querySelector(a) { return a === '.cart__checkout-button' ? this.knopf : unbekannt(a); }
    querySelectorAll(a) {
      if (a === '[data-key]' || a === '[ref="cartItemRows[]"]') return this.refs.cartItemRows;
      if (a === 'input[name^="updates["]') return this.refs.cartItemRows.map((r) => r.feld);
      if (a === '.cart__checkout-button[aria-busy]') return this.knopf?.attribute.has('aria-busy') ? [this.knopf] : [];
      return unbekannt(a);
    }
  }

  const form = element(HTMLFormElement, { ...horchen(), id: 'cart-form', querySelectorAll: (a) => teil.querySelectorAll(a), closest: () => null, requestSubmit: () => abschicken() });
  const zeichnen = (html) => {
    const stand = JSON.parse(html);
    gesperrt = stand.gesperrt;
    teil.klassen.delete('cart-items-disabled'); // wie beim Neuzeichnen: class kommt vom Server
    teil.refs = {
      quantitySelectors: [],
      cartItemRows: stand.korb.map(({ key, menge }) => {
        const feld = element(HTMLInputElement, { name: `updates[${key}]`, value: String(menge), defaultValue: String(menge), getAttribute: () => String(menge) });
        const zeile = element(HTMLElement, {
          dataset: { key }, feld, parentNode: null, nextSibling: null, clientHeight: 1, isConnected: true,
          style: { setProperty() {}, removeProperty() {} }, classList: { add() {}, remove() {} },
          closest: (a) => (a === '[data-key]' ? zeile : null),
          getAttribute: () => key,
          contains: (e) => e === feld,
          querySelector: (a) => (a.endsWith(' input') ? feld : null),
          remove() { teil.refs.cartItemRows = teil.refs.cartItemRows.filter((z) => z !== zeile); },
        });
        return zeile;
      }),
    };
    const attribute = new Map();
    teil.knopf = stand.korb.length ? element(HTMLButtonElement, {
      name: 'checkout', form, disabled: false, dataset: {}, attribute,
      setAttribute: (n, v) => attribute.set(n, v), removeAttribute: (n) => attribute.delete(n), getClientRects: () => [1],
    }) : null;
  };

  const abbrechbar = (arbeit, signal) => Promise.race([arbeit, new Promise((_, nein) => {
    const weg = () => nein(new DOMException('abgebrochen', 'AbortError'));
    if (signal?.aborted) weg(); else signal?.addEventListener('abort', weg);
  })]);
  const fetch = (ziel, { body, signal } = {}) => abbrechbar((async () => {
    const url = String(ziel);
    const abruf = url.includes('section_id');
    if (abruf) tab.abrufe++;
    else tab.gesendet.push(JSON.parse(body));
    if (tab.offline) throw new TypeError('Failed to fetch');
    await tab.netz('hin', url);
    let status = abruf ? tab.abrufStatus : 200;
    let text = shop.html();
    if (!abruf) {
      const { id, quantity } = JSON.parse(body);
      const ok = shop.setzen([[id, quantity]]);
      if (!ok) status = 422;
      text = JSON.stringify(ok ? { items: [], sections: { korb: shop.html() } } : { status: 422, message: 'Cart Error', description: 'no valid id or line parameter' });
    }
    await tab.netz('zurueck', url);
    return { ok: status === 200, status, text: async () => text };
  })(), signal);

  class DiscountUpdateEvent {}
  const env = {
    Component, Node, Element, HTMLElement, HTMLButtonElement, HTMLInputElement, HTMLTemplateElement, HTMLDialogElement, HTMLFormElement, document, window, fetch,
    localStorage: {
      getItem(k) { if (shop.speicherGesperrt) throw new Error('gesperrt'); return shop.speicher.get(k) ?? null; },
      setItem(k, v) {
        if (shop.speicherGesperrt) throw new Error('gesperrt');
        shop.speicher.set(k, v);
        // Wie im Browser: nur die anderen Tabs, und etwas spaeter.
        setTimeout(() => shop.tabs.forEach((t) => t !== tab && !t.eingefroren && t.window.melden('storage', { key: k, newValue: v })), 1);
      },
    },
    performance: { timeOrigin: Date.now() - geladenVor },
    setTimeout: (f, ms) => { const uhr = setTimeout(f, ms); if (ms > 2000) uhr.unref(); return uhr; },
    ThemeEvents: { cartUpdate: 'cart:update', discountUpdate: 'discount:update', quantitySelectorUpdate: 'menge', cartError: 'cart:error' },
    CartUpdateEvent: class { constructor(resource, sourceId, data) { this.detail = { resource, sourceId, data }; } },
    DiscountUpdateEvent, CartAddEvent: class {}, QuantitySelectorUpdateEvent: class {},
    DialogOpenEvent: { eventName: 'dialog:open' },
    Theme: { routes: { cart_url: '/cart', cart_change_url: '/cart/change', cart_update_url: '/cart/update' } },
    cartPerformance: { createStartingMarker() {}, measureFromMarker() {} },
    fetchConfig: (_, c) => c, resetShimmer() {}, prefersReducedMotion: () => true, onAnimationEnd() {}, startViewTransition: (f) => f(),
    morphSection: async (_, html) => zeichnen(html), normalizeSectionId: (id) => id, sectionRenderer: {},
    DOMParser: class { parseFromString() { return { querySelector: () => null }; } },
    console: { error() {} },
  };
  const klasse = quelle.replace(/^import[\s\S]*?from '[^']+';$/gm, '').replace(/if \(!customElements\.get[\s\S]*$/, '');
  teil = new (new Function(...Object.keys(env), `${klasse}\nreturn CartItemsComponent;`)(...Object.values(env)))();
  zeichnen(inhalt);

  // Native Formularabgabe: submit, dann formdata, dann POST /cart
  const abschicken = () => {
    const event = { type: 'submit', target: form, submitter: teil.knopf, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    document.melden('submit', event);
    teil.horcher.melden('submit', event);
    if (event.defaultPrevented) return;
    const formData = new FormData();
    for (const { feld } of teil.refs.cartItemRows) formData.append(feld.name, feld.value);
    form.melden('formdata', { formData });
    if (tab.offline) tab.wege.push('offline-Seite');
    else shop.formular([...formData]);
  };

  Object.assign(tab, {
    window,
    zeigt: () => teil.refs.cartItemRows.map((z) => `${z.dataset.key[0]}=${z.feld.value}`).join(' '),
    istGesperrt: () => teil.klassen.has('cart-items-disabled'),
    laedt: () => Boolean(teil.knopf?.attribute.has('aria-busy')),
    zurKasse() { if (!teil.knopf || teil.knopf.disabled) return false; abschicken(); return true; },
    /** Mengenfeld aendern; mit Sperre (pointer-events: none) kommt kein Tipp an. */
    menge(key, um) {
      if (tab.istGesperrt()) return false;
      const i = teil.refs.cartItemRows.findIndex((z) => z.dataset.key === key);
      const { feld } = teil.refs.cartItemRows[i];
      feld.value = String(Number(feld.value) + um);
      document.melden('menge', { target: teil.refs.cartItemRows[i], detail: { quantity: Number(feld.value), cartLine: i + 1 } });
      return true;
    },
    /** Getippt, bevor der Mengenwaehler geladen war: Das Feld weicht ab, gemeldet ist nichts. */
    ungemeldet(key, menge) { teil.refs.cartItemRows.find((z) => z.dataset.key === key).feld.value = String(menge); },
    entfernen: (key) => teil.onLineItemRemove(teil.refs.cartItemRows.findIndex((z) => z.dataset.key === key) + 1),
    /** Ein anderer Teil der Seite hat eingelegt (Produktseite). */
    einlegen(key, menge) {
      shop.korb = [...shop.korb, { key, menge }];
      document.melden('cart:update', { target: document, detail: { data: { sections: { korb: shop.html() } } } });
    },
    sichtbar(an) { document.visibilityState = an ? 'visible' : 'hidden'; document.melden('visibilitychange', {}); },
    fensterOeffnen() { dialog.open = true; document.melden('dialog:open', { target: element(Node, { contains: () => true }) }); },
    /** In den Zurueck-Speicher; dort laeuft nichts und storage kommt nicht an. */
    verlassen() { window.melden('pagehide', { persisted: true }); tab.eingefroren = true; },
    zurueck() { tab.eingefroren = false; window.melden('pageshow', { persisted: true }); },
    wiederOnline() { tab.offline = false; window.melden('online', {}); },
  });
  shop.tabs.push(tab);
  teil.connectedCallback();
  return tab;
}
