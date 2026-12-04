// Tests fuer scripts/codex-spiegel.mjs: Codex-Kopien (.agents/skills, .codex/agents) = erzeugt aus .claude/ (Audit Nr. 19).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abweichungen, erzeugen, agentToml } from '../../scripts/codex-spiegel.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function probe() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'spiegel-'));
  fs.mkdirSync(path.join(d, '.claude/skills/a/references'), { recursive: true });
  fs.mkdirSync(path.join(d, '.claude/agents'), { recursive: true });
  fs.writeFileSync(path.join(d, '.claude/skills/a/SKILL.md'), '---\nname: a\ndescription: x\n---\nSiehe `.claude/hooks/x`.\n');
  fs.writeFileSync(path.join(d, '.claude/skills/a/references/r.md'), 'ref\n');
  fs.writeFileSync(path.join(d, '.claude/agents/b.md'), '---\nname: b\ndescription: Sag "hi"\n---\n\nText mit \\ und """.\n');
  return d;
}

test('Repository: Codex-Kopien weichen nicht von der Quelle ab', () => {
  assert.deepEqual(abweichungen(repo), [], 'npm run -s codex:spiegel ausfuehren und die Kopien einchecken');
});

test('erzeugen: Dateien byte-gleich, Agent als TOML, danach keine Abweichung', () => {
  const d = probe();
  assert.equal(erzeugen(d), 3);
  assert.equal(fs.readFileSync(path.join(d, '.agents/skills/a/SKILL.md'), 'utf8'), fs.readFileSync(path.join(d, '.claude/skills/a/SKILL.md'), 'utf8'));
  assert.ok(fs.existsSync(path.join(d, '.agents/skills/a/references/r.md')));
  assert.match(fs.readFileSync(path.join(d, '.codex/agents/b.toml'), 'utf8'), /^name = "b"\ndescription = "Sag \\"hi\\""\ndeveloper_instructions = """\n/);
  assert.deepEqual(abweichungen(d), []);
});

test('abweichungen: meldet fehlt, anders und ueberzaehlig; erzeugen raeumt auf', () => {
  const d = probe();
  erzeugen(d);
  fs.writeFileSync(path.join(d, '.agents/skills/a/SKILL.md'), 'Codex fragt Codex\n');
  fs.rmSync(path.join(d, '.agents/skills/a/references/r.md'));
  fs.mkdirSync(path.join(d, '.agents/skills/alt'), { recursive: true });
  fs.writeFileSync(path.join(d, '.agents/skills/alt/SKILL.md'), 'verwaist\n');
  const art = abweichungen(d).map((x) => `${x.art}:${x.pfad}`).sort();
  assert.deepEqual(art, ['anders:.agents/skills/a/SKILL.md', 'fehlt:.agents/skills/a/references/r.md', 'ueberzaehlig:.agents/skills/alt/SKILL.md']);
  erzeugen(d);
  assert.deepEqual(abweichungen(d), []);
});

test('fremde Dateien in .codex/ (Hooks, hooks.json) bleiben unberuehrt', () => {
  const d = probe();
  fs.mkdirSync(path.join(d, '.codex/hooks'), { recursive: true });
  fs.writeFileSync(path.join(d, '.codex/hooks/g.mjs'), 'schutz\n');
  fs.writeFileSync(path.join(d, '.codex/hooks.json'), '{}\n');
  erzeugen(d);
  assert.equal(fs.readFileSync(path.join(d, '.codex/hooks/g.mjs'), 'utf8'), 'schutz\n');
  assert.equal(fs.readFileSync(path.join(d, '.codex/hooks.json'), 'utf8'), '{}\n');
});

test('agentToml: ohne Kopf bricht ab', () => {
  assert.throws(() => agentToml('nur Text'), /ohne Kopf/);
});
