// Angeklickte Antworten landen in der Entscheidungsliste. Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { auswerten } from './antworten-merken.mjs';
import { frageAnlegen, fragenUebersicht, leseFragen, sucheEntscheidungen } from '../../operations/lib/werkbank-fragen.mjs';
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
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', ''], 'ein normaler Klick kostet den Chat nichts');
  const z = []; entscheidungen(['suchen', 'Startbild'], { datei, aus: x => z.push(x), staende: () => [] });
  assert.match(z[0], /ENTSCHIEDEN .*Benutzer im Chat.*Startbild: Welches Bild/); assert.match(z[0], /-> Bild B/);
  assert.match(z[0], /nur für denselben Fall/);
});
test('gleicher Wortlaut beantwortet keine offene Frage; eintragen per id geht danach weiter', t => {
  const dir = privat(t), datei = path.join(dir, 'werkbank-fragen.json');
  frageAnlegen(datei, { werkbankId: 'w-901', titel: 'Anderes Thema', frage: FRAGE.question, optionen: FRAGE.options });
  frageAnlegen(datei, { ausChat: true, titel: 'Startbild', frage: FRAGE.question, optionen: FRAGE.options });
  const r = hook(JSON.stringify(eingabe({ [FRAGE.question]: 'Bild A' })), dir);
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /q-chat-1 .*noch offen/);
  assert.deepEqual(leseFragen(datei).map(f => [f.id, Boolean(f.antwort)]), [['q-w-901-1', false], ['q-chat-1', false], ['e-1', true]]);
  entscheidungen(['antwort', 'q-chat-1', '--label', 'Bild A', '--von', 'Ina'], { datei, aus: () => {} });
  assert.equal(leseFragen(datei)[1].antwort.von, 'Ina');
});
test('Suche: viele Klicks verdraengen die gemerkte Regel nicht, ein neuerer Klick steht aber vor ihr', () => {
  const e = (id, am, mehr) => ({ id, titel: 'Mail an Kunden', frage: 'Mail raus?', antwort: { label: 'Ja', von: 'Ina', am }, ...mehr });
  const ids = sucheEntscheidungen([e('e-1', '2026-12-01'), ...Array.from({ length: 9 }, (_, i) => e(`e-${i + 2}`, `2026-12-1${i}`, { quelle: 'klick' }))], 'Mail Kunden').map(f => f.id);
  assert.deepEqual(ids, ['e-10', 'e-9', 'e-8', 'e-7', 'e-6', 'e-1']);
});
const eine = (question, antwort) => auswerten(eingabe({ [question]: antwort }, [{ question, header: 'Thema', options: [{ label: 'Ja' }, { label: 'Nein' }] }]));
test('Erklaerung und Mehrfachwahl gehoeren zur Entscheidung; mit Notiz traegt der Chat ein', () => {
  const options = [{ label: 'A, gross', description: 'alle Preise lassen' }, { label: 'B' }, { label: 'A' }];
  const mit = (antwort, multiSelect, annotations) => { const x = eingabe({ [FRAGE.question]: antwort }, [{ ...FRAGE, options, multiSelect }]); x.tool_response.annotations = annotations; return auswerten(x).eintraege.map(e => e.entscheidung); };
  assert.deepEqual(mit('A, gross', false), ['A, gross (alle Preise lassen)']);
  assert.deepEqual(mit('A, gross, B', true), ['A, gross (alle Preise lassen); B']);
  assert.deepEqual(mit(['B', 'A'], true), ['B; A']);
  assert.deepEqual(mit('B', false, { [FRAGE.question]: { notes: 'Passwort ist Sommerregen' } }), []);
  assert.deepEqual(mit('B', false, { [FRAGE.question]: { notes: ' ' } }), ['B']);
  assert.deepEqual(mit('B, und noch etwas', true), []);
});
test('getippte Antworten speichert der Hook nicht, sagt es aber dem Chat, ohne den Text zu wiederholen', t => {
  const dir = privat(t);
  for (const a of ['Was empfiehlst du?', 'nimm A, aber heller', 'Passwort geheim123']) assert.deepEqual(eine('Welches?', a), { eintraege: [], ausgelassen: [{ thema: 'Thema', grund: 'getippt' }] });
  for (const a of ['', null, undefined, []]) assert.deepEqual(eine('Welches?', a), { eintraege: [], ausgelassen: [] });
  const r = hook(JSON.stringify(eingabe({ [FRAGE.question]: 'Passwort geheim123' })), dir);
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /Getippte Antwort oder Notiz zu „Startbild“/); assert.doesNotMatch(r.stdout, /geheim123/);
  assert.equal(fs.existsSync(path.join(dir, 'werkbank-fragen.json')), false);
  assert.deepEqual(auswerten({ tool_name: 'AskUserQuestion', tool_response: 'abgelehnt' }).eintraege, []);
  assert.deepEqual(auswerten({ ...eingabe({ [FRAGE.question]: 'Bild A' }), tool_name: 'Bash' }).eintraege, []);
});
test('Fragen mit Kunden- oder Zugangsdaten bleiben draussen, gewoehnliche Zahlen nicht', () => {
  for (const q of ['Mail an probe@example.invalid?', 'Anrufen unter 0170 0000000?', 'Anrufen unter +49 170 0000000?', 'IBAN DE00 0000 0000 0000 0000 00 eintragen?',
    'Lieferung an Musterweg 1?', 'Lieferung an Berliner Straße 12?', 'Lieferung an Bernauer Str. 12?', 'Hallo Frau Muster, senden?', 'Mail an Frau A. Muster?', 'Mail an Herrn von Muster?', 'Mail an Fam. Muster?',
    'Kundin Erika Muster anrufen?', 'Paket nach Am Markt 5?', 'Versand nach 00000 Musterort?', 'Anrufen unter 0170.1234567?',
    'Passwort geheim123 eintragen?', 'Zugangscode 4711 verwenden?', 'PIN: 1234 richtig?', `Schlüssel shpat_${'a'.repeat(32)} nehmen?`]) {
    assert.deepEqual(eine(q, 'Ja').ausgelassen.map(x => x.grund), ['vertraulich'], q);
  }
  for (const q of ['Terminmail zu #1345 senden?', 'PR 3446 am 23.12.2026 mergen?', 'Horizon-Migration am 04.01.2027 starten?', 'Budget auf 15000 Euro setzen?', 'Alle 12000 Produkte umstellen?',
    'Preis von 1.299,00 € auf 1.199,00 €?', 'Anmeldung mit Passwort oder mit Link?', 'Mach es in Claude Code oder Codex?', 'Maß 200 x 300 cm in 2 Wochen?']) {
    assert.equal(eine(q, 'Ja').eintraege.length, 1, q);
  }
  const wahl = label => auswerten(eingabe({ [FRAGE.question]: label }, [{ ...FRAGE, options: [{ label }, { label: 'Ja' }] }]));
  for (const l of ['Später', 'Später entscheiden', 'Weiß nicht', 'Erst erklären', 'Noch offen']) assert.deepEqual(wahl(l).ausgelassen.map(x => x.grund), ['aufschub'], l);
  for (const l of ['Warten bis nach Weihnachten', 'Noch nicht live stellen', 'Später im Januar bauen', 'So lassen']) assert.equal(wahl(l).eintraege.length, 1, l);
  const [e] = eine(`${'Vorgeschichte '.repeat(80)}Welches Bild?`, 'Ja').eintraege;
  assert.ok(e.frage.length <= 600); assert.match(e.frage, /Welches Bild\?$/);
});
test('haelt nie einen Chat auf: kaputte Eingabe, kaputte Liste, fehlender privater Ordner', t => {
  const dir = privat(t), datei = path.join(dir, 'werkbank-fragen.json'), gut = JSON.stringify(eingabe({ [FRAGE.question]: 'Bild A' }));
  assert.equal(hook('kein json', dir).status, 0);
  fs.writeFileSync(datei, '{kaputt');
  const r = hook(gut, dir);
  assert.equal(r.status, 0); assert.match(JSON.parse(r.stdout).systemMessage, /nicht vollständig in der Entscheidungsliste gespeichert: .*beschädigt/); assert.equal(fs.readFileSync(datei, 'utf8'), '{kaputt');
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
