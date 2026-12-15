import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { entwurfAbgleich } from '../lib/freigabe-abgleich.mjs';
import { main as skript, abgleichLaufen } from '../scripts/freigaben-abgleich.mjs';
import { freigabeNummer, hakeAb, liesAbgehakt, offeneFreigaben } from '../lib/freigabe-liste.mjs';
import { messungPfad } from '../lib/postfach-entwuerfe.mjs';

// Nur erfundene Daten. Dienstag, 15.12.2026, 10:00 Uhr Berlin.
const JETZT = new Date('2026-12-15T09:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-freigabe-abgleich-'));
const zeile = (mailId, extra = {}) => ({
  datum: '2026-12-14', erfasst: '2026-12-14T08:00:00.000Z', mailId, threadId: `${mailId}ff`, klasse: 'F1', stufe: 'ENTWURF', vertrauen: 0.9, grund: null, entwurf: true, ...extra,
});
function schreibeMessung(privat, zeilen) {
  const datei = messungPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.writeFileSync(datei, zeilen.map(z => `${JSON.stringify(z)}\n`).join(''));
}
const offen = privat => offeneFreigaben(privat, JETZT, { quellen: ['entwurf'] }).offen.map(v => v.nummer);

// Mail A (1a00...a): spaeter wurde in dem Verlauf gesendet (Kennung groesser). Mail B: nichts gesendet.
const A = '1a0000000000000a';
const B = '1a0000000000000b';
const C = '1a0000000000000c';
const NACH_A = '1a0000000000001a';
const VOR_C = '1a00000000000001';

/** Fiktive IMAP-Suche: je Verlauf die gesendeten Kennungen. */
const fakeSuchen = gesendet => async (zugang, suchen) => suchen.map(s => gesendet[s.thread] || []);
const ZUGANG = { benutzer: 'x', passwort: 'y' };

test('Antwort nach der Mail gesendet: Freigabe schliesst sich, offene bleibt', async () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile(A), zeile(B)]);
  assert.equal(offen(privat).length, 2);
  const r = await entwurfAbgleich({ privat, jetzt: JETZT, zugang: ZUGANG, suchen: fakeSuchen({ [`${A}ff`]: [NACH_A] }) });
  assert.deepEqual(r.geschlossen, [freigabeNummer('entwurf', A)]);
  assert.equal(r.geprueft, 2);
  assert.equal(r.fehler, null);
  assert.deepEqual(offen(privat), [freigabeNummer('entwurf', B)]);
  const stand = liesAbgehakt(privat)[freigabeNummer('entwurf', A)];
  // "nicht noetig, schon erledigt" statt "erledigt": die Auswertung zaehlt "erledigt" als "Entwurf gebraucht".
  assert.equal(stand.status, 'nicht-noetig');
  assert.equal(stand.grund, 'schon-erledigt');
  assert.equal(stand.quelle, 'entwurf');
  assert.match(stand.von, /abgleich/i);
});

test('Eine Sendung VOR der Mail zaehlt nicht', async () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile(C)]);
  const r = await entwurfAbgleich({ privat, jetzt: JETZT, zugang: ZUGANG, suchen: fakeSuchen({ [`${C}ff`]: [VOR_C] }) });
  assert.deepEqual(r.geschlossen, []);
  assert.deepEqual(offen(privat), [freigabeNummer('entwurf', C)]);
});

test('Trockenlauf nennt Kandidaten und schreibt nichts', async () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile(A)]);
  const r = await entwurfAbgleich({ privat, jetzt: JETZT, zugang: ZUGANG, suchen: fakeSuchen({ [`${A}ff`]: [NACH_A] }), schreiben: false });
  assert.deepEqual(r.geschlossen, [freigabeNummer('entwurf', A)]);
  assert.deepEqual(r.geschrieben, false);
  assert.equal(offen(privat).length, 1);
  assert.deepEqual(liesAbgehakt(privat), {});
});

test('Schon abgehakte Freigaben werden nicht noch einmal gesucht', async () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile(A), zeile(B)]);
  hakeAb(privat, { nummer: freigabeNummer('entwurf', A), status: 'erledigt', von: 'Tobias', jetzt: JETZT });
  let gesucht = [];
  const suchen = async (z, s) => { gesucht = s.map(x => x.thread); return s.map(() => []); };
  const r = await entwurfAbgleich({ privat, jetzt: JETZT, zugang: ZUGANG, suchen });
  assert.deepEqual(gesucht, [`${B}ff`]);
  assert.equal(r.geprueft, 1);
});

test('IMAP-Fehler: nichts geschrieben, Fehler gemeldet, kein Absturz', async () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile(A)]);
  const suchen = async () => { throw new Error('IMAP: Anmeldung fehlgeschlagen'); };
  const r = await entwurfAbgleich({ privat, jetzt: JETZT, zugang: ZUGANG, suchen });
  assert.deepEqual(r.geschlossen, []);
  assert.match(r.fehler, /Anmeldung/);
  assert.equal(offen(privat).length, 1);
  assert.deepEqual(liesAbgehakt(privat), {});
});

test('Antwort mit falscher Laenge: nichts geschrieben', async () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile(A), zeile(B)]);
  const suchen = async () => [[NACH_A]]; // zwei Suchen, ein Ergebnis
  const r = await entwurfAbgleich({ privat, jetzt: JETZT, zugang: ZUGANG, suchen });
  assert.deepEqual(r.geschlossen, []);
  assert.match(r.fehler, /Antwort/);
  assert.equal(offen(privat).length, 2);
});

test('Ohne offene Entwuerfe wird gar nicht erst gesucht', async () => {
  const privat = tmp();
  let aufrufe = 0;
  const suchen = async () => { aufrufe += 1; return []; };
  const r = await entwurfAbgleich({ privat, jetzt: JETZT, zugang: ZUGANG, suchen });
  assert.equal(aufrufe, 0);
  assert.equal(r.geprueft, 0);
  assert.equal(r.fehler, null);
});

test('Ohne Postfach-Zugang: kein Absturz, Hinweis statt Fehler im Bericht', async () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile(A)]);
  const r = await entwurfAbgleich({ privat, jetzt: JETZT, zugang: null, suchen: async () => { throw new Error('darf nicht aufgerufen werden'); } });
  assert.deepEqual(r.geschlossen, []);
  assert.match(r.fehler, /Zugang/);
  assert.equal(offen(privat).length, 1);
});

// Das Skript: Trockenlauf ohne Schalter, Schreiben nur mit --schreiben, Exit 1 bei Fehler, 2 bei falschem Aufruf.

test('Skript: Trockenlauf schreibt nichts, --schreiben schliesst, Ausgabe nur Zahlen und Nummern', async () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile(A), zeile(B)]);
  const suchen = fakeSuchen({ [`${A}ff`]: [NACH_A] });
  const ausgabe = [];
  const deps = { privat, jetzt: JETZT, suchen, zugangLesen: () => ({ zugang: ZUGANG }), aus: t => ausgabe.push(t), fehler: t => ausgabe.push(`FEHLER ${t}`) };
  assert.equal(await skript([], deps), 0);
  assert.match(ausgabe.at(-1), /Trockenlauf.*2 Entwurf-Karte\(n\) geprüft, 1 würden schließen: F-[0-9a-f]{6}/);
  assert.equal(offen(privat).length, 2);
  assert.equal(await skript(['--schreiben'], deps), 0);
  assert.match(ausgabe.at(-1), /1 geschlossen/);
  assert.equal(offen(privat).length, 1);
  assert.equal(ausgabe.join('\n').includes('@'), false);
});

test('Skript: falscher Aufruf = 2, fehlender Zugang = 1 und Karten unveraendert', async () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile(A)]);
  const meldungen = [];
  assert.equal(await skript(['--quatsch'], { privat, aus: () => {}, fehler: t => meldungen.push(t) }), 2);
  assert.equal(await skript(['--schreiben'], { privat, jetzt: JETZT, zugangLesen: () => ({ fehlt: true }), suchen: async () => { throw new Error('nie'); }, aus: () => {}, fehler: t => meldungen.push(t) }), 1);
  assert.match(meldungen.at(-1), /Zugang/);
  assert.equal(offen(privat).length, 1);
});

test('abgleichLaufen wirft nie (kaputter Zugang liefert Fehlertext)', async () => {
  const privat = tmp();
  const r = await abgleichLaufen({ privat, jetzt: JETZT, zugangLesen: () => { throw new Error('kaputt'); } });
  assert.match(r.fehler, /kaputt/);
  assert.deepEqual(r.geschlossen, []);
});
