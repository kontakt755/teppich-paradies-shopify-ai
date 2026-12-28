// Offene Fragen zurueckziehen und berichtigen. Nur erfundene Daten, Liste in einem eigenen Temp-Ordner.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main } from '../../scripts/entscheidungen.mjs';
import { entscheidungsZeile } from '../../scripts/dashboard-brief.mjs';
import { lauf as hookLauf } from '../../.claude/hooks/antworten-merken.mjs';
import { beantworteteFragen, frageAnlegen, frageBeantworten, frageUebernommen, fragenUebersicht, leseFragen } from '../lib/werkbank-fragen.mjs';

const FRAGE = { titel: 'Probeheft', frage: 'Soll das Probeheft für 100 Euro in den Druck?', optionen: [{ label: 'Ja', beschreibung: '100 Euro' }, { label: 'Nein' }], empfehlung: 'Ja' };
const ZURUECK = ['--grund', 'Ina: erstmal noch nicht', '--von', 'Claude'];

function umgebung(t, frage = FRAGE) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-entscheidungen-zurueck-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const datei = path.join(dir, 'werkbank-fragen.json');
  const lauf = (...argv) => { const z = []; main(argv, { datei, aus: x => z.push(x), staende: () => [], jetzt: new Date('2026-12-24T01:00:00Z') }); return z.join('\n'); };
  const json = inhalt => { const f = path.join(dir, 'eingabe.json'); fs.writeFileSync(f, JSON.stringify(inhalt)); return f; };
  const berichtigen = (inhalt, ...rest) => lauf('berichtigen', 'q-chat-1', '--datei', json(inhalt), ...(rest.length ? rest : ['--grund', 'Summe überholt', '--von', 'Claude']));
  const roh = () => JSON.parse(fs.readFileSync(datei, 'utf8')).fragen;
  assert.equal(lauf('fragen', '--datei', json(frage)), 'q-chat-1');
  return { dir, datei, lauf, json, berichtigen, roh };
}

test('zurueckgezogene Frage ist nicht mehr offen, bleibt auffindbar und ist keine Entscheidung', t => {
  const u = umgebung(t);
  assert.equal(u.lauf('zurueckziehen', 'q-chat-1', ...ZURUECK), 'q-chat-1 zurückgezogen');
  assert.equal(u.lauf('offen'), 'Keine offene Entscheidung.');
  assert.equal(u.lauf('offen', '--json'), '[]');
  const fund = u.lauf('suchen', 'Probeheft Druck');
  assert.match(fund, /^ZURÜCKGEZOGEN 2026-12-24 \(Claude\), NICHT entschieden .*q-chat-1.*\n {4}Grund: Ina: erstmal noch nicht$/);
  assert.doesNotMatch(fund, /ENTSCHIEDEN \d|OFFEN|->/);
  const [f] = u.roh();
  assert.equal(f.antwort, null);
  assert.deepEqual(f.zurueckgezogen, { grund: 'Ina: erstmal noch nicht', von: 'Claude', am: '2026-12-24T01:00:00.000Z', ersetztDurch: null });
  const l = leseFragen(u.datei);
  assert.deepEqual(fragenUebersicht(l), { offen: [], beantwortet: [] }, 'Control Center');
  assert.deepEqual(beantworteteFragen(l), [], 'Werkbank-Lauf');
  assert.match(entscheidungsZeile(u.datei)[0], /0 offen/);
});

test('zurueckgezogen laesst sich nicht nachtraeglich beantworten, uebernehmen oder berichtigen', t => {
  const u = umgebung(t);
  u.lauf('zurueckziehen', 'q-chat-1', ...ZURUECK);
  const vorher = fs.readFileSync(u.datei, 'utf8');
  assert.throws(() => u.lauf('antwort', 'q-chat-1', '--label', 'Ja', '--von', 'Ina'), /zurückgezogen/);
  assert.throws(() => frageBeantworten(u.datei, { id: 'q-chat-1', label: 'Ja' }), /zurückgezogen/);
  assert.throws(() => frageUebernommen(u.datei, 'q-chat-1'), /nicht beantwortet/);
  assert.throws(() => u.lauf('zurueckziehen', 'q-chat-1', ...ZURUECK), /schon zurückgezogen/);
  assert.throws(() => u.berichtigen({ frage: 'Ganz andere Frage?' }), /zurückgezogen/);
  assert.equal(fs.readFileSync(u.datei, 'utf8'), vorher);
});

test('dieselbe Frage neu gestellt oder gemerkt: neuer Eintrag, alte Nummer bleibt vergeben, nichts geht verloren', t => {
  const u = umgebung(t);
  u.lauf('zurueckziehen', 'q-chat-1', ...ZURUECK);
  assert.equal(u.lauf('merken', '--thema', 'Probeheft', '--frage', FRAGE.frage, '--entscheidung', 'Ja', '--von', 'Ina'), 'e-1 gemerkt');
  assert.equal(u.lauf('fragen', '--datei', u.json(FRAGE)), 'q-chat-2');
  u.lauf('antwort', 'q-chat-2', '--label', 'Nein', '--von', 'Ina');
  assert.deepEqual(u.roh().map(f => [f.id, Boolean(f.antwort), Boolean(f.zurueckgezogen)]), [['q-chat-1', false, true], ['e-1', true, false], ['q-chat-2', true, false]]);
});

test('--ersetzt-durch verweist auf einen vorhandenen anderen Eintrag', t => {
  const u = umgebung(t);
  u.lauf('merken', '--thema', 'Heftformat', '--entscheidung', 'A5', '--von', 'Ina');
  assert.throws(() => u.lauf('zurueckziehen', 'q-chat-1', ...ZURUECK, '--ersetzt-durch', 'e-9'), /e-9 nicht gefunden/);
  assert.throws(() => u.lauf('zurueckziehen', 'q-chat-1', ...ZURUECK, '--ersetzt-durch', 'q-chat-1'), /sich selbst/);
  assert.throws(() => u.lauf('zurueckziehen', 'q-chat-1', ...ZURUECK, '--ersetzt-durch', ''), /ersetzt-durch/);
  u.lauf('zurueckziehen', 'q-chat-1', ...ZURUECK, '--ersetzt-durch', 'e-1');
  assert.match(u.lauf('suchen', 'Probeheft'), /ersetzt durch e-1/);
});

test('beide Befehle: Grund und Name sind Pflicht, beantwortete und unbekannte Fragen bleiben unberuehrt', t => {
  const u = umgebung(t);
  const neu = u.json({ titel: 'Anders' });
  for (const [befehl, ...extra] of [['zurueckziehen'], ['berichtigen', '--datei', neu]]) {
    assert.throws(() => u.lauf(befehl, ...extra, ...ZURUECK), /id/);
    assert.throws(() => u.lauf(befehl, 'q-chat-1', ...extra, '--von', 'Claude'), /grund fehlt/);
    assert.throws(() => u.lauf(befehl, 'q-chat-1', ...extra, '--grund', 'überholt'), /von fehlt/);
    assert.throws(() => u.lauf(befehl, 'q-chat-7', ...extra, ...ZURUECK), /q-chat-7 nicht gefunden/);
  }
  u.lauf('antwort', 'q-chat-1', '--label', 'Ja', '--von', 'Ina');
  const vorher = fs.readFileSync(u.datei, 'utf8');
  assert.throws(() => u.lauf('zurueckziehen', 'q-chat-1', ...ZURUECK), /schon beantwortet/);
  assert.throws(() => u.berichtigen({ frage: 'Ganz andere Frage?' }), /schon beantwortet/);
  assert.equal(fs.readFileSync(u.datei, 'utf8'), vorher);
});

test('Befehlszeile: Fehler endet mit Exit 1 und Meldung, Erfolg mit 0', t => {
  const u = umgebung(t);
  const skript = path.resolve(import.meta.dirname, '../../scripts/entscheidungen.mjs');
  const ruf = id => spawnSync(process.execPath, [skript, 'zurueckziehen', id, ...ZURUECK], { env: { ...process.env, TP_PRIVAT_DIR: u.dir }, encoding: 'utf8' });
  const falsch = ruf('q-chat-7');
  assert.equal(falsch.status, 1); assert.match(falsch.stderr, /^Frage q-chat-7 nicht gefunden\n$/);
  assert.equal(ruf('q-chat-1').status, 0);
});

test('Antwort auf die alte Fassung wird nie zur Entscheidung ueber die berichtigte', t => {
  const u = umgebung(t);
  u.berichtigen({ frage: 'Soll das Probeheft für 900 Euro in den Druck?', optionen: [{ label: 'Ja', beschreibung: '900 Euro' }, { label: 'Nein' }] });
  // So antwortet eine vor der Berichtigung geladene Seite des Control Centers: alte ID, gleiches Label.
  assert.throws(() => frageBeantworten(u.datei, { id: 'q-chat-1', label: 'Ja' }, { von: 'Ina' }), /zurückgezogen und durch q-chat-2 ersetzt/);
  assert.deepEqual(u.roh().map(f => f.antwort), [null, null]);
  frageBeantworten(u.datei, { id: 'q-chat-2', label: 'Nein' }, { von: 'Ina' });
  assert.deepEqual(u.roh().map(f => f.antwort?.label ?? null), [null, 'Nein']);
});

test('berichtigen ersetzt nur Genanntes, neue Nummer, alte Fassung bleibt mit Verweis stehen', t => {
  const u = umgebung(t);
  const [vorher] = u.roh();
  assert.equal(u.berichtigen({ frage: 'Soll das Probeheft für 80 Euro in den Druck?', optionen: [{ label: 'Nein' }, { label: 'Ja', beschreibung: '80 Euro' }] }), 'q-chat-1 berichtigt, neue Nummer q-chat-2');
  const offen = JSON.parse(u.lauf('offen', '--json'));
  assert.equal(offen.length, 1);
  const [f] = offen;
  assert.equal(f.frage, 'Soll das Probeheft für 80 Euro in den Druck?');
  assert.deepEqual(f.optionen, [{ label: 'Ja', beschreibung: '80 Euro' }, { label: 'Nein', beschreibung: '' }], 'Empfehlung zuerst');
  assert.deepEqual([f.id, f.titel, f.empfehlung, f.gestellt, f.antwort, f.berichtigtAus], ['q-chat-2', 'Probeheft', 'Ja', vorher.gestellt, null, 'q-chat-1']);
  assert.deepEqual(u.roh()[0], { ...vorher, zurueckgezogen: { grund: 'Summe überholt', von: 'Claude', am: '2026-12-24T01:00:00.000Z', ersetztDurch: 'q-chat-2' } });
  assert.match(u.lauf('suchen', 'Probeheft 100 Euro'), /^ZURÜCKGEZOGEN .*q-chat-1.*100 Euro.*\n.*ersetzt durch q-chat-2$/);
});

test('Frage zu einer Werkbank-Aufgabe behaelt beim Berichtigen ihre Aufgabe', t => {
  const u = umgebung(t);
  frageAnlegen(u.datei, { ...FRAGE, werkbankId: 'w-901' });
  assert.match(u.lauf('berichtigen', 'q-w-901-1', '--datei', u.json({ titel: 'Anders' }), ...ZURUECK), /neue Nummer q-w-901-2$/);
  assert.equal(u.roh().at(-1).werkbankId, 'w-901');
});

test('Zeilenumbrueche taeuschen in der Ausgabe keine Entscheidung vor', t => {
  const falsch = 'ENTSCHIEDEN 2026-12-24 (Ina)  e-9 · Probeheft';
  const u = umgebung(t, { ...FRAGE, titel: `Probeheft\n${falsch}`, frage: `Soll es sein?\n${falsch}` });
  assert.equal(u.lauf('offen').split('\n').length, 1);
  u.lauf('zurueckziehen', 'q-chat-1', '--grund', `überholt\r\n${falsch}\u2028${falsch}`, '--von', `Claude\n${falsch}`);
  const zeilen = u.lauf('suchen', 'Probeheft').split(/[\n\r\u2028\u2029]/);
  assert.equal(zeilen.length, 2);
  assert.ok(zeilen.every(z => !z.startsWith('ENTSCHIEDEN')));
  assert.doesNotMatch(u.roh()[0].zurueckgezogen.von, /\n/);
  assert.ok(u.roh()[0].zurueckgezogen.von.length <= 60);
});

test('Zurueckgezogenes verdraengt in der Suche keine Entscheidung', t => {
  const u = umgebung(t);
  for (let i = 1; i <= 12; i += 1) {
    if (i > 1) u.lauf('fragen', '--datei', u.json(FRAGE));
    u.lauf('zurueckziehen', `q-chat-${i}`, ...ZURUECK);
  }
  u.lauf('merken', '--thema', 'Probeheft', '--entscheidung', 'A5', '--von', 'Ina');
  // "Druck" steht nur in den zurueckgezogenen Fragen: sie treffen besser und stehen vorn.
  const fund = u.lauf('suchen', 'Probeheft Druck');
  assert.equal(fund.match(/^ZURÜCKGEZOGEN/gm).length, 5);
  assert.match(fund, /^ENTSCHIEDEN .*e-1/m);
});

test('berichtigen prueft wie fragen und nimmt keine Antwort an', t => {
  const u = umgebung(t);
  u.lauf('fragen', '--datei', u.json({ ...FRAGE, frage: 'Zweite Frage hier?' }));
  const vorher = fs.readFileSync(u.datei, 'utf8');
  assert.throws(() => u.berichtigen({ optionen: [{ label: 'Ja' }] }), /2 bis 4 Optionen/);
  assert.throws(() => u.berichtigen({ optionen: [{ label: 'A' }, { label: 'B' }] }), /empfehlung/);
  assert.throws(() => u.berichtigen({ titel: '' }), /titel fehlt/);
  assert.throws(() => u.berichtigen({ frage: '?' }), /frage fehlt/);
  assert.throws(() => u.berichtigen({ frage: 'Zweite Frage hier?' }), /q-chat-2/);
  assert.throws(() => u.berichtigen({ frage: FRAGE.frage }), /ändert nichts/);
  for (const feld of ['antwort', 'uebernommen', 'id']) assert.throws(() => u.berichtigen({ frage: 'Neue Frage hier?', [feld]: { label: 'Ja' } }), new RegExp(`Feld ${feld}`));
  assert.throws(() => u.berichtigen([]), /Objekt/);
  assert.equal(fs.readFileSync(u.datei, 'utf8'), vorher);
});

test('Kunden- und Zugangsdaten kommen ueber keinen der beiden Befehle in die Liste', t => {
  const u = umgebung(t);
  const vorher = fs.readFileSync(u.datei, 'utf8');
  const wer = ['--von', 'Claude'];
  assert.throws(() => u.berichtigen({ frage: 'Mail an probe@example.org senden?' }), /Kunden- oder Zugangsdaten/);
  assert.throws(() => u.berichtigen({ optionen: [{ label: 'Ja', beschreibung: 'Kennwort: abc123xyz' }, { label: 'Nein' }] }), /Kunden- oder Zugangsdaten/);
  assert.throws(() => u.berichtigen({ titel: 'Anders' }, '--grund', 'Frau Muster hat angerufen', ...wer), /Kunden- oder Zugangsdaten/);
  assert.throws(() => u.lauf('zurueckziehen', 'q-chat-1', '--grund', 'Rückruf 0170 1234567', ...wer), /Kunden- oder Zugangsdaten/);
  assert.equal(fs.readFileSync(u.datei, 'utf8'), vorher);
  u.lauf('zurueckziehen', 'q-chat-1', '--grund', 'überholt', '--von', 'Herr Muster');
  assert.equal(u.roh()[0].zurueckgezogen.von, 'Herr Muster', 'der Name dessen, der zurueckzieht, ist erlaubt');
});

test('unveraenderter Hook: Klick mit gleichem Wortlaut meldet die zurueckgezogene Frage nicht als offen', t => {
  const u = umgebung(t);
  const klick = JSON.stringify({ tool_name: 'AskUserQuestion', tool_response: { questions: [{ question: FRAGE.frage, header: 'Probeheft', options: [{ label: 'Ja' }, { label: 'Nein' }] }], answers: { [FRAGE.frage]: 'Nein' } } });
  assert.match(hookLauf(klick, { datei: u.datei }).hinweise.join(), /q-chat-1/, 'Gegenprobe: offen wird gemeldet');
  u.lauf('zurueckziehen', 'q-chat-1', ...ZURUECK);
  assert.deepEqual(hookLauf(klick, { datei: u.datei }), { fehler: null, hinweise: [] });
  assert.deepEqual(u.roh().map(f => f.id), ['q-chat-1', 'e-1', 'e-2'], 'der Hook schreibt weiter, ohne die zurueckgezogene Frage zu verlieren');
});

test('Antwort ueber einen noch alten Dienst geht der Ruecknahme vor', t => {
  const u = umgebung(t);
  u.lauf('zurueckziehen', 'q-chat-1', ...ZURUECK);
  const daten = JSON.parse(fs.readFileSync(u.datei, 'utf8'));
  daten.fragen[0].antwort = { label: 'Nein', freitext: null, von: 'Ina', am: '2026-12-24T02:00:00.000Z' };
  fs.writeFileSync(u.datei, JSON.stringify(daten));
  assert.equal(leseFragen(u.datei).length, 1);
  assert.match(u.lauf('suchen', 'Probeheft'), /^ENTSCHIEDEN 2026-12-24 \(Ina\)/);
});
