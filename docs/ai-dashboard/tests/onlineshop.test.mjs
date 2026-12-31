import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen: TP_PRIVAT_DIR auf einen Testordner
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

// Ausgedachte Bestellungen und Produkte - echte Kunden, Umsaetze und Lieferanten gehoeren nie ins Repository.

async function mitServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { return await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}

test('Server: Onlineshop nur fuer den Inhaber, andere Rollen bekommen 403 ohne Betraege', async () => {
  const { schreibeBenutzer, benutzerAnlegen } = await import('../../../operations/lib/benutzer.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-os-'));
  const privat = path.join(dir, 'privat');
  fs.mkdirSync(privat, { recursive: true });
  let liste = benutzerAnlegen([], { name: 'Lena Lesend', kuerzel: 'lena', passwort: 'platzhalter-lesen-1', rolle: 'lesen' });
  liste = benutzerAnlegen(liste, { name: 'Mona Mitarbeiter', kuerzel: 'mona', passwort: 'platzhalter-mitarbeiter-1', rolle: 'mitarbeiter' });
  liste = benutzerAnlegen(liste, { name: 'Ina Inhaber', kuerzel: 'ina', passwort: 'platzhalter-inhaber-1', rolle: 'inhaber' });
  schreibeBenutzer(liste, path.join(privat, 'benutzer.json'));
  process.env.TP_PRIVAT_DIR = privat;
  process.env.TP_DASHBOARD_PASSWORT = 'notzugang-testpasswort';
  const mod = await import('../../../scripts/serve-dashboard.mjs?case=onlineshop-rollen');
  delete process.env.TP_DASHBOARD_PASSWORT;
  try {
    await mitServer(mod.requestHandler, async base => {
      const status = {};
      for (const [name, pw] of [['lena', 'platzhalter-lesen-1'], ['mona', 'platzhalter-mitarbeiter-1'], ['ina', 'platzhalter-inhaber-1']]) {
        const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, passwort: pw }) });
        const keks = r.headers.get('set-cookie').split(';')[0];
        const a = await fetch(`${base}/api/onlineshop/gewinn`, { headers: { cookie: keks } });
        const body = await a.json();
        status[name] = [a.status, 'kaeufe' in body || 'sortiment' in body];
        // Kein Schreibweg: POST ist kein Schreibpfad und aendert nichts.
      }
      // Ohne Bestelldaten antwortet der Inhaber mit dem Hinweis statt mit Zahlen.
      assert.deepEqual(status, { lena: [403, false], mona: [403, false], ina: [200, false] });
    });
  } finally {
    process.env.TP_PRIVAT_DIR = PRIVAT_DIR;
  }
});

test('API: Mitarbeiter bekommt auch beim direkten Aufruf keine Betraege', async () => {
  const { createApi } = await import('../../../scripts/dashboard-api.mjs');
  const r = createApi({ privatDirPath: PRIVAT_DIR }).onlineshopGewinn({ rolle: 'mitarbeiter', name: 'Mona' });
  assert.equal(r.nurInhaber, true);
  assert.equal(JSON.stringify(r).match(/\d/), null);
});

/* ---- Ansicht (ohne Browser: Modul mit Platzhaltern im vm) ---------------------------------- */

const quelltext = fs.readFileSync(new URL('../ansichten/onlineshop.mjs', import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^export\s/gm, '');
const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function ansicht(daten, params = '') { return ansichtApi(daten, params).viewOnlineshop(); }

function ansichtApi(daten, params = '') {
  const api = vm.runInNewContext(`${quelltext}\n({ onlineshop, viewOnlineshop, parseBetrag, monatsRechnung, rechnung })`, {
    esc, fmtPreis: n => Number(n).toFixed(2).replace('.', ','), fmtDateTime: v => v, render() {},
    state: { route: { view: 'onlineshop', params: new URLSearchParams(params) } },
    fetchEinkauf: async () => daten,
    emptyState: (t, h) => `<div class="empty">${esc(t)} ${esc(h)}</div>`, stoerungState: () => '<div class="notice crit">Störung</div>',
    Date, Number, String, Math, Array, URLSearchParams,
  });
  api.onlineshop.daten = daten;
  api.onlineshop.geladenAm = Date.now();
  return api;
}

const DATEN = {
  verfuegbar: true, ziel: 0.3, stand: { bestellungen: '2099-03-06T10:00:00Z', belege: '2099-03-01', ekListe: '2099-02-01' }, hinweise: [], ausgeschlossen: { muster: 4 },
  monate: [{ monat: '2099-03', kaeufe: 3, rechenbar: 2, umsatzNetto: 300, umsatzRechenbar: 200, anteilRechenbar: 0.667, rohertrag: 40, quote: 0.2, verlust: 1 }],
  kaeufe: [
    { name: '#T3', datum: '2099-03-05T10:00:00Z', titel: 'Testboden <i>', netto: 100, ware: 80, kettel: 0, zuschlag: 30, weg: 0, gebuehr: 3, rohertrag: -13, quote: -0.13, guete: 'geschaetzt', gruende: [], hinweise: ['Annahme: Lieferweg nicht vermerkt.'] },
    { name: '#T2', datum: '2099-03-04T10:00:00Z', titel: 'Testteppich', netto: 100, ware: 30, kettel: 10, zuschlag: 0, weg: 4, gebuehr: 3, rohertrag: 53, quote: 0.53, guete: 'belegt', gruende: [], hinweise: [] },
    { name: '#T1', datum: '2099-03-03T10:00:00Z', titel: 'Testkleber', netto: 100, ware: null, kettel: null, zuschlag: null, weg: null, gebuehr: null, rohertrag: null, quote: null, guete: 'unbekannt', gruende: ['Einkaufspreis fehlt: Testkleber'], hinweise: [] },
  ],
  kaeufeKontrolle: {
    preisFaelle: [
      { titel: 'Testboden', variante: 'Grau', einheit: 'je m²', kaeufe: ['#T3'], noetigBrutto: 13.6, verkauftBrutto: 11.9, heuteBrutto: 11.9, guete: 'geschaetzt', verlust: true, stand: 'offen' },
      { titel: 'Testspachtel', variante: '10 kg', einheit: 'je Stück', kaeufe: ['#T0'], noetigBrutto: 50, verkauftBrutto: 40, heuteBrutto: 60, guete: 'belegt', verlust: false, stand: 'angehoben' },
    ],
    kaufFaelle: [{ ursache: 'kosten', name: '#T4', datum: '2099-03-02T10:00:00Z', titel: 'Testläufer', netto: 30, brutto: 35.7, rohertrag: 2, quote: 0.07, ware: 18, kante: 0, verschnitt: 0, zuschlag: 8, weg: 3, gebuehr: 1, guete: 'belegt',
      groesste: 'zuschlag', groessteBetrag: 8, hinweis: 'Mindermengen- bzw. Lieferaufschlag prüfen', mindestBrutto: 50.12, mehrBrutto: 14.42 }],
  },
  kanteReferenz: { breiteCm: 200, laengeCm: 300 },
  sortiment: { geprueft: 1200, ohneEk: 300, nichtVergleichbar: 20, imZiel: 870, unterZiel: 10, verlust: 0, kanteMitgerechnet: 40, ohneKante: 5, produkte: [
    { titel: 'Testteppich nach Maß', gruppe: 'Teppich nach Maß', verkauft: false, einheit: 'je m²', kante: 'ohne', varianten: 4, verlustVarianten: 0, schlechtesteQuote: 0.25, heuteBrutto: [39, 39], noetigBrutto: 41.5, guete: 'geschaetzt', verlust: false },
  ], nichtVergleichbarGruende: [{ grund: 'Shop verkauft je Stück, EK-Liste rechnet je m²', anzahl: 20, beispiele: ['Testboden Wunschmaß'] }] },
};

test('Ansicht Gewinn: Monat mit Abdeckung, Verlust rot, unbekannt ohne Zahl mit Grund, escaped', () => {
  const html = ansicht(DATEN);
  assert.match(html, /über 2 von 3 Käufen, 67 % des Umsatzes rechenbar/);
  assert.match(html, /davon 1 Kauf mit Verlust/);
  assert.match(html, /Testboden &lt;i&gt;/);
  assert.match(html, /class="num os-crit"><b>-13,00 €<\/b>/);
  assert.match(html, /os-grund">Einkaufspreis fehlt: Testkleber/);
  assert.match(html, /<div class="cell-title">#T1<\/div><div class="small muted">[^<]*<\/div><span class="os-guete os-guete-unbekannt">unbekannt/, 'Güte steht unter der Kaufnummer');
  assert.doesNotMatch(html, /<button[^>]*data-(preis|speichern|aendern)/, 'kein Knopf, der Preise aendert');
});

test('Ansicht Gewinn: Verschnitt-Zeile nur, wenn Belege Mehrflaeche nennen', () => {
  const mit = v => ansicht({ ...DATEN, monate: [{ ...DATEN.monate[0], verschnitt: v }] });
  assert.match(mit({ kaeufe: 2, verkauftM2: 20, mehrM2: 4.25, anteil: 0.2125, euro: 40.4 }), /Verschnitt: 4,3 m² mehr bezahlt als verkauft \(21 %\), rund 40 € im Einkauf – aus 2 Käufen mit Fläche im Beleg/);
  assert.match(mit({ kaeufe: 2, verkauftM2: 20, mehrM2: 4, anteil: 0.2, euro: 40, ohneEuro: 1 }), /rund 40 € im Einkauf \(1 Kauf nicht rechenbar\)/);
  assert.match(mit({ kaeufe: 1, verkauftM2: 10, mehrM2: 2, anteil: 0.2, euro: null, ohneEuro: 1 }), /Betrag nicht rechenbar/);
  assert.doesNotMatch(mit({ kaeufe: 2, verkauftM2: 20, mehrM2: 0, anteil: 0, euro: 0 }), /Verschnitt:/);
  assert.doesNotMatch(ansicht(DATEN), /Verschnitt:/);
});

test('Ansicht Preiskontrolle: offene Preisfaelle, angehoben ausserhalb der Handlungsliste, Kostenfall mit Empfehlung, Sortiment mit Zaehlern', () => {
  const html = ansicht(DATEN, 'teil=preise');
  assert.match(html, /Preise ändert nur der Inhaber/);
  const handlung = html.slice(0, html.indexOf('Inzwischen angehoben'));
  assert.match(handlung, /Testboden/);
  assert.doesNotMatch(handlung, /Testspachtel/);
  assert.match(html, /Inzwischen angehoben: Testspachtel \(#T0: damals 40,00 €, heute 60,00 €\)/);
  assert.match(html, /<b>50,12 €<\/b><div class="small">14,42 € mehr<\/div>/);
  assert.match(html, /<b>Lieferzuschläge<\/b> 8,00 €<div class="small muted">Mindermengen- bzw. Lieferaufschlag prüfen/);
  assert.match(html, /Kante für 200 × 300 cm mit dem Kettlertarif mitgerechnet, ebenso der Kettelservice, den der Kunde dafür extra zahlt \(40 Varianten\)/);
  assert.match(html, /Teppich nach Maß · ohne Kante gerechnet/);
  assert.doesNotMatch(html, /hilft kein höherer Preis/);
  assert.match(html, /1.200 Varianten geprüft · 300 ohne Einkaufspreis · 20 nicht vergleichbar · <b>10 unter Ziel<\/b> · keine mit Verlust/);
  assert.match(html, /Nicht vergleichbar: 20 Varianten/);
});

test('Ansicht: Rolle ohne Rechte sieht nur den Hinweis', () => {
  const html = ansicht({ verfuegbar: false, nurInhaber: true, hinweis: 'Gewinn und Preise sieht nur der Inhaber.' });
  assert.match(html, /sieht nur der Inhaber/);
  assert.doesNotMatch(html, /€/);
});

test('Monatsrechnung: deutsche Beträge, leer/ungültig nie als 0', () => {
  const p = ansichtApi(DATEN).parseBetrag;
  assert.equal(p('1.250,50'), 1250.5);
  assert.equal(p('1250,5'), 1250.5);
  assert.equal(p('1.234'), 1234, 'Punkt mit drei Stellen = Tausender');
  assert.equal(p('12.5'), 12.5);
  assert.equal(p(' 99 € '), 99);
  assert.equal(p('0'), 0, 'eine eingetippte 0 ist gültig');
  for (const schlecht of ['', '  ', 'abc', '-5', '1,2,3', '1.2.3', '12,345', '1e5', 'NaN', '1..000', '1€2', '1 2', '1 250,50', '€']) assert.equal(p(schlecht), null, `"${schlecht}" ist ungültig`);
});

test('Monatsrechnung: Rest nur mit drei gültigen Werten, Deckungslücke, einmal abgezogen', () => {
  const m = DATEN.monate[0];
  const api = ansichtApi(DATEN);
  const voll = api.monatsRechnung(m, { werbung: '10', muster: '5,50', arbeit: '0' });
  assert.equal(voll.kosten, 15.5);
  assert.equal(voll.rest, 24.5, '40 minus 15,50');
  assert.equal(voll.luecke, 0);
  assert.equal(api.monatsRechnung(m, { werbung: '30', muster: '20', arbeit: '10' }).luecke, 20, 'Rest -20 = Lücke 20');
  const teil = api.monatsRechnung(m, { werbung: '10', muster: '', arbeit: 'x' });
  assert.equal(teil.rest, null, 'ohne alle drei kein Rest');
  assert.deepEqual([...teil.fehlend.map(f => f.status)], ['leer', 'ungueltig']);
  assert.equal(api.monatsRechnung({ ...m, rohertrag: null }, { werbung: '1', muster: '1', arbeit: '1' }).rest, null, 'ohne Rohertrag keine Rechnung');
});

test('Monatsrechnung: Vorschläge füllen leere Felder, manuelle Eingabe hat Vorrang, ungültig fällt nie zurück', () => {
  const api = ansichtApi(DATEN);
  const m = { ...DATEN.monate[0], rechenbar: 3, anteilRechenbar: 1, vorschlag: { werbung: { betrag: 10, stand: '2099-04-01', text: 'Geschätzt, Stand 2099-04-01.' }, muster: { betrag: 5, text: 'Modell.' }, arbeit: { betrag: 2, text: 'Modell.' } } };
  const nur = api.monatsRechnung(m, {});
  assert.equal(nur.rest, 23, '40 minus 10, 5 und 2');
  assert.deepEqual([...nur.felder.map(f => f.status)], ['vorschlag', 'vorschlag', 'vorschlag']);
  const eigen = api.monatsRechnung(m, { werbung: '1,50' });
  assert.equal(eigen.rest, 31.5, 'Eingabe ersetzt den Vorschlag, die anderen bleiben');
  assert.equal(api.monatsRechnung(m, { werbung: '0' }).felder[0].wert, 0, 'eine 0 ersetzt den Vorschlag');
  const schlecht = api.monatsRechnung(m, { werbung: '1€2' });
  assert.equal(schlecht.rest, null, 'ungültig fällt nicht auf den Vorschlag zurück');
  assert.equal(schlecht.felder[0].status, 'ungueltig');
  const ohne = api.monatsRechnung({ ...m, vorschlag: { grund: 'Der Monat ist noch nicht abgeschlossen.' } }, {});
  assert.equal(ohne.rest, null, 'ohne Vorschlag und Eingabe bleibt das Feld leer, nie 0');
  api.onlineshop.daten = { ...DATEN, monate: [m] };
  const html = api.viewOnlineshop();
  assert.match(html, /placeholder="Vorschlag 10,00 €"/);
  assert.match(html, /Im Rest stecken Modellwerte/);
  assert.match(html, /Leer lassen = Vorschlag/);
  api.onlineshop.daten = { ...DATEN, monate: [{ ...DATEN.monate[0], vorschlag: { grund: 'Der Monat ist noch nicht abgeschlossen.' } }] };
  assert.match(api.viewOnlineshop(), /Kein Vorschlag: Der Monat ist noch nicht abgeschlossen\./);
});

test('Ansicht: Monatsrechnung aufklappbar je Karte, Hinweise, Eingaben escaped, ohne Netz', () => {
  const api = ansichtApi(DATEN);
  let html = api.viewOnlineshop();
  assert.match(html, /<details class="os-rechnung" data-os-monat="2099-03">/);
  assert.match(html, /inputmode="decimal"/);
  assert.equal((html.match(/data-os-feld=/g) || []).length, 3);
  assert.match(html, /Rest noch nicht berechnet/);
  assert.match(html, /Ein leeres Feld zählt nicht als 0/);
  assert.match(html, /Unvollständig: Der Rohertrag zählt nur 2 von 3 Käufen \(67 % des Umsatzes\)/);
  assert.doesNotMatch(html, /Deckungslücke<\/th>/, 'ohne Eingaben kein Ergebnis');
  api.rechnung.eingaben['2099-03'] = { werbung: '30', muster: '"<b>', arbeit: '20' };
  api.rechnung.offen.add('2099-03');
  html = api.viewOnlineshop();
  assert.match(html, /<details class="os-rechnung" data-os-monat="2099-03" open>/);
  assert.match(html, /value="&quot;&lt;b&gt;"/);
  assert.match(html, /ungültig/);
  api.rechnung.eingaben['2099-03'] = { werbung: '30', muster: '1.000,00', arbeit: '20' };
  html = api.viewOnlineshop();
  assert.match(html, /Rest vor Fixkosten<\/th><td class="num os-crit"><b>-1010,00 €<\/b>/);
  assert.match(html, /Deckungslücke<\/th><td class="num os-crit"><b>1010,00 €<\/b>/);
  const block = quelltext.slice(quelltext.indexOf('Monatsrechnung (nur Simulation)'), quelltext.indexOf('Gewinn je Kauf\n'));
  assert.doesNotMatch(block, /fetch|localStorage|XMLHttp/, 'Simulation ohne Netz und Speicher');
});

const vergleich = { version: 1, zone: 'Europe/Berlin', von: '2025-03-29', bis: '2025-03-30',
  web: 4, treffer: 3, ohneTreffer: 1, importiert: 1, nichtGesetzt: 1, mehrdeutig: 0, mitQuelle: 1, gaOhneWeb: 2, shopOhneQuelle: 3 };

test('Messung zeigt fehlende Treffer getrennt von unbekannter Herkunft', () => {
  const html = ansicht({ ...DATEN, messung: vergleich });
  assert.match(html, /3 von 4 Webbestellungen \(75,0 %\)/);
  assert.match(html, /Bei 2 bleibt die Herkunft offen/);
  assert.match(html, /29.03.2025 bis 30.03.2025/);
  assert.match(ansicht(DATEN), /Messquote ist offen/);
  assert.doesNotMatch(ansicht({ ...DATEN, messung: vergleich }, 'teil=preise'), /Webbestellungen und GA4/);
});

test('Privater Messbericht gibt nur validierte Summen an Inhaber aus', async t => {
  const { createApi } = await import('../../../scripts/dashboard-api.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-mess-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['kennzahlen', 'bestelluebersicht']) fs.mkdirSync(path.join(dir, name));
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: [], exportiertAm: '2025-04-04T10:00:00Z' }));
  const file = path.join(dir, 'kennzahlen', 'web-messabgleich.json');
  const api = createApi({ privatDirPath: dir, now: () => new Date('2025-04-05T00:00:00Z') });
  const lesen = () => api.onlineshopGewinn({ rolle: 'inhaber' }).messung;
  assert.equal(lesen(), null);
  fs.writeFileSync(file, JSON.stringify({ ...vergleich, rows: ['geheim'] }));
  assert.deepEqual(lesen(), vergleich);
  for (const b of [null, { rolle: 'lesen' }, { rolle: 'mitarbeiter' }]) assert.ok(!api.onlineshopGewinn(b).messung);
  fs.writeFileSync(file, JSON.stringify({ ...vergleich, web: 42 }));
  assert.equal(lesen(), null);
});

test('Messquote unterscheidet gerundete Grenzen von echten 0 und 100 Prozent', () => {
  const karte = (web, treffer) => ansicht({ ...DATEN, messung: { ...vergleich, web, treffer,
    ohneTreffer: web - treffer, mitQuelle: treffer, importiert: 0, nichtGesetzt: 0, shopOhneQuelle: 0 } });
  assert.match(karte(3000, 1), /weniger als 0,1 %/);
  assert.match(karte(2000, 1999), /mehr als 99,9 %/);
  assert.match(karte(10, 0), /0 von 10 Webbestellungen .0,0 %/);
  assert.match(karte(10, 10), /10 von 10 Webbestellungen .100,0 %/);
  assert.match(karte(0, 0), /Keine Webbestellungen im Zeitraum/);
});
