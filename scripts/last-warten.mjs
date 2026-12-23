#!/usr/bin/env node
/**
 * Lastbremse: wartet, solange der Rechner ueberlastet ist.
 *
 *   npm run -s last:warten               # wartet, bis die Last unter der Grenze liegt (hoechstens 15 Minuten)
 *   npm run -s last:warten -- --zeigen   # nur anzeigen; Exit 1 = ueberlastet
 *
 * Warum: Am 2026-12-22 liefen so viele Sitzungen, Prueflaeufe und Test-Browser
 * gleichzeitig, dass die Last auf 10 Kernen bei rund 300 stand. Tests brachen
 * dann an Zeitlimits ab, Playwright-Aufnahmen liefen in Timeouts und lieferten
 * beschaedigte Bilder - und jeder Wiederholungsversuch legte weitere Last
 * obendrauf. Die Warteschlange in pruefen.mjs regelt nur, dass ein Prueflauf
 * zur Zeit laeuft; sie sieht nicht, was sonst auf dem Rechner los ist.
 *
 * Regel: Schwere Laeufe (Tests, Theme Check, Playwright, Lighthouse) starten
 * erst, wenn die Last der letzten Minute unter 6 je Kern liegt (10 Kerne: 60).
 * Nach der Hoechstwartezeit laufen sie trotzdem und sagen das - die Bremse
 * verzoegert, sie verhindert nichts. In CI ist sie aus, ebenso mit
 * TP_LAST_AUS=1. Grenze und Wartezeit je Aufruf: TP_LAST_SCHWELLE (je Kern),
 * TP_LAST_MAX_MIN.
 *
 * Bewusst nicht in der Deploy-Kette (workflow/, qa/run-qa.mjs): ein offenes
 * Deploy-Fenster wartet nie auf die Rechnerlast.
 */
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const SCHWELLE_JE_KERN = 6;
export const MAX_WARTE_MIN = 15;

const zahl = (n) => String(Math.round(n * 10) / 10).replace('.', ',');

/** Last der letzten Minute, absolut und je Kern. Windows meldet immer 0 und gilt damit als ruhig. */
export function messeLast({ loadavg = os.loadavg, kerne = os.cpus().length } = {}) {
  const last = Number(loadavg()[0]) || 0;
  return { last, kerne, jeKern: last / Math.max(1, kerne) };
}

export function schwelleAus(env = process.env) {
  const n = Number(String(env.TP_LAST_SCHWELLE ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : SCHWELLE_JE_KERN;
}

export function maxWarteMsAus(env = process.env) {
  const roh = String(env.TP_LAST_MAX_MIN ?? '').trim();
  const n = Number(roh.replace(',', '.'));
  return roh !== '' && Number.isFinite(n) && n >= 0 ? n * 60_000 : MAX_WARTE_MIN * 60_000;
}

/**
 * Wartet, bis der Rechner ruhiger ist. Gibt immer zurueck (nie ein Fehler):
 * grund = ruhig | hoechstwartezeit | ci | aus.
 */
export async function wartenBisRuhig({
  env = process.env,
  schwelle = schwelleAus(env),
  maxWarteMs = maxWarteMsAus(env),
  pauseMs = 20_000,
  messe = messeLast,
  schlaf = (ms) => new Promise((fertig) => setTimeout(fertig, ms)),
  jetzt = Date.now,
  melde = console.error,
} = {}) {
  if (env.TP_LAST_AUS === '1') return { grund: 'aus', gewartetMs: 0 };
  if (env.CI) return { grund: 'ci', gewartetMs: 0 };
  const start = jetzt();
  let gemeldet = false;
  for (;;) {
    const m = messe();
    const gewartetMs = jetzt() - start;
    if (m.jeKern < schwelle) {
      if (gemeldet) melde(`Rechnerlast ${zahl(m.last)} - weiter nach ${Math.round(gewartetMs / 1000)} s Warten.`);
      return { grund: 'ruhig', gewartetMs, ...m };
    }
    if (gewartetMs >= maxWarteMs) {
      melde(`Rechnerlast weiter bei ${zahl(m.last)} auf ${m.kerne} Kernen (Grenze ${zahl(schwelle * m.kerne)}) - laeuft nach ${zahl(gewartetMs / 60_000)} Minuten trotzdem; Zeitlimits koennen reissen.`);
      return { grund: 'hoechstwartezeit', gewartetMs, ...m };
    }
    if (!gemeldet) {
      melde(`WARTET: Rechnerlast ${zahl(m.last)} auf ${m.kerne} Kernen (Grenze ${zahl(schwelle * m.kerne)}) - startet, sobald der Rechner ruhiger ist, spaetestens nach ${zahl(maxWarteMs / 60_000)} Minuten. Nicht abbrechen und nichts parallel neu starten.`);
      gemeldet = true;
    }
    await schlaf(Math.min(pauseMs, Math.max(1, maxWarteMs - gewartetMs)));
  }
}

async function main() {
  if (process.argv.includes('--zeigen')) {
    const m = messeLast();
    const schwelle = schwelleAus();
    const zuHoch = m.jeKern >= schwelle;
    console.log(`Rechnerlast ${zahl(m.last)} auf ${m.kerne} Kernen, Grenze ${zahl(schwelle * m.kerne)}: ${zuHoch ? 'ueberlastet - schwere Laeufe warten' : 'ruhig'}`);
    process.exit(zuHoch ? 1 : 0);
  }
  const r = await wartenBisRuhig();
  if (r.grund === 'ruhig' && r.gewartetMs === 0) console.log(`Rechnerlast ${zahl(r.last)} auf ${r.kerne} Kernen: ruhig.`);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
