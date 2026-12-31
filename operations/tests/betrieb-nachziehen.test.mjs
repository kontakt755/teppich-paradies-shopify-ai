import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  automationLesen, codexArbeitet, letzterLaufmarker, MODULE_HEAD, MODULE_NEU, MODULE_VORHER, moduleReste, moduleTauschen,
  nachziehDiagnose, nachziehenBuendeln, nachziehStand, NEU_PRUEFEN, neuPruefenAus, neustartNoetig, privatRuhe, probeTests, prZeilen, zustandNach,
} from '../lib/betrieb-nachziehen.mjs';
import { betriebszustand } from '../lib/betriebszustand.mjs';
import { cli, nachziehen, sperreNehmen, sperreVerwaist, SPERRE_ALT_MS, statusText, tauschMarke } from '../scripts/betrieb-nachziehen.mjs';
import { nachziehenAktiv } from '../scripts/claude-lauf.mjs';
import { nimmSperre, sperrPfad } from '../lib/routinen.mjs';
import { spawnSync } from 'node:child_process';

const tmp = name => fs.mkdtempSync(path.join(os.tmpdir(), `tp-nachziehen-test-${name}-`));
const alt = (datei, sekunden) => { const t = (Date.now() - sekunden * 1000) / 1000; fs.utimesSync(datei, t, t); };

test('privatRuhe: nur Eingaben im Privatordner zaehlen, nicht Protokolle und Sync-Unterordner', () => {
  const dir = tmp('ruhe');
  // Fester Zeitpunkt: mit der laufenden Uhr wurden aus 300 unter Last 301 Sekunden (22.12.2026).
  const jetzt = new Date();
  const vor300 = new Date(jetzt.getTime() - 300_000);
  fs.writeFileSync(path.join(dir, 'muster-packen.json'), '{}'); fs.utimesSync(path.join(dir, 'muster-packen.json'), vor300, vor300);
  fs.writeFileSync(path.join(dir, 'dashboard-dienst.log'), 'x');
  fs.writeFileSync(path.join(dir, 'aktualisierung.json'), '{}');
  fs.mkdirSync(path.join(dir, 'lexikon')); fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), '[]');
  assert.deepEqual(privatRuhe(dir, { jetzt }), { ruhig: true, datei: 'muster-packen.json', alterSekunden: 300 });
  assert.equal(privatRuhe(dir).ruhig, true, 'ohne `jetzt` gilt die laufende Uhr'); // aelter wird die Datei unter Last nur weiter
  fs.writeFileSync(path.join(dir, 'auftragsstatus.json'), '{}');
  const r = privatRuhe(dir);
  assert.equal(r.ruhig, false);
  assert.equal(r.datei, 'auftragsstatus.json');
  assert.equal(privatRuhe(path.join(dir, 'gibt-es-nicht')).ruhig, true);
});

test('Codex: offener Lauf blockiert, fertiger, fremder oder seit 30 Minuten stiller Lauf nicht', () => {
  const codex = tmp('codex');
  const automations = path.join(codex, 'automations'), sessions = path.join(codex, 'sessions', '2026', '10', '22');
  fs.mkdirSync(path.join(automations, 'muster'), { recursive: true });
  fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(path.join(automations, 'muster', 'automation.toml'),
    'version = 1\nstatus = "ACTIVE"\ntarget_thread_id = "abc-123"\nprompt = "Arbeitsverzeichnis /Users/x/tp-dashboard, \\"zitiert\\""\n');
  const protokoll = path.join(sessions, 'rollout-2026-10-22T13-27-23-abc-123.jsonl');
  const arg = { automationsDir: automations, sessionsDir: path.join(codex, 'sessions'), checkout: '/Users/x/tp-dashboard' };
  fs.writeFileSync(protokoll, '{"payload":{"type":"task_started"}}\n{"payload":{"type":"task_complete"}}\n{"payload":{"type":"task_started"}}\n');
  assert.equal(codexArbeitet(arg).arbeitet, true);
  fs.appendFileSync(protokoll, '{"payload":{"type":"task_complete"}}\n');
  assert.equal(codexArbeitet(arg).arbeitet, false);
  fs.appendFileSync(protokoll, '{"payload":{"type":"task_started"}}\n');
  assert.equal(codexArbeitet({ ...arg, checkout: '/Users/x/tp-bestellungen' }).arbeitet, false, 'arbeitet in einem anderen Checkout');
  alt(protokoll, 31 * 60);
  assert.equal(codexArbeitet(arg).arbeitet, false, 'abgebrochener Lauf blockiert nicht ewig');
  assert.equal(codexArbeitet({ ...arg, automationsDir: path.join(codex, 'fehlt') }).arbeitet, false);
  assert.equal(automationLesen('status = "PAUSED"\nprompt = "a \\"b\\""').prompt, 'a "b"');
  assert.equal(letzterLaufmarker('nichts'), null);
  // Derselbe Text in einer Werkzeugausgabe ist kein Laufende; eine abgeschnittene erste Zeile stoert nicht.
  const ausgabe = JSON.stringify({ payload: { type: 'function_call_output', output: '{"type":"task_complete"}' } });
  assert.equal(letzterLaufmarker(`pe":"task_complete"}}\n{"payload":{"type":"task_started"}}\n${ausgabe}\n`), 'gestartet');
});

test('Neustart nur fuer betroffene Dienste, Theme- und Regeldateien starten nichts', () => {
  assert.deepEqual(neustartNoetig(['sections/main.liquid', 'AGENTS.md', '.claude/skills/x/SKILL.md', 'docs/lessons/a.md']), []);
  assert.deepEqual(neustartNoetig(['docs/ai-dashboard/app.js']), ['dashboard']);
  assert.deepEqual(neustartNoetig(['operations/lib/sync.mjs']), ['dashboard', 'sync', 'telegram', 'dolmetscher']);
  assert.deepEqual(neustartNoetig(['social/scripts/server.mjs']), ['dashboard', 'social']);
  assert.deepEqual(neustartNoetig(['package-lock.json']), ['dashboard', 'sync', 'social', 'telegram', 'dolmetscher']);
  assert.deepEqual(probeTests(['docs/ai-dashboard/app.js']), ['dashboard:test']);
  assert.deepEqual(probeTests(['operations/lib/a.mjs', 'social/b.mjs']), ['dashboard:test', 'operations:test', 'social:test']);
  assert.deepEqual(prZeilen('Merge pull request #1707 from x/y\tPackstation: Wareneingang\nzweite Zeile\nMerge branch main\t'), ['#1707 Packstation: Wareneingang']);
});

test('Zustand: haengt sperrt nur bei eigenem Fehler von main, Systemzustand meldet haengt, alt und langes Warten', () => {
  const t0 = new Date('2026-10-26T10:00:00Z');
  let z = zustandNach({}, { stand: 'haengt', grund: 'Konflikt', main: 'aaaa', sperren: true }, t0);
  assert.deepEqual(z.gesperrt, { main: 'aaaa', grund: 'Konflikt' });
  assert.equal(z.verlauf.length, 1);
  z = zustandNach(z, { stand: 'haengt', grund: 'Konflikt', main: 'aaaa', sperren: true }, t0);
  assert.equal(z.verlauf.length, 1, 'derselbe Grund steht nur einmal im Verlauf');
  assert.equal(zustandNach(z, { stand: 'haengt', grund: 'eigene Änderungen', main: 'aaaa' }, t0).gesperrt, null);
  z = zustandNach(z, { stand: 'aktuell', nachgezogen: true, von: 'a', nach: 'b', prs: ['#1 X'] }, t0);
  assert.equal(z.gesperrt, null);
  assert.equal(z.verlauf.at(-1).was, 'nachgezogen a → b');
  let lang = { verlauf: [] };
  for (let i = 0; i < 40; i++) lang = zustandNach(lang, { stand: 'aktuell', nachgezogen: true, von: String(i), nach: String(i + 1) }, t0);
  assert.equal(lang.verlauf.length, 30);

  const dir = tmp('stand');
  const schreibe = obj => fs.writeFileSync(path.join(dir, 'betrieb-nachziehen.json'), JSON.stringify(obj));
  assert.equal(nachziehStand(dir, { jetzt: t0 }).status, 'unbekannt');
  schreibe({ stand: 'aktuell', zuletztGeprueft: '2026-10-26T09:58:00Z', zuletztNachgezogen: '2026-10-26T09:00:00Z' });
  assert.equal(nachziehStand(dir, { jetzt: t0 }).status, 'ok');
  assert.equal(betriebszustand(dir, { jetzt: t0 }).nachziehen.zuletztNachgezogen, '2026-10-26T09:00:00Z');
  assert.equal(nachziehStand(dir, { jetzt: new Date('2026-10-26T12:30:00Z') }).status, 'alt');
  schreibe({ stand: 'wartet', zuletztGeprueft: '2026-10-26T09:58:00Z', wartetSeit: '2026-10-26T09:30:00Z', grund: 'Codex' });
  assert.equal(nachziehStand(dir, { jetzt: t0 }).status, 'ok', 'kurzes Warten ist normal');
  assert.equal(nachziehStand(dir, { jetzt: new Date('2026-10-26T10:31:00Z') }).status, 'wartet', 'seit über einer Stunde keine ruhige Minute');
  schreibe({ stand: 'wartet', zuletztGeprueft: '2026-10-26T10:29:00Z', wartetSeit: '2026-10-26T09:00:00Z', grund: 'Codex' });
  assert.equal(nachziehStand(dir, { jetzt: new Date('2026-10-26T10:31:00Z') }).status, 'wartet');
  schreibe({ stand: 'haengt', zuletztGeprueft: '2026-10-20T09:58:00Z', grund: 'Konflikt' });
  assert.deepEqual([nachziehStand(dir, { jetzt: t0 }).status, nachziehStand(dir, { jetzt: t0 }).grund], ['fehler', 'Konflikt']);
  fs.writeFileSync(path.join(dir, 'betrieb-nachziehen.json'), '{kaputt');
  assert.equal(nachziehStand(dir, { jetzt: t0 }).status, 'fehler');
});

// --- Ablauf mit echtem git: origin (bare), Entwickler-Klon und Dienst-Checkout ------------

const GIT_ENV = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
Object.assign(process.env, GIT_ENV);
const g = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function aufbau() {
  const root = tmp('git');
  const origin = path.join(root, 'origin.git'), dev = path.join(root, 'dev'), betrieb = path.join(root, 'tp-dashboard'), privat = path.join(root, 'privat');
  fs.mkdirSync(privat);
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, dev], { stdio: 'ignore' });
  const zaehler = path.join(root, 'probe-laeufe.txt');
  // Die Probe-"Tests" schlagen fehl, sobald die Datei ROT im Stand liegt, brauchen mit der Datei
  // LANGSAM drei Sekunden und zaehlen ihre Laeufe. TP_PROBE_ROT_BIS=n: die ersten n Laeufe sind rot.
  const testSkript = "node -e \"require('fs').appendFileSync(process.env.TP_PROBE_ZAEHLER,'x');setTimeout(()=>process.exit(require('fs').existsSync('ROT')||require('fs').readFileSync(process.env.TP_PROBE_ZAEHLER).length<=(process.env.TP_PROBE_ROT_BIS||0)?1:0),require('fs').existsSync('LANGSAM')?3000:0)\"";
  fs.writeFileSync(path.join(dev, 'package.json'), JSON.stringify({ name: 'probe', private: true, scripts: { 'dashboard:test': testSkript, 'operations:test': testSkript } }, null, 2));
  fs.mkdirSync(path.join(dev, 'docs', 'ai-dashboard'), { recursive: true });
  fs.writeFileSync(path.join(dev, 'docs', 'ai-dashboard', 'app.js'), 'eins\n');
  g(dev, 'add', '-A'); g(dev, 'commit', '-q', '-m', 'start'); g(dev, 'push', '-q', 'origin', 'main');
  execFileSync('git', ['clone', '-q', '-b', 'main', origin, betrieb], { stdio: 'ignore' });
  g(betrieb, 'checkout', '-q', '-b', 'dashboard-betrieb');
  process.env.TP_PROBE_ZAEHLER = zaehler;
  delete process.env.TP_PROBE_ROT_BIS;
  const probeLaeufe = () => (fs.existsSync(zaehler) ? fs.readFileSync(zaehler, 'utf8').length : 0);
  const aufMain = (datei, inhalt, titel = 'Neuerung') => {
    fs.mkdirSync(path.dirname(path.join(dev, datei)), { recursive: true });
    fs.writeFileSync(path.join(dev, datei), inhalt);
    g(dev, 'add', '-A'); g(dev, 'commit', '-q', '-m', titel); g(dev, 'push', '-q', 'origin', 'main');
  };
  return { dev, betrieb, privat, aufMain, probeLaeufe, kopf: () => g(betrieb, 'rev-parse', 'HEAD') };
}

function steuerung({ gesund = [] } = {}) {
  const neustarts = [];
  return { neustarts, geladen: () => true, pid: () => 1, neustart: l => neustarts.push(l), gesund: async () => (gesund.length ? gesund.shift() : true) };
}
const ruhig = () => ({ ruhig: true });
const lauf = (u, s, extra = {}) => nachziehen({ repo: u.betrieb, privatDir: u.privat, steuerung: s, ruhe: ruhig, warteMs: 0, pollMs: 1, ...extra });

test('Buendeln: wartet auf Ruhe, aber nie laenger als die Obergrenze', () => {
  const min = 60000, jetztMs = 100 * min;
  const b = (vorNeuest, vorAeltest) => nachziehenBuendeln({ neuesterMs: jetztMs - vorNeuest * min, aeltesterMs: jetztMs - vorAeltest * min, jetztMs });
  assert.equal(b(5, 5).warten, true);
  assert.match(b(5, 5).grund, /vor 5 min/);
  assert.equal(b(15, 20).warten, false);
  assert.equal(b(2, 30).warten, false);
});

test('Buendeln im Lauf: frischer Merge wartet ohne Probe und Neustart, von Hand und bei Theme-Aenderung nicht', async () => {
  const u = aufbau();
  const s = steuerung();
  const vorher = u.kopf();
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const r = await lauf(u, s, { buendeln: {} });
  assert.equal(r.stand, 'wartet');
  assert.match(r.grund, /bündelt/);
  assert.equal(u.kopf(), vorher);
  assert.equal(u.probeLaeufe(), 0);
  assert.equal(s.neustarts.length, 0);
  // Spaeter (Uhr 20 Minuten weiter) ist main ruhig und der Lauf uebernimmt.
  const spaeter = await lauf(u, s, { buendeln: {}, jetzt: () => new Date(Date.now() + 20 * 60000) });
  assert.equal(spaeter.nachgezogen, true);
  assert.deepEqual(s.neustarts, ['net.teppich-paradies.dashboard']);
  // Reine Theme-Aenderung startet nichts neu und wartet deshalb auch nicht.
  u.aufMain('sections/test.liquid', 'x\n');
  assert.equal((await lauf(u, s, { buendeln: {} })).stand, 'aktuell');
});

test('Ablauf: nichts Neues bleibt still, Neuerung wird getestet, vorgespult und das Dashboard neu gestartet', async () => {
  const u = aufbau();
  const s = steuerung();
  assert.equal((await lauf(u, s)).stand, 'aktuell');
  assert.equal(s.neustarts.length, 0);
  const vorher = u.kopf();
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const r = await lauf(u, s);
  assert.equal(r.stand, 'aktuell');
  assert.equal(r.nachgezogen, true);
  assert.deepEqual(s.neustarts, ['net.teppich-paradies.dashboard']);
  assert.equal(u.probeLaeufe(), 1);
  assert.equal(fs.readFileSync(path.join(u.betrieb, 'docs/ai-dashboard/app.js'), 'utf8'), 'zwei\n');
  assert.equal(g(u.betrieb, 'rev-parse', 'HEAD^1'), vorher, 'Merge-Commit auf dem bisherigen Stand');
  assert.equal(g(u.betrieb, 'rev-parse', 'HEAD^2'), g(u.betrieb, 'rev-parse', 'origin/main'));
  assert.equal(g(u.betrieb, 'symbolic-ref', '--short', 'HEAD'), 'dashboard-betrieb');
  assert.match(g(u.betrieb, 'log', '-1', '--format=%s'), /^merge: main nachgezogen \(automatisch, /);
  const z = JSON.parse(fs.readFileSync(path.join(u.privat, 'betrieb-nachziehen.json'), 'utf8'));
  assert.equal(z.stand, 'aktuell');
  assert.equal(z.rueckstand, 0);
  assert.ok(!fs.existsSync(path.join(u.privat, 'betrieb-nachziehen.lock')));
  // Reine Theme-Aenderung: vorspulen, aber kein Neustart.
  u.aufMain('sections/x.liquid', 'theme\n');
  assert.equal((await lauf(u, s)).nachgezogen, true);
  assert.equal(s.neustarts.length, 1);
});

test('Ablauf: Probe am Zeitlimit (ausgelasteter Rechner) ist kein roter Test - wartet, sperrt den Stand nicht, naechster Lauf prueft neu', async () => {
  const u = aufbau();
  const s = steuerung();
  const vorher = u.kopf();
  u.aufMain('LANGSAM', 'x');
  const r = await lauf(u, s, { probeZeitlimitMs: 200 });
  assert.equal(r.stand, 'wartet');
  assert.match(r.grund, /dashboard:test.*Zeitlimit/);
  assert.equal(u.kopf(), vorher, 'ohne gruene Probe wird nichts uebernommen');
  assert.equal(s.neustarts.length, 0);
  const z = JSON.parse(fs.readFileSync(path.join(u.privat, 'betrieb-nachziehen.json'), 'utf8'));
  assert.equal(z.gesperrt ?? null, null, 'ein Zeitlimit sperrt den main-Stand nicht');
  assert.equal(z.getestet ?? null, null);
  // Derselbe main-Stand, Rechner wieder ruhig: die Probe laeuft noch einmal ganz und wird uebernommen.
  const danach = await lauf(u, s);
  assert.equal(danach.nachgezogen, true);
  assert.notEqual(u.kopf(), vorher);
});

test('Ablauf: Zeitlimit mit Exit-Code 0 (Prozess faengt TERM ab) gilt nie als gruen - wartet, nichts uebernommen', async () => {
  const u = aufbau();
  const s = steuerung();
  const vorher = u.kopf();
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  // Ein npm, das auf TERM mit Exit 0 endet: spawnSync meldet dann ETIMEDOUT und zugleich Status 0.
  const falsch = tmp('npm-term0');
  fs.writeFileSync(path.join(falsch, 'npm'), "#!/bin/sh\ntrap 'exit 0' TERM\nwhile :; do sleep 0.1; done\n", { mode: 0o755 });
  const pfad = process.env.PATH;
  process.env.PATH = `${falsch}${path.delimiter}${pfad}`;
  let r;
  try { r = await lauf(u, s, { probeZeitlimitMs: 1500 }); }
  finally { process.env.PATH = pfad; }
  assert.equal(r.stand, 'wartet');
  assert.match(r.grund, /dashboard:test.*Zeitlimit/);
  assert.equal(u.kopf(), vorher, 'abgebrochene Probe wird nie uebernommen');
  assert.equal(s.neustarts.length, 0);
  const z = JSON.parse(fs.readFileSync(path.join(u.privat, 'betrieb-nachziehen.json'), 'utf8'));
  assert.equal(z.getestet ?? null, null, 'kein gruener Teststand gemerkt');
  assert.equal(z.gesperrt ?? null, null);
});

test('Ablauf: rote Probe und Konflikt lassen den Dienst unberuehrt und werden fuer diesen main-Stand nicht wiederholt', async () => {
  const u = aufbau();
  const s = steuerung();
  const vorher = u.kopf();
  u.aufMain('ROT', 'x');
  const rot = await lauf(u, s);
  assert.equal(rot.stand, 'haengt');
  assert.match(rot.grund, /Prüfung der neuen Version fehlgeschlagen \(dashboard:test\)/);
  assert.equal(u.kopf(), vorher);
  assert.equal(s.neustarts.length, 0);
  assert.equal((await lauf(u, s)).still, true);
  assert.equal(u.probeLaeufe(), 1, 'kein zweiter Testlauf fuer denselben Stand');
  // main zieht weiter (Fehler behoben): neuer Versuch.
  fs.rmSync(path.join(path.dirname(u.betrieb), 'dev', 'ROT'));
  u.aufMain('docs/ai-dashboard/app.js', 'repariert\n');
  assert.equal((await lauf(u, s)).nachgezogen, true);

  // Konflikt: der Betriebszweig traegt eine eigene Aenderung an derselben Zeile.
  fs.writeFileSync(path.join(u.betrieb, 'docs/ai-dashboard/app.js'), 'betrieb\n');
  g(u.betrieb, 'commit', '-q', '-am', 'eigene Aenderung');
  const mitEigenem = u.kopf();
  u.aufMain('docs/ai-dashboard/app.js', 'main\n');
  const k = await lauf(u, s);
  assert.equal(k.stand, 'haengt');
  assert.match(k.grund, /Konflikt in docs\/ai-dashboard\/app\.js/);
  assert.equal(u.kopf(), mitEigenem);
});

// --- Einmalige Nachpruefung nach roter Probe (Standard aus) - alles mit gestellter Uhr -----

const T0 = Date.parse('2026-12-18T05:34:00Z');
/** Laeufe mit Uhr auf T0 + min; `rotBis`: so viele Probelaeufe sind rot. */
function nachpruefAufbau({ rotBis = 0, an = true } = {}) {
  const u = aufbau();
  const s = steuerung();
  const protokoll = [];
  process.env.TP_PROBE_ROT_BIS = String(rotBis);
  const bei = (min, extra = {}) => lauf(u, s, {
    jetzt: () => new Date(T0 + min * 60000), log: z => protokoll.push(z), lastRuhig: () => true, ...(an ? { neuPruefen: NEU_PRUEFEN } : {}), ...extra,
  });
  const text = () => fs.readFileSync(path.join(u.privat, 'betrieb-nachziehen.json'), 'utf8');
  return { u, s, bei, protokoll, text, zustand: () => JSON.parse(text()) };
}

test('Nachpruefung: ohne Schalter bleibt alles wie bisher - Zustand zeichengleich, nie ein zweiter Lauf, Last nicht gefragt', async () => {
  const { u, bei, text, protokoll } = nachpruefAufbau({ rotBis: 1, an: false });
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const rot = await bei(0);
  const grund = 'Prüfung der neuen Version fehlgeschlagen (dashboard:test)';
  assert.deepEqual(Object.keys(rot), ['stand', 'art', 'grund', 'betrieb', 'main', 'rueckstand', 'getestet', 'sperren', 'wiederholt']);
  const wann = new Date(T0).toISOString();
  const erwartet = `${JSON.stringify({
    version: 1, verlauf: [{ wann, was: `haengt: ${grund}` }], zuletztGeprueft: wann, betrieb: rot.betrieb, main: rot.main, rueckstand: 1, stand: 'haengt', grund, art: 'probe', wartetSeit: null,
    gesperrt: { main: rot.main, grund }, getestet: null,
  }, null, 2)}\n`;
  assert.equal(text(), erwartet);
  const zeilen = protokoll.length;
  for (const min of [5, 20, 60, 24 * 60]) {
    const r = await bei(min, { lastRuhig: () => { throw new Error('Last darf ohne Schalter nicht gefragt werden'); } });
    assert.deepEqual(r, { stand: 'haengt', grund, betrieb: rot.betrieb, main: rot.main, rueckstand: 1, still: true });
  }
  assert.equal(text(), erwartet);
  assert.equal(protokoll.length, zeilen);
  assert.equal(u.probeLaeufe(), 1);
});

test('Nachpruefung: Schalter nur im Dienst und nur mit genau 1', () => {
  assert.equal(neuPruefenAus({}), null);
  assert.equal(neuPruefenAus({ TP_NACHZIEHEN_DIENST: '1' }), null);
  assert.equal(neuPruefenAus({ TP_NACHZIEHEN_NEU_PRUEFEN: '1' }), null, 'von Hand gestartet: wie bisher');
  assert.equal(neuPruefenAus({ TP_NACHZIEHEN_DIENST: '1', TP_NACHZIEHEN_NEU_PRUEFEN: 'true' }), null);
  assert.deepEqual(neuPruefenAus({ TP_NACHZIEHEN_DIENST: '1', TP_NACHZIEHEN_NEU_PRUEFEN: '1' }), { minuten: 20 });
});

test('Nachpruefung: erst nach 20 Minuten, gruen wird uebernommen; schon vor dem Lauf steht fest, dass es keine weitere gibt', async () => {
  const { u, bei, zustand, protokoll } = nachpruefAufbau({ rotBis: 1 });
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  assert.equal((await bei(0)).stand, 'haengt');
  assert.equal((await bei(19)).still, true);
  assert.equal(u.probeLaeufe(), 1);
  assert.equal(nachziehStand(u.privat).status, 'fehler', 'die Meldung „hängt“ steht vom ersten Rot an');
  let beimStart = null;
  const r = await bei(20, { log: z => { protokoll.push(z); if (/einmalig/.test(z)) beimStart = zustand(); } });
  assert.equal(r.nachgezogen, true);
  assert.equal(u.probeLaeufe(), 2);
  assert.equal(beimStart.stand, 'haengt');
  assert.equal(beimStart.nachgeprueft, r.main);
  assert.equal(beimStart.gesperrt.nachpruefenAb, undefined, 'bricht der Lauf ab, folgt keine Schleife');
  assert.equal(zustand().gesperrt, null);
  assert.match(protokoll.join('\n'), /grün: der erste rote Lauf war nicht wiederholbar/);
});

test('Nachpruefung: bleibt sie rot, haengt der Stand wie bisher - keine dritte Pruefung, Meldung nicht doppelt; neuer Commit zaehlt neu', async () => {
  const { u, bei, zustand } = nachpruefAufbau({ rotBis: 3 });
  const vorher = u.kopf();
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  await bei(0);
  const zwei = await bei(25);
  assert.deepEqual([zwei.stand, zwei.art, zwei.wiederholt], ['haengt', 'probe', true]);
  assert.equal(zustand().gesperrt.nachpruefenAb, undefined);
  assert.equal(zustand().verlauf.length, 1);
  for (const min of [30, 45, 46, 120, 3000]) assert.equal((await bei(min)).still, true);
  assert.equal(u.probeLaeufe(), 2);
  assert.equal(u.kopf(), vorher);
  // Der naechste Commit bekommt seinen eigenen Lauf und seine eigene Nachpruefung.
  u.aufMain('docs/ai-dashboard/app.js', 'drei\n');
  assert.equal((await bei(3010)).stand, 'haengt');
  assert.equal((await bei(3031)).nachgezogen, true);
  assert.equal(u.probeLaeufe(), 4);
});

test('Nachpruefung: laeuft sie ins Zeitlimit, bleibt es bei „haengt“ - weder „wartet“ mit Sperre noch Schleife', async () => {
  const { u, bei, zustand, protokoll } = nachpruefAufbau({ rotBis: 1 });
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const eins = await bei(0);
  // Zustand, wie ihn ein kurzer GitHub-Ausfall hinterlassen kann: Stand und Art ueberschrieben, Sperre noch da.
  fs.writeFileSync(path.join(u.privat, 'betrieb-nachziehen.json'), JSON.stringify({ ...zustand(), stand: 'wartet', art: null, grund: 'main nicht erreichbar' }));
  const r = await bei(20, { probeZeitlimitMs: 1 });
  assert.deepEqual([r.stand, r.art, r.grund], ['haengt', 'probe', eins.grund]);
  const z = zustand();
  assert.deepEqual([z.stand, z.wartetSeit, z.gesperrt], ['haengt', null, { main: eins.main, grund: eins.grund }]);
  assert.equal(nachziehStand(u.privat).status, 'fehler');
  assert.match(protokoll.join('\n'), /Nachprüfung ohne Ergebnis.*Zeitlimit/);
  const laeufe = u.probeLaeufe();
  for (const min of [25, 45, 300]) assert.equal((await bei(min)).still, true);
  assert.equal(u.probeLaeufe(), laeufe);
  // Der naechste Commit loest den Stand wie bisher.
  u.aufMain('docs/ai-dashboard/app.js', 'drei\n');
  assert.equal((await bei(310)).nachgezogen, true);
});

test('Nachpruefung: bricht sie mit einer Ausnahme ab, bleibt die Sperre - kein dritter Lauf', async () => {
  const { u, bei, zustand, protokoll } = nachpruefAufbau({ rotBis: 1 });
  const vorher = u.kopf();
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const eins = await bei(0);
  // Ausnahme, nachdem die Probekopie steht: die Wiederholung hat begonnen und ist verbraucht.
  const r = await bei(20, { log: z => { protokoll.push(z); if (/^Probe: /.test(z)) throw new Error('gestellt'); } });
  assert.match(protokoll.join('\n'), /Nachprüfung ohne Ergebnis.*Unerwarteter Fehler: gestellt/);
  assert.deepEqual([r.stand, r.art, r.grund], ['haengt', 'probe', eins.grund]);
  assert.deepEqual(zustand().gesperrt, { main: eins.main, grund: eins.grund });
  for (const min of [25, 45, 300]) assert.equal((await bei(min)).still, true);
  assert.equal(u.probeLaeufe(), 1);
  assert.equal(u.kopf(), vorher);
});

test('Nachpruefung: laesst sich die Probekopie nicht anlegen, bleibt die Wiederholung aufgehoben und laeuft danach genau einmal', async (t) => {
  const { u, bei, text } = nachpruefAufbau({ rotBis: 2 });
  const git = gitScheitertEinmal(t);
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  await bei(0);
  const gesperrt = text();
  const temp = process.env.TMPDIR;
  process.env.TMPDIR = path.join(u.privat, 'gibt-es-nicht');
  try { for (const min of [20, 25]) assert.equal((await bei(min)).still, true); }
  finally { if (temp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = temp; }
  git.scharf('worktree');
  assert.equal((await bei(30)).still, true);
  assert.equal(git.ausgeloest(), true);
  assert.equal(text(), gesperrt);
  assert.equal(u.probeLaeufe(), 1);
  assert.equal(g(u.betrieb, 'worktree', 'list').split('\n').length, 1, 'keine Reste');
  assert.equal((await bei(35)).stand, 'haengt');
  for (const min of [40, 90, 300]) assert.equal((await bei(min)).still, true);
  assert.equal(u.probeLaeufe(), 2);
});

test('Nachpruefung: scheitert npm ci, ist sie verbraucht - keine Schleife', async () => {
  const { u, bei, zustand, protokoll } = nachpruefAufbau();
  fs.writeFileSync(path.join(u.dev, 'package-lock.json'), '{kaputt');
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  for (const min of [0, 20, 25, 45, 300]) await bei(min);
  assert.equal(protokoll.filter(z => /^Probe rot \(npm ci\)/.test(z)).length, 2);
  assert.equal(zustand().gesperrt.nachpruefenAb, undefined);
});

test('Nachpruefung: gruen, aber das Uebernehmen scheitert dauerhaft - kein weiterer Testlauf', async () => {
  const { u, bei } = nachpruefAufbau({ rotBis: 1 });
  // Eine unversionierte Datei im Dienst-Ordner steht der neuen Version im Weg.
  fs.writeFileSync(path.join(u.betrieb, 'neu.txt'), 'liegt herum\n');
  u.aufMain('neu.txt', 'von main\n');
  await bei(0);
  for (const min of [20, 25, 30, 60]) assert.match((await bei(min)).grund, /git merge fehlgeschlagen/);
  assert.equal(u.probeLaeufe(), 2);
  fs.rmSync(path.join(u.betrieb, 'neu.txt'));
  assert.equal((await bei(65)).nachgezogen, true);
  assert.equal(u.probeLaeufe(), 2);
});

test('Nachpruefung: liegen eigene Aenderungen im Dienst-Ordner, bleibt die Wiederholung aufgehoben und laeuft nach dem Aufraeumen genau einmal', async () => {
  const { u, bei, text } = nachpruefAufbau({ rotBis: 2 });
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  await bei(0);
  const gesperrt = text();
  const datei = path.join(u.betrieb, 'docs/ai-dashboard/app.js');
  fs.writeFileSync(datei, 'eigene Aenderung\n');
  // Auch die eine Verschiebung wegen Last darf dabei nicht verbraucht werden.
  for (const min of [20, 25, 60]) assert.equal((await bei(min, { lastRuhig: () => false })).still, true);
  assert.equal(text(), gesperrt, 'Sperre und Wiederholung unveraendert');
  assert.equal(u.probeLaeufe(), 1);
  assert.equal(fs.readFileSync(datei, 'utf8'), 'eigene Aenderung\n');
  g(u.betrieb, 'checkout', '-q', '--', 'docs/ai-dashboard/app.js');
  assert.equal((await bei(65)).stand, 'haengt');
  assert.equal(u.probeLaeufe(), 2, 'nach dem Aufraeumen wirklich nachgeprueft');
  for (const min of [70, 90, 300]) assert.equal((await bei(min)).still, true);
  assert.equal(u.probeLaeufe(), 2, 'und nur einmal');
});

/** Stellt eine Huelle vor git: nach `scharf(befehl, n)` scheitert genau der n-te Aufruf `git -C <repo> <befehl>`. */
function gitScheitertEinmal(t) {
  const dir = tmp('git-huelle'), marke = path.join(dir, 'scheitern'), pfad = process.env.PATH;
  const echt = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  fs.writeFileSync(path.join(dir, 'git'), `#!/bin/sh
if [ -e "${marke}" ]; then
  read -r befehl n < "${marke}"
  if [ "$3" = "$befehl" ]; then
    if [ "$n" -le 1 ]; then rm "${marke}"; echo "fatal: gestellt" >&2; exit 128; fi
    echo "$befehl $((n - 1))" > "${marke}"
  fi
fi
exec "${echt}" "$@"
`, { mode: 0o755 });
  process.env.PATH = `${dir}${path.delimiter}${pfad}`;
  t.after(() => { process.env.PATH = pfad; fs.rmSync(dir, { recursive: true, force: true }); });
  return { scharf: (befehl = 'status', n = 1) => fs.writeFileSync(marke, `${befehl} ${n}\n`), ausgeloest: () => !fs.existsSync(marke) };
}

test('Nachpruefung: scheitert git status einmal, bleibt die Sperre nach roter Probe - vor, bei und nach der Wiederholung', async (t) => {
  const { u, bei, text } = nachpruefAufbau({ rotBis: 2 });
  const vorher = u.kopf();
  const status = gitScheitertEinmal(t);
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  await bei(0);
  const mitFehler = async (min) => {
    const stand = text();
    status.scharf();
    assert.equal((await bei(min)).still, true);
    assert.equal(status.ausgeloest(), true, 'der gestellte Fehler ist wirklich aufgetreten');
    assert.equal(text(), stand, 'Sperre und Wiederholung unveraendert');
  };
  await mitFehler(5);
  await mitFehler(20);
  assert.equal(u.probeLaeufe(), 1);
  assert.equal((await bei(25)).stand, 'haengt');
  assert.equal(u.probeLaeufe(), 2, 'die Wiederholung wird nachgeholt');
  await mitFehler(30);
  // Der dritte Lauf waere gruen: er darf nicht stattfinden.
  for (const min of [35, 60, 300]) assert.equal((await bei(min)).still, true);
  assert.equal(u.probeLaeufe(), 2);
  assert.equal(u.kopf(), vorher);
});

test('Nachpruefung: scheitert git status einmal nach gescheitertem Neustart, wird die defekte Version nicht erneut ausgerollt', async (t) => {
  const { u, s, bei, text } = nachpruefAufbau();
  const vorher = u.kopf();
  const status = gitScheitertEinmal(t);
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const antworten = [false, true];
  s.gesund = async () => (antworten.length ? antworten.shift() : true);
  assert.equal((await bei(0)).art, 'neustart');
  const gesperrt = text();
  const neustarts = s.neustarts.length;
  status.scharf();
  for (const min of [5, 10, 60]) assert.equal((await bei(min)).still, true);
  assert.equal(status.ausgeloest(), true, 'der gestellte Fehler ist wirklich aufgetreten');
  assert.equal(text(), gesperrt);
  assert.equal(s.neustarts.length, neustarts);
  assert.equal(u.probeLaeufe(), 1);
  assert.equal(u.kopf(), vorher);
});

test('Nachpruefung: wird der Dienst-Ordner erst nach der ersten Abfrage schmutzig, bleibt die Wiederholung aufgehoben und laeuft danach genau einmal', async () => {
  const { u, bei, text } = nachpruefAufbau({ rotBis: 2 });
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  await bei(0);
  // Einmal verschoben: auch dieser Vermerk muss den Ausstieg ueberstehen.
  await bei(20, { lastRuhig: () => false });
  const gesperrt = text();
  assert.match(gesperrt, /"verschoben": true/);
  // Die Lastabfrage liegt zwischen beiden Statusabfragen.
  const dazwischen = () => { fs.writeFileSync(path.join(u.betrieb, 'docs/ai-dashboard/app.js'), 'eigene Aenderung\n'); return true; };
  assert.equal((await bei(40, { lastRuhig: dazwischen })).still, true);
  assert.equal(text(), gesperrt);
  assert.equal(u.probeLaeufe(), 1);
  g(u.betrieb, 'checkout', '-q', '--', 'docs/ai-dashboard/app.js');
  assert.equal((await bei(45)).stand, 'haengt');
  assert.equal(u.probeLaeufe(), 2);
  for (const min of [50, 90, 300]) assert.equal((await bei(min)).still, true);
  assert.equal(u.probeLaeufe(), 2);
});

test('Nachpruefung: jeder Fehler zwischen Sperre und Probe laesst die Wiederholung stehen, danach laeuft sie genau einmal', async (t) => {
  const { u, bei, text, protokoll } = nachpruefAufbau({ rotBis: 2 });
  const git = gitScheitertEinmal(t);
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  await bei(0);
  const gesperrt = text();
  let min = 20;
  // Alle git-Aufrufe nach der ersten Statusabfrage, in der Reihenfolge des Ablaufs; `log` zweimal (PR-Zeilen, Buendeln).
  for (const [befehl, n] of [['status', 2], ['merge-tree', 1], ['log', 1], ['diff', 1], ['log', 2], ['commit-tree', 1]]) {
    git.scharf(befehl, n);
    assert.equal((await bei(min, { buendeln: { ruheMinuten: 0 } })).still, true, `${befehl} ${n}`);
    assert.equal(git.ausgeloest(), true, `${befehl} ${n}: der gestellte Fehler ist wirklich aufgetreten`);
    assert.equal(text(), gesperrt, `${befehl} ${n}: Sperre und Wiederholung unveraendert`);
    min += 5;
  }
  assert.equal((await bei(min, { lastRuhig: () => { throw new Error('Last nicht messbar'); } })).still, true);
  // Buendeln wartet noch: ebenfalls kein Verbrauch.
  assert.equal((await bei(min, { buendeln: { ruheMinuten: 1e9, hoechstensMinuten: 1e9 } })).still, true);
  assert.match(protokoll.at(-1), /aufgehoben: bündelt/);
  assert.equal(text(), gesperrt);
  assert.equal(u.probeLaeufe(), 1);
  assert.equal((await bei(min + 5)).stand, 'haengt');
  assert.equal(u.probeLaeufe(), 2);
  for (const m of [min + 10, min + 60, min + 300]) assert.equal((await bei(m)).still, true);
  assert.equal(u.probeLaeufe(), 2);
});

test('Nachpruefung: ohne eigene Vorgabe gilt die Lastschwelle von last:warten', async (t) => {
  const umgebung = { CI: process.env.CI, TP_LAST_AUS: process.env.TP_LAST_AUS, TP_LAST_SCHWELLE: process.env.TP_LAST_SCHWELLE };
  const { u, bei, zustand } = nachpruefAufbau({ rotBis: 1 });
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  await bei(0);
  try {
    for (const k of Object.keys(umgebung)) delete process.env[k];
    // Feste Messwerte statt der echten Last (die 0 sein kann): 10 Kerne, Grenze 6 je Kern = 60.
    let last = 60;
    t.mock.method(os, 'cpus', () => Array(10).fill({}));
    t.mock.method(os, 'loadavg', () => [last, 0, 0]);
    assert.equal((await bei(20, { lastRuhig: undefined })).still, true);
    assert.equal(zustand().gesperrt.verschoben, true);
    last = 59;
    assert.equal((await bei(40, { lastRuhig: undefined })).nachgezogen, true);
  } finally {
    for (const [k, v] of Object.entries(umgebung)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('Nachpruefung: der Startbefehl reicht den Schalter weiter, sonst nichts', async () => {
  const vorher = { dienst: process.env.TP_NACHZIEHEN_DIENST, neu: process.env.TP_NACHZIEHEN_NEU_PRUEFEN };
  const uebergeben = async (neu) => {
    process.env.TP_NACHZIEHEN_DIENST = '1';
    if (neu) process.env.TP_NACHZIEHEN_NEU_PRUEFEN = neu; else delete process.env.TP_NACHZIEHEN_NEU_PRUEFEN;
    let bekommen;
    assert.equal(await cli([], { starte: async (o) => { bekommen = o; return { stand: 'aktuell' }; } }), 0);
    return bekommen.neuPruefen;
  };
  try {
    assert.equal(await uebergeben(null), null);
    assert.equal(await uebergeben('1'), NEU_PRUEFEN);
  } finally {
    for (const [k, v] of [['TP_NACHZIEHEN_DIENST', vorher.dienst], ['TP_NACHZIEHEN_NEU_PRUEFEN', vorher.neu]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('Nachpruefung: gruen, aber keine ruhige Minute - Sperre weg, der naechste Lauf uebernimmt ohne neuen Test', async () => {
  const { u, bei, zustand } = nachpruefAufbau({ rotBis: 1 });
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  await bei(0);
  assert.equal((await bei(20, { ruhe: () => ({ ruhig: false, grund: 'Eingabe' }) })).stand, 'wartet');
  assert.equal(zustand().gesperrt, null);
  assert.equal((await bei(25)).nachgezogen, true);
  assert.equal(u.probeLaeufe(), 2);
});

test('Nachpruefung: bei hoher Last einmal verschoben, danach entfaellt sie', async () => {
  const last = () => false;
  const a = nachpruefAufbau({ rotBis: 1 });
  a.u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  await a.bei(0);
  assert.equal((await a.bei(20, { lastRuhig: last })).still, true);
  assert.equal(a.zustand().stand, 'haengt');
  assert.equal((await a.bei(39)).still, true, 'verschoben um volle 20 Minuten');
  assert.equal(a.u.probeLaeufe(), 1);
  assert.equal((await a.bei(40)).nachgezogen, true);

  const b = nachpruefAufbau({ rotBis: 1 });
  b.u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  await b.bei(0);
  await b.bei(20, { lastRuhig: last });
  await b.bei(40, { lastRuhig: last });
  for (const min of [45, 60, 600]) assert.equal((await b.bei(min)).still, true, 'auch bei ruhigem Rechner nicht mehr');
  assert.equal(b.u.probeLaeufe(), 1);
  assert.equal(b.protokoll.filter(z => /verschoben/.test(z)).length, 1);
  assert.equal(b.protokoll.filter(z => /entfällt/.test(z)).length, 1);
});

test('Nachpruefung: gescheiterter Neustart und Konflikt werden nie wiederholt', async () => {
  const { u, s, bei, zustand } = nachpruefAufbau();
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const antworten = [false, true];
  s.gesund = async () => (antworten.length ? antworten.shift() : true);
  assert.equal((await bei(0)).art, 'neustart');
  assert.equal(zustand().gesperrt.nachpruefenAb, undefined);
  assert.equal((await bei(60)).still, true);
  fs.writeFileSync(path.join(u.betrieb, 'docs/ai-dashboard/app.js'), 'betrieb\n');
  g(u.betrieb, 'commit', '-q', '-am', 'eigene Aenderung');
  u.aufMain('docs/ai-dashboard/app.js', 'main\n');
  assert.equal((await bei(70)).art, 'konflikt');
  assert.equal((await bei(200)).still, true);
  assert.equal(u.probeLaeufe(), 1);
});

// --- Diagnose fuer --status (#3621): die Aussagen werden am naechsten echten Lauf gemessen -----

test('Diagnose: Zeitlimit sperrt nicht - auch nach ueber einer Stunde prueft der naechste Lauf denselben Stand von selbst', async () => {
  const { u, bei, zustand } = nachpruefAufbau();
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  for (const min of [0, 61]) {
    const r = await bei(min, { probeZeitlimitMs: 1 });
    assert.equal(r.stand, 'wartet');
    assert.match(r.grund, /Zeitlimit/);
    assert.deepEqual(nachziehDiagnose(zustand()), { sperre: null, schritt: 'der nächste Lauf versucht es von selbst' });
  }
  assert.equal(zustand().wartetSeit, new Date(T0).toISOString(), 'die Wartezeit zaehlt ab dem ersten Zeitlimit');
  assert.equal(nachziehStand(u.privat, { jetzt: new Date(T0 + 62 * 60000) }).status, 'wartet');
  assert.equal((await bei(66)).nachgezogen, true, 'ohne neuen Commit uebernommen');
  assert.deepEqual(nachziehDiagnose(zustand()), { sperre: null, schritt: 'nichts zu tun' });
});

test('Diagnose: Last verhindert die erste Probe nicht; ein roter Test unter Last sperrt wie jede rote Probe', async () => {
  const { u, bei, zustand } = nachpruefAufbau({ rotBis: 1 });
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const r = await bei(0, { lastRuhig: () => { throw new Error('vor der ersten Probe wird die Last nicht gefragt'); } });
  assert.deepEqual([r.stand, r.art, u.probeLaeufe()], ['haengt', 'probe', 1]);
  const sagt = min => nachziehDiagnose(zustand(), { jetzt: new Date(T0 + min * 60000) });
  assert.equal(sagt(5).sperre, `main ${r.main} – Prüfung der neuen Version fehlgeschlagen (dashboard:test)`);
  assert.match(sagt(5).schritt, /Nachprüfung durch den Dienst, frühestens 2026-12-18T05:54:00\.000Z \(bei hoher Rechnerlast wird sie einmal verschoben/);
  assert.match(sagt(20).schritt, /fällig seit 2026-12-18T05:54/);
  const last = { lastRuhig: () => false };
  await bei(20, last);
  assert.match(sagt(25).schritt, /frühestens 2026-12-18T06:14.*schon einmal verschoben/);
  await bei(40, last);
  assert.match(sagt(45).schritt, /^ein neuer Commit auf main.*verbraucht, wegen Rechnerlast entfallen/);
  assert.equal((await bei(600)).still, true);
  assert.equal(u.probeLaeufe(), 1);
});

test('Diagnose: Sperre ohne Folgecommit - weder Zeit noch Lauf oder gruene Probe von Hand heben sie auf, nur ein neuer Commit', async () => {
  const { u, bei, text, zustand } = nachpruefAufbau({ rotBis: 1, an: false });
  const vorher = u.kopf();
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const rot = await bei(0);
  const gesperrt = text();
  // 5 h 41 min wie am 18.12.2026; ab dem zweiten Lauf waere die Probe gruen.
  for (const min of [5, 341]) assert.equal((await bei(min)).still, true);
  assert.equal((await bei(342, { probe: true })).stand, 'probe-gruen');
  assert.equal((await bei(343)).still, true);
  assert.equal(text(), gesperrt, 'auch die gruene Probe von Hand aendert den Zustand nicht');
  assert.equal(u.kopf(), vorher);
  assert.deepEqual(nachziehDiagnose(zustand()), { sperre: `main ${rot.main} – ${rot.grund}`, schritt: 'ein neuer Commit auf main; ein Lauf von Hand hebt die Sperre nicht auf' });
  assert.match(statusText(zustand()), /^Stand: haengt – Prüfung.*\nSperre: main [0-9a-f]{8} – Prüfung der neuen Version fehlgeschlagen.*\nNächster Schritt: ein neuer Commit auf main/);
  u.aufMain('docs/ai-dashboard/app.js', 'drei\n');
  assert.equal((await bei(350)).nachgezogen, true);
  assert.match(statusText(zustand()), /^Stand: aktuell\nSperre: keine\nNächster Schritt: nichts zu tun\n/);
});

test('Diagnose: „wartet“ verdeckt keine bestehende Sperre (Bibliothekstausch abgebrochen)', async () => {
  const { u, bei, zustand } = nachpruefAufbau({ rotBis: 1, an: false });
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const rot = await bei(0);
  for (const d of ['node_modules', MODULE_VORHER]) fs.mkdirSync(path.join(u.betrieb, d));
  fs.writeFileSync(path.join(u.betrieb, MODULE_HEAD), u.kopf());
  assert.equal((await bei(5, { ruhe: () => ({ ruhig: false, grund: 'Eingabe' }) })).stand, 'wartet');
  // Danach laeuft jeder Lauf in die Sperre und schreibt nichts: gespeichert bleibt „wartet“.
  for (const min of [10, 300]) assert.equal((await bei(min)).still, true);
  assert.equal(zustand().stand, 'wartet');
  assert.equal(nachziehDiagnose(zustand()).sperre, `main ${rot.main} – ${rot.grund}`);
});

test('Diagnose: verbrauchte Nachpruefung, Sperre eines aelteren Stands und Handgriffe am Dienst-Ordner', () => {
  const g = { main: 'aaaa', grund: 'rot' };
  const d = z => nachziehDiagnose({ main: 'aaaa', ...z });
  assert.match(d({ stand: 'haengt', art: 'probe', gesperrt: g, nachgeprueft: 'aaaa' }).schritt, /verbraucht\)$/);
  assert.doesNotMatch(d({ stand: 'haengt', art: 'probe', gesperrt: g, nachgeprueft: 'vorher' }).schritt, /verbraucht/, 'Nachpruefung eines aelteren Stands zaehlt nicht');
  assert.equal(d({ stand: 'wartet', main: 'bbbb', gesperrt: g }).sperre, null, 'Sperre gilt nur fuer ihren eigenen main-Stand');
  assert.match(d({ stand: 'wartet', gesperrt: null, getestet: { ok: true } }).schritt, /von selbst \(Prüfung war schon grün\)/);
  for (const art of ['arbeitskopie', 'zweig']) assert.match(d({ stand: 'haengt', art, gesperrt: null }).schritt, /^Dienst-Ordner von Hand/);
  assert.match(d({ stand: 'haengt', art: 'fehler', gesperrt: null }).schritt, /^der nächste Lauf/);
  assert.match(statusText({ version: 1, verlauf: [] }), /^Stand: nie gelaufen\nSperre: keine\nNächster Schritt: noch kein Lauf gespeichert/);
});

test('Ablauf: antwortet das Dashboard nach dem Update nicht, laeuft wieder der bisherige Stand', async () => {
  const u = aufbau();
  const s = steuerung({ gesund: [false, true] });
  const vorher = u.kopf();
  u.aufMain('docs/ai-dashboard/app.js', 'kaputt\n');
  const r = await lauf(u, s);
  assert.equal(r.stand, 'haengt');
  assert.match(r.grund, /startete das Dashboard nicht – der bisherige Stand läuft wieder/);
  assert.equal(u.kopf(), vorher);
  assert.equal(fs.readFileSync(path.join(u.betrieb, 'docs/ai-dashboard/app.js'), 'utf8'), 'eins\n');
  assert.deepEqual(s.neustarts, ['net.teppich-paradies.dashboard', 'net.teppich-paradies.dashboard']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(u.privat, 'betrieb-nachziehen.json'), 'utf8')).gesperrt.grund, r.grund);
});

test('Ablauf: ohne Ruhe wird gewartet, der gruene Test gilt beim naechsten Lauf weiter', async () => {
  const u = aufbau();
  const s = steuerung();
  const vorher = u.kopf();
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const w = await lauf(u, s, { ruhe: () => ({ ruhig: false, grund: 'Codex-Automation muster laeuft' }) });
  assert.equal(w.stand, 'wartet');
  assert.match(w.grund, /Codex-Automation muster laeuft/);
  assert.equal(u.kopf(), vorher);
  assert.equal(s.neustarts.length, 0);
  assert.equal((await lauf(u, s)).nachgezogen, true);
  assert.equal(u.probeLaeufe(), 1, 'derselbe Baum wird nicht noch einmal getestet');
});

test('Tausch-Marke: Probe und Warten auf Ruhe halten keine Routine auf, Tausch und Neustart schon', async () => {
  const u = aufbau();
  const s = steuerung();
  const waehrendWarten = [];
  let beimNeustart = null;
  s.neustart = l => { beimNeustart = nachziehenAktiv(u.privat); s.neustarts.push(l); };
  let runden = 0;
  const ruhe = () => {
    waehrendWarten.push(nachziehenAktiv(u.privat));
    return (runden += 1) > 1 ? { ruhig: true } : { ruhig: false, grund: 'Eingabe im Dashboard' };
  };
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const r = await lauf(u, s, { ruhe, warteMs: 60000 });
  assert.equal(r.nachgezogen, true);
  assert.deepEqual(waehrendWarten, [false, false], 'beim Warten auf Ruhe darf eine Routine starten');
  assert.equal(beimNeustart, true, 'beim Neustart setzt eine Routine aus');
  assert.equal(nachziehenAktiv(u.privat), false);
  assert.ok(!fs.existsSync(tauschMarke(u.privat)), 'Marke nach dem Lauf weg');
});

test('Tausch-Marke: nimmt eine Routine ihre Sperre zwischen Ruhe-Pruefung und Marke, wartet das Nachziehen', async () => {
  const u = aufbau();
  const s = steuerung();
  const vorher = u.kopf();
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  let routine = null;
  const ruhe = () => { routine ||= nimmSperre(sperrPfad(u.privat, 'fehlermeldungen')); return { ruhig: true }; };
  const w = await lauf(u, s, { ruhe });
  assert.equal(w.stand, 'wartet');
  assert.match(w.grund, /Claude-Routine fehlermeldungen läuft/);
  assert.equal(u.kopf(), vorher);
  assert.equal(s.neustarts.length, 0);
  assert.ok(!fs.existsSync(tauschMarke(u.privat)), 'Marke wieder frei');
  routine.freigeben();
  assert.equal((await lauf(u, s)).nachgezogen, true);
  assert.equal(u.probeLaeufe(), 1, 'der gruene Test gilt weiter');
});

test('Tausch-Marke: auch der Zuruecktausch nach einem Abbruch sieht eine eben gestartete Routine', async () => {
  const u = aufbau();
  const stand = () => fs.readFileSync(path.join(u.betrieb, 'node_modules', 'stand.txt'), 'utf8');
  fs.mkdirSync(path.join(u.betrieb, 'node_modules'));
  fs.writeFileSync(path.join(u.betrieb, 'node_modules', 'stand.txt'), 'alt');
  fs.mkdirSync(path.join(u.betrieb, MODULE_NEU));
  fs.writeFileSync(path.join(u.betrieb, MODULE_NEU, 'stand.txt'), 'neu');
  moduleTauschen(u.betrieb, { head: u.kopf() });
  let routine = null;
  const ruhe = () => { routine ||= nimmSperre(sperrPfad(u.privat, 'fehlermeldungen')); return { ruhig: true }; };
  const w = await lauf(u, steuerung(), { ruhe });
  assert.equal(w.stand, 'wartet');
  assert.match(w.grund, /abgebrochenen Laufs/);
  assert.equal(stand(), 'neu', 'waehrend der Routine wird nichts getauscht');
  assert.ok(!fs.existsSync(tauschMarke(u.privat)));
  routine.freigeben();
  assert.equal((await lauf(u, steuerung())).stand, 'aktuell');
  assert.equal(stand(), 'alt');
});

test('Ablauf: eigene Aenderungen im Dienst-Ordner, falscher Zweig und Probe von Hand aendern nichts', async () => {
  const u = aufbau();
  const s = steuerung();
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  const vorher = u.kopf();
  const probe = await lauf(u, s, { probe: true });
  assert.equal(probe.stand, 'probe-gruen');
  assert.equal(u.kopf(), vorher);
  assert.ok(!fs.existsSync(path.join(u.privat, 'betrieb-nachziehen.json')), 'Probe schreibt keinen Zustand');
  fs.writeFileSync(path.join(u.betrieb, 'package.json'), '{}');
  const schmutzig = await lauf(u, s);
  assert.equal(schmutzig.stand, 'haengt');
  assert.match(schmutzig.grund, /eigene Änderungen \(package\.json\)/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(u.privat, 'betrieb-nachziehen.json'), 'utf8')).gesperrt, null);
  g(u.betrieb, 'checkout', '-q', '--', 'package.json');
  g(u.betrieb, 'checkout', '-q', '--detach');
  assert.match((await lauf(u, s)).grund, /losgelöst/);
  assert.equal(s.neustarts.length, 0);
});

test('GitHub nicht erreichbar: ein gesperrter Stand haengt mit seinem Grund weiter, ohne Sperre wird gewartet', async () => {
  const u = aufbau();
  const s = steuerung();
  const t0 = Date.parse('2026-12-18T05:34:00Z');
  const uhr = min => new Date(t0 + min * 60000);
  const bei = (min, extra = {}) => lauf(u, s, { jetzt: () => uhr(min), ...extra });
  const adresse = g(u.betrieb, 'remote', 'get-url', 'origin');
  const netz = an => g(u.betrieb, 'remote', 'set-url', 'origin', an ? adresse : path.join(u.privat, 'gibt-es-nicht'));
  const text = () => fs.readFileSync(path.join(u.privat, 'betrieb-nachziehen.json'), 'utf8');

  // Ohne Sperre wie bisher: warten.
  netz(false);
  const frei = await bei(0);
  assert.equal(frei.stand, 'wartet');
  assert.match(frei.grund, /main nicht erreichbar/);
  netz(true);

  u.aufMain('ROT', 'x');
  const rot = await bei(5);
  assert.equal(rot.stand, 'haengt');
  const gesperrt = text();
  netz(false);
  for (const min of [10, 15, 180]) assert.deepEqual(await bei(min), { stand: 'haengt', grund: rot.grund, still: true });
  assert.match((await bei(15, { probe: true })).grund, /main nicht erreichbar/, 'eine Probe von Hand nennt den echten Grund');
  assert.equal(text(), gesperrt, 'der Ausfall aendert den gemerkten Stand nicht');
  const meldung = nachziehStand(u.privat, { jetzt: uhr(200) });
  assert.deepEqual([meldung.status, meldung.art, meldung.grund], ['fehler', 'probe', rot.grund], 'auch nach Stunden derselbe Text');

  // Netz wieder da: Sperre wie bisher, erst der naechste Commit wird geprueft und uebernommen.
  netz(true);
  assert.equal((await bei(205)).still, true);
  assert.equal(u.probeLaeufe(), 1);
  fs.rmSync(path.join(u.dev, 'ROT'));
  u.aufMain('docs/ai-dashboard/app.js', 'repariert\n');
  assert.equal((await bei(210)).nachgezogen, true);
  assert.equal(JSON.parse(text()).gesperrt, null);
});

test('GitHub nicht erreichbar: eine alte Sperre zaehlt nicht, wenn der Stand inzwischen nur wartet', async () => {
  const u = aufbau();
  const s = steuerung();
  u.aufMain('ROT', 'x');
  await lauf(u, s);
  fs.rmSync(path.join(u.dev, 'ROT'));
  u.aufMain('docs/ai-dashboard/app.js', 'zwei\n');
  assert.equal((await lauf(u, s, { probeZeitlimitMs: 1 })).stand, 'wartet', 'neuer Commit, Probe am Zeitlimit');
  g(u.betrieb, 'remote', 'set-url', 'origin', path.join(u.privat, 'gibt-es-nicht'));
  const r = await lauf(u, s);
  assert.equal(r.stand, 'wartet');
  assert.match(r.grund, /main nicht erreichbar/);
});

test('Sperre: lebender Lauf blockiert, toter oder uralter nicht', () => {
  const dir = tmp('sperre');
  const datei = path.join(dir, 'betrieb-nachziehen.lock');
  assert.equal(sperreNehmen(datei), true);
  assert.equal(sperreNehmen(datei), false, 'eigener, lebender Prozess haelt die Sperre');
  assert.equal(sperreVerwaist(datei), false);
  alt(datei, SPERRE_ALT_MS / 1000 + 60);
  assert.equal(sperreVerwaist(datei), true, 'aelter als jeder Lauf: auch eine wiederverwendete PID blockiert nicht');
  fs.writeFileSync(datei, '999999999');
  assert.equal(sperreVerwaist(datei), true, 'Prozess gibt es nicht mehr');
  assert.equal(sperreNehmen(datei), true);
  assert.equal(fs.readFileSync(datei, 'utf8'), String(process.pid));
});

test('Konflikt traegt die Art fuer die Oberflaeche, Einzelheiten bleiben im Grund', async () => {
  const u = aufbau();
  fs.writeFileSync(path.join(u.betrieb, 'docs/ai-dashboard/app.js'), 'betrieb\n');
  g(u.betrieb, 'commit', '-q', '-am', 'eigene Aenderung');
  u.aufMain('docs/ai-dashboard/app.js', 'main\n');
  await lauf(u, steuerung());
  const stand = nachziehStand(u.privat);
  assert.equal(stand.art, 'konflikt');
  assert.match(stand.grund, /app\.js/);
});

test('CLI: im Dienst still bei Wiederholungen, von Hand immer mit Antwort', () => {
  const privat = tmp('cli');
  const skript = new URL('../scripts/betrieb-nachziehen.mjs', import.meta.url).pathname;
  // Ein Zweig, den es nicht gibt: auch im Dienst-Checkout selbst haengt jeder Lauf sofort, nichts wird geholt oder neu gestartet.
  const starte = env => spawnSync(process.execPath, [skript], { encoding: 'utf8', env: { ...process.env, TP_PRIVAT_DIR: privat, TP_NACHZIEHEN_ZWEIG: 'test-zweig-gibt-es-nicht', ...env } });
  const erst = starte({ TP_NACHZIEHEN_DIENST: '1' });
  assert.equal(erst.status, 1);
  assert.match(erst.stdout, /haengt: Arbeitskopie steht auf/);
  assert.equal(starte({ TP_NACHZIEHEN_DIENST: '1' }).stdout, '', 'derselbe Stand wird im Dienst nicht wiederholt');
  assert.match(starte({ TP_NACHZIEHEN_DIENST: '' }).stdout, /haengt: Arbeitskopie steht auf/);
  assert.match(spawnSync(process.execPath, [skript, '--status'], { encoding: 'utf8', env: { ...process.env, TP_PRIVAT_DIR: privat } }).stdout, /^Stand: haengt/);
});

test('Bibliotheken: Tausch per Umbenennen, Rueckweg ohne Netz, Reste eines Abbruchs', () => {
  const repo = tmp('module');
  const lies = ordner => fs.readFileSync(path.join(repo, ordner, 'stand.txt'), 'utf8');
  const lege = (ordner, inhalt) => { fs.mkdirSync(path.join(repo, ordner)); fs.writeFileSync(path.join(repo, ordner, 'stand.txt'), inhalt); };
  lege('node_modules', 'alt');
  assert.throws(() => moduleTauschen(repo), /fehlen/);
  assert.equal(lies('node_modules'), 'alt', 'ohne getestete Bibliotheken bleibt alles, wie es ist');
  lege(MODULE_NEU, 'neu');
  const t = moduleTauschen(repo);
  assert.equal(lies('node_modules'), 'neu');
  t.zurueck();
  assert.equal(lies('node_modules'), 'alt');
  assert.deepEqual(fs.readdirSync(repo), ['node_modules']);
  lege(MODULE_NEU, 'neu');
  moduleTauschen(repo).aufraeumen();
  assert.deepEqual(fs.readdirSync(repo), ['node_modules']);
  // Abbruch zwischen den beiden Umbenennungen: node_modules fehlt, der alte Stand kommt zurueck.
  fs.renameSync(path.join(repo, 'node_modules'), path.join(repo, MODULE_VORHER));
  lege(MODULE_NEU, 'halb');
  moduleReste(repo);
  assert.equal(lies('node_modules'), 'neu');
  assert.deepEqual(fs.readdirSync(repo), ['node_modules']);

  // Abbruch nach dem Tausch, aber vor dem Vorspulen: HEAD steht noch auf der Marke.
  // Zurueckgetauscht wird erst in Ruhe (laufende Routine, #1711); bis dahin bleibt alles liegen.
  fs.writeFileSync(path.join(repo, 'node_modules', 'stand.txt'), 'alt');
  lege(MODULE_NEU, 'neu');
  moduleTauschen(repo, { head: 'aaaa' });
  assert.equal(moduleReste(repo, { head: 'aaaa', darfTauschen: () => false }), 'wartet');
  assert.equal(lies('node_modules'), 'neu');
  assert.ok(fs.existsSync(path.join(repo, MODULE_VORHER)) && fs.existsSync(path.join(repo, MODULE_HEAD)), 'nichts geloescht, solange es nicht ruhig ist');
  assert.equal(moduleReste(repo, { head: 'aaaa', darfTauschen: () => true }), null);
  assert.equal(lies('node_modules'), 'alt', 'neue Bibliotheken unter altem Stand werden zurueckgenommen');
  assert.deepEqual(fs.readdirSync(repo), ['node_modules']);
  // Abbruch nach dem Vorspulen: die neuen Bibliotheken passen zum neuen HEAD und bleiben.
  lege(MODULE_NEU, 'neu');
  moduleTauschen(repo, { head: 'aaaa' });
  moduleReste(repo, { head: 'bbbb' });
  assert.equal(lies('node_modules'), 'neu');
  assert.deepEqual(fs.readdirSync(repo), ['node_modules']);

  // Scheitert das zweite Umbenennen, steht sofort wieder der alte Ordner da.
  lege(MODULE_NEU, 'kaputt');
  let n = 0;
  const umbenennen = (a, b) => { if (++n === 2) throw Object.assign(new Error('EIO'), { code: 'EIO' }); fs.renameSync(a, b); };
  assert.throws(() => moduleTauschen(repo, { head: 'bbbb', umbenennen }), /EIO/);
  assert.equal(lies('node_modules'), 'neu');
  assert.ok(!fs.existsSync(path.join(repo, MODULE_HEAD)));
});

test('Ablauf: neue Bibliotheken kommen getestet aus der Probe, nie per npm ci im laufenden Betrieb', async () => {
  const u = aufbau();
  const npmOffline = (cwd, ...args) => execFileSync('npm', [...args, '--offline', '--no-audit', '--no-fund'], { cwd, stdio: 'ignore' });
  // Lokale Bibliothek, als Kopie installiert (install-links): so liegt sie wirklich in node_modules.
  // Die Probe schreibt eine Marke hinein; ein npm ci im Betrieb haette sie geloescht.
  const marke = "node -e \"require('fs').appendFileSync(process.env.TP_PROBE_ZAEHLER,'x');require('fs').writeFileSync('node_modules/.aus-der-probe',process.cwd())\"";
  const version = v => {
    fs.mkdirSync(path.join(u.dev, 'vendor', 'testmod'), { recursive: true });
    fs.writeFileSync(path.join(u.dev, 'vendor', 'testmod', 'package.json'), JSON.stringify({ name: 'testmod', version: v }));
    fs.rmSync(path.join(u.dev, 'package-lock.json'), { force: true });
    npmOffline(u.dev, 'install', '--package-lock-only');
    g(u.dev, 'add', '-A'); g(u.dev, 'commit', '-q', '-m', `testmod ${v}`); g(u.dev, 'push', '-q', 'origin', 'main');
  };
  fs.writeFileSync(path.join(u.dev, '.npmrc'), 'install-links=true\n');
  fs.writeFileSync(path.join(u.dev, 'package.json'), JSON.stringify({ name: 'probe', private: true,
    dependencies: { testmod: 'file:vendor/testmod' },
    scripts: { 'dashboard:test': marke, 'operations:test': 'node -e 0', 'social:test': 'node -e 0' } }, null, 2));
  version('1.0.0');
  const imBetrieb = () => JSON.parse(fs.readFileSync(path.join(u.betrieb, 'node_modules', 'testmod', 'package.json'), 'utf8')).version;
  const herkunft = () => fs.readFileSync(path.join(u.betrieb, 'node_modules', '.aus-der-probe'), 'utf8');
  const reste = () => fs.readdirSync(u.betrieb).filter(d => d.startsWith('.nachziehen-'));

  const s = steuerung();
  assert.equal((await lauf(u, s)).nachgezogen, true);
  assert.equal(imBetrieb(), '1.0.0');
  assert.deepEqual(s.neustarts, ['net.teppich-paradies.dashboard', 'net.teppich-paradies.sync', 'net.teppich-paradies.social', 'net.teppich-paradies.auszug-telegram', 'net.teppich-paradies.whatsapp-dolmetscher']);

  // Ohne Ruhe wird gewartet; die aufgehobenen Bibliotheken bleiben nicht liegen und werden neu geprueft.
  version('2.0.0');
  const vorher = herkunft();
  assert.equal((await lauf(u, s, { ruhe: () => ({ ruhig: false, grund: 'Codex' }) })).stand, 'wartet');
  assert.deepEqual(reste(), []);
  assert.equal(imBetrieb(), '1.0.0');
  const probenVorher = u.probeLaeufe();
  assert.equal((await lauf(u, s)).nachgezogen, true);
  assert.equal(u.probeLaeufe(), probenVorher + 1, 'neue Bibliotheken werden fuer den Tausch frisch installiert');
  assert.equal(imBetrieb(), '2.0.0');
  assert.notEqual(herkunft(), vorher, 'node_modules stammt aus der letzten Probe');
  assert.deepEqual(reste(), []);

  // Rueckweg: alte Bibliotheken zurueck, ohne npm und ohne Netz.
  const zwei = herkunft();
  version('3.0.0');
  const r = await lauf(u, steuerung({ gesund: [false, true, true, true, true] }));
  assert.equal(r.stand, 'haengt');
  assert.match(r.grund, /der bisherige Stand läuft wieder/);
  assert.equal(imBetrieb(), '2.0.0');
  assert.equal(herkunft(), zwei);
  assert.deepEqual(reste(), []);
  assert.equal(g(u.betrieb, 'status', '--porcelain', '--untracked-files=no'), '');
});

test('Ablauf: Reste eines abgebrochenen Tauschs werden erst in Ruhe zurueckgenommen', async () => {
  const u = aufbau();
  const stand = () => fs.readFileSync(path.join(u.betrieb, 'node_modules', 'stand.txt'), 'utf8');
  fs.mkdirSync(path.join(u.betrieb, 'node_modules'));
  fs.writeFileSync(path.join(u.betrieb, 'node_modules', 'stand.txt'), 'alt');
  fs.mkdirSync(path.join(u.betrieb, MODULE_NEU));
  fs.writeFileSync(path.join(u.betrieb, MODULE_NEU, 'stand.txt'), 'neu');
  // Lauf stuerzt nach dem Tausch ab, bevor er vorspult: HEAD steht noch auf der Marke.
  moduleTauschen(u.betrieb, { head: u.kopf() });
  const s = steuerung();
  const w = await lauf(u, s, { ruhe: () => ({ ruhig: false, grund: 'Claude-Routine fehlermeldungen läuft' }) });
  assert.equal(w.stand, 'wartet');
  assert.match(w.grund, /abgebrochenen Laufs/);
  assert.equal(stand(), 'neu', 'waehrend einer Routine wird nichts getauscht');
  assert.equal((await lauf(u, s)).stand, 'aktuell');
  assert.equal(stand(), 'alt');
  assert.deepEqual(fs.readdirSync(u.betrieb).filter(d => d.startsWith('.nachziehen-')), []);
  assert.equal(s.neustarts.length, 0);
});
