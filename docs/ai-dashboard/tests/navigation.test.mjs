import test from 'node:test';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Die Navigation steht als festes Markup in index.html (Seitenleiste am Rechner, untere
// Leiste am Handy). Eine neue Ansicht, die dort keinen Link bekommt, waere nur noch ueber
// die Suche erreichbar - das faellt im Alltag erst auf, wenn jemand sie sucht.

const WURZEL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(WURZEL, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(WURZEL, 'app.js'), 'utf8');
const router = fs.readFileSync(path.join(WURZEL, 'kern/router.mjs'), 'utf8');

const routen = [...app.match(/const VIEWS = \{([^}]+)\}/)[1].matchAll(/([a-z]+):\s*view/g)].map(m => m[1]);
const teil = (start, ende) => html.slice(html.indexOf(start), html.indexOf(ende, html.indexOf(start)));
const seitenleiste = teil('<aside class="side"', '</aside>');
const untereLeiste = teil('<nav class="tabbar', '</nav>');
const links = text => [...text.matchAll(/<a href="#\/([a-z]+)" data-nav="([a-z]+)"([^>]*)>/g)].map(m => ({ ziel: m[1], nav: m[2], rest: m[3] }));

// Ansichten ohne eigenen Menuepunkt - mit dem Ort, von dem aus sie verlinkt sind. "Fotos" hatte
// nie einen Eintrag (Stand 2026-10-12: 0) und wird ueber Social Media und die Suche erreicht.
// Laden und Ladenpost stehen seit 23.12.2026 ganz oben im Menue (Paket CC-ROLLEN-BAU) - vorher nur per Lesezeichen und Hilfe.
const OHNE_MENUEPUNKT = { fotos: 'ansichten/social.mjs' };
// Abgespeckt 2026-11-11 (#2143): Aufgabenverwaltung der Technik steht in der Werkbank; die Seiten bleiben ueber die Hilfe und die Suche erreichbar.
for (const r of ['arbeit', 'freigaben', 'bereiche', 'insights', 'aktivitaet']) OHNE_MENUEPUNKT[r] = 'ansichten/hilfe.mjs';

test('jede Ansicht hat einen Punkt in der Seitenleiste', () => {
  const vorhanden = links(seitenleiste).map(l => l.nav);
  for (const r of routen) {
    if (OHNE_MENUEPUNKT[r]) {
      const quelle = fs.readFileSync(path.join(WURZEL, OHNE_MENUEPUNKT[r]), 'utf8');
      assert.ok(quelle.includes(`href="#/${r}"`), `Ansicht "${r}" ohne Menuepunkt muss in ${OHNE_MENUEPUNKT[r]} verlinkt sein`);
      assert.ok(!vorhanden.includes(r), `"${r}" steht wieder in der Seitenleiste - dann aus OHNE_MENUEPUNKT nehmen`);
      continue;
    }
    assert.ok(vorhanden.includes(r), `Ansicht "${r}" fehlt in der Seitenleiste (index.html)`);
  }
  for (const l of links(seitenleiste)) {
    assert.equal(l.ziel, l.nav, `Link #/${l.ziel} traegt data-nav="${l.nav}"`);
    assert.ok(routen.includes(l.nav), `Seitenleiste verlinkt "${l.nav}", die Ansicht gibt es nicht`);
  }
});

test('Inhaber-Ansichten sind in der Navigation als solche markiert', () => {
  const inhaber = [...router.match(/const ANSICHT_ROLLEN = \{([\s\S]*?)\};/)[1].matchAll(/([a-z]+):\s*'inhaber'/g)].map(m => m[1]);
  assert.ok(inhaber.length >= 6, 'ANSICHT_ROLLEN nicht gefunden');
  for (const l of links(seitenleiste)) {
    assert.equal(l.rest.includes('data-nur-inhaber'), inhaber.includes(l.nav), `"${l.nav}": data-nur-inhaber und ANSICHT_ROLLEN widersprechen sich`);
  }
});

test('Kunden bleibt in der Seitenleiste; Bestellungen und Packstation haben eigene direkte Einstiege', () => {
  assert.match(seitenleiste, /href="#\/kunden" data-nav="kunden"/);
  for (const text of [seitenleiste, untereLeiste]) {
    assert.match(text, /href="#\/kunden\?tab=bestellungen&amp;bart=ware&amp;bsort=wichtigkeit"[^>]*data-nav-tab="bestellungen"/);
    assert.match(text, /href="#\/kunden\?tab=muster"[^>]*data-nav-tab="muster"/);
  }
});

test('Weitere Dashboards: keine Adresse im Markup - die Links kommen vom Server', () => {
  assert.match(seitenleiste, /<div class="nav-gruppe-menu nav-dashboards" id="navDashboards" hidden><\/div>/);
  assert.ok(!/claude\.ai\/artifact|script\.google\.com/.test(html), 'keine Adresse von Werkbank oder Auftrags-App im oeffentlichen Repository');
});

test('untere Leiste am Handy: drei Arbeitswege und Mehr (Muster bestellen seit 08.12.2026 raus)', () => {
  const direkt = [...untereLeiste.matchAll(/<a href="([^"]+)" data-nav="([^"]+)"([^>]*)>/g)];
  assert.deepEqual(direkt.map(m => m[2]), ['kunden', 'kunden', 'lexikon']);
  assert.ok(direkt.every(m => !m[3].includes('data-nur-inhaber')));
  assert.match(direkt[0][1], /tab=bestellungen&amp;bart=ware&amp;bsort=wichtigkeit/);
  assert.match(direkt[1][1], /tab=muster/);
  assert.doesNotMatch(untereLeiste, /Muster bestellen/);
  // Diese drei duerfen keinem vorenthalten sein - sonst stuende am Handy ein toter Punkt.
  for (const l of links(untereLeiste)) assert.ok(!l.rest.includes('data-nur-inhaber'), `"${l.nav}" in der unteren Leiste ist dem Inhaber vorbehalten`);
  assert.match(untereLeiste, /<button type="button" id="navToggle"[^>]*aria-controls="side"/, '"Mehr" muss die Seitenleiste als Blatt oeffnen');
});

test('Seite nutzt die Safe-Area und folgt ohne eigene Wahl dem Geraet', () => {
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /prefers-color-scheme/);
  const css = fs.readFileSync(path.join(WURZEL, 'app.css'), 'utf8');
  assert.match(css, /env\(safe-area-inset-bottom\)/);
});

test('Meldung laesst Klicks durch, bleibt aber ueber einem Schliess-Hintergrund klickfest', () => {
  const css = fs.readFileSync(path.join(WURZEL, 'app.css'), 'utf8');
  assert.match(css, /\.toasts \{[^}]*pointer-events: none;/);
  // Ohne die Ausnahme traefe der Klick den Hintergrund und schloesse den Dialog samt Eingaben.
  const regel = css.match(/body:has\(([^{]*)\) \.toast \{ pointer-events: auto; \}/);
  assert.ok(regel, 'Ausnahme fuer offene Fenster fehlt');
  for (const hintergrund of ['#dialogRoot .dialog-backdrop', '#sheetRoot .sheet-backdrop', '#paletteRoot .palette-backdrop']) {
    assert.ok(regel[1].includes(hintergrund), hintergrund);
  }
});


test('Shop-Hauptwege und zwei standardgeschlossene Bereichsgruppen', () => {
  const nav = teil('<nav class="mainnav"', '</nav>');
  const haupt = [...nav.matchAll(/<a [^>]*class="nav-haupt"[^>]*>[\s\S]*?<span>([^<]+)<\/span>/g)].map(m => m[1]);
  assert.deepEqual(haupt, ['Heute', 'Bestellungen', 'Packstation', 'Lexikon']);
  const gruppen = [...nav.matchAll(/<details class="nav-gruppe"([^>]*)>/g)];
  assert.equal(gruppen.length, 2);
  assert.ok(gruppen.every(m => !/\bopen\b/.test(m[1])));
  for (const titel of ['Weitere Bereiche', 'Weitere Dashboards']) assert.ok(nav.includes(titel));
  assert.ok(!nav.includes('id="navMore"'));
});

test('alter Buero-Schalter oeffnet keine Gruppen; nur gewaehlter und aktiver Bereich bleiben offen', () => {
  const speicher = new Map([['tp-nav-buero', '1']]);
  const gruppen = ['kunden', 'shop', 'verwaltung', 'dashboards'].map(name => ({
    dataset: { navGruppe: name }, open: false, aktiv: false,
    querySelector(sel) { return sel === 'summary' ? { classList: { toggle() {} } } : this.aktiv ? {} : null; },
  }));
  const text = fs.readFileSync(path.join(WURZEL, 'kern/navigation.mjs'), 'utf8')
    .replace(/^import.*;\n/gm, '').replace(/^export /gm, '');
  const zeichne = vm.runInNewContext(text + '\naktualisiereGruppen', {
    localStorage: { getItem: k => speicher.get(k) || null },
    document: { querySelectorAll: () => gruppen },
  });
  zeichne();
  assert.ok(gruppen.every(g => !g.open));
  speicher.set('tp-nav-gruppe-v2', 'shop');
  gruppen[2].aktiv = true;
  zeichne();
  assert.deepEqual(gruppen.map(g => g.open), [false, true, true, false]);
});

test('Muster bestellen und allgemeiner Einkauf haben getrennte Aktivmarkierung; Mehr bleibt stabil', () => {
  const node = dataset => ({ dataset, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } });
  const muster = node({ nav: 'einkauf', navEinkauf: 'muster' });
  const einkauf = node({ nav: 'einkauf' });
  const mehr = node({});
  const state = { route: { view: 'einkauf', params: new URLSearchParams('tab=lieferant&art=muster&af=offen') }, tasks: [] };
  const text = fs.readFileSync(path.join(WURZEL, 'kern/navigation.mjs'), 'utf8').replace(/^import.*;\n/gm, '').replace(/^export /gm, '');
  const zeichne = vm.runInNewContext(text + '\naktualisiereNavigation', {
    state, URLSearchParams, darfAnsicht: () => false,
    $: sel => sel === '#navToggle' ? mehr : null,
    localStorage: { getItem: () => null },
    document: {
      body: { classList: { remove() {} } },
      querySelectorAll: sel => sel === '[data-nav]' ? [muster, einkauf] : [],
      querySelector: sel => sel === '#tabbar a[aria-current="page"]' && muster.attrs['aria-current'] ? muster : null,
    },
  });
  zeichne();
  assert.equal(muster.attrs['aria-current'], 'page');
  assert.equal(einkauf.attrs['aria-current'], undefined);
  assert.equal(mehr.attrs['aria-current'], undefined);
  state.route.params.set('art', 'ware');
  zeichne();
  assert.equal(muster.attrs['aria-current'], undefined);
  assert.equal(einkauf.attrs['aria-current'], 'page');
  assert.equal(mehr.attrs['aria-current'], 'page');
  zeichne();
  assert.equal(mehr.attrs['aria-current'], 'page', 'wiederholtes Zeichnen darf Mehr nicht umschalten');
});


test('Hausknopf fuehrt aus jeder Ansicht direkt zur Shop-Uebersicht und steht staendig im Kopf', () => {
  const kopf = teil('<div class="topbar-ort">', '</div>');
  assert.match(kopf, /class="kopf-start" href="#\/heute" aria-label="Zu Heute"/);
  assert.ok(!/data-nur-inhaber|data-nicht-mitarbeiter|data-nicht-lesen|\shidden(?:=|\s|>)/.test(kopf.match(/<a [^>]*class="kopf-start"[^>]*>/)[0]));
  assert.ok(!untereLeiste.includes('data-nav="heute"'), 'Hausknopf belegt keinen mobilen Arbeitslistenplatz');
});

test('Musterlager ist direkt im Menue, auch am Handy im Blatt Mehr, und markiert nur sich selbst', () => {
  const html = fs.readFileSync(path.join(WURZEL, 'index.html'), 'utf8');
  const zeile = html.match(/<a href="#\/einkauf\?tab=musterlager"[^>]*>/)?.[0];
  assert.ok(zeile, 'Menuepunkt fehlt');
  assert.doesNotMatch(zeile, /nav-haupt/, 'nav-haupt waere im Handy-Blatt ausgeblendet');
  assert.doesNotMatch(html.slice(html.indexOf('id="tabbar"')), /tab=musterlager/, 'Handyleiste bleibt bei ihren Punkten');
  const node = dataset => ({ dataset, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } });
  const lager = node({ nav: 'einkauf', navEinkauf: 'lager' });
  const muster = node({ nav: 'einkauf', navEinkauf: 'muster' });
  const einkauf = node({ nav: 'einkauf' });
  const state = { route: { view: 'einkauf', params: new URLSearchParams('tab=musterlager') }, tasks: [] };
  const text = fs.readFileSync(path.join(WURZEL, 'kern/navigation.mjs'), 'utf8').replace(/^import.*;\n/gm, '').replace(/^export /gm, '');
  const zeichne = vm.runInNewContext(text + '\naktualisiereNavigation', {
    state, URLSearchParams, darfAnsicht: () => false, $: () => null, localStorage: { getItem: () => null },
    document: { body: { classList: { remove() {} } }, querySelectorAll: sel => sel === '[data-nav]' ? [lager, muster, einkauf] : [], querySelector: () => null },
  });
  zeichne();
  assert.equal(lager.attrs['aria-current'], 'page');
  assert.equal(muster.attrs['aria-current'], undefined);
  assert.equal(einkauf.attrs['aria-current'], undefined);
  state.route.params = new URLSearchParams('tab=ablauf');
  zeichne();
  assert.equal(lager.attrs['aria-current'], undefined);
  assert.equal(einkauf.attrs['aria-current'], 'page');
});

test('Kunden-Zaehler bleibt leer, bis Faelle und Service-Anfragen geladen sind - keine Teilsumme', async () => {
  const { kundenMenueZahl } = await import('../lib/serviceanfragen.mjs');
  assert.match(app, /kunden: \(\) => kundenMenueZahl\(faelleFuerMenue\(\), kunden\.serviceanfragen\)/, 'app.js meldet genau diese Zahl an');
  const service = { verfuegbar: true, eintraege: [{ id: 's1', status: 'neu' }, { id: 's2', status: 'kontaktiert' }, { id: 's3', status: 'gewonnen' }] };
  assert.equal(kundenMenueZahl(null, service), null, 'nur Service geladen (Heute, Bestellen): vorher stand hier 2');
  assert.equal(kundenMenueZahl({ verfuegbar: true, sofort: 3 }, null), null);
  assert.equal(kundenMenueZahl({ verfuegbar: false, fehler: true }, service), null, 'Faelle nicht abrufbar: keine Zahl statt einer zu kleinen');
  // Fehlt orders.json, antwortet der Server mit HTTP 200 und ohne `fehler` (dashboard-api.mjs kundenFaelle).
  assert.equal(kundenMenueZahl({ verfuegbar: false, hinweis: 'orders.json fehlt.' }, service), null, 'Export fehlt: vorher stand hier 2');
  assert.equal(kundenMenueZahl({ verfuegbar: true }, service), null, 'ohne Zahl der sofort faelligen Faelle keine Summe');
  assert.equal(kundenMenueZahl({ verfuegbar: true, sofort: 3 }, { verfuegbar: false, fehler: true }), null);
  assert.equal(kundenMenueZahl({ verfuegbar: true, sofort: 3 }, { verfuegbar: false, eintraege: [] }), null);
  assert.equal(kundenMenueZahl({ verfuegbar: true, sofort: 3 }, service), 5);

  // Und im Menue: null blendet die Zahl aus, danach steht die Summe.
  const zahl = { dataset: { navZahl: 'kunden' }, hidden: false, textContent: '9' };
  const quellen = { faelle: null, service };
  const state = { route: { view: 'einkauf', params: new URLSearchParams() }, tasks: [] };
  const text = fs.readFileSync(path.join(WURZEL, 'kern/navigation.mjs'), 'utf8').replace(/^import.*;\n/gm, '').replace(/^export /gm, '');
  const nav = vm.runInNewContext(text + '\n({ registriereNavZaehler, aktualisiereNavigation })', {
    state, URLSearchParams, darfAnsicht: () => false, $: () => null, localStorage: { getItem: () => null },
    document: { body: { classList: { remove() {} } }, querySelectorAll: sel => sel === '[data-nav-zahl]' ? [zahl] : [], querySelector: () => null },
  });
  nav.registriereNavZaehler({ kunden: () => kundenMenueZahl(quellen.faelle, quellen.service) });
  nav.aktualisiereNavigation();
  assert.equal(zahl.hidden, true);
  assert.equal(zahl.textContent, '');
  quellen.faelle = { verfuegbar: true, sofort: 3 };
  nav.aktualisiereNavigation();
  assert.equal(zahl.hidden, false);
  assert.equal(zahl.textContent, '5');
});

// Quelltext eines Moduls ohne Importe, in einer eigenen Umgebung ausgefuehrt.
function modulOhneImporte(datei, ausgabe, umgebung) {
  const text = fs.readFileSync(path.join(WURZEL, datei), 'utf8').replace(/^import[\s\S]*?;\n/gm, '').replace(/^export /gm, '');
  return vm.runInNewContext(`${text}\n(${ausgabe})`, umgebung);
}

test('Kunden-Zahl bleibt nach einer Aenderung in Bestellen stehen: letzter vollstaendiger Stand, Fehler loescht ihn', () => {
  const kunden = { faelle: null, faelleZuletzt: null };
  const { faelleFuerMenue } = modulOhneImporte('ansichten/kunden/faelle.mjs', '{ faelleFuerMenue }', { kunden, state: {} });
  assert.equal(faelleFuerMenue(), null, 'nie geladen: nichts');
  const geladen = { verfuegbar: true, sofort: 6 };
  kunden.faelle = geladen;
  assert.equal(faelleFuerMenue(), geladen);
  // "zurueck auf offen" in Bestellen (einkauf/auftragsfluss.mjs ladeStandNeu) leert den Speicher;
  // neu geladen wird erst auf Kunden oder Heute. Vorher verschwand die Zahl hier von allen Seiten.
  kunden.faelle = null;
  assert.equal(faelleFuerMenue(), geladen);
  kunden.faelle = { verfuegbar: false, hinweis: 'orders.json fehlt.' };
  assert.equal(faelleFuerMenue(), kunden.faelle);
  kunden.faelle = null;
  assert.equal(faelleFuerMenue(), null, 'nach fehlendem Export keine alte Zahl');
  kunden.faelle = geladen; faelleFuerMenue();
  kunden.faelle = { verfuegbar: false, fehler: true };
  faelleFuerMenue();
  kunden.faelle = null;
  assert.equal(faelleFuerMenue(), null, 'nach einem Ladefehler keine alte Zahl');
});

test('Faelle und Service-Anfragen ziehen nach dem Laden die Menuezahl auch auf anderen Seiten nach, ohne das Mehr-Blatt zu schliessen', async () => {
  const serviceLib = { ...await import('../lib/serviceanfragen.mjs') };
  for (const [datei, laden, speicher, extra] of [
    ['ansichten/kunden/faelle.mjs', 'ensureKundenFaelle', { faelle: null, loadingFaelle: false }, {}],
    ['ansichten/kunden/serviceanfragen.mjs', 'ensureServiceanfragen', { serviceanfragen: null, loadingServiceanfragen: false }, serviceLib],
  ]) {
    for (const view of ['einkauf', 'kunden']) {
      const aufrufe = { render: 0, zahlen: 0 };
      const state = { route: { view, params: new URLSearchParams() } };
      const kunden = { ...speicher };
      const fn = modulOhneImporte(datei, laden, {
        ...extra, kunden, state, URLSearchParams, Date, JSON,
        fetchEinkauf: async () => ({ verfuegbar: true, sofort: 2, eintraege: [] }),
        render: () => { aufrufe.render++; }, aktualisiereNavZahlen: () => { aufrufe.zahlen++; },
      });
      fn();
      await new Promise(r => setImmediate(r));
      if (view === 'einkauf') assert.deepEqual(aufrufe, { render: 0, zahlen: 1 }, `${laden} auf Bestellen: nur die Zahl, kein Neuzeichnen`);
      else assert.deepEqual(aufrufe, { render: 1, zahlen: 0 }, `${laden} auf Kunden: Neuzeichnen setzt die Zahl mit`);
    }
  }

  // aktualisiereNavZahlen setzt nur die Zahlen: kein aria-current, kein Schliessen des Mehr-Blatts.
  const zahl = { dataset: { navZahl: 'kunden' }, hidden: true, textContent: '' };
  let geschlossen = 0;
  const nav = modulOhneImporte('kern/navigation.mjs', '{ registriereNavZaehler, aktualisiereNavZahlen }', {
    state: { route: { view: 'einkauf', params: new URLSearchParams() }, tasks: [] }, URLSearchParams,
    darfAnsicht: () => false, $: () => null, localStorage: { getItem: () => null },
    document: { body: { classList: { remove() { geschlossen++; } } }, querySelectorAll: sel => sel === '[data-nav-zahl]' ? [zahl] : [], querySelector: () => null },
  });
  nav.registriereNavZaehler({ kunden: () => 14 });
  nav.aktualisiereNavZahlen();
  assert.equal(zahl.textContent, '14');
  assert.equal(zahl.hidden, false);
  assert.equal(geschlossen, 0, 'Mehr-Blatt bleibt offen');
});

test('Laden und Ladenpost stehen ganz oben im Menue und erscheinen nur, wenn es ihre Ansicht gibt (23.12.2026)', () => {
  const erste = links(seitenleiste).slice(0, 2);
  assert.deepEqual(erste.map(l => l.nav), ['laden', 'post']);
  for (const l of erste) {
    assert.match(l.rest, new RegExp(`data-nav-ansicht="${l.nav}"`));
    assert.doesNotMatch(l.rest, /nav-haupt|data-nur-inhaber|data-mitarbeiter-weitere/, `${l.nav}: fuer alle sichtbar, am Handy im Blatt Mehr`);
  }
  // Ganze Kundenmails sind nichts fuer "lesen" (Server: laden/post-* 403) - der Punkt fehlt dort.
  assert.match(erste[1].rest, /data-nicht-lesen/);
  assert.match(app, /blendeNavOhneAnsichtAus\(VIEWS\)/, 'app.js blendet nach der Anmeldung der Ansichten aus');
  const punkte = ['laden', 'post'].map(n => ({ dataset: { navAnsicht: n }, hidden: false }));
  const text = fs.readFileSync(path.join(WURZEL, 'kern/navigation.mjs'), 'utf8').replace(/^import.*;\n/gm, '').replace(/^export /gm, '');
  const blende = vm.runInNewContext(`${text}\nblendeNavOhneAnsichtAus`, { document: { querySelectorAll: () => punkte } });
  blende({ laden: () => '' });
  assert.deepEqual(punkte.map(p => p.hidden), [false, true], 'ohne Ladenpost-Ansicht kein toter Menuepunkt');
  blende({ laden: () => '', post: () => '' });
  assert.deepEqual(punkte.map(p => p.hidden), [false, false]);
});

test('Laden-Seite fuehrt zurueck ins Menue; Startseite je Rechner nur Laden oder Ladenpost', () => {
  const laden = fs.readFileSync(path.join(WURZEL, 'ansichten/laden.mjs'), 'utf8');
  assert.match(laden, /href="#\/heute">Alle Bereiche</);
  const speicher = new Map();
  const text = router.replace(/^import.*;\n/gm, '').replace(/^export /gm, '');
  const lauf = (hash) => {
    const ort = { hash };
    const ctx = { state: { route: null }, location: ort, history: { replaceState() {} }, URLSearchParams,
      localStorage: { getItem: k => speicher.get(k) ?? null, setItem: (k, v) => speicher.set(k, v), removeItem: k => speicher.delete(k) },
      verbergeSuchbegriffe: () => false, NACHFRAGE_MAILS_HREF: '#/kunden?tab=anrufe' };
    vm.runInNewContext(`${text}\n__ = { parseRoute, startseiteSetzen, startseiteGewaehlt }`, ctx);
    return ctx;
  };
  const a = lauf(''); a.__.parseRoute();
  assert.equal(a.state.route.view, 'heute', 'ohne Wahl: Heute');
  a.__.startseiteSetzen('laden');
  const b = lauf(''); b.__.parseRoute();
  assert.equal(b.state.route.view, 'laden', 'frisch geoeffnet: Laden');
  const c = lauf('#/heute'); c.__.parseRoute();
  assert.equal(c.state.route.view, 'heute', 'ein Link auf Heute bleibt Heute');
  // Installierte App: oeffnet genau start_url. Mit "#/heute" darin wirkte die Wahl dort nie (Pruefung 25.12.2026, P2-1).
  const startUrl = JSON.parse(fs.readFileSync(path.join(WURZEL, 'manifest.webmanifest'), 'utf8')).start_url;
  const app2 = lauf(new URL(startUrl, 'http://localhost/').hash); app2.__.parseRoute();
  assert.equal(app2.state.route.view, 'laden', 'App-Start: gewaehlte Startseite');
  // Die Kennung der App ist start_url ohne "#...": bliebe der Pfad nicht gleich, waere es eine zweite App.
  assert.equal(new URL(startUrl, 'http://localhost/').pathname, '/index.html');
  a.__.startseiteSetzen('team');
  assert.equal(a.__.startseiteGewaehlt(), null, 'nur Laden oder Ladenpost, sonst zurueck auf Heute');
});
