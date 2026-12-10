import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.claude', 'hooks', 'agent-modell-hinweis.mjs');
const lauf = (input) => spawnSync('node', [HOOK], { input, encoding: 'utf8' });
const agent = (tool_input, tool_name = 'Agent') => JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input });

test('ohne model: Hinweis als additionalContext, kein deny', () => {
  for (const name of ['Agent', 'Task']) {
    const r = lauf(agent({ description: 'x', prompt: 'y' }, name));
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse');
    assert.match(out.hookSpecificOutput.additionalContext, /haiku/);
    assert.equal(out.hookSpecificOutput.permissionDecision, undefined);
  }
});

test('leeres model und andere subagent_type: Hinweis', () => {
  for (const ti of [{ model: '' }, { model: '  ' }, { subagent_type: 'Explore' }]) {
    const r = lauf(agent(ti));
    assert.equal(r.status, 0);
    assert.match(r.stdout, /additionalContext/);
  }
});

test('mit model haiku/sonnet: still', () => {
  for (const model of ['haiku', 'sonnet']) {
    const r = lauf(agent({ model, prompt: 'y' }));
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
});

test('subagent_type fork: still', () => {
  const r = lauf(agent({ subagent_type: 'fork', prompt: 'y' }));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('leeres oder kaputtes stdin: still, Exit 0', () => {
  for (const input of ['', '{kaputt', '{}', 'null']) {
    const r = lauf(input);
    assert.equal(r.status, 0, input);
    assert.equal(r.stdout, '', input);
  }
});
