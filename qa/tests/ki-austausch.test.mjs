// Tests fuer scripts/ki-austausch.mjs (direkter Austausch Claude <-> Codex).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  argumente, codexAufruf, claudeAufruf, codexAntwort, claudeAntwort, codexKandidaten, kindUmgebung, kopf,
  geheim, KONTINGENT, reviewKopf, reviewDateiname, reviewsLesen, reviewStand, ergebnisZeile, gueltig, vorigeRunde,
  kopfUmsetzen, umsetzenKopie, geminiAufruf, geminiAntwort, geminiModell, geminiKandidaten, GEMINI_MAX_FRAGE,
} from '../../scripts/ki-austausch.mjs';

test('argumente: neue Frage, Fortsetzung und Optionen', () => {
  assert.deepEqual(argumente(['codex', 'Wie', 'geht', 'es?']), { befehl: 'codex', weiter: false, frage: 'Wie geht es?' });
  const w = argumente(['weiter', 'claude', '--faden', 'review', 'Und?']);
  assert.equal(w.befehl, 'claude');
  assert.equal(w.weiter, true);
  assert.equal(w.faden, 'review');
  assert.equal(w.frage, 'Und?');
  assert.equal(argumente(['faeden']).befehl, 'faeden');
});

test('argumente: unbekannte KI und unbekannte Option brechen ab', () => {
  assert.throws(() => argumente(['grok', 'x']), /codex \| claude \| gemini/);
  assert.throws(() => argumente(['codex', '--schreiben', 'x']), /Unbekannte Option/);
  assert.throws(() => argumente(['codex', '--faden']), /braucht einen Wert/);
});

test('codex: neue Frage nur lesend im Arbeitsordner', () => {
  const a = codexAufruf({ cd: '/repo' });
  assert.equal(a[0], 'exec');
  assert.ok(a.includes('--json'));
  assert.deepEqual(a.slice(a.indexOf('--sandbox'), a.indexOf('--sandbox') + 2), ['--sandbox', 'read-only']);
  assert.equal(a.at(-1), '-', 'Frage kommt ueber stdin, nicht als Argument (E2BIG)');
  assert.ok(!a.includes('danger-full-access'));
});

test('codex: Fortsetzung bleibt nur lesend, obwohl resume kein --sandbox kennt', () => {
  const a = codexAufruf({ id: 'abc', aufwand: 'low' });
  assert.deepEqual(a.slice(0, 2), ['exec', 'resume']);
  assert.ok(a.includes('sandbox_mode="read-only"'));
  assert.ok(!a.includes('--sandbox'));
  assert.ok(a.includes('model_reasoning_effort="low"'));
  assert.deepEqual(a.slice(-2), ['abc', '-']);
});

test('claude: Plan-Modus, Fortsetzung per --resume', () => {
  const a = claudeAufruf({ id: 's1' });
  assert.deepEqual(a.slice(0, 5), ['-p', '--output-format', 'json', '--permission-mode', 'plan']);
  assert.equal(a.at(-1), 's1', 'kein Frage-Argument, Claude liest stdin');
  assert.deepEqual(a.slice(a.indexOf('--resume'), a.indexOf('--resume') + 2), ['--resume', 's1']);
});

test('codexAntwort: Thread-ID und letzte Nachricht, Zwischenmeldungen weg', () => {
  const aus = [
    '{"type":"thread.started","thread_id":"t-1"}',
    '{"type":"item.completed","item":{"type":"error","message":"Under-development features enabled"}}',
    '{"type":"item.completed","item":{"type":"agent_message","text":"Ich lese AGENTS.md."}}',
    '{"type":"item.completed","item":{"type":"agent_message","text":"Antwort."}}',
    'Reading additional input from stdin...',
  ].join('\n');
  assert.deepEqual(codexAntwort(aus), { id: 't-1', text: 'Antwort.', fehler: [] });
});

test('codexAntwort: Wiederverbindung ist kein Fehler, turn.failed schon', () => {
  const ok = codexAntwort('{"type":"error","message":"Reconnecting... 1/5"}\n{"type":"item.completed","item":{"type":"agent_message","text":"A"}}');
  assert.deepEqual(ok.fehler, []);
  const ab = codexAntwort('{"type":"item.completed","item":{"type":"agent_message","text":"Ich lese ..."}}\n{"type":"turn.failed","error":{"message":"usage limit"}}');
  assert.deepEqual(ab.fehler, ['usage limit']);
});

test('claudeAntwort: Erfolg und Anmeldefehler', () => {
  assert.deepEqual(claudeAntwort('{"session_id":"s","result":"Ja","is_error":false}'), { id: 's', text: 'Ja', fehler: [] });
  const f = claudeAntwort('{"session_id":"s","result":"Failed to authenticate","is_error":true}');
  assert.deepEqual(f.fehler, ['Failed to authenticate']);
});

test('kindUmgebung: Tiefe zaehlt hoch, Desktop-Sitzungsvariablen nur fuer Claude weg', () => {
  const q = { PATH: '/bin', ANTHROPIC_BASE_URL: 'x', CLAUDE_CODE_SESSION_ID: 'y', CLAUDECODE: '1', OPENAI_X: 'z' };
  const c = kindUmgebung(q, 'claude', 0);
  assert.equal(c.TP_KI_TIEFE, '1');
  assert.equal(c.PATH, '/bin');
  assert.ok(!('ANTHROPIC_BASE_URL' in c) && !('CLAUDE_CODE_SESSION_ID' in c) && !('CLAUDECODE' in c));
  const x = kindUmgebung(q, 'codex', 1);
  assert.equal(x.TP_KI_TIEFE, '2');
  assert.equal(x.CLAUDECODE, '1');
});

test('codexKandidaten: CODEX_BIN zuerst, ChatGPT-App nur auf dem Mac', () => {
  assert.equal(codexKandidaten({ CODEX_BIN: '/x/codex' }, 'darwin')[0], '/x/codex');
  assert.ok(codexKandidaten({}, 'darwin').some((k) => k.includes('ChatGPT.app')));
  assert.ok(!codexKandidaten({}, 'win32').some((k) => k.includes('ChatGPT.app')));
});

test('kopf: verlangt nur lesen und Pseudonyme', () => {
  const k = kopf('Claude Code');
  assert.match(k, /Claude Code/);
  assert.match(k, /nur lesen/);
  assert.match(k, /Pseudonyme/);
});

test('kindUmgebung: Zugangsdaten gehen an keine der beiden KIs, die eigene Codex-Anmeldung bleibt', () => {
  const q = {
    PATH: '/bin', HOME: '/h', CLAUDE_CODE_MESSAGING_TOKEN: 't', SHOPIFY_ADMIN_TOKEN: 's', GH_TOKEN: 'g',
    GITHUB_TOKEN: 'g2', SSH_AUTH_SOCK: '/sock', LEXWARE_API_KEY: 'l', MEIN_SECRET: 'x', OPENAI_API_KEY: 'o', CODEX_HOME: '/c',
  };
  const x = kindUmgebung(q, 'codex', 0);
  for (const k of ['CLAUDE_CODE_MESSAGING_TOKEN', 'SHOPIFY_ADMIN_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'SSH_AUTH_SOCK', 'LEXWARE_API_KEY', 'MEIN_SECRET']) {
    assert.ok(!(k in x), `${k} darf nicht an Codex gehen`);
  }
  assert.equal(x.OPENAI_API_KEY, 'o');
  assert.equal(x.CODEX_HOME, '/c');
  assert.equal(x.PATH, '/bin');
  const c = kindUmgebung(q, 'claude', 0);
  assert.ok(!('SHOPIFY_ADMIN_TOKEN' in c) && !('OPENAI_API_KEY' in c) && !('GH_TOKEN' in c));
  assert.equal(geheim('PATH', 'codex'), false);
});

test('geheim: auch deutsche und knappe Namen, aber nichts Harmloses', () => {
  // Codex-Review #1669: TP_DASHBOARD_PASSWORT ging durch.
  for (const k of ['TP_DASHBOARD_PASSWORT', 'INTERNETMARKE_PORTOKASSE_PASSWORT', 'DB_PASSWORD', 'SMTP_PASS', 'MAIL_KENNWORT', 'SSH_KEY', 'HIGGSFIELD_APIKEY', 'SHOP_COOKIE']) {
    assert.equal(geheim(k, 'codex'), true, k);
    assert.equal(geheim(k, 'claude'), true, k);
  }
  for (const k of ['PATH', 'HOME', 'LANG', 'TERM_SESSION_ID', 'MONKEY', 'TP_KI_TIEFE', 'NODE_OPTIONS']) assert.equal(geheim(k, 'codex'), false, k);
  assert.equal(geheim('OPENAI_API_KEY', 'codex'), false, 'die eigene Anmeldung von Codex bleibt');
  assert.equal(geheim('OPENAI_API_KEY', 'claude'), true);
});

test('argumente: review und review-stand brauchen eine PR-Nummer', () => {
  assert.deepEqual(argumente(['review', '1667']), { befehl: 'review', pr: 1667, frage: '' });
  const z = argumente(['review', '12', 'Achte', 'auf', 'Preise', '--aufwand', 'low']);
  assert.equal(z.frage, 'Achte auf Preise');
  assert.equal(z.aufwand, 'low');
  assert.equal(argumente(['review-stand', '7']).befehl, 'review-stand');
  assert.throws(() => argumente(['review']), /PR-Nummer/);
  assert.throws(() => argumente(['review', 'abc']), /PR-Nummer/);
});

test('reviewKopf: nennt PR, Head-Commit, Runde und das Antwortformat', () => {
  const k = reviewKopf({ pr: 5, titel: 'T', head: 'a'.repeat(40), basis: 'main', kopfRef: 'x', runde: 2 });
  assert.match(k, /PR #5/);
  assert.match(k, new RegExp(`Head-Commit ${'a'.repeat(40)}`));
  assert.match(k, /Pruefrunde 2/);
  assert.match(k, /KEINE BEFUNDE/);
  assert.match(k, /nur diesen Diff/);
});

test('reviewStand: aktuell nur fuer denselben Head, sonst veraltet oder fehlt', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ki-review-'));
  const schreib = (sha, zeit, runde) => fs.writeFileSync(path.join(dir, reviewDateiname(9, sha)),
    `# Review PR #9\npr: 9\nhead: ${sha}\nzeit: ${zeit}\nrunde: ${runde}\nergebnis: 0 P1, 1 P2, 0 P3\n---\nP2 x\n`);
  assert.equal(reviewStand(reviewsLesen(dir, 9), 'a'.repeat(40)).status, 'fehlt');
  schreib('a'.repeat(40), '2026-10-24T08:00:00Z', 1);
  schreib('b'.repeat(40), '2026-10-24T09:00:00Z', 2);
  fs.writeFileSync(path.join(dir, reviewDateiname(10, 'c'.repeat(40))), 'head: ccc\n');
  const r = reviewsLesen(dir, 9);
  assert.deepEqual(r.map((x) => x.runde), [1, 2]);
  assert.equal(reviewStand(r, 'b'.repeat(40)).status, 'aktuell');
  assert.equal(reviewStand(r, 'a'.repeat(40)).status, 'veraltet', 'das neueste Review zaehlt, nicht irgendeins');
  assert.equal(reviewsLesen(path.join(dir, 'fehlt'), 9).length, 0);
  assert.equal(r[1].befunde, 'P2 x');
});

test('reviewStand: unverwertbare Antwort und offener P1 sind nicht "aktuell"', () => {
  const h = 'd'.repeat(40);
  const st = (ergebnis) => reviewStand([{ head: h, runde: 1, ergebnis }], h).status;
  assert.equal(st('keine Befunde'), 'aktuell');
  assert.equal(st('0 P1, 2 P2, 1 P3'), 'aktuell');
  assert.equal(st('1 P1, 0 P2, 0 P3'), 'offen', 'ein P1 blockiert den Merge');
  assert.equal(st('unklar (Antwortformat nicht eingehalten)'), 'ungueltig', 'Codex-Review #1669: "Pruefung nicht moeglich" galt als aktuell');
  assert.equal(st(null), 'ungueltig');
  assert.equal(gueltig('unklar (x)'), false);
  assert.equal(gueltig('2 P1, 0 P2, 0 P3'), true);
});

test('vorigeRunde: Befunde der letzten Runde gehen mit, gekuerzt, sonst nichts', () => {
  const t = vorigeRunde({ runde: 2, head: 'e'.repeat(40), befunde: 'P2 a.mjs:1 - x - y' });
  assert.match(t, /Runde 2, Commit e{12}\)/);
  assert.match(t, /<vorige_runde>\nP2 a\.mjs:1/);
  assert.match(vorigeRunde({ runde: 1, head: 'f', befunde: 'x'.repeat(50) }, 10), /x{10}\n\[\.\.\. gekuerzt\]/);
  assert.equal(vorigeRunde(null), '');
});

test('ergebnisZeile: zaehlt Befunde, erkennt KEINE BEFUNDE und Formatfehler', () => {
  assert.equal(ergebnisZeile('KEINE BEFUNDE\nGeprueft: alles'), 'keine Befunde');
  assert.equal(ergebnisZeile('- P1 a.mjs:3 - x - y\n- **P2** b:1 - z\nP3 c.md:10-12 - d\nGeprueft: Diff'), '1 P1, 1 P2, 1 P3');
  assert.match(ergebnisZeile('Sieht gut aus.\nGeprueft: nichts'), /unklar/);
});

test('ergebnisZeile: unvollstaendige oder widerspruechliche Antworten sind nicht verwertbar', () => {
  assert.match(ergebnisZeile('P2 kann ich wegen fehlendem Zugriff nicht pruefen.\nGeprueft: nichts'), /ohne Datei:Zeile/);
  assert.match(ergebnisZeile('P1 a.mjs:1 - x - y\nKEINE BEFUNDE\nGeprueft: Diff'), /zugleich/);
  assert.match(ergebnisZeile('KEINE BEFUNDE'), /Geprueft/);
  assert.match(ergebnisZeile('P2 a.mjs:1 - x - y'), /Geprueft/);
  assert.equal(ergebnisZeile('KEINE BEFUNDE\n\nGeprüft: Diff und Tests'), 'keine Befunde');
});

test('Kontingent erschoepft wird erkannt, eine Zeilennummer 429 nicht', () => {
  assert.ok(KONTINGENT.test("You've hit your usage limit. Try again later."));
  assert.ok(KONTINGENT.test('HTTP 429 Too Many Requests'));
  assert.ok(!KONTINGENT.test('at scripts/x.mjs:429:12'));
});

test('umsetzen: Thema pruefen, Auftrag mitnehmen', () => {
  assert.deepEqual(argumente(['umsetzen', 'einstieg-rest', 'Stelle', 'um']), { befehl: 'umsetzen', thema: 'einstieg-rest', frage: 'Stelle um' });
  assert.equal(argumente(['umsetzen', 'x1', 'A', '--aufwand', 'low']).aufwand, 'low');
  for (const t of [undefined, 'A', '../x', 'a b', 'x'.repeat(50), '-x']) assert.throws(() => argumente(['umsetzen', ...(t === undefined ? [] : [t]), 'A']), /Thema/);
});

test('codexAufruf: schreiben nur mit workspace-write, auch beim Fortsetzen', () => {
  const neu = codexAufruf({ cd: '/k', schreiben: true });
  assert.equal(neu[neu.indexOf('--sandbox') + 1], 'workspace-write');
  assert.ok(codexAufruf({ id: 't', cd: '/k', schreiben: true }).includes('sandbox_mode="workspace-write"'));
  assert.equal(codexAufruf({ cd: '/k' })[codexAufruf({ cd: '/k' }).indexOf('--sandbox') + 1], 'read-only', 'Fragen bleiben nur lesend');
  assert.ok(!codexAufruf({ cd: '/k' }).join(' ').includes('workspace-write'));
  for (const id of [undefined, 't']) {
    assert.ok(codexAufruf({ id, cd: '/k', schreiben: true }).includes('sandbox_workspace_write.network_access=false'), 'Netz bleibt zu, egal was config.toml sagt');
  }
});

test('kopfUmsetzen: Grenzen und Abschlussformat', () => {
  const k = kopfUmsetzen('Claude Code');
  assert.match(k, /Nicht: git commit, push/);
  assert.match(k, /Zugangsdaten und Netz hast du nicht/);
  assert.match(k, /Geaendert:/);
  assert.match(k, /Getestet:/);
  assert.match(k, /Offen:/);
  assert.equal(umsetzenKopie('/r', 'abc'), path.join('/r', '.claude', 'worktrees', 'codex-abc'));
});

// ---- Gemini (lokale CLI agy), Audit Nr. 19 ----

test('argumente: gemini fragen und fortsetzen, review und umsetzen bleiben bei Codex', () => {
  assert.deepEqual(argumente(['gemini', 'Hallo', 'Welt']), { befehl: 'gemini', weiter: false, frage: 'Hallo Welt' });
  const w = argumente(['weiter', 'gemini', '--aufwand', 'low', 'Und?']);
  assert.equal(w.befehl, 'gemini');
  assert.equal(w.weiter, true);
  assert.equal(w.aufwand, 'low');
  assert.equal(argumente(['review', '12']).befehl, 'review');
});

test('geminiAufruf: Plan-Modus, JSON, Frage als Argument, Fortsetzung per --conversation', () => {
  const a = geminiAufruf({ frage: 'Wie?' });
  assert.equal(a[0], '-p=Wie?');
  assert.deepEqual(a.slice(a.indexOf('--mode'), a.indexOf('--mode') + 2), ['--mode', 'plan']);
  assert.ok(a.includes('json'));
  assert.ok(!a.includes('--dangerously-skip-permissions'));
  assert.ok(!a.includes('--conversation') && !a.includes('--model'));
  const w = geminiAufruf({ frage: '--x', id: 'c1', modell: 'gemini-4-hydrogen-high', aufwand: 'low' });
  assert.equal(w[0], '-p=--x', 'fuehrendes -- in der Frage wird nicht zur Option');
  assert.deepEqual(w.slice(w.indexOf('--conversation'), w.indexOf('--conversation') + 2), ['--conversation', 'c1']);
  assert.deepEqual(w.slice(w.indexOf('--model'), w.indexOf('--model') + 2), ['--model', 'gemini-4-hydrogen-high']);
  assert.deepEqual(w.slice(w.indexOf('--effort'), w.indexOf('--effort') + 2), ['--effort', 'low']);
  assert.throws(() => geminiAufruf({ frage: 'x'.repeat(GEMINI_MAX_FRAGE + 1) }), /zu lang/);
  assert.throws(() => geminiAufruf({ frage: 'ä'.repeat(GEMINI_MAX_FRAGE / 2 + 1) }), /zu lang/, 'Bytes, nicht Zeichen');
  assert.doesNotThrow(() => geminiAufruf({ frage: 'ä'.repeat(GEMINI_MAX_FRAGE / 2) }));
});

test('geminiAntwort: Erfolg, Fehlerstatus, verweigerte Befehle, Muell', () => {
  const ok = geminiAntwort('{"conversation_id":"c1","status":"SUCCESS","response":"OK\\n"}');
  assert.deepEqual(ok, { id: 'c1', text: 'OK', fehler: [] });
  assert.match(geminiAntwort('{"conversation_id":"c1","status":"ERROR","response":""}').fehler[0], /Status ERROR/);
  const verw = geminiAntwort('Warnung\n{"conversation_id":"c2","status":"SUCCESS","response":"","denied_actions":[{"action":"command","display_name":"Bash"}]}');
  assert.equal(verw.text, '');
  assert.match(verw.fehler[0], /Bash/);
  assert.equal(geminiAntwort('authentication required').text, '');
  assert.match(geminiAntwort('authentication required').fehler[0], /authentication required/);
});

test('geminiModell: neuestes Gemini in -high, nie ein fremdes Modell', () => {
  const liste = ['Fetching available models...', 'gemini-3-pro-high\tGemini 3', 'gemini-4-hydrogen-xhigh\tX', 'gemini-4-hydrogen-high\tGemini 4 (High)',
    'claude-sonnet-9-high\tClaude', 'gpt-9-high\tGPT'].join('\n');
  assert.equal(geminiModell(liste), 'gemini-4-hydrogen-high');
  assert.equal(geminiModell('claude-x-high\tC\n'), null);
  assert.equal(geminiModell(''), null);
});

test('geminiKandidaten: AGY_BIN zuerst, dann ~/.local/bin, dann PATH', () => {
  const k = geminiKandidaten({ AGY_BIN: '/x/agy' });
  assert.equal(k[0], '/x/agy');
  assert.ok(k.some((p) => p.endsWith('.local/bin/agy')));
  assert.equal(k.at(-1), 'agy');
});

test('kindUmgebung: Gemini bekommt weder Zugangsdaten noch Claude-Sitzungsvariablen', () => {
  const e = kindUmgebung({ PATH: '/bin', GITHUB_TOKEN: 'g', SHOPIFY_X: 's', CLAUDE_CODE_SESSION_ID: 'y', OPENAI_API_KEY: 'o', HOME: '/h' }, 'gemini', 0);
  assert.equal(e.TP_KI_TIEFE, '1');
  assert.equal(e.HOME, '/h');
  for (const k of ['GITHUB_TOKEN', 'SHOPIFY_X', 'CLAUDE_CODE_SESSION_ID', 'OPENAI_API_KEY']) assert.ok(!(k in e), k);
});

// Ende zu Ende mit Attrappe statt echter CLI: AGY_BIN zeigt auf ein Node-Skript.
const skript = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/ki-austausch.mjs');
import { spawnSync } from 'node:child_process';
function require_spawn(args, opts) {
  const r = spawnSync(process.execPath, [skript, ...args], { ...opts, encoding: 'utf8', input: '', timeout: 60000 });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test('gemini end-to-end mit Attrappe: Antwort, Gespraech merken, weiter nutzt die ID', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-attrappe-'));
  const attrappe = path.join(dir, 'agy');
  fs.writeFileSync(attrappe, `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('0'); process.exit(0); }
if (a[0] === 'models') { console.log('gemini-4-x-high\\tG'); process.exit(0); }
const frage = a.find((x) => x.startsWith('-p=')).slice(3);
const i = a.indexOf('--conversation');
console.log(JSON.stringify({ conversation_id: i >= 0 ? a[i + 1] : 'conv-1', status: 'SUCCESS',
  response: (i >= 0 ? 'weiter:' : 'neu:') + (a.includes('plan') ? 'plan:' : 'OFFEN:') + a[a.indexOf('--model') + 1] + ':' + (frage.includes('Pseudonyme') ? 'kopf' : 'ohne-kopf') }));
`, { mode: 0o755 });
  const env = { PATH: process.env.PATH, HOME: dir, AGY_BIN: attrappe };
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-gemini-'));
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const neu = require_spawn(['gemini', 'Hallo'], { cwd: repo, env });
  assert.equal(neu.code, 0, neu.err);
  assert.equal(neu.out.trim(), 'neu:plan:gemini-4-x-high:kopf');
  const weiter = require_spawn(['weiter', 'gemini', 'Und?'], { cwd: repo, env });
  assert.equal(weiter.code, 0, weiter.err);
  assert.equal(weiter.out.trim(), 'weiter:plan:gemini-4-x-high:ohne-kopf');
  assert.match(require_spawn(['faeden'], { cwd: repo, env }).out, /gemini\s+gemini\s.*conv-1/);
});

test('gemini ohne agy: klare Meldung und Exit 1 statt Absturz', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ohne-agy-'));
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-gemini-'));
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const r = require_spawn(['gemini', 'Hallo'], { cwd: repo, env: { PATH: '/usr/bin:/bin', HOME: home } });
  assert.equal(r.code, 1);
  assert.match(r.err, /Gemini-CLI `agy` nicht gefunden/);
  assert.doesNotMatch(r.err, /at \S+ \(|node:internal/);
});

test('gemini: Anmeldung fehlt wird erklaert', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-attrappe-'));
  const attrappe = path.join(dir, 'agy');
  fs.writeFileSync(attrappe, `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === '--version' || a[0] === 'models') process.exit(0);
console.error('authentication required');
process.exit(1);
`, { mode: 0o755 });
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-gemini-'));
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const r = require_spawn(['gemini', '--modell', 'gemini-9-high', 'Hallo'], { cwd: repo, env: { PATH: process.env.PATH, HOME: dir, AGY_BIN: attrappe } });
  assert.equal(r.code, 1);
  assert.match(r.err, /Anmeldung fehlt: einmal im Terminal `agy`/);
});

test('gemini ohne erkennbares Gemini-Modell: Abbruch statt Voreinstellung von agy', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-attrappe-'));
  const attrappe = path.join(dir, 'agy');
  fs.writeFileSync(attrappe, `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === '--version') process.exit(0);
if (a[0] === 'models') { console.log('claude-x-high\\tClaude'); process.exit(0); }
console.log(JSON.stringify({ conversation_id: 'c', status: 'SUCCESS', response: 'FREMD' }));
`, { mode: 0o755 });
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-gemini-'));
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const env = { PATH: process.env.PATH, HOME: dir, AGY_BIN: attrappe };
  const r = require_spawn(['gemini', 'Hallo'], { cwd: repo, env });
  assert.equal(r.code, 1);
  assert.match(r.err, /Kein Gemini-Modell erkannt/);
  assert.equal(r.out.trim(), '');
  const m = require_spawn(['gemini', '--modell', 'gemini-9-high', 'Hallo'], { cwd: repo, env });
  assert.equal(m.code, 0, m.err);
});

test('Shopanalyse geht als lesende Frage an Gemini und bleibt im eigenen Faden', () => {
  const a = argumente(['analyse', 'mobil', 'pr-3201', 'Ladephase prüfen', '--hintergrund']);
  assert.equal(a.befehl, 'gemini');
  assert.equal(a.faden, 'analyse-pr-3201');
  assert.equal(a.aufwand, undefined);
  assert.ok(a.hintergrund);
  assert.match(a.frage, /390 px.*Ladephase prüfen/s);
  for (const art of ['seo', 'produkt', 'code', 'bild', 'vergleich']) {
    assert.equal(argumente(['analyse', art, 'test', 'Ziel']).befehl, 'gemini');
  }
  for (const args of [['review','test','Ziel'], ['mobil','../x','Ziel'], ['mobil','test'], ['mobil','test','Ziel','--durch','claude']]) {
    assert.throws(() => argumente(['analyse', ...args]));
  }
});
