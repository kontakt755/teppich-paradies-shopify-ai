// Von test-kein-netz.test.mjs gestartet, bewusst ohne eigenen Import der Netzsperre.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('Sperre gilt hier und im Kindprozess', () => {
  assert.equal(globalThis.__tpTestKeinNetz, true);
  assert.equal(spawnSync(process.execPath, ['-p', 'globalThis.__tpTestKeinNetz'], { encoding: 'utf8' }).stdout.trim(), 'true');
});
