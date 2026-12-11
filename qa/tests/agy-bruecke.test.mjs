// Tests fuer .agents/hooks/agy-bruecke.mjs - Gemini (agy) nutzt die Claude-Guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentsRest, befehlAus, ohneClaudeUebergaben, entscheidung, sitzungsordner } from '../../.agents/hooks/agy-bruecke.mjs';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BRUECKE = path.join(WURZEL, '.agents', 'hooks', 'agy-bruecke.mjs');

test('befehlAus: CommandLine aus dem agy-Aufruf, sonst leer', () => {
  assert.equal(befehlAus({ toolCall: { name: 'run_command', args: { CommandLine: 'npm test' } } }), 'npm test');
  assert.equal(befehlAus({}), '');
  assert.equal(sitzungsordner({ workspacePaths: ['/x'] }), '/x');
});

test('entscheidung: deny gewinnt, Hinweise werden reason, Muell wird ignoriert', () => {
  const deny = JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'gesperrt' } });
  const hinweis = JSON.stringify({ hookSpecificOutput: { additionalContext: 'erst doctor' } });
  assert.deepEqual(entscheidung(['', 'kein json', hinweis, deny]), { decision: 'deny', reason: 'gesperrt' });
  assert.deepEqual(entscheidung([hinweis]), { decision: 'allow', reason: 'erst doctor' });
  assert.deepEqual(entscheidung(['', '']), { decision: 'allow' });
});

const rufe = (command) => {
  const r = spawnSync('node', [BRUECKE, 'befehl'], { cwd: WURZEL, encoding: 'utf8', input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: command } }, cwd: WURZEL }) });
  return JSON.parse(r.stdout);
};

test('befehl: force-push wird wie bei Claude gesperrt, harmloser Befehl laeuft', () => {
  assert.equal(rufe('git push --force origin main').decision, 'deny');
  assert.deepEqual(rufe('git status'), { decision: 'allow' });
});

test('agentsRest: kurze Datei ohne Rest, lange ab ganzer Zeile mit Ueberlappung bis zum Schluss', () => {
  assert.equal(agentsRest('kurz\n', 100), '');
  const zeilen = Array.from({ length: 60 }, (_, i) => `Zeile ${String(i).padStart(2, '0')} ${'x'.repeat(40)}`).join('\n');
  const rest = agentsRest(zeilen, 2000);
  assert.ok(rest.startsWith('Zeile '));
  assert.ok(rest.endsWith(zeilen.slice(-20)));
  assert.ok(Buffer.byteLength(zeilen) - Buffer.byteLength(rest) < 2000 - 500);
});

test('ohneClaudeUebergaben: Claude-Block fliegt raus, Rest bleibt', () => {
  const ein = 'A\n  Offene Uebergaben an claude: 1 (Vault)\n    offen  2T  x\n  Alle mit Hinweisen: npm run -s uebergaben -- --an claude.\nB';
  assert.equal(ohneClaudeUebergaben(ein), 'A\nB');
  assert.equal(ohneClaudeUebergaben('A\nB'), 'A\nB');
});
