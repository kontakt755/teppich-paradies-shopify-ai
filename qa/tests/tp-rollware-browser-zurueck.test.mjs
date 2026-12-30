// Browser "Zurueck" auf die Produktseite: Der Browser stellte die Rollenbreite
// 500 cm wieder her, der Rechner zeigte aber weiter die Preise der 400er-Rolle
// (3 m = 659,40 statt 824,25 EUR), und die Laenge war leer. Hier laeuft das
// ganze Asset (vm) mit einem kleinen DOM-Ersatz, ohne Browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const lies = (datei) => readFileSync(new URL('../../assets/' + datei, import.meta.url), 'utf8');
const art = lies('tp-rollware-art.js');
const rechner = lies('tp-rollware-rechner.js');

class El {
  constructor(tag = 'div') {
    Object.assign(this, { tagName: tag.toUpperCase(), value: '', type: '', name: '', textContent: '', hidden: false,
      checked: false, disabled: false, children: [], attrs: {}, hoerer: {}, dataset: {}, options: [], clientWidth: 300 });
    this.style = { setProperty() {} };
    this.klassen = new Set();
    this.classList = {
      add: (k) => this.klassen.add(k), remove: (k) => this.klassen.delete(k),
      toggle: (k, an) => (an ? this.klassen.add(k) : this.klassen.delete(k)),
      contains: (k) => this.klassen.has(k),
    };
  }
  get firstChild() { return this.children[0]; }
  appendChild(k) {
    this.children.push(k);
    if (this.tagName === 'SELECT') { this.options.push(k); this.value ||= k.value; }
    return k;
  }
  removeChild(k) { this.children.splice(this.children.indexOf(k), 1); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, f) { (this.hoerer[t] ||= []).push(f); }
  feuer(t, e = {}) { (this.hoerer[t] || []).forEach((f) => f(e)); }
  querySelector() { return null; }
  focus() {}
  scrollIntoView() {}
  querySelectorAll() { return []; }
}

// verlauf = Verlaufseintrag; dasselbe Objekt noch einmal = "Zurueck".
function seite(verlauf = { state: null }) {
  const felder = {};
  const feld = (s, tag) => (felder[s] ||= new El(tag));
  const radio = (value, checked) => Object.assign(new El('input'), { type: 'radio', name: 'tp-rwc-art-t', value, checked });
  const arten = [radio('meter', true), radio('raum', false)];
  const seg = feld('[data-width-seg]');
  const breiten = () => seg.children.filter((k) => k.tagName === 'INPUT');
  // Radio-Gruppe wie im Browser: ein Haken loescht die anderen.
  seg.appendChild = (k) => {
    if (k.tagName === 'INPUT') {
      let an = k.checked;
      Object.defineProperty(k, 'checked', { get: () => an, set: (v) => { if (v) breiten().forEach((r) => { if (r !== k) r.checked = false; }); an = v; } });
    }
    seg.children.push(k);
  };
  const FEHLT = ['[data-rolle-svg]', '[data-extra="holz"]', '[data-extra="haft"]', '[data-einfass-box]', '[data-muster-link]', '[data-holz-meter]'];
  const leiste = feld('[data-extra="leiste"]');
  feld('[data-leiste-hoehe]', 'select');
  const root = new El();
  root.contains = () => false;
  root.querySelectorAll = (s) => (s.includes('tp-rwc-art-') ? arten : []);
  root.querySelector = (s) => {
    if (s.includes('name="tp-rwc-width-')) return breiten().find((r) => r.checked) || null;
    if (s.includes('name="tp-rwc-art-')) return arten.find((r) => r.checked) || null;
    return FEHLT.includes(s) ? null : feld(s, 'input');
  };
  leiste.querySelector = (s) => feld(s, 'input');
  const variante = (id, breite, price) => ({ id, options: ['Ocker', breite], price, available: true, einfassen: 'Verfügbar' });
  const daten = {
    options: [{ name: 'Farbe', values: ['Ocker'] }, { name: 'Rollenbreite', values: ['400 cm', '500 cm', 'Wunschmaß'] }], produkt_art: 'Teppichboden', selected_options: ['Ocker', '400 cm'],
    variants: [variante(1, '400 cm', 5495), variante(2, '500 cm', 5495), variante(3, 'Wunschmaß', 7495)],
    leiste: [{ id: 8, title: '6 cm', options: ['6 cm'], price: 900 }, { id: 9, title: '10 cm', options: ['10 cm'], price: 1200 }],
  };
  const fenster = new El();
  verlauf.schreiben ??= 0;
  const takte = [];
  verlauf.replaceState = (s) => { if (verlauf.gesperrt) throw new Error('SecurityError'); verlauf.state = structuredClone(s); verlauf.schreiben++; };
  Object.assign(fenster, {
    history: verlauf,
    location: { search: '', href: 'https://shop.example/p', origin: 'https://shop.example' },
    matchMedia: () => ({ matches: false }),
  });
  const document = Object.assign(new El(), {
    getElementById: () => root,
    querySelector: (s) => (s.startsWith('[data-rwc-data-') ? { textContent: JSON.stringify(daten) } : null),
    createElement: (t) => new El(t), createElementNS: (_, t) => new El(t),
    createTextNode: (t) => Object.assign(new El('#text'), { textContent: t }),
  });
  const ctx = vm.createContext({ window: fenster, document, URL, URLSearchParams, Node: class {}, setTimeout: (f) => { takte.push(f); }, getComputedStyle: () => ({}) });
  vm.runInContext(art, ctx);
  fenster.TPRollwareArt ??= ctx.TPRollwareArt;
  vm.runInContext(rechner, ctx);
  fenster.tpRwcInit({ id: 't', pid: 1, maxLaengeCm: 5000, minLaengeCm: 0, bestandGefuehrt: false });
  assert.equal(breiten().length, 2, 'Rechner ist nicht gestartet');
  const breiteSetzen = (cm) => breiten().forEach((r) => { r.checked = Number(r.value) === cm; });
  return {
    verlauf, root, feld, breiteSetzen, cta: feld('[data-cta]'),
    laenge: feld('[data-length-input]'), wunsch: feld('[data-wunsch-input]'),
    tippe(f, wert) { f.value = wert; f.feuer('input'); },
    waehle(cm) { breiteSetzen(cm); root.feuer('change', { target: breiten().find((r) => r.checked) }); },
    waehleArt(w) { arten.forEach((r) => { r.checked = r.value === w; }); root.feuer('change', { target: arten[0] }); },
    // spaet: was der Browser erst nach pageshow, vor dem naechsten Takt setzt.
    zeigeSeite(persisted = false, spaet = () => {}) {
      fenster.feuer('pageshow', { persisted });
      spaet();
      takte.splice(0).forEach((f) => f());
    },
    // Zurueck/Vor innerhalb der Seite: anderer Eintrag, die Felder bleiben stehen.
    wechsleEintrag(state) { verlauf.state = state; fenster.feuer('popstate', { state }); },
    breite: () => Number(breiten().find((r) => r.checked).value),
    art: () => arten.find((r) => r.checked).value,
    summe: () => feld('[data-total]').textContent,
  };
}

test('Browser stellt 500 cm still wieder her: pageshow gleicht alle Anzeigen ab', () => {
  for (const persisted of [false, true]) {
    const s = seite();
    s.tippe(s.laenge, '300');
    assert.equal(s.summe(), '659,40 €');
    s.breiteSetzen(500); // wie der Browser: ohne change-Ereignis
    s.zeigeSeite(persisted);
    assert.equal(s.summe(), '824,25 €');
    assert.equal(s.root.getAttribute('data-tp-breite'), '500');
  }
});

test('Zurueck: Breite 500, Laenge 3 m und Preis stehen wieder da', () => {
  const vorher = seite();
  vorher.waehle(500);
  vorher.tippe(vorher.laenge, '300');
  assert.equal(vorher.summe(), '824,25 €');
  const s = seite(vorher.verlauf);
  s.zeigeSeite();
  assert.equal(s.breite(), 500);
  assert.equal(s.laenge.value, '300');
  assert.equal(s.summe(), '824,25 €');
  assert.equal(s.root.getAttribute('data-tp-laenge'), '300');
  assert.equal(s.cta.getAttribute('aria-disabled'), 'false');
});

test('Zurueck im Raummass: Art, eigene Breite und Laenge bleiben', () => {
  const vorher = seite();
  vorher.waehleArt('raum');
  vorher.tippe(vorher.wunsch, '250');
  vorher.tippe(vorher.laenge, '4 m');
  const s = seite(vorher.verlauf);
  s.zeigeSeite();
  assert.deepEqual([s.art(), s.wunsch.value, s.laenge.value], ['raum', '250', '4 m']);
  assert.equal(s.summe(), '749,50 €');
});

test('Zurueck: eigene Fussleisten-Angaben werden nicht durch den Vorschlag ersetzt', () => {
  const vorher = seite();
  vorher.feld('[data-leiste-an]').checked = true;
  vorher.tippe(vorher.laenge, '300');
  vorher.feld('[data-leiste-hoehe]').value = '10 cm';
  vorher.tippe(vorher.feld('[data-leiste-meter]'), '8');
  assert.equal(vorher.summe(), '755,40 €');
  const s = seite(vorher.verlauf);
  s.feld('[data-leiste-an]').checked = true; // Haken stellt der Browser her
  s.zeigeSeite();
  assert.equal(s.feld('[data-leiste-meter]').value, '8');
  assert.equal(s.feld('[data-leiste-hoehe]').value, '10 cm');
  assert.equal(s.summe(), '755,40 €');
});

// Review PR 3492: Der Eintrag des Warenkorb-Fensters traegt den Stand vom Oeffnen
// (assets/cart-drawer.js). Nach Schliessen, Aendern, "Vor" und Neuladen gilt das Sichtbare.
test('Vor auf einen Eintrag mit altem Stand: nach dem Neuladen gelten die zuletzt sichtbaren Eingaben', () => {
  const s = seite();
  s.tippe(s.laenge, '300');
  const fenster = { ...structuredClone(s.verlauf.state), cartDrawerOpen: true };
  s.waehle(500);
  s.tippe(s.laenge, '450');
  s.wechsleEintrag(fenster);
  assert.equal(s.laenge.value, '450');
  assert.equal(s.verlauf.state.cartDrawerOpen, true, 'fremde Angaben am Eintrag bleiben');
  const neu = seite(s.verlauf);
  neu.zeigeSeite();
  assert.deepEqual([neu.breite(), neu.laenge.value], [500, '450']);
});

test('Mehrere Bahnen: die Gesamtlaenge kommt nicht als ein Stueck zurueck', () => {
  const vorher = seite();
  for (const [k, v] of [['data-bahnen', 2], ['data-bahn-laenge', 300], ['data-bahn-breite', 400]]) vorher.root.setAttribute(k, v);
  vorher.tippe(vorher.laenge, '600');
  assert.notEqual(vorher.summe(), '–');
  assert.equal(seite(vorher.verlauf).laenge.value, '');
});

test('Frischer Aufruf bleibt leer, fremder Verlaufsstand bleibt erhalten', () => {
  const s = seite({ state: { path: '/p?variant=1' } });
  assert.equal(s.laenge.value, '');
  s.tippe(s.laenge, '300');
  assert.equal(s.verlauf.state.path, '/p?variant=1');
  const n = s.verlauf.schreiben;
  s.zeigeSeite();
  assert.equal(s.verlauf.schreiben, n, 'unveraenderter Stand schreibt nicht erneut');
});

test('Gesperrter Verlauf stoert den Rechner nicht', () => {
  const s = seite({ state: null, gesperrt: true });
  s.tippe(s.laenge, '300');
  assert.equal(s.summe(), '659,40 €');
});

test('Gesperrter Verlauf, 500 cm kommt still erst nach pageshow: Preise stimmen', () => {
  for (const persisted of [false, true]) {
    const s = seite({ state: null, gesperrt: true });
    s.tippe(s.laenge, '300');
    s.zeigeSeite(persisted, () => s.breiteSetzen(500));
    assert.equal(s.summe(), '824,25 €');
    assert.equal(s.root.getAttribute('data-tp-breite'), '500');
  }
});

test('pageshow ueberschreibt die laufende Warenkorb-Rueckmeldung nicht', () => {
  const sperre = (s) => { s.cta.tpGesperrt = true; s.cta.textContent = '12 m² hinzugefügt'; };
  // Sperre schon vor pageshow oder erst zwischen pageshow und dem naechsten Takt.
  for (const spaet of [false, true]) {
    const s = seite();
    s.tippe(s.laenge, '300');
    if (!spaet) sperre(s);
    s.zeigeSeite(true, () => { if (spaet) sperre(s); });
    assert.equal(s.cta.textContent, '12 m² hinzugefügt');
  }
});

// Codex-Review zu #3456: "Bitte Laenge eingeben" fuehrt zum Feld, ist also kein
// gesperrter Knopf. fetch fehlt im Testkontext: Ein Kaufversuch wuerde abstuerzen.
test('Hinweisknopf ist bedienbar, kauft aber nicht; echte Fehleingabe bleibt gesperrt', () => {
  const s = seite();
  const stand = () => [s.cta.textContent, s.cta.getAttribute('aria-disabled')];
  assert.deepEqual(stand(), ['Bitte Länge eingeben', 'false']);
  s.cta.feuer('click');
  assert.deepEqual(stand(), ['Bitte Länge eingeben', 'false']);
  assert.equal(s.cta.getAttribute('data-geklickt'), '');
  s.tippe(s.laenge, '20');
  assert.equal(s.cta.getAttribute('aria-disabled'), 'true');
  s.tippe(s.laenge, '300');
  assert.deepEqual(stand(), ['In den Warenkorb', 'false']);
});
