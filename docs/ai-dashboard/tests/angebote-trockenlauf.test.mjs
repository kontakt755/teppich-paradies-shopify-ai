// Restpunkte der Pruefung PR 3528 und Trockenlauf des Angebote-Abgleichs (24.12.2026). Nur erfundene Daten.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { istAutomatik, mailStand } from '../../../operations/lib/lexware-angebote-abgleich.mjs';
import * as nachfassen from '../lib/angebote-nachfassen.mjs';

const JETZT = new Date('2026-12-23T12:00:00');
const am = n => JETZT.getTime() - n * 86_400_000;
const iso = n => new Date(am(n)).toISOString();
const SKRIPT = fileURLToPath(new URL('../../../operations/scripts/lexware-angebote-trockenlauf.mjs', import.meta.url));
const A = { id: 'z1', nummer: 'AG9821', datum: iso(30).slice(0, 10), kontaktId: 'k1' };
const V = 'verkauf@';

test('Unzustellbar-Meldung ist keine Kundenantwort; eine Antwort, die das Wort nur enthaelt, schon', () => {
  assert.equal(Boolean(istAutomatik({ betreff: 'Unzustellbar: Angebot AG9821' })), true);
  assert.equal(Boolean(istAutomatik({ betreff: 'AW: Muster war unzustellbar, Angebot AG9821' })), false);
});

test('Kunde, dessen Lexware-Adresse bei einer Lieferantendomain liegt, zaehlt auch mit Nummer im Betreff', () => {
  const p = { angebote: [A], kontakte: { k1: { emails: ['einkauf@liefert.example'] } }, lieferanten: ['liefert.example'] };
  const frage = { von: 'einkauf@liefert.example', betreff: 'AW: Angebot AG9821', am: am(5), postfach: V };
  assert.equal(mailStand({ ...p, eingang: [frage] }).z1?.kundeAm, iso(5));
  assert.equal(mailStand({ ...p, eingang: [frage], ausgang: [{ an: [frage.von], betreff: 'AW: Angebot AG9821', am: am(4), postfach: V }] }).z1.wirAm, iso(4));
  assert.equal(mailStand({ ...p, eingang: [{ ...frage, von: 'info@liefert.example' }] }).z1, undefined, 'andere Adressen des Lieferanten zaehlen weiter nicht');
});

test('Weiterleitung an die fremde Adresse ist keine Antwort: der Kunde wartet weiter', () => {
  const p = { angebote: [A], kontakte: { k1: { emails: ['alt@kunde.example'] } }, eingang: [{ von: 'neu@anders.example', betreff: 'AW: AG9821', am: am(5), postfach: V }] };
  const an = betreff => mailStand({ ...p, ausgang: [{ an: ['neu@anders.example'], betreff, am: am(2), postfach: V }] }).z1;
  assert.equal(an('WG: AG9821').kundeAm, iso(5));
  assert.equal(an('WG: AG9821').fremdAm, undefined);
  assert.equal(an('AW: AG9821').fremdAm, iso(5));
});

/** Privatordner mit sechs erfundenen Angeboten: beantwortet, fremd beantwortet, ohne Adresse, keine Antwort (2), Termin. */
function ablage() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-angebote-trocken-'));
  const o = path.join(dir, 'lexware-angebote');
  fs.mkdirSync(o);
  const angebote = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6'].map((kontaktId, i) => ({ id: `z${i + 1}`, nummer: `AG982${i + 1}`, datum: A.datum, kunde: `Geheimkunde ${i + 1}`, kontaktId, betrag: 7770 + i }));
  fs.writeFileSync(path.join(o, 'offen.json'), JSON.stringify({ stand: iso(0), angebote }));
  const kontakte = Object.fromEntries(['k1', 'k2', 'k4', 'k5', 'k6'].map(k => [k, { emails: [`${k}@kunde.example`], geholtAm: iso(2), adresseSeit: iso(2) }]));
  fs.writeFileSync(path.join(o, 'kontakte.json'), JSON.stringify({ kontakte }));
  return dir;
}
const mails = [{ von: 'k1@kunde.example', betreff: 'Rueckfrage', am: am(3), postfach: V }, { von: 'fremd@anders.example', betreff: 'AW: AG9822', am: am(4), postfach: V }];
const deps = (extra = {}) => ({ ladenZugang: { host: 'imap.example' }, kalenderIcs: ['https://kalender.example/x.ics'], lieferantenDomains: [],
  holeIcs: async () => 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART;VALUE=DATE:20270104\r\nSUMMARY:AG9826 Vinyl verlegen\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n',
  eingangLadenFn: async () => mails, gesendetLadenFn: async () => [{ an: ['fremd@anders.example'], betreff: 'AW: AG9822', am: am(1) }], ...extra });
const inhalt = dir => fs.readdirSync(dir, { recursive: true }).map(String).sort().map(f => { const p = path.join(dir, f); return [f, fs.statSync(p).isFile() ? fs.readFileSync(p, 'utf8') : null]; });

test('Trockenlauf: nur Zahlen, nichts geschrieben, auch ohne Schalter', async () => {
  const { trockenlaufText } = await import(SKRIPT);
  const dir = ablage();
  const vorher = inhalt(dir);
  const api = createApi({ privatDirPath: dir, now: () => JETZT });
  const z = await api.lexwareAngeboteTrockenlauf({ deps: deps() });
  assert.deepEqual(z, { angebote: 6, beantwortet: 1, nichtPruefbar: 2, keineAntwort: 3, gruende: { andere_adresse: 1, nicht_geholt: 1 },
    wartetAufUns: 1, ausgeblendet: 1, nichtGefunden: 0, gestoert: [], kontakt: false });
  assert.deepEqual(inhalt(dir), vorher, 'keine Datei angelegt oder geaendert');
  assert.doesNotMatch(JSON.stringify(z) + trockenlaufText(z), /Geheimkunde|@kunde|@anders|AG98|777/);
  const eins = await api.lexwareAngeboteTrockenlauf({ nur: 'AG9821, ag 9824 AG9999', deps: deps() });
  assert.deepEqual([eins.angebote, eins.beantwortet, eins.nichtPruefbar, eins.keineAntwort, eins.nichtGefunden], [2, 1, 0, 1, 1]);
  const aus = await api.lexwareAngeboteTrockenlauf({ deps: deps({ eingangLadenFn: async () => { throw new Error('Anmeldung k1@kunde.example abgelehnt'); } }) });
  assert.deepEqual([aus.beantwortet, aus.nichtPruefbar, aus.keineAntwort], [0, 6, 0], 'Stoerung: alles "nicht pruefbar", nie "keine Antwort"');
  assert.deepEqual(aus.gestoert, [V], 'nur die Quelle, kein Fehlertext');
  assert.match(trockenlaufText(aus), /gestört/);
  assert.deepEqual(inhalt(dir), vorher);
});

test('Ohne verkauf@-Zugang heisst es "nicht pruefbar", auch wenn kontakt@ antwortet', async () => {
  const api = createApi({ privatDirPath: ablage(), now: () => JETZT });
  const z = await api.lexwareAngeboteTrockenlauf({ deps: deps({ ladenZugang: null, hauptZugang: {}, kontaktMailsFn: async () => ({ eingang: [{ ...mails[0], postfach: 'kontakt@' }], ausgang: [] }) }) });
  assert.deepEqual([z.beantwortet, z.nichtPruefbar, z.keineAntwort], [1, 5, 0]);
  assert.deepEqual(z.gestoert, [V]);
});

test('Trockenlauf-Skript: leerer Ordner und falsche Angabe enden klar, ohne etwas anzulegen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-angebote-leer-'));
  const lauf = (...a) => spawnSync(process.execPath, [SKRIPT, ...a], { env: { ...process.env, TP_PRIVAT_DIR: dir }, encoding: 'utf8' });
  const leer = lauf();
  assert.equal(leer.status, 2, leer.stderr);
  assert.match(leer.stderr, /Keine offenen Angebote abgelegt/);
  assert.equal(lauf('--schreiben').status, 2);
  assert.equal(lauf('--nur').status, 2);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('Ansicht sagt ueber der Liste, welche Antworten sie erkennt', async () => {
  assert.equal(nachfassen.erkennungText({ stand: null }), null);
  assert.match(nachfassen.erkennungText({ stand: iso(0) }), /Adresse aus Lexware oder mit der Angebotsnummer im Betreff/);
  const { viewKundenAngebote } = await import('../ansichten/kunden/angebote.mjs');
  const { kunden } = await import('../ansichten/kunden/gemeinsam.mjs');
  const vorher = [kunden.lexware, kunden.angebote];
  try {
    kunden.angebote = { verfuegbar: false };
    const zeige = stand => { kunden.lexware = { verfuegbar: true, stand: iso(0), zeilen: [], vorgaenge: [], ausgeblendet: [], abgleich: { stand, mailAm: stand } }; return viewKundenAngebote(); };
    assert.match(zeige(iso(0)), /Die Liste erkennt Antworten nur/);
    assert.doesNotMatch(zeige(null), /Die Liste erkennt Antworten nur/, 'ohne Abgleich kein Hinweis');
  } finally { [kunden.lexware, kunden.angebote] = vorher; }
});
