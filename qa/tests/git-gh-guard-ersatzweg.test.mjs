// Die Sperrmeldung nennt einen erlaubten Ersatzweg. Der darf selbst nichts
// verwerfen (Codex-Review PR #2577: ein Hinweis mit Umleitung in die Zieldatei
// haette genau den verweigerten Schutz umgangen).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOOK = fileURLToPath(new URL('../../.claude/hooks/git-gh-guard.mjs', import.meta.url));

function grund(befehl) {
  const r = spawnSync('node', [HOOK], { input: JSON.stringify({ tool_input: { command: befehl } }), encoding: 'utf8' });
  return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason : null;
}

const FAELLE = [
  ['git ' + 'reset --hard origin/main', /pull --ff-only/],
  ['git ' + 'restore --staged a.txt', /reset -q HEAD/],
  ['git ' + 'restore a.txt', /stash push/],
  ['git ' + 'checkout -- a.txt', /stash push/],
  ['git ' + 'clean -fd', /status --short/],
];

for (const [befehl, erwartet] of FAELLE) {
  test(`gesperrt mit Ersatzweg: ${befehl}`, () => {
    const g = grund(befehl);
    assert.ok(g, 'muss gesperrt bleiben');
    assert.match(g, /Erlaubt stattdessen/);
    assert.match(g, erwartet);
    assert.doesNotMatch(g, />\s*<pfad>/, 'kein Hinweis, der in die Zieldatei umleitet');
  });
}

test('die genannten Ersatzwege laufen selbst durch', () => {
  for (const b of ['git pull --ff-only origin main', 'git reset -q HEAD -- a.txt', 'git stash push -- a.txt', 'git status --short --ignored', 'git show origin/main:a.txt']) {
    assert.equal(grund(b), null, b);
  }
});
