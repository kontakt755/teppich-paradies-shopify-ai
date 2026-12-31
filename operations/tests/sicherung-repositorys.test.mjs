// Tagessicherung der lokalen Repositorys (git bundle) und Warnung bei ungepushtem Gedaechtnis-Vault.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { sichern, standardRepos, repoMeldung } from '../scripts/sicherung.mjs';
import { betriebszustand, gedaechtnisOrdner, gedaechtnisStand, sicherungsstand } from '../lib/betriebszustand.mjs';
import { leiteTodosAb, sicherungsLage } from '../../docs/ai-dashboard/lib/todos.mjs';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-repos-'));

/** Git ohne die Einstellungen des Rechners (Signatur, Hooks) und ohne geerbte GIT_*-Variablen. */
function git(cwd, args, env = {}) {
  const sauber = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...sauber, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', ...env } });
}

function commit(repo, datei, datum = null) {
  fs.writeFileSync(path.join(repo, datei), `${datei}\n`);
  git(repo, ['add', datei]);
  git(repo, ['commit', '-q', '-m', datei], datum ? { GIT_AUTHOR_DATE: datum, GIT_COMMITTER_DATE: datum } : {});
}

function neuesRepo(dir = path.join(tmpDir(), 'repo'), datum = null) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-q', '-b', 'main']);
  commit(dir, 'erste.txt', datum);
  return dir;
}

function privatDir() {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'auftragsstatus.json'), '{"version":1}');
  return dir;
}

const imArchiv = archiv => execFileSync('tar', ['-tzf', archiv], { encoding: 'utf8' }).split('\n');
const stand = dir => JSON.parse(fs.readFileSync(path.join(dir, 'sicherungsstand.json'), 'utf8'));
const JETZT = new Date('2026-11-30T21:30:00Z');

function zweiRepos() {
  return [
    { name: 'auftrags-app', titel: 'Auftrags-App', pfad: neuesRepo() },
    { name: 'gedaechtnis', titel: 'Gedaechtnis-Vault', pfad: neuesRepo() },
  ];
}

test('beide Repositorys liegen als vollstaendiges Bundle im Tagesarchiv und lassen sich klonen', () => {
  const dir = privatDir();
  const repos = zweiRepos();
  git(repos[0].pfad, ['branch', 'zweig']);
  git(repos[0].pfad, ['tag', 'v1']);
  const worktree = path.join(tmpDir(), 'wt');
  git(repos[0].pfad, ['worktree', 'add', '-q', '-b', 'nur-im-worktree', worktree]);
  commit(worktree, 'im-worktree.txt');
  fs.writeFileSync(path.join(repos[0].pfad, 'neu.txt'), 'nicht committet');
  fs.writeFileSync(path.join(worktree, 'erste.txt'), 'geaendert');

  const r = sichern({ privatDir: dir, jetzt: JETZT, repos });
  const liste = imArchiv(r.archiv);
  assert.ok(liste.includes('repo-bundles/auftrags-app.bundle'));
  assert.ok(liste.includes('repo-bundles/gedaechtnis.bundle'));

  const entpackt = tmpDir();
  execFileSync('tar', ['-xzf', r.archiv, '-C', entpackt]);
  const klon = path.join(tmpDir(), 'klon');
  git(path.dirname(klon), ['clone', '-q', path.join(entpackt, 'repo-bundles', 'auftrags-app.bundle'), klon]);
  const zweige = git(klon, ['for-each-ref', '--format=%(refname:short)']).split('\n');
  for (const z of ['origin/main', 'origin/zweig', 'origin/nur-im-worktree', 'v1']) assert.ok(zweige.includes(z), `${z} fehlt im Klon`);
  assert.ok(!fs.existsSync(path.join(klon, 'neu.txt')));

  // Der Bericht sagt, was nicht im Bundle steckt - ueber alle Arbeitskopien.
  assert.deepEqual(r.repos.map(x => [x.name, x.ok, x.offen, x.offenKopien]), [['auftrags-app', true, 2, 2], ['gedaechtnis', true, 0, 0]]);
  assert.equal(r.repos[0].bytes, fs.statSync(path.join(dir, 'repo-bundles', 'auftrags-app.bundle')).size);
  assert.match(repoMeldung(r.repos[0]), /Auftrags-App.*geprueft.*2 uncommittete Eintraege in 2 Arbeitskopien sind nicht enthalten/);
  assert.doesNotMatch(repoMeldung(r.repos[1]), /uncommittet|WARNUNG/);
  assert.deepEqual(stand(dir).repos, r.repos);
  assert.equal(fs.statSync(path.join(dir, 'repo-bundles', 'gedaechtnis.bundle')).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'repo-bundles')).sort(), ['auftrags-app.bundle', 'gedaechtnis.bundle'], 'keine Zwischendateien');
});

test('fehlt ein Repository, warnt der Lauf und sichert alles uebrige', () => {
  const dir = privatDir();
  const repos = zweiRepos();
  repos[0].pfad = path.join(tmpDir(), 'gibt-es-nicht');
  const r = sichern({ privatDir: dir, jetzt: JETZT, repos });
  const liste = imArchiv(r.archiv);
  assert.ok(liste.includes('auftragsstatus.json'));
  assert.ok(liste.includes('repo-bundles/gedaechtnis.bundle'));
  assert.ok(!liste.includes('repo-bundles/auftrags-app.bundle'));
  assert.equal(r.repos[0].ok, false);
  assert.match(repoMeldung(r.repos[0]), /^WARNUNG: Repository Auftrags-App nicht gesichert/);
  assert.equal(stand(dir).letzterErfolg, JETZT.toISOString());
  assert.equal(stand(dir).repos[0].ok, false);
});

test('ein Ordner ohne eigenes .git wird nie als Repository gebuendelt', () => {
  const dir = privatDir();
  const aussen = neuesRepo();
  const innen = path.join(aussen, 'unterordner');
  fs.mkdirSync(innen);
  const r = sichern({ privatDir: dir, jetzt: JETZT, repos: [{ name: 'auftrags-app', titel: 'Auftrags-App', pfad: innen }] });
  assert.equal(r.repos[0].ok, false);
  assert.ok(!fs.existsSync(path.join(dir, 'repo-bundles')), 'kein leerer Ordner im Archiv');
});

test('scheitert die Pruefung, bleibt das letzte geprueft gute Bundle im Archiv', () => {
  const dir = privatDir();
  const repos = zweiRepos();
  sichern({ privatDir: dir, jetzt: new Date('2026-11-29T21:30:00Z'), repos });
  const datei = path.join(dir, 'repo-bundles', 'auftrags-app.bundle');
  const alt = fs.readFileSync(datei);
  commit(repos[0].pfad, 'zweite.txt');
  const gitFehler = (befehl, args, opts) => {
    if (args.includes('verify') && args.includes(repos[0].pfad)) throw new Error('Bundle beschaedigt');
    return execFileSync(befehl, args, opts);
  };
  const r = sichern({ privatDir: dir, jetzt: JETZT, repos, git: gitFehler });
  assert.deepEqual(r.repos.map(x => x.ok), [false, true]);
  assert.match(r.repos[0].fehler, /Bundle beschaedigt/);
  assert.ok(r.repos[0].alterStand, 'der Bericht nennt den Stand des alten Bundles');
  assert.match(repoMeldung(r.repos[0]), /WARNUNG.*aelteres Bundle vom/);
  assert.deepEqual(fs.readFileSync(datei), alt);
  assert.ok(imArchiv(r.archiv).includes('repo-bundles/auftrags-app.bundle'));
  assert.deepEqual(fs.readdirSync(path.dirname(datei)).sort(), ['auftrags-app.bundle', 'gedaechtnis.bundle']);
});

test('Bundles allein machen einen falschen Datenordner nicht zur Sicherung', () => {
  const leer = tmpDir();
  fs.mkdirSync(path.join(leer, 'repo-bundles'));
  fs.writeFileSync(path.join(leer, 'repo-bundles', 'gedaechtnis.bundle'), 'alt');
  assert.throws(() => sichern({ privatDir: leer, repos: zweiRepos() }), /Keine Betriebsdaten/);
});

test('Standard: Auftrags-App unter ~/Developer, Vault des Hauptcheckouts (TP_GEDAECHTNIS_DIR hat Vorrang)', () => {
  assert.deepEqual(standardRepos('/Users/x', {}).map(r => [r.name, r.pfad]), [
    ['auftrags-app', '/Users/x/Developer/tp-auftrags-app'],
    ['gedaechtnis', '/Users/x/.claude/projects/-Users-x-teppich-paradies-shopify-ai/memory'],
  ]);
  assert.equal(gedaechtnisOrdner('/Users/x', { TP_GEDAECHTNIS_DIR: '/y/memory' }), '/y/memory');
});

test('Sicherung ohne Repository wird auf Heute und in der Shop-Kontrolle gelb', () => {
  const dir = privatDir();
  const repos = zweiRepos();
  repos[0].pfad = path.join(tmpDir(), 'gibt-es-nicht');
  sichern({ privatDir: dir, jetzt: JETZT, repos });
  const jetzt = new Date('2026-12-01T08:00:00Z');
  const s = sicherungsstand(path.join(dir, 'sicherungsstand.json'), jetzt);
  assert.deepEqual([s.status, s.ohneRepo], ['ok', ['Auftrags-App']]);
  const lage = sicherungsLage(s, jetzt);
  assert.deepEqual([lage.ton, lage.titel], ['warn', 'Sicherung ohne Auftrags-App']);
  assert.match(lage.kontext, /Claude Bescheid geben/);
  assert.doesNotMatch(lage.kontext, /\/Users|gibt-es-nicht/, 'keine Pfade in der Ansicht');
  assert.equal(leiteTodosAb({ shopwache: { verfuegbar: true, sicherung: s } }, { sicht: 'website', jetzt })[0].id, 'sicherung');
  // Ein ausgebliebener Lauf bleibt der wichtigere Befund.
  assert.equal(sicherungsLage({ ...s, status: 'alt' }, jetzt).titel, 'Sicherung der Betriebsdaten überfällig');
});

// -- Gedaechtnis-Vault: ungepushte Commits -------------------------------------

function vaultMitRemote(datum) {
  const remote = path.join(tmpDir(), 'remote.git');
  git(path.dirname(remote), ['init', '-q', '--bare', '-b', 'main', remote]);
  const vault = neuesRepo(undefined, datum);
  git(vault, ['remote', 'add', 'origin', remote]);
  git(vault, ['push', '-q', 'origin', 'main']);
  return { vault, remote };
}

test('Vault: erst ueber 24 Stunden alte ungepushte Commits warnen, nach dem Push ist Ruhe', () => {
  const { vault } = vaultMitRemote('2026-11-20T10:00:00Z');
  const jetzt = new Date('2026-11-30T12:00:00Z');
  assert.deepEqual(gedaechtnisStand(vault, { jetzt }), { status: 'ok', ungepusht: 0, aeltester: null }, 'alt, aber gepusht');
  commit(vault, 'frisch.md', '2026-11-30T08:00:00Z');
  assert.deepEqual(gedaechtnisStand(vault, { jetzt }), { status: 'ok', ungepusht: 1, aeltester: '2026-11-30T08:00:00.000Z' });
  assert.equal(gedaechtnisStand(vault, { jetzt: new Date('2026-12-01T08:00:01Z') }).status, 'alt');
  git(vault, ['push', '-q', 'origin', 'main']);
  assert.equal(gedaechtnisStand(vault, { jetzt: new Date('2026-12-05T00:00:00Z') }).status, 'ok');
});

test('Vault: eine liegengebliebene index.lock meldet sich nach 30 Minuten, eine frische nicht', () => {
  const { vault } = vaultMitRemote('2026-11-20T10:00:00Z');
  const sperre = path.join(vault, '.git', 'index.lock');
  const seit = new Date('2026-11-30T10:00:00Z');
  fs.writeFileSync(sperre, '');
  fs.utimesSync(sperre, seit, seit);
  assert.equal(gedaechtnisStand(vault, { jetzt: new Date('2026-11-30T10:29:00Z') }).status, 'ok');
  assert.deepEqual(gedaechtnisStand(vault, { jetzt: new Date('2026-11-30T10:31:00Z') }),
    { status: 'gesperrt', ungepusht: 0, aeltester: null, gesperrtSeit: '2026-11-30T10:00:00.000Z' });
  fs.rmSync(sperre);
  assert.equal(gedaechtnisStand(vault, { jetzt: new Date('2026-11-30T10:31:00Z') }).status, 'ok');
});

test('Vault: ein Rebase beim Sitzungsstart setzt das Alter nicht zurueck', () => {
  const { vault, remote } = vaultMitRemote('2026-11-20T10:00:00Z');
  const andere = path.join(tmpDir(), 'andere');
  git(path.dirname(andere), ['clone', '-q', remote, andere]);
  commit(andere, 'vom-anderen-mac.md');
  git(andere, ['push', '-q', 'origin', 'main']);
  commit(vault, 'liegt-hier.md', '2026-11-28T10:00:00Z');
  git(vault, ['pull', '-q', '--rebase', 'origin', 'main']);
  const s = gedaechtnisStand(vault, { jetzt: new Date('2026-11-30T12:00:00Z') });
  assert.deepEqual([s.status, s.ungepusht, s.aeltester], ['alt', 1, '2026-11-28T10:00:00.000Z']);
});

test('Vault: ohne Repository still, unlesbarer Stand ist ein Fehler; betriebszustand reicht ihn durch', () => {
  assert.equal(gedaechtnisStand(null), null);
  assert.equal(gedaechtnisStand(tmpDir()), null);
  const kaputt = tmpDir();
  fs.mkdirSync(path.join(kaputt, '.git'));
  assert.equal(gedaechtnisStand(kaputt).status, 'fehler');
  const { vault } = vaultMitRemote('2026-11-20T10:00:00Z');
  commit(vault, 'liegt.md', '2026-11-28T10:00:00Z');
  const jetzt = new Date('2026-11-30T12:00:00Z');
  assert.equal('gedaechtnis' in betriebszustand(tmpDir(), { jetzt }), false, 'ohne Ordner keine Zeile');
  assert.equal(betriebszustand(tmpDir(), { jetzt, gedaechtnisDir: vault }).gedaechtnis.status, 'alt');
});

test('Systemzustand: das Gedaechtnis meldet sich nur, wenn etwas liegt', () => {
  const source = fs.readFileSync(new URL('../../docs/ai-dashboard/bausteine/aktualisierung.mjs', import.meta.url), 'utf8');
  const a = source.indexOf('export function aktualisierungHealth()');
  const fn = source.slice(a, source.indexOf('\n}\n', a) + 2).replace('export ', '');
  const zeilen = s => vm.runInNewContext(`${fn};aktualisierungHealth()`, { einkauf: { aktualisierung: { verfuegbar: true, manuellVerfuegbar: true, teile: {}, betrieb: { gedaechtnis: s } } }, fmtDateTime: x => x });
  assert.equal(zeilen({ status: 'ok', ungepusht: 2, aeltester: 'x' }).length, 0);
  const [alt] = zeilen({ status: 'alt', ungepusht: 3, aeltester: '2026-11-28T10:00:00Z' });
  assert.equal(alt.level, 'warn');
  assert.match(alt.title, /Gedächtnis nicht hochgeladen · wartet seit 2026-11-28T10:00:00Z/);
  assert.match(alt.detail, /3 Stände.*Claude im Chat Bescheid geben/);
  assert.equal(zeilen({ status: 'fehler' })[0].level, 'warn');
});

test('Wiederherstellen nach README: beide Repositorys kommen aus den Bundles zurueck', () => {
  const dir = privatDir();
  const repos = zweiRepos();
  const { archiv } = sichern({ privatDir: dir, jetzt: JETZT, repos });
  // Neuer Mac: leeres Home, Archiv entpackt, dann der Befehlsblock aus dem README unveraendert.
  const home = tmpDir();
  fs.mkdirSync(path.join(home, 'teppich-paradies-analyse'));
  execFileSync('tar', ['-xzf', archiv, '-C', path.join(home, 'teppich-paradies-analyse')]);
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const block = /```\n([\s\S]*?)\n\s*```/.exec(readme.slice(readme.indexOf('**Repositorys aus den Bundles**')));
  assert.ok(block, 'Befehlsblock nicht gefunden');
  execFileSync('bash', ['-e', '-c', block[1].split('\n').map(z => z.trim()).join('\n')], { env: { ...process.env, HOME: home }, stdio: 'pipe' });
  for (const ziel of [standardRepos(home, {})[0].pfad, gedaechtnisOrdner(home, {})]) {
    assert.ok(fs.existsSync(path.join(ziel, 'erste.txt')), `${path.relative(home, ziel)} fehlt`);
  }
});
