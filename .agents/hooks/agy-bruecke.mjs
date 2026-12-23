#!/usr/bin/env node
// Bruecke zwischen den Hooks der Antigravity CLI (`agy`, Gemini) und den
// Claude-Hooks unter .claude/hooks/. Gemini arbeitet seit 11.12.2026 mit den
// gleichen Rechten wie Codex (AGENTS.md "Zusammenarbeit Claude und Codex") und
// bekommt dieselben Sperren, denselben Sitzungsstart und denselben
// Gedaechtnis-Abgleich - ohne eigene Kopie der Regeln.
//
//   node .agents/hooks/agy-bruecke.mjs start   SessionStart: Gedaechtnis holen, Projektzustand zeigen
//   node .agents/hooks/agy-bruecke.mjs befehl  PreToolUse run_command: Guards fragen, deny weitergeben
//   node .agents/hooks/agy-bruecke.mjs ende    Stop: Gedaechtnis schieben
//
// agy liefert JSON auf stdin (camelCase, toolCall.args.CommandLine) und erwartet
// JSON auf stdout. Ein Fehler hier darf nie blockieren: dann {"decision":"allow"}
// bzw. {} (agy laesst Hooks bei Fehlern ohnehin durch, protokolliert sie aber).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOKS = path.join(WURZEL, '.claude', 'hooks');

/** Dieselben Befehls-Guards wie in .claude/settings.json (PreToolUse Bash). */
export const GUARDS = [
  ['git-gh-guard.mjs'],
  ['theme-delete-guard.mjs'],
  ['shopify-cli-guard.mjs'],
  ['deploy-command-guard.mjs', 'PreToolUse', 'Shopify-Deploy-Befehl erkannt: zuerst npm run workflow:doctor laufen lassen - der meldet alle Blocker in einem Durchlauf. Bei Fehlern .ai/DEPLOYMENT-TROUBLESHOOTING.md lesen.'],
];

/** agy liest Regeldateien nur bis 24.000 Byte (Zeilengrenze); AGENTS.md ist laenger. */
export const AGY_REGEL_GRENZE = 24000;

/** Was agy von AGENTS.md abschneidet - ab der letzten ganzen Zeile vor der Grenze, mit Ueberlappung. */
export function agentsRest(text, grenze = AGY_REGEL_GRENZE) {
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= grenze) return '';
  const vorn = buf.subarray(0, grenze - 1500).toString('utf8');
  const start = Buffer.byteLength(vorn.slice(0, vorn.lastIndexOf('\n') + 1), 'utf8');
  return buf.subarray(start).toString('utf8');
}

/** session-start.sh zeigt die Uebergaben an Claude; fuer Gemini fliegt dieser Block raus. */
export function ohneClaudeUebergaben(text) {
  const zeilen = String(text).split('\n');
  const von = zeilen.findIndex((z) => /Offene Uebergaben an claude:/.test(z));
  if (von < 0) return String(text);
  const bis = zeilen.findIndex((z, i) => i > von && /Alle mit Hinweisen:/.test(z));
  zeilen.splice(von, (bis < 0 ? von : bis) - von + 1);
  return zeilen.join('\n');
}

/** Befehlszeile aus einem agy-PreToolUse-Aufruf. */
export function befehlAus(eingabe) {
  const a = eingabe?.toolCall?.args ?? {};
  return String(a.CommandLine ?? a.commandLine ?? a.command ?? a.Command ?? '');
}

/** Arbeitsordner der Gemini-Sitzung (fuer Auftragsstand und Guards). */
export function sitzungsordner(eingabe) {
  return eingabe?.cwd || eingabe?.workspacePaths?.[0] || WURZEL;
}

/** Claude-Hook-Ausgaben (stdout je Guard) -> agy-Entscheidung. */
export function entscheidung(ausgaben) {
  const hinweise = [];
  for (const roh of ausgaben) {
    let j;
    try { j = JSON.parse(String(roh || '').trim() || 'null'); } catch { continue; }
    const h = j?.hookSpecificOutput;
    if (!h) continue;
    if (h.permissionDecision === 'deny') return { decision: 'deny', reason: String(h.permissionDecisionReason || 'Durch Projekt-Guard gesperrt (.claude/hooks).') };
    if (h.additionalContext) hinweise.push(String(h.additionalContext));
  }
  return hinweise.length ? { decision: 'allow', reason: hinweise.join('\n') } : { decision: 'allow' };
}

function lauf(befehl, args, { stdin = '', cwd = WURZEL, env = {}, timeout = 25000 } = {}) {
  const r = spawnSync(befehl, args, { cwd, input: stdin, encoding: 'utf8', timeout, env: { ...process.env, ...env } });
  return r.stdout || '';
}

async function stdinJson() {
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const teil of process.stdin) text += teil;
  try { return JSON.parse(text || '{}'); } catch { return {}; }
}

const nachricht = (text) => ({ injectSteps: [{ systemMessage: { systemMessage: text } }] });

async function main() {
  const modus = process.argv[2];
  const eingabe = await stdinJson();
  const ordner = sitzungsordner(eingabe);
  const env = { CLAUDE_PROJECT_DIR: ordner };

  if (modus === 'befehl') {
    const command = befehlAus(eingabe);
    if (!command) return { decision: 'allow' };
    const claude = JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: ordner });
    const ausgaben = GUARDS.map(([datei, ...args]) => lauf('node', [path.join(HOOKS, datei), ...args], { stdin: claude, cwd: ordner, env }));
    return entscheidung(ausgaben);
  }
  if (modus === 'start') {
    const sync = lauf('bash', [path.join(HOOKS, 'gedaechtnis-sync.sh'), 'pull'], { env, timeout: 60000 });
    const stand = ohneClaudeUebergaben(lauf('bash', [path.join(HOOKS, 'session-start.sh')], { cwd: ordner, env, timeout: 60000 }));
    const uebergaben = lauf('node', [path.join(WURZEL, 'scripts', 'uebergaben.mjs'), '--an', 'gemini', '--kurz'], { env });
    const text = [
      'Teppich-Paradies-Projekt: Du bist Gemini und arbeitest mit denselben Rechten und Grenzen wie Codex (AGENTS.md im Repository ist verbindlich).',
      'Commits und PR-Texte enden mit "Co-Authored-By: Gemini <noreply@google.com>". Stand je Auftrag: npm run -s auftrag; Uebergaben an dich: npm run -s uebergaben -- --an gemini.',
      sync.trim(), stand.trim(), uebergaben.trim(),
    ];
    let rest = '';
    try { rest = agentsRest(fs.readFileSync(path.join(WURZEL, 'AGENTS.md'), 'utf8')); } catch { /* ohne Datei kein Rest */ }
    if (rest) text.push(`agy schneidet AGENTS.md bei 24 KB ab. Hier der fehlende Schluss (ebenso verbindlich):\n\n${rest}`);
    return nachricht(text.filter(Boolean).join('\n\n'));
  }
  if (modus === 'ende') {
    lauf('bash', [path.join(HOOKS, 'gedaechtnis-sync.sh'), 'push'], { env, timeout: 60000 });
    return {};
  }
  return {};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  let ergebnis;
  try { ergebnis = await main(); } catch { ergebnis = process.argv[2] === 'befehl' ? { decision: 'allow' } : {}; }
  process.stdout.write(`${JSON.stringify(ergebnis)}\n`);
}
