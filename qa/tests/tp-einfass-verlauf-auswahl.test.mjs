// Teppich nach Mass: Masswechsel, Zurueck/Vor, gespeicherte Auswahl und Handytastatur.
// Hier laufen die ganzen echten Skripte zusammen (Konfigurator, tp-mass-auswahl und das
// Skript der Farbwahl aus dem Liquid-Block) mit einem kleinen DOM-Ersatz und einem
// nachgebauten Browser-Verlauf: ohne Browser und ohne Netz. Der Kaufklick endet in einem
// Ersatz fuer fetch, der nur festhaelt, was bestellt wuerde. Varianten und Preise sind erfunden.
//
// Verlauf wie im HTML-Standard: Ein Sprunglink (#bewertungen an den Sternen unter dem Titel)
// legt einen Eintrag an und meldet popstate, ebenso Zurueck und Vor. replaceState meldet nichts.
//
// Behoben am 31.12.2026: Nach Sprunglink, Farbwechsel und Zurueck zeigte das Farbfeld die neue
// Farbe, bestellt wurde die alte aus der Adresse. Und der Sprunglink leerte halbe Eingaben.
//
// Tests mit "todo" belegen offene Fehler. Sie schlagen heute fehl, ohne den Lauf rot zu machen.
// Nach der Behebung das todo entfernen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { Liquid } from 'liquidjs';

createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');

const lies = (datei) => readFileSync(new URL('../../' + datei, import.meta.url), 'utf8');
const konfigurator = lies('assets/tp-einfass-konfigurator.js');
const kaufweg = lies('assets/tp-mass-auswahl.js');
const massfelder = lies('blocks/tp-einfass-konfigurator.liquid');
const farbblock = lies('blocks/color-swatch-picker.liquid');
const farbStart = farbblock.indexOf('(function() {', farbblock.indexOf("<script>\n    (function() {\n      const picker = document.querySelector('color-swatch-picker-"));
const farbEnde = farbblock.indexOf('</script>', farbStart);
assert.ok(farbStart > 0 && farbEnde > farbStart, 'Skript der Farbwahl gefunden');
const liquid = new Liquid();
liquid.registerFilter('json', (wert) => JSON.stringify(wert ?? null));

const FARBEN = [{ id: 1, farbe: 'Grau', price: 39 }, { id: 2, farbe: 'Beige', price: 59 }];
// Wie Laeufer: Farbe und eine zweite Option, beide auch als Horizon-Felder auf der Seite.
const FARBEN_BREITEN = [
  { id: 1, farbe: 'Grau', option: '80', price: 39 }, { id: 2, farbe: 'Beige', option: '80', price: 59 },
  { id: 3, farbe: 'Grau', option: '100', price: 49 }, { id: 4, farbe: 'Beige', option: '100', price: 69 },
];
const werte = (v) => [v.farbe, v.option].filter(Boolean);

const farbskript = (varianten, geladen) => liquid.parseAndRenderSync(farbblock.slice(farbStart, farbEnde), {
  color_picker_id: 'x', color_option: { name: 'Farbe' }, color_option_index: 0, selected_color: geladen.farbe,
  selected_variant: { id: geladen.id, options: werte(geladen) },
  product: {
    id: 77, url: '/products/test', options: ['Farbe', 'Option'].slice(0, werte(geladen).length),
    variants: varianten.map((v) => ({ id: v.id, options: werte(v), available: true })),
  },
});

class El {
  constructor() {
    Object.assign(this, { value: '', textContent: '', hidden: false, disabled: false, checked: false, open: false, isConnected: true,
      validity: { badInput: false }, dataset: {}, attrs: new Map(), hoerer: {}, kinder: [], teile: new Map() });
    this.style = { setProperty() {} };
    const klassen = new Set();
    this.classList = { add: (k) => klassen.add(k), remove: (...k) => k.forEach((x) => klassen.delete(x)), contains: (k) => klassen.has(k), toggle() {} };
  }
  get firstChild() { return this.kinder[0]; }
  appendChild(k) { this.kinder.push(k); return k; }
  removeChild(k) { this.kinder.splice(this.kinder.indexOf(k), 1); }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }
  addEventListener(typ, f, o) { (this.hoerer[typ] ||= []).push({ f, vorab: o === true || Boolean(o?.capture) }); }
  // Am Ziel selbst laufen capture-Hoerer zuerst, sonst gilt die Reihenfolge der Anmeldung.
  dispatchEvent(e) {
    const alle = this.hoerer[e.type] || [];
    [...alle.filter((h) => h.vorab), ...alle.filter((h) => !h.vorab)].forEach((h) => h.f(e));
  }
  closest() { return null; }
  contains() { return false; }
  querySelector(s) { return this.teile.get(s) ?? null; }
  querySelectorAll() { return []; }
  focus() {}
  scrollIntoView() {}
}

// klappweg = Vorlage einfassung (Teppich nach Mass); wort 'matte' = Vorlage matte-nach-mass.
// nativ = Horizon-Variantenfelder stehen zusaetzlich auf der Seite (Matte, Laeufer).
function seite(suche = '', {
  klappweg = true, wort = 'teppich', wiederhergestellt = null, bildschirm = 390, nativ = false, varianten = FARBEN,
} = {}) {
  const eintraege = [{ href: 'https://shop.example/products/test' + suche, state: null }];
  let stelle = 0;
  const adresse = () => new URL(eintraege[stelle].href);
  const location = {};
  for (const k of ['href', 'search', 'hash', 'pathname', 'origin']) Object.defineProperty(location, k, { get: () => adresse()[k] });

  // Radio-Gruppe wie im Browser: ein Haken loescht die anderen.
  const radios = (name, liste, start = liste[0]) => {
    const alle = liste.map((value) => {
      let an = value === start;
      return Object.defineProperty(Object.assign(new El(), { name, value }), 'checked', {
        get: () => an,
        set(v) { if (v) alle.forEach((x) => { if (x.value !== value) x.checked = false; }); an = v; },
      });
    });
    return alle;
  };
  // Liquid: selected_or_first_available_variant - bei unbekannter ID die erste lieferbare Farbe.
  const geladen = varianten.find((v) => String(v.id) === adresse().searchParams.get('variant')) ?? varianten[0];
  const farbnamen = [...new Set(varianten.map((v) => v.farbe))];
  const formen = radios('tp-ek-form-x', ['rechteck', 'rund', 'oval', 'abgerundete-ecken']);
  const ecken = radios('tp-ek-radius-x', ['10', '20', '30']);
  const farben = radios('color-swatch-x', farbnamen, geladen.farbe);
  farben.forEach((f) => { f.matches = () => true; });
  const horizon = {
    Farbe: radios('options[Farbe]', farbnamen, geladen.farbe),
    Option: radios('options[Option]', [...new Set(varianten.map((v) => v.option).filter(Boolean))], geladen.option),
  };
  const formularId = Object.assign(new El(), { value: String(geladen.id) });

  const root = new El();
  root.id = 'ek';
  if (klappweg) root.dataset.tpKlappweg = '';
  const NAMEN = ['konfig', 'breite', 'laenge', 'label-breite', 'groessen', 'groessen-wrap', 'groessen-label', 'grenzen', 'fehler', 'vorschau',
    'svg', 'legende', 'rechnung', 'summe', 'cta', 'cta-hinweis', 'service-hinweis', 'warenkorb', 'radius', 'formen', 'tp-ek-daten'];
  for (const n of NAMEN) root.teile.set(`[data-${n}]`, new El());
  const feld = (n) => root.teile.get(`[data-${n}]`);
  // Der Browser fuellt Felder nach "Zurueck" ohne Seitenspeicher vor den Skripten wieder aus,
  // ausser das Feld traegt autocomplete="off" (HTML-Standard).
  if (wiederhergestellt && !/<input[^>]*autocomplete="off"[^>]*data-breite>/.test(massfelder)) [feld('breite').value, feld('laenge').value] = wiederhergestellt;
  feld('tp-ek-daten').textContent = JSON.stringify({
    art: 'ketteln', max_breite_cm: 400, max_laenge_cm: 1000, min_seite_cm: 50, wort, mindestpreis_cent: 0, erster_schritt: 2,
    kettel: { id: 9, price: 19 }, formen: formen.map((f) => f.value), produkt: 'Testteppich', produkt_id: 77, produkt_url: '/products/test',
    selected_id: geladen.id, varianten: varianten.map((v) => ({ ...v, available: true, max_breite_cm: 400 })),
  });
  root.querySelector = (s) => {
    const gruppe = /tp-ek-form-|^\[data-formen\] input/.test(s) ? formen : s.includes('tp-ek-radius-') ? ecken : null;
    if (!gruppe) return root.teile.get(s) ?? null;
    const wert = /\[value="([^"]+)"\]/.exec(s)?.[1];
    if (wert) return gruppe.find((r) => r.value === wert) ?? null;
    return s.includes(':checked') ? gruppe.find((r) => r.checked) ?? null : gruppe[0];
  };

  const farbwahl = new El();
  farbwahl.querySelectorAll = () => farben;
  const document = new El();
  const FORMULAR = 'form[action*="/cart/add"] input[name="id"]';
  Object.assign(document, {
    readyState: 'complete', body: new El(), documentElement: new El(), activeElement: null,
    createElement: () => new El(), createElementNS: () => new El(), getElementById: () => null,
    querySelector: (s) => (s === 'color-swatch-picker-x' ? farbwahl : s === FORMULAR ? formularId : null),
    querySelectorAll: (s) => {
      if (s === '[data-tp-ek]' || (klappweg && s === '.tp-kaufweg-neu')) return [root];
      if (s === FORMULAR) return [formularId];
      const option = /^input\[type="radio"\]\[name="options\[(\w+)\]"\]$/.exec(s)?.[1];
      return nativ && option ? horizon[option] : [];
    },
  });
  const gesendet = [];
  const wartend = [];
  const takte = () => { while (wartend.length) wartend.shift()(); };
  const window = new El();
  const ersetzen = (state, neu) => { eintraege[stelle] = { state, href: new URL(neu, adresse()).href }; };
  Object.assign(window, {
    location, document, innerWidth: bildschirm, innerHeight: 844, TPMass: globalThis.TPMass, URL, URLSearchParams, console, queueMicrotask,
    history: { get state() { return eintraege[stelle].state; }, replaceState: (state, _titel, neu) => ersetzen(state, neu) },
    setTimeout: (f) => wartend.push(f), clearTimeout() {},
    fetch: (_url, anfrage) => { gesendet.push(JSON.parse(anfrage.body)); return new Promise(() => {}); },
    Event: class { constructor(type) { this.type = type; } },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    MutationObserver: class { observe() {} disconnect() {} },
  });
  for (const k of ['addEventListener', 'dispatchEvent']) window[k] = window[k].bind(window);
  window.window = window;
  vm.createContext(window);
  for (const skript of [farbskript(varianten, geladen), konfigurator, kaufweg]) vm.runInContext(skript, window);
  takte();

  const melden = (el, type, target = el, mehr = {}) => { el.dispatchEvent({ type, target, ...mehr }); takte(); };
  const eintrag = (href, state) => { stelle += 1; eintraege.splice(stelle, Infinity, { href, state }); };
  const gehen = (schritt) => { stelle += schritt; assert.ok(eintraege[stelle], 'Verlaufseintrag da'); melden(window, 'popstate'); };
  const gewaehlt = (gruppe) => gruppe.find((r) => r.checked).value;
  // change steigt auf: erst die Gruppe, dann der Konfigurator.
  const waehlen = (gruppe, wert, ...wege) => { const r = gruppe.find((x) => x.value === wert); r.checked = true; wege.forEach((el) => melden(el, 'change', r)); };
  return {
    feld, vorbelegt: () => root.hasAttribute('data-tp-ek-vorbelegt'),
    tippen(n, wert) { feld(n).value = wert; melden(feld(n), 'input'); },
    form: (wert) => waehlen(formen, wert, feld('formen'), root),
    farbe: (wert) => waehlen(farben, wert, farbwahl),
    // Horizon wechselt die zweite Option: Adresse, Formular und variant:update (assets/variant-picker.js).
    option(wert) {
      horizon.Option.find((r) => r.value === wert).checked = true;
      const v = varianten.find((x) => x.farbe === gewaehlt(farben) && x.option === wert);
      const url = adresse();
      url.searchParams.set('variant', v.id);
      ersetzen({}, url.href);
      formularId.value = String(v.id);
      melden(document, 'variant:update', document, { detail: { resource: { id: v.id }, data: { productId: 77 } } });
    },
    sprung(anker) { eintrag(new URL(anker, adresse()).href, null); melden(window, 'popstate'); },
    // assets/cart-drawer.js legt nur am Handy einen eigenen Eintrag an; Schliessen geht zurueck.
    warenkorbfenster() {
      if (bildschirm >= 750) return;
      eintrag(adresse().href, { ...eintraege[stelle].state, cartDrawerOpen: true });
      gehen(-1);
    },
    zurueck: () => gehen(-1), vor: () => gehen(1),
    merken: (state) => { eintraege[stelle].state = state; }, state: () => eintraege[stelle].state,
    adresse: () => adresse().searchParams, anker: () => adresse().hash,
    felder: () => [gewaehlt(formen), feld('breite').value, feld('laenge').value],
    farbfeld: () => gewaehlt(farben), horizonFarbe: () => gewaehlt(horizon.Farbe), formular: () => String(formularId.value),
    ecke: () => gewaehlt(ecken), preis: () => feld('summe').textContent,
    kaufbar: () => !feld('konfig').hidden && !feld('cta').hidden && !feld('cta').disabled,
    // Teppichzeile, die der Klick auf den Kaufknopf in den Warenkorb legen wuerde.
    async kaufen() {
      melden(feld('cta'), 'click');
      await new Promise((fertig) => { setImmediate(fertig); });
      assert.equal(gesendet.length, 1, 'genau eine Anfrage');
      const zeile = gesendet[0].items.find((z) => z.properties['Maße']);
      return { id: zeile.id, text: zeile.properties._Zuschnitt };
    },
  };
}

// Farbfeld, Adresse, Formular, Preis und Warenkorbanfrage nennen dieselbe Variante.
async function allesGleich(s, id, mass, varianten = FARBEN) {
  const v = varianten.find((x) => x.id === id);
  const [breite, laenge] = mass;
  const ist = { farbfeld: s.farbfeld(), adresse: s.adresse().get('variant'), formular: s.formular(), preis: s.preis() };
  const zeile = await s.kaufen();
  assert.deepEqual({ ...ist, warenkorb: zeile.id }, {
    farbfeld: v.farbe, adresse: String(id), formular: String(id), warenkorb: id,
    preis: seite(`?variant=${id}&breite=${breite}&laenge=${laenge}`, { varianten }).preis(), // wie bei direktem Aufruf
  });
  assert.ok(zeile.text.includes(v.farbe) && zeile.text.includes(`${breite} × ${laenge} cm`), zeile.text);
}

// ---- Masswechsel ----

test('Masswechsel: Preis, Adresse und Bestellung folgen dem Feld, ein geleertes Feld sperrt den Kauf', async () => {
  const s = seite();
  assert.equal(s.kaufbar(), false, 'ohne Mass kein Kauf');
  s.tippen('breite', '200'); s.tippen('laenge', '300');
  assert.equal(s.kaufbar(), true);
  const preis = s.preis();
  s.tippen('breite', '250');
  assert.notEqual(s.preis(), preis);
  assert.equal(s.adresse().get('breite'), '250');
  s.tippen('laenge', '');
  assert.equal(s.kaufbar(), false);
  assert.equal(s.preis(), '–', 'kein alter Preis');
  assert.equal(s.adresse().get('breite'), null, 'kein altes Mass in der Adresse');
  s.tippen('laenge', '320');
  assert.match((await s.kaufen()).text, /250 × 320 cm/);
});

test('Formwechsel Rechteck, Rund und zurueck: Durchmesser ohne Laenge in der Adresse, Laenge bleibt erhalten', () => {
  const s = seite();
  s.tippen('breite', '200'); s.tippen('laenge', '300');
  s.form('rund');
  assert.equal(s.adresse().get('form'), 'rund');
  assert.equal(s.adresse().get('laenge'), null);
  s.form('rechteck');
  assert.deepEqual(s.felder(), ['rechteck', '200', '300']);
  assert.equal(s.adresse().get('laenge'), '300');
});

// ---- Gespeicherte Auswahl aus der Adresse ----

test('Gespeicherte Auswahl laden: Farbe, Form, Mass und Eckradius kommen genau so in die Bestellung', async () => {
  const s = seite('?variant=2&breite=200&laenge=300&form=abgerundete-ecken&radius=30');
  assert.deepEqual(s.felder(), ['abgerundete-ecken', '200', '300']);
  assert.equal(s.ecke(), '30');
  assert.equal(s.farbfeld(), 'Beige');
  assert.equal(s.adresse().get('radius'), '30', 'die Adresse bleibt nach dem Laden vollstaendig');
  const { text } = await s.kaufen();
  for (const teil of ['Beige', 'Abgerundete Ecken', '200 × 300 cm', 'Eckradius 30 cm']) assert.ok(text.includes(teil), `${teil} fehlt: ${text}`);
});

test('Link mit unbekannter Farbvariante: die Seite zeigt die erste Farbe und bleibt bedienbar', { todo: 'Befund 3: aktuelleVariante() verwirft die von Shopify gewaehlte Ersatzfarbe' }, () => {
  const s = seite('?variant=999&breite=200&laenge=300&form=rechteck');
  assert.equal(s.farbfeld(), 'Grau');
  assert.equal(s.kaufbar(), true);
});

// ---- Sichtbare Farbe = bestellte Farbe ----

for (const bildschirm of [390, 1440]) {
  const start = (suche = '?variant=1', mehr = {}) => {
    const s = seite(suche, { bildschirm, ...mehr });
    s.tippen('breite', '200'); s.tippen('laenge', '300');
    return s;
  };

  test(`${bildschirm} px, Farbwechsel ohne Zurueck: alles nennt die neue Farbe`, async () => {
    const s = start();
    s.farbe('Beige');
    await allesGleich(s, 2, ['200', '300']);
  });

  test(`${bildschirm} px, Bewertungen, Farbwechsel, Zurueck: alles nennt die sichtbare Farbe`, async () => {
    const s = start();
    s.sprung('#bewertungen');
    s.farbe('Beige');
    s.zurueck();
    assert.equal(s.anker(), '', 'der Sprung ist rueckgaengig');
    await allesGleich(s, 2, ['200', '300']);
  });

  test(`${bildschirm} px, Zurueck, neue Farbe, Vor: alles nennt die sichtbare Farbe`, async () => {
    const s = start();
    s.sprung('#bewertungen');
    s.farbe('Beige');
    s.zurueck();
    s.farbe('Grau');
    s.vor();
    assert.equal(s.anker(), '#bewertungen');
    await allesGleich(s, 1, ['200', '300']);
  });

  test(`${bildschirm} px, mehrmals vor und zurueck ohne neue Wahl: die Farbe bleibt`, async () => {
    const s = start();
    s.sprung('#bewertungen');
    s.farbe('Beige');
    for (let i = 0; i < 3; i++) { s.zurueck(); s.vor(); }
    s.zurueck();
    await allesGleich(s, 2, ['200', '300']);
  });

  test(`${bildschirm} px, Seite ohne ?variant= geoeffnet: Zurueck faellt nicht auf die erste Farbe`, async () => {
    const s = seite('', { bildschirm });
    s.sprung('#bewertungen');
    s.farbe('Beige');
    s.zurueck();
    s.tippen('breite', '200'); s.tippen('laenge', '300');
    await allesGleich(s, 2, ['200', '300']);
  });

  test(`${bildschirm} px, Farbe und Mass geaendert, Zurueck: Mass aus der Adresse, sichtbare Farbe, passender Preis`, async () => {
    const s = start();
    s.sprung('#bewertungen');
    s.farbe('Beige');
    s.tippen('breite', '250');
    s.zurueck();
    assert.deepEqual(s.felder(), ['rechteck', '200', '300']);
    await allesGleich(s, 2, ['200', '300']);
  });

  test(`${bildschirm} px, Warenkorbfenster zwischendurch: Farbe und Mass bleiben`, async () => {
    const s = start();
    s.sprung('#bewertungen');
    s.farbe('Beige');
    s.warenkorbfenster();
    s.zurueck();
    await allesGleich(s, 2, ['200', '300']);
  });

  test(`${bildschirm} px, Matte mit Horizon-Feldern: auch das Horizon-Farbfeld stimmt ueberein`, async () => {
    const s = start('?variant=1', { klappweg: false, wort: 'matte', nativ: true });
    s.sprung('#bewertungen');
    s.farbe('Beige');
    s.zurueck();
    assert.equal(s.horizonFarbe(), 'Beige');
    await allesGleich(s, 2, ['200', '300']);
  });

  test(`${bildschirm} px, zwei Optionen: Zurueck haelt Farbe und zweite Option zusammen`, async () => {
    const s = start('?variant=1', { nativ: true, varianten: FARBEN_BREITEN });
    s.sprung('#bewertungen');
    s.farbe('Beige');
    s.option('100');
    s.zurueck();
    await allesGleich(s, 4, ['200', '300'], FARBEN_BREITEN);
  });
}

test('Zurueck behaelt den Stand anderer Skripte am Verlaufseintrag und fremde Parameter', () => {
  const s = seite('?variant=1&utm_source=test');
  s.merken({ tpLaengenLaeufer: { band: 'Sand' } });
  s.sprung('#bewertungen');
  s.farbe('Beige');
  s.zurueck();
  assert.deepEqual(s.state(), { tpLaengenLaeufer: { band: 'Sand' } });
  assert.equal(s.adresse().get('utm_source'), 'test');
});

test('Zurueck ohne Farbwechsel schreibt keine Variante in eine Adresse, die keine hatte', () => {
  const s = seite();
  s.sprung('#bewertungen');
  s.zurueck();
  assert.equal(s.adresse().get('variant'), null);
});

// ---- Sprunglink behaelt Eingaben ----

test('Sprung zu den Bewertungen: ein vollstaendiges Mass bleibt stehen', () => {
  const s = seite();
  s.tippen('breite', '200'); s.tippen('laenge', '300');
  s.sprung('#bewertungen');
  assert.deepEqual(s.felder(), ['rechteck', '200', '300']);
  assert.equal(s.kaufbar(), true);
});

test('Sprung, neues Mass, Zurueck: Felder, Adresse und Bestellung gehoeren zusammen', async () => {
  const s = seite('?variant=1');
  s.tippen('breite', '200'); s.tippen('laenge', '300');
  s.sprung('#bewertungen');
  s.tippen('breite', '250');
  s.zurueck();
  await allesGleich(s, 1, ['200', '300']);
});

test('Sprung zu den Bewertungen und zurueck: eine halbe Eingabe bleibt stehen', () => {
  const s = seite();
  s.tippen('breite', '200');
  s.sprung('#bewertungen');
  assert.deepEqual(s.felder(), ['rechteck', '200', '']);
  s.zurueck();
  assert.deepEqual(s.felder(), ['rechteck', '200', '']);
});

test('Sprung zu den Bewertungen und zurueck: die gewaehlte Form ohne Mass bleibt stehen', () => {
  const s = seite();
  s.form('rund');
  s.sprung('#bewertungen');
  assert.equal(s.felder()[0], 'rund');
  s.zurueck();
  assert.equal(s.felder()[0], 'rund');
});

test('Matte: Einstiegsmass, Preis und Beispiel-Merkmal bleiben beim Sprung und zurueck stehen', () => {
  const s = seite('', { klappweg: false, wort: 'matte' });
  const vorher = [...s.felder(), s.preis(), s.vorbelegt()];
  assert.deepEqual(vorher.slice(0, 3), ['rechteck', '60', '90']);
  assert.equal(s.vorbelegt(), true);
  s.sprung('#bewertungen');
  assert.deepEqual([...s.felder(), s.preis(), s.vorbelegt()], vorher);
  s.zurueck();
  assert.deepEqual([...s.felder(), s.preis(), s.vorbelegt()], vorher);
});

test('Matte: vom Browser wieder ausgefuelltes Einstiegsmass gilt weiter nur als Beispiel', { todo: 'Befund 4: vorbelegen() haelt das wiederhergestellte Beispielmass fuer eine Eingabe' }, () => {
  const s = seite('', { klappweg: false, wort: 'matte', wiederhergestellt: ['60', '90'] });
  assert.equal(s.vorbelegt(), true);
});

// ---- Handytastatur ----

test('Tastatur: Breite fuehrt weiter, Laenge schliesst ab', () => {
  const s = seite();
  assert.equal(s.feld('breite').getAttribute('enterkeyhint'), 'next');
  assert.equal(s.feld('laenge').getAttribute('enterkeyhint'), 'done');
});

test('Tastatur: bei Rund ist der Durchmesser das letzte Feld', { todo: 'Befund 5: enterkeyhint wird nur einmal beim Start gesetzt' }, async () => {
  const s = seite();
  s.form('rund');
  await new Promise((fertig) => { setImmediate(fertig); });
  assert.equal(s.feld('breite').getAttribute('enterkeyhint'), 'done');
});
