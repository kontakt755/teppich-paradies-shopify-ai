#!/usr/bin/env node
/**
 * Huelle fuer getaktete launchd-Dienste ohne eigene Statusdatei: startet den eigentlichen Befehl,
 * reicht Ausgabe und Exit-Code unveraendert durch und schreibt danach den Status der Routine
 * (`schreibStatus`, Eintrag `dienst-<name>` in STATUS_DATEIEN). So sehen Control Center,
 * Stand-Datei, Sekretaer und `automationen:uebersicht` je Dienst den letzten Erfolg und melden
 * ihn als stumm, wenn er ausbleibt (nie gestartet, haengt, scheitert dauernd).
 *
 *   node operations/scripts/dienst-status.mjs <id> [--ok 0,2] [--befund 10] -- <befehl> [argumente …]
 *
 * `--befund`: Exit-Codes, die heissen "Lauf sauber, aber etwas gefunden" (Weiterleitung fehlt, Bezugspreis zu
 * hoch). Der Status bleibt ok (kein "Mac-Dienst gestört", kein Technik-Alarm), traegt aber `befund: true` und die
 * letzte Ausgabezeile als `hinweis`; das Control Center zeigt daraus ein gelbes To-do. Ein sauberer Lauf loescht beides.
 * Ueblich ist EXIT_BEFUND (10, routinen.mjs). 1 ist verboten: so endet Node auch bei einem Absturz.
 *
 * `--ok`: Exit-Codes, die als sauberer Lauf gelten (Standard 0), z. B. wenn ein Befund schon
 * ueber die eigene Statusdatei des Dienstes gemeldet wird. Der Status sagt nur „Lauf sauber zu
 * Ende“, nicht „nichts zu tun“.
 * Exit: der des Befehls; 127 = Befehl nicht startbar; 2 = falscher Aufruf. Scheitert das
 * Schreiben des Status, bleibt der Exit-Code des Befehls (Fehler nur auf stderr).
 *
 * Dienste in WARTEN_AUF_SYNC schreiben nach Shopify: sie starten erst, wenn kein Sync-Lauf des Control
 * Centers laeuft (hoechstens 5 Minuten Warten, operations/lib/sync-lauf.mjs). Sonst teilen sie sich das
 * Abfrage-Guthaben mit dem Sync und brechen mit "Throttled" ab (Preisfilter 23.12.2026 15:09Z).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { privatDir, schreibStatus, STATUS_DATEIEN } from '../lib/routinen.mjs';
import { warteAufSyncPause } from '../lib/sync-lauf.mjs';

export const WARTEN_AUF_SYNC = Object.freeze(new Set(['dienst-preisfilter', 'dienst-bestand-lieferant-i', 'dienst-festpreis', 'dienst-angebote']));

const REST_MAX = 4096;
const MELDUNG_MAX = 200;

export function leseArgumente(argv) {
  const trenner = argv.indexOf('--');
  if (trenner < 1 || trenner === argv.length - 1) return { fehler: 'Aufruf: dienst-status.mjs <id> [--ok 0,2] -- <befehl> [argumente …]' };
  const vorne = argv.slice(0, trenner);
  const id = vorne.shift();
  let ok = [0];
  let befund = [];
  while (vorne.length) {
    const a = vorne.shift();
    if (!['--ok', '--befund'].includes(a) || !vorne.length) return { fehler: `Unbekanntes Argument: ${a}` };
    const codes = vorne.shift().split(',').map(Number);
    if (!codes.length || codes.some(n => !Number.isInteger(n) || n < 0)) return { fehler: `${a} braucht Exit-Codes, z. B. 0,2` };
    if (a === '--ok') ok = codes; else befund = codes;
  }
  if (befund.includes(1)) return { fehler: '--befund 1 geht nicht: mit 1 endet Node auch bei einem Absturz (EXIT_BEFUND = 10 nehmen)' };
  if (befund.some(n => ok.includes(n))) return { fehler: '--ok und --befund überschneiden sich' };
  if (!STATUS_DATEIEN.some(s => s.id === id)) return { fehler: `Unbekannte Routine: ${id} (fehlt in STATUS_DATEIEN)` };
  return { id, ok, befund, befehl: argv[trenner + 1], argumente: argv.slice(trenner + 2) };
}

/** Letzte nicht leere Zeile, gekuerzt: der Grund im Control Center. */
export function letzteZeile(text) {
  const zeile = String(text || '').split('\n').map(z => z.trim()).filter(Boolean).pop() || '';
  return zeile.length > MELDUNG_MAX ? `${zeile.slice(0, MELDUNG_MAX - 1)}…` : zeile;
}

/** Status aus dem Ende des Laufs: { ok, exit, art?, meldung?, befund?, hinweis? }. */
export function statusAusLauf({ code, signal, startFehler, fehlerRest, ausgabeRest }, okCodes = [0], befundCodes = []) {
  if (startFehler) return { ok: false, exit: 127, art: 'start', meldung: `Befehl nicht startbar: ${letzteZeile(startFehler)}` };
  if (signal) return { ok: false, exit: null, art: 'signal', meldung: `Abgebrochen durch ${signal}` };
  if (okCodes.includes(code)) return { ok: true, exit: code, art: null, meldung: '', befund: false, hinweis: null };
  if (befundCodes.includes(code)) {
    const zeile = letzteZeile(fehlerRest) || letzteZeile(ausgabeRest);
    return { ok: true, exit: code, art: null, meldung: '', befund: true, hinweis: `Befund (Exit ${code})${zeile ? `: ${zeile}` : ''}` };
  }
  const grund = letzteZeile(fehlerRest) || letzteZeile(ausgabeRest);
  return { ok: false, exit: code, art: 'exit', meldung: `Exit ${code}${grund ? `: ${grund}` : ''}` };
}

function anhaengen(rest, chunk) {
  const neu = rest + chunk.toString('utf8');
  return neu.length > REST_MAX ? neu.slice(-REST_MAX) : neu;
}

export function main(argv = process.argv.slice(2), deps = {}) {
  const a = leseArgumente(argv);
  if (a.fehler) { (deps.stderr || process.stderr).write(`${a.fehler}\n`); return Promise.resolve(2); }
  const starte = deps.spawn || spawn;
  const schreibe = deps.schreibStatus || schreibStatus;
  const privat = deps.privat || privatDir();
  // Tests reichen eigene Senken herein: process.stdout zu ueberschreiben verschluckt sonst die Ereignisse von node --test.
  const raus = deps.stdout || process.stdout;
  const fehlerRaus = deps.stderr || process.stderr;
  const warteAufSync = deps.warteAufSync || warteAufSyncPause;
  const vorStart = WARTEN_AUF_SYNC.has(a.id)
    ? Promise.resolve().then(() => warteAufSync(privat)).then((w) => {
      if (w?.gewartetMs >= 1000 || w?.zeitlimit) raus.write(`Sync-Lauf: ${Math.round((w.gewartetMs || 0) / 1000)} s gewartet${w.zeitlimit ? ', Zeitlimit erreicht - startet trotzdem' : ''}\n`);
    }, (e) => fehlerRaus.write(`Warten auf den Sync-Lauf fehlgeschlagen, startet sofort: ${e.message}\n`))
    : Promise.resolve();
  return vorStart.then(() => new Promise(fertig => {
    let ausgabeRest = '';
    let fehlerRest = '';
    let beendet = false;
    const ende = lauf => {
      if (beendet) return;
      beendet = true;
      const status = statusAusLauf({ ...lauf, ausgabeRest, fehlerRest }, a.ok, a.befund);
      try { schreibe(privat, a.id, status); } catch (e) { fehlerRaus.write(`Status ${a.id} nicht geschrieben: ${e.message}\n`); }
      fertig(status.exit == null ? 1 : status.exit);
    };
    let kind;
    try {
      kind = starte(a.befehl, a.argumente, { stdio: ['inherit', 'pipe', 'pipe'] });
    } catch (e) { ende({ startFehler: e.message }); return; }
    kind.stdout?.on('data', c => { raus.write(c); ausgabeRest = anhaengen(ausgabeRest, c); });
    kind.stderr?.on('data', c => { fehlerRaus.write(c); fehlerRest = anhaengen(fehlerRest, c); });
    kind.on('error', e => ende({ startFehler: e.message }));
    kind.on('close', (code, signal) => ende({ code, signal }));
  }));
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; });
}
