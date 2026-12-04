#!/usr/bin/env node
/**
 * Arbeitskopien aufraeumen als Mac-Dienst (launchd net.teppich-paradies.worktrees-aufraeumen, sonntags 4:30).
 * Fuehrt genau `scripts/worktrees-aufraeumen.mjs --entfernen` aus und haelt das Ergebnis fest:
 * Anzahl entfernt / uebrig / uebersprungen (mit Grund) im Protokoll und in der Statusdatei
 * $TP_PRIVAT_DIR/routinen/worktrees-aufraeumen/status.json. Alle Schutzregeln (gemergt, sauber,
 * 24 Stunden ruhig, kein laufender Prozess, kein LaunchAgent verweist hinein) liegen im aufgerufenen
 * Skript; dieses hier erweitert sie nicht. Ohne KI.
 *
 *   node operations/scripts/worktrees-aufraeumen-dienst.mjs            # entfernen und Status schreiben
 *   node operations/scripts/worktrees-aufraeumen-dienst.mjs --trocken  # nur anzeigen (ohne --entfernen), kein Status
 *
 * Exit 0 = gelaufen (auch wenn nichts zu tun war); 1 = das Skript scheiterte, die Ausgabe war nicht lesbar
 * oder eine Kopie liess sich nicht entfernen; 2 = falscher Aufruf.
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { privatDir, schreibStatus } from '../lib/routinen.mjs';
import { stoerungMitteilung } from '../lib/mac-mitteilung.mjs';

export const TITEL = 'Arbeitskopien aufräumen';
const SKRIPT = fileURLToPath(new URL('../../scripts/worktrees-aufraeumen.mjs', import.meta.url));
const WURZEL = fileURLToPath(new URL('../..', import.meta.url));
const ZEITLIMIT_MS = 30 * 60_000;

/** Grund ohne Zahlen und Dateinamen, damit gleiche Gruende zusammenzaehlen und nichts Privates im Status steht. */
export const grundKurz = grund => String(grund).replace(/:.*$/, '').replace(/^\d+ /, '').trim();

/**
 * Liest die Ausgabe von worktrees-aufraeumen.mjs ("Entfernt: N" / "Wuerde entfernen: N", "Bleibt: M",
 * Zeilen "  - " entfernt, "  ! " Fehler, "  = ... [Grund]" uebersprungen). Ohne die Kopfzeilen: null.
 */
export function wertAus(text) {
  const kopfEntfernt = /^(?:Entfernt|Wuerde entfernen): (\d+)$/m.exec(text);
  const kopfBleibt = /^Bleibt: (\d+)$/m.exec(text);
  if (!kopfEntfernt || !kopfBleibt) return null;
  const zeilen = text.split('\n');
  const grund = {};
  let fehlgeschlagen = 0;
  for (const z of zeilen) {
    if (z.startsWith('  ! ')) fehlgeschlagen += 1;
    const g = /^ {2}= .*\[([^\]]+)\]$/.exec(z);
    if (g) grund[grundKurz(g[1])] = (grund[grundKurz(g[1])] || 0) + 1;
  }
  const uebersprungen = Object.values(grund).reduce((a, b) => a + b, 0);
  const entfernt = Number(kopfEntfernt[1]) - fehlgeschlagen;
  // Was sich nicht entfernen liess, steht noch da und zaehlt zu "uebrig".
  return { entfernt, uebrig: Number(kopfBleibt[1]) + fehlgeschlagen, uebersprungen, fehlgeschlagen, grund };
}

export function zusammenfassung(w) {
  const gruende = Object.entries(w.grund).sort((a, b) => b[1] - a[1]).map(([g, n]) => `${n}× ${g}`).join(', ');
  return `${w.entfernt} entfernt, ${w.uebrig} übrig${w.uebersprungen ? `, davon ${w.uebersprungen} übersprungen mit Grund (${gruende})` : ''}${w.fehlgeschlagen ? `, ${w.fehlgeschlagen} nicht entfernbar` : ''}`;
}

function echterLauf(trocken) {
  const r = spawnSync(process.execPath, [SKRIPT, ...(trocken ? [] : ['--entfernen'])], {
    cwd: WURZEL, encoding: 'utf8', timeout: ZEITLIMIT_MS, maxBuffer: 64 * 1024 * 1024,
  });
  return { code: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || (r.error ? String(r.error.message) : '') };
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const aus = deps.aus || console.log;
  const fehlerAus = deps.fehler || console.error;
  const jetzt = deps.jetzt || new Date();
  const unbekannt = argv.filter(a => a !== '--trocken');
  if (unbekannt.length) { fehlerAus(`Unbekanntes Argument: ${unbekannt.join(' ')}`); return 2; }
  const trocken = argv.includes('--trocken');
  const privat = privatDir(env);
  const status = neu => (trocken ? { mitteilen: false } : schreibStatus(privat, 'worktrees-aufraeumen', neu, jetzt));

  const lauf = (deps.lauf || echterLauf)(trocken);
  if (lauf.stdout) aus(lauf.stdout.trimEnd());
  if (lauf.stderr) fehlerAus(lauf.stderr.trimEnd());
  const w = lauf.code === 0 ? wertAus(lauf.stdout) : null;
  const meldung = w ? zusammenfassung(w) : null;

  if (!w || w.fehlgeschlagen) {
    const text = !w
      ? `Aufräum-Skript ${lauf.code === 0 ? 'lieferte keine lesbare Ausgabe' : `endete mit Exit ${lauf.code}`}`
      : `${meldung}`;
    fehlerAus(`${jetzt.toISOString()} Arbeitskopien aufräumen FEHLER: ${text}`);
    const { mitteilen } = status({ ok: false, art: w ? 'entfernen' : 'lauf', meldung: text.slice(0, 300) });
    if (mitteilen) (deps.melde || stoerungMitteilung)(TITEL, text);
    return 1;
  }
  aus(`${jetzt.toISOString()} Arbeitskopien aufräumen${trocken ? ' (trocken, nichts entfernt)' : ''}: ${meldung}.`);
  status({ ok: true, art: null, meldung: meldung.slice(0, 300) });
  return 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = await main();
}
