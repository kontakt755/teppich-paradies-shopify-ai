// Entscheidungsliste aller Chats. Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { main } from '../../scripts/entscheidungen.mjs';
import { entscheidungsZeile } from '../../scripts/dashboard-brief.mjs';
import { beantworteteFragen, entscheidungMerken, leseFragen, trefferAnteil } from '../lib/werkbank-fragen.mjs';

function umgebung(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-entscheidungen-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const datei = path.join(dir, 'werkbank-fragen.json');
  const lauf = (argv, staende = () => []) => { const z = []; main(argv, { datei, aus: x => z.push(x), staende }); return z.join('\n'); };
  const frage = inhalt => { const f = path.join(dir, 'frage.json'); fs.writeFileSync(f, JSON.stringify(inhalt)); return f; };
  return { dir, datei, lauf, frage };
}
const FRAGE = { titel: 'Terminmail zu #1345', frage: 'Soll die Terminmail raus?', optionen: [{ label: 'Ja' }, { label: 'Nein' }], empfehlung: 'Ja' };

test('eine gemerkte Entscheidung findet jeder andere Chat, auch mit Umlaut und anderer Wortwahl', t => {
  const u = umgebung(t);
  assert.match(u.lauf(['suchen', 'Rückgabe Läufer']), /Nichts gefunden/);
  assert.equal(u.lauf(['merken', '--thema', 'Rückgabe von Läufern', '--entscheidung', 'nur ungeschnitten', '--von', 'Ina']), 'e-1 gemerkt');
  assert.match(u.lauf(['suchen', 'rueckgabe laeufer']), /ENTSCHIEDEN .* \(Ina\) .*Rückgabe von Läufern\n {4}-> nur ungeschnitten/);
  assert.throws(() => u.lauf(['merken', '--thema', 'Thema', '--entscheidung', 'ja']), /von fehlt/);
});
test('Nummern muessen genau passen', () => {
  assert.equal(trefferAnteil('Terminmail zu #1345', '#1345'), 1);
  assert.equal(trefferAnteil('Terminmail zu #1345', 'Terminmail #134'), 0);
  assert.equal(trefferAnteil('Terminmail zu #1345', 'Terminmail #1346'), 0);
});
test('offene Frage aus einem Chat: sichtbar, nicht doppelt, per Antwort oder gemerkter Entscheidung geschlossen', t => {
  const u = umgebung(t), f = u.frage(FRAGE);
  assert.equal(u.lauf(['fragen', '--datei', f]), 'q-chat-1');
  assert.match(u.lauf(['fragen', '--datei', f]), /gab es schon/);
  assert.match(u.lauf(['suchen', '#1345']), /^OFFEN seit/);
  assert.equal(JSON.parse(u.lauf(['offen', '--json']))[0].optionen.length, 2);
  assert.throws(() => u.lauf(['antwort', 'q-chat-1', '--label', 'Ja']), /--von/);
  u.lauf(['antwort', 'q-chat-1', '--label', 'Ja', '--von', 'Ina']);
  assert.equal(u.lauf(['offen']), 'Keine offene Entscheidung.');
  assert.deepEqual(beantworteteFragen(leseFragen(u.datei)), [], 'der Werkbank-Lauf bekommt keine Chat-Fragen');
  assert.equal(u.lauf(['fragen', '--datei', f]), 'q-chat-2');
  u.lauf(['merken', '--thema', 'Terminmail', '--frage', FRAGE.frage, '--entscheidung', 'Nein', '--von', 'Ina']);
  const l = leseFragen(u.datei);
  assert.equal(l.length, 2); assert.equal(l[1].antwort.label, 'Nein');
});
test('Freigaben anderer Chats erscheinen als Auskunft', t => {
  const u = umgebung(t);
  const staende = () => [{ ziel: 'Heft drucken', aktualisiert: '2026-12-22T10:00:00Z', freigabe: ['Druck von 50 Heften'] }];
  assert.match(u.lauf(['suchen', 'Heft Druck'], staende), /FREIGABE in einem anderen Chat .*Heft drucken.*\n {4}-> Druck von 50 Heften/);
});
test('gleichzeitige Schreiber verlieren nichts, verwaiste Sperre blockiert nicht', async t => {
  const u = umgebung(t);
  const skript = path.resolve(import.meta.dirname, '../../scripts/entscheidungen.mjs');
  const env = { ...process.env, TP_PRIVAT_DIR: u.dir };
  const codes = await Promise.all(Array.from({ length: 6 }, (_, i) => new Promise(r => spawn(process.execPath, [skript, 'merken', '--thema', `Thema ${i}`, '--entscheidung', 'ja', '--von', 'Ina'], { env }).on('close', r))));
  assert.deepEqual(codes, [0, 0, 0, 0, 0, 0]);
  assert.equal(new Set(leseFragen(u.datei).map(f => f.id)).size, 6);
  const sperre = `${u.datei}.lock`; fs.writeFileSync(sperre, ''); fs.utimesSync(sperre, new Date(0), new Date(0));
  entscheidungMerken(u.datei, { thema: 'danach', entscheidung: 'ja', von: 'Ina' });
  assert.equal(leseFragen(u.datei).length, 7); assert.equal(fs.existsSync(sperre), false);
});
test('Sitzungsstart nennt nur die Zahl, ohne private Ablage nichts', t => {
  const u = umgebung(t);
  assert.deepEqual(entscheidungsZeile(u.datei), []);
  u.lauf(['fragen', '--datei', u.frage(FRAGE)]);
  const [z] = entscheidungsZeile(u.datei);
  assert.match(z, /1 offen/); assert.doesNotMatch(z, /1345|Terminmail/);
});
