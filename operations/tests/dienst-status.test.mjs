import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn as echtesSpawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { main, leseArgumente, statusAusLauf, letzteZeile, WARTEN_AUF_SYNC } from '../scripts/dienst-status.mjs';
import { setzeSyncMerker, warteAufSyncPause } from '../lib/sync-lauf.mjs';
import { EXIT_BEFUND, DIENST_HUELLEN, STATUS_DATEIEN, liesStatus, routinenStand } from '../lib/routinen.mjs';

const wurzel = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dienst-status-'));
// Ausgabe ueber eigene Senken: process.stdout zu ueberschreiben verschluckte die Ergebnisse von node --test
// (bis 23.12.2026 meldete diese Datei 4 von 6 Tests).
const senke = { write: () => true };
const still = fn => fn();
const mainStill = (argv, deps = {}) => main(argv, { stdout: senke, stderr: senke, ...deps });

test('Aufruf: id muss in STATUS_DATEIEN stehen, Befehl nach --, --ok mit Exit-Codes', () => {
  assert.match(leseArgumente(['dienst-sicherung']).fehler, /Aufruf/);
  assert.match(leseArgumente(['gibt-es-nicht', '--', 'true']).fehler, /Unbekannte Routine/);
  assert.match(leseArgumente(['dienst-sicherung', '--ok', 'x', '--', 'true']).fehler, /--ok/);
  assert.deepEqual(leseArgumente(['dienst-sicherung', '--ok', '0,2', '--', 'npm', 'run', '-s', 'x', '--', '--y']),
    { id: 'dienst-sicherung', ok: [0, 2], befund: [], befehl: 'npm', argumente: ['run', '-s', 'x', '--', '--y'] });
});

test('Status aus dem Lauf: Exit 0 ist Erfolg, sonst Grund aus der letzten Fehlerzeile', () => {
  assert.deepEqual(statusAusLauf({ code: 0 }), { ok: true, exit: 0, art: null, meldung: '', befund: false, hinweis: null });
  assert.deepEqual(statusAusLauf({ code: 2, fehlerRest: 'a\nIMAP: Zeitlimit (120 s)\n' }), { ok: false, exit: 2, art: 'exit', meldung: 'Exit 2: IMAP: Zeitlimit (120 s)' });
  assert.equal(statusAusLauf({ code: 1, ausgabeRest: 'nur stdout' }).meldung, 'Exit 1: nur stdout');
  assert.equal(statusAusLauf({ code: 2 }, [0, 2]).ok, true);
  assert.equal(statusAusLauf({ signal: 'SIGKILL' }).art, 'signal');
  assert.equal(statusAusLauf({ startFehler: 'spawn x ENOENT' }).exit, 127);
  assert.equal(letzteZeile('x'.repeat(500)).length, 200);
});

test('Befund: Exit-Code aus --befund bleibt ok, traegt Hinweis; ein sauberer Lauf loescht ihn', async () => {
  assert.match(leseArgumente(['dienst-sicherung', '--ok', '0,10', '--befund', '10', '--', 'true']).fehler, /überschneiden/);
  assert.deepEqual(leseArgumente(['dienst-sicherung', '--befund', '10', '--', 'true']).befund, [10]);
  assert.deepEqual(statusAusLauf({ code: 10, fehlerRest: '2 Weiterleitung(en) fehlen bei verkauf@\n' }, [0], [10]),
    { ok: true, exit: 10, art: null, meldung: '', befund: true, hinweis: 'Befund (Exit 10): 2 Weiterleitung(en) fehlen bei verkauf@' });
  assert.equal(statusAusLauf({ code: 2 }, [0], [10]).ok, false, 'Abruf nicht moeglich bleibt eine Stoerung');
  const privat = tmp();
  assert.equal(await still(() => mainStill(['dienst-postfach-zustellung', '--befund', '10', '--', process.execPath, '-e', 'console.error("1 fehlt"); process.exit(10)'], { privat })), 10);
  const s1 = liesStatus(privat, 'dienst-postfach-zustellung');
  assert.deepEqual([s1.ok, s1.befund, s1.hinweis], [true, true, 'Befund (Exit 10): 1 fehlt']);
  await still(() => mainStill(['dienst-postfach-zustellung', '--befund', '10', '--', process.execPath, '-e', ''], { privat }));
  const s2 = liesStatus(privat, 'dienst-postfach-zustellung');
  assert.deepEqual([s2.ok, s2.befund, s2.hinweis], [true, false, null]);
});

test('Absturz (Exit 1) ist nie ein Befund: Vorlagen und Skripte nutzen EXIT_BEFUND, --befund 1 wird abgelehnt', async () => {
  assert.match(leseArgumente(['dienst-preisverlauf', '--befund', '1', '--', 'true']).fehler, /Absturz/);
  for (const name of ['postfach-zustellung', 'preisverlauf']) {
    const vorlage = fs.readFileSync(path.join(wurzel, 'operations', 'launchagents', `net.teppich-paradies.${name}.plist.vorlage`), 'utf8');
    const argumente = [...vorlage.split('<array>')[1].split('</array>')[0].matchAll(/<string>(.*?)<\/string>/g)].map(m => m[1]);
    const a = leseArgumente(argumente.slice(2));
    assert.deepEqual([a.id, a.befund], [`dienst-${name}`, [EXIT_BEFUND]], name);
    const skript = fs.readFileSync(path.join(wurzel, 'operations', 'scripts', `${name}.mjs`), 'utf8');
    assert.match(skript, /(ausgabe =|\?) EXIT_BEFUND\b/, name);
    // Unbehandelter Fehler in genau dieser Huelle: rot, kein Erfolg.
    const privat = tmp();
    const vorne = argumente.slice(2, argumente.indexOf('--') + 1);
    assert.equal(await mainStill([...vorne, process.execPath, '-e', 'Promise.reject(new Error("Token abgelehnt"))'], { privat }), 1);
    const s = liesStatus(privat, `dienst-${name}`);
    assert.deepEqual([s.ok, s.art, s.letzterErfolg], [false, 'exit', undefined], name);
  }
});

test('echter Lauf: Exit-Code bleibt, Status wird geschrieben, Erfolg rueckt letzterErfolg nach', async () => {
  const privat = tmp();
  const ok = await still(() => mainStill(['dienst-sicherung', '--', process.execPath, '-e', 'console.log("fertig")'], { privat }));
  assert.equal(ok, 0);
  const s1 = liesStatus(privat, 'dienst-sicherung');
  assert.equal(s1.ok, true);
  assert.ok(s1.letzterErfolg);
  const fehler = await still(() => mainStill(['dienst-sicherung', '--', process.execPath, '-e', 'console.error("Platte voll"); process.exit(3)'], { privat }));
  assert.equal(fehler, 3);
  const s2 = liesStatus(privat, 'dienst-sicherung');
  assert.deepEqual([s2.ok, s2.exit, s2.meldung, s2.letzterErfolg], [false, 3, 'Exit 3: Platte voll', s1.letzterErfolg]);
  assert.ok(fs.existsSync(path.join(privat, 'routinen', 'dienste', 'sicherung.json')));
});

test('Shopify-Schreibdienste starten erst nach dem Sync-Lauf; andere warten nie (Preisfilter 23.12.2026 15:09Z)', async () => {
  const privat = tmp();
  const reihenfolge = [];
  const warteAufSync = async (dir) => { reihenfolge.push(`warten:${dir === privat}`); return { gewartetMs: 0, zeitlimit: false }; };
  const spawn = (befehl, argumente, opt) => { reihenfolge.push('start'); return echtesSpawn(befehl, argumente, opt); };
  assert.equal(await main(['dienst-preisfilter', '--', process.execPath, '-e', ''], { privat, warteAufSync, spawn }), 0);
  assert.deepEqual(reihenfolge, ['warten:true', 'start']);
  reihenfolge.length = 0;
  assert.equal(await main(['dienst-sicherung', '--', process.execPath, '-e', ''], { privat, warteAufSync, spawn }), 0);
  assert.deepEqual(reihenfolge, ['start']);
  // Scheitert das Warten, startet der Dienst trotzdem.
  reihenfolge.length = 0;
  assert.equal(await still(() => main(['dienst-festpreis', '--', process.execPath, '-e', ''], { privat, warteAufSync: async () => { throw new Error('kaputt'); }, spawn })), 0);
  assert.deepEqual(reihenfolge, ['start']);
  for (const id of WARTEN_AUF_SYNC) assert.ok(STATUS_DATEIEN.some((x) => x.id === id), id);
});

test('Shopify-Schreibdienst wartet echt auf einen laufenden Sync und startet nach Zeitlimit trotzdem', async () => {
  const privat = tmp();
  setzeSyncMerker(privat); // dieser Testprozess lebt: der Merker gilt als laufender Sync
  const start = Date.now();
  const code = await main(['dienst-angebote', '--', process.execPath, '-e', ''], { privat, warteAufSync: (dir) => warteAufSyncPause(dir, { maxMs: 50, pruefMs: 10 }) });
  assert.equal(code, 0);
  assert.ok(Date.now() - start >= 50);
});

test('nicht startbarer Befehl: Exit 127 und Status gestoert; Schreibfehler aendert den Exit-Code nicht', async () => {
  const privat = tmp();
  assert.equal(await still(() => mainStill(['dienst-zugaenge', '--', '/gibt/es/nicht'], { privat })), 127);
  assert.equal(liesStatus(privat, 'dienst-zugaenge').art, 'start');
  const code = await still(() => mainStill(['dienst-zugaenge', '--', process.execPath, '-e', ''], { privat, schreibStatus: () => { throw new Error('kaputt'); } }));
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

test('nachtraeglich ueberwacht (23.12.2026): alte Plist ohne Huelle meldet nicht stumm, erst mit Status', () => {
  const privat = tmp();
  const agents = tmp();
  const neu = ['preisverlauf', 'betriebskennzahlen', 'shopwache', 'social-lauf', 'social-takt'];
  const alt = new Date(Date.now() - 30 * 86_400_000);
  for (const n of [...neu, 'ki-bruecke']) {
    const plist = path.join(agents, `net.teppich-paradies.${n}.plist`);
    fs.writeFileSync(plist, '');
    fs.utimesSync(plist, alt, alt);
  }
  assert.deepEqual(routinenStand(privat, { agentsDir: agents }), [], 'vor dem ersten Lauf der Huelle still');
  fs.mkdirSync(path.join(privat, 'routinen', 'dienste'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'routinen', 'dienste', 'preisverlauf.json'), JSON.stringify({ ok: true, letzterErfolg: alt.toISOString() }));
  const z = routinenStand(privat, { agentsDir: agents }).find(r => r.id === 'dienst-preisverlauf');
  assert.equal(z.stumm, true, 'danach greift die Stumm-Erkennung');
  for (const n of ['social-lauf', 'social-takt']) {
    const vorlage = fs.readFileSync(path.join(wurzel, 'social', 'launchagents', `net.teppich-paradies.${n}.plist.vorlage`), 'utf8');
    assert.match(vorlage, new RegExp(`dienst-status\\.mjs</string>\\s*<string>dienst-${n}</string>\\s*<string>--</string>`), n);
  }
});

test('Sicherung: stumm nach 26 Stunden ohne Erfolg, nicht schon beim normalen Tagesabstand (NOTFALL R5)', () => {
  // Lauf taeglich 22:30 (Sicherung) bzw. 23:00 (ausser Haus), auch am Wochenende; nach einem Neustart
  // laeuft die Sicherung sofort (RunAtLoad). Ein normaler Abstand ist 24 Std., bei der Zeitumstellung 25 Std.,
  // ausser Haus bis zu 24 Std. 45 Min. (Warten auf den Upload). Erst 26 Std. ohne Erfolg sind ein Ausfall.
  for (const id of ['dienst-sicherung', 'dienst-sicherung-ausser-haus']) {
    const privat = tmp();
    const agents = tmp();
    const name = id.replace(/^dienst-/, '');
    const plist = path.join(agents, `net.teppich-paradies.${name}.plist`);
    fs.writeFileSync(plist, '');
    const lang = new Date('2026-11-01T00:00:00Z');
    fs.utimesSync(plist, lang, lang);
    fs.mkdirSync(path.join(privat, 'routinen', 'dienste'), { recursive: true });
    // Erfolg Samstag 22:30 Ortszeit (21:30 UTC, Winterzeit)
    fs.writeFileSync(path.join(privat, 'routinen', 'dienste', `${name}.json`), JSON.stringify({ ok: true, letzterErfolg: '2026-12-19T21:30:38Z' }));
    const stumm = (jetzt) => routinenStand(privat, { jetzt: new Date(jetzt), agentsDir: agents }).find(z => z.id === id).stumm;
    assert.equal(stumm('2026-12-20T22:15:00Z'), false, `${id}: Sonntag 23:15, Lauf ausser Haus wartet noch auf den Upload`);
    assert.equal(stumm('2026-12-20T23:20:00Z'), false, `${id}: 25 Std. 50 Min.`);
    assert.equal(stumm('2026-12-20T23:45:00Z'), true, `${id}: 26 Std. 15 Min.`);
  }
});
