// Test fuer gedaechtnis-sync.sh.  Aufruf: node --test .claude/hooks/gedaechtnis-sync.test.mjs
// Arbeitet nur mit lokalen Wegwerf-Repos (bare "origin" + zwei Checkouts), kein Netz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'gedaechtnis-sync.sh');
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const sync = (modus, ordner, ...vorne) => spawnSync('bash', [HOOK, ...vorne, modus, ordner], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });

function aufbau() {
  const basis = mkdtempSync(join(tmpdir(), 'gs-'));
  const origin = join(basis, 'origin.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  const klon = (name) => {
    const p = join(basis, name);
    execFileSync('git', ['clone', '-q', origin, p], { stdio: 'ignore' });
    git(p, 'config', 'user.name', 't'); git(p, 'config', 'user.email', 't@t');
    return p;
  };
  const a = klon('a');
  writeFileSync(join(a, 'MEMORY.md'), '# Index\n');
  git(a, 'add', '-A'); git(a, 'commit', '-q', '-m', 'start'); git(a, 'push', '-q', '-u', 'origin', 'main');
  const b = klon('b');
  return { a, b };
}

test('Ordner ohne .git: still, Exit 0', () => {
  const leer = mkdtempSync(join(tmpdir(), 'gs-leer-'));
  const r = sync('push', leer);
  assert.equal(r.status, 0);
  assert.equal(r.stdout + r.stderr, '');
});

test('push bringt neue Notiz zum origin, pull holt sie auf den anderen Mac', () => {
  const { a, b } = aufbau();
  writeFileSync(join(a, 'neu.md'), 'gelernt auf a\n');
  assert.equal(sync('push', a).status, 0);
  assert.equal(sync('pull', b).status, 0);
  assert.equal(readFileSync(join(b, 'neu.md'), 'utf8'), 'gelernt auf a\n');
  assert.match(git(b, 'log', '-1', '--format=%s'), /^Gedaechtnis /);
});

test('Konflikt in derselben Markdown-Stelle: beide Zeilen bleiben, nichts geht verloren', () => {
  const { a, b } = aufbau();
  writeFileSync(join(a, 'MEMORY.md'), '# Index\n- a\n');
  sync('push', a);
  writeFileSync(join(b, 'MEMORY.md'), '# Index\n- b\n');
  assert.equal(sync('push', b).status, 0);
  assert.ok(!existsSync(join(b, '.git', 'rebase-merge')));
  for (const ordner of [b, a]) {
    if (ordner === a) sync('pull', a);
    const inhalt = readFileSync(join(ordner, 'MEMORY.md'), 'utf8');
    assert.match(inhalt, /^# Index$/m);
    assert.match(inhalt, /^- a$/m);
    assert.match(inhalt, /^- b$/m);
  }
  assert.equal(git(b, 'status', '--porcelain'), '');
});

test('Konflikt in einer Binaerdatei: Abbruch ohne Verlust, Rebase nicht haengend', () => {
  const { a, b } = aufbau();
  writeFileSync(join(a, 'bild.bin'), Buffer.from([0, 1, 2, 3]));
  sync('push', a);
  sync('pull', b);
  writeFileSync(join(a, 'bild.bin'), Buffer.from([0, 9, 9, 9]));
  sync('push', a);
  writeFileSync(join(b, 'bild.bin'), Buffer.from([0, 7, 7, 7]));
  const r = sync('push', b, '--streng');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Konflikt mit dem Fernstand nicht loesbar/);
  assert.ok(!existsSync(join(b, '.git', 'rebase-merge')));
  assert.deepEqual([...readFileSync(join(b, 'bild.bin'))], [0, 7, 7, 7], 'lokale Fassung bleibt');
  assert.match(git(b, 'log', '-1', '--format=%s'), /^Gedaechtnis /);
});

test('pull meldet Rueckstand/Vorsprung auf stdout, bei aktuellem Stand keine Ausgabe', () => {
  const { a, b } = aufbau();
  const sauber = sync('pull', b);
  assert.equal(sauber.stdout + sauber.stderr, '', 'aktuell = still');
  // lokaler Commit, der nicht gepusht werden konnte -> vor origin
  writeFileSync(join(b, 'lokal.md'), 'lokal\n');
  git(b, 'add', '-A'); git(b, 'commit', '-q', '-m', 'lokal');
  const vor = sync('pull', b);
  assert.equal(vor.status, 0);
  assert.match(vor.stdout, /Hinweis: Gedaechtnis-Sync \(pull\).*1 Commit\(s\) vor/);
  assert.ok(a);
});

test('pull nach fehlgeschlagenem push: Sitzung sieht den Vorsprung auf stdout', () => {
  const { a } = aufbau();
  const echt = git(a, 'remote', 'get-url', 'origin');
  git(a, 'remote', 'set-url', 'origin', join(tmpdir(), 'gibt-es-nicht.git'));
  writeFileSync(join(a, 'x.md'), 'x\n');
  sync('push', a);
  git(a, 'remote', 'set-url', 'origin', echt);
  git(a, 'fetch', '-q', 'origin', 'main');
  const r = sync('pull', a);
  assert.match(r.stdout, /vor und 0 hinter origin\/main/);
});

test('Sperre belegt: Abbruch mit Meldung, nichts veraendert; verwaiste Sperre wird uebernommen', () => {
  const { a } = aufbau();
  writeFileSync(join(a, 'n.md'), 'n\n');
  const sperre = join(a, '.git', 'gedaechtnis-sync.lock');
  mkdirSync(sperre);
  const r = sync('push', a, '--streng');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /anderer Sync-Lauf aktiv/);
  assert.equal(git(a, 'log', '-1', '--format=%s'), 'start', 'nichts committet');
  assert.ok(existsSync(sperre), 'fremde Sperre bleibt');
  // verwaist: aelter als 5 Minuten
  const alt = new Date(Date.now() - 10 * 60 * 1000);
  utimesSync(sperre, alt, alt);
  assert.equal(sync('push', a, '--streng').status, 0);
  assert.ok(!existsSync(sperre), 'Sperre nach dem Lauf freigegeben');
  assert.equal(readFileSync(join(a, 'n.md'), 'utf8'), 'n\n');
});

test('kein erreichbarer origin: still, Exit 0, Arbeit bleibt lokal', () => {
  const { a } = aufbau();
  git(a, 'remote', 'set-url', 'origin', join(tmpdir(), 'gibt-es-nicht.git'));
  writeFileSync(join(a, 'x.md'), 'x\n');
  const r = sync('push', a);
  assert.equal(r.status, 0);
  assert.equal(readFileSync(join(a, 'x.md'), 'utf8'), 'x\n');
});

test('unbekannter Modus: Exit 2', () => {
  const d = mkdtempSync(join(tmpdir(), 'gs-m-')); mkdirSync(join(d, '.git'));
  assert.equal(sync('irgendwas', d).status, 2);
});

test('kein erreichbarer origin: Hook bleibt bei Exit 0, meldet es aber; --streng liefert Exit 1', () => {
  const { a } = aufbau();
  git(a, 'remote', 'set-url', 'origin', join(tmpdir(), 'gibt-es-nicht.git'));
  writeFileSync(join(a, 'y.md'), 'y\n');
  const hook = sync('push', a);
  assert.equal(hook.status, 0);
  assert.match(hook.stderr, /push fehlgeschlagen/);
  const pull = sync('pull', a);
  assert.match(pull.stdout, /Hinweis: Gedaechtnis-Sync \(pull\)/, 'beim Sitzungsstart sieht die Sitzung den Fehler');
  const streng = sync('push', a, '--streng');
  assert.equal(streng.status, 1);
  assert.match(streng.stderr, /push fehlgeschlagen/);
});

test('--streng: fehlender Ordner ist ein Fehler, als Hook nicht', () => {
  const weg = join(tmpdir(), `gs-weg-${process.pid}`);
  assert.equal(sync('pull', weg).status, 0);
  const r = sync('pull', weg, '--streng');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Ordner fehlt/);
});

test('aus einem Worktree: Ordner des Hauptcheckouts, nicht des Worktrees', () => {
  const { a } = aufbau();
  writeFileSync(join(a, 'aus-a.md'), 'neu\n');
  git(a, 'add', '-A'); git(a, 'commit', '-q', '-m', 'neu'); git(a, 'push', '-q');
  // Projekt-Repository mit Worktree, eigenes HOME mit dem Gedaechtnis des Hauptcheckouts
  const basis = mkdtempSync(join(tmpdir(), 'gs-wt-'));
  const haupt = join(basis, 'projekt');
  mkdirSync(haupt);
  git(haupt, 'init', '-q', '-b', 'main');
  writeFileSync(join(haupt, 'x'), 'x\n');
  mkdirSync(join(haupt, '.claude', 'hooks'), { recursive: true });
  writeFileSync(join(haupt, '.claude', 'hooks', 'gedaechtnis-sync.sh'), '# Platzhalter\n');
  git(haupt, 'add', '-A');
  execFileSync('git', ['commit', '-q', '-m', 'start'], { cwd: haupt, env: { ...process.env, ...GIT_ENV } });
  const wt = join(basis, 'wt');
  git(haupt, 'worktree', 'add', '-q', '-b', 'thema', wt);
  const hauptEcht = dirname(git(wt, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  const home = join(basis, 'home');
  const vault = join(home, '.claude', 'projects', hauptEcht.replace(/\//g, '-'), 'memory');
  mkdirSync(dirname(vault), { recursive: true });
  execFileSync('git', ['clone', '-q', git(a, 'remote', 'get-url', 'origin'), vault], { stdio: 'ignore' });
  writeFileSync(join(a, 'spaeter.md'), 'spaeter\n');
  git(a, 'add', '-A'); git(a, 'commit', '-q', '-m', 'spaeter'); git(a, 'push', '-q');
  const r = spawnSync('bash', [HOOK, '--streng', 'pull'], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV, HOME: home, CLAUDE_PROJECT_DIR: wt } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(vault, 'spaeter.md'), 'utf8'), 'spaeter\n');
});

test('push: scheitert git add, meldet der Sync das - als Hook Exit 0, mit --streng Exit 1', () => {
  // Codex-Review #1669: vorher schob push den alten Stand erfolgreich hoch und
  // endete auch mit --streng mit Exit 0, obwohl die neue Notiz ungesichert blieb.
  const { a } = aufbau();
  writeFileSync(join(a, 'z.md'), 'z\n');
  writeFileSync(join(a, '.git', 'index.lock'), '');
  const hook = sync('push', a);
  assert.equal(hook.status, 0);
  assert.match(hook.stderr, /git add fehlgeschlagen/);
  const streng = sync('push', a, '--streng');
  assert.equal(streng.status, 1);
  assert.match(streng.stderr, /git add fehlgeschlagen/);
});

test('push: eigene Loeschung gegen fremde Aenderung geht nicht still verloren', () => {
  // Codex-Review #1669, Runde 2: checkout --theirs scheiterte, add -A nahm den
  // Fremdstand, die eigene Loeschung verschwand und der Sync meldete Erfolg.
  const { a, b } = aufbau();
  writeFileSync(join(a, 'MEMORY.md'), '# Index\n- neu auf a\n');
  assert.equal(sync('push', a).status, 0);
  git(b, 'rm', '-q', 'MEMORY.md');
  const r = sync('push', b, '--streng');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Konflikt mit dem Fernstand nicht loesbar/);
  assert.ok(!existsSync(join(b, '.git', 'rebase-merge')), 'kein haengender Rebase');
  assert.match(git(b, 'log', '-1', '--format=%s'), /^Gedaechtnis /, 'die eigene Loeschung bleibt als lokaler Commit erhalten');
  assert.match(git(b, 'show', 'origin/main:MEMORY.md'), /neu auf a/, 'die fremde Fassung bleibt auf origin');
});

test('Projektordner ausserhalb eines Repositorys (w-517): Ordner aus dem Repository des Skripts', () => {
  const home = mkdtempSync(join(tmpdir(), 'gs-home-'));
  const fremd = mkdtempSync(join(tmpdir(), 'gs-fremd-'));
  git(fremd, 'init', '-q'); // auch ein fremdes Git-Repository zaehlt nicht als Projektordner
  const haupt = dirname(git(dirname(HOOK), 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  const r = spawnSync('bash', [HOOK, '--streng', 'pull'], { encoding: 'utf8', env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: fremd } });
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes(join(home, '.claude', 'projects', haupt.replace(/\//g, '-'), 'memory')), r.stderr);
});

test('Notiz mit Kopfdaten auf beiden Rechnern geaendert: kein Union, Abbruch ohne doppelte Felder', () => {
  // Codex-Review #2581: Union ueber alle *.md ergab `status: in-arbeit` plus
  // `status: fertig`; der Uebergabe-Parser nahm `fertig`, die offene Aufgabe verschwand.
  const { a, b } = aufbau();
  const kopf = (status) => `---\nstatus: ${status}\n---\nUebergabe\n`;
  writeFileSync(join(a, 'uebergabe.md'), kopf('offen'));
  sync('push', a);
  sync('pull', b);
  writeFileSync(join(a, 'uebergabe.md'), kopf('fertig'));
  assert.equal(sync('push', a).status, 0);
  writeFileSync(join(b, 'uebergabe.md'), kopf('in-arbeit'));
  const r = sync('push', b, '--streng');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Konflikt mit dem Fernstand nicht loesbar/);
  assert.ok(!existsSync(join(b, '.git', 'rebase-merge')), 'kein haengender Rebase');
  assert.equal(readFileSync(join(b, 'uebergabe.md'), 'utf8'), kopf('in-arbeit'), 'lokale Fassung unveraendert, ein Statusfeld');
  assert.equal(git(b, 'show', 'origin/main:uebergabe.md'), kopf('fertig').trim(), 'Fernstand unveraendert');
});

test('alte Einstellung `*.md merge=union` wird durch die enge Regel ersetzt', () => {
  const { a } = aufbau();
  mkdirSync(join(a, '.git', 'info'), { recursive: true });
  writeFileSync(join(a, '.git', 'info', 'attributes'), '*.md merge=union\n');
  sync('pull', a);
  const attr = readFileSync(join(a, '.git', 'info', 'attributes'), 'utf8');
  assert.doesNotMatch(attr, /^\*\.md merge=union$/m);
  assert.match(attr, /^\/MEMORY\.md merge=union$/m);
});

test('Attributdatei ohne abschliessenden Zeilenumbruch: Regel kommt auf eine eigene Zeile', () => {
  // Codex-Review #2581, Runde 4.
  const { a } = aufbau();
  mkdirSync(join(a, '.git', 'info'), { recursive: true });
  writeFileSync(join(a, '.git', 'info', 'attributes'), '*.png binary');
  sync('pull', a);
  const attr = readFileSync(join(a, '.git', 'info', 'attributes'), 'utf8');
  assert.equal(attr, '*.png binary\n/MEMORY.md merge=union\n');
  assert.match(git(a, 'check-attr', 'merge', 'MEMORY.md'), /merge: union/);
});

test('alte Sperre, deren Besitzer noch laeuft, wird nicht uebernommen', () => {
  const { a } = aufbau();
  writeFileSync(join(a, 'n.md'), 'n\n');
  const sperre = join(a, '.git', 'gedaechtnis-sync.lock');
  mkdirSync(sperre);
  writeFileSync(join(sperre, 'pid'), `${process.pid}\n`);
  const alt = new Date(Date.now() - 10 * 60 * 1000);
  utimesSync(sperre, alt, alt);
  const r = sync('push', a, '--streng');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /anderer Sync-Lauf aktiv/);
  assert.ok(existsSync(join(sperre, 'pid')), 'fremde Sperre samt Besitzer bleibt');
  assert.equal(git(a, 'log', '-1', '--format=%s'), 'start', 'nichts committet');
  // Besitzer beendet: jetzt gilt die alte Sperre als verwaist.
  writeFileSync(join(sperre, 'pid'), '999999\n');
  utimesSync(sperre, alt, alt);
  assert.equal(sync('push', a, '--streng').status, 0);
  assert.ok(!existsSync(sperre));
});

test('zwei gleichzeitige Starter vor einer verwaisten Sperre: beide laufen nacheinander durch', async () => {
  // Codex-Review #2581, Runde 2: die Uebernahme darf die frische Sperre des anderen nicht loeschen.
  const { a } = aufbau();
  const sperre = join(a, '.git', 'gedaechtnis-sync.lock');
  mkdirSync(join(a, '.git', 'info'), { recursive: true });
  for (let runde = 0; runde < 3; runde += 1) {
    mkdirSync(sperre);
    writeFileSync(join(sperre, 'pid'), '999999\n');
    const alt = new Date(Date.now() - 10 * 60 * 1000);
    utimesSync(sperre, alt, alt);
    writeFileSync(join(a, `r${runde}.md`), `r${runde}\n`);
    writeFileSync(join(a, '.git', 'info', 'attributes'), '*.md merge=union\n*.png binary\n');
    const start = () => new Promise((fertig) => {
      const beginn = Date.now();
      const k = spawn('bash', [HOOK, '--streng', 'push', a], { env: { ...process.env, ...GIT_ENV } });
      let err = '';
      k.stderr.on('data', (d) => { err += d; });
      k.on('close', (status) => fertig({ status, err, ms: Date.now() - beginn }));
    });
    const laeufe = await Promise.all([start(), start()]);
    // Der Hook wartet bewusst nur ca. 10 s auf die Sperre (Hook darf nicht blockieren). Unter
    // Last 300-600 haelt der erste Lauf sie laenger, dann gibt der zweite mit "anderer
    // Sync-Lauf aktiv" auf (22.12.2026). Das ist nur zulaessig, wenn der andere Lauf
    // nachweislich laenger als diese Wartezeit lief und selbst sauber durchkam - also die
    // Sperre respektiert wurde. Der aufgebende Lauf muss danach allein durchlaufen.
    const aufgegeben = laeufe.filter((l) => l.status !== 0);
    assert.ok(aufgegeben.length <= 1, laeufe.map((l) => l.err).join('\n'));
    if (aufgegeben.length === 1) {
      const [anderer] = laeufe.filter((l) => l.status === 0);
      assert.match(aufgegeben[0].err, /anderer Sync-Lauf aktiv/, aufgegeben[0].err);
      assert.ok(anderer.ms >= 9000, `Aufgabe nur nach abgelaufener Wartezeit, anderer Lauf dauerte ${anderer.ms} ms`);
      const r = sync('push', a, '--streng');
      assert.equal(r.status, 0, r.stderr);
    }
    assert.ok(!existsSync(sperre), 'Sperre frei');
    assert.ok(!existsSync(`${sperre}.uebernahme`), 'Uebernahme-Sperre frei');
    assert.ok(!existsSync(join(a, '.git', 'rebase-merge')), 'kein haengender Rebase');
    assert.equal(git(a, 'status', '--porcelain'), '');
    assert.equal(git(a, 'rev-parse', 'HEAD'), git(a, 'rev-parse', 'origin/main'));
    const attr = readFileSync(join(a, '.git', 'info', 'attributes'), 'utf8').split('\n').filter(Boolean).sort();
    assert.deepEqual(attr, ['*.png binary', '/MEMORY.md merge=union'], 'fremde Regel bleibt, Altregel weg, neue Regel genau einmal');
  }
});

test('liegengebliebene Uebernahme-Sperre: Meldung, nichts veraendert', () => {
  const { a } = aufbau();
  writeFileSync(join(a, 'n.md'), 'n\n');
  const sperre = join(a, '.git', 'gedaechtnis-sync.lock');
  mkdirSync(sperre); mkdirSync(`${sperre}.uebernahme`);
  const alt = new Date(Date.now() - 10 * 60 * 1000);
  utimesSync(sperre, alt, alt); utimesSync(`${sperre}.uebernahme`, alt, alt);
  const r = sync('push', a, '--streng');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /liegengebliebene Uebernahme-Sperre/);
  assert.equal(git(a, 'log', '-1', '--format=%s'), 'start');
});

// Ubuntu 26.04 (uutils coreutils 0.10, auch der CI-Runner): zwei gleichzeitige `mkdir` auf
// denselben Ordner melden beide Erfolg - gemessen 2151 von 3000 Versuchen. Die Sperre hielten
// dann zwei Laeufe zugleich und stiessen an .git/index.lock zusammen (CI 22.12.2026, im Container
// nachgestellt: 22 von 154 Runden). Hier steht dieses mkdir dauerhaft im PATH statt nur im
// Wettlauf-Fenster: es meldet Erfolg, obwohl der Ordner schon da ist. `sleep` kehrt sofort
// zurueck, damit die zehn Wartesekunden des Hooks den Test nicht bremsen.
function nachgiebigesMkdir() {
  const bin = mkdtempSync(join(tmpdir(), 'gs-bin-'));
  writeFileSync(join(bin, 'mkdir'), '#!/bin/bash\n/bin/mkdir "$@" 2>/dev/null || [ -d "${!#}" ]\n', { mode: 0o755 });
  writeFileSync(join(bin, 'sleep'), '#!/bin/bash\nexit 0\n', { mode: 0o755 });
  return { ...process.env, ...GIT_ENV, PATH: `${bin}:${process.env.PATH}` };
}

test('mkdir meldet Erfolg trotz vorhandener Sperre (Ubuntu 26.04): der laufende Besitzer behaelt sie', () => {
  const { a } = aufbau();
  writeFileSync(join(a, 'n.md'), 'n\n');
  const sperre = join(a, '.git', 'gedaechtnis-sync.lock');
  mkdirSync(sperre);
  writeFileSync(join(sperre, 'pid'), `${process.pid}\n`);
  const r = spawnSync('bash', [HOOK, '--streng', 'push', a], { encoding: 'utf8', env: nachgiebigesMkdir() });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /anderer Sync-Lauf aktiv/);
  assert.equal(readFileSync(join(sperre, 'pid'), 'utf8'), `${process.pid}\n`, 'Besitzer nicht ueberschrieben, Sperre nicht abgeraeumt');
  assert.equal(git(a, 'log', '-1', '--format=%s'), 'start', 'nichts committet');
  assert.equal(git(a, 'status', '--porcelain'), '?? n.md', 'nichts in den Index gelegt');
});

test('mkdir meldet Erfolg trotz laufender Uebernahme (Ubuntu 26.04): die verwaiste Sperre raeumt nur einer ab', () => {
  const { a } = aufbau();
  writeFileSync(join(a, 'n.md'), 'n\n');
  const sperre = join(a, '.git', 'gedaechtnis-sync.lock');
  mkdirSync(sperre);
  writeFileSync(join(sperre, 'pid'), '999999\n');
  const alt = new Date(Date.now() - 10 * 60 * 1000);
  utimesSync(sperre, alt, alt);
  // Ein anderer Starter ist gerade in der Uebernahme (frischer Ordner mit seiner Prozessnummer).
  mkdirSync(`${sperre}.uebernahme`);
  writeFileSync(join(`${sperre}.uebernahme`, 'pid'), `${process.pid}\n`);
  const r = spawnSync('bash', [HOOK, '--streng', 'push', a], { encoding: 'utf8', env: nachgiebigesMkdir() });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /anderer Sync-Lauf aktiv/);
  assert.equal(readFileSync(join(sperre, 'pid'), 'utf8'), '999999\n', 'verwaiste Sperre nicht angefasst');
  assert.equal(readFileSync(join(`${sperre}.uebernahme`, 'pid'), 'utf8'), `${process.pid}\n`, 'fremde Uebernahme-Sperre bleibt');
  assert.equal(git(a, 'log', '-1', '--format=%s'), 'start', 'nichts committet');
});
