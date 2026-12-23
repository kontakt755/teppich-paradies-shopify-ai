import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main, leseArgumente, statusAusLauf, letzteZeile } from '../scripts/dienst-status.mjs';
import { DIENST_HUELLEN, STATUS_DATEIEN, liesStatus, routinenStand } from '../lib/routinen.mjs';

const wurzel = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dienst-status-'));
const leise = { stdout: process.stdout.write, stderr: process.stderr.write };
async function still(fn) {
  process.stdout.write = () => true; process.stderr.write = () => true;
  try { return await fn(); } finally { process.stdout.write = leise.stdout; process.stderr.write = leise.stderr; }
}

test('Aufruf: id muss in STATUS_DATEIEN stehen, Befehl nach --, --ok mit Exit-Codes', () => {
  assert.match(leseArgumente(['dienst-sicherung']).fehler, /Aufruf/);
  assert.match(leseArgumente(['gibt-es-nicht', '--', 'true']).fehler, /Unbekannte Routine/);
  assert.match(leseArgumente(['dienst-sicherung', '--ok', 'x', '--', 'true']).fehler, /--ok/);
  assert.deepEqual(leseArgumente(['dienst-sicherung', '--ok', '0,2', '--', 'npm', 'run', '-s', 'x', '--', '--y']),
    { id: 'dienst-sicherung', ok: [0, 2], befehl: 'npm', argumente: ['run', '-s', 'x', '--', '--y'] });
});

test('Status aus dem Lauf: Exit 0 ist Erfolg, sonst Grund aus der letzten Fehlerzeile', () => {
  assert.deepEqual(statusAusLauf({ code: 0 }), { ok: true, exit: 0, art: null, meldung: '' });
  assert.deepEqual(statusAusLauf({ code: 2, fehlerRest: 'a\nIMAP: Zeitlimit (120 s)\n' }), { ok: false, exit: 2, art: 'exit', meldung: 'Exit 2: IMAP: Zeitlimit (120 s)' });
  assert.equal(statusAusLauf({ code: 1, ausgabeRest: 'nur stdout' }).meldung, 'Exit 1: nur stdout');
  assert.equal(statusAusLauf({ code: 2 }, [0, 2]).ok, true);
  assert.equal(statusAusLauf({ signal: 'SIGKILL' }).art, 'signal');
  assert.equal(statusAusLauf({ startFehler: 'spawn x ENOENT' }).exit, 127);
  assert.equal(letzteZeile('x'.repeat(500)).length, 200);
});

test('echter Lauf: Exit-Code bleibt, Status wird geschrieben, Erfolg rueckt letzterErfolg nach', async () => {
  const privat = tmp();
  const ok = await still(() => main(['dienst-sicherung', '--', process.execPath, '-e', 'console.log("fertig")'], { privat }));
  assert.equal(ok, 0);
  const s1 = liesStatus(privat, 'dienst-sicherung');
  assert.equal(s1.ok, true);
  assert.ok(s1.letzterErfolg);
  const fehler = await still(() => main(['dienst-sicherung', '--', process.execPath, '-e', 'console.error("Platte voll"); process.exit(3)'], { privat }));
  assert.equal(fehler, 3);
  const s2 = liesStatus(privat, 'dienst-sicherung');
  assert.deepEqual([s2.ok, s2.exit, s2.meldung, s2.letzterErfolg], [false, 3, 'Exit 3: Platte voll', s1.letzterErfolg]);
  assert.ok(fs.existsSync(path.join(privat, 'routinen', 'dienste', 'sicherung.json')));
});

test('nicht startbarer Befehl: Exit 127 und Status gestoert; Schreibfehler aendert den Exit-Code nicht', async () => {
  const privat = tmp();
  assert.equal(await still(() => main(['dienst-zugaenge', '--', '/gibt/es/nicht'], { privat })), 127);
  assert.equal(liesStatus(privat, 'dienst-zugaenge').art, 'start');
  const code = await still(() => main(['dienst-zugaenge', '--', process.execPath, '-e', ''], { privat, schreibStatus: () => { throw new Error('kaputt'); } }));
  assert.equal(code, 0);
});

test('jede Huelle hat einen Status-Eintrag und eine Vorlage, die genau diese id an dienst-status.mjs gibt', () => {
  assert.ok(DIENST_HUELLEN.length >= 13);
  for (const [name, , stummNachMin] of DIENST_HUELLEN) {
    const def = STATUS_DATEIEN.find(s => s.id === `dienst-${name}`);
    assert.ok(def, name);
    assert.equal(def.label, `net.teppich-paradies.${name}`);
    assert.ok(stummNachMin >= 60, name);
    const vorlage = fs.readFileSync(path.join(wurzel, 'operations', 'launchagents', `net.teppich-paradies.${name}.plist.vorlage`), 'utf8');
    assert.match(vorlage, new RegExp(`dienst-status\\.mjs(?:</string>\\s*<string>| )dienst-${name}(?:</string>\\s*<string>| )--`), name);
  }
});

test('routinenStand: eingerichteter Huellen-Dienst ohne Lauf wird nach seiner Frist stumm, nach Erfolg nicht', () => {
  const privat = tmp();
  const agents = tmp();
  const plist = path.join(agents, 'net.teppich-paradies.nachziehen.plist');
  fs.writeFileSync(plist, '');
  const alt = new Date(Date.now() - 3 * 3_600_000);
  fs.utimesSync(plist, alt, alt);
  const zeile = () => routinenStand(privat, { agentsDir: agents }).find(z => z.id === 'dienst-nachziehen');
  assert.equal(zeile().stumm, true);
  assert.equal(routinenStand(privat, { agentsDir: agents }).length, 1, 'nur eingerichtete Dienste erscheinen');
  fs.mkdirSync(path.join(privat, 'routinen', 'dienste'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'routinen', 'dienste', 'nachziehen.json'), JSON.stringify({ ok: true, letzterErfolg: new Date().toISOString() }));
  assert.equal(zeile().stumm, false);
});
