// Nur erfundene Ausgaben und temporaere Ordner; das echte Aufraeum-Skript wird nie gestartet.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, wertAus, zusammenfassung, grundKurz } from '../scripts/worktrees-aufraeumen-dienst.mjs';
import { liesStatus, routinenStand, STATUS_DATEIEN } from '../lib/routinen.mjs';

const AUSGABE = `Entfernt: 3
  - ~/repo/.claude/worktrees/a  claude/a
  - ~/repo/.claude/worktrees/b  claude/b
  - ~/repo/.claude/worktrees/c  (losgeloest 1234abcd)
Bleibt: 5
  = ~/repo/.claude/worktrees/d  claude/d  [Arbeit nicht in origin/main]
  = ~/repo/.claude/worktrees/e  claude/e  [Arbeit nicht in origin/main]
  = ~/repo/.claude/worktrees/f  claude/f  [2 geaenderte/unversionierte Dateien]
  = ~/tp-dashboard  dashboard-betrieb  [Betriebs-Checkout (ein LaunchAgent verweist hinein)]
`;
const privatOrdner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-wt-dienst-'));
const JETZT = new Date('2026-12-06T03:30:00Z');

test('wertAus: entfernt, uebrig, uebersprungen und Gruende ohne Zahlen und Pfade', () => {
  const w = wertAus(AUSGABE);
  assert.deepEqual(w, { entfernt: 3, uebrig: 5, uebersprungen: 4, fehlgeschlagen: 0, grund: {
    'Arbeit nicht in origin/main': 2, 'geaenderte/unversionierte Dateien': 1, 'Betriebs-Checkout (ein LaunchAgent verweist hinein)': 1,
  } });
  assert.match(zusammenfassung(w), /^3 entfernt, 5 übrig, davon 4 übersprungen mit Grund \(2× Arbeit nicht in origin\/main/);
  assert.equal(grundKurz('ignorierte Dateien, die nicht neu erzeugbar sind: a, b'), 'ignorierte Dateien, die nicht neu erzeugbar sind');
});

test('wertAus: Probelauf-Kopf, entfernte Kopien mit Fehler und unlesbare Ausgabe', () => {
  assert.equal(wertAus('Wuerde entfernen: 0\nBleibt: 1\n').uebrig, 1);
  const fehl = wertAus('Entfernt: 2\n  - ~/a  x\n  ! ~/b  y: gesperrt\nBleibt: 0\n');
  assert.equal(fehl.entfernt, 1);
  assert.equal(fehl.fehlgeschlagen, 1);
  assert.equal(fehl.uebrig, 1, 'nicht entfernbare Kopie zaehlt zu uebrig');
  assert.equal(wertAus('irgendwas'), null);
  assert.equal(wertAus(''), null);
});

test('main: Erfolg schreibt Log und Status mit Zahlen, meldet nichts', async () => {
  const privat = privatOrdner();
  const aus = []; const gemeldet = []; const aufrufe = [];
  const code = await main([], { env: { TP_PRIVAT_DIR: privat }, jetzt: JETZT, aus: t => aus.push(t), fehler: () => {}, melde: (...a) => gemeldet.push(a),
    lauf: trocken => { aufrufe.push(trocken); return { code: 0, stdout: AUSGABE, stderr: '' }; } });
  assert.equal(code, 0);
  assert.deepEqual(aufrufe, [false], 'ohne --trocken wird mit --entfernen gelaufen');
  assert.match(aus.at(-1), /Arbeitskopien aufräumen: 3 entfernt, 5 übrig, davon 4 übersprungen/);
  const s = liesStatus(privat, 'worktrees-aufraeumen');
  assert.equal(s.ok, true);
  assert.match(s.meldung, /^3 entfernt, 5 übrig/);
  assert.equal(s.letzterErfolg, JETZT.toISOString());
  assert.deepEqual(gemeldet, []);
});

test('main: Fehlschlag des Skripts und nicht entfernbare Kopie setzen den Status auf gestoert, nur der erste Fehler meldet', async () => {
  const privat = privatOrdner();
  const gemeldet = [];
  const deps = lauf => ({ env: { TP_PRIVAT_DIR: privat }, jetzt: JETZT, aus: () => {}, fehler: () => {}, melde: (...a) => gemeldet.push(a), lauf });
  assert.equal(await main([], deps(() => ({ code: 1, stdout: '', stderr: 'fatal: kein Repository' }))), 1);
  let s = liesStatus(privat, 'worktrees-aufraeumen');
  assert.equal(s.ok, false);
  assert.equal(s.art, 'lauf');
  assert.match(s.meldung, /Exit 1/);
  assert.equal(await main([], deps(() => ({ code: 1, stdout: '', stderr: 'fatal' }))), 1);
  assert.equal(gemeldet.length, 1, 'gleiche Stoerung meldet nicht zweimal');
  assert.equal(await main([], deps(() => ({ code: 0, stdout: 'Entfernt: 1\n  ! ~/b  y: gesperrt\nBleibt: 0\n', stderr: '' }))), 1);
  s = liesStatus(privat, 'worktrees-aufraeumen');
  assert.equal(s.art, 'entfernen');
  assert.match(s.meldung, /1 nicht entfernbar/);
  assert.equal(await main([], deps(() => ({ code: 0, stdout: 'Unsinn', stderr: '' }))), 1);
  assert.match(liesStatus(privat, 'worktrees-aufraeumen').meldung, /keine lesbare Ausgabe/);
});

test('main: --trocken ruft ohne --entfernen auf und schreibt keinen Status; falsche Option ist Exit 2', async () => {
  const privat = privatOrdner();
  const aufrufe = [];
  const deps = { env: { TP_PRIVAT_DIR: privat }, jetzt: JETZT, aus: () => {}, fehler: () => {}, lauf: t => { aufrufe.push(t); return { code: 0, stdout: 'Wuerde entfernen: 0\nBleibt: 2\n', stderr: '' }; } };
  assert.equal(await main(['--trocken'], deps), 0);
  assert.deepEqual(aufrufe, [true]);
  assert.deepEqual(liesStatus(privat, 'worktrees-aufraeumen'), {});
  assert.equal(await main(['--entfernen'], deps), 2);
});

test('Dienst: in der Statusliste, Plist-Vorlage und Einrichtungsskript passen zusammen', () => {
  const def = STATUS_DATEIEN.find(d => d.id === 'worktrees-aufraeumen');
  assert.equal(def.label, 'net.teppich-paradies.worktrees-aufraeumen');
  assert.equal(def.stummNachMin, 11_520);
  const wurzel = fileURLToPath(new URL('../..', import.meta.url));
  const vorlage = fs.readFileSync(path.join(wurzel, `operations/launchagents/${def.label}.plist.vorlage`), 'utf8');
  assert.match(vorlage, /<key>Weekday<\/key><integer>0<\/integer><key>Hour<\/key><integer>4<\/integer><key>Minute<\/key><integer>30<\/integer>/);
  assert.match(vorlage, /worktrees-aufraeumen-dienst\.mjs/);
  assert.match(vorlage, /teppich-paradies-worktrees-aufraeumen\.log/);
  const skript = fs.readFileSync(path.join(wurzel, 'operations/scripts/dienste-einrichten.sh'), 'utf8');
  assert.match(skript, /"\$1" != "--worktrees-aufraeumen"/);
  assert.match(skript, /\[\[ "\$\{1:-\}" == "--worktrees-aufraeumen" \]\]/);
});

test('Stand der Routine: eingerichtet und gestoert erscheint in routinenStand, nicht eingerichtet nicht', () => {
  const privat = privatOrdner();
  const agents = privatOrdner();
  assert.deepEqual(routinenStand(privat, { jetzt: JETZT, agentsDir: agents }).filter(r => r.id === 'worktrees-aufraeumen'), []);
  const plist = path.join(agents, 'net.teppich-paradies.worktrees-aufraeumen.plist');
  fs.writeFileSync(plist, '<plist/>');
  // Einrichtung fest auf JETZT: mit dem echten Dateidatum lag sie ab 2026-12-07
  // nach dem geprueften Zeitpunkt (JETZT + 9 Tage), der Test kippte mit dem Kalender.
  fs.utimesSync(plist, JETZT, JETZT);
  const r = routinenStand(privat, { jetzt: new Date(JETZT.getTime() + 9 * 86_400_000), agentsDir: agents }).find(x => x.id === 'worktrees-aufraeumen');
  assert.equal(r.stumm, true, '9 Tage ohne Lauf nach der Einrichtung gelten als Ausfall');
});
