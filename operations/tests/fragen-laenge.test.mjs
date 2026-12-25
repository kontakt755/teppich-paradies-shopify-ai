// Zu lange Fragentexte: Abbruch statt stillem Abschneiden, sichtbare Kuerzung im Werkbank-Lauf. Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main } from '../../scripts/entscheidungen.mjs';
import { main as werkbank } from '../../scripts/werkbank-frage.mjs';
import { lauf as hookLauf } from '../../.claude/hooks/antworten-merken.mjs';
import { frageBeantworten, leseAlleFragen, moeglicherweiseAbgeschnitten } from '../lib/werkbank-fragen.mjs';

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

test('Kuerzen: Datum ist kein Satzende, ohne Satzgrenze oder bei sehr fruehem Satzende am Wort', t => {
  const u = umgebung(t);
  u.neu({ frage: `${'wort '.repeat(115)}am 22.12. Danach ${'mehr '.repeat(30)}` });
  assert.match(leseAlleFragen(u.datei)[0].frage, /(wort|am|22\.12\.|Danach|mehr) \[…\]$/);
  assert.doesNotMatch(leseAlleFragen(u.datei)[0].frage, /22\.12\. \[…\]$/, 'nicht am Datum');
  u.neu({ frage: genau(700) });
  assert.equal(leseAlleFragen(u.datei)[1].frage.length, 600, 'ein einziges langes Wort');
  u.neu({ frage: `Kurz vorweg. ${'Wort '.repeat(150)}` });
  assert.ok(leseAlleFragen(u.datei)[2].frage.length > 580, 'nicht nur der erste kurze Satz');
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

test('fragen mit werkbankId kuerzt nicht, sondern bricht ab', t => {
  const u = umgebung(t);
  assert.throws(() => u.lauf('fragen', '--datei', u.json({ ...FRAGE, werkbankId: 'w-901', frage: SATZ.repeat(30) })), /frage hat 929 Zeichen/);
  assert.equal(fs.existsSync(u.datei), false);
  assert.equal(u.lauf('fragen', '--datei', u.json({ ...FRAGE, werkbankId: 'w-901' })), 'q-w-901-1');
});

const FREIGABE = `Freigegeben. ${SATZ.repeat(140)}Aber nur bis Regal 5.`;

test('merken und antwort: zu lange Entscheidung wird abgewiesen, die Einschraenkung am Ende faellt nie still weg', t => {
  const u = umgebung(t);
  u.lauf('fragen', '--datei', u.json(FRAGE));
  const alt = JSON.parse(fs.readFileSync(u.datei, 'utf8')); alt.fragen[0].freitextErlaubt = true;
  fs.writeFileSync(u.datei, JSON.stringify(alt));
  const vorher = fs.readFileSync(u.datei, 'utf8');
  assert.throws(() => u.lauf('merken', '--thema', 'Regal', '--entscheidung', FREIGABE, '--von', 'Ina'), new RegExp(`entscheidung hat ${FREIGABE.length} Zeichen, erlaubt sind 4000`));
  assert.throws(() => u.lauf('merken', '--thema', genau(161), '--entscheidung', 'ja', '--von', 'Ina'), /thema hat 161 Zeichen, erlaubt sind 160/);
  assert.throws(() => u.lauf('merken', '--thema', 'Regal', '--frage', genau(601), '--entscheidung', 'ja', '--von', 'Ina'), /frage hat 601 Zeichen, erlaubt sind 600/);
  assert.throws(() => u.lauf('antwort', 'q-chat-1', '--label', 'Ja', '--freitext', FREIGABE, '--von', 'Ina'), new RegExp(`freitext hat ${FREIGABE.length} Zeichen, erlaubt sind 4000`));
  assert.equal(fs.readFileSync(u.datei, 'utf8'), vorher, 'nichts gespeichert, Frage bleibt offen');
  // Ein Formular schickt Umbrueche als zwei Zeichen, gezaehlt wird wie im Eingabefeld.
  frageBeantworten(u.datei, { id: 'q-chat-1', label: 'Ja', freitext: genau(4000).replace('xxx', 'x\r\nx') });
  u.lauf('merken', '--thema', 'Regal', '--entscheidung', genau(4000), '--von', 'Ina');
  assert.deepEqual(leseAlleFragen(u.datei).map(f => f.antwort.freitext.length), [4000, 4000], 'genau an der Grenze');
});

test('Hook fuer Klicks: zu lange Entscheidung wird gemeldet, langes Thema sichtbar gekuerzt', t => {
  const u = umgebung(t);
  const klick = (question, description) => hookLauf(JSON.stringify({ tool_name: 'AskUserQuestion', tool_response: { questions: [{ question, options: [{ label: 'Ja', description }] }], answers: { [question]: 'Ja' } } }), { datei: u.datei });
  assert.equal(klick('Tisch bauen?', 'Erklärung '.repeat(140)).fehler, null, 'ein Klick mit 1.400 Zeichen wird ganz gespeichert');
  assert.ok(leseAlleFragen(u.datei)[0].antwort.freitext.length > 1400);
  fs.rmSync(u.datei);
  assert.match(klick('Regal bauen?', FREIGABE).fehler, /entscheidung hat \d+ Zeichen/);
  assert.equal(fs.existsSync(u.datei), false);
  assert.equal(klick(SATZ.repeat(8), 'kurz').fehler, null);
  assert.match(leseAlleFragen(u.datei)[0].titel, / \[…\]$/);
});

test('zwei lange Fragen mit gleichem Anfang sind zwei Fragen, dieselbe bleibt eine', t => {
  const u = umgebung(t);
  const [a, b] = ['Regal', 'Tisch'].map(w => `${SATZ.repeat(12)}Und dann ${`${w} `.repeat(60)}?`);
  assert.match(u.neu({ frage: a }), /^q-w-901-1\n/);
  assert.match(u.neu({ frage: b }), /^q-w-901-2\n/);
  assert.equal(leseAlleFragen(u.datei)[0].frage, leseAlleFragen(u.datei)[1].frage, 'gekuerzt gleich');
  assert.match(u.neu({ frage: b }), /^q-w-901-2 \(gab es schon/);
});

test('merken --frage mit dem vollen Text schliesst die gekuerzte Werkbank-Frage', t => {
  const u = umgebung(t);
  const voll = SATZ.repeat(30);
  u.neu({ frage: voll });
  assert.equal(u.lauf('merken', '--thema', 'Test', '--frage', voll, '--entscheidung', 'Ja', '--von', 'Ina'), 'q-w-901-1 gemerkt');
  assert.equal(leseAlleFragen(u.datei).length, 1);
});

test('zu lange Labels: auch der Werkbank-Lauf bricht mit Meldung ab, keine Bedingung faellt weg', t => {
  const u = umgebung(t);
  const label = ende => `Ja, alle Punkte aus der Liste wie besprochen umsetzen. Ausnahme ist der Punkt ${ende}`;
  assert.throws(() => u.neu({ frage: SATZ.repeat(30), optionen: [{ label: label('drei') }, { label: label('vier') }], empfehlung: label('drei') }),
    /optionen\[1\]\.label hat 8\d Zeichen, erlaubt sind 80; optionen\[2\]\.label.*Label höchstens 80 Zeichen\. Kürzer formulieren und erneut aufrufen; den Werkbank-Eintrag erst auf ‚wartet‘ setzen, wenn eine q-Nummer ausgegeben wurde\.$/);
  assert.throws(() => u.lauf('fragen', '--datei', u.json({ ...FRAGE, optionen: [{ label: label('drei') }, { label: 'Nein' }], empfehlung: 'Nein' })), /Bitte kürzer fassen\.$/, 'der Rat gilt nur dem Werkbank-Lauf');
  assert.equal(fs.existsSync(u.datei), false);
});

test('berichtigen mit allen Feldern: der Vermerk bleibt, solange der Text gekuerzt ist', t => {
  const u = umgebung(t);
  u.neu({ frage: SATZ.repeat(30) });
  const { titel, frage, optionen, empfehlung } = leseAlleFragen(u.datei)[0];
  u.lauf('berichtigen', 'q-w-901-1', '--datei', u.json({ titel: `${titel} neu`, frage, optionen, empfehlung }), '--grund', 'Titel', '--von', 'Claude');
  const f = leseAlleFragen(u.datei)[1];
  assert.deepEqual(f.gekuerzt, ['frage']);
  assert.ok(f.frageSumme, 'voller Text bleibt erkennbar');
  u.lauf('berichtigen', 'q-w-901-2', '--datei', u.json({ frage: 'Kurz und vollständig?' }), '--grund', 'Text', '--von', 'Claude');
  const neu = leseAlleFragen(u.datei)[2];
  assert.equal('frageSumme' in neu || 'gekuerzt' in neu, false);
});
