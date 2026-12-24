// Zu lange Fragentexte: Abbruch statt stillem Abschneiden, sichtbare Kuerzung im Werkbank-Lauf. Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main } from '../../scripts/entscheidungen.mjs';
import { main as werkbank } from '../../scripts/werkbank-frage.mjs';
import { leseAlleFragen, moeglicherweiseAbgeschnitten } from '../lib/werkbank-fragen.mjs';

const FRAGE = { titel: 'Probeheft', frage: 'Soll das Probeheft in den Druck?', optionen: [{ label: 'Ja', beschreibung: 'Druck' }, { label: 'Nein' }], empfehlung: 'Ja' };
const genau = (n, ende = '?') => 'x'.repeat(n - ende.length) + ende;
const SATZ = 'Das ist ein Satz für den Test. ';

function umgebung(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-fragen-laenge-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const datei = path.join(dir, 'werkbank-fragen.json');
  const json = inhalt => { const f = path.join(dir, 'eingabe.json'); fs.writeFileSync(f, JSON.stringify(inhalt)); return f; };
  const mit = befehl => (...argv) => { const z = []; befehl(argv, { datei, aus: x => z.push(x), staende: () => [] }); return z.join('\n'); };
  return { dir, datei, json, lauf: mit(main), neu: inhalt => mit(werkbank)('neu', '--datei', json({ werkbankId: 'w-901', ...FRAGE, ...inhalt })) };
}

test('fragen: genau an der Grenze geht, ein Zeichen mehr bricht ab und nennt Feld, Laenge und Grenze', t => {
  const u = umgebung(t);
  const optionen = (label, beschreibung) => ({ optionen: [{ label, beschreibung }, { label: 'Nein' }], empfehlung: label });
  u.lauf('fragen', '--datei', u.json({ ...FRAGE, titel: genau(160), frage: genau(600), ...optionen(genau(80), genau(300)) }));
  const vorher = fs.readFileSync(u.datei, 'utf8');
  for (const [inhalt, meldung] of [
    [{ titel: genau(161) }, /titel hat 161 Zeichen, erlaubt sind 160/],
    [{ frage: genau(601) }, /frage hat 601 Zeichen, erlaubt sind 600/],
    [optionen(genau(81), ''), /optionen\[1\]\.label hat 81 Zeichen, erlaubt sind 80/],
    [optionen('Ja', genau(301)), /optionen\[1\]\.beschreibung hat 301 Zeichen, erlaubt sind 300/],
    [{ titel: genau(161), frage: genau(700) }, /titel hat 161.*frage hat 700/],
  ]) assert.throws(() => u.lauf('fragen', '--datei', u.json({ ...FRAGE, ...inhalt })), meldung);
  assert.equal(fs.readFileSync(u.datei, 'utf8'), vorher, 'nichts gespeichert');
});

test('fragen und berichtigen auf der Befehlszeile: Exit 1 und Meldung, Liste unveraendert', t => {
  const u = umgebung(t);
  u.lauf('fragen', '--datei', u.json(FRAGE));
  const vorher = fs.readFileSync(u.datei, 'utf8');
  const lang = u.json({ ...FRAGE, frage: genau(640) });
  for (const argv of [['fragen', '--datei', lang], ['berichtigen', 'q-chat-1', '--datei', lang, '--grund', 'Text', '--von', 'Claude']]) {
    const r = spawnSync(process.execPath, [new URL('../../scripts/entscheidungen.mjs', import.meta.url).pathname, ...argv], { encoding: 'utf8', env: { ...process.env, TP_PRIVAT_DIR: u.dir } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /nichts gespeichert: frage hat 640 Zeichen, erlaubt sind 600/);
  }
  assert.equal(fs.readFileSync(u.datei, 'utf8'), vorher);
});

test('Werkbank-Lauf bricht nicht ab: Satzgrenze, sichtbares Ende, Vermerk und Hinweis', t => {
  const u = umgebung(t);
  const aus = u.neu({ frage: SATZ.repeat(30) });
  assert.match(aus, /^q-w-901-1\nGekürzt: frage \(929 statt 600 Zeichen\)/);
  const [f] = leseAlleFragen(u.datei);
  assert.ok(f.frage.length <= 600);
  assert.match(f.frage, /für den Test\. \[…\]$/, 'ganzer Satz am Ende');
  assert.deepEqual(f.gekuerzt, ['frage']);
  assert.match(u.lauf('offen'), /Hinweis: gekürzt \(frage\)/);
  assert.match(u.neu({ frage: SATZ.repeat(30) }), /gab es schon/, 'auch gekuerzt nicht doppelt');
});

test('Kuerzen: Datum ist kein Satzende, ohne Satzgrenze am Wort, lange Labels bleiben waehlbar', t => {
  const u = umgebung(t);
  u.neu({ frage: `${'wort '.repeat(115)}am 22.12. Danach ${'mehr '.repeat(30)}` });
  assert.match(leseAlleFragen(u.datei)[0].frage, /(wort|am|22\.12\.|Danach|mehr) \[…\]$/);
  assert.doesNotMatch(leseAlleFragen(u.datei)[0].frage, /22\.12\. \[…\]$/, 'nicht am Datum');
  u.neu({ frage: genau(700) });
  assert.equal(leseAlleFragen(u.datei)[1].frage.length, 600, 'ein einziges langes Wort');
  const label = `Alles umsetzen ${'und mehr '.repeat(12)}`;
  u.neu({ optionen: [{ label: 'Nein' }, { label }], empfehlung: label });
  const f = leseAlleFragen(u.datei)[2];
  assert.equal(f.optionen[0].label, f.empfehlung);
  assert.ok(f.empfehlung.length <= 80);
});

test('kurze Werkbank-Frage traegt keinen Vermerk und die Ausgabe bleibt die Nummer', t => {
  const u = umgebung(t);
  assert.equal(u.neu({}), 'q-w-901-1');
  assert.equal('gekuerzt' in leseAlleFragen(u.datei)[0], false);
});

test('berichtigen: Vermerk faellt nur fuer die neu geschriebenen Felder weg', t => {
  const u = umgebung(t);
  u.neu({ frage: SATZ.repeat(30), optionen: [{ label: 'Ja', beschreibung: SATZ.repeat(15) }, { label: 'Nein' }] });
  const berichtigen = (id, neu) => u.lauf('berichtigen', id, '--datei', u.json(neu), '--grund', 'gekürzt', '--von', 'Claude');
  berichtigen('q-w-901-1', { frage: 'Kurz und vollständig?' });
  assert.deepEqual(leseAlleFragen(u.datei)[1].gekuerzt, ['optionen']);
  berichtigen('q-w-901-2', { optionen: FRAGE.optionen });
  assert.equal('gekuerzt' in leseAlleFragen(u.datei)[2], false);
});

test('offen: Altfall an der Grenze ohne Satzschluss bekommt nur einen Hinweis, Daten bleiben', t => {
  const u = umgebung(t);
  const alt = (id, frage) => ({ id, werkbankId: null, ...FRAGE, frage, gestellt: '2026-12-20T08:00:00Z', antwort: null, uebernommen: null });
  fs.writeFileSync(u.datei, JSON.stringify({ fragen: [alt('q-chat-1', genau(600, '…')), alt('q-chat-2', genau(600)), alt('q-chat-3', 'Kurz ohne Schluss'), alt('q-chat-4', genau(600, ')'))] }));
  const vorher = fs.readFileSync(u.datei, 'utf8');
  assert.equal((u.lauf('offen').match(/möglicherweise abgeschnitten \(frage\)/g) || []).length, 1);
  assert.deepEqual(JSON.parse(u.lauf('offen', '--json')).map(f => f.hinweis), ['möglicherweise abgeschnitten (frage)', undefined, undefined, undefined]);
  assert.equal(fs.readFileSync(u.datei, 'utf8'), vorher);
  assert.deepEqual(moeglicherweiseAbgeschnitten({ titel: genau(160, 'x'), frage: 'Ja?', optionen: [{ label: 'Ja', beschreibung: genau(300, '…') }] }), ['titel', 'optionen[1].beschreibung']);
});
