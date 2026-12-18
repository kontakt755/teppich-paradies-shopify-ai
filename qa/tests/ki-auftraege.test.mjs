// Tests fuer scripts/ki-auftraege.mjs (Register, Sperren, Schleifenschutz) und die
// Gegenrichtung in scripts/ki-austausch.mjs (Codex -> Claude: Aufruf, Optionen, Schutzgrenzen).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  uebernehmen, anlegen, aendern, lesen, liste, startPruefen, verwaisteMarkieren, grenzen, textHash, neueId, gueltigeId, exitFuer, lebt, zeile,
} from '../../scripts/ki-auftraege.mjs';
import {
  argumente, claudeAufruf, claudeModell, CLAUDE_SANDBOX, kopfUmsetzen, umsetzenKopie, umsetzenFaden, vonErkennen, auftragsArt,
} from '../../scripts/ki-austausch.mjs';

const ordner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ki-auftraege-'));
const basis = (o = {}) => ({ art: 'umsetzen', an: 'claude', thema: 'x1', hash: textHash(o.text ?? 'a'), von: 'codex', tiefe: 0, ...o });

test('ID und Hash: Format stabil, Leerraum egal', () => {
  assert.ok(gueltigeId(neueId()));
  assert.equal(gueltigeId('../etc/passwd'), false);
  assert.equal(textHash(' a   b '), textHash('a b'));
  assert.notEqual(textHash('a'), textHash('b'));
});

test('anlegen/lesen/aendern: Auftrag bleibt als Datei erhalten', () => {
  const o = ordner();
  const a = anlegen(o, basis());
  assert.equal(a.status, 'wartet');
  assert.equal(lesen(o, a.id).thema, 'x1');
  aendern(o, a.id, { status: 'fertig' });
  assert.equal(lesen(o, a.id).status, 'fertig');
  assert.equal(liste(o).length, 1);
  assert.equal(lesen(o, 'a20200101000000-0000'), null);
  assert.throws(() => lesen(o, '../x'), /Ungueltige/);
});

test('keine doppelte Bearbeitung: gleiche Art und Thema, solange es laeuft', () => {
  const o = ordner();
  const a = anlegen(o, basis({ text: '1' }));
  aendern(o, a.id, { status: 'laeuft', pid: process.pid });
  assert.throws(() => anlegen(o, basis({ text: '2' })), /Doppelte Bearbeitung/);
  assert.doesNotThrow(() => anlegen(o, basis({ text: '3', thema: 'x2' })), 'anderes Thema ist frei');
  aendern(o, a.id, { status: 'fertig' });
  assert.doesNotThrow(() => anlegen(o, basis({ text: '4' })), 'nach dem Ende wieder frei');
});

test('Parallelgrenze und Tagesgrenze', () => {
  const o = ordner();
  const g = { parallel: 2, tag: 3, wiederholungMinuten: 10 };
  for (const t of ['a', 'b']) { const x = anlegen(o, basis({ thema: t, text: t }), { grenze: g }); aendern(o, x.id, { status: 'laeuft', pid: process.pid }); }
  assert.throws(() => anlegen(o, basis({ thema: 'c', text: 'c' }), { grenze: g }), /gleichzeitige/);
  for (const x of liste(o)) aendern(o, x.id, { status: 'fertig' });
  anlegen(o, basis({ thema: 'c', text: 'c' }), { grenze: g }); // dritter in 24 h
  assert.throws(() => anlegen(o, basis({ thema: 'd', text: 'd' }), { grenze: g }), (x) => x.exitCode === 4 && /Tagesgrenze/.test(x.message));
  // andere Ziel-KI zaehlt getrennt
  assert.doesNotThrow(() => anlegen(o, basis({ an: 'codex', thema: 'd', text: 'd' }), { grenze: g }));
});

test('Wiederholungsschutz: derselbe Auftrag binnen 10 Minuten, ausser nach Fehler oder bei Fortsetzung', () => {
  const o = ordner();
  const g = grenzen({});
  const a = anlegen(o, basis({ art: 'frage', thema: 'f', text: 'gleich' }), { grenze: g });
  aendern(o, a.id, { status: 'fertig' });
  assert.throws(() => anlegen(o, basis({ art: 'frage', thema: 'f', text: 'gleich' }), { grenze: g }), /Wiederholungsschutz/);
  assert.doesNotThrow(() => anlegen(o, basis({ art: 'frage', thema: 'f', text: 'gleich', fortsetzung: true }), { grenze: g }));
  const o2 = ordner();
  const b = anlegen(o2, basis({ art: 'frage', thema: 'f', text: 'gleich' }), { grenze: g });
  aendern(o2, b.id, { status: 'fehler' });
  assert.doesNotThrow(() => anlegen(o2, basis({ art: 'frage', thema: 'f', text: 'gleich' }), { grenze: g }), 'nach einem Fehler darf es nochmal');
});

test('Schleifenschutz: aus einer KI-Sitzung (Tiefe >= 1) keine Umsetzung und kein Hintergrundauftrag', () => {
  const o = ordner();
  assert.throws(() => startPruefen(o, basis({ tiefe: 1 })), /Schleifenschutz/);
  assert.throws(() => startPruefen(o, basis({ art: 'frage', tiefe: 1, hintergrund: true })), /Schleifenschutz/);
  assert.doesNotThrow(() => startPruefen(o, basis({ art: 'frage', tiefe: 1 })), 'eine Rueckfrage ist erlaubt');
});

test('verwaiste Auftraege: toter Prozess wird "unterbrochen", lebender bleibt', () => {
  const o = ordner();
  const tot = anlegen(o, basis({ thema: 'tot', text: 't' }));
  aendern(o, tot.id, { status: 'laeuft', pid: 2 ** 22 + 12345 }); // gibt es nicht
  const lebend = anlegen(o, basis({ thema: 'lebt', text: 'l' }));
  aendern(o, lebend.id, { status: 'laeuft', pid: process.pid });
  const m = verwaisteMarkieren(o);
  assert.deepEqual(m.map((x) => x.id), [tot.id]);
  assert.equal(lesen(o, tot.id).status, 'unterbrochen');
  assert.equal(lesen(o, lebend.id).status, 'laeuft');
  assert.equal(lebt(process.pid), true);
  assert.equal(lebt(null), false);
});

test('exitFuer und zeile: Exit-Codes fuer den Aufrufer', () => {
  assert.equal(exitFuer('fertig'), 0);
  assert.equal(exitFuer('laeuft'), 2);
  assert.equal(exitFuer('wartet'), 2);
  assert.equal(exitFuer('kontingent'), 3);
  for (const s of ['fehler', 'zeitlimit', 'abgebrochen', 'unterbrochen']) assert.equal(exitFuer(s), 1);
  assert.match(zeile({ id: 'a1', status: 'fertig', von: 'codex', an: 'claude', art: 'umsetzen', thema: 'x', runde: 2, angelegt: '2026-12-14T13:00:00Z' }), /umsetzen x/);
});

test('grenzen: Standard und Umgebung', () => {
  assert.deepEqual(grenzen({}), { parallel: 2, tag: 24, wiederholungMinuten: 10 });
  assert.equal(grenzen({ TP_KI_MAX_PARALLEL: '3', TP_KI_MAX_TAG: '5' }).tag, 5);
  assert.equal(grenzen({ TP_KI_MAX_PARALLEL: 'x' }).parallel, 2);
});

// ---- Gegenrichtung Codex -> Claude ----

test('claudeAufruf: Fragen nur lesend, ohne MCP-Server; Umsetzen mit Sandbox, nie dangerously-skip', () => {
  const f = claudeAufruf({});
  assert.equal(f[f.indexOf('--permission-mode') + 1], 'plan');
  assert.ok(f.includes('--strict-mcp-config'), 'keine Shopify-/Postfach-Werkzeuge fuer die andere KI');
  const u = claudeAufruf({ schreiben: true, modell: 'sonnet', aufwand: 'low', id: 's9' });
  assert.equal(u[u.indexOf('--permission-mode') + 1], 'acceptEdits');
  const einst = JSON.parse(u[u.indexOf('--settings') + 1]);
  assert.deepEqual(einst.sandbox, CLAUDE_SANDBOX.sandbox);
  assert.deepEqual(einst.permissions.deny, ['WebFetch', 'WebSearch']);
  assert.equal(u[u.indexOf('--setting-sources') + 1], 'user', 'Projekteinstellungen der Kopie (Hooks, pauschale Freigaben) werden nicht geladen');
  assert.ok(u.includes('--disallowedTools') && u.includes('WebFetch'));
  assert.equal(f[f.indexOf('--setting-sources') + 1], 'user', 'auch Fragen und Reviews laden keine Projekteinstellungen der Kopie');
  assert.ok(JSON.parse(f[f.indexOf('--settings') + 1]).sandbox.enabled, 'auch Fragen laufen in der Sandbox (Plan-Modus sperrt Bash nicht)');
  const h = JSON.parse(claudeAufruf({ schreiben: true, haupt: '/haupt' }).at(claudeAufruf({ schreiben: true, haupt: '/haupt' }).indexOf('--settings') + 1));
  assert.deepEqual(h.hooks.PreToolUse[0].hooks.map((x) => x.command), ['git-gh-guard.mjs', 'theme-delete-guard.mjs', 'shopify-cli-guard.mjs', 'deploy-command-guard.mjs'].map((n) => `node "/haupt/.claude/hooks/${n}"`), 'Schutz-Hooks aus dem Hauptcheckout');
  assert.equal(CLAUDE_SANDBOX.sandbox.enabled, true);
  assert.equal(CLAUDE_SANDBOX.sandbox.allowUnsandboxedCommands, false);
  assert.equal(u.at(-2), '--resume');
  for (const x of [f, u]) {
    assert.ok(!x.includes('--dangerously-skip-permissions') && !x.includes('--allow-dangerously-skip-permissions') && !x.includes('bypassPermissions'));
  }
});

test('claudeModell: sonnet fuer Fragen und Umsetzen, opus fuer Reviews, Override gewinnt', () => {
  assert.equal(claudeModell('frage'), 'sonnet');
  assert.equal(claudeModell('umsetzen'), 'sonnet');
  assert.equal(claudeModell('review'), 'opus');
  assert.equal(claudeModell('review', 'haiku'), 'haiku');
  assert.equal(claudeModell('frage', undefined, { TP_KI_CLAUDE_MODELL: 'opus' }), 'opus');
});

test('argumente: umsetzen und review koennen Claude beauftragen, Auftragsbefehle', () => {
  const u = argumente(['umsetzen', 'x1', 'Auftrag', '--durch', 'claude', '--hintergrund']);
  assert.deepEqual(u, { befehl: 'umsetzen', thema: 'x1', frage: 'Auftrag', durch: 'claude', hintergrund: true });
  assert.equal(argumente(['review', '12', '--durch', 'claude']).durch, 'claude');
  assert.throws(() => argumente(['umsetzen', 'x1', 'A', '--durch', 'gemini']), /--durch erwartet/);
  assert.throws(() => argumente(['codex', 'x', '--von', 'grok']), /--von erwartet/);
  assert.deepEqual(argumente(['status']), { befehl: 'status', id: undefined });
  assert.equal(argumente(['auftraege', 'a20261214130000-abcd']).id, 'a20261214130000-abcd');
  assert.equal(argumente(['warten', 'a20261214130000-abcd', '--bis', '30']).bis, '30');
  assert.throws(() => argumente(['ergebnis', 'x']), /Auftrags-ID/);
  assert.throws(() => argumente(['warten', 'a20261214130000-abcd', '--bis', '0']), /Sekunden/);
  assert.equal(auftragsArt({ befehl: 'umsetzen' }), 'umsetzen');
  assert.equal(auftragsArt({ befehl: 'claude' }), 'frage');
});

test('umsetzen durch Claude: eigene Kopie, eigener Gespraechsname, PR-Abschnitte im Auftrag', () => {
  assert.equal(umsetzenKopie('/r', 'abc', 'claude'), path.join('/r', '.claude', 'worktrees', 'claude-abc'));
  assert.equal(umsetzenFaden('abc', 'claude'), 'umsetzen-claude-abc');
  assert.equal(umsetzenFaden('abc'), 'umsetzen-abc');
  const k = kopfUmsetzen('Codex');
  assert.match(k, /Codex/);
  assert.match(k, /PR-Titel:/);
  assert.match(k, /PR-Text:/);
});

test('vonErkennen: Codex, Claude oder Mensch', () => {
  assert.equal(vonErkennen({ PATH: '/bin', CODEX_HOME: '/c' }), 'codex');
  assert.equal(vonErkennen({ CLAUDE_CODE_SESSION_ID: 'x' }), 'claude');
  assert.equal(vonErkennen({ PATH: '/bin' }), 'mensch');
});

// ---- Ende zu Ende mit Attrappen fuer die Claude-CLI (kein Abo, kein Netz) ----

const skript = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/ki-austausch.mjs');

function umgebung() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-attrappe-'));
  const log = path.join(dir, 'aufrufe.jsonl');
  const bin = path.join(dir, 'claude');
  fs.writeFileSync(bin, `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('0'); process.exit(0); }
let s = '';
process.stdin.on('data', (d) => { s += d; }).on('end', () => {
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: a, cwd: process.cwd(), loop: process.env.TP_AGENT_LOOP_ACTIVE || null, tiefe: process.env.TP_KI_TIEFE, auftrag: process.env.TP_KI_AUFTRAG || null, geheim: process.env.SHOPIFY_TOKEN || process.env.ANTHROPIC_API_KEY || null }) + '\\n');
  if (s.includes('KONTINGENT')) { console.log(JSON.stringify({ session_id: 'x', result: 'You have hit your usage limit', is_error: true })); process.exit(1); }
  if (s.includes('LANGSAM')) { setInterval(() => {}, 1000); return; }
  if (a.includes('acceptEdits')) fs.writeFileSync('neu.txt', 'x');
  const i = a.indexOf('--resume');
  console.log(JSON.stringify({ session_id: i >= 0 ? a[i + 1] : 'sess-1', result: 'Geaendert: neu.txt\\nGetestet: -\\nOffen: nichts', is_error: false }));
});
`, { mode: 0o755 });
  // Repository mit "origin": umsetzen legt die Kopie von origin/main an
  const origin = path.join(dir, 'origin.git');
  const repo = path.join(dir, 'repo');
  const git = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, stdio: 'ignore' });
  git(['init', '-q', '--bare', '-b', 'main', origin]);
  git(['clone', '-q', origin, repo]);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a');
  git(['add', '.'], repo);
  git(['commit', '-q', '-m', 'start'], repo);
  git(['push', '-q', 'origin', 'HEAD:main'], repo);
  git(['fetch', '-q', 'origin'], repo);
  const env = { PATH: process.env.PATH, HOME: dir, CLAUDE_BIN: bin, SHOPIFY_TOKEN: 'geheim', ANTHROPIC_API_KEY: 'geheim' };
  const lauf = (args, extra = {}) => {
    const r = spawnSync(process.execPath, [skript, ...args], { cwd: repo, env: { ...env, ...extra }, encoding: 'utf8', input: '', timeout: 120000 });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const aufrufe = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((z) => JSON.parse(z)) : []);
  return { dir, repo, lauf, aufrufe };
}

test('e2e Frage an Claude: Plan-Modus, sonnet, keine MCP, keine Zugangsdaten, Ergebnis im Register', () => {
  const { lauf, aufrufe } = umgebung();
  const r = lauf(['claude', '--von', 'codex', 'Wie viel ist 1+1?']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Geaendert: neu\.txt/);
  const [a] = aufrufe();
  assert.equal(a.args[a.args.indexOf('--permission-mode') + 1], 'plan');
  assert.equal(a.args[a.args.indexOf('--model') + 1], 'sonnet');
  assert.ok(a.args.includes('--strict-mcp-config'));
  assert.equal(a.loop, '1', 'auch Fragen laufen als unbeaufsichtigter Lauf: kein commit, push, PR, Merge');
  assert.equal(a.geheim, null, 'weder Shopify-Token noch API-Key kommen bei Claude an');
  assert.equal(a.tiefe, '1');
  assert.match(a.auftrag, /^a\d{14}-[0-9a-f]{4}$/);
  const s = lauf(['status']);
  assert.match(s.out, /fertig\s+codex\s+-> claude\s+frage claude/);
  const e = lauf(['ergebnis', a.auftrag]);
  assert.equal(e.code, 0);
  assert.match(e.out, /status: fertig/);
});

test('e2e Umsetzen durch Claude: eigene Kopie, Sandbox, kein Commit moeglich, Fortsetzung, Rundengrenze', () => {
  const { lauf, aufrufe, repo } = umgebung();
  const r1 = lauf(['umsetzen', 'probe', '--durch', 'claude', 'Lege neu.txt an.']);
  assert.equal(r1.code, 0, r1.err);
  const kopie = path.join(repo, '.claude', 'worktrees', 'claude-probe');
  assert.ok(fs.existsSync(path.join(kopie, 'neu.txt')), 'Aenderung liegt in der eigenen Kopie');
  assert.ok(!fs.existsSync(path.join(repo, 'neu.txt')), 'Hauptkopie bleibt unberuehrt');
  assert.match(execFileSync('git', ['branch', '--show-current'], { cwd: kopie, encoding: 'utf8' }), /^claude\/probe-\d{8}/);
  const [a] = aufrufe();
  assert.equal(fs.realpathSync(a.cwd), fs.realpathSync(kopie));
  assert.equal(a.args[a.args.indexOf('--permission-mode') + 1], 'acceptEdits');
  const einst = JSON.parse(a.args[a.args.indexOf('--settings') + 1]);
  assert.deepEqual(einst.sandbox, CLAUDE_SANDBOX.sandbox);
  assert.match(einst.hooks.PreToolUse[0].hooks[0].command, /git-gh-guard\.mjs/);
  assert.ok(!einst.hooks.PreToolUse[0].hooks[0].command.includes('worktrees'), 'Hooks kommen nicht aus der Kopie');
  assert.equal(a.loop, '1', 'TP_AGENT_LOOP_ACTIVE: der Hook git-gh-guard verbietet commit, push und PR');
  assert.match(r1.err, /Jetzt Codex: git -C .*claude-probe diff lesen/);
  // Runde 2 setzt dieselbe Claude-Sitzung in derselben Kopie fort
  const r2 = lauf(['umsetzen', 'probe', '--durch', 'claude', 'Korrektur.']);
  assert.equal(r2.code, 0, r2.err);
  const zwei = aufrufe()[1];
  assert.equal(zwei.args[zwei.args.indexOf('--resume') + 1], 'sess-1');
  assert.equal(fs.realpathSync(zwei.cwd), fs.realpathSync(kopie));
  // Runde 3 ist erlaubt, Runde 4 nicht (Schleifenschutz ohne Mensch)
  assert.equal(lauf(['umsetzen', 'probe', '--durch', 'claude', 'Korrektur zwei.']).code, 0);
  const r4 = lauf(['umsetzen', 'probe', '--durch', 'claude', 'Korrektur drei.']);
  assert.equal(r4.code, 1);
  assert.match(r4.err, /mehr als 3 Runden/);
  assert.equal(lauf(['umsetzen', 'probe', '--durch', 'claude', 'Korrektur vier.'], { TP_KI_RUNDEN_FREI: '1' }).code, 0, 'bewusste Ausnahme per Umgebung');
});

test('e2e Fehlerfaelle: Kontingent (Exit 3), Zeitlimit, Tagesgrenze (Exit 4), Wiederholung', () => {
  const { lauf } = umgebung();
  const k = lauf(['claude', '--faden', 'k', 'KONTINGENT bitte']);
  assert.equal(k.code, 3);
  assert.match(k.err, /Kontingent erschoepft/);
  assert.match(lauf(['status']).out, /kontingent/);
  const z = lauf(['claude', '--faden', 'z', 'LANGSAM bitte'], { TP_KI_TIMEOUT_MS: '800' });
  assert.equal(z.code, 1);
  assert.match(z.err, /Zeitlimit/);
  assert.match(lauf(['status']).out, /zeitlimit/);
  const w = lauf(['claude', '--faden', 'k', 'KONTINGENT bitte']);
  assert.equal(w.code, 1);
  assert.match(w.err, /Wiederholungsschutz/, 'nach erschoepftem Kontingent nicht sofort dasselbe nochmal');
  const t = lauf(['claude', '--faden', 'neu', 'Noch eine'], { TP_KI_MAX_TAG: '2' });
  assert.equal(t.code, 4);
  assert.match(t.err, /Tagesgrenze erreicht/);
});

test('e2e Hintergrund: ID sofort, status laeuft, abbrechen beendet Kind und Auftrag, warten meldet Ende', () => {
  const { lauf, repo } = umgebung();
  const h = lauf(['claude', '--hintergrund', '--faden', 'bg', 'LANGSAM bitte']);
  assert.equal(h.code, 0, h.err);
  const id = h.out.trim();
  assert.match(id, /^a\d{14}-[0-9a-f]{4}$/);
  // Issue 3282: Log des Hintergrundprozesses fuer die Fehlermeldung lesen
  const logDatei = path.join(repo, '.git', 'ki-austausch', 'auftraege', `${id}.log`);
  const prozessLog = () => (fs.existsSync(logDatei) ? fs.readFileSync(logDatei, 'utf8').slice(-1500) : '(kein Log)');
  assert.match(lauf(['status']).out, /(wartet|laeuft)\s+(mensch|codex|claude)/);
  assert.equal(lauf(['ergebnis', id]).code, 2, 'noch nicht fertig: Exit 2');
  const wartet = lauf(['warten', id, '--bis', '1']);
  assert.equal(wartet.code, 2, `Auftrag schon beendet (Ursache fuer wackelnden Test, Issue 3282): warten=${JSON.stringify(wartet)} status=${lauf(['status', id]).out} log=${prozessLog()}`);
  const doppelt = lauf(['claude', '--hintergrund', '--faden', 'bg', 'andere Frage']);
  assert.equal(doppelt.code, 1);
  assert.match(doppelt.err, /Doppelte Bearbeitung/);
  assert.match(lauf(['abbrechen', id]).out, /Abgebrochen/);
  const danach = lauf(['ergebnis', id]);
  assert.equal(danach.code, 1);
  assert.match(lauf(['status', id]).out, /"status": "abgebrochen"/);
});

test('e2e Schleifenschutz: aus einer KI-Sitzung (Tiefe 1) keine Umsetzung, keine Hintergrundauftraege', () => {
  const { lauf } = umgebung();
  const u = lauf(['umsetzen', 'x1', '--durch', 'claude', 'A'], { TP_KI_TIEFE: '1' });
  assert.equal(u.code, 1);
  assert.match(u.err, /Schleifenschutz/);
  assert.match(lauf(['claude', '--hintergrund', 'A'], { TP_KI_TIEFE: '1' }).err, /Schleifenschutz/);
  assert.match(lauf(['claude', 'Rueckfrage'], { TP_KI_TIEFE: '2' }).err, /Austauschtiefe 2/);
});

test('verwaiste Auftraege: laeuft laenger als 3 Stunden gilt als weg, auch bei lebender (neu vergebener) PID', () => {
  const o = ordner();
  const a = anlegen(o, basis({ thema: 'alt', text: 'alt' }));
  aendern(o, a.id, { status: 'laeuft', pid: process.pid, start: new Date(Date.now() - 4 * 3600 * 1000).toISOString() });
  assert.deepEqual(verwaisteMarkieren(o).map((x) => x.id), [a.id]);
});

test('uebernehmen: nur einmal, nur mit Start-Token, nur fuer dieselbe Art, Ziel-KI und dasselbe Thema', () => {
  const o = ordner();
  const a = anlegen(o, basis({ token: 'geheim1' }));
  const erwartet = { art: 'umsetzen', an: 'claude', thema: 'x1' };
  assert.throws(() => uebernehmen(o, a.id, undefined, erwartet), /interne Option/);
  assert.throws(() => uebernehmen(o, a.id, 'falsch', erwartet), /interne Option/);
  assert.throws(() => uebernehmen(o, a.id, 'geheim1', { ...erwartet, thema: 'anderes' }), /gehoert zu/);
  const x = uebernehmen(o, a.id, 'geheim1', erwartet);
  assert.equal(x.status, 'laeuft');
  assert.equal(x.pid, process.pid);
  assert.equal(x.token, null);
  assert.throws(() => uebernehmen(o, a.id, 'geheim1', erwartet), /interne Option/, 'zweites Mal nie');
  const b = anlegen(o, basis({ thema: 'x2', text: 'b', token: 't2' }));
  aendern(o, b.id, { status: 'abgebrochen' });
  assert.throws(() => uebernehmen(o, b.id, 't2', { ...erwartet, thema: 'x2' }), /interne Option/, 'abgebrochene Auftraege starten nicht mehr');
});

test('exitFuer: fertig mit gemerktem Exit 1 (nichts geaendert) bleibt Exit 1', () => {
  assert.equal(exitFuer('fertig', 1), 1);
  assert.equal(exitFuer('fertig', 0), 0);
  assert.equal(exitFuer('fertig'), 0);
});

test('e2e: --auftrag ohne Start-Token umgeht keine Startpruefung; Review-Themen von Codex und Claude sind getrennt', () => {
  const { lauf } = umgebung();
  const h = lauf(['claude', '--hintergrund', '--faden', 'bg2', 'LANGSAM bitte']);
  const id = h.out.trim();
  const fremd = lauf(['claude', '--faden', 'bg2', '--auftrag', id, 'LANGSAM bitte']);
  assert.equal(fremd.code, 1);
  assert.match(fremd.err, /interne Option/);
  lauf(['abbrechen', id]);
  assert.match(claudeAufruf({}).join(' '), /--setting-sources user/);
});

test('Wiederholungsschutz: nach Zeitlimit, Abbruch und Neustart darf derselbe Auftrag nochmal; Reviews sind ausgenommen', () => {
  const o = ordner();
  const g = grenzen({});
  for (const s of ['zeitlimit', 'abgebrochen', 'unterbrochen', 'fehler']) {
    const a = anlegen(o, basis({ art: 'frage', thema: `f-${s}`, text: `gleich-${s}` }), { grenze: { ...g, tag: 99, parallel: 99 } });
    aendern(o, a.id, { status: s });
    assert.doesNotThrow(() => anlegen(o, basis({ art: 'frage', thema: `f-${s}`, text: `gleich-${s}` }), { grenze: { ...g, tag: 99, parallel: 99 } }), s);
  }
  const r = anlegen(o, basis({ art: 'review', thema: 'pr-1', text: 'review' }), { grenze: { ...g, tag: 99, parallel: 99 } });
  aendern(o, r.id, { status: 'fertig' });
  assert.doesNotThrow(() => anlegen(o, basis({ art: 'review', thema: 'pr-1', text: 'review' }), { grenze: { ...g, tag: 99, parallel: 99 } }), 'zweite Review-Runde nach neuem Commit');
});

test('doppelte Bearbeitung gilt je Ziel-KI: umsetzen x1 durch Codex und durch Claude laufen getrennt', () => {
  const o = ordner();
  const a = anlegen(o, basis({ an: 'claude', thema: 'x1', text: '1' }));
  aendern(o, a.id, { status: 'laeuft', pid: process.pid });
  assert.doesNotThrow(() => anlegen(o, basis({ an: 'codex', thema: 'x1', text: '2' })));
  assert.throws(() => anlegen(o, basis({ an: 'claude', thema: 'x1', text: '3' }), { grenze: { parallel: 9, tag: 99, wiederholungMinuten: 10 } }), /Doppelte Bearbeitung/);
});
