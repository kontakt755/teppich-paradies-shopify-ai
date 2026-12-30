#!/usr/bin/env node
/**
 * Stand-Datei (launchd-Dienst net.teppich-paradies.stand-datei, stuendlich): erzeugt ohne KI `STAND.md`,
 * den gemeinsamen Betriebsstand fuer alle KIs. Nur lesend aus $TP_PRIVAT_DIR; Logik, Positivliste und
 * Schutz: operations/lib/stand-datei.mjs.
 *
 *   node operations/scripts/stand-datei.mjs            # schreiben (Vault-Datei, Werkbank-Kopie samt Git)
 *   node operations/scripts/stand-datei.mjs --trocken  # Text ausgeben, nichts schreiben, nichts committen
 *
 * Ziele (Umgebungsvariablen, `aus` oder leer schaltet ein Ziel ab; ein fehlendes Ziel wird uebersprungen):
 *   TP_STAND_VAULT_DATEI     Standard ~/.claude/projects/-Users-tristan-teppich-paradies-shopify-ai/memory/STAND.md
 *   TP_STAND_WERKBANK_DATEI  Standard ~/Developer/tp-werkbank/STAND.md (bei Aenderung: add, commit, pull --rebase, push)
 *   TP_STAND_WERKBANK_ZWEIT  Standard `firma`: zweites Git-Remote der Werkbank; bei JEDEM Lauf wird dorthin
 *                            `origin/main` gespiegelt (fehlt das Remote: still uebersprungen; Fehler = nur Hinweis)
 *
 * Exit 0 = geschrieben oder nichts zu tun; 1 = Schutz hat angeschlagen oder Git ist gescheitert; 2 = falscher Aufruf.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { privatDir, schreibStatus } from '../lib/routinen.mjs';
import { schreibeDatei } from '../lib/sekretaer.mjs';
import {
  sammle, baueAbschnitte, rendereInhalt, rendereDatei, inhaltAusDatei, inhaltsHash, pruefeSperre, sperreMeldung,
  leseVersion, naechsteVersion, schreibeVersion, ziele, zweitZiel, waehleVaultDatei, istEigeneDatei,
  entprelleDienste, leseDienstZustand, dienstZustandPfad,
} from '../lib/stand-datei.mjs';

const GIT_ZEITLIMIT_MS = 60_000;

/** Git mit festen Argumenten, immer im Ordner der Werkbank (`-C`); austauschbar ueber deps.git. */
function echtesGit(ordner, args) {
  return execFileSync('git', ['-C', ordner, ...args], { encoding: 'utf8', timeout: GIT_ZEITLIMIT_MS, stdio: ['ignore', 'pipe', 'pipe'] });
}

const lies = datei => { try { return fs.readFileSync(datei, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

/** Was als Git-Fehler gemeldet wird: nur der Befehl und die erste Zeile, nie Zugangsdaten aus Adressen. */
const gitFehler = (schritt, e) => `${schritt} fehlgeschlagen: ${String(e?.stderr || e?.message || e).split('\n')[0].replace(/\/\/[^@\s/]+@/g, '//***@').slice(0, 160)}`;

/**
 * Der Push zum Zweitziel ist gescheitert: Meist hat dort jemand (ChatGPT, Handy) direkt in `eingang/` geschrieben,
 * dann laufen beide `main` auseinander und der Spiegel stuende fuer immer still (11. bis 29.12.2026, 11 Dateien
 * kamen nie an). Fuehrt beide Staende zusammen und pusht sie nach origin und zum Zweitziel. Nur, wenn dort
 * ausschliesslich `eingang/` geaendert wurde; sonst und bei Konflikt wird geworfen (Hinweis, ein Mensch schaut nach).
 * Arbeitet nur mit Git-Objekten: Arbeitsordner und lokaler Branch bleiben unberuehrt, kein force.
 * @returns {number} Anzahl der uebernommenen Dateien
 */
export function holeEingang(git, ordner, zweit) {
  const fremd = `${zweit}/main`;
  git(ordner, ['fetch', zweit, 'main']);
  const dateien = String(git(ordner, ['diff', '--name-only', '-z', `origin/main...${fremd}`])).split('\0').filter(Boolean);
  if (!dateien.length || dateien.some(d => !d.startsWith('eingang/'))) throw new Error('Zweitziel weicht ausserhalb von eingang/ ab');
  const baum = String(git(ordner, ['merge-tree', '--write-tree', 'origin/main', fremd])).split('\n')[0].trim();
  const commit = String(git(ordner, ['commit-tree', baum, '-p', 'origin/main', '-p', fremd, '-m', `Eingang von ${zweit} uebernommen`])).trim();
  if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new Error('kein Commit');
  git(ordner, ['push', 'origin', `${commit}:refs/heads/main`]);
  git(ordner, ['push', zweit, `${commit}:refs/heads/main`]);
  return dateien.length;
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const aus = deps.aus || console.log;
  const fehler = deps.fehler || console.error;
  const jetzt = deps.jetzt || new Date();
  const git = deps.git || echtesGit;
  const unbekannt = argv.filter(a => a !== '--trocken');
  if (unbekannt.length) { fehler(`Unbekanntes Argument: ${unbekannt.join(' ')}`); return 2; }
  const trocken = argv.includes('--trocken');
  const privat = privatDir(env);
  const home = env.HOME || os.homedir();
  const status = stand => (trocken ? null : schreibStatus(privat, 'stand-datei', stand, jetzt));

  const sammlung = await sammle({ privat, jetzt, home, agentsDir: deps.agentsDir }, deps.quellen || {});
  // Zwei Fassungen: der Vault zeigt alle Zeiten, die Werkbank nur Zeiten bei Stoerung oder veraltet (weniger Commits).
  // Entprellt wie der Sekretaer: ein einzelner Fehllauf steht als "ok, ein Fehllauf", nicht als "gestört".
  const { zustand, kurz } = entprelleDienste(sammlung.dienste?.daten, leseDienstZustand(privat), jetzt);
  if (!trocken && !sammlung.dienste?.fehler) schreibeDatei(dienstZustandPfad(privat), `${JSON.stringify(zustand, null, 2)}\n`);
  const abschnitte = baueAbschnitte(sammlung, { jetzt, zeiten: true, kurz });
  const abschnitteWerkbank = baueAbschnitte(sammlung, { jetzt, zeiten: false, kurz });
  // Einzelne Ausschreibungstitel mit Treffer sind schon ersetzt; was jetzt noch anschlaegt, stoppt den Lauf.
  const ausgelassen = abschnitte.reduce((n, a) => n + (a.ausgelassen || 0), 0);

  const funde = [...pruefeSperre(abschnitte), ...pruefeSperre(abschnitteWerkbank)]
    .filter((f, i, l) => l.findIndex(g => g.art === f.art && g.abschnitt === f.abschnitt) === i);
  if (funde.length) {
    const text = sperreMeldung(funde);
    fehler(`${jetzt.toISOString()} Stand-Datei: ${text}`);
    status({ ok: false, art: 'sperre', meldung: text.slice(0, 300) });
    return 1;
  }

  // Version und "geaendert" richten sich nach der Werkbank-Fassung: nur echte Aenderungen zaehlen.
  const hash = inhaltsHash(rendereInhalt(abschnitteWerkbank));
  const alt = leseVersion(privat);
  const neu = naechsteVersion(alt, hash);
  const datei = rendereDatei(abschnitte, { version: neu.version, jetzt });
  const dateiWerkbank = rendereDatei(abschnitteWerkbank, { version: neu.version, jetzt });

  if (trocken) {
    aus(datei);
    aus(`\n(Trockenlauf: Version ${neu.version}${neu.geaendert ? ' wäre neu' : ' unverändert'}, nichts geschrieben.)`);
    return 0;
  }

  const ziel = ziele(env, home);
  const bericht = [];
  let gitProblem = null;
  let erreicht = 0; // Ziele, die tatsaechlich beschrieben oder als aktuell befunden wurden
  let ziellos = false; // mindestens ein Zielordner fehlt

  // Ziel A: Vault. Nur die Datei schreiben, den Rest erledigt der vorhandene Sync.
  if (!ziel.vault) bericht.push('Vault: abgeschaltet');
  else if (!fs.existsSync(path.dirname(ziel.vault))) { bericht.push('Vault: Ordner fehlt, übersprungen'); ziellos = true; }
  else {
    const wahl = waehleVaultDatei(ziel.vault);
    if (!wahl.pfad) bericht.push(`Vault: ${wahl.hinweis}`);
    else {
      schreibeDatei(wahl.pfad, datei);
      erreicht += 1;
      bericht.push(`Vault: ${path.basename(wahl.pfad)} geschrieben${wahl.hinweis ? ` (${wahl.hinweis})` : ''}`);
    }
  }

  // Ziel B: Werkbank. Nur bei geaendertem Inhalt schreiben und committen (sonst bliebe der Baum stuendlich schmutzig).
  if (!ziel.werkbank) bericht.push('Werkbank: abgeschaltet');
  else {
    const ordner = path.dirname(ziel.werkbank);
    const vorhanden = fs.existsSync(ordner) ? lies(ziel.werkbank) : undefined;
    if (vorhanden === undefined) { bericht.push('Werkbank: Ordner fehlt, übersprungen'); ziellos = true; }
    else if (vorhanden !== null && !istEigeneDatei(vorhanden)) bericht.push(`Werkbank: ${path.basename(ziel.werkbank)} existiert schon (fremd), nichts geschrieben`);
    else {
      erreicht += 1;
      const unveraendert = vorhanden !== null && inhaltsHash(inhaltAusDatei(vorhanden)) === hash;
      if (unveraendert && !alt.gitOffen) bericht.push('Werkbank: unverändert');
      else {
        const name = path.basename(ziel.werkbank);
        if (!unveraendert) schreibeDatei(ziel.werkbank, dateiWerkbank);
        let schritt = 'git add';
        try {
          git(ordner, ['add', '--', name]);
          schritt = 'git commit';
          // Nur diese Datei committen: was andere im Index vorbereitet haben, bleibt unberuehrt.
          // Ist nichts vorgemerkt (Wiederholung nach einem Fehler beim Push), entfaellt der Commit.
          let vorgemerkt = false;
          try { git(ordner, ['diff', '--cached', '--quiet', '--', name]); } catch { vorgemerkt = true; }
          if (vorgemerkt) git(ordner, ['commit', '-m', `Stand ${neu.version}`, '--', name]);
          schritt = 'git pull --rebase';
          git(ordner, ['pull', '--rebase', '--autostash']);
          schritt = 'git push';
          git(ordner, ['push']);
          bericht.push(`Werkbank: ${name} Stand ${neu.version} committet und gepusht`);
        } catch (e) {
          gitProblem = gitFehler(schritt, e);
          bericht.push(`Werkbank: ${gitProblem} (Datei bleibt lokal${schritt === 'git add' ? '' : ' committet'}, nächster Lauf versucht es erneut)`);
        }
      }
    }
  }

  // Zweitziel: bei jedem Lauf, auch ohne Aenderung (andere Laeufe committen ebenfalls in diese Arbeitskopie und pushen nur nach origin).
  let zweitHinweis = null;
  const zweit = zweitZiel(env);
  if (zweit && ziel.werkbank && fs.existsSync(path.dirname(ziel.werkbank))) {
    const ordner = path.dirname(ziel.werkbank);
    let remotes = null;
    try { remotes = String(git(ordner, ['remote'])).split('\n').map(z => z.trim()).filter(Boolean); } catch { remotes = null; }
    // Kein solches Remote (oder Liste nicht lesbar): still ueberspringen, weder Fehler noch Hinweis.
    if (remotes?.includes(zweit)) {
      try {
        git(ordner, ['fetch', 'origin', 'main']);
        // Nur was schon bei origin liegt, nie lokale ungepushte Commits; kein force.
        let uebernommen = 0;
        try {
          git(ordner, ['push', zweit, 'origin/main:refs/heads/main']);
        } catch {
          uebernommen = holeEingang(git, ordner, zweit);
        }
        bericht.push(uebernommen ? `Zweitziel aktuell, ${uebernommen} Eingangsdatei(en) übernommen` : 'Zweitziel aktuell');
      } catch {
        zweitHinweis = `Zweitziel ${zweit}: nicht aktualisiert`;
        bericht.push(zweitHinweis);
      }
    }
  }

  // Die Version erst merken, wenn geschrieben wurde: scheitert etwas davor, zaehlt der naechste Lauf dieselbe Nummer.
  schreibeVersion(privat, { version: neu.version, hash, gitOffen: Boolean(gitProblem) });
  if (ausgelassen) bericht.push(`${ausgelassen} Ausschreibungstitel ausgelassen (Schutz)`);
  aus(`${jetzt.toISOString()} Stand-Datei: Version ${neu.version}; ${bericht.join('; ')}.`);
  // Kein Ziel erreicht und ein Ordner fehlt: nichts geschrieben, das ist kein Erfolg (sonst greift die Stumm-Pruefung nie).
  if (!gitProblem && erreicht === 0 && ziellos) {
    const m = 'kein Ziel beschrieben: Vault-/Werkbank-Ordner fehlt';
    fehler(`${jetzt.toISOString()} Stand-Datei: ${m}`);
    status({ ok: false, art: 'ziel', meldung: m });
    return 1;
  }
  if (gitProblem) {
    fehler(`${jetzt.toISOString()} Stand-Datei: ${gitProblem}`);
    status({ ok: false, art: 'git', meldung: gitProblem.slice(0, 300) });
    return 1;
  }
  const hinweise = [ausgelassen ? `${ausgelassen} Ausschreibungstitel ausgelassen (Schutz)` : null, zweitHinweis].filter(Boolean);
  status({ ok: true, art: null, meldung: `Version ${neu.version}: ${bericht.join('; ')}`.slice(0, 300), hinweis: hinweise.length ? hinweise.join('; ') : null });
  return 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = await main();
}
