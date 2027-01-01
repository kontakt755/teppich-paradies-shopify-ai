// Beratungsseite (/pages/kontakt) bedienen: Absenden, Abbruch, Doppelklick,
// Produktvorschlaege bei langsamem Netz, Pflichtfelder, Kontaktwege, 320 px.
// Dazu die gleiche Absende-Sperre der Kurzanfrage (Start- und Serviceseiten).
// Nur synthetische Daten, kein Netz, kein Browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';

const lies = (pfad) => readFileSync(new URL('../../' + pfad, import.meta.url), 'utf8');
const skript = lies('assets/tp-sample-request.js');
const markup = lies('sections/contact-form.liquid');

function ziel(extra = {}) {
  const hoerer = {};
  const attribute = new Map();
  return {
    value: '', hidden: false, textContent: '', required: false, isConnected: true, children: [], ...extra,
    setAttribute(k, v) { attribute.set(k, v); }, getAttribute(k) { return attribute.get(k); }, hasAttribute(k) { return attribute.has(k); },
    addEventListener(typ, fn, capture) { (hoerer[typ] ||= []).push({ fn, capture: capture === true }); }, removeEventListener() {},
    appendChild(kind) { this.children.push(kind); }, setCustomValidity(text) { this.fehler = text; },
    contains() { return false; }, focus() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    melde(typ, daten = {}) {
      const ereignis = {
        type: typ, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; },
        stopImmediatePropagation() { this.gestoppt = true; }, ...daten,
      };
      for (const { fn } of (hoerer[typ] || []).toSorted((a, b) => b.capture - a.capture)) if (!ereignis.gestoppt) fn(ereignis);
      return ereignis;
    },
  };
}

function uhrwerk() {
  const uhr = { jetzt: 0, liste: new Map(), nr: 0 };
  return {
    setTimeout: (fn, ms = 0) => { uhr.liste.set(++uhr.nr, { fn, um: uhr.jetzt + ms }); return uhr.nr; },
    clearTimeout: (id) => uhr.liste.delete(id),
    warte(ms) {
      uhr.jetzt += ms;
      for (const [id, t] of [...uhr.liste]) if (t.um <= uhr.jetzt) { uhr.liste.delete(id); t.fn(); }
    },
  };
}

function seite(search) {
  const { warte, ...zeit } = uhrwerk();
  const abrufe = [];
  const versteckt = new Map();
  const sonstige = new Map();
  const formular = ziel();
  const eingabe = ziel({ form: formular });
  const liste = ziel({ hidden: true });
  Object.defineProperty(liste, 'innerHTML', { set() { this.children.length = 0; } });
  const nachricht = ziel({ required: true });
  const box = ziel();
  box.querySelector = (s) => ({ '[data-tp-produktwahl-feld]': eingabe, '[data-tp-produktwahl-liste]': liste })[s] || null;
  const root = ziel();
  root.querySelector = (s) => {
    if (s === '[data-tp-produktwahl]') return box;
    if (s === 'form.contact-form') return formular;
    if (s === '[data-message-field]') return nachricht;
    if (s.startsWith('.tp-')) return null;
    const name = /^\[data-tp-hidden-field="(.+)"\]$/.exec(s)?.[1];
    const ablage = name ? versteckt : sonstige;
    const schluessel = name || s;
    if (!ablage.has(schluessel)) ablage.set(schluessel, ziel());
    return ablage.get(schluessel);
  };
  const document = ziel({ body: {}, documentElement: {} });
  document.querySelector = (s) => (s === '[data-tp-sample-request]' ? root : null);
  document.createElement = () => ziel();
  const window = ziel({ location: { search, hash: '', origin: 'https://shop.example' } });
  vm.runInNewContext(skript, {
    window, document, URLSearchParams, ...zeit,
    fetch: (url) => new Promise((ok, fehler) => abrufe.push({
      url, fehler: () => fehler(new Error('Netz weg')), antwort: (daten) => ok({ ok: true, json: async () => daten }),
    })),
  });
  return {
    window, document, formular, eingabe, liste, versteckt, sonstige, nachricht, abrufe,
    tippe(text) { eingabe.value = text; eingabe.melde('input'); },
    warte,
  };
}

// Kurzanfrage auf Start- und Serviceseiten (sections/tp-start-kontakt.liquid)
function kurzanfrage() {
  const { warte, ...zeit } = uhrwerk();
  const formular = ziel();
  const karte = ziel();
  karte.querySelector = (s) => (s === 'form' ? formular : null);
  const document = ziel();
  document.querySelector = (s) => (s === '.tp-kon__card--form' ? karte : null);
  const window = ziel({ location: { hash: '' } });
  const code = /{% javascript %}([\s\S]*?){% endjavascript %}/.exec(lies('sections/tp-start-kontakt.liquid'))[1];
  vm.runInNewContext(code, { window, document, ...zeit });
  return { window, formular, warte };
}
const ruhe = () => new Promise((fertig) => setImmediate(fertig));
const treffer = (...produkte) => ({ resources: { results: { products: produkte } } });
const eiche = { title: 'Beispiel Eiche', handle: 'beispiel-eiche', type: 'Klickvinyl', tags: [] };
const buche = { title: 'Beispiel Buche', handle: 'beispiel-buche', type: 'Klickvinyl', tags: [] };

// ---- Absenden --------------------------------------------------------------
for (const [name, oeffnen] of [['Kontaktseite', () => seite('?thema=beratung')], ['Kurzanfrage', kurzanfrage]]) {
  test(`${name}, Doppelklick: nur das erste Absenden geht durch, Zurueck aus dem Browser-Cache gibt frei`, () => {
    const s = oeffnen();
    assert.equal(s.formular.melde('submit').defaultPrevented, false);
    s.warte(300);
    assert.equal(s.formular.melde('submit').defaultPrevented, true);
    s.window.melde('pageshow', { persisted: true });
    assert.equal(s.formular.melde('submit').defaultPrevented, false);
  });

  test(`${name}, Spamschutz laedt noch: angehaltenes Absenden sperrt das Formular nicht`, () => {
    const s = oeffnen();
    let anhalten = true;
    s.formular.addEventListener('submit', (e) => { if (anhalten) e.preventDefault(); });
    assert.equal(s.formular.melde('submit').defaultPrevented, true);
    s.warte(0);
    anhalten = false;
    assert.equal(s.formular.melde('submit').defaultPrevented, false);
  });

  test(`${name}, Spamschutz am Formular: er sendet je Klickfolge einmal`, () => {
    const s = oeffnen();
    let gesendet = 0;
    s.formular.setAttribute('data-hcaptcha-bound', 'true');
    // Wie Shopifys Skript: haelt an und sendet danach selbst, ohne auf defaultPrevented zu achten.
    s.formular.addEventListener('submit', (e) => { e.preventDefault(); gesendet += 1; });
    s.formular.melde('submit');
    for (const ms of [0, 300, 5000]) { s.warte(ms); s.formular.melde('submit'); }
    assert.equal(gesendet, 1);
    s.warte(15000);
    s.formular.melde('submit');
    assert.equal(gesendet, 2);
  });

  test(`${name}, gestopptes Laden: erneutes Senden nach 15 Sekunden moeglich, vorher nicht`, () => {
    const s = oeffnen();
    s.formular.melde('submit');
    s.warte(14000);
    assert.equal(s.formular.melde('submit').defaultPrevented, true);
    s.warte(1000);
    assert.equal(s.formular.melde('submit').defaultPrevented, false);
    // Die Sperre gilt fuer den neuen Versuch wieder.
    assert.equal(s.formular.melde('submit').defaultPrevented, true);
  });
}

// ---- Produktvorschlaege bei langsamem Netz ----------------------------------
test('Vorschlaege: verspaetete Antwort oeffnet die Liste nach Auswahl, Escape, Tab, Klick daneben oder Leeren nicht wieder', async () => {
  const wege = {
    auswahl: (s) => s.liste.children[0].children[0].melde('click'),
    escape: (s) => s.eingabe.melde('keydown', { key: 'Escape' }),
    tab: (s) => s.eingabe.melde('keydown', { key: 'Tab' }),
    'tab in der Liste': (s) => s.liste.melde('keydown', { key: 'Tab' }),
    daneben: (s) => s.document.melde('click', { target: {} }),
    leeren: (s) => s.tippe(''),
  };
  for (const [name, schliessen] of Object.entries(wege)) {
    const s = seite('?thema=musteranfrage');
    s.tippe('Beispiel'); s.warte(250);
    s.abrufe[0].antwort(treffer(eiche)); await ruhe();
    assert.equal(s.liste.hidden, false, name);
    s.tippe('Beispiel E'); s.warte(250);
    schliessen(s);
    s.abrufe[1].antwort(treffer(eiche, buche)); await ruhe();
    assert.equal(s.liste.hidden, true, name);
    assert.equal(s.eingabe.getAttribute('aria-expanded'), 'false', name);
  }
});

test('Vorschlaege: eine noch wartende Suche startet nach der Auswahl nicht mehr', async () => {
  const s = seite('?thema=musteranfrage');
  s.tippe('Beispiel'); s.warte(250);
  s.abrufe[0].antwort(treffer(eiche)); await ruhe();
  s.tippe('Beispiel E');
  s.liste.children[0].children[0].melde('click');
  s.warte(250);
  assert.equal(s.abrufe.length, 1);
  assert.equal(s.versteckt.get('Produkt-Handle').value, 'beispiel-eiche');
});

test('Vorschlaege: Netzfehler einer alten Suche schliesst die Liste der neuen nicht, eigener Fehler laesst Freitext zu', async () => {
  const s = seite('?thema=musteranfrage');
  s.tippe('Beis'); s.warte(250);
  s.tippe('Beispiel'); s.warte(250);
  s.abrufe[1].antwort(treffer(eiche)); await ruhe();
  s.abrufe[0].fehler(); await ruhe();
  assert.equal(s.liste.hidden, false);
  s.tippe('Beispiel Ahorn'); s.warte(250);
  s.abrufe[2].fehler(); await ruhe();
  assert.equal(s.liste.hidden, true);
  assert.equal(s.versteckt.get('Produkt').value, 'Beispiel Ahorn');
  assert.equal(s.eingabe.fehler, '');
});

test('Muster mit Produkt im Link: spaete Produktdaten ersetzen die Eingabe des Kunden nicht', async () => {
  const s = seite('?thema=muster&produkt=beispiel-eiche');
  s.tippe('Beispiel Buche');
  s.abrufe[0].antwort(eiche); await ruhe();
  assert.equal(s.eingabe.value, 'Beispiel Buche');
  assert.equal(s.versteckt.get('Produkt').value, 'Beispiel Buche');
  assert.equal(s.versteckt.get('Produkt-Handle')?.value || '', '');

  const ohneEingabe = seite('?thema=muster&produkt=beispiel-eiche');
  ohneEingabe.abrufe[0].antwort(eiche); await ruhe();
  assert.equal(ohneEingabe.eingabe.value, 'Beispiel Eiche');
  assert.equal(ohneEingabe.versteckt.get('Produkt-Handle').value, 'beispiel-eiche');
});

// ---- Pflichtfelder und Beschriftung -----------------------------------------
test('Pflichtfelder: Name, E-Mail und Nachricht; Beratung schaltet keine weiteren dazu', () => {
  const pflicht = [...markup.matchAll(/<(?:input|textarea)\b(?:\{\{[^}]*\}\}|[^>])*>/g)].map((m) => m[0])
    .filter((feld) => /\srequired\b/.test(feld)).map((feld) => /\sid="([^"]+)"/.exec(feld)[1]);
  assert.deepEqual(pflicht, ['ContactFormName', 'ContactFormEmail', 'ContactFormMessage']);
  const s = seite('?thema=beratung');
  assert.equal(s.nachricht.required, true);
  assert.equal(s.eingabe.required, false);
  assert.deepEqual([...s.sonstige.values()].filter((f) => f.required), []);
  assert.equal(s.versteckt.get('Betreff').value, 'Beratungstermin');
});

test('Jedes sichtbare Feld hat genau eine Beschriftung', () => {
  const ids = [...markup.matchAll(/<(?:input|textarea)\b(?![^>]*type="hidden")[^>]*?\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 9);
  for (const id of ids) assert.equal(markup.split(`<label for="${id}"`).length - 1, 1, id);
});

// ---- Kontaktwege ------------------------------------------------------------
test('Telefon und WhatsApp: angezeigte Nummer ist die gewaehlte, gleich im Menue', () => {
  const international = (nummer) => nummer.replace(/\s/g, '').replace(/^0/, '49');
  const tel = /href="tel:\+(\d+)"[\s\S]*?tp-kontaktwege__wert">([^<]+)</.exec(markup);
  const wa = /href="https:\/\/wa\.me\/(\d+)"[\s\S]*?tp-kontaktwege__wert">([^<]+)</.exec(markup);
  assert.equal(international(tel[2]), tel[1]);
  assert.equal(international(wa[2]), wa[1]);
  const menue = lies('snippets/tp-kontakt-nav.liquid');
  for (const teil of ['tel:+' + tel[1], 'https://wa.me/' + wa[1], tel[2], wa[2]]) assert.ok(menue.includes(teil), teil);
});

test('Jeder Link mit ?thema= im Theme nennt ein Thema, das die Seite kennt', () => {
  const bekannt = new Set(['muster', ...[...skript.match(/var themen = \{([\s\S]*?)\};/)[1].matchAll(/^\s*(\w+): '/gm)].map((m) => m[1])]);
  assert.ok(bekannt.has('beratung'));
  let gefunden = 0;
  for (const ordner of ['sections', 'snippets', 'blocks', 'templates', 'assets']) {
    for (const datei of readdirSync(new URL(`../../${ordner}/`, import.meta.url))) {
      if (!/\.(liquid|json|js)$/.test(datei)) continue;
      for (const m of lies(`${ordner}/${datei}`).matchAll(/\/pages\/kontakt\?thema=([\w-]+)/g)) {
        gefunden += 1;
        assert.ok(bekannt.has(m[1]), `${ordner}/${datei}: ${m[1]}`);
      }
    }
  }
  assert.ok(gefunden > 10);
});

// ---- Schmales Handy ---------------------------------------------------------
test('320 px: Kontaktspalten sind nie breiter als der Platz neben dem Seitenrand', () => {
  const regel = /\.kontakt-info, \.kontakt-formular \{([^}]*)\}/.exec(markup)[1];
  assert.match(regel, /min-width: min\(300px, 100%\);/);
});
