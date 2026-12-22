#!/usr/bin/env node
// Arbeitskopien entfernen, deren Arbeit vollstaendig in origin/main steckt.
//
//   npm run -s worktrees:aufraeumen               nur anzeigen (Standard)
//   npm run -s worktrees:aufraeumen -- --entfernen entfernen, was alle Bedingungen erfuellt
//
// AGENTS.md: "Nach dem Merge wird der Worktree entfernt." Ohne Werkzeug passierte
// das nicht: am 16.10. lagen 14 gemergte Worktrees herum (docs/analyse/
// claude-system-2026-10-16.md, Nr. 10), am 24.10. waren es 33 von 40.
//
// Entfernt wird nur, wenn ALLES gilt - sonst bleibt die Kopie und der Grund steht da:
//   - nicht der Hauptcheckout, nicht die Kopie mit Branch main (Deploy), nicht die eigene;
//   - die Arbeit ist erledigt (nach git fetch), eines von drei:
//     1. HEAD ist in origin/main enthalten - als Vorfahre oder patch-gleich
//        (`git cherry origin/main <head>` ohne Zeile mit "+");
//     2. der Inhalt steht vollstaendig auf main: ein testweises Zusammenfuehren
//        (`git merge-tree --write-tree`) aendert den Stand von origin/main nicht
//        (Squash-Merge mehrerer Commits, spaeter weiterentwickeltes main);
//     3. der PR des Zweigs ist gemergt und sein Head-Commit gleich dem lokalen HEAD
//        (`gh pr list --state merged`). Geschlossene, nicht gemergte PRs zaehlen nie.
//     Faellt gh aus, entfaellt nur Weg 3 - die Kopie bleibt dann (konservativ);
//   - keine geaenderten und keine unversionierten Dateien;
//   - ignorierte und unversionierte Dateien nur, wenn sie eindeutig neu erzeugbar sind
//     (NEU_ERZEUGBAR, abgeleitete Kopien unter .codex/ und .agents/ - siehe ableitbar())
//     oder vorher gesichert werden; .claude/settings.local.json nur, wenn byte-gleich zum Hauptcheckout; (SICHERN: .router/-Protokolle als .tgz nach
//     ~/teppich-paradies-analyse/worktree-sicherung-<Datum>/, TP_WORKTREE_SICHERUNG
//     ueberschreibt den Ordner); git worktree remove loescht ignorierte Dateien ohne Rueckfrage;
//   - letzte Git-Aktivitaet (Reflog des Worktrees) aelter als 24 Stunden: eine frisch
//     auf origin/main angelegte Kopie ist "gemergt und sauber", aber gerade in Arbeit;
//   - kein laufender Prozess hat sein Arbeitsverzeichnis darin (lsof);
//   - kein fester Betriebs-Checkout (BETRIEBS_CHECKOUTS: ~/tp-dashboard, ~/tp-bestellungen),
//     auch nicht mit Sicherung;
//   - kein LaunchAgent verweist hinein: der Betriebs-Checkout (~/tp-dashboard)
//     wuerde sonst entfernt, sobald sein Branch in main steckt und gerade kein
//     Dienst laeuft (zeitgesteuerte Jobs wie die Sicherung um 22:30).
// Der Statuslauf nutzt --no-optional-locks: ein normales `git status` schreibt den Index neu und
// wuerde die Ruhezeit (index-mtime) jeder geprueften Kopie selbst auf "jetzt" setzen.
// Der Branch bleibt bestehen; zurueckholen mit `git worktree add <pfad> <branch>`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const NEU_ERZEUGBAR = [
  // node_modules ist oft ein Symlink auf einen anderen Checkout; entfernt wird nur der Link.
  // Nicht hier: .router/ (control-center-audit.jsonl, Nutzungsjournale - Protokolle, Codex-Review #1669):
  // nicht neu erzeugbar, aber sicherbar (SICHERN).
  /^node_modules(\/|$)/, /^\.workflow\//, /^qa\/results\//, /^SEO_REPORT\.md$/,
  /^docs\/ai-dashboard\/(issues|bodenwissen)\.json$/, /(^|\/)\.DS_Store$/,
];
/** Protokolle: werden vor dem Entfernen als .tgz gesichert, nie ohne Sicherung geloescht. */
export const SICHERN = [/^\.router(\/|$)/];
/** Feste Betriebs-Checkouts (Anleitung des Inhabers); werden nie entfernt, unabhaengig von LaunchAgents. */
export const BETRIEBS_CHECKOUTS = ['tp-dashboard', 'tp-bestellungen'];
const RUHE_MS = 24 * 60 * 60 * 1000;
// Ordner, die einzeln aufgelistet werden, damit jede Datei geprueft werden kann (git meldet sie als "dir/").
const AUFZULISTEN = /^\.(codex|agents)\/(.*\/)?$/;

/**
 * Ist die Datei eine abgeleitete Kopie, die sich aus versionierten Quellen neu erzeugen laesst?
 * Hintergrund: Die Codex-App uebernimmt beim Anlegen einer Arbeitskopie die Claude-Einrichtung
 * (.claude/hooks -> .codex/hooks mit Pfaden der Kopie in .codex/hooks.json, Skills -> .agents/skills);
 * sie steht in keinem Commit. `kennt(pfad)` sagt, ob der Pfad in HEAD der Kopie oder in origin/main
 * versioniert ist. Eine Datei ohne versionierte Quelle (eigene Arbeit) gilt nie als ableitbar.
 */
export function ableitbar(d, kennt) {
  if (d === '.codex/hooks.json') return true; // erzeugt, enthaelt nur Pfade der Kopie
  let m;
  if ((m = /^\.codex\/hooks\/(.+)$/.exec(d))) return kennt(`.claude/hooks/${m[1]}`);
  if ((m = /^\.codex\/agents\/(.+)\.toml$/.exec(d))) return kennt(d) || kennt(`.claude/agents/${m[1]}.md`);
  if ((m = /^\.agents\/skills\/(.+)$/.exec(d))) return kennt(d) || kennt(`.claude/skills/${m[1]}`);
  if (d.startsWith('.agents/')) return kennt(d);
  return false;
}

/**
 * Sortiert die Eintraege von `git status --porcelain --ignored`:
 *   geaendert    - echte Aenderungen und unversionierte Dateien ohne Quelle (halten die Kopie fest)
 *   ignoriert    - ignorierte Dateien, die weder neu erzeugbar noch sicherbar sind (halten fest)
 *   regenerierbar- unversionierte abgeleitete Kopien (Dateien); muessen vor `git worktree remove`
 *                  weg, weil git sie sonst als Aenderung zaehlt
 *   sichern      - Protokolle, die vor dem Entfernen gesichert werden
 * `dateienIn(ordner)` listet die Dateien eines Ordners (relativ zur Kopie).
 * `gleichWieHaupt(pfad)`: Die Datei ist byte-gleich zu der im Hauptcheckout. Die Claude-App kopiert
 * .claude/settings.local.json (lokale Berechtigungen) beim Anlegen einer Kopie; eine unveraenderte
 * Kopie verliert nichts, eine abweichende (eigene Freigaben der Sitzung) haelt die Kopie fest.
 */
export function statusAuswerten(zeilen, { kennt, dateienIn = () => [], gleichWieHaupt = () => false }) {
  const r = { geaendert: [], ignoriert: [], regenerierbar: [], sichern: [] };
  for (const z of zeilen) {
    const art = z.slice(0, 2);
    const pfad = z.slice(3);
    if (art !== '??' && art !== '!!') { r.geaendert.push(z); continue; }
    const dateien = AUFZULISTEN.test(pfad) ? dateienIn(pfad) : [pfad];
    const alleAbleitbar = dateien.length > 0 && dateien.every((d) => ableitbar(d, kennt));
    if (art === '??') {
      if (alleAbleitbar) r.regenerierbar.push(...dateien); else r.geaendert.push(z);
      continue;
    }
    if (pfad === '.claude/settings.local.json' && gleichWieHaupt(pfad)) continue;
    if (NEU_ERZEUGBAR.some((x) => x.test(pfad)) || alleAbleitbar) continue; // git entfernt Ignoriertes selbst
    if (SICHERN.some((x) => x.test(pfad))) { r.sichern.push(pfad); continue; }
    r.ignoriert.push(pfad);
  }
  return r;
}

export function worktrees(porcelain) {
  const liste = [];
  let w = null;
  for (const zeile of porcelain.split('\n')) {
    if (zeile.startsWith('worktree ')) { w = { pfad: zeile.slice(9), branch: null, head: null }; liste.push(w); }
    else if (w && zeile.startsWith('HEAD ')) w.head = zeile.slice(5);
    else if (w && zeile.startsWith('branch ')) w.branch = zeile.slice(7).replace(/^refs\/heads\//, '');
  }
  return liste;
}

/** Grund, warum die Kopie bleibt - oder null, wenn sie weg darf. */
const darin = (pfad, wurzel) => pfad === wurzel || pfad.startsWith(wurzel + path.sep);

/**
 * Absolute Pfade aus den <string>-Werten von LaunchAgent-Plists (XML), auch
 * mitten in Shell-Aufrufen: neun Dienste starten per `bash -lc 'cd "$HOME/tp-dashboard" && ...'`
 * (Codex-Review #1669, Runde 2).
 */
export function dienstPfade(plists, home = os.homedir()) {
  return plists.flatMap((xml) => [...xml.matchAll(/<string>([^<]*)<\/string>/g)].flatMap((m) => {
    const wert = m[1].replace(/&amp;/g, '&').replace(/\$\{HOME\}|\$HOME|(^|[\s"'=])~(?=\/)/g, (t, vor) => (vor ?? '') + home);
    return [...wert.matchAll(/\/[^\s"'`;&|()<>]+/g)].map((p) => p[0].replace(/\/+$/, ''));
  }));
}

export function grund(w, { home = os.homedir(), haupt, eigene, gemergt, geaendert, ignoriert, letzteAktivitaet, prozessCwds, dienste = [], jetzt }) {
  if (w.pfad === haupt) return 'Hauptcheckout';
  if (w.pfad === eigene) return 'eigene Arbeitskopie';
  if (w.branch === 'main') return 'Branch main (Deploy-Worktree)';
  if (BETRIEBS_CHECKOUTS.some((n) => w.pfad === path.join(home, n))) return 'Betriebs-Checkout (fest geschuetzt)';
  if (dienste == null) return 'LaunchAgents nicht pruefbar';
  if (dienste.some((d) => darin(d, w.pfad))) return 'Betriebs-Checkout (ein LaunchAgent verweist hinein)';
  if (!gemergt) return 'Arbeit nicht in origin/main';
  if (geaendert.length) return `${geaendert.length} geaenderte/unversionierte Dateien`;
  const fremd = ignoriert.filter((d) => !NEU_ERZEUGBAR.some((r) => r.test(d)));
  if (fremd.length) return `ignorierte Dateien, die nicht neu erzeugbar sind: ${fremd.slice(0, 3).join(', ')}${fremd.length > 3 ? ' …' : ''}`;
  if (letzteAktivitaet == null) return 'letzte Aktivitaet unbekannt';
  if (jetzt - letzteAktivitaet < RUHE_MS) return 'Git-Aktivitaet in den letzten 24 Stunden';
  if (prozessCwds == null) return 'laufende Prozesse nicht pruefbar (lsof fehlt)';
  if (prozessCwds.some((c) => darin(c, w.pfad))) return 'ein laufender Prozess arbeitet darin';
  return null;
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
}

/**
 * Steckt die Arbeit von head in ref? Vorfahre (normaler Merge) oder jeder eigene
 * Commit patch-gleich in ref (git cherry: "-" = uebernommen, "+" = fehlt).
 * Bei einem Git-Fehler gilt die Kopie als nicht gemergt.
 */
export function inMainEnthalten(head, cwd, ref = 'origin/main') {
  try { git(['merge-base', '--is-ancestor', head, ref], cwd); return true; } catch { /* kein Vorfahre */ }
  try {
    return !git(['cherry', ref, head], cwd).split('\n').some((z) => z.startsWith('+'));
  } catch { return false; }
}

/**
 * Weg 2: Fuehrt man head testweise in ref zusammen, aendert sich der Baum nicht
 * (Exit 0 und gleicher Baum wie ref). Konflikte (Exit 1) und jeder Fehler: nicht erledigt.
 */
export function inhaltAufMain(head, cwd, ref = 'origin/main') {
  try {
    const baum = git(['merge-tree', '--write-tree', ref, head], cwd).split('\n')[0].trim();
    return baum !== '' && baum === git(['rev-parse', `${ref}^{tree}`], cwd).trim();
  } catch { return false; }
}

/**
 * Weg 3: gemergte PRs aus `gh pr list --state merged --json headRefName,headRefOid,number`.
 * Gibt eine Funktion (branch, head) -> PR-Nummer oder null. Nur gemergte PRs, nur gleicher Head-Commit.
 */
export function gemergtePrs(liste) {
  const nachBranch = new Map();
  for (const p of liste ?? []) {
    if (!p?.headRefName || !p.headRefOid) continue;
    if (!nachBranch.has(p.headRefName)) nachBranch.set(p.headRefName, []);
    nachBranch.get(p.headRefName).push(p);
  }
  return (branch, head) => (branch && (nachBranch.get(branch) ?? []).find((p) => p.headRefOid === head)?.number) || null;
}

/** Laedt die gemergten PRs einmalig; null, wenn gh fehlt oder ausfaellt (dann bleibt alles stehen). */
function ladeGemergtePrs(cwd) {
  try {
    const roh = execFileSync('gh', ['pr', 'list', '--state', 'merged', '--limit', '1000', '--json', 'headRefName,headRefOid,number'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024, timeout: 60000 });
    return gemergtePrs(JSON.parse(roh));
  } catch { return null; }
}

/** Wie ist die Arbeit erledigt? Text fuer die Anzeige - oder null (dann bleibt die Kopie). */
export function erledigtDurch(w, cwd, prsGemergt, ref = 'origin/main') {
  if (inMainEnthalten(w.head, cwd, ref)) return 'in origin/main enthalten';
  if (inhaltAufMain(w.head, cwd, ref)) return 'Inhalt vollstaendig auf main (Merge-Probe ohne Aenderung)';
  const pr = prsGemergt?.(w.branch, w.head);
  if (pr) return `PR #${pr} gemergt (Head-Commit gleich)`;
  return null;
}

function prozessArbeitsordner() {
  try {
    return execFileSync('lsof', ['-d', 'cwd', '-Fn'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })
      .split('\n').filter((z) => z.startsWith('n')).map((z) => z.slice(1));
  } catch (e) {
    // lsof meldet Exit 1, wenn einzelne Prozesse nicht lesbar sind; die Ausgabe gilt trotzdem.
    if (e.stdout) return String(e.stdout).split('\n').filter((z) => z.startsWith('n')).map((z) => z.slice(1));
    return null;
  }
}

function launchAgents() {
  if (process.platform !== 'darwin') return [];
  const ordner = path.join(os.homedir(), 'Library', 'LaunchAgents');
  try {
    // plutil wandelt auch binaere Plists in XML; Sicherungskopien (*.plist.sicherung-*) zaehlen mit.
    return dienstPfade(fs.readdirSync(ordner).filter((d) => d.includes('.plist')).map((d) =>
      execFileSync('plutil', ['-convert', 'xml1', '-o', '-', path.join(ordner, d)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })));
  } catch { return null; }
}

/**
 * Jungste Aenderungszeit (ms) der Git-Dateien einer Kopie. Ursache fuer "unbekannt": Kopien ohne
 * Reflog (`logs/HEAD` fehlt, z. B. von der Desktop-App angelegt und seither ohne Commit/Checkout)
 * - dort bleiben nur HEAD, index, ORIG_HEAD, FETCH_HEAD und der Kopie-Ordner selbst.
 * `mtime(pfad)` liefert ms oder null; Quellen ohne Zeit zaehlen nicht, ohne jede Zeit: null (Kopie bleibt).
 */
export function aktivitaetAus(gitdir, ordner, mtime) {
  const zeiten = [
    ...['logs/HEAD', 'HEAD', 'index', 'ORIG_HEAD', 'FETCH_HEAD'].map((d) => mtime(path.join(gitdir, d))),
    mtime(ordner),
  ].filter((t) => Number.isFinite(t));
  return zeiten.length ? Math.max(...zeiten) : null;
}

function letzteAktivitaet(pfad) {
  try {
    const gitdir = git(['rev-parse', '--path-format=absolute', '--git-dir'], pfad).trim();
    return aktivitaetAus(gitdir, pfad, (p) => { try { return fs.statSync(p).mtimeMs; } catch { return null; } });
  } catch { return null; }
}

/** Dateien eines Ordners (relativ zur Kopie), Symlinks als Datei; leer, wenn nicht lesbar. */
export function dateienIn(wurzel, ordner) {
  const aus = [];
  const geh = (rel) => {
    for (const e of fs.readdirSync(path.join(wurzel, rel), { withFileTypes: true })) {
      const r = path.posix.join(rel, e.name);
      if (e.isDirectory()) geh(r); else aus.push(r);
    }
  };
  try { geh(ordner.replace(/\/$/, '')); } catch { return []; }
  return aus;
}

/** Beide Dateien existieren und sind byte-gleich (Lesefehler gelten als verschieden). */
export function dateiGleich(a, b) {
  try { return fs.readFileSync(a).equals(fs.readFileSync(b)); } catch { return false; }
}

/** Pfade, die in der Kopie (HEAD) oder in origin/main versioniert sind - Quellen fuer ableitbar(). */
export function versionierteQuellen(pfad, haupt, ref = 'origin/main') {
  const menge = new Set();
  for (const r of ['HEAD', ref]) {
    try { git(['ls-tree', '-r', '--name-only', r, '--', '.claude', '.agents', '.codex'], r === 'HEAD' ? pfad : haupt).split('\n').forEach((p) => p && menge.add(p)); } catch { /* ohne Quelle gilt nichts als ableitbar */ }
  }
  return (p) => menge.has(p);
}

export function sicherungsOrdner(jetzt = Date.now(), env = process.env) {
  return env.TP_WORKTREE_SICHERUNG || path.join(os.homedir(), 'teppich-paradies-analyse', `worktree-sicherung-${new Date(jetzt).toISOString().slice(0, 10)}`);
}

/**
 * Sichert die Protokolle (SICHERN) einer Kopie als .tgz und prueft die Sicherung (tar -tzf).
 * Gibt den Pfad der Sicherung zurueck; wirft bei jedem Fehler - dann bleibt die Kopie stehen.
 */
export function sichereProtokolle(w, eintraege, ziel) {
  fs.mkdirSync(ziel, { recursive: true });
  const stamm = path.basename(w.pfad);
  let datei = path.join(ziel, `${stamm}-router.tgz`);
  for (let i = 2; fs.existsSync(datei); i++) datei = path.join(ziel, `${stamm}-router-${i}.tgz`);
  const rel = eintraege.map((e) => e.replace(/\/$/, ''));
  execFileSync('tar', ['-czf', datei, '-C', w.pfad, ...rel], { stdio: ['ignore', 'pipe', 'pipe'] });
  const inhalt = execFileSync('tar', ['-tzf', datei], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).split('\n').filter(Boolean);
  if (!inhalt.length) throw new Error('Sicherung ist leer');
  return datei;
}

function main() {
  const entfernen = process.argv.includes('--entfernen');
  const unbekannt = process.argv.slice(2).filter((a) => a !== '--entfernen');
  if (unbekannt.length) { console.error(`Unbekannte Option ${unbekannt[0]} (erlaubt: --entfernen)`); process.exit(2); }
  const eigene = git(['rev-parse', '--show-toplevel'], process.cwd()).trim();
  const haupt = path.dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], eigene).trim());
  try { git(['fetch', '-q', 'origin', 'main'], haupt); } catch { console.error('Hinweis: git fetch fehlgeschlagen - Vergleich mit dem letzten bekannten origin/main.'); }
  const prsGemergt = ladeGemergtePrs(haupt);
  if (!prsGemergt) console.error('Hinweis: gh nicht verfuegbar - gemergte PRs werden nicht erkannt (nur git-Vergleiche).');
  const prozessCwds = prozessArbeitsordner();
  const dienste = launchAgents();
  const jetzt = Date.now();
  const weg = [];
  const bleibt = [];
  for (const w of worktrees(git(['worktree', 'list', '--porcelain'], haupt))) {
    if (!fs.existsSync(w.pfad)) { bleibt.push([w, 'Ordner fehlt (git worktree prune)']); continue; }
    const durch = erledigtDurch(w, haupt, prsGemergt);
    const gemergt = durch !== null;
    const status = gemergt ? git(['--no-optional-locks', 'status', '--porcelain', '--ignored'], w.pfad).split('\n').filter(Boolean) : [];
    const { geaendert, ignoriert, regenerierbar, sichern } = statusAuswerten(status, { kennt: versionierteQuellen(w.pfad, haupt), dateienIn: (o) => dateienIn(w.pfad, o), gleichWieHaupt: (d) => dateiGleich(path.join(w.pfad, d), path.join(haupt, d)) });
    const g = grund(w, { haupt, eigene, gemergt, geaendert, ignoriert, letzteAktivitaet: letzteAktivitaet(w.pfad), prozessCwds, dienste, jetzt });
    (g ? bleibt : weg).push([w, g, { regenerierbar, sichern, durch }]);
  }
  const name = (w) => `${w.pfad.replace(process.env.HOME || '', '~')}  ${w.branch ?? `(losgeloest ${w.head.slice(0, 8)})`}`;
  console.log(`${entfernen ? 'Entfernt' : 'Wuerde entfernen'}: ${weg.length}`);
  for (const [w, , roh] of weg) {
    const hinweis = ` [${roh.durch}]${roh.sichern.length ? ` (sichert ${roh.sichern.join(', ')})` : ''}`;
    if (entfernen) {
      try {
        // Reihenfolge: erst sichern und pruefen, dann abgeleitete Kopien loeschen, dann entfernen.
        const sicherung = roh.sichern.length ? sichereProtokolle(w, roh.sichern, sicherungsOrdner(jetzt)) : null;
        for (const d of roh.regenerierbar) fs.rmSync(path.join(w.pfad, d), { force: true });
        git(['worktree', 'remove', w.pfad], haupt);
        console.log(`  - ${name(w)}  [${roh.durch}]${sicherung ? `  [gesichert: ${sicherung.replace(process.env.HOME || '', '~')}]` : ''}`);
      } catch (e) { console.log(`  ! ${name(w)}: ${String(e.message).split('\n')[0]}`); }
    } else console.log(`  - ${name(w)}${hinweis}`);
  }
  console.log(`Bleibt: ${bleibt.length}`);
  for (const [w, g] of bleibt) if (!['Hauptcheckout', 'eigene Arbeitskopie'].includes(g)) console.log(`  = ${name(w)}  [${g}]`);
  if (entfernen) git(['worktree', 'prune'], haupt);
  else if (weg.length) console.log('Entfernen mit: npm run -s worktrees:aufraeumen -- --entfernen (Branches bleiben).');
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
