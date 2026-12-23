// Rundgang 26.10.: Inhaberzeile auf der Shop-Übersicht (#44) und Entscheidungen, deren Zaehler
// dieselben Eintraege zaehlt wie die Liste (#43). Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inhaberZeile, nebenbereichZusatz } from '../ansichten/heute/inhaber-zeile.mjs';
import { offeneEntscheidungen } from '../lib/model.mjs';
import { viewFreigaben } from '../ansichten/freigaben.mjs';
import { state } from '../kern/zustand.mjs';

globalThis.document ||= { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
// viewFreigaben laedt die Fragen von Claude; der Abruf bleibt hier haengen (eigener Test: werkbank-fragen-ansicht.test.mjs).
globalThis.fetch = () => new Promise(() => {});

const JETZT = new Date('2026-10-26T09:00:00Z');
const aufgabe = (number, felder = {}) => ({ number, title: `Testaufgabe ${number}`, open: true, status: 'bereit', isDecision: false,
  labels: [], triage: [], priorityRank: 2, updatedAt: '2026-10-25T08:00:00Z', url: `https://example.invalid/${number}`, ...felder });
const AUFGABEN = [
  aufgabe(1, { status: 'freigabe' }),
  aufgabe(2, { isDecision: true, decision: { question: 'Testfrage?', options: ['Ja', 'Nein'] } }),
  aufgabe(3, { isDecision: true, open: false }),
  aufgabe(4, { status: 'review' }),
  aufgabe(5, { due: '2026-10-28' }),
  aufgabe(6, { due: '2026-11-15' }),
];
// toLocaleString setzt ein geschuetztes Leerzeichen vor das Eurozeichen.
const teile = html => [...html.matchAll(/class="inhaber-teil[^"]*"[^>]*>([^<]+)</g)].map(m => m[1].replace(/\u00a0/g, ' '));

test('offeneEntscheidungen: offen und Freigabe oder Entscheidungsvorlage - nichts anderes', () => {
  assert.deepEqual(offeneEntscheidungen(AUFGABEN).map(t => t.number), [1, 2]);
  assert.deepEqual(offeneEntscheidungen([]), []);
});

test('Entscheidungen: die Liste zeigt genau so viele Eintraege, wie der Zaehler meldet; Werkbank nur als Link', () => {
  state.tasks = AUFGABEN;
  state.capabilities = { dashboards: { werkbank: 'https://werkbank.example.invalid/' } };
  const html = viewFreigaben();
  const n = offeneEntscheidungen(state.tasks).length;
  assert.match(html, new RegExp(`<h2>Offen \\(${n}\\)</h2>`));
  assert.equal((html.match(/data-decide="question"/g) || []).length, n, 'je Eintrag eine Karte');
  assert.match(html, /„Ideen &amp; Fragen“\. <a href="https:\/\/werkbank\.example\.invalid\/" target="_blank" rel="noopener">Ideen &amp; Fragen öffnen ↗<\/a>/);
  state.capabilities = { dashboards: { werkbank: 'http://unsicher.example.invalid/' } };
  assert.doesNotMatch(viewFreigaben(), /Ideen &amp; Fragen öffnen/, 'nur https-Ziele');
  state.capabilities = {};
  state.tasks = [];
});

test('Inhaberzeile: Shop, Kennzahlen-Knopf, Entscheidungen und naechste Frist, jeweils verlinkt', () => {
  const html = inhaberZeile({ shop: { verfuegbar: true, ampel: 'gruen', geprueftAm: '2026-10-26T08:30:00Z' },
    tasks: AUFGABEN, aufgabenGeladen: true, jetzt: JETZT });
  assert.deepEqual(teile(html), ['Shop in Ordnung', 'Weitere Kennzahlen', '2 Entscheidungen offen', 'nächste Frist 28.10.']);
  assert.match(html, /<nav class="inhaber-zeile" aria-label="Überblick für den Inhaber">/);
  assert.match(html, /href="#\/shopwache"/);
  assert.match(html, /<button type="button" class="inhaber-teil" data-param="kz" data-value="1" aria-expanded="false">/);
  assert.match(html, /class="inhaber-teil warn" href="#\/freigaben"/);
  assert.match(html, /class="inhaber-teil warn" href="#\/heute\?task=5" title="Testaufgabe 5"/, 'Frist in drei Tagen ist gelb');
});

test('Inhaberzeile: ehrliche Zustaende statt geratener Zahlen', () => {
  const t = p => teile(inhaberZeile({ jetzt: JETZT, ...p }));
  assert.deepEqual(t({ shop: null }), ['Shop-Kontrolle lädt …', 'Weitere Kennzahlen']);
  assert.deepEqual(t({ shop: { verfuegbar: false } }), ['Shop-Kontrolle noch nie gelaufen', 'Weitere Kennzahlen']);
  assert.equal(t({ shop: { verfuegbar: true, ampel: 'gruen', geprueftAm: '2026-10-26T04:00:00Z' } })[0], 'Shop-Kontrolle meldet sich nicht');
  assert.deepEqual(t({ shop: { verfuegbar: true, ampel: 'rot', geprueftAm: '2026-10-26T08:30:00Z' } }), ['Weitere Kennzahlen'], 'rot steht unter Probleme, nicht noch einmal hier (w-506)');
  assert.equal(t({ shop: { verfuegbar: true, ampel: 'gelb', geprueftAm: '2026-10-26T08:30:00Z' } })[0], 'Shop: Auffälligkeiten');
  assert.deepEqual(t({ shop: undefined }), ['Weitere Kennzahlen'], 'ohne Shop-Kontrolle fuer die Rolle kein Shopteil');
  // Aufgaben noch nicht geladen: keine "0 Entscheidungen" behaupten.
  assert.ok(!t({ tasks: [] }).some(x => /Entscheidung/.test(x)));
  assert.ok(t({ tasks: [], aufgabenGeladen: true }).includes('keine Entscheidung offen'));
  assert.ok(t({ tasks: [aufgabe(9, { due: '2026-10-20' })], aufgabenGeladen: true }).includes('Frist überschritten 20.10.'));
  // Aufgeklappt: derselbe Knopf klappt zu.
  assert.match(inhaberZeile({ kzOffen: true, jetzt: JETZT }), /data-param="kz" data-value="" aria-expanded="true">Kennzahlen zuklappen</);
});

test('nebenbereichZusatz: Zahl der offenen Anfragen und Alter der aeltesten, sonst nichts', () => {
  assert.equal(nebenbereichZusatz(null, JETZT), '');
  assert.equal(nebenbereichZusatz({ eintraege: [{ id: 's0', status: 'gewonnen', erstelltAm: '2026-10-01T08:00:00Z' }] }, JETZT), '');
  const d = { eintraege: [
    { id: 's1', status: 'neu', erstelltAm: '2026-10-16T08:00:00Z' },
    { id: 's2', status: 'kontaktiert', datum: '2026-10-24' },
    { id: 's3', status: 'verloren', erstelltAm: '2026-09-01T08:00:00Z' },
  ] };
  assert.equal(nebenbereichZusatz(d, JETZT), ' · 2 offene Anfragen, älteste seit 10 Tagen');
  assert.equal(nebenbereichZusatz({ eintraege: [{ id: 's4', status: 'neu', erstelltAm: '2026-10-26T08:00:00Z' }] }, JETZT), ' · 1 offene Anfrage');
  // Importierte Anfrage: das Alter zaehlt ab dem Eingang, nicht ab dem Import.
  assert.equal(nebenbereichZusatz({ eintraege: [{ id: 's5', status: 'neu', datum: '2026-10-06', erstelltAm: '2026-10-16T08:00:00Z' }] }, JETZT), ' · 1 offene Anfrage, älteste seit 20 Tagen');
});

// Fehlalarm "Frist überschritten" (Prüfung 05.11.): die Frist einer Entscheidung endet mit der Entscheidung.
test('Inhaberzeile: entschiedene Entscheidung meldet keine Frist mehr, offene und normale Aufgaben schon', () => {
  const frist = aufgabe => teile(inhaberZeile({ tasks: [aufgabe], jetzt: JETZT })).filter(x => /Frist/.test(x));
  const entscheidung = status => aufgabe(7, { isDecision: true, status, due: '2026-10-20' });
  assert.deepEqual(frist(entscheidung('freigabe')), ['Frist überschritten 20.10.'], 'noch nicht entschieden');
  assert.deepEqual(frist(entscheidung('eingang')), ['Frist überschritten 20.10.'], 'noch nicht gefragt');
  for (const status of ['bereit', 'in-arbeit', 'review', 'beobachten']) assert.deepEqual(frist(entscheidung(status)), [], status);
  assert.deepEqual(frist(aufgabe(8, { status: 'bereit', due: '2026-10-20' })), ['Frist überschritten 20.10.'], 'normale Aufgabe behaelt die Frist');
});

// Codex-Review #1731 (P2): Fristen sind Kalendertage in Oranienburg, nicht in UTC.
test('Inhaberzeile: um 00:30 Uhr ist die Frist von gestern ueberschritten (Berliner Kalendertag)', () => {
  const frist = jetzt => teile(inhaberZeile({ tasks: [aufgabe(7, { due: '2026-10-26' })], jetzt })).at(-1);
  // 27.10. 00:30 Uhr in Berlin (Winterzeit) = 26.10. 23:30 UTC.
  assert.equal(frist(new Date('2026-10-26T23:30:00Z')), 'Frist überschritten 26.10.');
  // 26.10. 23:30 Uhr in Berlin: die Frist laeuft noch.
  assert.equal(frist(new Date('2026-10-26T22:30:00Z')), 'nächste Frist 26.10.');
  // Sommerzeit: 02.07. 00:30 Uhr in Berlin = 01.07. 22:30 UTC.
  assert.equal(teile(inhaberZeile({ tasks: [aufgabe(8, { due: '2026-07-01' })], jetzt: new Date('2026-07-01T22:30:00Z') })).at(-1), 'Frist überschritten 01.07.');
});

test('Rundgang 29.10. (A8): nur Entscheidungen des Inhabers mit Optionen zaehlen; der Rest bleibt sichtbar, aber nicht doppelt', async () => {
  const { entscheidungsGruppen } = await import('../lib/model.mjs');
  const liste = [
    aufgabe(10, { status: 'freigabe', isDecision: true, owner: 'kontakt755', decision: { decider: 'Ahmet', options: ['A', 'B'] } }),
    aufgabe(11, { status: 'eingang', isDecision: true, decision: { decider: null, options: [] } }),
    aufgabe(12, { status: 'freigabe', owner: 'tobiaski737-coder' }),
    aufgabe(13, { status: 'review', isDecision: true, owner: 'kontakt755', decision: { decider: 'kontakt755', options: [] } }),
  ];
  const g = entscheidungsGruppen(liste);
  assert.deepEqual(g.fuerDich.map(t => t.number), [10]);
  assert.deepEqual(g.vorbereitet.map(t => t.number), [11], 'Vorlage ohne Optionen wird noch vorbereitet');
  assert.deepEqual(g.beiAnderen.map(t => t.number), [12]);
  assert.deepEqual(offeneEntscheidungen(liste).map(t => t.number), [10], 'Zaehler = Liste "Offen"');
  state.tasks = liste;
  const html = viewFreigaben();
  assert.match(html, /<h2>Offen \(1\)<\/h2>/);
  assert.match(html, /<h2>Noch nicht für dich \(2\)<\/h2>/);
  assert.match(html, /Optionen fehlen noch – wird vorbereitet/);
  assert.match(html, /entscheidet Tobias/, 'Klarname statt GitHub-Kennung');
  assert.equal((html.match(/data-open="13"/g) || []).length, 1, '"Zur Prüfung" zeigt sie einmal, "Offen" nicht noch einmal');
  assert.doesNotMatch(html, /tobiaski737-coder/);
  state.tasks = [];
});

test('Laden-PC (Paket CC-ROLLEN-BAU): "keine Entscheidung offen" faellt weg, solange vorbereitete Pruefungen warten', () => {
  const t = p => teile(inhaberZeile({ jetzt: JETZT, aufgabenGeladen: true, tasks: [], ...p }));
  assert.ok(t({}).includes('keine Entscheidung offen'), 'ohne Angabe wie bisher');
  assert.ok(t({ vorbereitet: 0 }).includes('keine Entscheidung offen'));
  assert.ok(!t({ vorbereitet: 2 }).some(x => /Entscheidung/.test(x)), 'zwei Karten warten: keine falsche Null');
  assert.ok(t({ vorbereitet: 2, tasks: AUFGABEN }).includes('2 Entscheidungen offen'), 'echte Entscheidungen bleiben');
});
