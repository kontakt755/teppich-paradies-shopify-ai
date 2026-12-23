#!/usr/bin/env node
/**
 * Huelle fuer getaktete launchd-Dienste ohne eigene Statusdatei: startet den eigentlichen Befehl,
 * reicht Ausgabe und Exit-Code unveraendert durch und schreibt danach den Status der Routine
 * (`schreibStatus`, Eintrag `dienst-<name>` in STATUS_DATEIEN). So sehen Control Center,
 * Stand-Datei, Sekretaer und `automationen:uebersicht` je Dienst den letzten Erfolg und melden
 * ihn als stumm, wenn er ausbleibt (nie gestartet, haengt, scheitert dauernd).
 *
 *   node operations/scripts/dienst-status.mjs <id> [--ok 0,2] -- <befehl> [argumente …]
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
  while (vorne.length) {
    const a = vorne.shift();
    if (a !== '--ok' || !vorne.length) return { fehler: `Unbekanntes Argument: ${a}` };
    ok = vorne.shift().split(',').map(Number);
    if (!ok.length || ok.some(n => !Number.isInteger(n) || n < 0)) return { fehler: '--ok braucht Exit-Codes, z. B. 0,2' };
  }
  if (!STATUS_DATEIEN.some(s => s.id === id)) return { fehler: `Unbekannte Routine: ${id} (fehlt in STATUS_DATEIEN)` };
  return { id, ok, befehl: argv[trenner + 1], argumente: argv.slice(trenner + 2) };
}

/** Letzte nicht leere Zeile, gekuerzt: der Grund im Control Center. */
export function letzteZeile(text) {
  const zeile = String(text || '').split('\n').map(z => z.trim()).filter(Boolean).pop() || '';
  return zeile.length > MELDUNG_MAX ? `${zeile.slice(0, MELDUNG_MAX - 1)}…` : zeile;
}

/** Status aus dem Ende des Laufs: { ok, exit, art?, meldung? }. */
export function statusAusLauf({ code, signal, startFehler, fehlerRest, ausgabeRest }, okCodes = [0]) {
  if (startFehler) return { ok: false, exit: 127, art: 'start', meldung: `Befehl nicht startbar: ${letzteZeile(startFehler)}` };
  if (signal) return { ok: false, exit: null, art: 'signal', meldung: `Abgebrochen durch ${signal}` };
  if (okCodes.includes(code)) return { ok: true, exit: code, art: null, meldung: '' };
  const grund = letzteZeile(fehlerRest) || letzteZeile(ausgabeRest);
  return { ok: false, exit: code, art: 'exit', meldung: `Exit ${code}${grund ? `: ${grund}` : ''}` };
}

function anhaengen(rest, chunk) {
  const neu = rest + chunk.toString('utf8');
  return neu.length > REST_MAX ? neu.slice(-REST_MAX) : neu;
}

export function main(argv = process.argv.slice(2), deps = {}) {
  const a = leseArgumente(argv);
  if (a.fehler) { console.error(a.fehler); return Promise.resolve(2); }
  const starte = deps.spawn || spawn;
  const schreibe = deps.schreibStatus || schreibStatus;
  const privat = deps.privat || privatDir();
  const warteAufSync = deps.warteAufSync || warteAufSyncPause;
  const vorStart = WARTEN_AUF_SYNC.has(a.id)
    ? Promise.resolve().then(() => warteAufSync(privat)).then((w) => {
      if (w?.gewartetMs >= 1000 || w?.zeitlimit) console.log(`Sync-Lauf: ${Math.round((w.gewartetMs || 0) / 1000)} s gewartet${w.zeitlimit ? ', Zeitlimit erreicht - startet trotzdem' : ''}`);
    }, (e) => console.error(`Warten auf den Sync-Lauf fehlgeschlagen, startet sofort: ${e.message}`))
    : Promise.resolve();
  return vorStart.then(() => new Promise(fertig => {
    let ausgabeRest = '';
    let fehlerRest = '';
    let beendet = false;
    const ende = lauf => {
      if (beendet) return;
      beendet = true;
      const status = statusAusLauf({ ...lauf, ausgabeRest, fehlerRest }, a.ok);
      try { schreibe(privat, a.id, status); } catch (e) { console.error(`Status ${a.id} nicht geschrieben: ${e.message}`); }
      fertig(status.exit == null ? 1 : status.exit);
    };
    let kind;
    try {
      kind = starte(a.befehl, a.argumente, { stdio: ['inherit', 'pipe', 'pipe'] });
    } catch (e) { ende({ startFehler: e.message }); return; }
    kind.stdout?.on('data', c => { process.stdout.write(c); ausgabeRest = anhaengen(ausgabeRest, c); });
    kind.stderr?.on('data', c => { process.stderr.write(c); fehlerRest = anhaengen(fehlerRest, c); });
    kind.on('error', e => ende({ startFehler: e.message }));
    kind.on('close', (code, signal) => ende({ code, signal }));
  }));
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; });
}
