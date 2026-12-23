// Angeklickte Antworten landen in der Entscheidungsliste. Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { eintraege } from './antworten-merken.mjs';
import { frageAnlegen, fragenUebersicht, leseFragen } from '../../operations/lib/werkbank-fragen.mjs';
import { main as entscheidungen } from '../../scripts/entscheidungen.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const gruppe = JSON.parse(fs.readFileSync(path.join(REPO, '.claude', 'settings.json'), 'utf8')).hooks.PostToolUse[0];
const FRAGE = { question: 'Welches Bild soll oben stehen?', header: 'Startbild', multiSelect: false, options: [{ label: 'Bild A' }, { label: 'Bild B' }] };
const eingabe = (answers, questions = [FRAGE]) => ({ tool_name: 'AskUserQuestion', tool_input: { questions }, tool_response: { questions, answers } });
const privat = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-antworten-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const hook = (input, dir) => spawnSync('sh', ['-c', gruppe.hooks[0].command], { cwd: REPO, input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: REPO, TP_PRIVAT_DIR: dir } });

test('Klick wird ueber den echten Hook-Befehl gespeichert und ist fuer andere Chats auffindbar', t => {
  const dir = privat(t), datei = path.join(dir, 'werkbank-fragen.json');
  assert.equal(gruppe.matcher, 'AskUserQuestion');
  const r = hook(JSON.stringify(eingabe({ [FRAGE.question]: 'Bild B' })), dir);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
  const z = []; entscheidungen(['suchen', 'Startbild'], { datei, aus: x => z.push(x), staende: () => [] });
  assert.match(z[0], /ENTSCHIEDEN .*Benutzer im Chat.*Startbild: Welches Bild/); assert.match(z[0], /-> Bild B/);
  assert.match(z[0], /nur für denselben Fall/);
});
test('eine offene Frage mit gleichem Wortlaut wird durch den Klick beantwortet', t => {
  const dir = privat(t), datei = path.join(dir, 'werkbank-fragen.json');
  frageAnlegen(datei, { ausChat: true, titel: 'Startbild', frage: FRAGE.question, optionen: FRAGE.options });
  hook(JSON.stringify(eingabe({ [FRAGE.question]: 'Bild A' })), dir);
  const l = leseFragen(datei);
  assert.equal(l.length, 1); assert.equal(l[0].antwort.label, 'Bild A');
});
test('gespeichert wird nur eine Entscheidung: keine Rueckfrage, nichts Leeres, keine Zugangsdaten', () => {
  const nur = a => eintraege(eingabe({ [FRAGE.question]: a })).map(e => e.entscheidung);
  assert.deepEqual(nur('nimm Bild A, aber heller'), ['nimm Bild A, aber heller']);
  assert.deepEqual(nur(['Bild A', 'Bild B']), ['Bild A, Bild B']);
  for (const a of ['Was empfiehlst du?', '', null, undefined, 'Passwort: geheim123', `shpat_${'a'.repeat(32)}`]) assert.deepEqual(nur(a), [], String(a));
  const mitFragezeichen = { ...FRAGE, options: [{ label: 'Noch unklar?' }, { label: 'Ja' }] };
  assert.equal(eintraege(eingabe({ [FRAGE.question]: 'Noch unklar?' }, [mitFragezeichen])).length, 1, 'angebotene Option zaehlt immer');
  assert.deepEqual(eintraege({ tool_name: 'AskUserQuestion', tool_response: 'abgelehnt' }), []);
  assert.deepEqual(eintraege({ ...eingabe({ [FRAGE.question]: 'Bild A' }), tool_name: 'Bash' }), []);
  const lang = { ...FRAGE, question: `${'Vorgeschichte '.repeat(80)}Welches Bild?` };
  const [e] = eintraege(eingabe({ [lang.question]: 'Bild A' }, [lang]));
  assert.ok(e.frage.length <= 600); assert.match(e.frage, /Welches Bild\?$/);
});
test('haelt nie einen Chat auf: kaputte Eingabe, kaputte Liste, fehlender privater Ordner', t => {
  const dir = privat(t), datei = path.join(dir, 'werkbank-fragen.json'), gut = JSON.stringify(eingabe({ [FRAGE.question]: 'Bild A' }));
  assert.equal(hook('kein json', dir).status, 0);
  fs.writeFileSync(datei, '{kaputt');
  const r = hook(gut, dir);
  assert.equal(r.status, 0); assert.match(r.stderr, /nicht in der Entscheidungsliste/); assert.equal(fs.readFileSync(datei, 'utf8'), '{kaputt');
  const weg = path.join(dir, 'gibt-es-nicht');
  assert.deepEqual([hook(gut, weg).status, fs.existsSync(weg)], [0, false]);
});
test('viele Klicks verdraengen im Control Center keine Antwort zur Werkbank', t => {
  const antwort = am => ({ label: 'Ja', von: 'Ina', am });
  const werkbank = { id: 'q-w-901-1', werkbankId: 'w-901', antwort: antwort('2026-12-01T08:00:00Z') };
  const klicks = Array.from({ length: 30 }, (_, i) => ({ id: `e-${i}`, werkbankId: null, quelle: 'klick', antwort: antwort(`2026-12-20T08:00:${10 + i}Z`) }));
  const { beantwortet } = fragenUebersicht([werkbank, ...klicks]);
  assert.equal(beantwortet.length, 11); assert.equal(beantwortet.at(-1).id, 'q-w-901-1');
});
