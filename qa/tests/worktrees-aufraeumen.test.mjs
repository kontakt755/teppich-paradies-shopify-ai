// Tests fuer scripts/worktrees-aufraeumen.mjs - nur gemergte, ruhende, saubere Kopien.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { worktrees, grund, dienstPfade, inMainEnthalten, inhaltAufMain, aktivitaetAus, gemergtePrs, erledigtDurch, ableitbar, statusAuswerten, dateienIn, versionierteQuellen, sichereProtokolle, sicherungsOrdner, dateiGleich } from '../../scripts/worktrees-aufraeumen.mjs';

const JETZT = Date.parse('2026-10-24T12:00:00Z');
const basis = (w = {}) => ({
  haupt: '/r', eigene: '/r/.claude/worktrees/ich', gemergt: true, geaendert: [], ignoriert: ['node_modules', '.workflow/'],
  letzteAktivitaet: JETZT - 3 * 86400000, prozessCwds: ['/', '/Users/x'], jetzt: JETZT, ...w,
});
const wt = (pfad, branch = 'claude/x') => ({ pfad, branch, head: 'a'.repeat(40) });

test('worktrees: liest Pfad, HEAD und Branch, auch losgeloest', () => {
  const l = worktrees('worktree /r\nHEAD 111\ndetached\n\nworktree /r/.claude/worktrees/a\nHEAD 222\nbranch refs/heads/claude/a\n\n');
  assert.deepEqual(l, [{ pfad: '/r', head: '111', branch: null }, { pfad: '/r/.claude/worktrees/a', head: '222', branch: 'claude/a' }]);
});

test('gemergt, sauber, ruhend und ohne Prozess: darf weg', () => {
  assert.equal(grund(wt('/r/.claude/worktrees/a'), basis()), null);
});

test('jede einzelne Bedingung haelt die Kopie fest', () => {
  const a = wt('/r/.claude/worktrees/a');
  assert.equal(grund(wt('/r', null), basis()), 'Hauptcheckout');
  assert.equal(grund(wt('/r/.claude/worktrees/ich'), basis()), 'eigene Arbeitskopie');
  assert.match(grund(wt('/d/tp-deploy', 'main'), basis()), /Deploy/);
  assert.match(grund(a, basis({ gemergt: false })), /nicht in origin\/main/);
  assert.match(grund(a, basis({ geaendert: ['?? neu.md'] })), /1 geaenderte/);
  assert.match(grund(a, basis({ ignoriert: ['node_modules', 'CLAUDE-SECURITY-20261022/'] })), /nicht neu erzeugbar sind: CLAUDE-SECURITY/);
  assert.match(grund(a, basis({ ignoriert: ['.env.local'] })), /nicht neu erzeugbar/, 'ignorierte Zugangsdaten werden nie mitgeloescht');
  assert.match(grund(a, basis({ ignoriert: ['.router/'] })), /nicht neu erzeugbar/, '.router/ ist ohne Sicherung nie neu erzeugbar (Codex-Review #1669); gesichert wird in statusAuswerten/sichereProtokolle');
  assert.match(grund(a, basis({ letzteAktivitaet: JETZT - 3600000 })), /24 Stunden/);
  assert.match(grund(a, basis({ letzteAktivitaet: null })), /unbekannt/);
  assert.match(grund(a, basis({ prozessCwds: null })), /lsof/);
  assert.match(grund(a, basis({ prozessCwds: ['/r/.claude/worktrees/a/qa'] })), /Prozess/);
});

test('ein Prozess in einer Kopie mit aehnlichem Namen haelt die andere nicht fest', () => {
  assert.equal(grund(wt('/r/.claude/worktrees/a'), basis({ prozessCwds: ['/r/.claude/worktrees/ab'] })), null);
});

test('neu erzeugbare ignorierte Dateien blockieren nicht', () => {
  const ok = ['node_modules', 'node_modules/', '.workflow/', 'qa/results/', 'SEO_REPORT.md', 'docs/ai-dashboard/issues.json', 'docs/ai-dashboard/bodenwissen.json', 'sections/.DS_Store'];
  assert.equal(grund(wt('/r/.claude/worktrees/a'), basis({ ignoriert: ok })), null);
});

test('ein LaunchAgent, der in die Kopie zeigt, haelt sie fest - auch gemergt und ohne laufenden Prozess', () => {
  const plist = '<dict><key>ProgramArguments</key><array><string>/opt/homebrew/bin/node</string><string>/r/tp-dashboard/operations/scripts/sicherung.mjs</string></array><key>Label</key><string>net.x.sicherung</string></dict>';
  const dienste = dienstPfade([plist]);
  assert.deepEqual(dienste, ['/opt/homebrew/bin/node', '/r/tp-dashboard/operations/scripts/sicherung.mjs']);
  assert.match(grund(wt('/r/tp-dashboard', 'dashboard-betrieb'), basis({ dienste })), /LaunchAgent/);
  assert.equal(grund(wt('/r/tp-dashboard-alt'), basis({ dienste })), null, 'nur echte Unterpfade zaehlen');
  assert.match(grund(wt('/r/.claude/worktrees/a'), basis({ dienste: null })), /LaunchAgents nicht pruefbar/);
});

test('auch Shell-Aufrufe mit $HOME, ${HOME} und ~ zaehlen als Verweis', () => {
  const plist = (s) => `<array><string>/bin/bash</string><string>-lc</string><string>${s}</string></array>`;
  const d = dienstPfade([
    plist('cd "$HOME/tp-dashboard" &amp;&amp; exec npm run -s auslauf:pruefen'),
    plist("cd ${HOME}/tp-andere/ && date"),
    plist('cd ~/tp-dritte; exec npm run x'),
    plist('echo a~/kein-pfad'),
  ], '/Users/t');
  assert.ok(d.includes('/Users/t/tp-dashboard'), d.join(' '));
  assert.ok(d.includes('/Users/t/tp-andere'));
  assert.ok(d.includes('/Users/t/tp-dritte'));
  assert.ok(!d.some((p) => p.includes('kein-pfad') && p.startsWith('/Users/t')), 'a~/x ist kein Home-Pfad');
  assert.match(grund(wt('/Users/t/tp-dashboard', 'dashboard-betrieb'), basis({ dienste: d })), /LaunchAgent/);
});

test('inMainEnthalten: patch-gleicher Branch (Squash eines Commits, Cherry-Pick) gilt als gemergt, eigene Arbeit nicht', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-wt-cherry-'));
  const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const datei = (name, inhalt) => fs.writeFileSync(path.join(repo, name), inhalt);
  try {
    g('init', '-q', '-b', 'main');
    g('config', 'user.email', 't@example.invalid'); g('config', 'user.name', 'Test'); g('config', 'commit.gpgsign', 'false');
    datei('a.txt', 'a\n'); g('add', 'a.txt'); g('commit', '-q', '-m', 'start');
    // Branch mit einem Commit, auf main per Squash (gleicher Patch, anderer Commit) uebernommen
    g('checkout', '-q', '-b', 'claude/squash');
    datei('b.txt', 'b\n'); g('add', 'b.txt'); g('commit', '-q', '-m', 'arbeit');
    const squashHead = g('rev-parse', 'HEAD');
    g('checkout', '-q', 'main');
    g('merge', '-q', '--squash', 'claude/squash'); g('commit', '-q', '-m', 'Squash (#1)');
    datei('c.txt', 'c\n'); g('add', 'c.txt'); g('commit', '-q', '-m', 'weiter auf main');
    // Branch mit eigener, nicht uebernommener Arbeit
    g('checkout', '-q', '-b', 'claude/offen', squashHead);
    datei('d.txt', 'd\n'); g('add', 'd.txt'); g('commit', '-q', '-m', 'eigene arbeit');
    const offenHead = g('rev-parse', 'HEAD');
    g('checkout', '-q', 'main');
    assert.match(g('cherry', 'main', squashHead), /^- /, 'git cherry ohne +');
    assert.equal(inMainEnthalten(squashHead, repo, 'main'), true, 'Squash-gleicher Branch gilt als gemergt');
    assert.equal(inMainEnthalten(offenHead, repo, 'main'), false, 'Branch mit eigener Arbeit bleibt');
    assert.equal(inMainEnthalten(g('rev-parse', 'HEAD~1'), repo, 'main'), true, 'Vorfahre gilt weiter als gemergt');
    assert.equal(inMainEnthalten('f'.repeat(40), repo, 'main'), false, 'unbekannter Commit gilt nie als gemergt');
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

// --- Abgeleitete Kopien der Codex-App und Protokolle (.router/) ---------------------------------

const kennt = (...pfade) => (p) => pfade.includes(p);

test('ableitbar: nur Kopien mit versionierter Quelle', () => {
  const k = kennt('.claude/hooks/git-gh-guard.mjs', '.claude/skills/deploy/SKILL.md', '.claude/agents/control-center.md', '.agents/hooks.json');
  assert.equal(ableitbar('.codex/hooks.json', k), true);
  assert.equal(ableitbar('.codex/hooks/git-gh-guard.mjs', k), true);
  assert.equal(ableitbar('.codex/hooks/eigener-hook.mjs', k), false, 'eigene Datei ohne Quelle bleibt');
  assert.equal(ableitbar('.codex/hooks/alt/git-gh-guard.mjs', k), false);
  assert.equal(ableitbar('.agents/skills/deploy/SKILL.md', k), true);
  assert.equal(ableitbar('.agents/skills/eigener/SKILL.md', k), false);
  assert.equal(ableitbar('.agents/hooks.json', k), true);
  assert.equal(ableitbar('.agents/notiz.md', k), false);
  assert.equal(ableitbar('.codex/agents/control-center.toml', k), true);
  assert.equal(ableitbar('.codex/config.toml', k), false);
  assert.equal(ableitbar('sections/x.liquid', k), false);
});

test('statusAuswerten: abgeleitete Kopien und .router/ blockieren nicht, Fremdes schon', () => {
  const k = kennt('.claude/hooks/a.mjs', '.claude/skills/deploy/SKILL.md');
  const dateien = { '.codex/': ['.codex/hooks.json', '.codex/hooks/a.mjs'], '.agents/': ['.agents/skills/deploy/SKILL.md'] };
  const auswerten = (zeilen) => statusAuswerten(zeilen, { kennt: k, dateienIn: (o) => dateien[o] ?? [] });

  const ok = auswerten(['?? .codex/', '?? .agents/', '!! .router/', '!! node_modules', '!! .workflow/']);
  assert.deepEqual(ok.geaendert, []);
  assert.deepEqual(ok.ignoriert, []);
  assert.deepEqual(ok.sichern, ['.router/']);
  assert.deepEqual(ok.regenerierbar.sort(), ['.agents/skills/deploy/SKILL.md', '.codex/hooks.json', '.codex/hooks/a.mjs']);
  assert.equal(grund(wt('/r/.claude/worktrees/a'), basis({ geaendert: ok.geaendert, ignoriert: ok.ignoriert })), null);

  dateien['.codex/'].push('.codex/hooks/eigen.mjs');
  const fremd = auswerten(['?? .codex/', ' M scripts/x.mjs', '!! .env.local', '?? notiz.md']);
  assert.deepEqual(fremd.geaendert, ['?? .codex/', ' M scripts/x.mjs', '?? notiz.md'], 'ein Fremdling macht den ganzen Ordner zur Aenderung');
  assert.deepEqual(fremd.ignoriert, ['.env.local']);
  assert.deepEqual(fremd.regenerierbar, []);
});

test('statusAuswerten mit echtem git: veraltete Kopien in einer Kopie ohne neues .gitignore', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-wt-status-'));
  const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const schreibe = (rel, inhalt = 'x\n') => { fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true }); fs.writeFileSync(path.join(repo, rel), inhalt); };
  try {
    g('init', '-q', '-b', 'main');
    g('config', 'user.email', 't@example.invalid'); g('config', 'user.name', 'Test'); g('config', 'commit.gpgsign', 'false');
    schreibe('.gitignore', '.router/\nnode_modules/\n');
    schreibe('.claude/hooks/git-gh-guard.mjs'); schreibe('.claude/skills/deploy/SKILL.md');
    g('add', '-A'); g('commit', '-q', '-m', 'start');
    // Was die Codex-App ablegt, dazu Protokolle und eigene Arbeit
    schreibe('.codex/hooks.json', '{}'); schreibe('.codex/hooks/git-gh-guard.mjs'); schreibe('.codex/hooks/SETUP-ALT.md');
    schreibe('.agents/skills/deploy/SKILL.md'); schreibe('.router/control-center-audit.jsonl', '{}\n');
    const lies = () => g('status', '--porcelain', '--ignored').split('\n').filter(Boolean);
    const auswerten = () => statusAuswerten(lies(), { kennt: versionierteQuellen(repo, repo, 'HEAD'), dateienIn: (o) => dateienIn(repo, o) });

    // SETUP-ALT.md hat keine Quelle in .claude/hooks: die ganze Kopie bleibt
    let r = auswerten();
    assert.ok(r.geaendert.some((z) => z.includes('.codex')), `eigene Datei haelt fest: ${JSON.stringify(r)}`);
    fs.rmSync(path.join(repo, '.codex/hooks/SETUP-ALT.md'));

    r = auswerten();
    assert.deepEqual(r.geaendert, []);
    assert.deepEqual(r.ignoriert, []);
    assert.deepEqual(r.sichern, ['.router/']);
    assert.deepEqual(r.regenerierbar.sort(), ['.agents/skills/deploy/SKILL.md', '.codex/hooks.json', '.codex/hooks/git-gh-guard.mjs']);

    // Wie im Lauf: sichern, abgeleitete Kopien loeschen, danach ist die Kopie fuer git sauber
    const ziel = path.join(repo, '..', path.basename(repo) + '-sicherung');
    const datei = sichereProtokolle({ pfad: repo }, r.sichern, ziel);
    assert.match(execFileSync('tar', ['-tzf', datei], { encoding: 'utf8' }), /\.router\/control-center-audit\.jsonl/);
    for (const d of r.regenerierbar) fs.rmSync(path.join(repo, d), { force: true });
    assert.equal(g('status', '--porcelain').trim(), '', 'git sieht nach dem Loeschen der Kopien nichts Unversioniertes mehr');
    fs.rmSync(ziel, { recursive: true, force: true });
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('sichereProtokolle: zweite Sicherung gleichen Namens ueberschreibt nichts; Fehler wirft', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-wt-sich-'));
  try {
    const kopie = path.join(tmp, 'kopie'); fs.mkdirSync(path.join(kopie, '.router'), { recursive: true });
    fs.writeFileSync(path.join(kopie, '.router', 'a.jsonl'), 'a\n');
    const ziel = path.join(tmp, 'sicherung');
    const eins = sichereProtokolle({ pfad: kopie }, ['.router/'], ziel);
    const zwei = sichereProtokolle({ pfad: kopie }, ['.router/'], ziel);
    assert.notEqual(eins, zwei);
    assert.ok(fs.existsSync(eins) && fs.existsSync(zwei));
    assert.throws(() => sichereProtokolle({ pfad: kopie }, ['.router-gibt-es-nicht/'], ziel), 'fehlende Quelle bricht ab - dann bleibt die Kopie stehen');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('sicherungsOrdner: Standard unter teppich-paradies-analyse mit Datum, Umgebungsvariable gewinnt', () => {
  assert.match(sicherungsOrdner(Date.parse('2026-12-15T10:00:00Z'), {}), /teppich-paradies-analyse\/worktree-sicherung-2026-12-15$/);
  assert.equal(sicherungsOrdner(0, { TP_WORKTREE_SICHERUNG: '/x/y' }), '/x/y');
});

test('feste Betriebs-Checkouts bleiben immer - auch gemergt, sauber, ruhend und ohne LaunchAgent', () => {
  for (const n of ['tp-dashboard', 'tp-bestellungen']) {
    assert.match(grund(wt(`/Users/t/${n}`, null), basis({ home: '/Users/t', dienste: [] })), /Betriebs-Checkout/);
  }
  assert.equal(grund(wt('/Users/t/tp-bestellungen-alt', null), basis({ home: '/Users/t', dienste: [] })), null, 'nur der genaue Pfad ist geschuetzt');
  assert.equal(grund(wt('/Users/andere/tp-bestellungen', null), basis({ home: '/Users/t', dienste: [] })), null, 'nur im eigenen Home');
});

test('settings.local.json: nur die unveraenderte Kopie des Hauptcheckouts blockiert nicht', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-wt-settings-'));
  try {
    const haupt = path.join(tmp, 'haupt.json'); const gleich = path.join(tmp, 'gleich.json'); const anders = path.join(tmp, 'anders.json');
    fs.writeFileSync(haupt, '{"permissions":{"allow":["a"]}}'); fs.writeFileSync(gleich, '{"permissions":{"allow":["a"]}}');
    fs.writeFileSync(anders, '{"permissions":{"allow":["a","eigene-freigabe"]}}');
    assert.equal(dateiGleich(gleich, haupt), true);
    assert.equal(dateiGleich(anders, haupt), false);
    assert.equal(dateiGleich(path.join(tmp, 'fehlt.json'), haupt), false, 'fehlende Datei gilt als verschieden');
    const zeilen = ['!! .claude/settings.local.json'];
    assert.deepEqual(statusAuswerten(zeilen, { kennt: () => false, gleichWieHaupt: () => true }).ignoriert, []);
    assert.deepEqual(statusAuswerten(zeilen, { kennt: () => false, gleichWieHaupt: () => false }).ignoriert, ['.claude/settings.local.json']);
    assert.deepEqual(statusAuswerten(zeilen, { kennt: () => false }).ignoriert, ['.claude/settings.local.json'], 'ohne Vergleich bleibt es stehen');
    assert.deepEqual(statusAuswerten(['!! .env.local'], { kennt: () => false, gleichWieHaupt: () => true }).ignoriert, ['.env.local'], 'andere Dateien sind nie betroffen');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('gemergtePrs: nur gemergter PR mit gleichem Head-Commit zaehlt', () => {
  const f = gemergtePrs([{ headRefName: 'claude/a', headRefOid: 'aaa', number: 7 }, { headRefName: 'claude/b', headRefOid: 'bbb', number: 8 }]);
  assert.equal(f('claude/a', 'aaa'), 7);
  assert.equal(f('claude/a', 'neu'), null, 'lokal weitergearbeitet: bleibt');
  assert.equal(f('claude/c', 'aaa'), null);
  assert.equal(f(null, 'aaa'), null);
  assert.equal(gemergtePrs(null)('x', 'y'), null);
});

test('erledigtDurch: Merge-Probe erkennt Squash ueber mehrere Commits, gemergter PR nur mit gleichem Head, offene Arbeit bleibt', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-erledigt-'));
  const g = (...a) => execFileSync('git', ['-C', tmp, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim();
  try {
    g('init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(tmp, 'a.txt'), '1\n'); g('add', '.'); g('commit', '-qm', 'basis');
    g('checkout', '-q', '-b', 'mehr'); // zwei Commits, auf main als ein Squash-Commit
    fs.writeFileSync(path.join(tmp, 'b.txt'), 'b\n'); g('add', '.'); g('commit', '-qm', 'b');
    fs.appendFileSync(path.join(tmp, 'b.txt'), 'c\n'); g('add', '.'); g('commit', '-qm', 'c');
    const mehrHead = g('rev-parse', 'HEAD');
    g('checkout', '-q', 'main');
    fs.writeFileSync(path.join(tmp, 'b.txt'), 'b\nc\n'); g('add', '.'); g('commit', '-qm', 'squash');
    g('checkout', '-q', '-b', 'offen', 'main~1');
    fs.writeFileSync(path.join(tmp, 'x.txt'), 'x\n'); g('add', '.'); g('commit', '-qm', 'x');
    const offenHead = g('rev-parse', 'HEAD');
    g('checkout', '-q', 'main');
    assert.equal(inMainEnthalten(mehrHead, tmp, 'main'), false, 'Squash ueber 2 Commits: cherry reicht nicht');
    assert.equal(inhaltAufMain(mehrHead, tmp, 'main'), true);
    assert.equal(inhaltAufMain(offenHead, tmp, 'main'), false);
    assert.equal(inhaltAufMain('f'.repeat(40), tmp, 'main'), false);
    assert.match(erledigtDurch({ branch: 'mehr', head: mehrHead }, tmp, null, 'main'), /Merge-Probe/);
    assert.equal(erledigtDurch({ branch: 'offen', head: offenHead }, tmp, null, 'main'), null, 'ohne gh bleibt offene Arbeit stehen');
    assert.equal(erledigtDurch({ branch: 'offen', head: offenHead }, tmp, gemergtePrs([{ headRefName: 'offen', headRefOid: 'andere', number: 3 }]), 'main'), null, 'PR mit anderem Head zaehlt nicht');
    assert.match(erledigtDurch({ branch: 'offen', head: offenHead }, tmp, gemergtePrs([{ headRefName: 'offen', headRefOid: offenHead, number: 3 }]), 'main'), /PR #3/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('aktivitaetAus: ohne Reflog zaehlt die juengste Zeit von HEAD/index/ORIG_HEAD/FETCH_HEAD und Ordner; ohne jede Zeit null', () => {
  const zeiten = { '/g/HEAD': 100, '/g/index': 500, '/g/FETCH_HEAD': 300, '/k': 200 };
  const m = (p) => zeiten[p] ?? null;
  assert.equal(aktivitaetAus('/g', '/k', m), 500, 'kein logs/HEAD: index ist die juengste Zeit');
  assert.equal(aktivitaetAus('/g', '/k', (p) => (p === '/g/logs/HEAD' ? 900 : m(p))), 900, 'Reflog zaehlt weiter mit');
  assert.equal(aktivitaetAus('/g', '/k', (p) => (p === '/k' ? 700 : m(p))), 700, 'Ordner kann juenger sein');
  assert.equal(aktivitaetAus('/g', '/k', () => null), null, 'nicht bestimmbar: Kopie bleibt');
});
