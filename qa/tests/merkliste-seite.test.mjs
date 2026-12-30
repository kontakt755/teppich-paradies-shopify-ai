import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

// Merkliste (Werkbank w-583): assets/tp-merkliste.js und die Seite
// assets/tp-merkliste-seite.js laufen hier in einer kleinen DOM-Attrappe.
// Die Suche (Section Rendering API) ist ein Ersatz, der wie
// sections/tp-zuletzt-angesehen.liquid im Karten-Modus hoechstens so viele
// Karten liefert, wie dort `limit:` erlaubt. Nichts geht ins Netz.

const root = path.resolve(import.meta.dirname, '../..');
const lies = (datei) => fs.readFileSync(path.join(root, datei), 'utf8');
const merklisteQuelle = lies('assets/tp-merkliste.js');
const seiteQuelle = lies('assets/tp-merkliste-seite.js');
const KARTEN_LIMIT = Number(lies('sections/tp-zuletzt-angesehen.liquid').match(/for tp_za_produkt in tp_za_produkte limit: (\d+)/)[1]);
const KEY = 'tp-merkliste';

function passt(e, sel) {
  const m = sel.match(/^([a-z0-9]*)((?:\[[^\]]+\])*)$/i);
  if (!m) throw new Error(`Selektor in der Attrappe nicht vorgesehen: ${sel}`);
  if (m[1] && e.tagName !== m[1].toUpperCase()) return false;
  for (const [, name, wert] of m[2].matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
    const ist = e.getAttribute(name);
    if (ist === null || (wert !== undefined && ist !== wert)) return false;
  }
  return true;
}

class El {
  constructor(tag, attrs = {}) {
    this.tagName = tag.toUpperCase();
    this.attrs = { ...attrs };
    this.children = [];
    this.parent = null;
    this.hidden = false;
    this.textContent = '';
    this.hoerer = {};
  }
  getAttribute(n) { return Object.hasOwn(this.attrs, n) ? this.attrs[n] : null; }
  setAttribute(n, v) { this.attrs[n] = String(v); }
  removeAttribute(n) { delete this.attrs[n]; }
  appendChild(k) { k.remove(); k.parent = this; this.children.push(k); return k; }
  replaceChildren(...kinder) {
    for (const k of this.children) k.parent = null;
    this.children = [];
    kinder.forEach((k) => this.appendChild(k));
  }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((k) => k !== this);
    this.parent = null;
  }
  get isConnected() { let e = this; while (e.parent) e = e.parent; return e.tagName === 'HTML'; }
  alle() { return this.children.flatMap((k) => [k, ...k.alle()]); }
  querySelectorAll(sel) { return this.alle().filter((e) => passt(e, sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  closest(sel) { for (let e = this; e; e = e.parent) if (passt(e, sel)) return e; return null; }
  addEventListener(typ, fn) { (this.hoerer[typ] ??= []).push(fn); }
  focus() {}
}

const ok = (text) => ({ ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) });
const kaputt = (status = 503) => ({ ok: false, status, text: async () => '', json: async () => ({}) });

/** Suche wie im Karten-Modus: nur vorhandene Produkte, hoechstens KARTEN_LIMIT. */
const suchAntwort = (ids, fehlt = []) => ok(ids.filter((id) => !fehlt.includes(id)).slice().reverse().slice(0, KARTEN_LIMIT).join(','));

function seite({ gespeichert, suche = '', server = (ids) => Promise.resolve(suchAntwort(ids)), warenkorbAdd, mitSeite = true } = {}) {
  const daten = new Map();
  if (gespeichert) daten.set(KEY, JSON.stringify(gespeichert));
  const localStorage = { getItem: (k) => (daten.has(k) ? daten.get(k) : null), setItem: (k, v) => daten.set(k, String(v)) };

  const html = new El('html');
  const wurzel = html.appendChild(new El('div', { 'data-tp-ml': '', 'data-search-url': '/search' }));
  const teil = (eltern, attr, tag = 'div') => eltern.appendChild(new El(tag, { [attr]: '' }));
  wurzel.appendChild(new El('h1'));
  const el = {};
  el.leer = teil(wurzel, 'data-tp-ml-leer');
  el.meine = teil(wurzel, 'data-tp-ml-meine');
  el.meineListe = teil(el.meine, 'data-tp-ml-meine-liste', 'ul');
  el.teilen = teil(el.meine, 'data-tp-ml-teilen', 'button');
  el.status = teil(wurzel, 'data-tp-ml-status');
  el.muster = teil(wurzel, 'data-tp-ml-muster');
  el.musterListe = teil(el.muster, 'data-tp-ml-muster-liste', 'ul');
  el.geteilt = teil(wurzel, 'data-tp-ml-geteilt');
  el.geteiltListe = teil(el.geteilt, 'data-tp-ml-geteilt-liste', 'ul');
  el.uebernehmen = teil(el.geteilt, 'data-tp-ml-uebernehmen', 'button');
  html.appendChild(new El('span', { 'data-tp-merkliste-karten': 'abschnitt-1' }));

  const dokHoerer = {};
  const fensterHoerer = {};
  const abrufe = [];
  const location = { origin: 'https://shop.example', pathname: '/pages/merkliste', search: suche };
  const document = {
    readyState: 'complete',
    documentElement: html,
    body: html,
    activeElement: null,
    getElementById: () => null,
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    createElement: (t) => new El(t),
    addEventListener: (t, fn) => (dokHoerer[t] ??= []).push(fn),
    dispatchEvent: (ev) => { (dokHoerer[ev.type] ?? []).forEach((fn) => fn(ev)); return true; },
  };
  const fetch = (ziel) => {
    const url = new URL(String(ziel), location.origin);
    if (url.pathname === '/cart.js') return Promise.resolve(ok('{"items":[]}'));
    if (url.pathname === '/cart/add.js') return warenkorbAdd();
    if (url.pathname === '/search') {
      const ids = [...url.searchParams.get('q').matchAll(/id:(\d+)/g)].map((m) => m[1]);
      abrufe.push(ids);
      return server(ids);
    }
    throw new Error(`unerwarteter Abruf ${url}`);
  };
  class DOMParser {
    parseFromString(text) {
      const istSection = !text.startsWith('<'); // '<...' = Fehlerseite ohne Kartencontainer
      const ids = istSection && text ? text.split(',') : [];
      return {
        querySelector: (sel) => {
          assert.equal(sel, '[data-tp-za-karten]');
          return istSection ? new El('ul', {}) : null;
        },
        querySelectorAll: (sel) => {
          assert.equal(sel, '[data-tp-za-karten] > li[data-product-id]');
          return ids.map((id) => {
            const li = new El('li', { 'data-product-id': id });
            li.appendChild(new El('a', { ref: 'productCardLink', href: `/products/p${id}?_pos=1&_sid=x` }));
            return li;
          });
        },
      };
    }
  }
  const fenster = {
    document,
    localStorage,
    location,
    fetch,
    DOMParser,
    URL,
    URLSearchParams,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    MutationObserver: class { observe() {} },
    history: { replaceState: (_a, _b, ziel) => { const u = new URL(ziel, location.origin); location.pathname = u.pathname; location.search = u.search; } },
    setTimeout: () => 0,
    navigator: {},
    addEventListener: (t, fn) => (fensterHoerer[t] ??= []).push(fn),
  };
  fenster.window = fenster;
  vm.createContext(fenster);
  vm.runInContext(merklisteQuelle, fenster);
  if (mitSeite) vm.runInContext(seiteQuelle, fenster);

  const s = {
    fenster,
    el,
    abrufe,
    api: fenster.TPMerkliste,
    gespeichert: () => JSON.parse(daten.get(KEY) ?? '{"p":[],"m":[]}'),
    ids: (liste) => liste.querySelectorAll('li[data-product-id]').map((li) => li.getAttribute('data-product-id')),
    location,
    /** Kunde bedient die Produktseite, danach meldet Konfigurator oder Waehler die neue Adresse. */
    bedienen: (search, typ = 'tp-ek:mass') => {
      (dokHoerer.pointerdown ?? []).forEach((fn) => fn({}));
      s.umstellen(search, typ);
    },
    umstellen: (search, typ = 'tp-ek:mass') => { location.search = search; (dokHoerer[typ] ?? []).forEach((fn) => fn({ type: typ })); },
    merken: (attrs) => (dokHoerer.click ?? []).forEach((fn) => fn({ target: new El('button', attrs), preventDefault() {}, stopPropagation() {} })),
    klick: (ziel) => (wurzel.hoerer.click ?? []).forEach((fn) => fn({ target: ziel })),
    andererTab: (neu) => { daten.set(KEY, JSON.stringify(neu)); (fensterHoerer.storage ?? []).forEach((fn) => fn({ key: KEY })); },
  };
  return s;
}

const ruhe = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
const nummern = (anzahl, ab = 1001) => Array.from({ length: anzahl }, (_, i) => String(ab + i));

test('U19#0: Mehr gemerkte Produkte als Karten je Antwort - nichts wird geloescht, alle stehen da', async () => {
  for (const anzahl of [6, 40]) {
    const gemerkt = nummern(anzahl);
    const s = seite({ gespeichert: { p: gemerkt, m: [] } });
    await ruhe();
    assert.deepEqual(s.gespeichert().p, gemerkt, `${anzahl} gemerkt: Speicher unveraendert`);
    assert.deepEqual(s.ids(s.el.meineListe), gemerkt, `${anzahl} gemerkt: alle Karten in Reihenfolge der Liste`);
    for (const abruf of s.abrufe) assert.ok(abruf.length <= KARTEN_LIMIT, `je Abruf hoechstens ${KARTEN_LIMIT} IDs (limit der Section)`);
  }
});

test('U19#0: Was es wirklich nicht mehr gibt, faellt weiter aus der Liste', async () => {
  const gemerkt = nummern(6);
  const s = seite({ gespeichert: { p: gemerkt, m: [] }, server: (ids) => Promise.resolve(suchAntwort(ids, ['1003'])) });
  await ruhe();
  assert.deepEqual(s.gespeichert().p, gemerkt.filter((id) => id !== '1003'));
  assert.deepEqual(s.ids(s.el.meineListe), gemerkt.filter((id) => id !== '1003'));
});

test('U19#2: Ein gescheiterter Abruf verhindert das Loeschen, auch wenn dazwischen ein anderer laeuft', async () => {
  const gemerkt = nummern(16);
  const warten = [];
  const server = (ids) => {
    if (ids.includes('9001')) return Promise.resolve(suchAntwort(ids)); // Muster-Abruf klappt
    if (ids.includes('1001')) return Promise.resolve(kaputt(429)); // erster Block scheitert sofort
    return new Promise((r) => warten.push(() => r(suchAntwort(ids)))); // die anderen laufen noch
  };
  const s = seite({ gespeichert: { p: gemerkt, m: [] }, server });
  await ruhe();
  s.api.musterMerken('9001'); // z. B. Muster aus /cart.js: loest einen neuen Abruf aus
  await ruhe();
  assert.deepEqual(s.ids(s.el.musterListe), ['9001']);
  warten.forEach((weiter) => weiter());
  await ruhe();
  assert.deepEqual(s.gespeichert().p, gemerkt, 'kein gemerktes Produkt geloescht');
});

test('Antwort mit HTTP 200, aber ohne Kartencontainer loescht nichts', async () => {
  const gemerkt = nummern(6);
  const s = seite({ gespeichert: { p: gemerkt, m: [] }, server: () => Promise.resolve(ok('<html>Wartung</html>')) });
  await ruhe();
  assert.deepEqual(s.gespeichert().p, gemerkt);
});

test('Verspaetete aeltere Antwort ueberschreibt die neuere Liste nicht und loescht nichts', async () => {
  const offen = [];
  const server = (ids) => new Promise((r) => offen.push((fehlend = []) => r(suchAntwort(ids, fehlend))));
  const s = seite({ gespeichert: { p: ['1001', '1002'], m: [] }, server });
  await ruhe();
  const alt = offen.splice(0);
  s.andererTab({ p: ['1003', '1001', '1002'], m: [] });
  await ruhe();
  offen.splice(0).forEach((weiter) => weiter());
  await ruhe();
  assert.deepEqual(s.ids(s.el.meineListe), ['1003', '1001', '1002']);
  alt.forEach((weiter) => weiter(['1001']));
  await ruhe();
  assert.deepEqual(s.ids(s.el.meineListe), ['1003', '1001', '1002']);
  assert.deepEqual(s.gespeichert().p, ['1003', '1001', '1002']);
});

test('U19#1: Uebernommene Liste steht sofort unter "Gemerkt"', async () => {
  const s = seite({ suche: '?m=1001,1002' });
  await ruhe();
  assert.deepEqual(s.ids(s.el.geteiltListe).sort(), ['1001', '1002']);
  s.klick(s.el.uebernehmen);
  await ruhe();
  assert.deepEqual(s.gespeichert().p, ['1001', '1002']);
  assert.deepEqual(s.ids(s.el.meineListe), ['1001', '1002']);
  assert.equal(s.el.meine.hidden, false);
  assert.equal(s.el.geteilt.hidden, true);
});

test('U19#1: In einem anderen Tab gemerktes Produkt erscheint ohne Neuladen', async () => {
  const s = seite({ gespeichert: { p: ['1001'], m: [] } });
  await ruhe();
  assert.deepEqual(s.ids(s.el.meineListe), ['1001']);
  s.andererTab({ p: ['1002', '1001'], m: [] });
  await ruhe();
  assert.deepEqual(s.ids(s.el.meineListe), ['1002', '1001']);
});

test('U19#1: Entfernen zeichnet nicht neu und ruft die Suche nicht erneut ab', async () => {
  const s = seite({ gespeichert: { p: ['1001', '1002', '1003'], m: [] } });
  await ruhe();
  const vorher = s.abrufe.length;
  s.klick(s.el.meineListe.querySelector('[data-tp-ml-weg="1002"]'));
  await ruhe();
  assert.equal(s.abrufe.length, vorher);
  assert.deepEqual(s.gespeichert().p, ['1001', '1003']);
  assert.deepEqual(s.ids(s.el.meineListe), ['1001', '1003']);
});

const musterBody = JSON.stringify({ items: [{ id: 1, quantity: 1, properties: { _Quellprodukt_ID: '5551' } }] });

test('U19#3: Muster wird bei abgelehntem /cart/add nicht gemerkt', async () => {
  const s = seite({ mitSeite: false, warenkorbAdd: () => Promise.resolve(kaputt(422)) });
  const r = await s.fenster.fetch('/cart/add.js', { method: 'POST', body: musterBody });
  await ruhe();
  assert.equal(r.status, 422, 'Antwort unveraendert beim Aufrufer');
  assert.deepEqual([...s.api.muster()], []);
  assert.deepEqual(s.gespeichert().m, []);
});

test('U19#3: Muster wird bei Netzfehler nicht gemerkt, der Fehler erreicht den Aufrufer', async () => {
  const s = seite({ mitSeite: false, warenkorbAdd: () => Promise.reject(new Error('netz')) });
  await assert.rejects(s.fenster.fetch('/cart/add.js', { method: 'POST', body: musterBody }), /netz/);
  await ruhe();
  assert.deepEqual([...s.api.muster()], []);
});

test('U19#3: Nach Erfolg gemerkt, bevor der Aufrufer weiterleitet; Promise unveraendert', async () => {
  const roh = Promise.resolve(ok('{}'));
  const s = seite({ mitSeite: false, warenkorbAdd: () => roh });
  const antwort = s.fenster.fetch('/cart/add.js', { method: 'POST', body: musterBody });
  assert.equal(antwort, roh, 'dasselbe Promise wie vom echten fetch');
  assert.deepEqual([...s.api.muster()], [], 'vor der Antwort noch nicht gemerkt');
  const imThen = await antwort.then(() => [...s.api.muster()]);
  assert.deepEqual(imThen, ['5551']);
  assert.deepEqual(s.gespeichert().m, ['5551']);
});

// 29.12.2026: Die Merkliste vergass das eingegebene Mass (200 × 300 -> "z. B. 80 × 150 cm").
const karte = (s, id) => s.el.meineListe.querySelector(`li[data-product-id="${id}"]`);
const massZeile = (li) => li.querySelectorAll('p').map((p) => p.textContent);

test('Merken auf der Produktseite behaelt Variante und Mass, Link und Zeile zeigen sie', async () => {
  const s = seite({ mitSeite: false, suche: '?variant=55512345&breite=200&laenge=300&form=rechteck&utm_source=x&_pos=1' });
  s.merken({ 'data-tp-merken': '1001', 'data-tp-merken-auswahl': '' });
  s.merken({ 'data-tp-merken': '1002' }); // Karte eines anderen Produkts auf derselben Seite
  const stand = s.gespeichert();
  assert.deepEqual(stand, { p: ['1002', '1001'], m: [], a: { 1001: 'variant=55512345&breite=200&laenge=300&form=rechteck' } });

  const liste = seite({ gespeichert: stand });
  await ruhe();
  const li = karte(liste, '1001');
  assert.equal(li.querySelector('a').getAttribute('href'), '/products/p1001?variant=55512345&breite=200&laenge=300&form=rechteck');
  assert.deepEqual(massZeile(li), ['Ihr Maß: 200 × 300 cm']);
  assert.equal(karte(liste, '1002').querySelector('a').getAttribute('href'), '/products/p1002');
  assert.deepEqual(massZeile(karte(liste, '1002')), []);
  liste.api.entfernen('1001', 'p');
  assert.deepEqual(liste.gespeichert(), { p: ['1002'], m: [], a: {} }, 'Entfernen nimmt die Auswahl mit');
});

test('Alte Eintraege ohne Auswahl und kaputte Auswahl: Karte wie bisher', async () => {
  const s = seite({ gespeichert: { p: ['1001', '1002', '1003', '1004'], m: [], a: { 1001: 'breite=2&laenge=javascript', 1002: 7, 1003: 'variant=55512345&breite=150&form=rund', 9999: 'breite=200&laenge=300' } } });
  await ruhe();
  for (const id of ['1001', '1002', '1004']) {
    assert.equal(karte(s, id).querySelector('a').getAttribute('href'), `/products/p${id}`);
    assert.deepEqual(massZeile(karte(s, id)), []);
  }
  assert.deepEqual(massZeile(karte(s, '1003')), ['Ihr Maß: Ø 150 cm']);
  const alt = seite({ gespeichert: { p: ['1001'], m: ['1002'] } });
  await ruhe();
  assert.equal(karte(alt, '1001').querySelector('a').getAttribute('href'), '/products/p1001');
  alt.api.umschalten('1005');
  assert.deepEqual(alt.gespeichert(), { p: ['1005', '1001'], m: ['1002'], a: {} });
});

// 29.12.2026: Gemerkt mit 180 x 260, danach auf 220 geaendert: die Liste oeffnete weiter 180.
const produktseite = (suche, p = ['1001'], a = {}) => {
  const s = seite({ mitSeite: false, suche, gespeichert: { p, m: [], a } });
  s.el.meine.appendChild(new El('button', { 'data-tp-merken': '1001', 'data-tp-merken-auswahl': '' }));
  return s;
};

test('Gemerktes Mass und gemerkte Variante ziehen mit, wenn der Kunde umstellt', () => {
  const mass = (b) => `variant=55512345&breite=${b}&laenge=260&form=rechteck`;
  const s = produktseite(`?${mass(180)}`, ['1001'], { 1001: mass(180) });
  s.bedienen(`?${mass(220)}`);
  assert.equal(s.gespeichert().a[1001], mass(220));
  s.bedienen(`?${mass(180)}`);
  assert.equal(s.gespeichert().a[1001], mass(180), 'zurueck auf das alte Mass');
  s.bedienen('?variant=55512345');
  assert.equal(s.gespeichert().a[1001], mass(180), 'Feld geleert: gemerktes Mass bleibt');
  s.bedienen('?variant=55512399', 'variant:update');
  assert.equal(s.gespeichert().a[1001], mass(180).replace('55512345', '55512399'), 'neue Farbe, Mass bleibt');
});

test('Erst auf der Karte gemerkt, dann Mass eingegeben: das Mass kommt dazu', () => {
  const s = produktseite('');
  s.bedienen('?variant=55512345&breite=200&laenge=300&form=rechteck');
  assert.equal(s.gespeichert().a[1001], 'variant=55512345&breite=200&laenge=300&form=rechteck');
});

test('Nur geoeffnet oder nicht gemerkt: der Speicher bleibt, wie er ist', () => {
  const alt = { 1001: 'breite=180&laenge=260' };
  const s = produktseite('?breite=200&laenge=300', ['1001'], alt);
  s.umstellen('?variant=55512345&breite=200&laenge=300&form=rechteck'); // Konfigurator ergaenzt die Adresse beim Laden
  s.bedienen('?variant=55512345&breite=200&laenge=300&form=rechteck');
  assert.deepEqual(s.gespeichert().a, alt);
  const fremd = produktseite('', ['1002']);
  fremd.bedienen('?breite=200&laenge=300');
  assert.deepEqual(fremd.gespeichert(), { p: ['1002'], m: [], a: {} });
});
