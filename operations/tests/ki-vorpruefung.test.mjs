// Nur temporaere Ordner und Attrappen: kein Postfach, kein Shopify, kein yt-dlp.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  VORPRUEFUNGEN, merkzettelPfad, liesMerkzettel, vorpruefungLauf, erledigt, liesArgumente, laufe, ausgeschaltet, stundenSeit, zeile, AUSSTEHEND_MAX_MIN,
} from '../lib/ki-vorpruefung.mjs';

const JETZT = new Date('2026-12-04T12:00:00Z');
const spaeter = min => new Date(JETZT.getTime() + min * 60_000);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-vorpr-'));

test('Registrierung: eindeutige Ids, Aufgaben, gueltige Dateinamen', () => {
  assert.equal(new Set(VORPRUEFUNGEN.map(v => v.id)).size, VORPRUEFUNGEN.length);
  for (const v of VORPRUEFUNGEN) assert.match(merkzettelPfad('/p', v.id), /routinen\/vorpruefung\/[a-z0-9-]+\.json$/);
  assert.deepEqual(VORPRUEFUNGEN.map(v => v.aufgabe).sort(), ['auslauf-sammlungen-abgleichen', 'gmail-aufraeumen', 'ki-lernen-youtube']);
  assert.throws(() => merkzettelPfad('/p', '../x'), /Ungueltige/);
});

test('liesMerkzettel: fehlt = {}, kaputt = unlesbar (nie still leer)', () => {
  const p = tmp();
  assert.deepEqual(liesMerkzettel(p, 'gmail-aufraeumen'), {});
  fs.mkdirSync(path.dirname(merkzettelPfad(p, 'gmail-aufraeumen')), { recursive: true });
  fs.writeFileSync(merkzettelPfad(p, 'gmail-aufraeumen'), '{kaputt');
  assert.deepEqual(liesMerkzettel(p, 'gmail-aufraeumen'), { unlesbar: true });
});

test('vorpruefungLauf: NICHTS zaehlt gespart, START zaehlt gestartet und legt ausstehend ab', async () => {
  const p = tmp();
  const nichts = await vorpruefungLauf({ id: 'gmail-aufraeumen', privat: p, jetzt: JETZT, pruefe: async () => ({ starten: false, grund: 'ruhig' }) });
  assert.equal(nichts, 'NICHTS: ruhig');
  const start = await vorpruefungLauf({ id: 'gmail-aufraeumen', privat: p, jetzt: spaeter(5), pruefe: async () => ({ starten: true, grund: 'neu', daten: { gesehen: ['a'] } }) });
  assert.equal(start, 'START: neu');
  const z = liesMerkzettel(p, 'gmail-aufraeumen');
  assert.equal(z.gespart, 1);
  assert.equal(z.gestartet, 1);
  assert.equal(z.letztesErgebnis, 'START');
  assert.deepEqual(z.ausstehend.daten, { gesehen: ['a'] });
  assert.equal(z.schema, 1);
  // Eine spaetere NICHTS-Pruefung loescht ausstehend (nie spaet bestaetigen).
  await vorpruefungLauf({ id: 'gmail-aufraeumen', privat: p, jetzt: spaeter(10), pruefe: async () => ({ starten: false, grund: 'ruhig' }) });
  assert.equal(liesMerkzettel(p, 'gmail-aufraeumen').ausstehend, null);
  if (process.platform !== 'win32') assert.equal(fs.statSync(merkzettelPfad(p, 'gmail-aufraeumen')).mode & 0o077, 0, 'nur der Benutzer darf lesen');
});

test('vorpruefungLauf: Fehler in der Pruefung heisst START mit Grund und fehler-Merker; Abschalten heisst START', async () => {
  const p = tmp();
  const z = await vorpruefungLauf({ id: 'ki-lernen-youtube', privat: p, jetzt: JETZT, pruefe: async () => { throw new Error('IMAP abgelehnt\nzweite Zeile'); } });
  assert.equal(z, 'START: Vorprüfung nicht möglich (IMAP abgelehnt)');
  assert.equal(liesMerkzettel(p, 'ki-lernen-youtube').fehler, true);
  let aufgerufen = false;
  const aus = await vorpruefungLauf({ id: 'ki-lernen-youtube', privat: p, jetzt: JETZT, env: { TP_VORPRUEFUNG: 'aus' }, pruefe: async () => { aufgerufen = true; return { starten: false, grund: 'x' }; } });
  assert.match(aus, /^START: Vorprüfung ausgeschaltet/);
  assert.equal(aufgerufen, false);
  assert.equal(ausgeschaltet({}), false);
});

test('--trocken schreibt nichts', async () => {
  const p = tmp();
  const aus = [];
  assert.equal(await laufe({ id: 'gmail-aufraeumen', argv: ['--trocken'], privat: p, jetzt: JETZT, aus: t => aus.push(t), pruefe: async () => ({ starten: false, grund: 'ruhig' }) }), 0);
  assert.deepEqual(aus, ['NICHTS: ruhig']);
  assert.equal(fs.existsSync(merkzettelPfad(p, 'gmail-aufraeumen')), false);
});

test('erledigt: ausstehend wird abgeglichen, zu altes oder fehlendes nicht', async () => {
  const p = tmp();
  assert.match(erledigt({ id: 'gmail-aufraeumen', privat: p, jetzt: JETZT }), /Nichts vermerkt: kein ausstehender Lauf/);
  await vorpruefungLauf({ id: 'gmail-aufraeumen', privat: p, jetzt: JETZT, pruefe: async () => ({ starten: true, grund: 'neu', daten: { gesehen: ['a', 'b'] } }) });
  assert.match(erledigt({ id: 'gmail-aufraeumen', privat: p, jetzt: spaeter(AUSSTEHEND_MAX_MIN + 1) }), /zu alt/);
  assert.equal(liesMerkzettel(p, 'gmail-aufraeumen').abgeglichen, undefined);
  assert.equal(erledigt({ id: 'gmail-aufraeumen', privat: p, jetzt: spaeter(20) }), 'Vermerkt: Lauf abgeglichen.');
  const z = liesMerkzettel(p, 'gmail-aufraeumen');
  assert.deepEqual(z.abgeglichen.daten, { gesehen: ['a', 'b'] });
  assert.equal(z.abgeglichen.zeit, spaeter(20).toISOString());
  assert.equal(z.ausstehend, null);
  assert.equal(z.gestartet, 1, 'Zaehler bleiben');
  // zweimal --erledigt: das zweite findet nichts mehr
  assert.match(erledigt({ id: 'gmail-aufraeumen', privat: p, jetzt: spaeter(21) }), /kein ausstehender Lauf/);
});

test('Argumente: nur --trocken und --erledigt, nicht zusammen', async () => {
  assert.deepEqual(liesArgumente([]), { trocken: false, erledigt: false });
  assert.match(liesArgumente(['--x']).fehler, /Unbekanntes Argument: --x/);
  assert.match(liesArgumente(['--trocken', '--erledigt']).fehler, /schließen sich aus/);
  const fehler = [];
  assert.equal(await laufe({ id: 'gmail-aufraeumen', argv: ['--x'], privat: tmp(), pruefe: async () => ({}), fehlerAus: t => fehler.push(t) }), 2);
  assert.equal(fehler.length, 1);
});

test('Hilfen: stundenSeit mit ungueltiger Zeit ist unendlich, zeile', () => {
  assert.equal(stundenSeit('kein Datum', JETZT), Infinity);
  assert.equal(stundenSeit(JETZT.toISOString(), spaeter(90)), 1.5);
  assert.equal(zeile({ starten: false, grund: 'x' }), 'NICHTS: x');
});
