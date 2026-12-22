// Kein Postfach: IMAP-Suche und Zugangsdatei werden durch Attrappen ersetzt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { entscheide, postfachAbfragen, SUCHE, PFLICHT_STUNDEN } from '../lib/gmail-aufraeumen-vorpruefung.mjs';
import { main } from '../scripts/gmail-aufraeumen-vorpruefung.mjs';
import { liesMerkzettel } from '../lib/ki-vorpruefung.mjs';
import { listePfad } from '../lib/posteingang-fragen.mjs';

const JETZT = new Date('2026-12-04T12:00:00Z');
const vor = std => new Date(JETZT.getTime() - std * 3_600_000).toISOString();
const zettel = (gesehen, std = 6) => ({ abgeglichen: { zeit: vor(std), daten: { gesehen } } });

test('Suche: Posteingang 2 Tage, ohne Eigenes und Shopify-Bestellmails, nur ASCII', () => {
  assert.match(SUCHE, /^in:inbox newer_than:2d /);
  assert.match(SUCHE, /-from:teppich-paradies\.net/);
  assert.match(SUCHE, /-from:mailer@shopify\.com/);
  assert.match(SUCHE, /^[\x20-\x7e]+$/);
});

test('entscheide: ohne vermerkten Lauf START', () => {
  assert.equal(entscheide({ zettel: {}, gefunden: ['a'], jetzt: JETZT }).starten, true);
  assert.match(entscheide({ zettel: { abgeglichen: { zeit: vor(1) } }, gefunden: [], jetzt: JETZT }).grund, /noch kein abgeschlossener Lauf/);
});

test('entscheide: alle Mails bekannt = NICHTS, eine neue = START', () => {
  const nichts = entscheide({ zettel: zettel(['a', 'b']), gefunden: ['b', 'a'], jetzt: JETZT });
  assert.equal(nichts.starten, false);
  assert.match(nichts.grund, /keine neue Mail im Posteingang \(2 bekannt/);
  const leer = entscheide({ zettel: zettel(['a']), gefunden: [], jetzt: JETZT });
  assert.equal(leer.starten, false, 'weniger Mails als zuletzt (archiviert) ist nichts Neues');
  const neu = entscheide({ zettel: zettel(['a']), gefunden: ['a', 'c', 'c'], jetzt: JETZT });
  assert.equal(neu.starten, true);
  assert.equal(neu.grund, '1 neue Mail(s) im Posteingang');
  assert.deepEqual(neu.daten, { gesehen: ['a', 'c'] }, 'ausstehend merkt, was jetzt gefunden wurde');
});

test('entscheide: Pflichtlauf nach 48 Stunden, auch ohne Neues', () => {
  assert.equal(entscheide({ zettel: zettel(['a'], PFLICHT_STUNDEN - 1), gefunden: ['a'], jetzt: JETZT }).starten, false);
  const r = entscheide({ zettel: zettel(['a'], PFLICHT_STUNDEN + 1), gefunden: ['a'], jetzt: JETZT });
  assert.equal(r.starten, true);
  assert.match(r.grund, /^Pflichtlauf/);
});

test('postfachAbfragen: ohne Zugang oder bei IMAP-Fehler ein Fehlertext, nie eine Ausnahme', async () => {
  const ohne = await postfachAbfragen({ privat: '/x', zugangLesen: () => ({ hinweis: 'Datei fehlt' }) });
  assert.match(ohne.fehler, /kein Postfach-Zugang \(Datei fehlt\)/);
  const kaputt = await postfachAbfragen({ privat: '/x', zugangLesen: () => ({ zugang: { benutzer: 'x' } }), suchen: async () => { throw new Error('Anmeldung abgelehnt'); } });
  assert.equal(kaputt.fehler, 'Anmeldung abgelehnt');
  let gesucht;
  const gut = await postfachAbfragen({ privat: '/x', zugangLesen: () => ({ zugang: { benutzer: 'x' } }), suchen: async (_z, suchen) => { gesucht = suchen; return [['1', '2']]; } });
  assert.deepEqual(gut, { gefunden: ['1', '2'] });
  assert.deepEqual(gesucht, [SUCHE]);
});

test('Ablauf ueber main: START legt ausstehend ab, --erledigt gleicht ab, danach NICHTS', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-gm-'));
  const env = { TP_PRIVAT_DIR: privat };
  const aus = [];
  const lauf = (argv, gefunden, jetzt) => main(argv, { env, jetzt, aus: t => aus.push(t), abfrage: async () => ({ gefunden }) });
  assert.equal(await lauf([], ['a', 'b'], JETZT), 0);
  assert.equal(await lauf(['--erledigt'], [], new Date(JETZT.getTime() + 600_000)), 0);
  assert.equal(await lauf([], ['a', 'b'], new Date(JETZT.getTime() + 6 * 3_600_000)), 0);
  assert.equal(await lauf([], ['a', 'b', 'c'], new Date(JETZT.getTime() + 7 * 3_600_000)), 0);
  assert.deepEqual(aus, [
    'START: noch kein abgeschlossener Lauf vermerkt',
    'Vermerkt: Lauf abgeglichen.',
    'NICHTS: keine neue Mail im Posteingang (2 bekannt, letzter abgeschlossener Lauf vor 5 Std.)',
    'START: 1 neue Mail(s) im Posteingang',
  ]);
  const z = liesMerkzettel(privat, 'gmail-aufraeumen');
  assert.equal(z.gespart, 1);
  assert.equal(z.gestartet, 2);
});

test('abgebrochener KI-Lauf (kein --erledigt): dieselben Mails starten den naechsten Takt wieder', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-gm-'));
  const env = { TP_PRIVAT_DIR: privat };
  const aus = [];
  const lauf = (gefunden, std) => main([], { env, jetzt: new Date(JETZT.getTime() + std * 3_600_000), aus: t => aus.push(t), abfrage: async () => ({ gefunden }) });
  await lauf(['a'], 0);
  await lauf(['a'], 1);
  assert.deepEqual(aus, ['START: noch kein abgeschlossener Lauf vermerkt', 'START: noch kein abgeschlossener Lauf vermerkt']);
});

test('main: Abfragefehler heisst START und steht als fehler im Merkzettel; --trocken schreibt nicht', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-gm-'));
  const env = { TP_PRIVAT_DIR: privat };
  const aus = [];
  await main([], { env, jetzt: JETZT, aus: t => aus.push(t), abfrage: async () => ({ fehler: 'kein Postfach-Zugang (x)' }) });
  assert.equal(aus[0], 'START: Vorprüfung nicht möglich (kein Postfach-Zugang (x))');
  assert.equal(liesMerkzettel(privat, 'gmail-aufraeumen').fehler, true);
  const privat2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-gm-'));
  await main(['--trocken'], { env: { TP_PRIVAT_DIR: privat2 }, jetzt: JETZT, aus: () => {}, abfrage: async () => ({ gefunden: [] }) });
  assert.deepEqual(liesMerkzettel(privat2, 'gmail-aufraeumen'), {});
});

test('neue Mails werden auch ausserhalb des Buendels sortiert, hoechstens jede zweite Stunde', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-gm-'));
  const env = { TP_PRIVAT_DIR: privat };
  const aus = [];
  // Freitag 04.12.2026, Berlin = UTC+1. Die 14-Uhr-Liste ist schon raus.
  const um = (std, min = 18) => new Date(Date.UTC(2026, 11, 4, std - 1, min));
  fs.mkdirSync(path.dirname(listePfad(privat)), { recursive: true });
  fs.writeFileSync(listePfad(privat), JSON.stringify({ punkte: [], gesendet: um(14, 19).toISOString() }));
  const lauf = (argv, gefunden, jetzt) => main(argv, { env, jetzt, aus: t => aus.push(t), abfrage: async () => ({ gefunden }) });
  await lauf([], ['a'], um(14));
  await lauf(['--erledigt'], [], um(14, 21));
  await lauf([], ['a', 'b'], um(15));
  await lauf([], ['a', 'b'], um(16));
  assert.match(aus[2], /^NICHTS: 1 neue Mail\(s\) im Posteingang, gerade erst sortiert/);
  assert.equal(aus[3], 'START: 1 neue Mail(s) im Posteingang');
});
