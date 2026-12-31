// Tests fuer scripts/ki-bruecke.mjs (Warteschlange Codex -> Claude als Mac-Dienst).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  pruefeAuftrag, argvFuer, warteschlange, warteschlangeSichern, durchlauf, rueckmelden, verwaisteAnnahmen, auftragAusArgumenten, MAX_BYTES, lebenszeichen,
} from '../../scripts/ki-bruecke.mjs';
import { schreiben, ergebnisPfad } from '../../scripts/ki-auftraege.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ki-bruecke-'));
const ID = 'a20261214120000-abcd';

test('pruefeAuftrag: nur das feste Schema, nichts Freies', () => {
  assert.doesNotThrow(() => pruefeAuftrag({ art: 'frage', text: 'Hallo' }));
  assert.doesNotThrow(() => pruefeAuftrag({ art: 'umsetzen', thema: 'x1', text: 'Mach es', modell: 'sonnet', aufwand: 'low' }));
  assert.doesNotThrow(() => pruefeAuftrag({ art: 'review', pr: 12 }));
  assert.doesNotThrow(() => pruefeAuftrag({ art: 'status', auftrag: ID }));
  for (const schlecht of [
    null, [], 'x', { art: 'shell', text: 'ls' }, { art: 'frage' }, { art: 'frage', text: 'x', befehl: 'rm -rf /' },
    { art: 'umsetzen', thema: '../x', text: 'x' }, { art: 'umsetzen', thema: 'x1' }, { art: 'review', pr: '12' }, { art: 'review', pr: -1 },
    { art: 'frage', text: 'x', modell: 'gpt' }, { art: 'frage', text: 'x', aufwand: 'max' }, { art: 'frage', text: 'x', faden: 'A B' },
    { art: 'abbrechen', auftrag: '../etc' }, { art: 'frage', text: 'x'.repeat(20001) }, { art: 'frage', text: 'a\u0000b' }, { art: 'frage', text: 'x', weiter: 'ja' },
  ]) assert.throws(() => pruefeAuftrag(schlecht), undefined, JSON.stringify(schlecht)?.slice(0, 60));
});

test('argvFuer: feste Argumente, Text nie als Argument, immer von codex und im Hintergrund', () => {
  assert.deepEqual(argvFuer({ art: 'frage', text: '--evil' }), ['claude', '--von', 'codex', '--hintergrund']);
  assert.deepEqual(argvFuer({ art: 'frage', text: 'x', weiter: true, faden: 'f1', modell: 'opus' }), ['weiter', 'claude', '--faden', 'f1', '--modell', 'opus', '--von', 'codex', '--hintergrund']);
  assert.deepEqual(argvFuer({ art: 'umsetzen', thema: 'x1', text: 'x', aufwand: 'low' }), ['umsetzen', 'x1', '--durch', 'claude', '--aufwand', 'low', '--von', 'codex', '--hintergrund']);
  assert.deepEqual(argvFuer({ art: 'review', pr: 7 }), ['review', '7', '--durch', 'claude', '--von', 'codex', '--hintergrund']);
  assert.deepEqual(argvFuer({ art: 'abbrechen', auftrag: ID }), ['abbrechen', ID]);
});

test('auftragAusArgumenten: Kommandozeile -> Schema', () => {
  const alt = process.env.TP_KI_TIEFE; // der Test gilt auch in KI-Sitzungen (Tiefe >= 1)
  delete process.env.TP_KI_TIEFE;
  try {
  assert.deepEqual(auftragAusArgumenten(['frage', 'Wie', 'geht', 'das?'], { faden: 'f1' }), { art: 'frage', text: 'Wie geht das?', faden: 'f1' });
  assert.deepEqual(auftragAusArgumenten(['umsetzen', 'x1', 'Mach', 'es'], {}), { art: 'umsetzen', thema: 'x1', text: 'Mach es' });
  assert.deepEqual(auftragAusArgumenten(['review', '5'], {}), { art: 'review', pr: 5 });
  assert.throws(() => auftragAusArgumenten(['review', 'x'], {}), /pr muss/);
  } finally { if (alt !== undefined) process.env.TP_KI_TIEFE = alt; }
});

test('Warteschlange: privater Ordner wird angelegt, ein offener abgewiesen', () => {
  const dir = path.join(tmp(), 'q');
  warteschlangeSichern(dir);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  fs.chmodSync(dir, 0o755);
  assert.throws(() => warteschlangeSichern(dir), /privater Ordner/);
  assert.match(warteschlange({}, 501), /tp-ki-bruecke-501$/);
  assert.equal(warteschlange({ TP_KI_BRUECKE_DIR: '/x' }), '/x');
});

test('durchlauf: ein weggeraeumter Ordner wird neu angelegt, ein offener weiter abgewiesen', () => {
  const t = tmp();
  const dir = path.join(t, 'q'); warteschlangeSichern(dir);
  const register = path.join(t, 'reg'); fs.mkdirSync(register);
  fs.rmdirSync(dir);
  durchlauf(dir, { wurzel: t, register });
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  fs.chmodSync(dir, 0o755);
  assert.throws(() => durchlauf(dir, { wurzel: t, register }), /privater Ordner/);
});

// Attrappe fuer ki-austausch.mjs: nimmt Argumente und stdin, gibt eine Auftrags-ID aus
function attrappe(ordner, { exit = 0, ausgabe = ID } = {}) {
  const f = path.join(ordner, 'attrappe.mjs');
  fs.writeFileSync(f, `import fs from 'node:fs';\nlet s='';process.stdin.on('data',d=>s+=d).on('end',()=>{fs.appendFileSync(${JSON.stringify(path.join(ordner, 'aufrufe.jsonl'))}, JSON.stringify({argv:process.argv.slice(2), stdin:s})+'\\n');${exit ? `console.error('abgelehnt: Tagesgrenze');process.exit(${exit});` : `console.log(${JSON.stringify(ausgabe)});`}});\n`);
  return f;
}

test('durchlauf: Auftrag annehmen, Antwort erst nach Ende des Auftrags', () => {
  const t = tmp();
  const dir = path.join(t, 'q'); warteschlangeSichern(dir);
  const register = path.join(t, 'reg'); fs.mkdirSync(register);
  const skript = attrappe(t);
  fs.writeFileSync(path.join(dir, 'job-1.auftrag'), JSON.stringify({ art: 'umsetzen', thema: 'x1', text: 'Mach es; rm -rf /' }), { mode: 0o600 });
  durchlauf(dir, { wurzel: t, register, skript });
  const aufruf = JSON.parse(fs.readFileSync(path.join(t, 'aufrufe.jsonl'), 'utf8').trim());
  assert.deepEqual(aufruf.argv, ['umsetzen', 'x1', '--durch', 'claude', '--von', 'codex', '--hintergrund']);
  assert.equal(aufruf.stdin, 'Mach es; rm -rf /', 'Text geht nur ueber stdin, nie in eine Shell');
  assert.ok(fs.existsSync(path.join(dir, 'job-1.zustand.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'job-1.antwort.json')), 'noch laeuft der Auftrag');
  // Auftrag endet
  schreiben(register, { id: ID, status: 'fertig', art: 'umsetzen', an: 'claude', von: 'codex', angelegt: new Date().toISOString(), kopie: '/k', branch: 'claude/x1', ergebnisDatei: null });
  fs.writeFileSync(ergebnisPfad(register, ID), 'Geaendert: a\n');
  rueckmelden(dir, register);
  const antwort = JSON.parse(fs.readFileSync(path.join(dir, 'job-1.antwort.json'), 'utf8'));
  assert.equal(antwort.status, 'fertig');
  assert.equal(antwort.exit, 0);
  assert.match(antwort.text, /Geaendert: a/);
  assert.equal(antwort.branch, 'claude/x1');
});

test('durchlauf: abgelehnte, doppelte, zu grosse und fremde Dateien fuehren nichts aus', () => {
  const t = tmp();
  const dir = path.join(t, 'q'); warteschlangeSichern(dir);
  const register = path.join(t, 'reg'); fs.mkdirSync(register);
  const skript = attrappe(t);
  fs.writeFileSync(path.join(dir, 'job-a.auftrag'), JSON.stringify({ art: 'shell', text: 'ls' }));
  fs.writeFileSync(path.join(dir, 'job-b.auftrag'), 'kein json');
  fs.writeFileSync(path.join(dir, 'job-c.auftrag'), JSON.stringify({ art: 'frage', text: 'x'.repeat(MAX_BYTES) }));
  fs.symlinkSync('/etc/hosts', path.join(dir, 'job-d.auftrag'));
  durchlauf(dir, { wurzel: t, register, skript });
  assert.ok(!fs.existsSync(path.join(t, 'aufrufe.jsonl')), 'kein einziger Aufruf');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'job-a.antwort.json'), 'utf8')).status, 'abgelehnt');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'job-b.antwort.json'), 'utf8')).status, 'abgelehnt');
  assert.ok(!fs.existsSync(path.join(dir, 'job-c.auftrag')) && !fs.existsSync(path.join(dir, 'job-d.auftrag')));
  // dieselbe Job-ID nach der Annahme ein zweites Mal: nie doppelt ausfuehren
  fs.writeFileSync(path.join(dir, 'job-e.auftrag'), JSON.stringify({ art: 'frage', text: 'eins' }));
  durchlauf(dir, { wurzel: t, register, skript });
  fs.writeFileSync(path.join(dir, 'job-e.auftrag'), JSON.stringify({ art: 'frage', text: 'zwei' }));
  durchlauf(dir, { wurzel: t, register, skript });
  assert.equal(fs.readFileSync(path.join(t, 'aufrufe.jsonl'), 'utf8').trim().split('\n').length, 1);
});

test('durchlauf: Ablehnung durch das Register (Tagesgrenze, Doppelbearbeitung) kommt als Antwort zurueck', () => {
  const t = tmp();
  const dir = path.join(t, 'q'); warteschlangeSichern(dir);
  const register = path.join(t, 'reg'); fs.mkdirSync(register);
  fs.writeFileSync(path.join(dir, 'job-f.auftrag'), JSON.stringify({ art: 'frage', text: 'x' }));
  durchlauf(dir, { wurzel: t, register, skript: attrappe(t, { exit: 4 }) });
  const a = JSON.parse(fs.readFileSync(path.join(dir, 'job-f.antwort.json'), 'utf8'));
  assert.equal(a.status, 'abgelehnt');
  assert.equal(a.exit, 4);
  assert.match(a.text, /Tagesgrenze/);
});

test('Tiefe reist mit: Schema nimmt 0-5, der Dienst reicht sie als TP_KI_TIEFE weiter', () => {
  assert.doesNotThrow(() => pruefeAuftrag({ art: 'frage', text: 'x', tiefe: 1 }));
  for (const t of [-1, 6, 1.5, '1']) assert.throws(() => pruefeAuftrag({ art: 'frage', text: 'x', tiefe: t }), /tiefe/);
  const alt = process.env.TP_KI_TIEFE;
  process.env.TP_KI_TIEFE = '1';
  try { assert.equal(auftragAusArgumenten(['frage', 'x'], {}).tiefe, 1); } finally { if (alt === undefined) delete process.env.TP_KI_TIEFE; else process.env.TP_KI_TIEFE = alt; }
  const t = tmp();
  const dir = path.join(t, 'q'); warteschlangeSichern(dir);
  const f = path.join(t, 'env.mjs');
  fs.writeFileSync(f, `import fs from 'node:fs';fs.writeFileSync(${JSON.stringify(path.join(t, 'tiefe.txt'))}, process.env.TP_KI_TIEFE);console.log('${ID}');`);
  fs.writeFileSync(path.join(dir, 'job-t.auftrag'), JSON.stringify({ art: 'frage', text: 'x', tiefe: 2 }));
  durchlauf(dir, { wurzel: t, register: path.join(t, 'reg'), skript: f });
  assert.equal(fs.readFileSync(path.join(t, 'tiefe.txt'), 'utf8'), '2');
});

test('verwaisteAnnahmen: Dienst starb nach der Annahme - der Aufrufer bekommt eine Antwort statt ewigem Warten', () => {
  const t = tmp();
  const dir = path.join(t, 'q'); warteschlangeSichern(dir);
  fs.writeFileSync(path.join(dir, 'job-x.angenommen.json'), '{}');
  const reg = path.join(t, 'reg'); fs.mkdirSync(reg);
  verwaisteAnnahmen(dir, reg);
  assert.ok(!fs.existsSync(path.join(dir, 'job-x.antwort.json')), 'frisch angenommen: noch nicht verwaist');
  verwaisteAnnahmen(dir, reg, Date.now() + 200000);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'job-x.antwort.json'), 'utf8')).status, 'unterbrochen');
  fs.writeFileSync(path.join(dir, 'job-y.angenommen.json'), '{}');
  fs.writeFileSync(path.join(dir, 'job-y.zustand.json'), '{}');
  verwaisteAnnahmen(dir, reg, Date.now() + 200000);
  assert.ok(!fs.existsSync(path.join(dir, 'job-y.antwort.json')), 'mit Zuordnung ist nichts verwaist');
  // Dienst starb nach dem Start, vor dem Schreiben der Zuordnung: das Register kennt die Job-ID
  fs.writeFileSync(path.join(dir, 'job-z.angenommen.json'), '{}');
  schreiben(reg, { id: ID, job: 'job-z', status: 'laeuft', art: 'umsetzen', an: 'claude', von: 'codex', angelegt: new Date().toISOString() });
  verwaisteAnnahmen(dir, reg, Date.now() + 200000);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'job-z.zustand.json'), 'utf8')).auftrag, ID);
  assert.ok(!fs.existsSync(path.join(dir, 'job-z.antwort.json')), 'Auftrag laeuft, die Antwort kommt mit dem Ende');
});

test('Lebenszeichen: ok ohne Fehler, sonst rot mit fester Art; Status-id ist bekannt', async () => {
  const { STATUS_DATEIEN } = await import('../../operations/lib/routinen.mjs');
  assert.ok(STATUS_DATEIEN.some(s => s.id === 'ki-bruecke' && s.label === 'net.teppich-paradies.ki-bruecke'));
  assert.deepEqual(lebenszeichen(null), { ok: true, art: null, meldung: 'bereit' });
  const rot = lebenszeichen(new Error('EACCES /tmp/geheim'));
  assert.equal(rot.ok, false);
  assert.equal(rot.art, 'durchlauf');
  assert.ok(!rot.meldung.includes('geheim'), 'kein freier Fehlertext im Status');
});
