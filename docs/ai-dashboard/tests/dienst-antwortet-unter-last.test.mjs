// Der Dienst muss antworten, waehrend er rechnet (22.12.2026: Rechner ueberlastet, das Control Center nahm
// Verbindungen an und beantwortete minutenlang keine). Drei Ursachen, drei Pruefungen:
//   1. die Takte liefen am Stueck           -> Takt-Reihe (scripts/dashboard-takt.mjs), /login kommt dazwischen dran
//   2. jeder Aufruf baute das Bestellmodell -> geteiltes Modell, neu nur bei geaenderter Eingabe
//   3. die Beleg-Zuordnung zerlegte Datum und Nummern je Paar neu -> je Text einmal
import './_testumgebung.mjs';   // muss zuerst stehen: setzt TP_PRIVAT_DIR vor dem Laden des Servers
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { wegwerfOrdner } from '../../../scripts/test-temp.mjs';
import { requestHandler } from '../../../scripts/serve-dashboard.mjs';
import { createTaktReihe } from '../../../scripts/dashboard-takt.mjs';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { ordneAlleZu } from '../lib/lieferbelege.mjs';

/** Rechnet `ms` lang auf dem Hauptthread - wie ein Takt des Dienstes unter Last. */
function rechne(ms) {
  const ende = performance.now() + ms;
  while (performance.now() < ende) { /* haelt den Thread */ }
}

async function mitServer(lauf) {
  const server = http.createServer(requestHandler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { return await lauf(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}

async function loginDauer(base) {
  const start = performance.now();
  const antwort = await fetch(`${base}/login`);
  await antwort.text();
  assert.equal(antwort.status, 200);
  return performance.now() - start;
}

const leerlauf = () => new Promise(r => setTimeout(r, 20));

test('Takt-Reihe: ein Lauf je Durchgang, in Reihenfolge, Wartendes nicht doppelt, ein Fehler haelt nichts an', () => {
  const geplant = [];
  const gemeldet = [];
  const reihe = createTaktReihe({ weiter: fn => geplant.push(fn), melde: e => gemeldet.push(e.message) });
  const gelaufen = [];
  const a = reihe.einreihen(() => gelaufen.push('a'));
  const kaputt = reihe.einreihen(() => { throw new Error('Lauf kaputt'); });
  const b = reihe.einreihen(() => gelaufen.push('b'));
  a(); kaputt(); b(); a(); b();
  assert.equal(reihe.wartend(), 3, 'ein Lauf, der schon wartet, wird nicht noch einmal eingereiht');
  assert.deepEqual(gelaufen, [], 'einreihen rechnet nie sofort');
  assert.equal(geplant.length, 1);
  geplant.shift()();
  assert.deepEqual(gelaufen, ['a'], 'genau ein Lauf je Durchgang');
  a();
  assert.equal(reihe.wartend(), 3, 'nach seinem Start darf derselbe Lauf wieder warten');
  while (geplant.length) geplant.shift()();
  assert.deepEqual(gelaufen, ['a', 'b', 'a']);
  assert.deepEqual(gemeldet, ['Lauf kaputt']);
  assert.equal(reihe.wartend(), 0);
});

test('Takt-Reihe: abgelehnte Zusage eines Laufs wird gemeldet, nicht verschluckt', { timeout: 30_000 }, async () => {
  const gemeldet = [];
  // Auf die Meldung selbst warten: feste 20 ms liefen unter Last ab, bevor setImmediate dran war (22. bis 24.12.2026).
  await new Promise((gekommen) => {
    const reihe = createTaktReihe({ melde: (e) => { gemeldet.push(e.message); gekommen(); } });
    reihe.einreihen(() => Promise.reject(new Error('Zusage abgelehnt')))();
  });
  await leerlauf(); // eine zweite Meldung fiele hier auf
  assert.deepEqual(gemeldet, ['Zusage abgelehnt']);
});

test('/login antwortet nach wenigen Takten und in unter 1 Sekunde, waehrend 25 Takte je 60 ms rechnen', async () => mitServer(async (base) => {
  await loginDauer(base); // Verbindung und Module einmal anwaermen
  const LAEUFE = 25;
  const JE_MS = 60;

  // Gegenprobe: so lief es vorher - faellige Zeitgeber gleicher Dauer am Stueck, keine Anfrage kommt dazwischen.
  let fertig = 0;
  for (let i = 0; i < LAEUFE; i += 1) setTimeout(() => { rechne(JE_MS); fertig += 1; }, 0);
  rechne(5); // die Zeitgeber sind jetzt sicher faellig: sie laufen vor der ersten Antwort, auch bei schneller Verbindung
  const ohneReihe = await loginDauer(base);
  while (fertig < LAEUFE) await leerlauf();
  assert.ok(ohneReihe > LAEUFE * JE_MS * 0.8, `Gegenprobe: am Stueck muss /login warten (${Math.round(ohneReihe)} ms)`);

  // Mit der Reihe: dieselbe Rechenarbeit, aber zwischen zwei Laeufen kommt die Anfrage dran.
  // Takte bis zur Antwort (normal 2) und Rechenzeit haengen nicht von der Last ab und gelten in jedem Versuch: Auch eine
  // Anfrage, die nur manchmal lange rechnet, macht den Test rot. Die Uhr bleibt fuer reines Warten ohne Rechenzeit; nur
  // sie bekommt einen zweiten Versuch, falls eine Lastspitze den ersten trifft.
  const dauern = [];
  while (dauern.length < 2 && !(dauern.at(-1) < 1000)) {
    const reihe = createTaktReihe();
    fertig = 0;
    for (let i = 0; i < LAEUFE; i += 1) reihe.einreihen(() => { rechne(JE_MS); fertig += 1; })();
    const vorher = process.cpuUsage();
    dauern.push(Math.round(await loginDauer(base)));
    const { user, system } = process.cpuUsage(vorher);
    const bisAntwort = fertig;
    while (fertig < LAEUFE) await leerlauf();
    assert.ok(bisAntwort <= 8, `/login kam erst nach ${bisAntwort} von ${LAEUFE} Takten dran`);
    assert.ok((user + system) / 1000 < 1000, `/login verbrauchte ${Math.round((user + system) / 1000)} ms Rechenzeit`);
  }
  assert.ok(dauern.at(-1) < 1000, `/login brauchte ${dauern.join(', ')} ms waehrend der Takte (am Stueck: ${Math.round(ohneReihe)} ms)`);
}));

// Nur synthetische Daten: Pseudonyme und erfundene Kunden.
const mf = (namespace, key, value) => ({ namespace, key, value });
const bestellung = (titel) => ({
  id: 'gid://shopify/Order/90001', name: '#T1', createdAt: '2026-01-01T10:00:00Z', cancelledAt: null,
  displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
  customer: { id: 'gid://shopify/Customer/5001', displayName: 'Testkunde 1', email: 'testkunde1@example.invalid' },
  shippingAddress: { name: 'Testkunde 1', address1: 'Testweg 1', zip: '00000', city: 'Musterstadt', country: 'Deutschland' },
  totalPriceSet: { shopMoney: { amount: '123.45', currencyCode: 'EUR' } },
  lineItems: { nodes: [{
    id: 'gid://shopify/LineItem/1', sku: 'TEST-A-1', title: titel, variantTitle: 'Natur', quantity: 3, currentQuantity: 3, unfulfilledQuantity: 3,
    customAttributes: [], originalUnitPriceSet: { shopMoney: { amount: '41.15', currencyCode: 'EUR' } },
    variant: {
      id: 'gid://shopify/ProductVariant/1', sku: 'TEST-A-1', title: 'Natur',
      metafields: { nodes: [mf('einkauf', 'lieferant', 'A'), mf('einkauf', 'artikelnummer', 'A-4711'), mf('einkauf', 'bestelleinheit', 'paket'), mf('einkauf', 'route', 'SUPPLIER_TO_TP')] },
      lieferant: { nodes: [] },
      product: { id: 'gid://shopify/Product/1', handle: 'testdiele', title: titel, metafields: { nodes: [mf('custom', 'qm_pro_paket', '2,2')] }, grosshandel: { nodes: [] } },
    },
  }] },
});

test('Bestellmodell: wird geteilt statt je Aufruf neu gebaut, ist eingefroren und folgt jeder geaenderten Eingabe sofort', () => {
  const dir = wegwerfOrdner('tp-modell-geteilt-');
  const orders = path.join(dir, 'bestelluebersicht', 'orders.json');
  fs.mkdirSync(path.dirname(orders), { recursive: true });
  fs.mkdirSync(path.join(dir, 'lieferanten'), { recursive: true });
  fs.copyFileSync(new URL('../../../operations/lib/lieferanten.beispiel.json', import.meta.url), path.join(dir, 'lieferanten', 'stammdaten.json'));
  fs.writeFileSync(orders, JSON.stringify({ orders: [bestellung('Testdiele Eiche')] }));
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, now: () => new Date('2026-01-10T10:00:00Z') });

  const erstes = api._lieferantenKontext().modell;
  assert.ok(erstes?.auftraege?.length === 1);
  assert.equal(api._lieferantenKontext().modell, erstes, 'gleiche Eingaben: dasselbe Modell, nicht neu gebaut');
  assert.ok(Object.isFrozen(erstes) && Object.isFrozen(erstes.auftraege[0]) && Object.isFrozen(erstes.auftraege[0].positionen[0]), 'geteiltes Modell ist eingefroren');
  assert.throws(() => { erstes.auftraege[0].positionen[0].titel = 'veraendert'; }, TypeError, 'wer das geteilte Modell aendert, faellt im Test auf');

  // Gleich lange Datei, im selben Augenblick geschrieben: Groesse und Aenderungszeit saehen das nicht - der Inhalt schon.
  const vorher = fs.statSync(orders);
  fs.writeFileSync(orders, JSON.stringify({ orders: [bestellung('Testdiele Esche')] }));
  fs.utimesSync(orders, vorher.atime, vorher.mtime);
  assert.equal(fs.statSync(orders).size, vorher.size);
  const zweites = api._lieferantenKontext().modell;
  assert.notEqual(zweites, erstes);
  assert.match(JSON.stringify(zweites), /Testdiele Esche/);
  assert.doesNotMatch(JSON.stringify(zweites), /Testdiele Eiche/);

  // Der Lagerstand haengt als Map am Modell: Object.freeze allein hielte weder set() noch seine Eintraege an.
  fs.writeFileSync(path.join(dir, 'musterlager.json'), JSON.stringify({ version: 1, eintraege: [{ id: 'lager-1', schluessel: ['testmuster|natur'], art: 'einzel' }], entfernt: [] }));
  const mitLager = api._lieferantenKontext().modell;
  assert.notEqual(mitLager, zweites, 'neues Musterlager: neues Modell');
  const lagerStand = mitLager.musterlagerStand;
  assert.ok(lagerStand instanceof Map && lagerStand.has('lager-1'));
  assert.throws(() => lagerStand.set('fremd', {}), TypeError);
  assert.throws(() => lagerStand.delete('lager-1'), TypeError);
  assert.throws(() => { lagerStand.get('lager-1').verbraucht = 99; }, TypeError);
  assert.equal(lagerStand.get('lager-1').verbraucht, 0);

  // Auch die uebrigen Eingaben zaehlen (hier: der Auftragsfluss, den das Musterlager am Modell auswertet).
  fs.writeFileSync(path.join(dir, 'auftragsstatus.json'), JSON.stringify({ positionen: {} }));
  const drittes = api._lieferantenKontext().modell;
  assert.notEqual(drittes, mitLager);
  assert.equal(api._lieferantenKontext().modell, drittes);

  // Kaputter Export: kein altes Modell aus dem Speicher, sondern der Hinweis wie bisher.
  fs.writeFileSync(orders, '{ kaputt');
  const kaputt = api._lieferantenKontext();
  assert.equal(kaputt.modell, null);
  assert.match(kaputt.hinweis, /beschädigt/);
  fs.rmSync(orders);
  assert.match(api._lieferantenKontext().hinweis, /orders\.json fehlt/);
});

test('ordneAlleZu: Datum je Text einmal zerlegen, nicht je Paar aus Beleg und Bestellung', () => {
  const BESTELLUNGEN = 150;
  const tag = i => `2026-0${1 + (i % 9)}-${String(1 + (i % 28)).padStart(2, '0')}T08:00:00Z`;
  const kandidaten = Array.from({ length: BESTELLUNGEN }, (_, i) => ({
    orderId: `gid://shopify/Order/${7000 + i}`, orderName: `#${7000 + i}`, kundenname: `Testkunde Beispiel${i}`, datum: tag(i),
    lieferanten: ['A'], positionen: [{ lieferant: 'A', eintrag: null }],
  }));
  const belege = [];
  for (let i = 0; i < BESTELLUNGEN; i += 1) {
    const vorgang = `KD${String(100 + i)}/${String(2000 + i)}`;
    const gleich = { datum: tag(i), lieferant: 'A', domain: 'lieferant-a.example', von: 'Versand <versand@lieferant-a.example>' };
    belege.push({ id: `ab-${i}`, art: 'ab', threadId: `t-${i}`, ...gleich, refs: { betreffNummern: [`#${7000 + i}`], belegnummer: vorgang } });
    belege.push({ id: `ls-${i}`, art: 'lieferschein', threadId: `u-${i}`, ...gleich, refs: { belegnummer: vorgang.replace('/', '_') } });
  }
  const echt = Date.parse;
  let zerlegt = 0;
  Date.parse = (text) => { zerlegt += 1; return echt(text); };
  let ergebnis;
  try { ergebnis = ordneAlleZu(belege, kandidaten); } finally { Date.parse = echt; }

  // Vorher: je Beleg jede Bestellung (300 x 150 = 45.000) plus dreimal je Paar aus offenem und festem Beleg.
  assert.ok(zerlegt <= belege.length + kandidaten.length, `Date.parse lief ${zerlegt}-mal fuer ${belege.length} Belege und ${kandidaten.length} Bestellungen`);
  const z = id => ergebnis.find(b => b.id === id).zuordnung;
  for (const i of [0, 77, 149]) {
    assert.deepEqual([z(`ab-${i}`).stufe, z(`ab-${i}`).orderIds], ['sicher', [`gid://shopify/Order/${7000 + i}`]]);
    assert.deepEqual([z(`ls-${i}`).stufe, z(`ls-${i}`).orderIds], ['sicher', [`gid://shopify/Order/${7000 + i}`]], 'Lieferschein erbt die Bestellung seiner AB');
    assert.match(z(`ls-${i}`).grund, /gleicher Vorgang wie/);
  }
});
